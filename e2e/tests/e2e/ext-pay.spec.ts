import { request as playwrightRequest } from '@playwright/test';
import {
  SolidApiClient,
  type RouteMenuResponse,
} from '../../src/clients/api-client';
import { assertCloudInternalShellsReady } from '../../src/clients/cloud-probe-client';
import {
  ExtPayApiClient,
  sendRawPublicNotify,
} from '../../src/clients/ext-pay-api-client';
import { RbacApiClient, type MenuTreeNode } from '../../src/clients/rbac-api-client';
import { TenantGovernanceApi } from '../../src/clients/tenant-api-client';
import { assertSameTokenRejected } from '../../src/core/cloud-parity-rules';
import {
  EXT_PAY_CODES,
  EXT_PAY_EXTENSION_ID,
  EXT_PAY_MENU_IDS,
  EXT_PAY_TABLES,
  assertPayMerchantNoPlainSecretLeak,
  assertPaySnowflakeStringIds,
  assertRawNotifyNotResultEnvelope,
  buildReconcileCsv,
  buildReconcileGzip,
  buildReconcileZip,
  buildSignedMockNotifyRequest,
  extractNotifyTokenFromUrl,
  generateTestRsaFixtures,
} from '../../src/core/ext-pay-rules';
import { expect, test } from '../../src/fixtures/test-fixtures';
import {
  loginForPayThroughUi,
  openExtPayPage,
  runSandboxMockPayFlowThroughUi,
  verifyPayRemainingTabsThroughUi,
  verifyPayTabsAndMerchantDrawerUi,
} from '../../src/pages/ext-pay-actions';
import { preflightTenantMode } from '../../src/pages/tenant-actions';

/**
 * 工单 `#288` `ext-pay` 统一商业支付中心离线零密钥双态双端 E2E 黑盒闭环验收（`@ext-pay`）：
 * 零真实商户密钥、零公网访问、零服务端测试后门贯通 Cloud `SA-SAME-TOKEN` 零信任、
 * 套餐门控（`65000~65011`）、PKCS#1/PEM 强校验与写后只读双列隔离、
 * 停用阻新保在途与并发防超退（`126012` / `PARTIAL -> FULL`）、
 * `MOCK` HMAC-SHA256 验签防重放/篡改/未知及停用租户拒收、
 * 三源对账（`CSV` / `ZIP` / `GZIP` + `MOCK_GENERATE` 补账与人工核销及重跑 `is_latest=0`）、
 * Cloud 网关 `application/x-www-form-urlencoded` 与 `Wechatpay-*` 请求头零篡改透传，
 * 以及双端（`admin-web` / `admin-web-vben`）五页签与 `<svg>` 二维码沙箱收银交互。
 *
 * @author Ateng
 * @since 2026-12-17
 */

function collectMenuIdsWithOptions(
  nodes: Array<RouteMenuResponse | MenuTreeNode>,
  includeExtPay: boolean,
): string[] {
  const paySet = new Set<string>(EXT_PAY_MENU_IDS);
  const collected = new Set<string>();
  const walk = (list: Array<RouteMenuResponse | MenuTreeNode>): void => {
    for (const node of list) {
      if (node.platformOnly === true) {
        continue;
      }
      const id = String(node.id);
      if (includeExtPay || !paySet.has(id)) {
        collected.add(id);
      }
      if (Array.isArray(node.children) && node.children.length > 0) {
        walk(node.children);
      }
    }
  };
  walk(nodes);
  if (includeExtPay) {
    for (const id of EXT_PAY_MENU_IDS) {
      collected.add(id);
    }
  }
  return Array.from(collected);
}

test.describe('ext-pay 统一商业支付中心离线零密钥双态双端黑盒闭环 @ext-pay', () => {
  test('贯通 Cloud 零信任、五组离线支付场景、三源对账与双端 SVG 沙箱收银 UI', async ({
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
    const anonNotifyCtx = await playwrightRequest.newContext();
    registerCleanup(async () => reqCtx.dispose());
    registerCleanup(async () => anonNotifyCtx.dispose());

    const baseApi = new SolidApiClient(reqCtx, e2eConfig.apiBaseUrl);
    await preflightTenantMode(baseApi, true);

    if (e2eConfig.serverMode === 'cloud') {
      await assertCloudInternalShellsReady(
        reqCtx,
        e2eConfig.cloudAuthUrl,
        e2eConfig.cloudSystemUrl,
      );
      for (const directEndpoint of [
        '/admin/ext/pay/merchants/page',
        '/admin/ext/pay/orders/page',
        '/public/ext/pay/notify/mock/probe_token_24chars_0000',
      ]) {
        const method = directEndpoint.startsWith('/public/') ? 'POST' : 'GET';
        const directResp = await reqCtx.fetch(
          `${e2eConfig.cloudSystemUrl.replace(/\/+$/, '')}${directEndpoint}`,
          { method, timeout: 10_000 },
        );
        const directBodyText = await directResp.text();
        assertSameTokenRejected(
          { status: directResp.status(), headers: directResp.headers(), bodyText: directBodyText },
          `Cloud 内部壳直击 ${directEndpoint}`,
        );
      }
      await baseApi.callExpectBizError('GET', '/admin/ext/pay/merchants/page', [401]);
    }

    // 0. 超管登录校验 `pay` 扩展激活与 Flyway 250 物理 6 表建齐
    const superLogin = await baseApi.login({
      username: e2eConfig.adminUsername,
      password: e2eConfig.adminPassword,
      tenantCode: '000000',
    });
    const superApi = baseApi.withAuth(superLogin.tokenValue, '0');
    const superPay = new ExtPayApiClient(superApi, reqCtx, e2eConfig.apiBaseUrl, {
      token: superLogin.tokenValue,
      tenantId: '0',
    });
    registerCleanup(async () => {
      await superApi.logout().catch(() => {});
    });

    const superProfile = await superApi.getAuthInfo();
    expect(superProfile.enabledExtensions).toContain(EXT_PAY_EXTENSION_ID);

    const existingTableRows = await db.queryAll<{ cnt: number }>(
      `SELECT COUNT(*) AS cnt FROM information_schema.tables WHERE table_name IN (${EXT_PAY_TABLES.map(() => '?').join(',')})`,
      [...EXT_PAY_TABLES],
    );
    expect(Number(existingTableRows[0]?.cnt ?? 0)).toBeGreaterThanOrEqual(EXT_PAY_TABLES.length);

    // 1. 准备租户套餐门控对照租户 A（无 65000~65011）、主测试租户 B（全权限）与对照租户 C
    const suffix = `${targetVariant === 'admin-web-vben' ? 'vb' : 'aw'}_${Date.now().toString(36)}`;
    const rbacSuper = new RbacApiClient(superApi);
    const tenantGov = new TenantGovernanceApi(superApi);
    const grantableTree = await rbacSuper.getRoleGrantableMenuTree();

    const noPayPkgId = await tenantGov.createTestPackage({
      packageName: `e2e_pay_off_${suffix}`,
      menuIds: collectMenuIdsWithOptions(grantableTree, false),
    });
    const payPkgId = await tenantGov.createTestPackage({
      packageName: `e2e_pay_on_${suffix}`,
      menuIds: collectMenuIdsWithOptions(grantableTree, true),
    });
    registerCleanup(async () => {
      await tenantGov.deletePackages([payPkgId, noPayPkgId]).catch(() => {});
    });

    const tenantPwd = 'E2ePaySecret@2026';
    const tenantCodeA = `e2e_pa_${suffix}`.slice(0, 24);
    const tenantAdminA = `e2e_pa_adm_${suffix}`;
    const tenantA = await tenantGov.createTestTenant({
      tenantCode: tenantCodeA,
      tenantName: `e2e_pay_off_tenant_${suffix}`,
      packageId: noPayPkgId,
      accountCount: 10,
      adminUsername: tenantAdminA,
      adminPassword: tenantPwd,
    });
    registerCleanup(async () => {
      await tenantGov.deleteTestTenants([tenantA.tenantId], [tenantCodeA]).catch(() => {});
    });

    const tenantALogin = await baseApi.login({
      username: tenantAdminA,
      password: tenantPwd,
      tenantCode: tenantCodeA,
    });
    const tAApi = baseApi.withAuth(tenantALogin.tokenValue, tenantA.tenantId);
    registerCleanup(async () => {
      await tAApi.logout().catch(() => {});
    });
    const tAProfile = await tAApi.getAuthInfo();
    expect(tAProfile.enabledExtensions).not.toContain(EXT_PAY_EXTENSION_ID);
    await tAApi.callExpectBizError('GET', '/admin/ext/pay/merchants/page', [403]);

    const tenantCodeB = `e2e_pb_${suffix}`.slice(0, 24);
    const tenantAdminB = `e2e_pb_adm_${suffix}`;
    const tenantB = await tenantGov.createTestTenant({
      tenantCode: tenantCodeB,
      tenantName: `e2e_pay_on_tenant_${suffix}`,
      packageId: payPkgId,
      accountCount: 15,
      adminUsername: tenantAdminB,
      adminPassword: tenantPwd,
    });
    registerCleanup(async () => {
      await tenantGov.deleteTestTenants([tenantB.tenantId], [tenantCodeB]).catch(() => {});
    });
    const tenantBLogin = await baseApi.login({
      username: tenantAdminB,
      password: tenantPwd,
      tenantCode: tenantCodeB,
    });
    const tBApi = baseApi.withAuth(tenantBLogin.tokenValue, tenantB.tenantId);
    const tBPay = new ExtPayApiClient(tBApi, reqCtx, e2eConfig.apiBaseUrl, {
      token: tenantBLogin.tokenValue,
      tenantId: tenantB.tenantId,
    });
    registerCleanup(async () => {
      await tBApi.logout().catch(() => {});
    });

    const tenantCodeC = `e2e_pc_${suffix}`.slice(0, 24);
    const tenantAdminC = `e2e_pc_adm_${suffix}`;
    const tenantC = await tenantGov.createTestTenant({
      tenantCode: tenantCodeC,
      tenantName: `e2e_pay_iso_tenant_${suffix}`,
      packageId: payPkgId,
      accountCount: 10,
      adminUsername: tenantAdminC,
      adminPassword: tenantPwd,
    });
    registerCleanup(async () => {
      await tenantGov.deleteTestTenants([tenantC.tenantId], [tenantCodeC]).catch(() => {});
    });
    const tenantCLogin = await baseApi.login({
      username: tenantAdminC,
      password: tenantPwd,
      tenantCode: tenantCodeC,
    });
    const tCApi = baseApi.withAuth(tenantCLogin.tokenValue, tenantC.tenantId);
    const tCPay = new ExtPayApiClient(tCApi, reqCtx, e2eConfig.apiBaseUrl, {
      token: tenantCLogin.tokenValue,
      tenantId: tenantC.tenantId,
    });
    registerCleanup(async () => {
      await tCApi.logout().catch(() => {});
    });

    // ==================== 场景 1：商户校验、双列脱敏留空编辑、模式切换擦除、令牌轮换与有单禁删 ====================
    const rsa = generateTestRsaFixtures();
    const wxApiV3Key = 'E2eTestWechatApiV3Key32Bytes0001';
    const alipayCode = `ali_${suffix}`.slice(0, 32);
    const wxCode = `wx_${suffix}`.slice(0, 32);
    const mockCode = `mock_main_${suffix}`.slice(0, 32);
    const mockSecret = `e2e_mock_hmac_${suffix}_0123456789`;

    // 1.1 微信商户 PKCS#1 私钥与非 32 字节 APIv3Key 强阻断 (126005)
    await tBPay.createMerchantExpectError(
      {
        merchantName: '非法PKCS1微信商户',
        merchantCode: wxCode,
        channelType: 'WECHAT_PAY',
        publicConfig: {
          appId: 'wx_e2e_app_001',
          mchId: '1900000001',
          merchantSerialNumber: 'SER0001',
          verifyMode: 'PUBLIC_KEY',
          wechatPayPublicKeyId: 'PUB_KEY_ID_001',
        },
        secretConfig: {
          privateKeyPem: rsa.pkcs1PrivateKeyPem,
          apiV3Key: wxApiV3Key,
          wechatPayPublicKey: rsa.spkiPublicKeyPem,
        },
      },
      [EXT_PAY_CODES.CREDENTIAL_FORMAT_INVALID],
    );
    await tBPay.createMerchantExpectError(
      {
        merchantName: '非法APIv3长度微信商户',
        merchantCode: wxCode,
        channelType: 'WECHAT_PAY',
        publicConfig: {
          appId: 'wx_e2e_app_001',
          mchId: '1900000001',
          merchantSerialNumber: 'SER0001',
          verifyMode: 'PUBLIC_KEY',
          wechatPayPublicKeyId: 'PUB_KEY_ID_001',
        },
        secretConfig: {
          privateKeyPem: rsa.pkcs8PrivateKeyPem,
          apiV3Key: 'short-16-bytes',
          wechatPayPublicKey: rsa.spkiPublicKeyPem,
        },
      },
      [EXT_PAY_CODES.CREDENTIAL_FORMAT_INVALID],
    );

    // 1.2 合规新增微信 PUBLIC_KEY 商户 -> DB 加密不落明文 & 详情零回显明文
    const wxMerchant = await tBPay.createMerchant({
      merchantName: `微信测试商户_${suffix}`,
      merchantCode: wxCode,
      channelType: 'WECHAT_PAY',
      publicConfig: {
        appId: 'wx_e2e_app_001',
        mchId: '1900000001',
        merchantSerialNumber: 'SER0001',
        verifyMode: 'PUBLIC_KEY',
        wechatPayPublicKeyId: 'PUB_KEY_ID_001',
      },
      secretConfig: {
        privateKeyPem: rsa.pkcs8PrivateKeyPem,
        apiV3Key: wxApiV3Key,
        wechatPayPublicKey: rsa.spkiPublicKeyPem,
      },
      isDefault: false,
      enabled: true,
    });
    assertPaySnowflakeStringIds(wxMerchant as unknown as Record<string, unknown>, ['id'], 'wxMerchant');
    assertPayMerchantNoPlainSecretLeak(
      wxMerchant,
      [rsa.rawPkcs8PrivateKeyBase64, wxApiV3Key, rsa.rawSpkiPublicKeyBase64],
      '微信商户创建回执',
    );
    expect(wxMerchant.secretStatus.privateKeyPemConfigured).toBe(true);
    expect(wxMerchant.secretStatus.apiV3KeyConfigured).toBe(true);
    expect(wxMerchant.secretStatus.wechatPayPublicKeyConfigured).toBe(true);

    const wxDbRow = await db.queryOne<{ secret_config_json: string }>(
      'SELECT secret_config_json FROM ext_pay_merchant WHERE id = ?',
      [wxMerchant.id],
    );
    expect(wxDbRow?.secret_config_json).toBeTruthy();
    expect(wxDbRow?.secret_config_json).not.toContain(wxApiV3Key);
    expect(wxDbRow?.secret_config_json).not.toContain(rsa.rawPkcs8PrivateKeyBase64);

    // 1.3 留空编辑改名不丢失既有敏感凭据 + PUBLIC_KEY 切至 AUTO_CERT 自动擦除废弃平台公钥
    const wxRenamed = await tBPay.updateMerchant(wxMerchant.id, {
      merchantName: `微信改名_${suffix}`,
      publicConfig: { ...wxMerchant.publicConfig },
    });
    expect(wxRenamed.secretStatus.privateKeyPemConfigured).toBe(true);
    expect(wxRenamed.secretStatus.apiV3KeyConfigured).toBe(true);
    expect(wxRenamed.secretStatus.wechatPayPublicKeyConfigured).toBe(true);

    const wxSwitched = await tBPay.updateMerchant(wxMerchant.id, {
      merchantName: `微信自动证书_${suffix}`,
      publicConfig: {
        ...wxMerchant.publicConfig,
        verifyMode: 'AUTO_CERT',
      },
    });
    expect(wxSwitched.verifyMode).toBe('AUTO_CERT');
    expect(wxSwitched.secretStatus.wechatPayPublicKeyConfigured).toBe(false);
    expect(wxSwitched.secretStatus.privateKeyPemConfigured).toBe(true);

    // 1.4 新增支付宝普通公钥商户 -> 切证书模式传非法 PEM 拦截 126005
    const alipayMerchant = await tBPay.createMerchant({
      merchantName: `支付宝测试商户_${suffix}`,
      merchantCode: alipayCode,
      channelType: 'ALIPAY',
      publicConfig: {
        appId: '2021000199990001',
        signType: 'RSA2',
        certMode: false,
      },
      secretConfig: {
        privateKey: rsa.pkcs8PrivateKeyPem,
        alipayPublicKey: rsa.spkiPublicKeyPem,
      },
      isDefault: false,
      enabled: true,
    });
    await tBPay.updateMerchantExpectError(
      alipayMerchant.id,
      {
        merchantName: `支付宝测试商户_${suffix}`,
        publicConfig: { ...alipayMerchant.publicConfig, certMode: true },
        secretConfig: {
          appCertContent: rsa.invalidCertPem,
          alipayCertContent: rsa.invalidCertPem,
          alipayRootCertContent: rsa.invalidCertPem,
        },
      },
      [EXT_PAY_CODES.CREDENTIAL_FORMAT_INVALID],
    );

    // 1.5 真实渠道沙箱超 1.00 元强阻断 (126019)
    await tBPay.createSandboxOrderExpectError(
      { merchantId: wxMerchant.id, tradeScene: 'NATIVE', amount: '1.01' },
      [EXT_PAY_CODES.SANDBOX_REAL_AMOUNT_EXCEEDED],
    );

    // 1.6 创建主 MOCK 商户（默认 isDefault=true）与无流水临时 MOCK 商户；验证令牌轮换与无单删除
    const mockMerchantInitial = await tBPay.createMerchant({
      merchantName: `MOCK主商户_${suffix}`,
      merchantCode: mockCode,
      channelType: 'MOCK',
      publicConfig: { defaultExpireMinutes: 30 },
      secretConfig: { mockSecret },
      isDefault: true,
      enabled: true,
    });
    assertPayMerchantNoPlainSecretLeak(mockMerchantInitial, [mockSecret], 'MOCK商户创建回执');
    const oldNotifyToken = extractNotifyTokenFromUrl(mockMerchantInitial.notifyUrl);
    const mockMerchant = await tBPay.rotateNotifyToken(mockMerchantInitial.id);
    const activeMockToken = extractNotifyTokenFromUrl(mockMerchant.notifyUrl);
    expect(activeMockToken).not.toBe(oldNotifyToken);

    const oldTokenNotify = buildSignedMockNotifyRequest(mockSecret, {
      eventType: 'PAYMENT',
      payOrderNo: 'PO_NON_EXISTENT',
    });
    const oldTokenResp = await sendRawPublicNotify(
      anonNotifyCtx,
      e2eConfig.apiBaseUrl,
      'mock',
      oldNotifyToken,
      {
        body: oldTokenNotify.rawBody,
        contentType: 'application/json;charset=utf-8',
        headers: oldTokenNotify.headers,
      },
    );
    expect(oldTokenResp.status).toBe(400);

    const tempMerchant = await tBPay.createMerchant({
      merchantName: `临时待删MOCK_${suffix}`,
      merchantCode: `tmp_${suffix}`.slice(0, 32),
      channelType: 'MOCK',
      isDefault: false,
      enabled: true,
    });
    await tBPay.deleteMerchants([tempMerchant.id]);
    await tBPay.getMerchantDetailExpectError(tempMerchant.id, [EXT_PAY_CODES.MERCHANT_NOT_FOUND]);

    // 1.7 跨租户访问租户 B 商户拦截 (126001)
    await tCPay.getMerchantDetailExpectError(mockMerchant.id, [EXT_PAY_CODES.MERCHANT_NOT_FOUND]);

    // ==================== 场景 2：双端 SVG 二维码沙箱收银 UI + 防伪回调幂等/篡改/未知及停用租户拒收 ====================
    await loginForPayThroughUi(page, targetVariant, {
      tenantCode: tenantCodeB,
      username: tenantAdminB,
      password: tenantPwd,
    });
    await openExtPayPage(page, targetVariant);
    await verifyPayTabsAndMerchantDrawerUi(page, targetVariant, mockMerchant.id);

    const uiSandboxRes = await runSandboxMockPayFlowThroughUi(page, targetVariant, {
      amount: '8.88',
    });
    const uiOrders = await tBPay.pageOrders({ payOrderNo: uiSandboxRes.payOrderNo });
    const uiOrderItem = uiOrders.records.find((r) => r.payOrderNo === uiSandboxRes.payOrderNo);
    expect(uiOrderItem).toBeDefined();
    expect(uiOrderItem?.status).toBe('SUCCESS');
    assertPaySnowflakeStringIds(
      uiOrderItem as unknown as Record<string, unknown>,
      ['id', 'merchantId'],
      'UI沙箱支付单',
    );
    const serverBillDate = uiOrderItem!.createTime.slice(0, 10);

    // 2.1 对已支付 UI 试单发送重复合法 HMAC 通知 -> 200 原生应答 & 日志 IGNORED_DUPLICATE
    const dupNotify = buildSignedMockNotifyRequest(mockSecret, {
      eventType: 'PAYMENT',
      payOrderNo: uiSandboxRes.payOrderNo,
      channelTradeNo: `MOCK_TX_DUP_${uiSandboxRes.payOrderNo}`,
      amount: '8.88',
      payerIdentity: 'e2e_mock_payer',
    });
    const dupResp = await sendRawPublicNotify(
      anonNotifyCtx,
      e2eConfig.apiBaseUrl,
      'mock',
      activeMockToken,
      {
        body: dupNotify.rawBody,
        contentType: 'application/json;charset=utf-8',
        headers: dupNotify.headers,
      },
    );
    expect(dupResp.status).toBe(200);
    assertRawNotifyNotResultEnvelope(dupResp.bodyText, 'mock', '重复支付通知');

    const dupLogs = await tBPay.pageNotifyLogs({ payOrderNo: uiSandboxRes.payOrderNo });
    expect(
      dupLogs.records.some(
        (l) => l.verifyStatus === 'VERIFIED' && l.processStatus === 'IGNORED_DUPLICATE',
      ),
    ).toBe(true);
    const dupLogItem = dupLogs.records.find(
      (l) => l.verifyStatus === 'VERIFIED' && l.processStatus === 'IGNORED_DUPLICATE',
    );
    expect(dupLogItem?.replayable).toBe(false);
    await tBPay.replayNotifyLogExpectError(dupLogItem!.id, [
      EXT_PAY_CODES.NOTIFY_REPLAY_NOT_ALLOWED,
    ]);

    // 2.2 篡改签名直投 -> 400 FAIL & VERIFY_FAILED，禁止重放 (126017)
    const badSigNotify = buildSignedMockNotifyRequest(
      mockSecret,
      {
        eventType: 'PAYMENT',
        payOrderNo: uiSandboxRes.payOrderNo,
        amount: '8.88',
      },
      { tamperSignature: true },
    );
    const badSigResp = await sendRawPublicNotify(
      anonNotifyCtx,
      e2eConfig.apiBaseUrl,
      'mock',
      activeMockToken,
      {
        body: badSigNotify.rawBody,
        contentType: 'application/json;charset=utf-8',
        headers: badSigNotify.headers,
      },
    );
    expect(badSigResp.status).toBe(400);
    assertRawNotifyNotResultEnvelope(badSigResp.bodyText, 'mock', '篡改签名应答');

    const badSigLogs = await tBPay.pageNotifyLogs({
      merchantId: mockMerchant.id,
      verifyStatus: 'VERIFY_FAILED',
    });
    expect(badSigLogs.records.length).toBeGreaterThanOrEqual(1);
    const latestBadSig = badSigLogs.records[0]!;
    expect(latestBadSig.replayable).toBe(false);
    await tBPay.replayNotifyLogExpectError(latestBadSig.id, [
      EXT_PAY_CODES.NOTIFY_REPLAY_NOT_ALLOWED,
    ]);

    // 2.3 未知令牌 & 已支付关单 (126010) & 有流水商户禁删 (126004)
    const unknownTokenResp = await sendRawPublicNotify(
      anonNotifyCtx,
      e2eConfig.apiBaseUrl,
      'mock',
      'UnknownToken_NotExist_24',
      {
        body: dupNotify.rawBody,
        contentType: 'application/json;charset=utf-8',
        headers: dupNotify.headers,
      },
    );
    expect(unknownTokenResp.status).toBe(400);
    await tBPay.closeOrderExpectError(uiOrderItem!.id, [EXT_PAY_CODES.ORDER_STATE_NOT_ALLOWED]);
    await tBPay.deleteMerchantsExpectError([mockMerchant.id], [EXT_PAY_CODES.MERCHANT_HAS_ORDERS]);

    // 2.4 租户 C 建 MOCK 商户与在途订单后停用租户 C -> 向其合法令牌投递回调必须 REJECTED
    const cSecret = `e2e_c_mock_${suffix}_0123456789`;
    const cMock = await tCPay.createMerchant({
      merchantName: `租户C商户_${suffix}`,
      merchantCode: `mc_${suffix}`.slice(0, 32),
      channelType: 'MOCK',
      secretConfig: { mockSecret: cSecret },
      isDefault: true,
      enabled: true,
    });
    const cToken = extractNotifyTokenFromUrl(cMock.notifyUrl);
    const cOrder = await tCPay.createSandboxOrder({
      merchantId: cMock.id,
      tradeScene: 'NATIVE',
      amount: '5.00',
    });
    await tenantGov.updateTestTenantStatus(tenantC.tenantId, 1);

    const cSigned = buildSignedMockNotifyRequest(cSecret, {
      eventType: 'PAYMENT',
      payOrderNo: cOrder.payOrderNo,
      channelTradeNo: `MOCK_TX_${cOrder.payOrderNo}`,
      amount: '5.00',
    });
    const cNotifyResp = await sendRawPublicNotify(
      anonNotifyCtx,
      e2eConfig.apiBaseUrl,
      'mock',
      cToken,
      {
        body: cSigned.rawBody,
        contentType: 'application/json;charset=utf-8',
        headers: cSigned.headers,
      },
    );
    expect(cNotifyResp.status).toBe(400);
    assertRawNotifyNotResultEnvelope(cNotifyResp.bodyText, 'mock', '停用租户回调拒收');
    const cOrderDbAfter = await db.queryOne<{ status: string }>(
      'SELECT status FROM ext_pay_order WHERE pay_order_no = ?',
      [cOrder.payOrderNo],
    );
    expect(cOrderDbAfter?.status).toBe('WAITING');

    // ==================== 场景 3：停用商户阻新保在途、部分/并发防超退与全额退款 ====================
    const inFlightWait = await tBPay.createSandboxOrder({
      merchantId: mockMerchant.id,
      tradeScene: 'NATIVE',
      amount: '10.00',
      subject: `在途待付_${suffix}`,
    });
    const inFlightPaidCreate = await tBPay.createSandboxOrder({
      merchantId: mockMerchant.id,
      tradeScene: 'NATIVE',
      amount: '10.00',
      subject: `在途已付待退_${suffix}`,
    });
    await tBPay.triggerSandboxMockNotify({
      payOrderNo: inFlightPaidCreate.payOrderNo,
      eventType: 'PAYMENT',
    });
    const inFlightOrdersPage = await tBPay.pageOrders({ payOrderNo: inFlightPaidCreate.payOrderNo });
    const inFlightPaidRow = inFlightOrdersPage.records.find(
      (o) => o.payOrderNo === inFlightPaidCreate.payOrderNo,
    )!;
    expect(inFlightPaidRow.status).toBe('SUCCESS');

    // 停用主 MOCK 商户
    const disabledMock = await tBPay.updateMerchantStatus(mockMerchant.id, false);
    expect(disabledMock.enabled).toBe(false);

    // 3.1 停用商户严禁开新单 (126003)
    await tBPay.createSandboxOrderExpectError(
      { merchantId: mockMerchant.id, tradeScene: 'NATIVE', amount: '2.00' },
      [EXT_PAY_CODES.MERCHANT_DISABLED],
    );

    // 3.2 停用商户仍放行在途待付订单异步回调并完成入账结算
    const inFlightSigned = buildSignedMockNotifyRequest(mockSecret, {
      eventType: 'PAYMENT',
      payOrderNo: inFlightWait.payOrderNo,
      channelTradeNo: `MOCK_TX_${inFlightWait.payOrderNo}`,
      amount: '10.00',
      payerIdentity: 'e2e_inflight_payer',
    });
    const inFlightNotifyResp = await sendRawPublicNotify(
      anonNotifyCtx,
      e2eConfig.apiBaseUrl,
      'mock',
      activeMockToken,
      {
        body: inFlightSigned.rawBody,
        contentType: 'application/json;charset=utf-8',
        headers: inFlightSigned.headers,
      },
    );
    expect(inFlightNotifyResp.status).toBe(200);
    const waitList = await tBPay.pageOrders({ payOrderNo: inFlightWait.payOrderNo });
    expect(waitList.records[0]?.status).toBe('SUCCESS');

    // 3.3 停用商户放行在途订单部分退款、并发防超退 (126012) 与全额收口 (PARTIAL -> FULL)
    const partialRefund = await tBPay.createRefund({
      payOrderNo: inFlightPaidCreate.payOrderNo,
      refundAmount: '4.00',
      outRefundBizNo: `rf_p1_${suffix}`,
      reason: 'E2E部分退款',
    });
    expect(partialRefund.status).toBe('SUCCESS');
    assertPaySnowflakeStringIds(
      partialRefund as unknown as Record<string, unknown>,
      ['id', 'payOrderId', 'merchantId'],
      '部分退款单',
    );
    const afterPartialDetail = await tBPay.getOrderDetail(inFlightPaidRow.id);
    expect(afterPartialDetail.refundStatus).toBe('PARTIAL');
    expect(afterPartialDetail.refundedAmount).toBe('4.00');
    expect(afterPartialDetail.refundableAmount).toBe('6.00');

    // 并发发起两笔 4.00 元退款（合计 8.00 > 剩余 6.00）：至多成功 1 笔，其余必受单订单锁或超额防线拦截
    const [concA, concB] = await Promise.all([
      tBPay.createRefundRaw({
        payOrderNo: inFlightPaidCreate.payOrderNo,
        refundAmount: '4.00',
        outRefundBizNo: `rf_c1_${suffix}`,
        reason: 'E2E并发退款A',
      }),
      tBPay.createRefundRaw({
        payOrderNo: inFlightPaidCreate.payOrderNo,
        refundAmount: '4.00',
        outRefundBizNo: `rf_c2_${suffix}`,
        reason: 'E2E并发退款B',
      }),
    ]);
    const concResults = [concA, concB];
    const okCount = concResults.filter((r) => r.envelope.code === 200).length;
    const blockedResults = concResults.filter((r) => r.envelope.code !== 200);
    expect(okCount).toBeLessThanOrEqual(1);
    expect(blockedResults.length).toBeGreaterThanOrEqual(1);
    for (const blk of blockedResults) {
      expect([EXT_PAY_CODES.REFUND_AMOUNT_EXCEEDED, EXT_PAY_CODES.CONCURRENT_LOCK_BUSY]).toContain(
        blk.envelope.code,
      );
    }

    const afterConcDetail = await tBPay.getOrderDetail(inFlightPaidRow.id);
    const remaining = Number(afterConcDetail.refundableAmount);
    expect(remaining).toBeGreaterThanOrEqual(2);
    await tBPay.createRefund({
      payOrderNo: inFlightPaidCreate.payOrderNo,
      refundAmount: remaining.toFixed(2),
      outRefundBizNo: `rf_full_${suffix}`,
      reason: 'E2E退清余额',
    });
    const fullRefundDetail = await tBPay.getOrderDetail(inFlightPaidRow.id);
    expect(fullRefundDetail.refundStatus).toBe('FULL');
    expect(fullRefundDetail.refundableAmount).toBe('0.00');
    expect(fullRefundDetail.refundedAmount).toBe('10.00');

    await tBPay.createRefundExpectError(
      { payOrderNo: inFlightPaidCreate.payOrderNo, refundAmount: '0.01' },
      [EXT_PAY_CODES.REFUND_AMOUNT_EXCEEDED],
    );

    // 重新启用主 MOCK 商户并准备一笔未支付订单用于对账 STATUS_MISMATCH 自动补账
    await tBPay.updateMerchantStatus(mockMerchant.id, true);

    // ==================== 场景 4：三源日终对账 (MOCK_GENERATE + CSV/ZIP/GZIP + AUTO_FIXED + HANDLED + is_latest=0) ====================
    const mismatchCandidate = await tBPay.createSandboxOrder({
      merchantId: mockMerchant.id,
      tradeScene: 'NATIVE',
      amount: '3.50',
      subject: `对账状态错配单_${suffix}`,
    });

    const mockBatch = await tBPay.triggerReconcile({
      merchantId: mockMerchant.id,
      billDate: serverBillDate,
      billType: 'ALL',
      injectChannelOnly: true,
      injectStatusMismatch: true,
    });
    expect(mockBatch.sourceMode).toBe('MOCK_GENERATE');
    expect(mockBatch.latest).toBe(true);
    expect(mockBatch.status).toBe('HAS_DIFF');
    expect(mockBatch.diffCount).toBeGreaterThanOrEqual(2);

    const diffsPage = await tBPay.pageReconcileDiffs({ batchId: mockBatch.id });
    const statusDiff = diffsPage.records.find(
      (d) => d.diffType === 'STATUS_MISMATCH' && d.payOrderNo === mismatchCandidate.payOrderNo,
    );
    const channelOnlyDiff = diffsPage.records.find((d) => d.diffType === 'CHANNEL_ONLY');
    expect(statusDiff).toBeDefined();
    expect(channelOnlyDiff).toBeDefined();
    expect(statusDiff!.syncFixable).toBe(true);
    expect(channelOnlyDiff!.syncFixable).toBe(false);

    // 4.1 实时复核自动补账 AUTO_FIXED -> 订单同步推进 SUCCESS
    const fixedDiff = await tBPay.syncFixDiff(statusDiff!.id);
    expect(fixedDiff.handleStatus).toBe('AUTO_FIXED');
    const fixedOrderPage = await tBPay.pageOrders({ payOrderNo: mismatchCandidate.payOrderNo });
    expect(fixedOrderPage.records[0]?.status).toBe('SUCCESS');

    // 4.2 人工核销 HANDLED & 严禁重复处置 (126022)
    const handledDiff = await tBPay.handleDiff(channelOnlyDiff!.id, {
      handleStatus: 'HANDLED',
      handleRemark: `E2E人工核销_${suffix}`,
    });
    expect(handledDiff.handleStatus).toBe('HANDLED');
    await tBPay.handleDiffExpectError(
      channelOnlyDiff!.id,
      { handleStatus: 'IGNORED', handleRemark: '重复处置拦截' },
      [EXT_PAY_CODES.RECONCILE_DIFF_ALREADY_HANDLED],
    );

    // 4.3 上传三种物理对账单 (CSV / ZIP / GZIP) 验证流式解析与重跑 is_latest=0 不可变历史保留
    await tBPay.uploadReconcileBillExpectError(
      {
        merchantId: mockMerchant.id,
        billDate: serverBillDate,
        billType: 'ALL',
        fileName: 'invalid.txt',
        mimeType: 'text/plain',
        buffer: Buffer.from('not a csv', 'utf8'),
      },
      [EXT_PAY_CODES.RECONCILE_FILE_INVALID],
    );

    const allPaidToday = await tBPay.pageOrders({
      merchantId: mockMerchant.id,
      status: 'SUCCESS',
      size: 100,
    });
    const csvRows = allPaidToday.records.map((ord) => ({
      tradeTime: `${serverBillDate} 12:00:00`,
      transactionId: ord.channelTradeNo || `MOCK_TX_${ord.payOrderNo}`,
      outTradeNo: ord.payOrderNo,
      tradeType: 'MOCK',
      tradeState: 'SUCCESS',
      totalAmount: ord.paidAmount,
      settlementAmount: ord.paidAmount,
      refundAmount: '0.00',
      subject: ord.subject,
    }));
    const cleanCsv = buildReconcileCsv(csvRows);

    const csvBatch = await tBPay.uploadReconcileBill({
      merchantId: mockMerchant.id,
      billDate: serverBillDate,
      billType: 'SUCCESS',
      fileName: `bill_${serverBillDate}.csv`,
      mimeType: 'text/csv',
      buffer: Buffer.from(cleanCsv, 'utf8'),
    });
    expect(csvBatch.sourceMode).toBe('MANUAL_UPLOAD');
    expect(csvBatch.latest).toBe(true);
    expect(csvBatch.status).toBe('MATCHED');

    const zipBatch = await tBPay.uploadReconcileBill({
      merchantId: mockMerchant.id,
      billDate: serverBillDate,
      billType: 'SUCCESS',
      fileName: `bill_${serverBillDate}.zip`,
      mimeType: 'application/zip',
      buffer: buildReconcileZip(`bill_${serverBillDate}.csv`, cleanCsv),
    });
    expect(zipBatch.sourceMode).toBe('MANUAL_UPLOAD');
    expect(zipBatch.latest).toBe(true);
    expect(zipBatch.status).toBe('MATCHED');

    const gzBatch = await tBPay.uploadReconcileBill({
      merchantId: mockMerchant.id,
      billDate: serverBillDate,
      billType: 'SUCCESS',
      fileName: `bill_${serverBillDate}.csv.gz`,
      mimeType: 'application/gzip',
      buffer: buildReconcileGzip(cleanCsv),
    });
    expect(gzBatch.sourceMode).toBe('MANUAL_UPLOAD');
    expect(gzBatch.latest).toBe(true);
    expect(gzBatch.status).toBe('MATCHED');

    const allBatches = await tBPay.pageReconcileBatches({
      merchantId: mockMerchant.id,
      billDate: serverBillDate,
      billType: 'SUCCESS',
      latestOnly: false,
    });
    const matchedCsv = allBatches.records.find((b) => b.id === csvBatch.id);
    const matchedZip = allBatches.records.find((b) => b.id === zipBatch.id);
    const matchedGz = allBatches.records.find((b) => b.id === gzBatch.id);
    expect(matchedCsv?.latest).toBe(false);
    expect(matchedZip?.latest).toBe(false);
    expect(matchedGz?.latest).toBe(true);

    // 4.4 双端 UI 巡检剩余 4 个台账页签真实数据
    await verifyPayRemainingTabsThroughUi(page, targetVariant, {
      payOrderNo: uiSandboxRes.payOrderNo,
    });

    // ==================== 场景 5：Alipay 表单体 & Wechat 请求头经 Gateway 零篡改透传 ====================
    const alipayToken = extractNotifyTokenFromUrl(alipayMerchant.notifyUrl);
    const wxToken = extractNotifyTokenFromUrl(wxMerchant.notifyUrl);

    const alipayFormBody = `out_trade_no=PO_E2E_ALI_${suffix}&trade_status=TRADE_SUCCESS&total_amount=0.01&sign_type=RSA2&sign=e2e_invalid_alipay_sig`;
    const alipayNotifyResp = await sendRawPublicNotify(
      anonNotifyCtx,
      e2eConfig.apiBaseUrl,
      'alipay',
      alipayToken,
      {
        body: alipayFormBody,
        contentType: 'application/x-www-form-urlencoded;charset=utf-8',
      },
    );
    expect([401, 403, 404]).not.toContain(alipayNotifyResp.status);
    assertRawNotifyNotResultEnvelope(alipayNotifyResp.bodyText, 'alipay', '支付宝网关回调透传');

    const alipayLogs = await tBPay.pageNotifyLogs({ merchantId: alipayMerchant.id });
    expect(alipayLogs.records.length).toBeGreaterThanOrEqual(1);
    const alipayDetail = await tBPay.getNotifyLogDetail(alipayLogs.records[0]!.id);
    expect(alipayDetail.verifyStatus).toBe('VERIFY_FAILED');
    expect(alipayDetail.requestBody).toContain(`out_trade_no=PO_E2E_ALI_${suffix}`);
    expect(alipayDetail.requestBody).toContain('sign=e2e_invalid_alipay_sig');

    const wxBody = JSON.stringify({
      id: `evt_e2e_wx_${suffix}`,
      event_type: 'TRANSACTION.SUCCESS',
      resource_type: 'encrypt-resource',
    });
    const wxNotifyResp = await sendRawPublicNotify(
      anonNotifyCtx,
      e2eConfig.apiBaseUrl,
      'wechat',
      wxToken,
      {
        body: wxBody,
        contentType: 'application/json;charset=utf-8',
        headers: {
          'Wechatpay-Timestamp': String(Math.floor(Date.now() / 1000)),
          'Wechatpay-Nonce': `e2e_nonce_${suffix}`,
          'Wechatpay-Signature': 'e2e_invalid_wechat_sig==',
          'Wechatpay-Serial': 'E2E_WX_SERIAL_001',
        },
      },
    );
    expect([401, 403, 404]).not.toContain(wxNotifyResp.status);
    assertRawNotifyNotResultEnvelope(wxNotifyResp.bodyText, 'wechat', '微信网关回调透传');

    const wxLogs = await tBPay.pageNotifyLogs({ merchantId: wxMerchant.id });
    expect(wxLogs.records.length).toBeGreaterThanOrEqual(1);
    const wxDetail = await tBPay.getNotifyLogDetail(wxLogs.records[0]!.id);
    expect(wxDetail.verifyStatus).toBe('VERIFY_FAILED');
    expect(wxDetail.requestBody).toContain(`evt_e2e_wx_${suffix}`);
    const lowerHeaders = (wxDetail.headersJson ?? '').toLowerCase();
    expect(lowerHeaders).toContain('wechatpay-timestamp');
    expect(lowerHeaders).toContain('wechatpay-nonce');
    expect(lowerHeaders).toContain('wechatpay-signature');
    expect(lowerHeaders).toContain('wechatpay-serial');
    expect(superPay).toBeDefined();
  });
});
