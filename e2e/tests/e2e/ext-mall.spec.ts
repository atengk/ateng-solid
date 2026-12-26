import { randomBytes } from 'node:crypto';
import { request as playwrightRequest } from '@playwright/test';
import { SolidApiClient, type RouteMenuResponse } from '../../src/clients/api-client';
import { assertCloudInternalShellsReady } from '../../src/clients/cloud-probe-client';
import {
  ExtMallAdminApiClient,
  ExtMallAppApiClient,
} from '../../src/clients/ext-mall-api-client';
import { ExtMemberAppApiClient } from '../../src/clients/ext-member-api-client';
import { ExtPayApiClient } from '../../src/clients/ext-pay-api-client';
import { RbacApiClient, type MenuTreeNode } from '../../src/clients/rbac-api-client';
import { TenantGovernanceApi } from '../../src/clients/tenant-api-client';
import { assertSameTokenRejected } from '../../src/core/cloud-parity-rules';
import {
  EXT_MALL_CODES,
  EXT_MALL_EXTENSION_ID,
  EXT_MALL_MENU_IDS,
  EXT_MALL_TABLES,
  assertBootConfigMallEnabled,
  assertEncryptedReceiverPhone,
  assertMallSnowflakeStringIds,
  assertOrderItemSnapshotImmutable,
  assertRelativeEvidenceKeysOnly,
  assertStructuredDetailBlocksClean,
  computeStockDeltaInvariant,
  evaluateConcurrentOversellOutcomes,
  parseLocalDateTimeMillis,
} from '../../src/core/ext-mall-rules';
import { EXT_MEMBER_EXTENSION_ID, EXT_MEMBER_MENU_IDS } from '../../src/core/ext-member-rules';
import { EXT_PAY_EXTENSION_ID, EXT_PAY_MENU_IDS } from '../../src/core/ext-pay-rules';
import { buildMpPageUrl, expect, test } from '../../src/fixtures/test-fixtures';
import { createMinimalPngBytes } from '../../src/mocks/wechat-mp-mock-server';
import {
  addSingleSpecProductToCartThroughUi,
  applyReturnRefundWithEvidenceThroughUi,
  auditMallAfterSaleThroughUi,
  checkoutFromCartAndMockPayThroughUi,
  confirmMallAfterSaleReceiveThroughUi,
  confirmOrderReceiveThroughUi,
  openMallOrderDetailAndVerifyPhoneThroughUi,
  shipMallOrderThroughUi,
  submitReturnLogisticsThroughUi,
  verifyMallCatalogPagesRenderedThroughUi,
  verifyMpDowngradeToPureMemberThroughUi,
  verifyMpProductDetailAndGuestRedirectLoginThroughUi,
  openMpMallHomeGuestThroughUi,
} from '../../src/pages/ext-mall-actions';
import { loginForMemberThroughUi } from '../../src/pages/ext-member-actions';

/**
 * 工单 `#347` `ext-mall` 精简示范精品商城双态全端协同交易售后闭环（`@ext-mall`）：
 * 在 `bootstrap` 单体与 Cloud 微服务三壳双态 × 双轨管理端（`admin-web` / `admin-web-vben`）×
 * `390×844` 手机视口 H5 下完整闭环：
 * 1. Cloud 内部壳缺 `SA-SAME-TOKEN` 返 `403`、网关受保护端点匿名 `401` 与 9 张商城物理表核验；
 * 2. 双授套餐（`member + mall + pay`）与仅授会员套餐门控隔离，默认 `MOCK` 支付商户准备；
 * 3. 双轨管理端 5 页渲染、HTML 详情块拦截、公开素材上传与结构化图文配置；
 * 4. 手机视口 H5 游客态浏览（4 栏底栏、无富文本注入、缺货规格置灰）与加购跳登录原路回跳；
 * 5. 购物车增改删、收货地址 CRUD（只读 DB 核验收货手机号密文）；
 * 6. 防跳价 `128023`、防重 `128024`、并发防超卖 `128015`、H5 沙箱模拟支付穿透真实 HMAC 回调与不可变快照固化；
 * 7. 单切片 `25s` 超时关单双通道（读写侧惰性过期 `128025` + 后台 `5s` 扫表自动关单回库，零写库探针）；
 * 8. 履约发货、仅退款（回补库存）、退货退款（私有凭证相对对象键 + `128026` 拦截确认收货 + 物流回填 + 退款不回库）、确认收货、IDOR 越权与 `128001` 降级回 2 栏纯会员壳态。
 *
 * @author Ateng
 * @since 2026-12-25
 */

function collectMallPackageMenuIds(
  nodes: Array<RouteMenuResponse | MenuTreeNode>,
  options: { includeMember: boolean; includeMall: boolean; includePay: boolean },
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
      const id = String(node.id);
      const pathStr = typeof node.path === 'string' ? node.path : '';
      const isMallNode = mallSet.has(id) || id.startsWith('67') || pathStr.startsWith('/ext/mall');
      const isMemberNode = memberSet.has(id) || id.startsWith('66') || pathStr.startsWith('/ext/member');
      const isPayNode = paySet.has(id) || id.startsWith('65') || pathStr.startsWith('/ext/pay');
      if (
        (isMallNode && !options.includeMall) ||
        (isMemberNode && !options.includeMember) ||
        (isPayNode && !options.includePay)
      ) {
        continue;
      }
      collected.add(id);
      if (Array.isArray(node.children) && node.children.length > 0) {
        walk(node.children);
      }
    }
  };
  walk(nodes);

  if (options.includeMember) {
    for (const id of EXT_MEMBER_MENU_IDS) {
      collected.add(id);
    }
  }
  if (options.includeMall) {
    for (const id of EXT_MALL_MENU_IDS) {
      collected.add(id);
    }
  }
  if (options.includePay) {
    for (const id of EXT_PAY_MENU_IDS) {
      collected.add(id);
    }
  }
  return Array.from(collected);
}

function buildTestPhone(prefix: '135' | '136' | '139', seedNum: number, salt: number): string {
  const tail = String((seedNum + salt) % 100_000_000).padStart(8, '0');
  return `${prefix}${tail}`;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

test.describe('ext-mall 精简示范精品商城双态全端协同交易售后闭环 @ext-mall', () => {
  test('贯通双授套餐、运营5页、390×844 H5 交易、25s 双通道超时关单与整单售后', async ({
    page,
    e2eConfig,
    targetVariant,
    db,
    createMpPage,
    registerCleanup,
  }) => {
    // 远程中间件 3~4s RTT 下整条双端交易售后闭环实测约 8~9 分钟，留足总预算同时保留单步紧凑超时
    test.setTimeout(e2eConfig.serverMode === 'cloud' ? 900_000 : 720_000);

    if (!e2eConfig.adminPassword) {
      throw new Error('未解析到超级管理员密码，请配置 E2E_ADMIN_PASSWORD 或本地 super-admin-password');
    }

    const reqCtx = await playwrightRequest.newContext();
    const anonCtx = await playwrightRequest.newContext();
    const buyer1Ctx = await playwrightRequest.newContext();
    const buyer2Ctx = await playwrightRequest.newContext();
    registerCleanup(async () => {
      await buyer2Ctx.dispose();
      await buyer1Ctx.dispose();
      await anonCtx.dispose();
      await reqCtx.dispose();
    });

    const baseApi = new SolidApiClient(reqCtx, e2eConfig.apiBaseUrl);
    const anonMallBase = new ExtMallAppApiClient(anonCtx, e2eConfig.apiBaseUrl);
    const anonMemberBase = new ExtMemberAppApiClient(anonCtx, e2eConfig.apiBaseUrl);
    const buyer1MallBase = new ExtMallAppApiClient(buyer1Ctx, e2eConfig.apiBaseUrl);
    const buyer1MemberBase = new ExtMemberAppApiClient(buyer1Ctx, e2eConfig.apiBaseUrl);
    const buyer2MallBase = new ExtMallAppApiClient(buyer2Ctx, e2eConfig.apiBaseUrl);
    const buyer2MemberBase = new ExtMemberAppApiClient(buyer2Ctx, e2eConfig.apiBaseUrl);
    const pngBytes = createMinimalPngBytes();

    // ==================== 阶段 0：Cloud 零信任、9 表物理核验、双租户与默认 MOCK 商户 ====================
    if (e2eConfig.serverMode === 'cloud') {
      await assertCloudInternalShellsReady(
        reqCtx,
        e2eConfig.cloudAuthUrl,
        e2eConfig.cloudSystemUrl,
      );

      for (const directPath of [
        '/admin/ext/mall/banners/page',
        '/admin/ext/mall/categories/tree',
        '/admin/ext/mall/products/page',
        '/admin/ext/mall/orders/page',
        '/admin/ext/mall/after-sales/page',
        '/app/mall/orders/page',
      ]) {
        const directResp = await reqCtx.fetch(
          `${e2eConfig.cloudSystemUrl.replace(/\/+$/, '')}${directPath}`,
          { method: 'GET', timeout: 10_000 },
        );
        assertSameTokenRejected(
          {
            status: directResp.status(),
            headers: directResp.headers(),
            bodyText: await directResp.text(),
          },
          `cloud-system 直击 GET ${directPath}`,
        );
      }

      await baseApi.callExpectBizError('GET', '/admin/ext/mall/products/page', [401]);
      await baseApi.callExpectBizError('GET', '/admin/ext/mall/orders/page', [401]);
      await anonMallBase.getCartExpectError([401]);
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

    const existingTables = await db.queryAll<{ cnt: number }>(
      `SELECT COUNT(*) AS cnt FROM information_schema.tables WHERE table_name IN (${EXT_MALL_TABLES.map(() => '?').join(',')})`,
      [...EXT_MALL_TABLES],
    );
    expect(Number(existingTables[0]?.cnt ?? 0)).toBeGreaterThanOrEqual(EXT_MALL_TABLES.length);

    const variantTag = targetVariant === 'admin-web-vben' ? 'vb' : 'aw';
    const seedNum = Date.now();
    const suffix = `${variantTag}_${seedNum.toString(36)}`;
    const rbacSuper = new RbacApiClient(superApi);
    const tenantGov = new TenantGovernanceApi(superApi);
    const grantableTree = await rbacSuper.getRoleGrantableMenuTree();

    const pkgMallOnId = await tenantGov.createTestPackage({
      packageName: `e2e_mall_on_${suffix}`,
      menuIds: collectMallPackageMenuIds(grantableTree, {
        includeMember: true,
        includeMall: true,
        includePay: true,
      }),
    });
    registerCleanup(async () => {
      await tenantGov.deletePackages([pkgMallOnId]).catch(() => {});
    });

    const pkgOnlyMemId = await tenantGov.createTestPackage({
      packageName: `e2e_mall_off_${suffix}`,
      menuIds: collectMallPackageMenuIds(grantableTree, {
        includeMember: true,
        includeMall: false,
        includePay: false,
      }),
    });
    registerCleanup(async () => {
      await tenantGov.deletePackages([pkgOnlyMemId]).catch(() => {});
    });

    const tenantAdminPwd = `Mall#${seedNum.toString(36).slice(-5)}Az`;
    const tenantMallOn = await tenantGov.createTestTenant({
      tenantCode: `e2e_ml_${suffix}`.slice(0, 26),
      tenantName: `e2e_商城门店_${suffix}`,
      packageId: pkgMallOnId,
      accountCount: 15,
      adminUsername: `e2e_mla_${suffix}`,
      adminPassword: tenantAdminPwd,
    });
    registerCleanup(async () => {
      await tenantGov
        .deleteTestTenants([tenantMallOn.tenantId], [tenantMallOn.tenantCode])
        .catch(() => {});
    });

    const tenantOnlyMem = await tenantGov.createTestTenant({
      tenantCode: `e2e_mm_${suffix}`.slice(0, 26),
      tenantName: `e2e_纯会员门店_${suffix}`,
      packageId: pkgOnlyMemId,
      accountCount: 10,
      adminUsername: `e2e_mma_${suffix}`,
      adminPassword: tenantAdminPwd,
    });
    registerCleanup(async () => {
      await tenantGov
        .deleteTestTenants([tenantOnlyMem.tenantId], [tenantOnlyMem.tenantCode])
        .catch(() => {});
    });

    const mallOnBoot = await anonMemberBase.withTenant(tenantMallOn.tenantId).getBootConfig();
    assertBootConfigMallEnabled(mallOnBoot, tenantMallOn.tenantId);

    const tenantAdminLogin = await loginForMemberThroughUi(page, targetVariant, {
      tenantCode: tenantMallOn.tenantCode,
      username: tenantMallOn.adminUsername,
      password: tenantAdminPwd,
    });
    const tenantAdminApi = baseApi.withAuth(tenantAdminLogin.tokenValue, tenantMallOn.tenantId);
    const mallAdmin = new ExtMallAdminApiClient(tenantAdminApi);
    const payAdmin = new ExtPayApiClient(tenantAdminApi, reqCtx, e2eConfig.apiBaseUrl, {
      token: tenantAdminLogin.tokenValue,
      tenantId: tenantMallOn.tenantId,
    });
    registerCleanup(async () => {
      await tenantAdminApi.logout().catch(() => {});
    });

    const mockMerchantSecret = randomBytes(16).toString('hex');
    const mockMerchant = await payAdmin.createMerchant({
      merchantName: `e2e_商城默认MOCK_${suffix}`,
      merchantCode: `e2e_ml_mock_${suffix}`.slice(0, 32),
      channelType: 'MOCK',
      publicConfig: { defaultExpireMinutes: 30 },
      secretConfig: { mockSecret: mockMerchantSecret },
      isDefault: true,
      enabled: true,
    });
    registerCleanup(async () => {
      await payAdmin.deleteMerchants([mockMerchant.id]).catch(() => {});
    });

    // ==================== 阶段 1：运营素材上传、HTML 阻断、两级分类/单多规格商品/轮播与 3 页 UI 核验 ====================
    const productMedia = await mallAdmin.uploadPublicMedia('product', pngBytes, `spu-${suffix}.png`);
    const bannerMedia = await mallAdmin.uploadPublicMedia('banner', pngBytes, `bnr-${suffix}.png`);
    expect(productMedia.objectKey).toBeTruthy();
    expect(bannerMedia.objectKey).toBeTruthy();

    const rootCategory = await mallAdmin.createCategory({
      parentId: '0',
      categoryName: `e2e_精品器物_${suffix}`,
      sort: 1,
      status: 0,
    });
    const subCategory = await mallAdmin.createCategory({
      parentId: rootCategory.id,
      categoryName: `e2e_手作茶具_${suffix}`,
      sort: 1,
      status: 0,
    });
    assertMallSnowflakeStringIds(
      subCategory as unknown as Record<string, unknown>,
      ['id', 'parentId'],
      'createCategory',
    );

    // 负测：纯结构化详情块严禁 HTML / script 标签落库
    await mallAdmin.createProductExpectError(
      {
        spuName: `e2e_非法HTML商品_${suffix}`,
        categoryId: subCategory.id,
        specMode: 'SINGLE',
        coverUrl: productMedia.objectKey,
        detailBlocks: [{ type: 'TEXT', content: '<script>alert(1)</script>' }],
        saleStatus: 'DRAFT',
        skus: [{ price: 10, stock: 5, status: 0 }],
      },
      [100001, 100002, 400],
    );

    const singleSpuName = `e2e_单规格陶瓷杯_${suffix}`;
    const singleSpu = await mallAdmin.createProduct({
      spuName: singleSpuName,
      subtitle: '窑变釉手工烧制',
      categoryId: subCategory.id,
      specMode: 'SINGLE',
      coverUrl: productMedia.objectKey,
      sliderImages: [productMedia.objectKey],
      detailBlocks: [
        { type: 'TEXT', content: '纯结构化商品参数说明，严禁富文本注入。' },
        { type: 'IMAGE', imageUrl: productMedia.objectKey, caption: '实拍质感细节' },
      ],
      isRecommended: 1,
      saleStatus: 'ON_SALE',
      sort: 1,
      skus: [{ skuCode: `SKU_S_${suffix}`.slice(0, 48), price: '88.00', stock: 30, status: 0 }],
    });
    const singleSku = singleSpu.skus[0]!;
    assertMallSnowflakeStringIds(
      singleSpu as unknown as Record<string, unknown>,
      ['id', 'categoryId'],
      'singleSpu',
    );
    assertStructuredDetailBlocksClean(singleSpu.detailBlocks, '单规格商品详情块');

    const multiSpuName = `e2e_多规格礼盒_${suffix}`;
    const multiTextBlock = `e2e_礼盒结构化说明_${suffix}`;
    const multiSpu = await mallAdmin.createProduct({
      spuName: multiSpuName,
      subtitle: '双规格对照验证缺货置灰',
      categoryId: subCategory.id,
      specMode: 'MULTI',
      specSchema: [{ name: '版本', values: ['标准版', '断货版'] }],
      coverUrl: productMedia.objectKey,
      sliderImages: [productMedia.objectKey],
      detailBlocks: [{ type: 'TEXT', content: multiTextBlock }],
      isRecommended: 1,
      saleStatus: 'ON_SALE',
      sort: 2,
      skus: [
        {
          skuCode: `SKU_M1_${suffix}`.slice(0, 48),
          specLabel: '标准版',
          specValues: [{ name: '版本', value: '标准版' }],
          price: '128.00',
          stock: 20,
          status: 0,
        },
        {
          skuCode: `SKU_M2_${suffix}`.slice(0, 48),
          specLabel: '断货版',
          specValues: [{ name: '版本', value: '断货版' }],
          price: '158.00',
          stock: 0,
          status: 0,
        },
      ],
    });
    assertStructuredDetailBlocksClean(multiSpu.detailBlocks, '多规格商品详情块');

    const oversellSpu = await mallAdmin.createProduct({
      spuName: `e2e_限购防超卖_${suffix}`,
      categoryId: subCategory.id,
      specMode: 'SINGLE',
      coverUrl: productMedia.objectKey,
      detailBlocks: [{ type: 'TEXT', content: '库存 2 件用于并发防超卖验证' }],
      isRecommended: 0,
      saleStatus: 'ON_SALE',
      sort: 3,
      skus: [{ skuCode: `SKU_O_${suffix}`.slice(0, 48), price: '19.90', stock: 2, status: 0 }],
    });
    const oversellSku = oversellSpu.skus[0]!;

    const bannerTitle = `e2e_精品轮播_${suffix}`;
    const banner = await mallAdmin.createBanner({
      title: bannerTitle,
      imageUrl: bannerMedia.objectKey,
      linkType: 'PRODUCT',
      linkTarget: singleSpu.id,
      sort: 1,
      status: 0,
    });

    await verifyMallCatalogPagesRenderedThroughUi(page, {
      bannerId: banner.id,
      bannerTitle,
      rootCategoryId: rootCategory.id,
      rootCategoryName: rootCategory.categoryName,
      singleSpuId: singleSpu.id,
      multiSpuId: multiSpu.id,
    });

    // ==================== 阶段 2：390×844 H5 游客浏览、回跳、购物车与收货地址 CRUD + 密文校验 ====================
    const buyer1Phone = buildTestPhone('135', seedNum, targetVariant === 'admin-web-vben' ? 12 : 2);
    const buyer2Phone = buildTestPhone('136', seedNum, targetVariant === 'admin-web-vben' ? 22 : 12);
    const receiverPhone = buildTestPhone('139', seedNum, targetVariant === 'admin-web-vben' ? 32 : 22);

    const mp1 = await createMpPage();
    const mallHomeUrl = buildMpPageUrl(e2eConfig.mpWebUrl, '/#/pages/home/index', {
      tenantId: tenantMallOn.tenantId,
    });
    await openMpMallHomeGuestThroughUi(mp1.page, mallHomeUrl, {
      spuId: singleSpu.id,
      spuName: singleSpuName,
    });

    const buyer1Login = await verifyMpProductDetailAndGuestRedirectLoginThroughUi(mp1.page, {
      mpWebUrl: e2eConfig.mpWebUrl,
      tenantId: tenantMallOn.tenantId,
      spuId: multiSpu.id,
      expectedTextBlock: multiTextBlock,
      outOfStockSpecValue: '断货版',
      mockPhone: buyer1Phone,
      mockNickname: `e2e_买家甲_${suffix}`,
    });
    const buyer1Mall = buyer1MallBase
      .withTenant(tenantMallOn.tenantId)
      .withSession(buyer1Login.tokenValue);
    registerCleanup(async () => {
      await buyer1MemberBase
        .withTenant(tenantMallOn.tenantId)
        .withSession(buyer1Login.tokenValue)
        .logout()
        .catch(() => {});
    });

    const buyer2Login = await buyer2MemberBase.withTenant(tenantMallOn.tenantId).loginByMock({
      phone: buyer2Phone,
      nickname: `e2e_买家乙_${suffix}`,
    });
    const buyer2Mall = buyer2MallBase
      .withTenant(tenantMallOn.tenantId)
      .withSession(buyer2Login.tokenValue);
    registerCleanup(async () => {
      await buyer2MemberBase
        .withTenant(tenantMallOn.tenantId)
        .withSession(buyer2Login.tokenValue)
        .logout()
        .catch(() => {});
    });

    // 收货地址 CRUD + 只读 DB 密文核验
    const tempAddr = await buyer1Mall.createAddress({
      receiverName: '临时地址',
      receiverPhone: buildTestPhone('139', seedNum, 77),
      provinceName: '浙江省',
      cityName: '杭州市',
      districtName: '西湖区',
      detailAddress: '文三路临时测试门牌',
      isDefault: 0,
    });
    const mainAddr = await buyer1Mall.createAddress({
      receiverName: `收货人甲_${suffix}`.slice(0, 20),
      receiverPhone,
      provinceName: '广东省',
      provinceCode: '440000',
      cityName: '深圳市',
      cityCode: '440300',
      districtName: '南山区',
      districtCode: '440305',
      detailAddress: '科技园测试大厦 801',
      isDefault: 0,
    });
    await buyer1Mall.updateAddress(mainAddr.id, {
      receiverName: `收货人甲_${suffix}`.slice(0, 20),
      receiverPhone,
      provinceName: '广东省',
      provinceCode: '440000',
      cityName: '深圳市',
      cityCode: '440300',
      districtName: '南山区',
      districtCode: '440305',
      detailAddress: '科技园测试大厦 901',
      isDefault: 0,
    });
    await buyer1Mall.setDefaultAddress(mainAddr.id);
    await buyer1Mall.deleteAddress(tempAddr.id);

    const addrCipherRow = await db.queryOne<{ receiver_phone: string | null }>(
      'SELECT receiver_phone FROM ext_mall_address WHERE id = ? AND deleted = 0',
      [mainAddr.id],
    );
    assertEncryptedReceiverPhone(
      receiverPhone,
      addrCipherRow?.receiver_phone,
      'ext_mall_address.receiver_phone',
    );

    // UI 加购单规格商品 + API 校验购物车改量/勾选/删项
    const multiInStockSku = multiSpu.skus.find((s) => s.stock > 0)!;
    await buyer1Mall.addCartItem({ skuId: multiInStockSku.id, qty: 1 });
    await buyer1Mall.deleteCartItems([multiInStockSku.id]);
    await addSingleSpecProductToCartThroughUi(
      mp1.page,
      e2eConfig.mpWebUrl,
      tenantMallOn.tenantId,
      singleSpu.id,
    );
    await buyer1Mall.updateCartItems({ skuId: singleSku.id, qty: 2, selected: 1 });
    const cartState = await buyer1Mall.getCart();
    expect(cartState.selectedQty).toBe(2);

    // ==================== 阶段 3：防跳价 128023、防重 128024、并发防超卖 128015 与 H5 沙箱支付闭环 ====================
    const previewBeforePriceChange = await buyer1Mall.previewOrder({
      source: 'DIRECT_BUY',
      skuId: singleSku.id,
      qty: 1,
    });
    expect(Number(previewBeforePriceChange.payAmount)).toBe(88);

    await mallAdmin.updateProduct(singleSpu.id, {
      spuCode: singleSpu.spuCode,
      spuName: singleSpuName,
      subtitle: '窑变釉手工烧制',
      categoryId: subCategory.id,
      specMode: 'SINGLE',
      coverUrl: productMedia.objectKey,
      sliderImages: [productMedia.objectKey],
      detailBlocks: [
        { type: 'TEXT', content: '纯结构化商品参数说明，严禁富文本注入。' },
        { type: 'IMAGE', imageUrl: productMedia.objectKey, caption: '实拍质感细节' },
      ],
      isRecommended: 1,
      saleStatus: 'ON_SALE',
      sort: 1,
      skus: [{ id: singleSku.id, skuCode: singleSku.skuCode, price: '99.00', status: 0 }],
    });

    await buyer1Mall.createOrderExpectError(
      {
        source: 'DIRECT_BUY',
        skuId: singleSku.id,
        qty: 1,
        addressId: mainAddr.id,
        expectedPayAmount: previewBeforePriceChange.payAmount,
        clientOrderToken: `tok-price-${suffix}`,
      },
      [EXT_MALL_CODES.ORDER_PRICE_CHANGED],
    );
    const previewAfterPriceChange = await buyer1Mall.previewOrder({
      source: 'DIRECT_BUY',
      skuId: singleSku.id,
      qty: 1,
    });
    expect(Number(previewAfterPriceChange.payAmount)).toBe(99);

    // 防重提交 128024 + 主动取消原子回补库存
    const stockBeforeDup = Number(
      (
        await db.queryOne<{ stock: number }>('SELECT stock FROM ext_mall_sku WHERE id = ?', [
          singleSku.id,
        ])
      )?.stock ?? 0,
    );
    const dupToken = `tok-dup-${suffix}`;
    const dupFirstOrder = await buyer1Mall.createOrder({
      source: 'DIRECT_BUY',
      skuId: singleSku.id,
      qty: 1,
      addressId: mainAddr.id,
      expectedPayAmount: '99.00',
      clientOrderToken: dupToken,
    });
    // POST /app/mall/orders 叠加底座 @Idempotent（窗口内返 40003）与业务 clientOrderToken（300s 内返 128024），双层防重均合法拦截
    await buyer1Mall.createOrderExpectError(
      {
        source: 'DIRECT_BUY',
        skuId: singleSku.id,
        qty: 1,
        addressId: mainAddr.id,
        expectedPayAmount: '99.00',
        clientOrderToken: dupToken,
      },
      [EXT_MALL_CODES.ORDER_DUPLICATE_SUBMIT, 40003],
    );
    const canceledDup = await buyer1Mall.cancelOrder(dupFirstOrder.orderNo);
    expect(canceledDup.status).toBe('CLOSED');
    const stockAfterDupCancel = Number(
      (
        await db.queryOne<{ stock: number }>('SELECT stock FROM ext_mall_sku WHERE id = ?', [
          singleSku.id,
        ])
      )?.stock ?? 0,
    );
    computeStockDeltaInvariant(stockBeforeDup, stockAfterDupCancel, 0, '取消防重测试单库存完整回补');

    // 并发下单防超卖（stock=2 并发 5 笔 -> 恰 2 成功、3 报 128015）
    const oversellResults = await Promise.all(
      [1, 2, 3, 4, 5].map((idx) =>
        buyer1Mall.createOrderRaw({
          source: 'DIRECT_BUY',
          skuId: oversellSku.id,
          qty: 1,
          addressId: mainAddr.id,
          expectedPayAmount: '19.90',
          clientOrderToken: `tok-os-${idx}-${suffix}`,
        }),
      ),
    );
    const oversellEval = evaluateConcurrentOversellOutcomes(
      oversellResults.map((res) => ({
        ok: res.status === 200 && res.envelope.code === 200,
        code: res.envelope.code,
        orderNo: res.envelope.data?.orderNo,
      })),
      2,
    );
    const oversellDbAfter = Number(
      (
        await db.queryOne<{ stock: number }>('SELECT stock FROM ext_mall_sku WHERE id = ?', [
          oversellSku.id,
        ])
      )?.stock ?? -1,
    );
    expect(oversellDbAfter).toBe(0);
    for (const orderNo of oversellEval.succeededOrderNos) {
      await buyer1Mall.cancelOrder(orderNo);
    }
    const oversellDbRestored = Number(
      (
        await db.queryOne<{ stock: number }>('SELECT stock FROM ext_mall_sku WHERE id = ?', [
          oversellSku.id,
        ])
      )?.stock ?? -1,
    );
    expect(oversellDbRestored).toBe(2);

    // 手机视口 H5 完成购物车结算 + 沙箱模拟支付穿透真实 HMAC 验签回调推进 PENDING_SHIP
    const stockBeforePaid1 = Number(
      (
        await db.queryOne<{ stock: number }>('SELECT stock FROM ext_mall_sku WHERE id = ?', [
          singleSku.id,
        ])
      )?.stock ?? 0,
    );
    const { order: paidOrder1 } = await checkoutFromCartAndMockPayThroughUi(
      mp1.page,
      e2eConfig.mpWebUrl,
      tenantMallOn.tenantId,
      { buyerRemark: `e2e_cart_checkout_${suffix}` },
    );
    const stockAfterPaid1 = Number(
      (
        await db.queryOne<{ stock: number }>('SELECT stock FROM ext_mall_sku WHERE id = ?', [
          singleSku.id,
        ])
      )?.stock ?? 0,
    );
    computeStockDeltaInvariant(stockBeforePaid1, stockAfterPaid1, -2, '购物车下单扣减 2 件库存');

    const orderDbRow = await db.queryOne<{
      status: string;
      pay_channel: string | null;
      receiver_phone: string | null;
    }>(
      'SELECT status, pay_channel, receiver_phone FROM ext_mall_order WHERE order_no = ?',
      [paidOrder1.orderNo],
    );
    expect(orderDbRow?.status).toBe('PENDING_SHIP');
    expect(orderDbRow?.pay_channel).toBe('MOCK');
    assertEncryptedReceiverPhone(
      receiverPhone,
      orderDbRow?.receiver_phone,
      'ext_mall_order.receiver_phone',
    );

    const orderItemDbRow = await db.queryOne<{
      spu_name: string;
      spec_label: string;
      qty: number;
      unit_price: string | number;
      subtotal: string | number;
    }>(
      'SELECT spu_name, spec_label, qty, unit_price, subtotal FROM ext_mall_order_item WHERE order_no = ?',
      [paidOrder1.orderNo],
    );
    expect(orderItemDbRow).toBeTruthy();
    assertOrderItemSnapshotImmutable(
      {
        spuName: orderItemDbRow!.spu_name,
        specLabel: orderItemDbRow!.spec_label,
        qty: orderItemDbRow!.qty,
        unitPrice: orderItemDbRow!.unit_price,
        subtotal: orderItemDbRow!.subtotal,
      },
      {
        spuName: singleSpuName,
        specLabel: '默认规格',
        qty: 2,
        unitPrice: '99.00',
        subtotal: '198.00',
      },
    );

    await openMallOrderDetailAndVerifyPhoneThroughUi(page, paidOrder1.id, receiverPhone);

    // ==================== 阶段 4：单切片 25s 超时关单双通道专项（严格只读探针） ====================
    const stockBeforeTimeout = Number(
      (
        await db.queryOne<{ stock: number }>('SELECT stock FROM ext_mall_sku WHERE id = ?', [
          singleSku.id,
        ])
      )?.stock ?? 0,
    );
    const [timeoutOrderA1, timeoutOrderA2, timeoutOrderB] = await Promise.all([
      buyer1Mall.createOrder({
        source: 'DIRECT_BUY',
        skuId: singleSku.id,
        qty: 1,
        addressId: mainAddr.id,
        expectedPayAmount: '99.00',
        clientOrderToken: `tok-tmo-a1-${suffix}`,
      }),
      buyer1Mall.createOrder({
        source: 'DIRECT_BUY',
        skuId: singleSku.id,
        qty: 1,
        addressId: mainAddr.id,
        expectedPayAmount: '99.00',
        clientOrderToken: `tok-tmo-a2-${suffix}`,
      }),
      buyer1Mall.createOrder({
        source: 'DIRECT_BUY',
        skuId: singleSku.id,
        qty: 1,
        addressId: mainAddr.id,
        expectedPayAmount: '99.00',
        clientOrderToken: `tok-tmo-b-${suffix}`,
      }),
    ]);

    const stockDuringTimeout = Number(
      (
        await db.queryOne<{ stock: number }>('SELECT stock FROM ext_mall_sku WHERE id = ?', [
          singleSku.id,
        ])
      )?.stock ?? 0,
    );
    computeStockDeltaInvariant(stockBeforeTimeout, stockDuringTimeout, -3, '3 笔超时单下单扣减');

    const latestExpireMs = Math.max(
      parseLocalDateTimeMillis(timeoutOrderA1.expireTime),
      parseLocalDateTimeMillis(timeoutOrderA2.expireTime),
      parseLocalDateTimeMillis(timeoutOrderB.expireTime),
    );
    const waitMs = Math.min(32_000, Math.max(1_000, latestExpireMs - Date.now() + 350));
    await sleep(waitMs);

    // 通道 A1：支付侧到期拦截（若极短窗口内恰好被 5s 扫表先闭单，允许 128022 并二次核验 CLOSED 超时原因）
    await buyer1Mall.confirmMockPayExpectError(
      timeoutOrderA1.orderNo,
      [EXT_MALL_CODES.ORDER_EXPIRED, EXT_MALL_CODES.ORDER_STATE_NOT_ALLOWED],
    );
    const rowA1 = await db.queryOne<{ status: string; close_reason: string | null }>(
      'SELECT status, close_reason FROM ext_mall_order WHERE order_no = ?',
      [timeoutOrderA1.orderNo],
    );
    expect(rowA1?.status).toBe('CLOSED');
    expect(rowA1?.close_reason ?? '').toContain('超时');

    // 通道 A2：读写侧查询惰性过期立即收敛 CLOSED
    const lazyDetailA2 = await buyer1Mall.getOrderDetail(timeoutOrderA2.orderNo);
    expect(lazyDetailA2.status).toBe('CLOSED');

    // 通道 B：绝不调用详情/支付接口，纯靠后台 5s 扫表自动关单
    await expect
      .poll(
        async () => {
          const rowB = await db.queryOne<{ status: string }>(
            'SELECT status FROM ext_mall_order WHERE order_no = ?',
            [timeoutOrderB.orderNo],
          );
          return rowB?.status ?? '';
        },
        {
          timeout: 22_000,
          intervals: [500, 1_000, 1_500],
          message: `等待后台扫表自动关闭超期订单 ${timeoutOrderB.orderNo}`,
        },
      )
      .toBe('CLOSED');

    await expect
      .poll(
        async () =>
          Number(
            (
              await db.queryOne<{ stock: number }>('SELECT stock FROM ext_mall_sku WHERE id = ?', [
                singleSku.id,
              ])
            )?.stock ?? -1,
          ),
        {
          timeout: 10_000,
          intervals: [300, 600],
          message: '等待 3 笔超期关单库存完整原子回补',
        },
      )
      .toBe(stockBeforeTimeout);

    // ==================== 阶段 5：履约、两类整单售后、128026、确认收货、IDOR 与 128001 降级 ====================
    // 5.1 仅退款（REFUND_ONLY）：待发货态申请 -> 管理端 UI 审核同意 -> 原路退款 -> SKU 库存回补 +2
    const refundOnlyAs = await buyer1Mall.applyAfterSale({
      orderNo: paidOrder1.orderNo,
      afterSaleType: 'REFUND_ONLY',
      reason: '拍错了 / 不想要了',
      description: 'E2E 仅退款回库验证',
    });
    const stockBeforeRefundOnly = Number(
      (
        await db.queryOne<{ stock: number }>('SELECT stock FROM ext_mall_sku WHERE id = ?', [
          singleSku.id,
        ])
      )?.stock ?? 0,
    );
    await auditMallAfterSaleThroughUi(page, refundOnlyAs.id, {
      approved: true,
      auditRemark: 'E2E 同意仅退款并原路退回',
    });
    await expect
      .poll(async () => (await buyer1Mall.getAfterSaleDetail(refundOnlyAs.afterSaleNo)).status, {
        timeout: 15_000,
        intervals: [300, 800],
      })
      .toBe('REFUNDED');
    const paidOrder1After = await buyer1Mall.getOrderDetail(paidOrder1.orderNo);
    expect(paidOrder1After.status).toBe('CLOSED');
    expect(paidOrder1After.afterSaleStatus).toBe('REFUNDED');
    const stockAfterRefundOnly = Number(
      (
        await db.queryOne<{ stock: number }>('SELECT stock FROM ext_mall_sku WHERE id = ?', [
          singleSku.id,
        ])
      )?.stock ?? 0,
    );
    computeStockDeltaInvariant(
      stockBeforeRefundOnly,
      stockAfterRefundOnly,
      2,
      '仅退款完成后自动回补 2 件库存',
    );

    // 5.2 退货退款（RETURN_REFUND）：发货 -> 私有凭证申请 -> 128026 拦截收货 -> 审核 -> 回填物流 -> 确认收货退款（严禁回库）
    const paidOrder2 = await buyer1Mall.createOrder({
      source: 'DIRECT_BUY',
      skuId: singleSku.id,
      qty: 1,
      addressId: mainAddr.id,
      expectedPayAmount: '99.00',
      clientOrderToken: `tok-rr-${suffix}`,
    });
    const mockPay2 = await buyer1Mall.confirmMockPay(paidOrder2.orderNo);
    expect(mockPay2.orderStatus).toBe('PENDING_SHIP');

    await shipMallOrderThroughUi(page, targetVariant, paidOrder2.id, {
      shipCompany: '顺丰速运',
      shipNo: `SF${seedNum}`,
    });

    const { afterSale: returnRefundAs, submittedEvidenceKeys } =
      await applyReturnRefundWithEvidenceThroughUi(
        mp1.page,
        e2eConfig.mpWebUrl,
        tenantMallOn.tenantId,
        paidOrder2.orderNo,
        {
          reason: '商品质量问题 / 破损',
          description: 'E2E 退货退款与私有凭证闭环',
          evidencePngBuffer: pngBytes,
        },
      );
    assertRelativeEvidenceKeysOnly(submittedEvidenceKeys);

    // 在途售后严格拦截确认收货（128026）
    await buyer1Mall.confirmReceiveExpectError(paidOrder2.orderNo, [
      EXT_MALL_CODES.ORDER_HAS_ACTIVE_AFTER_SALE,
    ]);

    await auditMallAfterSaleThroughUi(page, returnRefundAs.id, {
      approved: true,
      returnInstructions: '请寄回深圳市南山区科技园售后仓 1 号库',
      auditRemark: '已核验凭证，同意退货',
      expectEvidenceCount: 1,
    });

    await submitReturnLogisticsThroughUi(
      mp1.page,
      e2eConfig.mpWebUrl,
      tenantMallOn.tenantId,
      returnRefundAs.afterSaleNo,
      {
        returnCompany: '顺丰速运',
        returnNo: `SFR${seedNum}`,
      },
    );

    const stockBeforeReturnRefund = Number(
      (
        await db.queryOne<{ stock: number }>('SELECT stock FROM ext_mall_sku WHERE id = ?', [
          singleSku.id,
        ])
      )?.stock ?? 0,
    );
    await confirmMallAfterSaleReceiveThroughUi(page, returnRefundAs.id);
    await expect
      .poll(async () => (await buyer1Mall.getAfterSaleDetail(returnRefundAs.afterSaleNo)).status, {
        timeout: 15_000,
        intervals: [300, 800],
      })
      .toBe('REFUNDED');
    const stockAfterReturnRefund = Number(
      (
        await db.queryOne<{ stock: number }>('SELECT stock FROM ext_mall_sku WHERE id = ?', [
          singleSku.id,
        ])
      )?.stock ?? 0,
    );
    computeStockDeltaInvariant(
      stockBeforeReturnRefund,
      stockAfterReturnRefund,
      0,
      '退货退款完成后严禁自动回补库存',
    );

    // 5.3 正常发货 -> 手机视口 H5 买家确认收货完成
    const paidOrder3 = await buyer1Mall.createOrder({
      source: 'DIRECT_BUY',
      skuId: singleSku.id,
      qty: 1,
      addressId: mainAddr.id,
      expectedPayAmount: '99.00',
      clientOrderToken: `tok-recv-${suffix}`,
    });
    await buyer1Mall.confirmMockPay(paidOrder3.orderNo);
    await shipMallOrderThroughUi(page, targetVariant, paidOrder3.id, {
      shipCompany: '京东物流',
      shipNo: `JD${seedNum}`,
    });
    await confirmOrderReceiveThroughUi(
      mp1.page,
      e2eConfig.mpWebUrl,
      tenantMallOn.tenantId,
      paidOrder3.orderNo,
    );

    // 5.4 IDOR 跨会员越权拦截
    await buyer2Mall.getOrderDetailExpectError(paidOrder3.orderNo, [EXT_MALL_CODES.ORDER_NOT_FOUND]);
    await buyer2Mall.getAfterSaleDetailExpectError(returnRefundAs.afterSaleNo, [
      EXT_MALL_CODES.AFTER_SALE_NOT_FOUND,
    ]);
    await buyer2Mall.applyAfterSaleExpectError(
      {
        orderNo: paidOrder3.orderNo,
        afterSaleType: 'RETURN_REFUND',
        reason: '越权测试',
      },
      [EXT_MALL_CODES.ORDER_NOT_FOUND],
    );

    // 5.5 仅授 member 门店访问商城接口抛 128001，H5 首页动态降级为 2 栏纯会员壳态
    await anonMallBase
      .withTenant(tenantOnlyMem.tenantId)
      .getHomeExpectError([EXT_MALL_CODES.EXTENSION_NOT_GRANTED]);
    const onlyMemHomeUrl = buildMpPageUrl(e2eConfig.mpWebUrl, '/#/pages/home/index', {
      tenantId: tenantOnlyMem.tenantId,
    });
    await verifyMpDowngradeToPureMemberThroughUi(mp1.page, onlyMemHomeUrl);
  });
});
