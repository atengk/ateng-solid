import { expect, request as playwrightRequest } from '@playwright/test';
import { SolidApiClient } from '../../src/clients/api-client';
import {
  assertCloudInternalShellsReady,
  callThroughGatewayAndVerifyHeaders,
} from '../../src/clients/cloud-probe-client';
import {
  callOpenPingRaw,
  callOpenPingSigned,
  ExtOpenPlatformApiClient,
} from '../../src/clients/ext-open-platform-api-client';
import { RbacApiClient } from '../../src/clients/rbac-api-client';
import { TenantGovernanceApi } from '../../src/clients/tenant-api-client';
import { assertSameTokenRejected } from '../../src/core/cloud-parity-rules';
import {
  assertOpenCallLogDesensitized,
  assertSecretEncryptedInDb,
  assertWebhookUserDeletedEnvelopeZeroPii,
  EXT_OPEN_PLATFORM_ERROR_CODES,
  OPEN_PLATFORM_MENU_IDS,
  signOpenRequest,
  verifyWebhookSignature,
  WEBHOOK_HEADERS,
  type OpenCallLogDbRow,
  type OpenWebhookDbRow,
  type OpenWebhookLogDbRow,
} from '../../src/core/ext-open-platform-rules';
import { test } from '../../src/fixtures/test-fixtures';
import {
  startWebhookMockReceiver,
  WebhookMockReceiverClient,
  type CapturedWebhookRequest,
} from '../../src/mocks/webhook-mock-receiver';
import {
  createOpenAppThroughUi,
  createOpenWebhookThroughUi,
  loginOpenPlatformThroughUi,
  openOpenPlatformPageThroughUi,
  replayWebhookLogThroughUi,
  resetWebhookCircuitThroughUi,
  revokeOpenAppSecondarySecretThroughUi,
  revokeOpenWebhookSecondarySecretThroughUi,
  rotateOpenAppSecretThroughUi,
  rotateOpenWebhookSecretThroughUi,
  triggerWebhookTestThroughUi,
  verifyCallLogVisibleThroughUi,
  verifyWebhookLogDetailThroughUi,
} from '../../src/pages/ext-open-platform-actions';
import { preflightTenantMode } from '../../src/pages/tenant-actions';
import type { DbProbe } from '../../src/probes/db-probe';

/**
 * 工单 #212 `ext-open-platform` 全栈双端双态黑盒 E2E 验收（`@ext-open-platform`）：
 * 1. Cloud 零信任探测（`cloud-system` 直连 `/open/v1/ping` 与 `/admin/ext/open-platform/**` 缺 `SA-SAME-TOKEN` 返 `403`）与租户隔离底座；
 * 2. 开放应用创建（`ak_`/`sk_` 一次性明文 + AES 落库密文）➔ 真实 HMAC-SHA256 调用 `/open/v1/ping` ➔ 审计脱敏落库；
 * 3. 携带管理端 `satoken-admin` + 伪造 `X-Tenant-Id` / `X-User-Id` 请求 `/open/v1/ping`，验证操作员零透传与权威租户锁定；
 * 4. 缺失鉴权头 `401`（`116002`）、未知 `AppKey` `401`（`116003` 且默认零脏日志）与防重放 Nonce `401`（`116008`）；
 * 5. 入站应用与出站 Webhook 双密钥 24h 宽限轮换（`v1`+`v0`）及“立即吊销副密钥”后旧密钥即刻失效；
 * 6. 单应用分钟级动态配额调整后并发触发真实 `429`（`116012`）；
 * 7. Webhook SSRF 内网/云元数据地址硬拦截（`116015`）及本地 `302` 重定向目标 `DEAD_LETTER` / `REDIRECT_BLOCKED` 阻断；
 * 8. 管理台测试推送（`is_test=1` 隔离熔断计数）、软删用户触发零 PII `system.user.deleted` 实时到达与 HMAC 验签、
 *    `500` 退避 `PENDING_RETRY`、不可变 `DEAD_LETTER` 重放（`replay_from_log_id`）、10 连败 `CIRCUIT_OPEN` 静默计数与测试恢复重置。
 *
 * @author Ateng
 * @since 2026-12-12
 */

const BASE_PACKAGE_MENU_IDS = [
  '1000',
  '1100',
  '1101',
  '1102',
  '1104',
  '1200',
  '1201',
  '1400',
  '1401',
  '2000',
  ...OPEN_PLATFORM_MENU_IDS,
];

interface AppSecretDbRow extends Record<string, unknown> {
  id: string;
  tenant_id: string | number;
  app_key: string;
  app_secret: string;
  secondary_secret: string | null;
}

function getHeaderCaseInsensitive(
  headers: Record<string, string>,
  headerName: string,
): string {
  const target = headerName.toLowerCase();
  for (const [k, v] of Object.entries(headers)) {
    if (k.toLowerCase() === target) {
      return v;
    }
  }
  return '';
}

async function resolveWebhookMockReceiver(
  registerCleanup: (task: () => Promise<void>) => void,
): Promise<WebhookMockReceiverClient> {
  const preconfiguredUrl = process.env.E2E_WEBHOOK_MOCK_URL?.trim();
  if (preconfiguredUrl) {
    const client = new WebhookMockReceiverClient(preconfiguredUrl);
    await client.reset({ resetRoutes: true });
    registerCleanup(async () => {
      await client.reset({ resetRoutes: true }).catch(() => {});
    });
    return client;
  }

  const handle = await startWebhookMockReceiver({ host: '127.0.0.1', port: 0 });
  registerCleanup(async () => {
    await handle.close();
  });
  return new WebhookMockReceiverClient(handle.baseUrl);
}

async function pollDbOne<T extends Record<string, unknown>>(
  db: DbProbe,
  sql: string,
  params: readonly unknown[],
  predicate: (row: T) => boolean,
  description: string,
  timeoutMs = 20_000,
): Promise<T> {
  let matched: T | null = null;
  await expect
    .poll(
      async () => {
        const row = await db.queryOne<T>(sql, params);
        if (row && predicate(row)) {
          matched = row;
          return true;
        }
        return false;
      },
      { timeout: timeoutMs, intervals: [250, 500, 1000], message: description },
    )
    .toBe(true);
  return matched!;
}

test.describe('开放平台与出站 Webhook 全栈闭环验收 @ext-open-platform', () => {
  test('完整校验入站 HMAC/零透传/限流/双密钥及出站 SSRF/事件/重放/熔断全链路', async ({
    page,
    e2eConfig,
    targetVariant,
    invariants,
    api,
    db,
    registerCleanup,
  }) => {
    test.setTimeout(e2eConfig.serverMode === 'cloud' ? 540_000 : 360_000);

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
    }

    const mockClient = await resolveWebhookMockReceiver(registerCleanup);
    const mainHookUrl = `${mockClient.baseUrl}/hook/main`;
    const redirectHookUrl = `${mockClient.baseUrl}/hook/redirect`;

    // 1. 平台超管登录后构建隔离租户套餐与测试租户（tenantA），确保全程不污染默认平台 0 号资产
    const superAdminLogin = await baseApi.login({
      username: e2eConfig.adminUsername,
      password: e2eConfig.adminPassword,
      tenantCode: '000000',
    });
    const superAdminApi = baseApi.withAuth(superAdminLogin.tokenValue, '0');
    registerCleanup(async () => {
      await superAdminApi.logout().catch(() => {});
    });

    const superProfile = await superAdminApi.getAuthInfo();
    expect(superProfile.enabledExtensions).toContain('open-platform');

    if (e2eConfig.serverMode === 'cloud') {
      for (const directEndpoint of [
        '/open/v1/ping',
        '/admin/ext/open-platform/apps/page',
        '/admin/ext/open-platform/webhooks/page',
      ]) {
        const directResp = await reqCtx.fetch(
          `${e2eConfig.cloudSystemUrl.replace(/\/+$/, '')}${directEndpoint}`,
          {
            method: 'GET',
            headers: {
              'satoken-admin': superAdminLogin.tokenValue,
              'X-Tenant-Id': '0',
            },
            timeout: 10_000,
          },
        );
        const bodyText = await directResp.text();
        assertSameTokenRejected(
          { status: directResp.status(), headers: directResp.headers(), bodyText },
          `Cloud 绕过网关直击 ${directEndpoint}`,
        );
      }
    }

    const compact = `${targetVariant === 'admin-web-vben' ? 'vb' : 'aw'}_${Date.now().toString(36)}`;
    const pkgName = `e2e_open_pkg_${compact}`;
    const tenantCode = `e2e_op_${compact}`;
    const tenantName = `e2e_开放租户_${compact}`;
    const tenantAdminUsername = `e2e_opa_${compact}`;
    const tenantAdminPwd = `Open#${Date.now().toString(36).slice(-5)}Az`;

    const tenantGovApi = new TenantGovernanceApi(superAdminApi);
    const pkgId = await tenantGovApi.createTestPackage({
      packageName: pkgName,
      menuIds: BASE_PACKAGE_MENU_IDS,
    });
    registerCleanup(async () => {
      await tenantGovApi.deletePackages([pkgId]);
    });

    const createdTenant = await tenantGovApi.createTestTenant({
      tenantCode,
      tenantName,
      packageId: pkgId,
      accountCount: 50,
      adminUsername: tenantAdminUsername,
      adminPassword: tenantAdminPwd,
    });
    const tenantAId = createdTenant.tenantId;
    registerCleanup(async () => {
      await tenantGovApi.deleteTestTenants([tenantAId], [tenantCode]);
    });

    // 2. 使用隔离租户管理员登录真实前端并进入开放平台四 Tab 控制台
    const tenantUiSession = await loginOpenPlatformThroughUi(
      page,
      targetVariant,
      {
        tenantCode,
        username: tenantAdminUsername,
        password: tenantAdminPwd,
      },
      { expectOpenPlatformMenu: true },
    );
    const tenantAdminApi = baseApi.withAuth(tenantUiSession.auth.tokenValue, tenantAId);
    const openApiClient = new ExtOpenPlatformApiClient(tenantAdminApi);
    const rbacClient = new RbacApiClient(tenantAdminApi);
    registerCleanup(async () => {
      await tenantAdminApi.logout().catch(() => {});
    });

    // 查明当前租户默认部门与普通角色以备后续创建/删除一次性测试用户触发 UserDeletedEvent
    const deptTree = await rbacClient.getDeptTree();
    const rootDeptId = deptTree[0]?.id;
    expect(rootDeptId, '新租户应存在根部门').toBeTruthy();

    await openOpenPlatformPageThroughUi(page, targetVariant);

    // 3. 场景 1：UI 创建开放应用、核验 DB AES 密文存储并真实 HMAC-SHA256 调通 /open/v1/ping
    const appName = `e2e_接入应用_${compact}`;
    const createdApp = await createOpenAppThroughUi(page, targetVariant, {
      appName,
      scopes: ['open:ping:read'],
      remark: 'E2E 开放应用',
    });
    registerCleanup(async () => {
      await openApiClient.deleteApp(createdApp.id).catch(() => {});
    });

    const appRowInDb = await db.queryOne<AppSecretDbRow>(
      'SELECT id, tenant_id, app_key, app_secret, secondary_secret FROM ext_open_app WHERE id = ? AND deleted = 0',
      [createdApp.id],
    );
    expect(appRowInDb).not.toBeNull();
    assertSecretEncryptedInDb(
      appRowInDb?.app_secret,
      createdApp.appSecret,
      'sk_',
      'ext_open_app.app_secret',
    );

    const { response: pingOk, signedHeaders: firstSignedHeaders } = await callOpenPingSigned(
      reqCtx,
      e2eConfig.apiBaseUrl,
      {
        appKey: createdApp.appKey,
        appSecret: createdApp.appSecret,
      },
    );
    if (e2eConfig.serverMode === 'cloud') {
      const gwSigned = signOpenRequest({
        method: 'GET',
        uri: '/open/v1/ping',
        appKey: createdApp.appKey,
        appSecret: createdApp.appSecret,
      });
      const gwOk = await callThroughGatewayAndVerifyHeaders<Record<string, unknown>>(
        new SolidApiClient(reqCtx, e2eConfig.apiBaseUrl),
        'GET',
        '/open/v1/ping',
        { headers: gwSigned.headers },
      );
      expect(String(gwOk.tenantId)).toBe(tenantAId);
    }
    expect(pingOk.httpStatus).toBe(200);
    expect(pingOk.envelope?.code).toBe(200);
    expect(pingOk.envelope?.data?.appKey).toBe(createdApp.appKey);
    expect(String(pingOk.envelope?.data?.tenantId)).toBe(tenantAId);
    expect(pingOk.envelope?.data?.scopes).toContain('open:ping:read');

    const callLogRow = await pollDbOne<OpenCallLogDbRow>(
      db,
      'SELECT id, tenant_id, app_id, app_key, http_method, request_path, client_ip, http_status, biz_code, error_msg, duration_ms, trace_id FROM ext_open_call_log WHERE app_key = ? AND biz_code = 200 ORDER BY id DESC LIMIT 1',
      [createdApp.appKey],
      (row) => String(row.tenant_id) === tenantAId,
      '等待 /open/v1/ping 调用日志落库 ext_open_call_log',
    );
    assertOpenCallLogDesensitized(callLogRow, [createdApp.appSecret], '成功调用审计');
    await verifyCallLogVisibleThroughUi(page, targetVariant, callLogRow.id, createdApp.appKey);

    // 4. 场景 2：顺带平台超管 satoken-admin 与伪造 X-Tenant-Id / X-User-Id 请求 /open/v1/ping，校验零泄漏与权威租户未漂移
    const { response: spoofedPing } = await callOpenPingSigned(reqCtx, e2eConfig.apiBaseUrl, {
      appKey: createdApp.appKey,
      appSecret: createdApp.appSecret,
      extraHeaders: {
        'satoken-admin': superAdminLogin.tokenValue,
        'X-Tenant-Id': '0',
        'X-User-Id': '1',
      },
    });
    expect(spoofedPing.httpStatus).toBe(200);
    expect(spoofedPing.envelope?.code).toBe(200);
    expect(String(spoofedPing.envelope?.data?.tenantId)).toBe(tenantAId);
    expect((await superAdminApi.getAuthInfo()).tenantId).toBe('0');

    // 5. 场景 3：缺头 401、未知 AppKey 401（默认零脏日志）与重放 Nonce 401
    const missingHeadersResp = await callOpenPingRaw(reqCtx, e2eConfig.apiBaseUrl, {});
    expect(missingHeadersResp.httpStatus).toBe(401);
    expect(missingHeadersResp.envelope?.code).toBe(EXT_OPEN_PLATFORM_ERROR_CODES.AUTH_HEADERS_MISSING);

    const unknownKey = `ak_e2e_unknown_${compact}`;
    const { response: unknownAppResp } = await callOpenPingSigned(reqCtx, e2eConfig.apiBaseUrl, {
      appKey: unknownKey,
      appSecret: 'sk_unknown_placeholder_secret',
    });
    expect(unknownAppResp.httpStatus).toBe(401);
    expect(unknownAppResp.envelope?.code).toBe(EXT_OPEN_PLATFORM_ERROR_CODES.APP_NOT_FOUND);
    const unknownLogCountRow = await db.queryOne<{ cnt: string | number }>(
      'SELECT COUNT(*) AS cnt FROM ext_open_call_log WHERE app_key = ?',
      [unknownKey],
    );
    expect(Number(unknownLogCountRow?.cnt ?? 0)).toBe(0);

    const replayPingResp = await callOpenPingRaw(reqCtx, e2eConfig.apiBaseUrl, firstSignedHeaders);
    expect(replayPingResp.httpStatus).toBe(401);
    expect(replayPingResp.envelope?.code).toBe(EXT_OPEN_PLATFORM_ERROR_CODES.NONCE_REPLAYED);

    // 6. 场景 4a：应用密钥 24h 宽限轮换 ➔ 新旧双通 ➔ UI 吊销副密钥 ➔ 旧密钥即刻 401
    const rotatedApp = await rotateOpenAppSecretThroughUi(page, targetVariant, createdApp.id, 24);
    const { response: oldAfterRotate } = await callOpenPingSigned(reqCtx, e2eConfig.apiBaseUrl, {
      appKey: createdApp.appKey,
      appSecret: createdApp.appSecret,
    });
    expect(oldAfterRotate.httpStatus).toBe(200);
    const { response: newAfterRotate } = await callOpenPingSigned(reqCtx, e2eConfig.apiBaseUrl, {
      appKey: createdApp.appKey,
      appSecret: rotatedApp.appSecret,
    });
    expect(newAfterRotate.httpStatus).toBe(200);

    await revokeOpenAppSecondarySecretThroughUi(page, targetVariant, createdApp.id);
    const { response: oldAfterRevoke } = await callOpenPingSigned(reqCtx, e2eConfig.apiBaseUrl, {
      appKey: createdApp.appKey,
      appSecret: createdApp.appSecret,
    });
    expect(oldAfterRevoke.httpStatus).toBe(401);
    expect(oldAfterRevoke.envelope?.code).toBe(EXT_OPEN_PLATFORM_ERROR_CODES.SIGNATURE_INVALID);
    const { response: newAfterRevoke } = await callOpenPingSigned(reqCtx, e2eConfig.apiBaseUrl, {
      appKey: createdApp.appKey,
      appSecret: rotatedApp.appSecret,
    });
    expect(newAfterRevoke.httpStatus).toBe(200);

    // 7. 场景 5：调低单应用每分钟配额后并发突发触发真实 429 限流响应
    await openApiClient.updateApp(createdApp.id, {
      appName,
      scopes: ['open:ping:read'],
      rateLimitPerMinute: 3,
      remark: 'E2E 限流配额下调',
    });
    const burstResults = await Promise.all(
      Array.from({ length: 6 }, () =>
        callOpenPingSigned(reqCtx, e2eConfig.apiBaseUrl, {
          appKey: createdApp.appKey,
          appSecret: rotatedApp.appSecret,
        }),
      ),
    );
    expect(burstResults.some((item) => item.response.httpStatus === 429)).toBe(true);
    await openApiClient.updateApp(createdApp.id, {
      appName,
      scopes: ['open:ping:read'],
      rateLimitPerMinute: 600,
    });

    // 8. 场景 6：Webhook SSRF 内网/云元数据地址硬拦截（116015）与本地 302 重定向阻断
    await openApiClient.createWebhookExpectError(
      {
        webhookName: `e2e_ssrf_meta_${compact}`,
        targetUrl: 'https://169.254.169.254/latest/meta-data',
        subscribedEvents: ['system.user.deleted'],
      },
      [EXT_OPEN_PLATFORM_ERROR_CODES.WEBHOOK_URL_BLOCKED],
    );
    await openApiClient.createWebhookExpectError(
      {
        webhookName: `e2e_ssrf_lan_${compact}`,
        targetUrl: 'https://10.0.0.1/hook',
        subscribedEvents: ['system.user.deleted'],
      },
      [EXT_OPEN_PLATFORM_ERROR_CODES.WEBHOOK_URL_BLOCKED],
    );

    await mockClient.setRoute({
      path: '/hook/redirect',
      status: 302,
      location: 'http://169.254.169.254/latest/meta-data',
    });
    const redirectHook = await openApiClient.createWebhook({
      webhookName: `e2e_redir_${compact}`,
      targetUrl: redirectHookUrl,
      subscribedEvents: ['open.ping.test'],
      maxRetries: 0,
    });
    registerCleanup(async () => {
      await openApiClient.deleteWebhook(redirectHook.id).catch(() => {});
    });
    const redirectTestResult = await openApiClient.testWebhook(redirectHook.id);
    expect(redirectTestResult.success).toBe(false);
    expect(redirectTestResult.deliveryStatus).toBe('DEAD_LETTER');
    expect(redirectTestResult.failureCategory).toBe('REDIRECT_BLOCKED');

    // 9. 场景 4b & 7：创建 Webhook 主订阅 ➔ 测试推送（is_test=1 隔离）➔ 双密钥轮换（t=,v1=,v0=）& 吊销 ➔ 删用户真实事件到达
    await mockClient.setRoute({ path: '/hook/main', status: 200, body: '{"ok":true}' });
    await mockClient.reset({ resetRoutes: false });

    const createdHook = await createOpenWebhookThroughUi(page, targetVariant, {
      webhookName: `e2e_主订阅_${compact}`,
      targetUrl: mainHookUrl,
      subscribedEvents: ['open.ping.test', 'system.user.deleted'],
      maxRetries: 3,
      timeoutMs: 4000,
    });
    registerCleanup(async () => {
      await openApiClient.deleteWebhook(createdHook.id).catch(() => {});
    });

    const hookRowInDb = await db.queryOne<OpenWebhookDbRow>(
      'SELECT id, tenant_id, app_id, webhook_name, webhook_secret, secondary_secret, status, consecutive_failures, skipped_count FROM ext_open_webhook WHERE id = ? AND deleted = 0',
      [createdHook.id],
    );
    expect(hookRowInDb).not.toBeNull();
    assertSecretEncryptedInDb(
      hookRowInDb?.webhook_secret,
      createdHook.webhookSecret,
      'whsec_',
      'ext_open_webhook.webhook_secret',
    );

    const testDelivery1 = await triggerWebhookTestThroughUi(page, targetVariant, createdHook.id);
    expect(testDelivery1.success).toBe(true);
    const capturedTest1 = await mockClient.waitForRequest(
      (r) => getHeaderCaseInsensitive(r.headers, WEBHOOK_HEADERS.WEBHOOK_DELIVERY_ID).length > 0 &&
        JSON.stringify(r.parsedBody ?? {}).includes(testDelivery1.eventId),
      { path: '/hook/main', eventType: 'open.ping.test', description: '等待第一次测试推送到达 Mock' },
    );
    const sigVerify1 = verifyWebhookSignature({
      rawBody: capturedTest1.rawBody,
      webhookId: getHeaderCaseInsensitive(capturedTest1.headers, WEBHOOK_HEADERS.WEBHOOK_ID),
      timestampHeader: getHeaderCaseInsensitive(capturedTest1.headers, WEBHOOK_HEADERS.WEBHOOK_TIMESTAMP),
      signatureHeader: getHeaderCaseInsensitive(capturedTest1.headers, WEBHOOK_HEADERS.WEBHOOK_SIGNATURE),
      secrets: [createdHook.webhookSecret],
    });
    expect(sigVerify1.valid).toBe(true);
    expect(sigVerify1.matchedVersion).toBe('v1');

    // Webhook 轮换 24h 宽限期，验证出站同时携带 v1 与 v0
    const rotatedHook = await rotateOpenWebhookSecretThroughUi(
      page,
      targetVariant,
      createdHook.id,
      24,
    );
    const testDelivery2 = await triggerWebhookTestThroughUi(page, targetVariant, createdHook.id);
    expect(testDelivery2.success).toBe(true);
    const capturedTest2 = await mockClient.waitForRequest(
      (r) => JSON.stringify(r.parsedBody ?? {}).includes(testDelivery2.eventId),
      { path: '/hook/main', eventType: 'open.ping.test', description: '等待轮换后双签名测试推送到达' },
    );
    const sigHdr2 = getHeaderCaseInsensitive(capturedTest2.headers, WEBHOOK_HEADERS.WEBHOOK_SIGNATURE);
    expect(sigHdr2).toContain('v1=');
    expect(sigHdr2).toContain('v0=');
    expect(
      verifyWebhookSignature({
        rawBody: capturedTest2.rawBody,
        webhookId: getHeaderCaseInsensitive(capturedTest2.headers, WEBHOOK_HEADERS.WEBHOOK_ID),
        timestampHeader: getHeaderCaseInsensitive(capturedTest2.headers, WEBHOOK_HEADERS.WEBHOOK_TIMESTAMP),
        signatureHeader: sigHdr2,
        secrets: [rotatedHook.webhookSecret],
      }),
    ).toMatchObject({ valid: true, matchedVersion: 'v1' });
    expect(
      verifyWebhookSignature({
        rawBody: capturedTest2.rawBody,
        webhookId: getHeaderCaseInsensitive(capturedTest2.headers, WEBHOOK_HEADERS.WEBHOOK_ID),
        timestampHeader: getHeaderCaseInsensitive(capturedTest2.headers, WEBHOOK_HEADERS.WEBHOOK_TIMESTAMP),
        signatureHeader: sigHdr2,
        secrets: [createdHook.webhookSecret],
      }),
    ).toMatchObject({ valid: true, matchedVersion: 'v0' });

    // 吊销 Webhook 副密钥，确认仅剩 v1 且旧 whsec_ 不再通过
    await revokeOpenWebhookSecondarySecretThroughUi(page, targetVariant, createdHook.id);
    const testDelivery3 = await triggerWebhookTestThroughUi(page, targetVariant, createdHook.id);
    expect(testDelivery3.success).toBe(true);
    const capturedTest3 = await mockClient.waitForRequest(
      (r) => JSON.stringify(r.parsedBody ?? {}).includes(testDelivery3.eventId),
      { path: '/hook/main', eventType: 'open.ping.test', description: '等待吊销副密钥后测试推送到达' },
    );
    const sigHdr3 = getHeaderCaseInsensitive(capturedTest3.headers, WEBHOOK_HEADERS.WEBHOOK_SIGNATURE);
    expect(sigHdr3).not.toContain('v0=');
    expect(
      verifyWebhookSignature({
        rawBody: capturedTest3.rawBody,
        webhookId: getHeaderCaseInsensitive(capturedTest3.headers, WEBHOOK_HEADERS.WEBHOOK_ID),
        timestampHeader: getHeaderCaseInsensitive(capturedTest3.headers, WEBHOOK_HEADERS.WEBHOOK_TIMESTAMP),
        signatureHeader: sigHdr3,
        secrets: [createdHook.webhookSecret],
      }).valid,
    ).toBe(false);

    // 触发真实 UserDeletedEvent ➔ system.user.deleted 回调到达 + 零 PII 校验 + DB 台账校验
    const delOkUsername = `e2e_wh_ok_${compact}`;
    const delOkUserId = await tenantAdminApi.createTestUser({
      username: delOkUsername,
      nickname: 'Webhook删除测试员',
      deptId: rootDeptId!,
      roleIds: [],
      phone: '13800008881',
      email: `wh_ok_${compact}@example.com`.toLowerCase(),
    });
    await tenantAdminApi.deleteUsers([delOkUserId], [delOkUsername]);

    const capturedDelOk = await mockClient.waitForRequest(
      (r) => JSON.stringify(r.parsedBody ?? {}).includes(delOkUserId),
      { path: '/hook/main', eventType: 'system.user.deleted', description: '等待删用户事件回调到达' },
    );
    assertWebhookUserDeletedEnvelopeZeroPii(
      capturedDelOk.parsedBody,
      delOkUserId,
      tenantAId,
      'UserDeletedEvent',
    );
    expect(
      verifyWebhookSignature({
        rawBody: capturedDelOk.rawBody,
        webhookId: getHeaderCaseInsensitive(capturedDelOk.headers, WEBHOOK_HEADERS.WEBHOOK_ID),
        timestampHeader: getHeaderCaseInsensitive(capturedDelOk.headers, WEBHOOK_HEADERS.WEBHOOK_TIMESTAMP),
        signatureHeader: getHeaderCaseInsensitive(capturedDelOk.headers, WEBHOOK_HEADERS.WEBHOOK_SIGNATURE),
        secrets: [rotatedHook.webhookSecret],
      }),
    ).toMatchObject({ valid: true, matchedVersion: 'v1' });

    const delOkLogInDb = await pollDbOne<OpenWebhookLogDbRow>(
      db,
      "SELECT id, tenant_id, webhook_id, event_id, event_type, target_url_masked, payload_json, delivery_status, failure_category, http_status, resolved_ip, response_snippet, error_message, retry_count, max_retries, next_retry_time, is_test, replay_from_log_id FROM ext_open_webhook_log WHERE webhook_id = ? AND event_type = 'system.user.deleted' AND delivery_status = 'SUCCESS' AND is_test = 0 ORDER BY id DESC LIMIT 1",
      [createdHook.id],
      (row) => row.payload_json.includes(delOkUserId),
      '等待 system.user.deleted 成功投递日志落库',
    );
    await verifyWebhookLogDetailThroughUi(
      page,
      targetVariant,
      delOkLogInDb.id,
      delOkLogInDb.event_id,
    );

    // 10. 场景 8：500 PENDING_RETRY 退避 ➔ 死信不可变重放 ➔ 10 连败 CIRCUIT_OPEN 静默计数 ➔ 测试恢复 & 手动重置
    await mockClient.setRoute({
      path: '/hook/main',
      status: 500,
      body: '{"error":"downstream_500"}',
    });
    const retryUserName = `e2e_wh_rt_${compact}`;
    const retryUserId = await tenantAdminApi.createTestUser({
      username: retryUserName,
      nickname: 'Webhook重试用户',
      deptId: rootDeptId!,
      roleIds: [],
    });
    await tenantAdminApi.deleteUsers([retryUserId], [retryUserName]);
    await pollDbOne<OpenWebhookLogDbRow>(
      db,
      "SELECT id, tenant_id, webhook_id, event_id, event_type, target_url_masked, payload_json, delivery_status, failure_category, http_status, resolved_ip, response_snippet, error_message, retry_count, max_retries, next_retry_time, is_test, replay_from_log_id FROM ext_open_webhook_log WHERE webhook_id = ? AND delivery_status = 'PENDING_RETRY' AND is_test = 0 ORDER BY id DESC LIMIT 1",
      [createdHook.id],
      (row) => row.payload_json.includes(retryUserId) && row.next_retry_time !== null,
      '等待失败后进入 PENDING_RETRY 状态与退避计划',
    );

    // 调低 maxRetries=0 以便下一次失败直接落为 DEAD_LETTER，检验 UI 不可变重放
    await openApiClient.updateWebhook(createdHook.id, {
      webhookName: `e2e_主订阅_${compact}`,
      targetUrl: mainHookUrl,
      subscribedEvents: ['open.ping.test', 'system.user.deleted'],
      maxRetries: 0,
      timeoutMs: 4000,
    });
    const dlUserName = `e2e_wh_dl_${compact}`;
    const dlUserId = await tenantAdminApi.createTestUser({
      username: dlUserName,
      nickname: 'Webhook死信用户',
      deptId: rootDeptId!,
      roleIds: [],
    });
    await tenantAdminApi.deleteUsers([dlUserId], [dlUserName]);
    const deadLetterLog = await pollDbOne<OpenWebhookLogDbRow>(
      db,
      "SELECT id, tenant_id, webhook_id, event_id, event_type, target_url_masked, payload_json, delivery_status, failure_category, http_status, resolved_ip, response_snippet, error_message, retry_count, max_retries, next_retry_time, is_test, replay_from_log_id FROM ext_open_webhook_log WHERE webhook_id = ? AND delivery_status = 'DEAD_LETTER' AND is_test = 0 ORDER BY id DESC LIMIT 1",
      [createdHook.id],
      (row) => row.payload_json.includes(dlUserId),
      '等待 maxRetries=0 失败落入 DEAD_LETTER',
    );

    await mockClient.setRoute({ path: '/hook/main', status: 200, body: '{"replayed":true}' });
    const replaySnapCursor = (await mockClient.getRequests({ path: '/hook/main' })).reduce(
      (max, item) => Math.max(max, item.id),
      0,
    );
    const replayedVo = await replayWebhookLogThroughUi(page, targetVariant, deadLetterLog.id);
    expect(replayedVo.id).not.toBe(deadLetterLog.id);
    expect(replayedVo.replayFromLogId).toBe(deadLetterLog.id);
    expect(replayedVo.eventId).toBe(deadLetterLog.event_id);
    expect(replayedVo.deliveryStatus).toBe('SUCCESS');

    const origDeadLetterAfter = await db.queryOne<OpenWebhookLogDbRow>(
      'SELECT id, delivery_status FROM ext_open_webhook_log WHERE id = ?',
      [deadLetterLog.id],
    );
    expect(origDeadLetterAfter?.delivery_status).toBe('DEAD_LETTER');

    const capturedReplay: CapturedWebhookRequest = await mockClient.waitForRequest(
      (r) =>
        r.id > replaySnapCursor &&
        JSON.stringify(r.parsedBody ?? {}).includes(deadLetterLog.event_id),
      { path: '/hook/main', description: '等待不可变重放请求到达本地 Receiver' },
    );
    expect(capturedReplay.rawBody).toBe(deadLetterLog.payload_json);

    // 连续触发 10 次失败自动进入 CIRCUIT_OPEN
    await mockClient.setRoute({
      path: '/hook/main',
      status: 500,
      body: '{"error":"circuit_trip_500"}',
    });
    const tripUserIds: string[] = [];
    const tripUsernames: string[] = [];
    for (let idx = 1; idx <= 10; idx += 1) {
      const uname = `e2e_wh_cb${idx}_${compact}`;
      const uid = await tenantAdminApi.createTestUser({
        username: uname,
        nickname: `Webhook熔断触发${idx}`,
        deptId: rootDeptId!,
        roleIds: [],
      });
      tripUserIds.push(uid);
      tripUsernames.push(uname);
    }
    await tenantAdminApi.deleteUsers(tripUserIds, tripUsernames);

    const trippedHookRow = await pollDbOne<OpenWebhookDbRow>(
      db,
      'SELECT id, tenant_id, app_id, webhook_name, webhook_secret, secondary_secret, status, consecutive_failures, skipped_count FROM ext_open_webhook WHERE id = ?',
      [createdHook.id],
      (row) => row.status === 'CIRCUIT_OPEN' && Number(row.consecutive_failures) >= 10,
      '等待连续 10 次失败自动跃迁至 CIRCUIT_OPEN 熔断态',
      30_000,
    );
    expect(trippedHookRow.status).toBe('CIRCUIT_OPEN');

    // 熔断态禁止绕过复位直接 PUT ACTIVE（116017）
    await openApiClient.updateWebhookStatusExpectError(createdHook.id, 'ACTIVE', [
      EXT_OPEN_PLATFORM_ERROR_CODES.WEBHOOK_CIRCUIT_OPEN,
    ]);

    // 熔断期内再触发事件仅累加 skipped_count 不增写日志表
    const countBeforeSkipRow = await db.queryOne<{ cnt: string | number }>(
      'SELECT COUNT(*) AS cnt FROM ext_open_webhook_log WHERE webhook_id = ?',
      [createdHook.id],
    );
    const logsCountBeforeSkip = Number(countBeforeSkipRow?.cnt ?? 0);

    const skippedUname = `e2e_wh_skip_${compact}`;
    const skippedUid = await tenantAdminApi.createTestUser({
      username: skippedUname,
      nickname: 'Webhook熔断跳过用户',
      deptId: rootDeptId!,
      roleIds: [],
    });
    await tenantAdminApi.deleteUsers([skippedUid], [skippedUname]);

    await pollDbOne<OpenWebhookDbRow>(
      db,
      'SELECT id, tenant_id, app_id, webhook_name, webhook_secret, secondary_secret, status, consecutive_failures, skipped_count FROM ext_open_webhook WHERE id = ?',
      [createdHook.id],
      (row) => Number(row.skipped_count) >= 1,
      '等待熔断静默跳过计数 skipped_count >= 1',
    );
    const countAfterSkipRow = await db.queryOne<{ cnt: string | number }>(
      'SELECT COUNT(*) AS cnt FROM ext_open_webhook_log WHERE webhook_id = ?',
      [createdHook.id],
    );
    expect(Number(countAfterSkipRow?.cnt ?? 0)).toBe(logsCountBeforeSkip);

    // 恢复 Mock Receiver 返回 200：UI 测试连通（is_test=1 仍允许测试且状态保持 CIRCUIT_OPEN），再手动重置熔断恢复 ACTIVE
    await mockClient.setRoute({ path: '/hook/main', status: 200, body: '{"recovered":true}' });
    const recoveryTestVo = await triggerWebhookTestThroughUi(page, targetVariant, createdHook.id);
    expect(recoveryTestVo.success).toBe(true);

    await resetWebhookCircuitThroughUi(page, targetVariant, createdHook.id);
    const resetHookDb = await pollDbOne<OpenWebhookDbRow>(
      db,
      'SELECT id, tenant_id, app_id, webhook_name, webhook_secret, secondary_secret, status, consecutive_failures, skipped_count FROM ext_open_webhook WHERE id = ?',
      [createdHook.id],
      (row) =>
        row.status === 'ACTIVE' &&
        Number(row.consecutive_failures) === 0 &&
        Number(row.skipped_count) === 0,
      '等待手动重置熔断后恢复 ACTIVE 并清零计数',
    );
    expect(resetHookDb.status).toBe('ACTIVE');

    // 验证恢复后正式事件重新正常投递
    const finalUname = `e2e_wh_rec_${compact}`;
    const finalUid = await tenantAdminApi.createTestUser({
      username: finalUname,
      nickname: 'Webhook恢复验收用户',
      deptId: rootDeptId!,
      roleIds: [],
    });
    await tenantAdminApi.deleteUsers([finalUid], [finalUname]);

    const capturedRecovered = await mockClient.waitForRequest(
      (r) => JSON.stringify(r.parsedBody ?? {}).includes(finalUid),
      { path: '/hook/main', eventType: 'system.user.deleted', description: '等待熔断恢复后事件正常送达' },
    );
    assertWebhookUserDeletedEnvelopeZeroPii(
      capturedRecovered.parsedBody,
      finalUid,
      tenantAId,
      '恢复后删除用户事件',
    );

    invariants.assertClean();
  });
});
