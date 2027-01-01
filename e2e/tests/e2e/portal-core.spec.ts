import { request as playwrightRequest } from '@playwright/test';
import { SolidApiClient, type RouteMenuResponse } from '../../src/clients/api-client';
import { assertCloudInternalShellsReady } from '../../src/clients/cloud-probe-client';
import {
  ExtPortalApiClient,
  readScopedLeadCaptchaCode,
} from '../../src/clients/ext-portal-api-client';
import { RbacApiClient, type MenuTreeNode } from '../../src/clients/rbac-api-client';
import { TenantGovernanceApi } from '../../src/clients/tenant-api-client';
import {
  EXT_PORTAL_CODES,
  assertPortalSsrMetaAndSeo,
  buildValidPdfBytes,
} from '../../src/core/ext-portal-rules';
import { expect, test } from '../../src/fixtures/test-fixtures';
import {
  loginForPortalThroughUi,
  offlinePortalEntryThroughUi,
  publishPortalEntryThroughUi,
} from '../../src/pages/ext-portal-actions';

/**
 * 工单 `#482`（`Spec 14D-T4`）`portal` 聚合切片一（`@portal-core` · 实启 `28004` 生产构建服务，零外部 DNS）：
 * 在单体与 Cloud 微服务双态 × 双轨管理端（`admin-web` / `admin-web-vben`）下闭环验证：
 * 1. 裸 HTTP 真 SSR / SEO / JSON-LD 安全转义（`</script><script>alert(1)</script>` ➔ `\u003c`）、`sitemap.xml`、`robots.txt` 主副域收敛及 `/search`/`/contact` 禁缓存头；
 * 2. 双轨管理端联动：草稿直访站点壳 `404` 不入 `sitemap.xml` ➔ 签发 `ptk_` 预览令牌浏览器零水合报错渲染预览横幅 ➔ 管理端点击发布秒级生效（`PORTAL_CACHE_TTL_MS=0`）➔ 点击下线立即回退 `404`；
 * 3. `createPortalPage` 浏览器端 `/contact` 懒拉验证码 + 错码 `131012` 自动换图 + `RedisProbe` 读真码提单拿雪花流水号回执，及 `/downloads` 同源代理流式下载与计数局部刷新；
 * 4. 离线双测试租户（`e2e_t1` / `e2e_t2`）`X-Forwarded-Host` 隔离、`/s/:siteCode` `noindex` 互斥防串站、停用租户实时中性静态 `404` 零平台品牌泄漏及未知恶意域名 `404` 零反射。
 *
 * @author Ateng
 * @since 2027-01-01
 */

function collectNonPlatformMenuIds(nodes: Array<RouteMenuResponse | MenuTreeNode>): string[] {
  const ids = new Set<string>();
  const walk = (list: Array<RouteMenuResponse | MenuTreeNode>): void => {
    for (const node of list) {
      if (node.platformOnly === true) {
        continue;
      }
      ids.add(String(node.id));
      if (Array.isArray(node.children) && node.children.length > 0) {
        walk(node.children);
      }
    }
  };
  walk(nodes);
  return Array.from(ids);
}

test.describe('portal 聚合切片一：真 SSR/SEO、草稿预览、浏览器留资与离线多租户 @portal-core', () => {
  test('贯通裸 HTTP 真 SSR/SEO、双轨管理端秒级发布、浏览器留资下载与双租户零反射隔离', async ({
    page,
    e2eConfig,
    targetVariant,
    redis,
    createPortalPage,
    registerCleanup,
  }) => {
    test.setTimeout(e2eConfig.serverMode === 'cloud' ? 600_000 : 480_000);
    if (!e2eConfig.adminPassword) {
      throw new Error(
        '未解析到超级管理员密码，请配置 E2E_ADMIN_PASSWORD 或本地 application-local.yml 中 super-admin-password',
      );
    }

    const reqCtx = await playwrightRequest.newContext();
    const rawPortalCtx = await playwrightRequest.newContext();
    registerCleanup(async () => {
      await rawPortalCtx.dispose();
      await reqCtx.dispose();
    });

    const baseApi = new SolidApiClient(reqCtx, e2eConfig.apiBaseUrl);
    const portalBase = e2eConfig.portalWebUrl.replace(/\/+$/, '');

    // 0. 确认 28004 portal-web 生产构建服务健康就绪（Cloud 态同步确认内部微服务壳健康）
    const healthResp = await rawPortalCtx.get(`${portalBase}/healthz`, { timeout: 10_000 });
    expect(healthResp.status(), `portal-web (${portalBase}/healthz) 应返回 HTTP 200`).toBe(200);
    if (e2eConfig.serverMode === 'cloud') {
      await assertCloudInternalShellsReady(
        reqCtx,
        e2eConfig.cloudAuthUrl,
        e2eConfig.cloudSystemUrl,
      );
    }

    const variantTag = targetVariant === 'admin-web-vben' ? 'vb' : 'aw';
    const timeTag = Date.now().toString(36);
    const suffix = `${variantTag}_${timeTag}`;
    const domainKey = `${variantTag}-${timeTag}`.toLowerCase();

    const superLogin = await baseApi.login({
      username: e2eConfig.adminUsername,
      password: e2eConfig.adminPassword,
      tenantCode: '000000',
    });
    const superApi = baseApi.withAuth(superLogin.tokenValue, '0');
    registerCleanup(async () => {
      await superApi.logout().catch(() => {});
    });

    const rbacApi = new RbacApiClient(superApi);
    const tenantGov = new TenantGovernanceApi(superApi);
    const fullNonPlatformMenuIds = collectNonPlatformMenuIds(
      await rbacApi.getRoleGrantableMenuTree(),
    );

    const pkgId = await tenantGov.createTestPackage({
      packageName: `e2e_pc_pkg_${suffix}`,
      menuIds: fullNonPlatformMenuIds,
    });
    registerCleanup(async () => {
      await tenantGov.deletePackages([pkgId]).catch(() => {});
    });

    // 创建独立测试租户 e2e_t1 并完成品牌、主/副域名、FAQ 区块、三类多语内容与公开资料预置
    const t1Code = `e2e_p1_${timeTag.slice(-6)}${variantTag}`;
    const t1Pwd = 'E2ePortalT1@2026';
    const t1 = await tenantGov.createTestTenant({
      tenantCode: t1Code,
      tenantName: `e2e_门户一站_${suffix}`,
      packageId: pkgId,
      accountCount: 10,
      adminUsername: `e2e_p1_adm_${timeTag.slice(-6)}`,
      adminPassword: t1Pwd,
    });
    registerCleanup(async () => {
      await tenantGov.deleteTestTenants([t1.tenantId], [t1Code]).catch(() => {});
    });

    const t1Login = await baseApi.login({
      username: t1.adminUsername,
      password: t1Pwd,
      tenantCode: t1Code,
    });
    const t1Api = baseApi.withAuth(t1Login.tokenValue, t1.tenantId);
    const t1PortalApi = new ExtPortalApiClient(t1Api);
    registerCleanup(async () => {
      await t1Api.logout().catch(() => {});
    });

    const t1SiteNameZh = `e2e_星云门户_${timeTag}`;
    const t1SiteNameEn = `E2E Nebula Portal ${timeTag}`;
    const t1PrimaryHost = `e2e-t1-${domainKey}.portal.test`;
    const t1SubHost = `e2e-t1-sub-${domainKey}.portal.test`;

    const t1SiteInit = await t1PortalApi.getSite();
    await t1PortalApi.updateSite({
      status: 1,
      defaultLocale: 'zh-CN',
      enabledLocales: ['zh-CN', 'en-US'],
      contactEmail: `sales_${timeTag}@example.com`,
      contactPhone: '+86-400-800-1000',
      translations: [
        {
          localeCode: 'zh-CN',
          siteName: t1SiteNameZh,
          siteTagline: '企业级多租户门户底座',
          slogan: '稳健架构驱动数字增长',
          seoTitleSuffix: t1SiteNameZh,
          seoDescription: `${t1SiteNameZh} 官方门户`,
        },
        {
          localeCode: 'en-US',
          siteName: t1SiteNameEn,
          siteTagline: 'Enterprise Multi-Tenant Portal',
          slogan: 'Reliable architecture for scale',
          seoTitleSuffix: t1SiteNameEn,
          seoDescription: `${t1SiteNameEn} official portal`,
        },
      ],
    });

    const t1PrimaryDomain = await t1PortalApi.bindDomain({
      domain: t1PrimaryHost,
      primary: true,
      remark: 'e2e_t1 主域名',
    });
    const t1SubDomain = await t1PortalApi.bindDomain({
      domain: t1SubHost,
      primary: false,
      remark: 'e2e_t1 副域名',
    });
    registerCleanup(async () => {
      await t1PortalApi.deleteDomain(t1SubDomain.id).catch(() => {});
      await t1PortalApi.deleteDomain(t1PrimaryDomain.id).catch(() => {});
    });

    // 发布首页 FAQ 区块以验证首页 Organization + WebSite + FAQPage JSON-LD
    const faqQuestion = `e2e_如何部署多租户门户_${timeTag}`;
    const faqBlock = await t1PortalApi.createBlock({
      pageKey: 'HOME',
      blockType: 'faq',
      blockCode: `e2e-faq-${timeTag}`,
      enabled: 1,
      sort: 60,
      config: {},
      translations: [
        {
          localeCode: 'zh-CN',
          title: '常见问题解答',
          subtitle: '快速了解部署与多租户能力',
          content: {
            items: [
              {
                question: faqQuestion,
                answer: '支持零反射主域收敛与多租户强隔离一键启停。',
              },
            ],
          },
        },
        {
          localeCode: 'en-US',
          title: 'Frequently Asked Questions',
          subtitle: 'Deployment & multi-tenant overview',
          content: {
            items: [
              {
                question: `How to deploy ${timeTag}?`,
                answer: 'Zero-reflection primary domain convergence with tenant isolation.',
              },
            ],
          },
        },
      ],
    });
    await t1PortalApi.publishBlock(faqBlock.id, 'PUBLISHED');
    registerCleanup(async () => {
      await t1PortalApi.deleteBlock(faqBlock.id).catch(() => {});
    });

    // 构造含恶意逃逸字符标题的三类已发布双语内容（PRODUCT / NEWS / DOC）
    const xssEscapeProbe = '</script><script>alert(1)</script>';
    const prodSlug = `e2e-prod-${timeTag}`.toLowerCase();
    const prodBodyMarker = `E2E_PROD_SSR_BODY_${timeTag}`;
    const createdProd = await t1PortalApi.createEntry({
      entryType: 'PRODUCT',
      slug: prodSlug,
      isFeatured: 1,
      translations: [
        {
          localeCode: 'zh-CN',
          title: `智能底座产品 ${xssEscapeProbe} ${timeTag}`,
          summary: '双装配企业级核心产品方案',
          contentMd: `## 核心架构\n\n${prodBodyMarker} 完整服务端直出首屏内容。`,
        },
        {
          localeCode: 'en-US',
          title: `Smart Core Suite ${xssEscapeProbe} ${timeTag}`,
          summary: 'Dual-assembly enterprise platform',
          contentMd: `## Architecture\n\n${prodBodyMarker}_EN rendered on server.`,
        },
      ],
    });
    await t1PortalApi.publishEntry(createdProd.id);
    registerCleanup(async () => {
      await t1PortalApi.deleteEntries([createdProd.id]).catch(() => {});
    });

    const newsSlug = `e2e-news-${timeTag}`.toLowerCase();
    const newsBodyMarkerZh = `E2E_NEWS_ZH_BODY_${timeTag}`;
    const newsBodyMarkerEn = `E2E_NEWS_EN_BODY_${timeTag}`;
    const createdNews = await t1PortalApi.createEntry({
      entryType: 'NEWS',
      slug: newsSlug,
      isFeatured: 1,
      translations: [
        {
          localeCode: 'zh-CN',
          title: `门户新闻发布 ${xssEscapeProbe} ${timeTag}`,
          summary: '全栈门户正式交付',
          contentMd: `# 新闻详情\n\n${newsBodyMarkerZh} 首屏直出校验。`,
        },
        {
          localeCode: 'en-US',
          title: `Portal News Release ${timeTag}`,
          summary: 'Enterprise portal release announcement',
          contentMd: `# Release Notes\n\n${newsBodyMarkerEn} SSR verification.`,
        },
      ],
    });
    await t1PortalApi.publishEntry(createdNews.id);
    registerCleanup(async () => {
      await t1PortalApi.deleteEntries([createdNews.id]).catch(() => {});
    });

    const docCategory = await t1PortalApi.createCategory({
      entryType: 'DOC',
      code: `e2e-doc-cat-${timeTag}`.toLowerCase(),
      nameI18n: { 'zh-CN': `快速指南_${timeTag}`, 'en-US': `Quick Guide ${timeTag}` },
      sort: 1,
      status: 1,
    });
    registerCleanup(async () => {
      await t1PortalApi.deleteCategory(docCategory.id).catch(() => {});
    });

    const docSlug = `e2e-doc-${timeTag}`.toLowerCase();
    const docBodyMarker = `E2E_DOC_SSR_BODY_${timeTag}`;
    const createdDoc = await t1PortalApi.createDoc({
      categoryId: docCategory.id,
      slug: docSlug,
      translations: [
        {
          localeCode: 'zh-CN',
          title: `部署文档 ${xssEscapeProbe} ${timeTag}`,
          summary: '零反射与多租户部署手册',
          contentMd: `## 部署步骤\n\n${docBodyMarker} 纯 Markdown 服务端渲染。`,
        },
        {
          localeCode: 'en-US',
          title: `Deployment Guide ${timeTag}`,
          summary: 'Zero-reflection multi-tenant deployment guide',
          contentMd: `## Steps\n\n${docBodyMarker}_EN rendered cleanly.`,
        },
      ],
    });
    await t1PortalApi.publishDoc(createdDoc.id);
    registerCleanup(async () => {
      await t1PortalApi.deleteDoc(createdDoc.id).catch(() => {});
    });

    const uploadedPdf = await t1PortalApi.uploadDownloadStream(
      `e2e-portal-core-${timeTag}.pdf`,
      buildValidPdfBytes(`core_${suffix}`),
    );
    const createdDownload = await t1PortalApi.createDownload({
      titleI18n: { 'zh-CN': `e2e_门户白皮书_${timeTag}`, 'en-US': `Whitepaper ${timeTag}` },
      summaryI18n: { 'zh-CN': '浏览器同源代理流式下载验收资料' },
      fileKey: uploadedPdf.objectKey,
      fileName: uploadedPdf.fileName,
      fileExt: uploadedPdf.fileExt,
      fileSize: Number(uploadedPdf.fileSize),
      versionLabel: 'v2.0',
      status: 1,
    });
    registerCleanup(async () => {
      await t1PortalApi.deleteDownloads([createdDownload.id]).catch(() => {});
    });

    // ==================== 阶段 1：裸 HTTP 真 SSR / SEO / JSON-LD / Sitemap / Robots ====================
    const fetchRawPortal = (path: string, forwardedHost: string) =>
      rawPortalCtx.get(`${portalBase}${path}`, {
        headers: { 'X-Forwarded-Host': forwardedHost },
        timeout: 15_000,
      });

    // 1.1 首页裸 HTTP SSR 与 SEO / FAQPage JSON-LD / 公共缓存头
    const homeResp = await fetchRawPortal('/', t1PrimaryHost);
    expect(homeResp.status(), '主域首页应返回 HTTP 200').toBe(200);
    expect(homeResp.headers()['cache-control'] ?? '').toContain(
      'public, s-maxage=60, stale-while-revalidate=300',
    );
    expect((homeResp.headers()['vary'] ?? '').toLowerCase()).toContain('host');
    const homeHtml = await homeResp.text();
    expect(homeHtml).toContain(t1SiteNameZh);
    expect(homeHtml).toContain(faqQuestion);
    assertPortalSsrMetaAndSeo(homeHtml, {
      label: '首页 SSR',
      expectedCanonical: `https://${t1PrimaryHost}/`,
      expectedTitleContains: t1SiteNameZh,
      expectedOgTitleContains: t1SiteNameZh,
      expectedHreflangs: ['zh-CN', 'en-US', 'x-default'],
      expectedJsonLdTypes: ['Organization', 'WebSite', 'FAQPage'],
    });

    // 1.2 产品详情页裸 HTTP SSR 与恶意脚本标题在 JSON-LD 中安全转义为 \u003c
    const prodResp = await fetchRawPortal(`/products/${prodSlug}`, t1PrimaryHost);
    expect(prodResp.status()).toBe(200);
    const prodHtml = await prodResp.text();
    expect(prodHtml).toContain(prodBodyMarker);
    assertPortalSsrMetaAndSeo(prodHtml, {
      label: '产品详情 SSR',
      expectedCanonical: `https://${t1PrimaryHost}/products/${prodSlug}`,
      expectedTitleContains: timeTag,
      expectedOgTitleContains: timeTag,
      expectedHreflangs: ['zh-CN', 'en-US', 'x-default'],
      expectedJsonLdTypes: ['SoftwareApplication'],
      requireEscapedAngleBracketInJsonLd: true,
    });

    // 1.3 新闻详情（默认中文与 /en-US 次语种）裸 HTTP SSR
    const newsZhResp = await fetchRawPortal(`/news/${newsSlug}`, t1PrimaryHost);
    expect(newsZhResp.status()).toBe(200);
    const newsZhHtml = await newsZhResp.text();
    expect(newsZhHtml).toContain(newsBodyMarkerZh);
    assertPortalSsrMetaAndSeo(newsZhHtml, {
      label: '中文新闻 SSR',
      expectedCanonical: `https://${t1PrimaryHost}/news/${newsSlug}`,
      expectedHreflangs: ['zh-CN', 'en-US', 'x-default'],
      expectedJsonLdTypes: ['NewsArticle'],
      requireEscapedAngleBracketInJsonLd: true,
    });

    const newsEnResp = await fetchRawPortal(`/en-US/news/${newsSlug}`, t1PrimaryHost);
    expect(newsEnResp.status()).toBe(200);
    const newsEnHtml = await newsEnResp.text();
    expect(newsEnHtml).toContain(newsBodyMarkerEn);
    assertPortalSsrMetaAndSeo(newsEnHtml, {
      label: '英文新闻 SSR',
      expectedCanonical: `https://${t1PrimaryHost}/en-US/news/${newsSlug}`,
      expectedHreflangs: ['zh-CN', 'en-US', 'x-default'],
      expectedJsonLdTypes: ['NewsArticle'],
    });

    // 1.4 帮助文档详情裸 HTTP SSR
    const docResp = await fetchRawPortal(`/docs/${docSlug}`, t1PrimaryHost);
    expect(docResp.status()).toBe(200);
    const docHtml = await docResp.text();
    expect(docHtml).toContain(docBodyMarker);
    assertPortalSsrMetaAndSeo(docHtml, {
      label: '帮助文档 SSR',
      expectedCanonical: `https://${t1PrimaryHost}/docs/${docSlug}`,
      expectedHreflangs: ['zh-CN', 'en-US', 'x-default'],
      expectedJsonLdTypes: ['TechArticle'],
      requireEscapedAngleBracketInJsonLd: true,
    });

    // 1.5 动态 /sitemap.xml（仅权威 primaryDomain 前缀，零回环地址，含精确多语种）
    const sitemapResp = await fetchRawPortal('/sitemap.xml', t1PrimaryHost);
    expect(sitemapResp.status()).toBe(200);
    expect((sitemapResp.headers()['content-type'] ?? '').toLowerCase()).toContain('xml');
    const sitemapXml = await sitemapResp.text();
    expect(sitemapXml).toContain(`https://${t1PrimaryHost}/products/${prodSlug}`);
    expect(sitemapXml).toContain(`https://${t1PrimaryHost}/en-US/products/${prodSlug}`);
    expect(sitemapXml).toContain(`https://${t1PrimaryHost}/news/${newsSlug}`);
    expect(sitemapXml).toContain(`https://${t1PrimaryHost}/docs/${docSlug}`);
    expect(sitemapXml).not.toContain('127.0.0.1');
    expect(sitemapXml).not.toContain('localhost');

    // 1.6 动态 /robots.txt 主域放行 + 副域收敛 Disallow: /
    const robotsPrimaryResp = await fetchRawPortal('/robots.txt', t1PrimaryHost);
    expect(robotsPrimaryResp.status()).toBe(200);
    const robotsPrimaryText = await robotsPrimaryResp.text();
    expect(robotsPrimaryText).toContain('Allow: /');
    expect(robotsPrimaryText).toContain('Disallow: /search');
    expect(robotsPrimaryText).toContain(`Sitemap: https://${t1PrimaryHost}/sitemap.xml`);

    const robotsSubResp = await fetchRawPortal('/robots.txt', t1SubHost);
    expect(robotsSubResp.status()).toBe(200);
    expect(robotsSubResp.headers()['cache-control'] ?? '').toContain('private, no-store');
    const robotsSubText = await robotsSubResp.text();
    expect(robotsSubText).toContain('Disallow: /');
    expect(robotsSubText).not.toContain('Sitemap:');

    // 1.7 /search 与 /contact 强制禁缓存与 /search 禁索引响应头契约
    const searchResp = await fetchRawPortal('/search', t1PrimaryHost);
    expect(searchResp.status()).toBe(200);
    expect(searchResp.headers()['cache-control'] ?? '').toContain('private, no-store');
    expect(searchResp.headers()['x-robots-tag'] ?? '').toContain('noindex, nofollow');

    const contactRawResp = await fetchRawPortal('/contact', t1PrimaryHost);
    expect(contactRawResp.status()).toBe(200);
    expect(contactRawResp.headers()['cache-control'] ?? '').toContain('private, no-store');

    // ==================== 阶段 2：草稿预览令牌与双轨管理端秒级发布/下线闭环 ====================
    const draftSlug = `e2e-draft-prod-${timeTag}`.toLowerCase();
    const draftTitleMarker = `E2E_DRAFT_PRODUCT_${timeTag}`;
    const draftProd = await t1PortalApi.createEntry({
      entryType: 'PRODUCT',
      slug: draftSlug,
      translations: [
        {
          localeCode: 'zh-CN',
          title: draftTitleMarker,
          summary: '草稿态产品预览与秒级发布验收',
          contentMd: `## 草稿正文\n\n${draftTitleMarker}_BODY`,
        },
      ],
    });
    registerCleanup(async () => {
      await t1PortalApi.deleteEntries([draftProd.id]).catch(() => {});
    });

    // 2.1 草稿直访返回站点壳 404 且不入 sitemap.xml
    const draftDirectResp = await fetchRawPortal(`/products/${draftSlug}`, t1PrimaryHost);
    expect(draftDirectResp.status(), '未发布草稿直访应返回 HTTP 404').toBe(404);
    const draftDirectHtml = await draftDirectResp.text();
    expect(draftDirectHtml).toContain('data-portal-error="site-404"');
    expect(draftDirectHtml).toContain(t1SiteNameZh);
    const sitemapWithoutDraft = await (await fetchRawPortal('/sitemap.xml', t1PrimaryHost)).text();
    expect(sitemapWithoutDraft).not.toContain(draftSlug);

    // 2.2 签发 ptk_ 预览令牌：裸 HTTP 校验 200 + private, no-store + noindex，浏览器校验顶部预览横幅与零水合报错
    const previewTokenVo = await t1PortalApi.createPreviewToken({
      targetType: 'ENTRY',
      targetId: draftProd.id,
      locale: 'zh-CN',
    });
    expect(previewTokenVo.previewToken.startsWith('ptk_')).toBe(true);

    const previewRawResp = await fetchRawPortal(
      `/products/${draftSlug}?previewToken=${encodeURIComponent(previewTokenVo.previewToken)}`,
      t1PrimaryHost,
    );
    expect(previewRawResp.status()).toBe(200);
    expect(previewRawResp.headers()['cache-control'] ?? '').toContain('private, no-store');
    expect(previewRawResp.headers()['x-robots-tag'] ?? '').toContain('noindex, nofollow');
    expect(await previewRawResp.text()).toContain(draftTitleMarker);

    const previewSession = await createPortalPage({
      hostHeader: t1PrimaryHost,
      path: `/products/${draftSlug}`,
      query: { previewToken: previewTokenVo.previewToken },
    });
    await expect(previewSession.page.locator('[data-portal-preview-banner="true"]')).toBeVisible({
      timeout: 15_000,
    });
    await expect(previewSession.page.locator('main')).toContainText(draftTitleMarker);
    await previewSession.close();

    // 2.3 双轨管理端（admin-web / admin-web-vben）登录租户 t1 点击「发布」➔ 门户秒级 200；再点击「下线」➔ 秒级 404
    await loginForPortalThroughUi(page, targetVariant, {
      tenantCode: t1Code,
      username: t1.adminUsername,
      password: t1Pwd,
    });
    await publishPortalEntryThroughUi(page, targetVariant, draftProd.id);

    const publishedLiveResp = await fetchRawPortal(`/products/${draftSlug}`, t1PrimaryHost);
    expect(
      publishedLiveResp.status(),
      '管理端点击发布后 PORTAL_CACHE_TTL_MS=0 门户应秒级返回 HTTP 200',
    ).toBe(200);
    expect(await publishedLiveResp.text()).toContain(draftTitleMarker);

    await offlinePortalEntryThroughUi(page, targetVariant, draftProd.id);
    const offlinedLiveResp = await fetchRawPortal(`/products/${draftSlug}`, t1PrimaryHost);
    expect(offlinedLiveResp.status(), '管理端点击下线后门户应立即回退 HTTP 404').toBe(404);
    expect(await offlinedLiveResp.text()).toContain('data-portal-error="site-404"');

    // ==================== 阶段 3：浏览器端真实留资防刷交互与资料同源代理下载 ====================
    const leadRatePattern = `*${e2eConfig.redis.keyPrefix}rate_limit:*portal_lead*`;
    const captchaRatePattern = `*${e2eConfig.redis.keyPrefix}rate_limit:*portal_captcha*`;
    const clearLeadRateLimits = async (): Promise<void> => {
      await redis.deleteRateLimitKeys(leadRatePattern, false).catch(() => 0);
      await redis.deleteRateLimitKeys(captchaRatePattern, false).catch(() => 0);
    };
    await clearLeadRateLimits();
    registerCleanup(async () => {
      await clearLeadRateLimits();
    });

    const browserLeadIds: string[] = [];
    registerCleanup(async () => {
      if (browserLeadIds.length > 0) {
        await t1PortalApi.deleteLeads(browserLeadIds).catch(() => {});
      }
    });

    const visitorSession = await createPortalPage({ hostHeader: t1PrimaryHost });
    const visitorPage = visitorSession.page;

    // 3.1 打开 /contact 捕获客户端懒拉的首个 /portal/captcha 并核验图形渲染
    const firstCaptchaPromise = visitorPage.waitForResponse(
      (resp) => resp.url().includes('/portal/captcha') && resp.request().method() === 'GET',
      { timeout: 20_000 },
    );
    await visitorPage.goto(`${portalBase}/contact`, { waitUntil: 'domcontentloaded' });
    const firstCaptchaResp = await firstCaptchaPromise;
    expect(firstCaptchaResp.status()).toBe(200);
    const firstCaptchaJson = (await firstCaptchaResp.json()) as {
      code?: number;
      data?: { captchaKey?: string };
    };
    const firstCaptchaKey = firstCaptchaJson.data?.captchaKey ?? '';
    expect(firstCaptchaKey, '/contact 客户端应懒拉出有效 captchaKey').toBeTruthy();
    await expect(visitorPage.locator('[data-portal-captcha-img="true"]')).toBeVisible({
      timeout: 15_000,
    });

    // 3.2 填表并故意提交错码触发 131012 自动刷新换图
    const firstCodeProbe = await readScopedLeadCaptchaCode(redis, t1.tenantId, firstCaptchaKey);
    const wrongCode = firstCodeProbe.code === 'ZZZZ' ? 'YYYY' : 'ZZZZ';
    const browserPhone = `137${Date.now().toString().slice(-7)}${targetVariant === 'admin-web-vben' ? '2' : '1'}`;
    const browserEmail = `e2e_ssr_lead_${suffix}@example.com`.toLowerCase();

    await visitorPage.locator('#lead-name').fill(`e2e_门户访客_${timeTag}`);
    await visitorPage.locator('#lead-company').fill(`e2e_访客企业_${suffix}`);
    await visitorPage.locator('#lead-phone').fill(browserPhone);
    await visitorPage.locator('#lead-email').fill(browserEmail);
    await visitorPage.locator('#lead-requirement').fill(`e2e_browser_lead_wrong_${suffix}`);
    await visitorPage.locator('#lead-captcha').fill(wrongCode);

    const wrongSubmitPromise = visitorPage.waitForResponse(
      (resp) => resp.url().includes('/portal/leads') && resp.request().method() === 'POST',
      { timeout: 20_000 },
    );
    const refreshedCaptchaPromise = visitorPage.waitForResponse(
      (resp) => resp.url().includes('/portal/captcha') && resp.request().method() === 'GET',
      { timeout: 20_000 },
    );
    await visitorPage.locator('form[data-portal-lead-form="true"] button[type="submit"]').click();

    const wrongSubmitJson = (await (await wrongSubmitPromise).json()) as { code?: number };
    expect(wrongSubmitJson.code).toBe(EXT_PORTAL_CODES.PORTAL_LEAD_CAPTCHA_INVALID);
    await expect(visitorPage.locator('[data-portal-lead-error="true"]')).toBeVisible({
      timeout: 10_000,
    });

    const refreshedCaptchaJson = (await (await refreshedCaptchaPromise).json()) as {
      data?: { captchaKey?: string };
    };
    const secondCaptchaKey = refreshedCaptchaJson.data?.captchaKey ?? '';
    expect(secondCaptchaKey).toBeTruthy();
    expect(secondCaptchaKey).not.toBe(firstCaptchaKey);

    // 3.3 经只读 RedisProbe 读出真码提交成功，获取雪花流水号回执卡
    const { code: realBrowserCode } = await readScopedLeadCaptchaCode(
      redis,
      t1.tenantId,
      secondCaptchaKey,
    );
    await visitorPage.locator('#lead-requirement').fill(`e2e_browser_lead_ok_${suffix}`);
    await visitorPage.locator('#lead-captcha').fill(realBrowserCode);

    const okSubmitPromise = visitorPage.waitForResponse(
      (resp) => resp.url().includes('/portal/leads') && resp.request().method() === 'POST',
      { timeout: 20_000 },
    );
    await visitorPage.locator('form[data-portal-lead-form="true"] button[type="submit"]').click();
    const okSubmitJson = (await (await okSubmitPromise).json()) as {
      code?: number;
      data?: { leadId?: string };
    };
    expect(okSubmitJson.code).toBe(200);
    await expect(visitorPage.locator('[data-portal-lead-receipt="true"]')).toBeVisible({
      timeout: 15_000,
    });
    const receiptIdText = (
      await visitorPage.locator('[data-portal-receipt-id="true"]').innerText()
    ).trim();
    expect(/^\d+$/.test(receiptIdText), '留资成功回执流水号必须为纯数字雪花 ID').toBe(true);
    browserLeadIds.push(receiptIdText);

    // 3.4 访问 /downloads 点击下载：验证同源代理 /portal/downloads/:id/url + 流式文件下载 + 局部计数刷新
    await visitorPage.goto(`${portalBase}/downloads`, { waitUntil: 'domcontentloaded' });
    const dlBtn = visitorPage.locator(`[data-portal-download-btn="${createdDownload.id}"]`);
    const dlCountLocator = visitorPage.locator(`[data-portal-download-count="${createdDownload.id}"]`);
    await expect(dlBtn).toBeVisible({ timeout: 15_000 });
    const initialCountMatch = /\d+/.exec(await dlCountLocator.innerText());
    const initialCount = initialCountMatch ? Number.parseInt(initialCountMatch[0], 10) : 0;

    const dlUrlRespPromise = visitorPage.waitForResponse(
      (resp) =>
        resp.url().includes(`/portal/downloads/${createdDownload.id}/url`) &&
        resp.request().method() === 'GET',
      { timeout: 20_000 },
    );
    const downloadEventPromise = visitorPage.waitForEvent('download', { timeout: 25_000 });
    await dlBtn.click();

    const dlUrlResp = await dlUrlRespPromise;
    expect(dlUrlResp.status()).toBe(200);
    const dlEvent = await downloadEventPromise;
    expect(await dlEvent.failure(), '同源代理下载文件流应无中断错误').toBeNull();
    expect(dlEvent.suggestedFilename().toLowerCase()).toContain('.pdf');

    await expect
      .poll(
        async () => {
          const matched = /\d+/.exec(await dlCountLocator.innerText());
          return matched ? Number.parseInt(matched[0], 10) : 0;
        },
        { timeout: 10_000, message: '点击下载后页面下载计数应即时局部累加刷新' },
      )
      .toBeGreaterThan(initialCount);

    await visitorSession.close();

    // ==================== 阶段 4：离线双租户隔离、停用中性 404、恶意域名零反射与 /s/:siteCode 互斥 ====================
    const t2Code = `e2e_p2_${timeTag.slice(-6)}${variantTag}`;
    const t2Pwd = 'E2ePortalT2@2026';
    const t2 = await tenantGov.createTestTenant({
      tenantCode: t2Code,
      tenantName: `e2e_门户二站_${suffix}`,
      packageId: pkgId,
      accountCount: 10,
      adminUsername: `e2e_p2_adm_${timeTag.slice(-6)}`,
      adminPassword: t2Pwd,
    });
    registerCleanup(async () => {
      await tenantGov.updateTestTenantStatus(t2.tenantId, 0).catch(() => {});
      await tenantGov.deleteTestTenants([t2.tenantId], [t2Code]).catch(() => {});
    });

    const t2Login = await baseApi.login({
      username: t2.adminUsername,
      password: t2Pwd,
      tenantCode: t2Code,
    });
    const t2Api = baseApi.withAuth(t2Login.tokenValue, t2.tenantId);
    const t2PortalApi = new ExtPortalApiClient(t2Api);
    registerCleanup(async () => {
      await t2Api.logout().catch(() => {});
    });

    const t2SiteName = `e2e_天枢独享站_${timeTag}`;
    const t2PrimaryHost = `e2e-t2-${domainKey}.portal.test`;
    const t2SiteInit = await t2PortalApi.getSite();
    await t2PortalApi.updateSite({
      status: 1,
      defaultLocale: 'zh-CN',
      enabledLocales: ['zh-CN'],
      translations: [
        {
          localeCode: 'zh-CN',
          siteName: t2SiteName,
          siteTagline: '二号租户独立官网',
          seoTitleSuffix: t2SiteName,
        },
      ],
    });
    const t2PrimaryDomain = await t2PortalApi.bindDomain({
      domain: t2PrimaryHost,
      primary: true,
      remark: 'e2e_t2 主域名',
    });
    registerCleanup(async () => {
      await t2PortalApi.deleteDomain(t2PrimaryDomain.id).catch(() => {});
    });

    const t2NewsSlug = `e2e-t2-news-${timeTag}`.toLowerCase();
    const t2News = await t2PortalApi.createEntry({
      entryType: 'NEWS',
      slug: t2NewsSlug,
      translations: [
        {
          localeCode: 'zh-CN',
          title: `二站独享资讯_${timeTag}`,
          contentMd: `E2E_T2_EXCLUSIVE_${timeTag}`,
        },
      ],
    });
    await t2PortalApi.publishEntry(t2News.id);
    registerCleanup(async () => {
      await t2PortalApi.deleteEntries([t2News.id]).catch(() => {});
    });

    // 4.1 双域名品牌、内容与 sitemap.xml 100% 物理隔离
    const t2HomeResp = await fetchRawPortal('/', t2PrimaryHost);
    expect(t2HomeResp.status()).toBe(200);
    const t2HomeHtml = await t2HomeResp.text();
    expect(t2HomeHtml).toContain(t2SiteName);
    expect(t2HomeHtml).not.toContain(t1SiteNameZh);

    const t2SitemapXml = await (await fetchRawPortal('/sitemap.xml', t2PrimaryHost)).text();
    expect(t2SitemapXml).toContain(`https://${t2PrimaryHost}/news/${t2NewsSlug}`);
    expect(t2SitemapXml).not.toContain(newsSlug);

    const crossTenantNewsResp = await fetchRawPortal(`/news/${t2NewsSlug}`, t1PrimaryHost);
    expect(crossTenantNewsResp.status(), '跨租户访问他站文章必须返回 404').toBe(404);
    expect(await crossTenantNewsResp.text()).toContain('data-portal-error="site-404"');

    // 4.2 /s/:siteCode 兜底路径 noindex 与已绑域名叠加 /s/<otherSiteCode> 严守互斥不串站
    const fallbackT1Resp = await rawPortalCtx.get(`${portalBase}/s/${t1SiteInit.siteCode}`, {
      timeout: 15_000,
    });
    expect(fallbackT1Resp.status()).toBe(200);
    expect(fallbackT1Resp.headers()['x-robots-tag'] ?? '').toContain('noindex, nofollow');
    expect(await fallbackT1Resp.text()).toContain(t1SiteNameZh);

    const mutexCrossResp = await fetchRawPortal(`/s/${t2SiteInit.siteCode}`, t1PrimaryHost);
    expect(mutexCrossResp.status()).toBe(200);
    expect(mutexCrossResp.headers()['x-robots-tag'] ?? '').toContain('noindex, nofollow');
    const mutexCrossHtml = await mutexCrossResp.text();
    expect(
      mutexCrossHtml,
      '携 t1 主域访问 /s/<t2SiteCode> 时必须严守 site: 互斥键渲染 t2 站点而不串回 t1',
    ).toContain(t2SiteName);
    expect(mutexCrossHtml).not.toContain(t1SiteNameZh);

    // 4.3 平台停用 t2：实时返回中性静态 404（零租户 0 品牌、零 t2 导航）且留资提交被硬阻断
    await tenantGov.updateTestTenantStatus(t2.tenantId, 1);
    const disabledT2Resp = await fetchRawPortal('/', t2PrimaryHost);
    expect(disabledT2Resp.status(), '停用租户访问其独立主域应实时返回 HTTP 404').toBe(404);
    const disabledT2Html = await disabledT2Resp.text();
    expect(disabledT2Html).toContain('data-portal-error="neutral-404"');
    expect(disabledT2Html).not.toContain(t2SiteName);
    expect(disabledT2Html).not.toContain('Ateng Solid');
    expect(disabledT2Html).not.toContain('<nav');

    const disabledLeadResp = await rawPortalCtx.post(`${portalBase}/portal/leads`, {
      headers: {
        'X-Forwarded-Host': t2PrimaryHost,
        'Content-Type': 'application/json',
      },
      data: {
        contactName: 'e2e_disabled_lead',
        companyName: 'e2e_disabled_corp',
        phone: '13800138999',
        requirement: `e2e_disabled_tenant_${suffix}`,
      },
      timeout: 15_000,
    });
    const disabledLeadJson = (await disabledLeadResp.json().catch(() => ({}))) as {
      code?: number;
    };
    expect(
      disabledLeadResp.status() !== 200 ||
        disabledLeadJson.code === EXT_PORTAL_CODES.PORTAL_TENANT_UNAVAILABLE ||
        disabledLeadJson.code === EXT_PORTAL_CODES.PORTAL_SITE_NOT_FOUND,
      `停用租户留资提交必须被硬阻断，实际 HTTP=${disabledLeadResp.status()} code=${String(disabledLeadJson.code)}`,
    ).toBe(true);

    // 4.4 未绑定恶意域名返回中性静态 404 且 HTML 与全部响应头零反射
    const evilHost = `evil-attacker-${domainKey}.test`;
    const evilHomeResp = await fetchRawPortal('/', evilHost);
    expect(evilHomeResp.status(), '未绑定恶意域名访问首页必须返回 HTTP 404').toBe(404);
    const evilHomeHtml = await evilHomeResp.text();
    expect(evilHomeHtml).toContain('data-portal-error="neutral-404"');
    expect(evilHomeHtml.toLowerCase()).not.toContain(evilHost);
    for (const [hdrKey, hdrVal] of Object.entries(evilHomeResp.headers())) {
      expect(
        hdrVal.toLowerCase(),
        `未绑定域名响应头 ${hdrKey} 绝不可反射恶意 Host`,
      ).not.toContain(evilHost);
    }

    const evilSitemapResp = await fetchRawPortal('/sitemap.xml', evilHost);
    expect(evilSitemapResp.status()).toBe(404);
    expect((await evilSitemapResp.text()).toLowerCase()).not.toContain(evilHost);

    const evilRobotsResp = await fetchRawPortal('/robots.txt', evilHost);
    expect(evilRobotsResp.status()).toBe(404);
    expect((await evilRobotsResp.text()).toLowerCase()).not.toContain(evilHost);
  });
});
