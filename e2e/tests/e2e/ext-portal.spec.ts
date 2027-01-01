import { request as playwrightRequest } from '@playwright/test';
import { SolidApiClient, type RouteMenuResponse } from '../../src/clients/api-client';
import { assertCloudInternalShellsReady } from '../../src/clients/cloud-probe-client';
import {
  ExtPortalApiClient,
  readScopedLeadCaptchaCode,
} from '../../src/clients/ext-portal-api-client';
import { RbacApiClient, type MenuTreeNode } from '../../src/clients/rbac-api-client';
import { TenantGovernanceApi } from '../../src/clients/tenant-api-client';
import { assertSameTokenRejected } from '../../src/core/cloud-parity-rules';
import {
  EXT_PORTAL_ADMIN_ROUTES,
  EXT_PORTAL_CODES,
  EXT_PORTAL_EXTENSION_ID,
  EXT_PORTAL_MENU_IDS,
  EXT_PORTAL_TABLES,
  assertPortalLeadExportWorkbookMasked,
  assertPortalLeadListMasked,
  assertPortalSnowflakeStringIds,
  buildMaliciousSvgBytes,
  buildValidPdfBytes,
  buildValidPngBytes,
  formatServerLocalDateTime,
} from '../../src/core/ext-portal-rules';
import { parseXlsxBuffer } from '../../src/core/xlsx-codec';
import { expect, test } from '../../src/fixtures/test-fixtures';
import {
  loginForPortalThroughUi,
  verifyPortalLeadThroughUi,
  visitAllSixExtPortalViewsThroughUi,
} from '../../src/pages/ext-portal-actions';
import { collectRoutePaths } from '../../src/pages/tenant-actions';

/**
 * 工单 `#481`（`Spec 14D-T3`）`ext-portal` 后端与双轨管理端全栈双态闭环（`@ext-portal`，零启动 `28004`）：
 * 在 `bootstrap` 单体与 Cloud 微服务三壳双态 × 双轨管理端（`admin-web` / `admin-web-vben`）下贯通 5 阶段验收：
 * 1. 超管 UI 登录、`enabledExtensions` 与 6 条动态路由核验、只读 DB 核验 12 张物理表与 37 条 `platform_only=0` 菜单种子及 Cloud 直击 `cloud-system:28102` 缺 `SA-SAME-TOKEN` 全返 `403`；
 * 2. 多租户套餐门控（未授 `portal` 套餐返 `403` / 回收套餐后公开访问返 `131003`）、细粒度只读角色 `403`、Cloud 网关 `anonymous-only-paths` 剥离 `satoken-admin` 不串租户、主域名禁删 `131006`/原子切换与导航 2 级限制 `131023`；
 * 3. 双轨管理端（`admin-web` / `admin-web-vben`）6 视图（站点配置/首页编排/内容管理/帮助文档/资料下载/留资线索）全覆盖巡检；
 * 4. 公开图片封禁裸 SVG（`131020`）与合法 PNG 上传、50MB 原始流 PDF 上传、`PT2S` 定时发布自动推进 `PUBLISHED` 与 `siteVersion` 递增、阅读/下载计数 `PT2S` 异步批刷落库 DB 实证；
 * 5. 五层留资防刷闭环（场景隔离验证码错码 `131012` + 原子烧毁、真码建单 + DB `@FieldEncrypt` 密文 + `CREATE` 日志、蜜罐静默假成功零落库、IP 短窗突发 `429`、同联系方式小时频控 `131015`）+ 双轨管理端留资脱敏/明文详情/只追加跟进 + Fesod 脱敏 Excel 导出校验。
 *
 * @author Ateng
 * @since 2027-01-01
 */

const PORTAL_MENU_ID_SET = new Set<string>(EXT_PORTAL_MENU_IDS);

function collectNonPlatformMenuIds(
  nodes: Array<RouteMenuResponse | MenuTreeNode>,
  includePortal: boolean,
): string[] {
  const ids = new Set<string>();
  const walk = (list: Array<RouteMenuResponse | MenuTreeNode>): void => {
    for (const node of list) {
      if (node.platformOnly === true) {
        continue;
      }
      const id = String(node.id);
      if (!includePortal && PORTAL_MENU_ID_SET.has(id)) {
        continue;
      }
      ids.add(id);
      if (Array.isArray(node.children) && node.children.length > 0) {
        walk(node.children);
      }
    }
  };
  walk(nodes);
  return Array.from(ids);
}

test.describe('ext-portal 企业官网与多租户 CMS 治理面双态闭环 @ext-portal', () => {
  test('贯通 12 表 37 菜单、套餐与权限门控、双轨 6 视图、媒体定时发布异步计数与五层留资防刷闭环', async ({
    browser,
    page,
    e2eConfig,
    targetVariant,
    invariants,
    db,
    redis,
    registerCleanup,
  }) => {
    test.setTimeout(e2eConfig.serverMode === 'cloud' ? 600_000 : 480_000);
    if (!e2eConfig.adminPassword) {
      throw new Error(
        '未解析到超级管理员密码，请配置 E2E_ADMIN_PASSWORD 或本地 application-local.yml 中 super-admin-password',
      );
    }

    const reqCtx = await playwrightRequest.newContext();
    const anonCtx = await playwrightRequest.newContext();
    registerCleanup(async () => {
      await anonCtx.dispose();
      await reqCtx.dispose();
    });

    const baseApi = new SolidApiClient(reqCtx, e2eConfig.apiBaseUrl);
    const anonApi = new SolidApiClient(anonCtx, e2eConfig.apiBaseUrl);
    const anonPortalApi = new ExtPortalApiClient(anonApi);

    const variantTag = targetVariant === 'admin-web-vben' ? 'vb' : 'aw';
    const timeTag = Date.now().toString(36);
    const suffix = `${variantTag}_${timeTag}`;
    const domainRunKey = `${variantTag}-${timeTag}`.toLowerCase();

    // ==================== 阶段 1：超管 UI 登录、12 表/37 菜单只读 DB 与 Cloud 零信任 ====================
    const adminLogin = await loginForPortalThroughUi(page, targetVariant, {
      username: e2eConfig.adminUsername,
      password: e2eConfig.adminPassword,
      tenantCode: '000000',
    });
    const adminApi = baseApi.withAuth(adminLogin.tokenValue, adminLogin.tenantId || '0');
    registerCleanup(async () => {
      await adminApi.logout().catch(() => {});
    });

    const [adminInfo, adminRoutes] = await Promise.all([
      adminApi.getAuthInfo(),
      adminApi.getAuthRoutes(),
    ]);
    expect(
      adminInfo.enabledExtensions ?? [],
      `${targetVariant} 启用 ext-portal 时 enabledExtensions 应包含 portal`,
    ).toContain(EXT_PORTAL_EXTENSION_ID);

    const routePaths = collectRoutePaths(adminRoutes);
    for (const portalRoute of EXT_PORTAL_ADMIN_ROUTES) {
      expect(routePaths, `动态路由树应挂载门户页面 ${portalRoute}`).toContain(portalRoute);
    }

    // 只读 DB 核验 12 张物理表全部就绪，37 条确定性菜单种子全部存在且 platform_only=0
    for (const table of EXT_PORTAL_TABLES) {
      const cntRow = await db.queryOne<{ cnt: number | string }>(
        `SELECT COUNT(*) AS cnt FROM ${table}`,
      );
      expect(cntRow, `门户物理表 ${table} 必须已初始化可读`).not.toBeNull();
    }
    const placeholders = EXT_PORTAL_MENU_IDS.map(() => '?').join(',');
    const menuRows = await db.queryAll<{ id: string | number; platform_only: number | string }>(
      `SELECT id, platform_only FROM sys_menu WHERE id IN (${placeholders}) AND deleted = 0`,
      EXT_PORTAL_MENU_IDS,
    );
    expect(menuRows, '37 条 ext-portal 确定性菜单种子必须全部落库').toHaveLength(
      EXT_PORTAL_MENU_IDS.length,
    );
    for (const row of menuRows) {
      expect(
        Number(row.platform_only),
        `门户菜单 id=${String(row.id)} 必须保持 platform_only=0`,
      ).toBe(0);
    }

    // Cloud 态零信任直连防护：绕过网关直击 cloud-system (28102) 匿名公开与认证管理端点缺 SA-SAME-TOKEN 全返 403
    if (e2eConfig.serverMode === 'cloud') {
      await assertCloudInternalShellsReady(
        anonCtx,
        e2eConfig.cloudAuthUrl,
        e2eConfig.cloudSystemUrl,
      );
      const directTargets: Array<{
        label: string;
        method: 'GET' | 'POST';
        endpoint: string;
        headers?: Record<string, string>;
      }> = [
        {
          label: '直连 cloud-system 匿名 /portal/bootstrap',
          method: 'GET',
          endpoint: '/portal/bootstrap?siteCode=000000',
        },
        {
          label: '直连 cloud-system 匿名 /portal/home',
          method: 'GET',
          endpoint: '/portal/home?siteCode=000000',
        },
        {
          label: '直连 cloud-system 匿名 /portal/captcha',
          method: 'GET',
          endpoint: '/portal/captcha?siteCode=000000',
        },
        {
          label: '直连 cloud-system 认证 /admin/ext/portal/site',
          method: 'GET',
          endpoint: '/admin/ext/portal/site',
          headers: { 'satoken-admin': adminLogin.tokenValue, 'X-Tenant-Id': '0' },
        },
        {
          label: '直连 cloud-system 认证 /admin/ext/portal/leads/page',
          method: 'GET',
          endpoint: '/admin/ext/portal/leads/page',
          headers: { 'satoken-admin': adminLogin.tokenValue, 'X-Tenant-Id': '0' },
        },
      ];
      for (const target of directTargets) {
        const resp = await anonCtx.fetch(
          `${e2eConfig.cloudSystemUrl.replace(/\/+$/, '')}${target.endpoint}`,
          {
            method: target.method,
            headers: target.headers,
            timeout: 10_000,
          },
        );
        assertSameTokenRejected(
          { status: resp.status(), headers: resp.headers(), bodyText: await resp.text() },
          target.label,
        );
      }
    }

    // ==================== 阶段 2：双轨管理端 6 视图全覆盖巡检 ====================
    await visitAllSixExtPortalViewsThroughUi(page);

    // ==================== 阶段 3：租户套餐门控、细粒度只读角色、域名切换与 2 级导航约束 ====================
    const rbacApi = new RbacApiClient(adminApi);
    const tenantGov = new TenantGovernanceApi(adminApi);
    const grantableMenuTree = await rbacApi.getRoleGrantableMenuTree();
    const menuIdsWithoutPortal = collectNonPlatformMenuIds(grantableMenuTree, false);
    const menuIdsWithPortal = collectNonPlatformMenuIds(grantableMenuTree, true);
    expect(menuIdsWithPortal.length).toBeGreaterThan(menuIdsWithoutPortal.length);

    const pkgNoPortalId = await tenantGov.createTestPackage({
      packageName: `e2e_pt_nopkg_${suffix}`,
      menuIds: menuIdsWithoutPortal,
    });
    registerCleanup(async () => {
      await tenantGov.deletePackages([pkgNoPortalId]).catch(() => {});
    });

    const pkgWithPortalId = await tenantGov.createTestPackage({
      packageName: `e2e_pt_pkg_${suffix}`,
      menuIds: menuIdsWithPortal,
    });
    registerCleanup(async () => {
      await tenantGov.deletePackages([pkgWithPortalId]).catch(() => {});
    });

    // 3.1 未授 portal 套餐的业务租户 A：无门户路由且调 /admin/ext/portal/site 精准命中 403
    const tenantACode = `e2e_pa_${timeTag.slice(-6)}${variantTag}`;
    const tenantAPwd = 'E2ePortalA@2026';
    const tenantA = await tenantGov.createTestTenant({
      tenantCode: tenantACode,
      tenantName: `e2e_无门户租户_${suffix}`,
      packageId: pkgNoPortalId,
      accountCount: 5,
      adminUsername: `e2e_pa_adm_${timeTag.slice(-6)}`,
      adminPassword: tenantAPwd,
    });
    registerCleanup(async () => {
      await tenantGov.deleteTestTenants([tenantA.tenantId], [tenantACode]).catch(() => {});
    });

    const tenantALogin = await baseApi.login({
      username: tenantA.adminUsername,
      password: tenantAPwd,
      tenantCode: tenantACode,
    });
    const tenantAApi = baseApi.withAuth(tenantALogin.tokenValue, tenantA.tenantId);
    const tenantAPortalApi = new ExtPortalApiClient(tenantAApi);
    registerCleanup(async () => {
      await tenantAApi.logout().catch(() => {});
    });

    const tenantARoutes = collectRoutePaths(await tenantAApi.getAuthRoutes());
    expect(tenantARoutes, '未授门户套餐租户路由树不应包含门户视图').not.toContain(
      '/ext/portal/site',
    );
    await tenantAPortalApi.getSiteExpectError([403]);

    // 3.2 授权 portal 套餐的业务租户 B：隔离验证全部门户治理、定时发布、异步计数与留资防刷
    const tenantBCode = `e2e_pb_${timeTag.slice(-6)}${variantTag}`;
    const tenantBPwd = 'E2ePortalB@2026';
    const tenantB = await tenantGov.createTestTenant({
      tenantCode: tenantBCode,
      tenantName: `e2e_门户租户_${suffix}`,
      packageId: pkgWithPortalId,
      accountCount: 10,
      adminUsername: `e2e_pb_adm_${timeTag.slice(-6)}`,
      adminPassword: tenantBPwd,
    });
    registerCleanup(async () => {
      await tenantGov.deleteTestTenants([tenantB.tenantId], [tenantBCode]).catch(() => {});
    });

    const tenantBLogin = await baseApi.login({
      username: tenantB.adminUsername,
      password: tenantBPwd,
      tenantCode: tenantBCode,
    });
    const tenantBApi = baseApi.withAuth(tenantBLogin.tokenValue, tenantB.tenantId);
    const tenantBPortalApi = new ExtPortalApiClient(tenantBApi);
    registerCleanup(async () => {
      await tenantBApi.logout().catch(() => {});
    });

    const initialSite = await tenantBPortalApi.getSite();
    assertPortalSnowflakeStringIds(initialSite as unknown as Record<string, unknown>, [
      'id',
      'tenantId',
    ]);
    expect(initialSite.tenantId).toBe(tenantB.tenantId);

    // 3.3 主域名存在他域禁删 131006 与原子切换主域名
    const primaryDomainHost = `e2e-p1-${domainRunKey}.portal.test`;
    const secondaryDomainHost = `e2e-p2-${domainRunKey}.portal.test`;
    const domain1 = await tenantBPortalApi.bindDomain({
      domain: primaryDomainHost,
      primary: true,
      remark: 'e2e 主域名',
    });
    const domain2 = await tenantBPortalApi.bindDomain({
      domain: secondaryDomainHost,
      primary: false,
      remark: 'e2e 备用域名',
    });
    let domain2Deleted = false;
    registerCleanup(async () => {
      if (!domain2Deleted) {
        await tenantBPortalApi.deleteDomain(domain2.id).catch(() => {});
      }
      await tenantBPortalApi.deleteDomain(domain1.id).catch(() => {});
    });
    expect(domain1.primary).toBe(true);
    expect(domain2.primary).toBe(false);

    await tenantBPortalApi.deleteDomainExpectError(domain1.id, [
      EXT_PORTAL_CODES.PORTAL_PRIMARY_DOMAIN_DELETE_FORBIDDEN,
    ]);
    const promotedDomain2 = await tenantBPortalApi.setPrimaryDomain(domain2.id);
    expect(promotedDomain2.primary).toBe(true);
    const restoredDomain1 = await tenantBPortalApi.setPrimaryDomain(domain1.id);
    expect(restoredDomain1.primary).toBe(true);
    await tenantBPortalApi.deleteDomain(domain2.id);
    domain2Deleted = true;

    // 3.4 导航两级层级上限 131023 与存在子节点禁删 131023
    const navLv1 = await tenantBPortalApi.createNav({
      position: 'HEADER',
      titleI18n: { 'zh-CN': `e2e_一级导航_${timeTag}` },
      linkType: 'GROUP',
      sort: 50,
    });
    const navLv2 = await tenantBPortalApi.createNav({
      position: 'HEADER',
      parentId: navLv1.id,
      titleI18n: { 'zh-CN': `e2e_二级导航_${timeTag}` },
      linkType: 'INTERNAL',
      linkUrl: '/news',
      sort: 1,
    });
    let navCleaned = false;
    registerCleanup(async () => {
      if (!navCleaned) {
        await tenantBPortalApi.deleteNav(navLv2.id).catch(() => {});
        await tenantBPortalApi.deleteNav(navLv1.id).catch(() => {});
      }
    });

    await tenantBPortalApi.createNavExpectError(
      {
        position: 'HEADER',
        parentId: navLv2.id,
        titleI18n: { 'zh-CN': 'e2e_非法三级导航' },
        linkType: 'INTERNAL',
        linkUrl: '/docs',
      },
      [EXT_PORTAL_CODES.PORTAL_NAV_CONSTRAINT_VIOLATED],
    );
    await tenantBPortalApi.deleteNavExpectError(navLv1.id, [
      EXT_PORTAL_CODES.PORTAL_NAV_CONSTRAINT_VIOLATED,
    ]);
    await tenantBPortalApi.deleteNav(navLv2.id);
    await tenantBPortalApi.deleteNav(navLv1.id);
    navCleaned = true;

    // 3.5 租户 B 下细粒度只读角色越权拦截（仅授站点查看 70000/70100/70101，写站点/区块/内容均返 403）
    const tenantBDeptId = await tenantBApi.createTestDept({
      parentId: '0',
      deptName: `e2e_pt_dept_${timeTag}`,
    });
    registerCleanup(async () => {
      await tenantBApi.deleteDept(tenantBDeptId).catch(() => {});
    });
    const readOnlyRoleId = await tenantBApi.createTestRole({
      roleName: `e2e_pt_ro_${timeTag}`,
      roleKey: `e2e_pt_ro_${timeTag}`,
      menuIds: ['70000', '70100', '70101'],
    });
    registerCleanup(async () => {
      await tenantBApi.deleteRoles([readOnlyRoleId]).catch(() => {});
    });
    const readOnlyUsername = `e2e_pt_ro_${timeTag.slice(-6)}`;
    const readOnlyPwd = 'E2ePortalRo@2026';
    const readOnlyUserId = await tenantBApi.createTestUser({
      username: readOnlyUsername,
      nickname: `门户只读_${timeTag}`,
      password: readOnlyPwd,
      deptId: tenantBDeptId,
      roleIds: [readOnlyRoleId],
    });
    registerCleanup(async () => {
      await tenantBApi.deleteUsers([readOnlyUserId], [readOnlyUsername]).catch(() => {});
    });

    const roLogin = await baseApi.login({
      username: readOnlyUsername,
      password: readOnlyPwd,
      tenantCode: tenantBCode,
    });
    const roApi = baseApi.withAuth(roLogin.tokenValue, tenantB.tenantId);
    const roPortalApi = new ExtPortalApiClient(roApi);
    registerCleanup(async () => {
      await roApi.logout().catch(() => {});
    });

    const roSite = await roPortalApi.getSite();
    expect(roSite.id).toBe(initialSite.id);
    await roPortalApi.updateSiteExpectError(
      {
        defaultLocale: roSite.defaultLocale,
        enabledLocales: roSite.enabledLocales,
        status: 1,
      },
      [403],
    );
    await roPortalApi.createBlockExpectError(
      {
        blockType: 'hero',
        blockCode: `e2e-ro-blk-${timeTag}`,
        translations: [{ localeCode: 'zh-CN', title: 'Forbidden', content: {} }],
      },
      [403],
    );
    await roPortalApi.createEntryExpectError(
      {
        entryType: 'NEWS',
        slug: `e2e-ro-news-${timeTag}`,
        translations: [{ localeCode: 'zh-CN', title: 'Forbidden', contentMd: '# Forbidden' }],
      },
      [403],
    );

    // 3.6 动态回收租户 B 门户套餐：管理端返 403 且公开匿名访问返 131003，随后恢复套餐
    await tenantGov.updateTestPackage({
      id: pkgWithPortalId,
      packageName: `e2e_pt_pkg_${suffix}`,
      menuIds: menuIdsWithoutPortal,
    });
    try {
      await tenantBPortalApi.getSiteExpectError([403]);
      await anonPortalApi.getPublicBootstrapExpectError(
        [EXT_PORTAL_CODES.PORTAL_TENANT_UNAVAILABLE],
        { host: primaryDomainHost },
      );
    } finally {
      await tenantGov.updateTestPackage({
        id: pkgWithPortalId,
        packageName: `e2e_pt_pkg_${suffix}`,
        menuIds: menuIdsWithPortal,
      });
      // 套餐缩减会自动级联裁剪 sys_role_menu，恢复套餐后需按既有约定重新授回租户管理员菜单权限
      const scopedTenantBApi = adminApi.withTenant(tenantB.tenantId);
      const tenantBRbac = new RbacApiClient(scopedTenantBApi);
      const tenantBRolePage = await tenantBRbac.pageRoles({ roleKey: 'tenant_admin' });
      const tenantBAdminRole = tenantBRolePage.records.find((r) => r.roleKey === 'tenant_admin');
      expect(tenantBAdminRole, `租户 ${tenantB.tenantId} 缺少 tenant_admin 角色`).toBeDefined();
      await scopedTenantBApi.call<void>('PUT', '/admin/system/role', {
        data: {
          id: tenantBAdminRole!.id,
          roleName: tenantBAdminRole!.roleName,
          roleKey: tenantBAdminRole!.roleKey,
          sort: tenantBAdminRole!.sort ?? 1,
          status: tenantBAdminRole!.status ?? 0,
          menuCheckStrictly: true,
          menuIds: menuIdsWithPortal,
        },
      });
    }

    const bootstrapOk = await anonPortalApi.getPublicBootstrap({ host: primaryDomainHost });
    expect(bootstrapOk.siteCode).toBe(initialSite.siteCode);
    expect(bootstrapOk.primaryDomain).toBe(primaryDomainHost);

    // Cloud 网关 anonymous-only-paths 防串租户验证：携带平台超管 satoken-admin 与 X-Tenant-Id: 0 访问租户 B 域名仍精确落入租户 B 站点
    if (e2eConfig.serverMode === 'cloud') {
      const adminPortalProbeApi = new ExtPortalApiClient(adminApi);
      const gwStrippedBootstrap = await adminPortalProbeApi.getPublicBootstrap({
        host: primaryDomainHost,
      });
      expect(
        gwStrippedBootstrap.siteCode,
        'Cloud 网关访问 /portal/** 必须剥离 satoken-admin 防止串回平台租户 0',
      ).toBe(initialSite.siteCode);
      expect(gwStrippedBootstrap.primaryDomain).toBe(primaryDomainHost);
    }

    // ==================== 阶段 4：上传安全、定时发布 PT2S 推进与阅读/下载异步计数回库 ====================
    // 4.1 公开图片上传封禁裸 SVG（131020），合法 PNG 返回 objectKey
    await tenantBPortalApi.uploadMediaExpectError(
      `e2e-evil-${timeTag}.svg`,
      'image/svg+xml',
      buildMaliciousSvgBytes(),
      [EXT_PORTAL_CODES.PORTAL_MEDIA_TYPE_NOT_ALLOWED],
      'entry',
    );
    const uploadedPng = await tenantBPortalApi.uploadMedia(
      `e2e-cover-${timeTag}.png`,
      'image/png',
      buildValidPngBytes(),
      'entry',
    );
    expect(uploadedPng.objectKey).toBeTruthy();
    expect(uploadedPng.previewUrl).toBeTruthy();

    // 4.2 50MB 原始流 PDF 上传与公开资料台账创建
    const uploadedPdf = await tenantBPortalApi.uploadDownloadStream(
      `e2e-whitepaper-${timeTag}.pdf`,
      buildValidPdfBytes(`e2e_${suffix}`),
    );
    expect(uploadedPdf.objectKey).toBeTruthy();
    expect(uploadedPdf.fileExt.toLowerCase()).toBe('pdf');
    expect(Number(uploadedPdf.fileSize)).toBeGreaterThan(0);

    const createdDownload = await tenantBPortalApi.createDownload({
      titleI18n: { 'zh-CN': `e2e_架构白皮书_${timeTag}` },
      summaryI18n: { 'zh-CN': 'e2e 原始流上传资料校验' },
      fileKey: uploadedPdf.objectKey,
      fileName: uploadedPdf.fileName,
      fileExt: uploadedPdf.fileExt,
      fileSize: Number(uploadedPdf.fileSize),
      versionLabel: 'v1.0',
      status: 1,
    });
    registerCleanup(async () => {
      await tenantBPortalApi.deleteDownloads([createdDownload.id]).catch(() => {});
    });

    // 4.3 创建草稿文章并设置 +3s 定时发布，借助 PT2S 定时调度验证 CAS 自动推进 PUBLISHED 且 siteVersion 递增
    const siteBeforeSchedule = await tenantBPortalApi.getSite();
    const entrySlug = `e2e-sched-news-${timeTag}`.toLowerCase();
    const createdEntry = await tenantBPortalApi.createEntry({
      entryType: 'NEWS',
      slug: entrySlug,
      coverKey: uploadedPng.objectKey,
      isFeatured: 1,
      translations: [
        {
          localeCode: 'zh-CN',
          title: `e2e_定时发布新闻_${timeTag}`,
          summary: '定时发布与异步阅读计数闭环验证',
          contentMd: '# 定时发布正文\n\n支持 `PT2S` 定时扫描自动推进与异步阅读回库。',
        },
      ],
    });
    registerCleanup(async () => {
      await tenantBPortalApi.deleteEntries([createdEntry.id]).catch(() => {});
    });

    const serverClockMs = await baseApi.getServerClockMs();
    const scheduledTime = formatServerLocalDateTime(serverClockMs + 3_000);
    const scheduledEntry = await tenantBPortalApi.publishEntry(createdEntry.id, scheduledTime);
    expect(scheduledEntry.status).toBe('SCHEDULED');

    await expect
      .poll(
        async () => {
          const latest = await tenantBPortalApi.getEntry(createdEntry.id);
          return latest.status;
        },
        {
          timeout: 20_000,
          intervals: [500, 1000, 1500],
          message: `等待定时发布文章 ${entrySlug} 经 PT2S 调度自动推进至 PUBLISHED`,
        },
      )
      .toBe('PUBLISHED');

    const siteAfterSchedule = await tenantBPortalApi.getSite();
    expect(
      Number(siteAfterSchedule.siteVersion),
      '定时发布自动生效后站点 siteVersion 应严格递增以刷新公开缓存 ETag',
    ).toBeGreaterThan(Number(siteBeforeSchedule.siteVersion));

    // 4.4 匿名公开访问文章详情与下载链接，等待 PT2S 异步批刷核验 DB view_count / download_count 累加落库
    const publicDetail = await anonPortalApi.getPublicEntryDetail('NEWS', entrySlug, {
      host: primaryDomainHost,
      locale: 'zh-CN',
    });
    expect(publicDetail.id).toBe(createdEntry.id);

    const downloadUrlVo = await anonPortalApi.getPublicDownloadUrl(createdDownload.id, {
      host: primaryDomainHost,
    });
    expect(downloadUrlVo.url).toBeTruthy();

    await expect
      .poll(
        async () => {
          const row = await db.queryOne<{ view_count: number | string }>(
            'SELECT view_count FROM ext_portal_entry WHERE id = ? AND deleted = 0',
            [createdEntry.id],
          );
          return Number(row?.view_count ?? 0);
        },
        {
          timeout: 15_000,
          intervals: [500, 1000, 1500],
          message: '等待 ext_portal_entry.view_count 经 PT2S 异步批刷落库 >= 1',
        },
      )
      .toBeGreaterThanOrEqual(1);

    await expect
      .poll(
        async () => {
          const row = await db.queryOne<{ download_count: number | string }>(
            'SELECT download_count FROM ext_portal_download WHERE id = ? AND deleted = 0',
            [createdDownload.id],
          );
          return Number(row?.download_count ?? 0);
        },
        {
          timeout: 15_000,
          intervals: [500, 1000, 1500],
          message: '等待 ext_portal_download.download_count 经 PT2S 异步批刷落库 >= 1',
        },
      )
      .toBeGreaterThanOrEqual(1);

    // ==================== 阶段 5：五层留资防刷（零后门）+ 双轨 UI 脱敏/明文/跟进 + Excel 导出 ====================
    const leadRatePattern = `*${e2eConfig.redis.keyPrefix}rate_limit:*portal_lead*`;
    const captchaRatePattern = `*${e2eConfig.redis.keyPrefix}rate_limit:*portal_captcha*`;
    const clearPortalLeadRateLimits = async (): Promise<void> => {
      await redis.deleteRateLimitKeys(leadRatePattern, false).catch(() => 0);
      await redis.deleteRateLimitKeys(captchaRatePattern, false).catch(() => 0);
    };
    await clearPortalLeadRateLimits();
    registerCleanup(async () => {
      await clearPortalLeadRateLimits();
    });

    const createdLeadIds: string[] = [];
    registerCleanup(async () => {
      if (createdLeadIds.length > 0) {
        await tenantBPortalApi.deleteLeads(createdLeadIds).catch(() => {});
      }
    });

    const phoneDigitTail = `${Date.now().toString().slice(-7)}${targetVariant === 'admin-web-vben' ? '2' : '1'}`;
    const leadPhone = `138${phoneDigitTail}`;
    const leadEmail = `e2e_lead_${suffix}@example.com`.toLowerCase();
    const leadContactName = `e2e_留资联系人_${timeTag}`;
    const leadCompanyName = `e2e_留资企业_${suffix}`;

    // 5.1 错误图形验证码命中 131012 且旧 Redis 键被原子烧毁（第 1 次 POST /portal/leads）
    const wrongCap = await anonPortalApi.getPublicCaptcha({ host: primaryDomainHost });
    const wrongCapProbe = await readScopedLeadCaptchaCode(
      redis,
      tenantB.tenantId,
      wrongCap.captchaKey,
    );
    const wrongCode = wrongCapProbe.code === 'ZZZZ' ? 'YYYY' : 'ZZZZ';
    await anonPortalApi.submitPublicLeadExpectError(
      {
        leadType: 'DEMO',
        contactName: leadContactName,
        companyName: leadCompanyName,
        phone: leadPhone,
        email: leadEmail,
        requirement: `e2e_wrong_captcha_${suffix}`,
        captchaKey: wrongCap.captchaKey,
        captchaCode: wrongCode,
      },
      [EXT_PORTAL_CODES.PORTAL_LEAD_CAPTCHA_INVALID],
      { host: primaryDomainHost },
    );
    const burnedKeys = await redis.scanKeys(`*${wrongCap.captchaKey}*`, 10, false);
    expect(burnedKeys, '错误提交的留资图形验证码键必须被 CaptchaTemplate 原子烧毁').toHaveLength(0);

    // 5.2 读取真实一次性验证码完成合法留资建单，核验 DB 密文存储与只追加 CREATE 日志（第 2 次 POST /portal/leads）
    const realCap = await anonPortalApi.getPublicCaptcha({ host: primaryDomainHost });
    const { code: realCode } = await readScopedLeadCaptchaCode(
      redis,
      tenantB.tenantId,
      realCap.captchaKey,
    );
    const submittedLead = await anonPortalApi.submitPublicLead(
      {
        leadType: 'DEMO',
        contactName: leadContactName,
        companyName: leadCompanyName,
        phone: leadPhone,
        email: leadEmail,
        requirement: `e2e_valid_lead_${suffix}`,
        sourcePage: '/contact',
        sourceLocale: 'zh-CN',
        utmSource: 'e2e_portal',
        captchaKey: realCap.captchaKey,
        captchaCode: realCode,
      },
      { host: primaryDomainHost },
    );
    assertPortalSnowflakeStringIds(submittedLead as unknown as Record<string, unknown>, ['leadId']);
    const realLeadId = submittedLead.leadId;
    createdLeadIds.push(realLeadId);

    const leadDbRow = await db.queryOne<{ phone: string | null; email: string | null }>(
      'SELECT phone, email FROM ext_portal_lead WHERE id = ? AND deleted = 0',
      [realLeadId],
    );
    expect(leadDbRow?.phone).toBeTruthy();
    expect(leadDbRow?.phone, 'ext_portal_lead.phone 必须以 @FieldEncrypt 密文存储').not.toBe(
      leadPhone,
    );
    expect(leadDbRow?.email).toBeTruthy();
    expect(leadDbRow?.email, 'ext_portal_lead.email 必须以 @FieldEncrypt 密文存储').not.toBe(
      leadEmail,
    );

    const createLogRow = await db.queryOne<{ action_type: string }>(
      "SELECT action_type FROM ext_portal_lead_log WHERE lead_id = ? AND action_type = 'CREATE' LIMIT 1",
      [realLeadId],
    );
    expect(createLogRow?.action_type).toBe('CREATE');

    // 5.3 隐藏蜜罐字段 websiteTrap 命中返回静默假成功，DB 行数纹丝不动且无该假 leadId（第 3 次 POST /portal/leads）
    const leadCountBeforeTrap = await db.queryOne<{ cnt: number | string }>(
      'SELECT COUNT(*) AS cnt FROM ext_portal_lead WHERE tenant_id = ? AND deleted = 0',
      [tenantB.tenantId],
    );
    const trapResp = await anonPortalApi.submitPublicLead(
      {
        leadType: 'CUSTOM',
        contactName: `e2e_trap_${timeTag}`,
        companyName: `e2e_trap_corp_${timeTag}`,
        phone: '13900139000',
        requirement: `e2e_honeypot_${suffix}`,
        websiteTrap: 'https://bot-trap.invalid',
      },
      { host: primaryDomainHost },
    );
    expect(trapResp.leadId).toBeTruthy();
    const fakeRow = await db.queryOne<{ id: string }>(
      'SELECT id FROM ext_portal_lead WHERE id = ?',
      [trapResp.leadId],
    );
    expect(fakeRow, '命中蜜罐的伪造留资流水号绝不可落库').toBeNull();
    const leadCountAfterTrap = await db.queryOne<{ cnt: number | string }>(
      'SELECT COUNT(*) AS cnt FROM ext_portal_lead WHERE tenant_id = ? AND deleted = 0',
      [tenantB.tenantId],
    );
    expect(Number(leadCountAfterTrap?.cnt ?? -1)).toBe(Number(leadCountBeforeTrap?.cnt ?? -2));

    // 5.4 短窗 IP 限流突发校验（3次/60s 配额耗尽后必返 429；用蜜罐载荷兜底确保零脏数据）
    let hitShortRateLimit = false;
    let lastBurstStatus = 0;
    let lastBurstCode: number | undefined;
    for (let probeIdx = 1; probeIdx <= 4; probeIdx += 1) {
      const burstRawResp = await anonPortalApi.submitPublicLeadRaw(
        {
          leadType: 'OTHER',
          contactName: `e2e_burst_${timeTag}_${probeIdx}`,
          companyName: `e2e_burst_corp_${timeTag}`,
          email: `e2e_burst_ip_${probeIdx}_${suffix}@example.com`,
          requirement: `e2e_ip_short_burst_${probeIdx}_${suffix}`,
          websiteTrap: 'https://burst-probe.invalid',
        },
        { host: primaryDomainHost },
      );
      const burstBody = (await burstRawResp.json().catch(() => ({}))) as { code?: number };
      lastBurstStatus = burstRawResp.status();
      lastBurstCode = burstBody.code;
      if (lastBurstStatus === 429 || lastBurstCode === 429) {
        hitShortRateLimit = true;
        break;
      }
    }
    expect(
      hitShortRateLimit,
      `短窗 3次/60s 突发提交应命中 429 限流，最后一次 HTTP=${lastBurstStatus} code=${String(lastBurstCode)}`,
    ).toBe(true);

    // 5.5 清理 IP 短窗限流桶后验证同联系方式小时级防轰炸频控（上限 3 次，第 4 次精准命中 131015）
    await clearPortalLeadRateLimits();
    const rateLimitedEmail = `e2e_contact_limit_${suffix}@example.com`.toLowerCase();
    for (let attempt = 1; attempt <= 3; attempt += 1) {
      const cap = await anonPortalApi.getPublicCaptcha({ host: primaryDomainHost });
      const { code } = await readScopedLeadCaptchaCode(redis, tenantB.tenantId, cap.captchaKey);
      const created = await anonPortalApi.submitPublicLead(
        {
          leadType: 'LICENSE',
          contactName: `e2e_限频测试_${attempt}`,
          companyName: leadCompanyName,
          email: rateLimitedEmail,
          requirement: `e2e_contact_quota_${attempt}_${suffix}`,
          captchaKey: cap.captchaKey,
          captchaCode: code,
        },
        { host: primaryDomainHost },
      );
      createdLeadIds.push(created.leadId);
    }
    // 清理 IP 短窗限流桶，确保第 4 次跳过 IP 429 精准落入同联系方式频控 131015
    await clearPortalLeadRateLimits();
    const fourthCap = await anonPortalApi.getPublicCaptcha({ host: primaryDomainHost });
    const { code: fourthCode } = await readScopedLeadCaptchaCode(
      redis,
      tenantB.tenantId,
      fourthCap.captchaKey,
    );
    await anonPortalApi.submitPublicLeadExpectError(
      {
        leadType: 'LICENSE',
        contactName: 'e2e_限频测试_4',
        companyName: leadCompanyName,
        email: rateLimitedEmail,
        requirement: `e2e_contact_quota_4_${suffix}`,
        captchaKey: fourthCap.captchaKey,
        captchaCode: fourthCode,
      },
      [EXT_PORTAL_CODES.PORTAL_LEAD_CONTACT_RATE_LIMITED],
      { host: primaryDomainHost },
    );

    // 5.6 API 核验分页列表脱敏 + Fesod 脱敏 Excel 导出字节解析
    const leadPage = await tenantBPortalApi.pageLeads({ phone: leadPhone });
    const leadRow = (leadPage.records ?? []).find((item) => item.id === realLeadId);
    expect(leadRow, '按完整手机号精确检索应命中刚创建的留资线索').toBeDefined();
    assertPortalLeadListMasked(
      leadRow!,
      { phone: leadPhone, email: leadEmail },
      `${targetVariant} /admin/ext/portal/leads/page`,
    );

    const exportBuf = await tenantBPortalApi.exportLeadsWorkbookBuffer({ phone: leadPhone });
    const exportWorkbook = parseXlsxBuffer(exportBuf);
    assertPortalLeadExportWorkbookMasked(exportWorkbook, {
      leadId: realLeadId,
      contactName: leadContactName,
      rawPhone: leadPhone,
      rawEmail: leadEmail,
    });

    // 5.7 开启隔离浏览器上下文以租户 B 管理员双轨 UI 核验留资脱敏、详情明文与只追加跟进时间线
    const tenantBContext = await browser.newContext({
      baseURL: targetVariant === 'admin-web-vben' ? e2eConfig.vbenWebUrl : e2eConfig.adminWebUrl,
      viewport: { width: 1440, height: 900 },
    });
    const tenantBPage = await tenantBContext.newPage();
    const detachTenantBInvariants = invariants.attachToPage(tenantBPage);
    try {
      await loginForPortalThroughUi(tenantBPage, targetVariant, {
        tenantCode: tenantBCode,
        username: tenantB.adminUsername,
        password: tenantBPwd,
      });

      const followNote = `e2e_双轨跟进备注_${suffix}`;
      const followedDetail = await verifyPortalLeadThroughUi(tenantBPage, targetVariant, {
        leadId: realLeadId,
        contactName: leadContactName,
        rawPhone: leadPhone,
        rawEmail: leadEmail,
        followNote,
      });
      expect(followedDetail.logs.some((log) => log.content === followNote)).toBe(true);
    } finally {
      detachTenantBInvariants();
      await tenantBContext.close();
    }
  });
});
