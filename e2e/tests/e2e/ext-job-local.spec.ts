import { expect, request as playwrightRequest } from '@playwright/test';
import { SolidApiClient } from '../../src/clients/api-client';
import {
  assertCloudInternalShellsReady,
  callThroughGatewayAndVerifyHeaders,
} from '../../src/clients/cloud-probe-client';
import {
  ExtJobLocalApiClient,
  type JobLogVO,
} from '../../src/clients/ext-job-local-api-client';
import { TenantGovernanceApi } from '../../src/clients/tenant-api-client';
import { assertSameTokenRejected } from '../../src/core/cloud-parity-rules';
import {
  assertAdminProfileExtJobLocalOn,
  assertClusterRuntimeInfoValid,
  assertCronPreviewValid,
  assertDemoEchoAntiSpoofingLog,
  assertDemoEchoFailureLog,
  assertExtJobSnapshotMatchesLog,
  assertJobLocalForbidden,
  assertMenuTreeHasExtJobLocal,
  BUILTIN_CLEANUP_JOB_NAME,
  DEMO_ECHO_HANDLER_CODE,
  EXT_JOB_LOCAL_CODES,
  EXT_JOB_LOCAL_MENU_IDS,
  type ExtJobDbRow,
  type ExtJobLogDbRow,
} from '../../src/core/ext-job-local-rules';
import { test } from '../../src/fixtures/test-fixtures';
import { visibleByTestId } from '../../src/pages/dict-config-audit-actions';
import {
  createDynamicJobThroughUi,
  deleteDynamicJobThroughUi,
  editDynamicJobDescriptionThroughUi,
  inspectJobLogDetailThroughUi,
  loginJobLocalThroughUi,
  openJobLocalPageThroughUi,
  resetFromJobLocalObservationThroughUi,
  switchTenantForJobLocalObservationThroughUi,
  toggleJobStatusThroughUi,
  triggerJobThroughUi,
} from '../../src/pages/ext-job-local-actions';
import { preflightTenantMode } from '../../src/pages/tenant-actions';
import type { DbProbe } from '../../src/probes/db-probe';

/**
 * 工单 #182 `ext-job-local` 双端双态全栈 E2E 黑盒验收（`@ext-job-local`）：
 * 1. 核验 `sys_menu` 53000~53006 全量 `platform_only = 1` 种子、Cloud 零匿名路由与 `SA-SAME-TOKEN` 零信任防穿透；
 * 2. 核验平台专属隔离（普通租户隐藏菜单 + 403、超管切租户观察态隐藏 53000 且携带 `X-Tenant-Id` 仍查全局平台任务/日志）；
 * 3. 核验 UI 新增 `solidDemoEchoHandler` 动态任务 + Cron 预设触发后端 5 次预演 + 防伪造 `tenantId`/`userId`/`traceId` 手动触发 +
 *    DB `ext_job`/`ext_job_log` 快照对齐 + 日志详情纯文本 `<pre>` 验证；
 * 4. 核验非生产 `simulateFailure` `FAILED` 堆栈弹窗展示、启停/编辑/软删及内置静态任务 `extJobLocalLogCleanupJob` 删除防护 (`114006`)。
 *
 * @author Ateng
 * @since 2026-12-08
 */

const BASE_TENANT_PACKAGE_MENU_IDS = [
  '1000',
  '1100',
  '1101',
  '1102',
  '1103',
  '1104',
  '1200',
  '1201',
  '1400',
  '1401',
  '1500',
  '1501',
  '2000',
  '2200',
  '2201',
];

async function pollLogByPredicate(
  jobApi: ExtJobLocalApiClient,
  db: DbProbe,
  jobName: string,
  triggerType: 'MANUAL',
  predicate: (row: JobLogVO) => boolean,
  description: string,
): Promise<{ logRow: JobLogVO; dbLogRow: ExtJobLogDbRow; dbJobRow: ExtJobDbRow }> {
  let matchedLog: JobLogVO | undefined;
  let matchedDbLog: ExtJobLogDbRow | null = null;
  let matchedDbJob: ExtJobDbRow | null = null;

  await expect
    .poll(
      async () => {
        const page = await jobApi.pageLogs({ current: 1, size: 10, jobName, triggerType });
        const candidate = page.records.find(predicate);
        if (!candidate) {
          return false;
        }
        const [dbLog, dbJob] = await Promise.all([
          db.queryOne<ExtJobLogDbRow>(
            'SELECT id, job_name, trace_id, node_id, execution_tenant_id, trigger_type, fire_time, finish_time, duration_ms, status, result_msg, error_message, error_stack, logs_text FROM ext_job_log WHERE id = ?',
            [candidate.id],
          ),
          db.queryOne<ExtJobDbRow>(
            'SELECT id, job_name, job_source, handler_code, zone, cluster_lock_auto_renew, status, last_fire_time, last_finish_time, last_duration_ms, last_status, last_trace_id, last_result_msg, deleted FROM ext_job WHERE job_name = ? AND deleted = 0',
            [jobName],
          ),
        ]);
        if (!dbLog || !dbJob || dbJob.last_trace_id !== dbLog.trace_id) {
          return false;
        }
        matchedLog = candidate;
        matchedDbLog = dbLog;
        matchedDbJob = dbJob;
        return true;
      },
      {
        timeout: 20_000,
        intervals: [300, 600, 1000],
        message: description,
      },
    )
    .toBe(true);

  return {
    logRow: matchedLog!,
    dbLogRow: matchedDbLog!,
    dbJobRow: matchedDbJob!,
  };
}

test.describe('ext-job-local 全栈黑盒验收闭环 @ext-job-local', () => {
  test('平台隔离、观察态双视角、动态任务全生命周期、防伪造上下文与静态任务防护', async ({
    page,
    e2eConfig,
    targetVariant,
    api,
    db,
    registerCleanup,
  }) => {
    test.setTimeout(e2eConfig.serverMode === 'cloud' ? 540_000 : 360_000);
    await preflightTenantMode(api, true);

    const reqCtx = await playwrightRequest.newContext();
    registerCleanup(async () => reqCtx.dispose());

    // 1. 平台超管认证并校验 53000~53006 平台专属种子、demo handler 与 Cloud 零信任路由边界
    const superLogin = await api.login({
      tenantCode: '000000',
      username: e2eConfig.adminUsername,
      password: e2eConfig.adminPassword,
    });
    const superAdminApi = api.withAuth(superLogin.tokenValue, '0');
    registerCleanup(async () => {
      await superAdminApi.logout().catch(() => {});
    });

    const [superInfo, superRoutes] = await Promise.all([
      superAdminApi.getAuthInfo(),
      superAdminApi.getAuthRoutes(),
    ]);
    assertAdminProfileExtJobLocalOn(superInfo, '平台超管开启态 /admin/auth/info');
    assertMenuTreeHasExtJobLocal(superRoutes, '平台超管开启态 /admin/auth/routes');

    const dbMenus = await db.queryAll<{ id: string | number; platform_only: number | string }>(
      'SELECT id, platform_only FROM sys_menu WHERE id BETWEEN 53000 AND 53006 AND deleted = 0 ORDER BY id',
    );
    expect(dbMenus, 'ext-job-local 启用后 sys_menu 应存在 53000~53006 种子').toHaveLength(
      EXT_JOB_LOCAL_MENU_IDS.length,
    );
    for (const row of dbMenus) {
      expect(
        Number(row.platform_only),
        `菜单 ${String(row.id)} 必须标记 platform_only=1`,
      ).toBe(1);
    }

    const superJobApi = new ExtJobLocalApiClient(superAdminApi);
    const registeredHandlers = await superJobApi.listHandlers();
    expect(
      registeredHandlers.some((item) => item.handlerCode === DEMO_ECHO_HANDLER_CODE),
      `E2E 开启态缺少内置无副作用演示处理器 ${DEMO_ECHO_HANDLER_CODE}（请确认 SOLID_EXT_JOB_LOCAL_DEMO_HANDLER_ENABLED=true）`,
    ).toBe(true);

    const directPreview = await superJobApi.previewCron('0 0 * * * ?', 5);
    assertCronPreviewValid(directPreview, 5, '后端直调 cron-preview');
    const utcPreview = await superJobApi.previewCron('0 0 * * * ?', 5, 'UTC');
    assertCronPreviewValid(utcPreview, 5, '后端直调 cron-preview(UTC)', 'UTC');

    if (e2eConfig.serverMode === 'cloud') {
      await assertCloudInternalShellsReady(
        reqCtx,
        e2eConfig.cloudAuthUrl,
        e2eConfig.cloudSystemUrl,
      );
      await callThroughGatewayAndVerifyHeaders(superAdminApi, 'GET', '/admin/ext/job-local/page', {
        params: { current: 1, size: 5 },
      });
      await callThroughGatewayAndVerifyHeaders(
        superAdminApi,
        'GET',
        '/admin/ext/job-local/cluster-status',
      );

      // Cloud 网关针对 /admin/ext/job-local/** 零匿名白名单，匿名直访必被拦 401（独立隔离 Cookie 上下文）
      const anonGwApi = new SolidApiClient(reqCtx, e2eConfig.apiBaseUrl);
      const anonGwJobProbe = await new ExtJobLocalApiClient(anonGwApi).probeRaw(
        'GET',
        '/admin/ext/job-local/page',
        { params: { current: 1, size: 5 } },
      );
      expect(
        anonGwJobProbe.status === 401 || anonGwJobProbe.code === 401,
        `Cloud 网关匿名直访 /admin/ext/job-local/page 应返回 401，实际: ${JSON.stringify(anonGwJobProbe)}`,
      ).toBe(true);

      // 绕过网关直击内部 cloud-system 缺 SA-SAME-TOKEN 必被拦 403
      const directResp = await reqCtx.fetch(
        `${e2eConfig.cloudSystemUrl.replace(/\/+$/, '')}/admin/ext/job-local/page`,
        {
          method: 'GET',
          headers: { 'satoken-admin': superLogin.tokenValue, 'X-Tenant-Id': '0' },
          timeout: 10_000,
        },
      );
      assertSameTokenRejected(
        {
          status: directResp.status(),
          headers: directResp.headers(),
          bodyText: await directResp.text(),
        },
        '直连 cloud-system /admin/ext/job-local/page (无 SA-SAME-TOKEN)',
      );
    }

    // 2. 创建普通隔离租户：核验套餐不可挂 53000 (102006)、普通租户无菜单且 API 全返 403
    const tenantApi = new TenantGovernanceApi(superAdminApi);
    const suffix = `${targetVariant === 'admin-web-vben' ? 'vb' : 'aw'}_${Date.now().toString(36)}`;
    const pkgName = `e2e_jl_pkg_${suffix}`;
    const tenantCode = `e2e_jl_${suffix}`;
    const tenantName = `e2e_定时任务隔离租户_${suffix}`;
    const tenantAdminUsername = `e2e_jladm_${suffix}`;
    const tenantAdminPassword = `ExtJob#${Date.now().toString(36).slice(-4)}Az`;

    // 尝试为普通套餐塞入 platform_only=1 的 53000 须被 102006 拦截
    await superAdminApi.callExpectBizError('POST', '/admin/system/tenant-package', [102006], {
      data: {
        packageName: `e2e_bad_jl_pkg_${suffix}`,
        menuCheckStrictly: true,
        status: 0,
        menuIds: [...BASE_TENANT_PACKAGE_MENU_IDS, '53000'],
      },
    });

    const packageId = await tenantApi.createTestPackage({
      packageName: pkgName,
      menuIds: [...BASE_TENANT_PACKAGE_MENU_IDS],
    });
    let packageDeleted = false;
    registerCleanup(async () => {
      if (!packageDeleted) {
        await tenantApi.deletePackages([packageId]).catch(() => {});
      }
    });

    const createdTenant = await tenantApi.createTestTenant({
      tenantCode,
      tenantName,
      packageId,
      accountCount: 5,
      adminUsername: tenantAdminUsername,
      adminPassword: tenantAdminPassword,
    });
    const tenantId = createdTenant.tenantId;
    let tenantDeleted = false;
    registerCleanup(async () => {
      if (!tenantDeleted) {
        await tenantApi.deleteTestTenants([tenantId], [tenantCode]).catch(() => {});
      }
    });

    const tenantAdminLogin = await api.login({
      tenantCode,
      username: tenantAdminUsername,
      password: tenantAdminPassword,
    });
    const tenantAdminApi = api.withAuth(tenantAdminLogin.tokenValue, tenantId);
    const tenantJobApi = new ExtJobLocalApiClient(tenantAdminApi);
    registerCleanup(async () => {
      await tenantAdminApi.logout().catch(() => {});
    });

    // 2.1 普通租户管理员 UI 登录：路由与侧栏不可见定时任务，直访 /ext/job-local 不得挂载业务面板
    await loginJobLocalThroughUi(
      page,
      targetVariant,
      { tenantCode, username: tenantAdminUsername, password: tenantAdminPassword },
      { expectJobLocalMenu: false },
    );
    await page.goto('/ext/job-local');
    await expect(page.getByTestId('job-local-table')).toHaveCount(0);
    await expect(page.getByTestId('job-local-cluster-bar')).toHaveCount(0);

    // 2.2 普通租户管理员直调 /admin/ext/job-local/** 全部被 RequirePlatformAdmin 拦截返回 403
    for (const forbiddenPath of [
      '/admin/ext/job-local/page',
      '/admin/ext/job-local/cluster-status',
      '/admin/ext/job-local/handlers',
      '/admin/ext/job-local/logs/page',
    ]) {
      const probe = await tenantJobApi.probeRaw('GET', forbiddenPath);
      assertJobLocalForbidden(probe, `普通租户管理员直调 ${forbiddenPath}`);
    }
    await tenantAdminApi.logout().catch(() => {});

    // 3. 平台超管 UI 登录 ➔ 切入租户观察态验证双视角隔离 ➔ 一键复位平台 "0"
    const superUiLogin = await loginJobLocalThroughUi(
      page,
      targetVariant,
      {
        tenantCode: '000000',
        username: e2eConfig.adminUsername,
        password: e2eConfig.adminPassword,
      },
      { expectJobLocalMenu: true },
    );
    const superUiUserId = superUiLogin.profile.userId;

    await switchTenantForJobLocalObservationThroughUi(page, {
      tenantId,
      tenantName,
      searchKeyword: tenantCode,
    });

    // 观察态期间，即使携带 X-Tenant-Id: <tenantId>，平台专属后台仍锁定归属租户 0L 正常运行
    const observedJobApi = new ExtJobLocalApiClient(superAdminApi.withTenant(tenantId));
    const [observedCluster, observedJobs, observedLogs] = await Promise.all([
      observedJobApi.getClusterStatus(),
      observedJobApi.pageJobs({ current: 1, size: 10 }),
      observedJobApi.pageLogs({ current: 1, size: 10 }),
    ]);
    expect(observedCluster.nodeId).toBeTruthy();
    expect(
      observedJobs.records.some((row) => row.jobName === BUILTIN_CLEANUP_JOB_NAME),
      '观察态携带 X-Tenant-Id 调 /admin/ext/job-local/page 仍应访问平台全局台账',
    ).toBe(true);
    expect(Array.isArray(observedLogs.records)).toBe(true);

    // 复位回到平台 "0"
    await resetFromJobLocalObservationThroughUi(page);

    // 4. 导航进入 /ext/job-local：验证集群监控条、静态内置任务、动态任务新增、Cron 5 次预演与防伪造上下文触发
    const { clusterStatus, pageData } = await openJobLocalPageThroughUi(page);
    expect(clusterStatus.nodeId).toBeTruthy();
    expect(clusterStatus.clusterLockType).toBeTruthy();
    expect(clusterStatus.asyncLogQueueCapacity).toBeGreaterThan(0);
    assertClusterRuntimeInfoValid(clusterStatus, 'UI 集群运行态监控条');

    const builtinStaticJob = pageData.records.find(
      (row) => row.jobName === BUILTIN_CLEANUP_JOB_NAME,
    );
    expect(
      builtinStaticJob,
      `台账应自动注册内置静态清理任务 ${BUILTIN_CLEANUP_JOB_NAME}`,
    ).toBeDefined();
    expect(builtinStaticJob!.jobSource).toBe('STATIC');
    expect(builtinStaticJob!.runtimeState).toBe('REGISTERED');

    const dynamicJobName = `e2e_job_${suffix}`;
    const createdJobIds: string[] = [];
    registerCleanup(async () => {
      if (createdJobIds.length > 0) {
        await superJobApi.deleteJobs(createdJobIds).catch(() => {});
      }
    });

    const dynamicJobId = await createDynamicJobThroughUi(page, targetVariant, {
      jobName: dynamicJobName,
      handlerCode: DEMO_ECHO_HANDLER_CODE,
      cronPresetLabel: '每小时整点',
      expectedCron: '0 0 * * * ?',
      defaultParams: JSON.stringify({ message: `e2e_default_${suffix}` }),
      description: `E2E 测试动态任务 ${suffix}`,
      status: 'RUNNING',
    });
    createdJobIds.push(dynamicJobId);

    // 4.1 注入伪造保留键手动触发（尝试伪造 tenantId/userId/traceId）
    const spoofMessage = `e2e_spoof_${suffix}`;
    const forgedTraceId = `e2e-forged-trace-${suffix}`;
    await triggerJobThroughUi(
      page,
      dynamicJobName,
      JSON.stringify({
        tenantId: '999',
        userId: '1',
        traceId: forgedTraceId,
        message: spoofMessage,
      }),
    );

    const successPoll = await pollLogByPredicate(
      superJobApi,
      db,
      dynamicJobName,
      'MANUAL',
      (row) => row.status === 'SUCCESS' && (row.resultMsg ?? '').includes(spoofMessage),
      `等待动态任务 ${dynamicJobName} 防伪造手动触发 SUCCESS 日志与 DB 快照同步`,
    );
    assertExtJobSnapshotMatchesLog(
      successPoll.dbJobRow,
      successPoll.dbLogRow,
      `${dynamicJobName} SUCCESS DB 快照对齐`,
    );
    const executedNodeId = String(successPoll.dbLogRow.node_id ?? '').trim();
    expect(executedNodeId, `${dynamicJobName} 执行日志应落库 node_id`).toBeTruthy();
    const nodeFilteredLogs = await superJobApi.pageLogs({
      current: 1,
      size: 10,
      jobName: dynamicJobName,
      nodeId: executedNodeId,
    });
    expect(nodeFilteredLogs.records.some((row) => row.id === successPoll.logRow.id)).toBe(true);

    const successUiInspect = await inspectJobLogDetailThroughUi(page, targetVariant, {
      jobName: dynamicJobName,
      logId: successPoll.logRow.id,
      expectedStatus: 'SUCCESS',
    });
    assertDemoEchoAntiSpoofingLog(
      successUiInspect.detail,
      {
        expectedTenantId: '0',
        expectedUserId: superUiUserId,
        expectedMessage: spoofMessage,
        forgedTraceId,
      },
      `${dynamicJobName} 防伪造日志详情校验`,
    );
    const successPreJoined = successUiInspect.preTexts.join('\n');
    expect(successPreJoined).toContain(`tenantId=0, userId=${superUiUserId}`);
    expect(successPreJoined).toContain(`echoMessage=${spoofMessage}`);

    // 5. 触发非生产模拟失败，核验 FAILED 终态与异常堆栈弹窗渲染
    const failureMessage = `e2e_fail_${suffix}`;
    await triggerJobThroughUi(
      page,
      dynamicJobName,
      JSON.stringify({
        simulateFailure: true,
        message: failureMessage,
      }),
    );

    const failurePoll = await pollLogByPredicate(
      superJobApi,
      db,
      dynamicJobName,
      'MANUAL',
      (row) => row.status === 'FAILED' && (row.errorMessage ?? '').includes(failureMessage),
      `等待动态任务 ${dynamicJobName} 模拟失败 FAILED 日志与 DB 快照同步`,
    );
    assertExtJobSnapshotMatchesLog(
      failurePoll.dbJobRow,
      failurePoll.dbLogRow,
      `${dynamicJobName} FAILED DB 快照对齐`,
    );

    const failureUiInspect = await inspectJobLogDetailThroughUi(page, targetVariant, {
      jobName: dynamicJobName,
      logId: failurePoll.logRow.id,
      expectedStatus: 'FAILED',
    });
    assertDemoEchoFailureLog(
      failureUiInspect.detail,
      failureMessage,
      `${dynamicJobName} FAILED 异常详情校验`,
    );
    const failurePreJoined = failureUiInspect.preTexts.join('\n');
    expect(failurePreJoined).toContain('IllegalStateException');
    expect(failurePreJoined).toContain('simulateFailure=true');

    // 6. 验证动态任务状态切换（RUNNING -> PAUSED）、编辑描述及内置静态任务删除防护 (114006)
    await toggleJobStatusThroughUi(page, dynamicJobName, 'PAUSED');
    const pausedDetail = await superJobApi.getJobDetail(dynamicJobId);
    expect(pausedDetail.status).toBe('PAUSED');

    const updatedDesc = `E2E 已更新描述_${suffix}`;
    await editDynamicJobDescriptionThroughUi(page, targetVariant, dynamicJobName, updatedDesc);
    const editedDetail = await superJobApi.getJobDetail(dynamicJobId);
    expect(editedDetail.description).toBe(updatedDesc);

    // 静态内置任务在主表删除按钮禁用，且直调 DELETE 命中 114006 业务码拦截
    await expect(
      visibleByTestId(page, `job-local-delete-btn-${BUILTIN_CLEANUP_JOB_NAME}`),
    ).toBeDisabled();
    await superJobApi.deleteJobsExpectBizError([builtinStaticJob!.id], [
      EXT_JOB_LOCAL_CODES.JOB_STATIC_DELETE_FORBIDDEN,
    ]);

    // 6.1 验证纯手动任务（MANUAL）、任务级时区（zone）与锁自动续期三态覆盖与清空闭环
    const manualJobName = `e2e_manual_${suffix}`;
    const manualJobId = await superJobApi.createJob({
      jobName: manualJobName,
      handlerCode: DEMO_ECHO_HANDLER_CODE,
      triggerType: 'MANUAL',
      zone: 'UTC',
      clusterLock: true,
      clusterLockAutoRenew: true,
      description: `E2E 纯手动任务_${suffix}`,
    });
    createdJobIds.push(manualJobId);

    const manualDetail = await superJobApi.getJobDetail(manualJobId);
    expect(manualDetail.triggerType).toBe('MANUAL');
    expect(manualDetail.status).toBe('RUNNING');
    expect(manualDetail.nextExecutionTime ?? null).toBeNull();
    expect(manualDetail.effectiveZone).toBe('UTC');
    expect(manualDetail.effectiveClusterLockAutoRenew).toBe(true);

    await superJobApi.updateJobStatusExpectBizError(manualJobId, 'PAUSED', [100001]);

    await superJobApi.updateJob(manualJobId, {
      triggerType: 'MANUAL',
      zone: '',
      clearClusterLockAutoRenew: true,
      description: `E2E 纯手动清空覆写_${suffix}`,
    });
    const manualCleared = await superJobApi.getJobDetail(manualJobId);
    expect(manualCleared.zone ?? null).toBeNull();
    expect(manualCleared.clusterLockAutoRenew ?? null).toBeNull();

    await superJobApi.deleteJobs([manualJobId]);
    const manualIdx = createdJobIds.indexOf(manualJobId);
    if (manualIdx >= 0) {
      createdJobIds.splice(manualIdx, 1);
    }

    // 删除动态任务并核验库表逻辑删除标识
    await deleteDynamicJobThroughUi(page, targetVariant, dynamicJobName);
    createdJobIds.length = 0;

    const deletedJobDb = await db.queryOne<{ deleted: number | string }>(
      'SELECT deleted FROM ext_job WHERE id = ?',
      [dynamicJobId],
    );
    expect(Number(deletedJobDb?.deleted ?? 0)).not.toBe(0);

    // 清理测试租户与套餐
    await tenantApi.deleteTestTenants([tenantId], [tenantCode]);
    tenantDeleted = true;
    await tenantApi.deletePackages([packageId]);
    packageDeleted = true;
  });
});
