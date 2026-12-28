import { randomBytes } from 'node:crypto';
import { request as playwrightRequest } from '@playwright/test';
import { SolidApiClient, type RouteMenuResponse } from '../../src/clients/api-client';
import { assertCloudInternalShellsReady } from '../../src/clients/cloud-probe-client';
import {
  ExtMallAdminApiClient,
  ExtMallAppApiClient,
} from '../../src/clients/ext-mall-api-client';
import {
  ExtMemberAdminApiClient,
  ExtMemberAppApiClient,
} from '../../src/clients/ext-member-api-client';
import { ExtPayApiClient } from '../../src/clients/ext-pay-api-client';
import { RbacApiClient, type MenuTreeNode } from '../../src/clients/rbac-api-client';
import { TenantGovernanceApi } from '../../src/clients/tenant-api-client';
import { assertSameTokenRejected } from '../../src/core/cloud-parity-rules';
import {
  EXT_MALL_EXTENSION_ID,
  EXT_MALL_MENU_IDS,
  EXT_MALL_TABLES,
  assertBootConfigMallEnabled,
} from '../../src/core/ext-mall-rules';
import {
  EXT_MEMBER_CODES,
  EXT_MEMBER_EXTENSION_ID,
  EXT_MEMBER_MENU_IDS,
} from '../../src/core/ext-member-rules';
import {
  EXT_PAY_EXTENSION_ID,
  EXT_PAY_MENU_IDS,
  EXT_PAY_TABLES,
  generateTestRsaFixtures,
  verifyAlipayAppOrderString,
} from '../../src/core/ext-pay-rules';
import { expect, test } from '../../src/fixtures/test-fixtures';
import { NativeAppSocialMockClient } from '../../src/mocks/native-app-social-mock-server';
import { createMinimalPngBytes } from '../../src/mocks/wechat-mp-mock-server';
import {
  loginForPayThroughUi,
  openExtPayPage,
  updateWechatMerchantAppPayAppIdThroughUi,
  verifyNonWechatChannelClearsAppPayAppIdThroughUi,
} from '../../src/pages/ext-pay-actions';

/**
 * 工单 `#388`（`Spec 12D`）原生 App 商城支付、动态收银通道与注销阻断双态闭环套件
 * （双标签 `@ext-mall @app-mall`）：
 * 零公网、零改动后端业务代码、零硬编码私钥且零依赖小程序 H5 独立运行，
 * 兼容 `bootstrap` 单体与 Cloud 微服务三壳双态 × 双轨管理端（`admin-web` / `admin-web-vben`）：
 * 1. Cloud 态直击内部壳缺 `SA-SAME-TOKEN` 返 `403` 与网关受保护路径匿名 `401`，只读核验商城 9 表与支付 6 表；
 * 2. 双管理端 `ext-pay` 商户抽屉配置/更新/回显 `WECHAT_PAY` 可选 `appPayAppId`，并校验切换非微信渠道自动置空；
 * 3. 运行时临时 RSA-2048 密钥配置默认 `ALIPAY` 与默认 `MOCK` 商户，核验结算预览与订单详情有序返回
 *    `availablePayChannels = ['WECHAT_PAY', 'ALIPAY', 'MOCK']`；
 * 4. 零公网发起 `ALIPAY + APP` 支付，断言 `orderString` 含 `sign_type=RSA2`、非空 `sign`、
 *    `biz_content.time_expire` 严格匹配 `yyyy-MM-dd HH:mm:ss`（非 RFC3339）并通过临时公钥 `RSA-SHA256` 验签；
 * 5. 同一未付单 `MOCK + H5 -> MOCK + APP` 跨场景先查后关重建，经只读 DB 核验旧支付单已关单，新单完成 `MOCK` 回调；
 * 6. 纯三方无手机买家经 `PENDING_PAY`、`PENDING_SHIP`、`SHIPPED` 与 `APPLIED` 售后全态拦截注销（`127026`），
 *    全部交易与售后完结后即时放行注销并核验脱敏与身份清理。
 *
 * @author Ateng
 * @since 2026-12-28
 */

function collectMallPackageMenuIds(
  nodes: Array<RouteMenuResponse | MenuTreeNode>,
): string[] {
  const memberSet = new Set<string>(EXT_MEMBER_MENU_IDS);
  const mallSet = new Set<string>(EXT_MALL_MENU_IDS);
  const paySet = new Set<string>(EXT_PAY_MENU_IDS);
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

  for (const id of [...memberSet, ...mallSet, ...paySet]) {
    collected.add(id);
  }
  return Array.from(collected);
}

function buildTestPhone(seedNum: number, salt: number): string {
  const tail = String((seedNum + salt) % 100_000_000).padStart(8, '0');
  return `138${tail}`;
}

test.describe('ext-mall 原生 App 支付与注销阻断双态闭环 @ext-mall @app-mall', () => {
  test('贯通双管理端 appPayAppId、动态收银通道、支付宝离线 RSA2、先查后关与 127026 注销阻断', async ({
    page,
    e2eConfig,
    targetVariant,
    db,
    registerCleanup,
  }) => {
    // 含双端商户抽屉交互、三渠道动态加签与多阶段订单售后闭环
    test.setTimeout(e2eConfig.serverMode === 'cloud' ? 540_000 : 360_000);

    if (!e2eConfig.adminPassword) {
      throw new Error('未解析到超级管理员密码，请配置 E2E_ADMIN_PASSWORD 或本地 super-admin-password');
    }
    if (!e2eConfig.nativeAppSocialMockUrl) {
      throw new Error(
        '未检测到 E2E_NATIVE_APP_SOCIAL_MOCK_URL，请通过 bash scripts/solid.sh test all --suite app 启动托管替身',
      );
    }

    const reqCtx = await playwrightRequest.newContext();
    const anonCtx = await playwrightRequest.newContext();
    const alipayBuyerCtx = await playwrightRequest.newContext();
    const lifecycleBuyerCtx = await playwrightRequest.newContext();
    registerCleanup(async () => {
      await lifecycleBuyerCtx.dispose();
      await alipayBuyerCtx.dispose();
      await anonCtx.dispose();
      await reqCtx.dispose();
    });

    const baseApi = new SolidApiClient(reqCtx, e2eConfig.apiBaseUrl);
    const anonMallBase = new ExtMallAppApiClient(anonCtx, e2eConfig.apiBaseUrl);
    const anonMemberBase = new ExtMemberAppApiClient(anonCtx, e2eConfig.apiBaseUrl);
    const socialMock = new NativeAppSocialMockClient(e2eConfig.nativeAppSocialMockUrl);

    const mockHealth = await socialMock.health();
    expect(mockHealth.status).toBe('ok');
    await socialMock.reset({ resetMode: true, resetCounters: true });
    registerCleanup(async () => {
      await socialMock.reset({ resetMode: true, resetCounters: true }).catch(() => {});
    });

    // ==================== 阶段 0：Cloud 零信任、物理表核验、测试租户、商品与微信 App 终端准备 ====================
    if (e2eConfig.serverMode === 'cloud') {
      await assertCloudInternalShellsReady(
        reqCtx,
        e2eConfig.cloudAuthUrl,
        e2eConfig.cloudSystemUrl,
      );

      for (const probe of [
        { method: 'GET' as const, path: '/admin/ext/mall/orders/page' },
        { method: 'GET' as const, path: '/admin/ext/pay/merchants/page' },
        { method: 'GET' as const, path: '/app/mall/orders/page' },
        { method: 'POST' as const, path: '/app/member/account/delete' },
      ]) {
        const directResp = await reqCtx.fetch(
          `${e2eConfig.cloudSystemUrl.replace(/\/+$/, '')}${probe.path}`,
          {
            method: probe.method,
            data: probe.method === 'POST' ? { confirmed: true } : undefined,
            timeout: 10_000,
          },
        );
        assertSameTokenRejected(
          {
            status: directResp.status(),
            headers: directResp.headers(),
            bodyText: await directResp.text(),
          },
          `cloud-system 直击 ${probe.method} ${probe.path}`,
        );
      }

      await anonMallBase.callExpectBizError('GET', '/app/mall/orders/page', [401]);
      await anonMemberBase.callExpectBizError('POST', '/app/member/account/delete', [401], {
        data: { confirmed: true },
      });
    }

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
    expect(superProfile.enabledExtensions).toContain(EXT_MEMBER_EXTENSION_ID);
    expect(superProfile.enabledExtensions).toContain(EXT_MALL_EXTENSION_ID);
    expect(superProfile.enabledExtensions).toContain(EXT_PAY_EXTENSION_ID);

    const mallTableCnt = await db.queryOne<{ cnt: number }>(
      `SELECT COUNT(*) AS cnt FROM information_schema.tables WHERE table_name IN (${EXT_MALL_TABLES.map(() => '?').join(',')})`,
      [...EXT_MALL_TABLES],
    );
    expect(Number(mallTableCnt?.cnt ?? 0)).toBeGreaterThanOrEqual(EXT_MALL_TABLES.length);

    const payTableCnt = await db.queryOne<{ cnt: number }>(
      `SELECT COUNT(*) AS cnt FROM information_schema.tables WHERE table_name IN (${EXT_PAY_TABLES.map(() => '?').join(',')})`,
      [...EXT_PAY_TABLES],
    );
    expect(Number(payTableCnt?.cnt ?? 0)).toBeGreaterThanOrEqual(EXT_PAY_TABLES.length);

    const variantTag = targetVariant === 'admin-web-vben' ? 'vb' : 'aw';
    const seedNum = Date.now();
    const suffix = `${variantTag}_${seedNum.toString(36)}`;
    const rbacSuper = new RbacApiClient(superApi);
    const tenantGov = new TenantGovernanceApi(superApi);
    const grantableTree = await rbacSuper.getRoleGrantableMenuTree();

    const pkgMallAppId = await tenantGov.createTestPackage({
      packageName: `e2e_app_mall_${suffix}`,
      menuIds: collectMallPackageMenuIds(grantableTree),
    });
    registerCleanup(async () => {
      await tenantGov.deletePackages([pkgMallAppId]).catch(() => {});
    });

    const tenantAdminPwd = `MallApp#${seedNum.toString(36).slice(-5)}Z`;
    const tenantMallOn = await tenantGov.createTestTenant({
      tenantCode: `e2e_am_${suffix}`.slice(0, 26),
      tenantName: `e2e_App商城_${suffix}`,
      packageId: pkgMallAppId,
      accountCount: 15,
      adminUsername: `e2e_ama_${suffix}`,
      adminPassword: tenantAdminPwd,
    });
    registerCleanup(async () => {
      await tenantGov
        .deleteTestTenants([tenantMallOn.tenantId], [tenantMallOn.tenantCode])
        .catch(() => {});
    });

    const bootCfg = await anonMemberBase.withTenant(tenantMallOn.tenantId).getBootConfig();
    assertBootConfigMallEnabled(bootCfg, tenantMallOn.tenantId);

    const tenantAdminLogin = await loginForPayThroughUi(page, targetVariant, {
      tenantCode: tenantMallOn.tenantCode,
      username: tenantMallOn.adminUsername,
      password: tenantAdminPwd,
    });
    const tenantAdminApi = baseApi.withAuth(tenantAdminLogin.tokenValue, tenantMallOn.tenantId);
    const mallAdmin = new ExtMallAdminApiClient(tenantAdminApi);
    const memberAdmin = new ExtMemberAdminApiClient(tenantAdminApi);
    const payAdmin = new ExtPayApiClient(tenantAdminApi, reqCtx, e2eConfig.apiBaseUrl, {
      token: tenantAdminLogin.tokenValue,
      tenantId: tenantMallOn.tenantId,
    });
    registerCleanup(async () => {
      await tenantAdminApi.logout().catch(() => {});
    });

    // 准备上架测试商品（单规格 99.00 元，库存 20）
    const pngBytes = createMinimalPngBytes();
    const productMedia = await mallAdmin.uploadPublicMedia('product', pngBytes, `app-spu-${suffix}.png`);
    const rootCat = await mallAdmin.createCategory({
      parentId: '0',
      categoryName: `e2e_App精选_${suffix}`,
      sort: 1,
      status: 0,
    });
    const subCat = await mallAdmin.createCategory({
      parentId: rootCat.id,
      categoryName: `e2e_App礼遇_${suffix}`,
      sort: 1,
      status: 0,
    });
    const spu = await mallAdmin.createProduct({
      spuName: `e2e_原生支付测试商品_${suffix}`,
      subtitle: '供原生 App 支付与注销阻断双态闭环校验',
      categoryId: subCat.id,
      specMode: 'SINGLE',
      coverUrl: productMedia.objectKey,
      sliderImages: [productMedia.objectKey],
      detailBlocks: [{ type: 'TEXT', content: '原生 App 支付与注销阻断闭环测试商品。' }],
      isRecommended: 1,
      saleStatus: 'ON_SALE',
      sort: 1,
      skus: [{ skuCode: `SKU_APP_${suffix}`.slice(0, 48), price: '99.00', stock: 20, status: 0 }],
    });
    const skuId = spu.skus[0]!.id;

    // 准备当前租户 WECHAT_APP 终端（用于纯三方无手机买家登录，避免触发 60s 短信冷却）
    const wxClientAppId = `wx_app_mall_${suffix}`.slice(0, 32);
    const wxClientSecret = randomBytes(16).toString('hex');
    const wxClient = await memberAdmin.createClient({
      channelType: 'WECHAT_APP',
      appId: wxClientAppId,
      clientName: `e2e_商城微信App_${suffix}`,
      appSecret: wxClientSecret,
      platformShared: 0,
      isDefault: 1,
      status: 0,
    });
    registerCleanup(async () => {
      await memberAdmin.deleteClient(wxClient.id).catch(() => {});
    });

    // ==================== 阶段 1：双管理端微信 appPayAppId、三渠道默认商户与有序 availablePayChannels ====================
    // 运行时内存动态生成 RSA-2048 密钥夹具，源码零静态私钥
    const rsa = generateTestRsaFixtures();
    const wxApiV3Key = randomBytes(16).toString('hex'); // 32 个 ASCII 字节
    const wxInitAppPayAppId = `wx_app_pay_init_${suffix}`.slice(0, 40);
    const wxUpdatedAppPayAppId = `wx_app_pay_v2_${suffix}`.slice(0, 40);
    const alipayAppId = '2021000199998888';

    const wxMerchant = await payAdmin.createMerchant({
      merchantName: `e2e_微信默认商户_${suffix}`,
      merchantCode: `wx_def_${suffix}`.slice(0, 32),
      channelType: 'WECHAT_PAY',
      publicConfig: {
        appId: `wx_mp_main_${suffix}`.slice(0, 32),
        appPayAppId: wxInitAppPayAppId,
        mchId: '1900008801',
        merchantSerialNumber: 'SER_APP_E2E_001',
        verifyMode: 'PUBLIC_KEY',
        wechatPayPublicKeyId: 'PUB_KEY_ID_APP_E2E_001',
      },
      secretConfig: {
        privateKeyPem: rsa.pkcs8PrivateKeyPem,
        apiV3Key: wxApiV3Key,
        wechatPayPublicKey: rsa.spkiPublicKeyPem,
      },
      isDefault: true,
      enabled: true,
    });
    registerCleanup(async () => {
      await payAdmin.deleteMerchants([wxMerchant.id]).catch(() => {});
    });

    await openExtPayPage(page, targetVariant);
    await updateWechatMerchantAppPayAppIdThroughUi(page, targetVariant, {
      merchantId: wxMerchant.id,
      expectedInitialAppPayAppId: wxInitAppPayAppId,
      nextAppPayAppId: wxUpdatedAppPayAppId,
      secretValuesToGuard: [
        rsa.rawPkcs8PrivateKeyBase64,
        wxApiV3Key,
        rsa.rawSpkiPublicKeyBase64,
      ],
    });

    const clearedMockMerchant = await verifyNonWechatChannelClearsAppPayAppIdThroughUi(
      page,
      targetVariant,
      {
        staleAppPayAppId: `wx_stale_${suffix}`.slice(0, 40),
        merchantName: `e2e_切渠道置空MOCK_${suffix}`,
        merchantCode: `mock_clr_${suffix}`.slice(0, 32),
      },
    );
    registerCleanup(async () => {
      await payAdmin.deleteMerchants([clearedMockMerchant.id]).catch(() => {});
    });

    const alipayMerchant = await payAdmin.createMerchant({
      merchantName: `e2e_支付宝默认商户_${suffix}`,
      merchantCode: `ali_def_${suffix}`.slice(0, 32),
      channelType: 'ALIPAY',
      publicConfig: {
        appId: alipayAppId,
        signType: 'RSA2',
        certMode: false,
      },
      secretConfig: {
        privateKey: rsa.rawPkcs8PrivateKeyBase64,
        alipayPublicKey: rsa.rawSpkiPublicKeyBase64,
      },
      isDefault: true,
      enabled: true,
    });
    registerCleanup(async () => {
      await payAdmin.deleteMerchants([alipayMerchant.id]).catch(() => {});
    });

    const mockMerchant = await payAdmin.createMerchant({
      merchantName: `e2e_商城默认MOCK_${suffix}`,
      merchantCode: `mock_def_${suffix}`.slice(0, 32),
      channelType: 'MOCK',
      publicConfig: { defaultExpireMinutes: 30 },
      secretConfig: { mockSecret: randomBytes(16).toString('hex') },
      isDefault: true,
      enabled: true,
    });
    registerCleanup(async () => {
      await payAdmin.deleteMerchants([mockMerchant.id]).catch(() => {});
    });

    // 买家 1：独立用于校验动态有序 availablePayChannels 与零公网支付宝 APP 本地 RSA2 加签
    const alipayBuyerMemberBase = new ExtMemberAppApiClient(alipayBuyerCtx, e2eConfig.apiBaseUrl)
      .withTenant(tenantMallOn.tenantId);
    const alipayBuyerMallBase = new ExtMallAppApiClient(alipayBuyerCtx, e2eConfig.apiBaseUrl)
      .withTenant(tenantMallOn.tenantId);
    const alipayBuyerLogin = await alipayBuyerMemberBase.loginByMock({
      phone: buildTestPhone(seedNum, targetVariant === 'admin-web-vben' ? 19 : 11),
      nickname: `e2e_支付宝离线买家_${suffix}`,
    });
    const alipayBuyerMember = alipayBuyerMemberBase.withSession(alipayBuyerLogin.tokenValue);
    const alipayBuyerMall = alipayBuyerMallBase.withSession(alipayBuyerLogin.tokenValue);
    registerCleanup(async () => {
      await alipayBuyerMember.logout().catch(() => {});
    });

    const alipayBuyerAddr = await alipayBuyerMall.createAddress({
      receiverName: '测试买家甲',
      receiverPhone: buildTestPhone(seedNum, 23),
      provinceName: '浙江省',
      cityName: '杭州市',
      districtName: '西湖区',
      detailAddress: '文三路测试园区 1 号楼',
      isDefault: 1,
    });

    const preview = await alipayBuyerMall.previewOrder({
      source: 'DIRECT_BUY',
      skuId,
      qty: 1,
    });
    expect(preview.availablePayChannels).toEqual(['WECHAT_PAY', 'ALIPAY', 'MOCK']);

    const orderAlipay = await alipayBuyerMall.createOrder({
      source: 'DIRECT_BUY',
      skuId,
      qty: 1,
      addressId: alipayBuyerAddr.id,
      expectedPayAmount: '99.00',
      clientOrderToken: `tok-ali-${suffix}`,
    });
    expect(orderAlipay.availablePayChannels).toEqual(['WECHAT_PAY', 'ALIPAY', 'MOCK']);

    const orderAlipayDetail = await alipayBuyerMall.getOrderDetail(orderAlipay.orderNo);
    expect(orderAlipayDetail.availablePayChannels).toEqual(['WECHAT_PAY', 'ALIPAY', 'MOCK']);

    // ==================== 阶段 2：零公网支付宝 APP RSA2 加签与 time_expire 格式修复验证 ====================
    // 注意：此处严禁对该支付宝未付单调用 cancelOrder 或 syncFromChannel=true，避免触发公网网关查询
    const alipayPayRes = await alipayBuyerMall.initiatePay(orderAlipay.orderNo, {
      channel: 'ALIPAY',
      tradeScene: 'APP',
    });
    expect(alipayPayRes.available).toBe(true);
    expect(alipayPayRes.channel).toBe('ALIPAY');
    expect(alipayPayRes.tradeScene).toBe('APP');
    expect(alipayPayRes.payOrderNo).toBeTruthy();
    expect(alipayPayRes.orderString).toBeTruthy();

    const inspectedAlipay = verifyAlipayAppOrderString(alipayPayRes.orderString!, {
      appId: alipayAppId,
      outTradeNo: alipayPayRes.payOrderNo!,
      totalAmount: '99.00',
      spkiPublicKeyPem: rsa.spkiPublicKeyPem,
    });
    expect(inspectedAlipay.signatureVerified).toBe(true);
    expect(inspectedAlipay.signType).toBe('RSA2');

    // ==================== 阶段 3 & 4：MOCK H5 -> APP 先查后关重建 + 127026 注销阻断全态闭环 ====================
    const buyer2OpenId = `wx_oid_mall_${suffix}`;
    const buyer2UnionId = `wx_uid_mall_${suffix}`;
    const lifecycleMemberBase = new ExtMemberAppApiClient(lifecycleBuyerCtx, e2eConfig.apiBaseUrl)
      .withTenant(tenantMallOn.tenantId);
    const lifecycleMallBase = new ExtMallAppApiClient(lifecycleBuyerCtx, e2eConfig.apiBaseUrl)
      .withTenant(tenantMallOn.tenantId);

    // 纯三方无手机买家每次注销检查前刷新登录态，保证始终位于 5s 重认证窗口内且精准命中 127026（而非 127027）
    let refreshSeq = 0;
    const refreshBuyer2Session = async () => {
      refreshSeq += 1;
      await socialMock.setMode({
        mode: 'ok',
        wxOpenId: buyer2OpenId,
        wxUnionId: buyer2UnionId,
        wxNickname: `e2e_注销闭环买家_${suffix}`,
      });
      const login = await lifecycleMemberBase.loginByWechatApp({
        code: `wx_code_mall_${suffix}_${refreshSeq}`,
        appId: wxClientAppId,
      });
      expect(login.phoneBound).toBe(false);
      return {
        login,
        memberApi: lifecycleMemberBase.withSession(login.tokenValue),
        mallApi: lifecycleMallBase.withSession(login.tokenValue),
      };
    };

    const buyer2Init = await refreshBuyer2Session();
    const buyer2MemberId = buyer2Init.login.memberId;
    const buyer2Addr = await buyer2Init.mallApi.createAddress({
      receiverName: '测试买家乙',
      receiverPhone: buildTestPhone(seedNum, 37),
      provinceName: '浙江省',
      cityName: '杭州市',
      districtName: '滨江区',
      detailAddress: '网商路测试大厦 2 号楼',
      isDefault: 1,
    });

    const orderLifecycle = await buyer2Init.mallApi.createOrder({
      source: 'DIRECT_BUY',
      skuId,
      qty: 1,
      addressId: buyer2Addr.id,
      expectedPayAmount: '99.00',
      clientOrderToken: `tok-lc-${suffix}`,
    });
    expect(orderLifecycle.status).toBe('PENDING_PAY');

    // 4.1 阻断点 1：PENDING_PAY 订单阻断注销（127026）
    const sessionPendingPay = await refreshBuyer2Session();
    const blockPendingPay = await sessionPendingPay.memberApi.deleteAccountExpectError(
      { confirmed: true },
      [EXT_MEMBER_CODES.ACCOUNT_DELETE_BLOCKED],
    );
    expect(blockPendingPay.msg ?? '').toContain('未完结的商城订单');

    // 3.1 同渠道跨 tradeScene 先查后关重建：MOCK + H5 -> MOCK + APP
    const payH5 = await sessionPendingPay.mallApi.initiatePay(orderLifecycle.orderNo, {
      channel: 'MOCK',
      tradeScene: 'H5',
    });
    const payOrderNo1 = payH5.payOrderNo ?? '';
    expect(payOrderNo1).toBeTruthy();
    expect(payH5.tradeScene).toBe('H5');

    const payRow1Before = await db.queryOne<{ status: string; trade_scene: string }>(
      'SELECT status, trade_scene FROM ext_pay_order WHERE pay_order_no = ?',
      [payOrderNo1],
    );
    expect(payRow1Before?.status).toBe('WAITING');
    expect(payRow1Before?.trade_scene).toBe('H5');

    const payApp = await sessionPendingPay.mallApi.initiatePay(orderLifecycle.orderNo, {
      channel: 'MOCK',
      tradeScene: 'APP',
    });
    const payOrderNo2 = payApp.payOrderNo ?? '';
    expect(payOrderNo2).toBeTruthy();
    expect(payOrderNo2).not.toBe(payOrderNo1);
    expect(payApp.tradeScene).toBe('APP');

    const payRow1After = await db.queryOne<{ status: string; close_reason: string | null }>(
      'SELECT status, close_reason FROM ext_pay_order WHERE pay_order_no = ?',
      [payOrderNo1],
    );
    expect(payRow1After?.status).toBe('CLOSED');
    expect(payRow1After?.close_reason ?? '').toContain('切换支付场景');

    const payRow2Before = await db.queryOne<{ status: string; trade_scene: string }>(
      'SELECT status, trade_scene FROM ext_pay_order WHERE pay_order_no = ?',
      [payOrderNo2],
    );
    expect(payRow2Before?.status).toBe('WAITING');
    expect(payRow2Before?.trade_scene).toBe('APP');

    // 3.2 对新支付单完成 MOCK 回调推进主单至 PENDING_SHIP
    const mockPayRes = await sessionPendingPay.mallApi.confirmMockPay(orderLifecycle.orderNo, {
      reason: 'E2E APP 场景模拟支付确认',
    });
    expect(mockPayRes.confirmed).toBe(true);
    expect(mockPayRes.payOrderNo).toBe(payOrderNo2);
    expect(mockPayRes.orderStatus).toBe('PENDING_SHIP');

    const payRow2After = await db.queryOne<{ status: string }>(
      'SELECT status FROM ext_pay_order WHERE pay_order_no = ?',
      [payOrderNo2],
    );
    expect(payRow2After?.status).toBe('SUCCESS');

    // 4.2 阻断点 2：PENDING_SHIP 订单阻断注销（127026）
    const sessionPendingShip = await refreshBuyer2Session();
    const blockPendingShip = await sessionPendingShip.memberApi.deleteAccountExpectError(
      { confirmed: true },
      [EXT_MEMBER_CODES.ACCOUNT_DELETE_BLOCKED],
    );
    expect(blockPendingShip.msg ?? '').toContain('未完结的商城订单');

    // 4.3 阻断点 3：SHIPPED 订单阻断注销（127026）
    const shippedOrder = await mallAdmin.shipOrder(orderLifecycle.id, {
      shipCompany: '顺丰速运',
      shipNo: `SF${seedNum}`,
    });
    expect(shippedOrder.status).toBe('SHIPPED');

    const sessionShipped = await refreshBuyer2Session();
    const blockShipped = await sessionShipped.memberApi.deleteAccountExpectError(
      { confirmed: true },
      [EXT_MEMBER_CODES.ACCOUNT_DELETE_BLOCKED],
    );
    expect(blockShipped.msg ?? '').toContain('未完结的商城订单');

    // 4.4 阻断点 4：主单 COMPLETED 后发起整单退货退款，验证 APPLIED 进行中售后阻断分支（127026）
    const completedOrder = await sessionShipped.mallApi.confirmReceive(orderLifecycle.orderNo);
    expect(completedOrder.status).toBe('COMPLETED');

    const afterSale = await sessionShipped.mallApi.applyAfterSale({
      orderNo: orderLifecycle.orderNo,
      afterSaleType: 'RETURN_REFUND',
      reason: '尺寸不合',
      description: 'E2E 注销售后阻断闭环',
    });
    expect(afterSale.status).toBe('APPLIED');

    const sessionAfterSale = await refreshBuyer2Session();
    const blockAfterSale = await sessionAfterSale.memberApi.deleteAccountExpectError(
      { confirmed: true },
      [EXT_MEMBER_CODES.ACCOUNT_DELETE_BLOCKED],
    );
    expect(blockAfterSale.msg ?? '').toContain('进行中的商城售后单据');

    // 4.5 完结全部售后与退款后重新刷新会话，断言即时注销立即放行
    await mallAdmin.auditAfterSale(afterSale.id, {
      approved: true,
      auditRemark: 'E2E 同意退货退款',
      returnInstructions: '寄回测试仓库',
    });
    await sessionAfterSale.mallApi.submitReturnLogistics(afterSale.afterSaleNo, {
      returnCompany: '中通快递',
      returnNo: `ZT${seedNum}`,
    });
    await mallAdmin.confirmAfterSaleReceive(afterSale.id);

    await expect
      .poll(
        async () => (await sessionAfterSale.mallApi.getAfterSaleDetail(afterSale.afterSaleNo)).status,
        { timeout: 15_000, intervals: [300, 800] },
      )
      .toBe('REFUNDED');

    const closedOrderAfterRefund = await sessionAfterSale.mallApi.getOrderDetail(
      orderLifecycle.orderNo,
    );
    expect(closedOrderAfterRefund.status).toBe('CLOSED');
    expect(closedOrderAfterRefund.afterSaleStatus).toBe('REFUNDED');

    const sessionReadyToDelete = await refreshBuyer2Session();
    expect(sessionReadyToDelete.login.memberId).toBe(buyer2MemberId);
    await sessionReadyToDelete.memberApi.deleteAccount({ confirmed: true });
    await sessionReadyToDelete.memberApi.getProfileExpectError([401]);

    const deletedUserRow = await db.queryOne<{
      id: string;
      deleted: string;
      nickname: string;
    }>('SELECT id, deleted, nickname FROM ext_member_user WHERE id = ?', [buyer2MemberId]);
    expect(String(deletedUserRow?.deleted)).toBe(String(deletedUserRow?.id));
    expect(deletedUserRow?.nickname).toBe('已注销用户');

    const deletedIdentityCnt = await db.queryOne<{ cnt: number }>(
      'SELECT COUNT(*) AS cnt FROM ext_member_identity WHERE tenant_id = ? AND member_id = ?',
      [tenantMallOn.tenantId, buyer2MemberId],
    );
    expect(Number(deletedIdentityCnt?.cnt ?? 0)).toBe(0);
  });
});
