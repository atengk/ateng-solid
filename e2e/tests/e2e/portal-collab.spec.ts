import { request as playwrightRequest } from '@playwright/test';
import { SolidApiClient, type RouteMenuResponse } from '../../src/clients/api-client';
import { assertCloudInternalShellsReady } from '../../src/clients/cloud-probe-client';
import { ExtAuditDiffApiClient } from '../../src/clients/ext-audit-diff-api-client';
import { ExtI18nApiClient } from '../../src/clients/ext-i18n-api-client';
import { ExtMessageApiClient } from '../../src/clients/ext-message-api-client';
import { ExtNoticeApiClient } from '../../src/clients/ext-notice-api-client';
import {
  ExtPortalApiClient,
  readScopedLeadCaptchaCode,
} from '../../src/clients/ext-portal-api-client';
import { RbacApiClient, type MenuTreeNode } from '../../src/clients/rbac-api-client';
import { TenantGovernanceApi } from '../../src/clients/tenant-api-client';
import { acquireMessageWebhookMockReceiver } from '../../src/mocks/message-webhook-mock-receiver';
import { expect, test } from '../../src/fixtures/test-fixtures';

/**
 * 工单 `#482`（`Spec 14D-T4`）`portal` 聚合切片二（`@portal-collab` · 四扩展零编译耦合 SPI 弱联动双态闭环）：
 * 在 `ext-portal` + `ext-notice` + `ext-message` + `ext-audit-diff` + `ext-i18n` 联合激活态下验证：
 * 1. `NoticeSendService` 站内信弱联动：站点配置新留资接收员工 ➔ 门户真实留资 ➔ 目标员工收件箱收到含企业摘要与 `/ext/portal/leads` 跳转链接的定向通知；
 * 2. `MessageSendService` 外部告警弱联动：绑定指向 `E2E_MESSAGE_WEBHOOK_MOCK_URL` 的 Webhook 渠道与模板 ➔ 门户真实留资 ➔ 回环监听器实时收到告警且 `db-probe` 核验 `ext_message_log` 投递成功落库；
 * 3. `AuditDiffService` 字段级差异审计联动：站点/域名/区块/内容治理分别生成 `PORTAL_SITE`、`PORTAL_DOMAIN`、`PORTAL_BLOCK`、`PORTAL_ENTRY` 4 类字段级 Diff 留痕；
 * 4. `ext-i18n` 动态 UI 词条弱联动：在平台 `zh-CN` 覆写 `portal.nav.contact` 词条并刷新缓存 ➔ 裸 HTTP 请求门户首屏 SSR 实时渲染覆写后的按钮文案，测后精准还原。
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

test.describe('portal 聚合切片二：Notice / Message / AuditDiff / i18n 四扩展 SPI 弱联动 @portal-collab', () => {
  test('贯通新留资站内信与 Webhook 外部告警、四类字段级 Diff 审计与动态 i18n 首屏 SSR 覆写', async ({
    e2eConfig,
    targetVariant,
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
    const anonPortalApi = new ExtPortalApiClient(new SolidApiClient(anonCtx, e2eConfig.apiBaseUrl));
    const portalBase = e2eConfig.portalWebUrl.replace(/\/+$/, '');

    // 0. 核验门户 28004 健康、Cloud 内部壳健康与回环 Webhook 监听器就绪
    const healthResp = await anonCtx.get(`${portalBase}/healthz`, { timeout: 10_000 });
    expect(healthResp.status(), `portal-web (${portalBase}/healthz) 应返回 HTTP 200`).toBe(200);
    if (e2eConfig.serverMode === 'cloud') {
      await assertCloudInternalShellsReady(
        reqCtx,
        e2eConfig.cloudAuthUrl,
        e2eConfig.cloudSystemUrl,
      );
    }

    const mockReceiver = await acquireMessageWebhookMockReceiver();
    registerCleanup(async () => {
      await mockReceiver.reset().catch(() => {});
      await mockReceiver.close();
    });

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

    // 确认 5 项协作扩展全部处于激活态
    const superInfo = await superApi.getAuthInfo();
    for (const extId of ['portal', 'notice', 'message', 'audit-diff', 'i18n']) {
      expect(
        superInfo.enabledExtensions ?? [],
        `portal-collab 切片要求激活扩展 ${extId}`,
      ).toContain(extId);
    }

    // 创建独立测试租户 tc 与接收站内信的专职员工
    const rbacApi = new RbacApiClient(superApi);
    const tenantGov = new TenantGovernanceApi(superApi);
    const nonPlatformMenuIds = collectNonPlatformMenuIds(await rbacApi.getRoleGrantableMenuTree());

    const pkgId = await tenantGov.createTestPackage({
      packageName: `e2e_pcol_pkg_${suffix}`,
      menuIds: nonPlatformMenuIds,
    });
    registerCleanup(async () => {
      await tenantGov.deletePackages([pkgId]).catch(() => {});
    });

    const tcCode = `e2e_pc_${timeTag.slice(-6)}${variantTag}`;
    const tcPwd = 'E2ePortalCollab@2026';
    const tc = await tenantGov.createTestTenant({
      tenantCode: tcCode,
      tenantName: `e2e_协作租户_${suffix}`,
      packageId: pkgId,
      accountCount: 10,
      adminUsername: `e2e_pc_adm_${timeTag.slice(-6)}`,
      adminPassword: tcPwd,
    });
    registerCleanup(async () => {
      await tenantGov.deleteTestTenants([tc.tenantId], [tcCode]).catch(() => {});
    });

    const tcLogin = await baseApi.login({
      username: tc.adminUsername,
      password: tcPwd,
      tenantCode: tcCode,
    });
    const tcApi = baseApi.withAuth(tcLogin.tokenValue, tc.tenantId);
    const tcPortalApi = new ExtPortalApiClient(tcApi);
    const tcMsgApi = new ExtMessageApiClient(tcApi);
    const tcAuditApi = new ExtAuditDiffApiClient(tcApi);
    registerCleanup(async () => {
      await tcApi.logout().catch(() => {});
    });

    const tcDeptId = await tcApi.createTestDept({
      parentId: '0',
      deptName: `e2e_pcol_dept_${timeTag}`,
    });
    registerCleanup(async () => {
      await tcApi.deleteDept(tcDeptId).catch(() => {});
    });

    const tcRoleId = await tcApi.createTestRole({
      roleName: `e2e_pcol_role_${timeTag}`,
      roleKey: `e2e_pcol_role_${timeTag}`,
      menuIds: nonPlatformMenuIds,
    });
    registerCleanup(async () => {
      await tcApi.deleteRoles([tcRoleId]).catch(() => {});
    });

    const notifyEmpUsername = `e2e_pc_rcv_${timeTag.slice(-6)}`;
    const notifyEmpPwd = 'E2eNotifyEmp@2026';
    const notifyEmpUserId = await tcApi.createTestUser({
      username: notifyEmpUsername,
      nickname: `留资接收专员_${timeTag}`,
      password: notifyEmpPwd,
      deptId: tcDeptId,
      roleIds: [tcRoleId],
    });
    registerCleanup(async () => {
      await tcApi.deleteUsers([notifyEmpUserId], [notifyEmpUsername]).catch(() => {});
    });

    const notifyEmpLogin = await baseApi.login({
      username: notifyEmpUsername,
      password: notifyEmpPwd,
      tenantCode: tcCode,
    });
    const notifyEmpApi = baseApi.withAuth(notifyEmpLogin.tokenValue, tc.tenantId);
    const notifyEmpNoticeApi = new ExtNoticeApiClient(
      notifyEmpApi,
      e2eConfig.apiBaseUrl,
      notifyEmpLogin.tokenValue,
      tc.tenantId,
    );
    registerCleanup(async () => {
      await notifyEmpApi.logout().catch(() => {});
    });

    // 初始化 tc 站点并绑定独立测试主域名（同步触发 PORTAL_DOMAIN 字段级审计）
    const tcPrimaryHost = `e2e-tc-${domainKey}.portal.test`;
    await tcPortalApi.getSite();
    const tcDomain = await tcPortalApi.bindDomain({
      domain: tcPrimaryHost,
      primary: true,
      remark: 'e2e_collab 主域名',
    });
    registerCleanup(async () => {
      await tcPortalApi.deleteDomain(tcDomain.id).catch(() => {});
    });

    // ==================== 联动 1 & 2：NoticeSendService 站内信 + MessageSendService 外部告警 ====================
    const webhookPath = `/portal-lead/${domainKey}`;
    const webhookUrl = mockReceiver.buildWebhookUrl(webhookPath);
    const webhookChannel = await tcMsgApi.createChannel({
      channelName: `e2e_门户告警机器人_${timeTag}`,
      channelCode: `e2e_pt_dt_${timeTag}`,
      channelType: 'DINGTALK',
      publicConfig: {},
      secretConfig: { webhookUrl },
      isDefault: 1,
      platformShared: 0,
      status: 0,
      remark: 'e2e portal-collab webhook',
    });
    registerCleanup(async () => {
      await tcMsgApi.deleteChannel(webhookChannel.id).catch(() => {});
    });

    const webhookTpl = await tcMsgApi.createTemplate({
      templateName: `e2e_门户新留资告警_${timeTag}`,
      templateCode: `e2e_pt_tpl_${timeTag}`,
      channelType: 'DINGTALK',
      channelId: webhookChannel.id,
      contentType: 'TEXT',
      contentTemplate: '门户新留资：${companyName} / ${contactName} (${leadType}) #${leadId}',
      variableSchema: [
        { key: 'leadId', label: '线索ID', required: true },
        { key: 'leadType', label: '咨询类型', required: false },
        { key: 'companyName', label: '企业名称', required: true },
        { key: 'contactName', label: '联系人', required: true },
      ],
      allowMentionAll: 0,
      platformShared: 0,
      status: 0,
    });
    registerCleanup(async () => {
      await tcMsgApi.deleteTemplate(webhookTpl.id).catch(() => {});
    });

    // 站点配置绑定留资站内信接收人与外部告警模板（同步触发 PORTAL_SITE 字段级审计）
    const tcSiteName = `e2e_协作官网_${timeTag}`;
    await tcPortalApi.updateSite({
      status: 1,
      defaultLocale: 'zh-CN',
      enabledLocales: ['zh-CN', 'en-US'],
      leadNotifyUserIds: [notifyEmpUserId],
      leadMessageTemplateCode: webhookTpl.templateCode,
      leadMessageReceivers: ['portal-lead-bot'],
      translations: [
        {
          localeCode: 'zh-CN',
          siteName: tcSiteName,
          siteTagline: '四扩展弱联动演示门户',
          seoTitleSuffix: tcSiteName,
        },
      ],
    });

    const leadRatePattern = `*${e2eConfig.redis.keyPrefix}rate_limit:*portal:lead*`;
    const captchaRatePattern = `*${e2eConfig.redis.keyPrefix}rate_limit:*portal:captcha*`;
    const clearLeadRateLimits = async (): Promise<void> => {
      await redis.deleteRateLimitKeys(leadRatePattern, false).catch(() => 0);
      await redis.deleteRateLimitKeys(captchaRatePattern, false).catch(() => 0);
    };
    await clearLeadRateLimits();
    registerCleanup(async () => {
      await clearLeadRateLimits();
    });

    // 提交真实门户留资，同时触发站内信与外部 Webhook 告警
    const leadCompany = `e2e_联动企业_${suffix}`;
    const leadContact = `e2e_联动联系人_${timeTag}`;
    const cap = await anonPortalApi.getPublicCaptcha({ host: tcPrimaryHost });
    const { code: capCode } = await readScopedLeadCaptchaCode(redis, tc.tenantId, cap.captchaKey);
    const submittedLead = await anonPortalApi.submitPublicLead(
      {
        leadType: 'DEMO',
        contactName: leadContact,
        companyName: leadCompany,
        phone: `136${Date.now().toString().slice(-7)}${targetVariant === 'admin-web-vben' ? '2' : '1'}`,
        email: `e2e_collab_${suffix}@example.com`.toLowerCase(),
        requirement: `e2e_collab_spi_trigger_${suffix}`,
        sourcePage: '/contact',
        sourceLocale: 'zh-CN',
        captchaKey: cap.captchaKey,
        captchaCode: capCode,
      },
      { host: tcPrimaryHost },
    );
    const leadId = submittedLead.leadId;
    registerCleanup(async () => {
      await tcPortalApi.deleteLeads([leadId]).catch(() => {});
    });

    // 1. 轮询验证 NoticeSendService 站内信到达目标员工收件箱且携带 /ext/portal/leads 跳转地址
    let matchedNoticeBizUrl = '';
    await expect
      .poll(
        async () => {
          const inbox = await notifyEmpNoticeApi.pageInbox({ current: 1, size: 20 });
          const matched = (inbox.records ?? []).find(
            (item) =>
              item.title.includes(leadCompany) || (item.content ?? '').includes(leadId),
          );
          if (matched) {
            matchedNoticeBizUrl = matched.bizUrl ?? '';
          }
          return Boolean(matched);
        },
        {
          timeout: 20_000,
          intervals: [400, 800, 1200],
          message: `等待目标员工 ${notifyEmpUsername} 收到门户新留资站内信 (${leadCompany})`,
        },
      )
      .toBe(true);
    expect(matchedNoticeBizUrl).toBe('/ext/portal/leads');

    // 2. 轮询验证 MessageSendService 回环 Webhook 实收告警且 ext_message_log 投递成功落库
    const webhookHits = await mockReceiver.waitForRequests(1, {
      pathPrefix: webhookPath,
      predicate: (req) => req.rawBody.includes(leadCompany) && req.rawBody.includes(leadId),
      timeoutMs: 20_000,
    });
    expect(webhookHits.length).toBeGreaterThanOrEqual(1);

    await expect
      .poll(
        async () => {
          const row = await db.queryOne<{ id: string; status: string }>(
            "SELECT id, status FROM ext_message_log WHERE tenant_id = ? AND biz_type = 'PORTAL_LEAD' AND biz_id = ? AND status = 'SUCCESS' LIMIT 1",
            [tc.tenantId, leadId],
          );
          return row?.status ?? null;
        },
        {
          timeout: 15_000,
          intervals: [400, 800, 1200],
          message: `等待 ext_message_log 落盘 PORTAL_LEAD=${leadId} 成功记录`,
        },
      )
      .toBe('SUCCESS');

    // ==================== 联动 3：AuditDiffService 4 类字段级变更审计留痕 ====================
    const collabBlock = await tcPortalApi.createBlock({
      pageKey: 'HOME',
      blockType: 'hero',
      blockCode: `e2e-collab-hero-${timeTag}`,
      enabled: 1,
      sort: 10,
      config: {},
      translations: [
        {
          localeCode: 'zh-CN',
          title: `四扩展协作首页_${timeTag}`,
          subtitle: '验证 PORTAL_BLOCK 字段级审计',
          content: {
            primaryCta: { label: '联系咨询', href: '/contact' },
          },
        },
      ],
    });
    await tcPortalApi.publishBlock(collabBlock.id, 'PUBLISHED');
    registerCleanup(async () => {
      await tcPortalApi.deleteBlock(collabBlock.id).catch(() => {});
    });

    const collabEntry = await tcPortalApi.createEntry({
      entryType: 'NEWS',
      slug: `e2e-collab-news-${timeTag}`.toLowerCase(),
      translations: [
        {
          localeCode: 'zh-CN',
          title: `审计联动文章_${timeTag}`,
          contentMd: '# AuditDiff Verification',
        },
      ],
    });
    await tcPortalApi.publishEntry(collabEntry.id);
    registerCleanup(async () => {
      await tcPortalApi.deleteEntries([collabEntry.id]).catch(() => {});
    });

    for (const expectedBizType of [
      'PORTAL_SITE',
      'PORTAL_DOMAIN',
      'PORTAL_BLOCK',
      'PORTAL_ENTRY',
    ] as const) {
      let matchedAuditId = '';
      await expect
        .poll(
          async () => {
            const auditPage = await tcAuditApi.page({ bizType: expectedBizType, size: 10 });
            const first = (auditPage.records ?? [])[0];
            if (first?.id) {
              matchedAuditId = first.id;
            }
            return Boolean(first?.id);
          },
          {
            timeout: 20_000,
            intervals: [400, 800, 1200],
            message: `等待 ext-audit-diff 落盘 ${expectedBizType} 字段级差异留痕`,
          },
        )
        .toBe(true);
      const detail = await tcAuditApi.getDetail(matchedAuditId);
      expect(detail.bizType).toBe(expectedBizType);
    }

    // ==================== 联动 4：ext-i18n 动态 UI 词条首屏 SSR 覆写联动 ====================
    // portal-web 服务端通过 GET /public/ext/i18n/bundle?lang=zh-CN 拉取平台默认租户 0 的 UI 词条
    const superI18nApi = new ExtI18nApiClient(superApi, reqCtx, e2eConfig.apiBaseUrl, {
      token: superLogin.tokenValue,
      tenantId: '0',
    });
    const targetMessageKey = 'portal.nav.contact';
    const customContactLabel = `e2e_定制咨询_${timeTag}`;

    const existingPage = await superI18nApi.pageMessages({
      localeCode: 'zh-CN',
      category: 'UI',
      keyword: targetMessageKey,
      size: 20,
    });
    const existingItem = (existingPage.records ?? []).find(
      (item) => item.messageKey === targetMessageKey,
    );
    const previousValue = existingItem?.effectiveValue ?? null;
    const hadExistingRecord = Boolean(existingItem?.id || existingItem?.platformMessageId);

    const upsertedMsgId = await superI18nApi.upsertMessage({
      localeCode: 'zh-CN',
      category: 'UI',
      messageKey: targetMessageKey,
      messageValue: customContactLabel,
      status: 0,
      remark: 'e2e portal-collab i18n override',
    });
    registerCleanup(async () => {
      if (hadExistingRecord && previousValue !== null) {
        await superI18nApi
          .upsertMessage({
            localeCode: 'zh-CN',
            category: 'UI',
            messageKey: targetMessageKey,
            messageValue: previousValue,
            status: 0,
          })
          .catch(() => {});
      } else {
        await superI18nApi.deleteMessages([upsertedMsgId]).catch(() => {});
      }
      await superI18nApi.refreshCache('zh-CN').catch(() => {});
    });
    await superI18nApi.refreshCache('zh-CN');

    // 使用宽裕轮询超时平滑跨过 Slice 1 停用 ext-i18n 时在 portal-web 进程内可能写入的 60s 负缓存窗口
    await expect
      .poll(
        async () => {
          const resp = await anonCtx.get(`${portalBase}/`, {
            headers: { 'X-Forwarded-Host': tcPrimaryHost },
            timeout: 15_000,
          });
          if (resp.status() !== 200) {
            return '';
          }
          return await resp.text();
        },
        {
          timeout: 75_000,
          intervals: [1000, 2000, 3000],
          message: `等待 portal-web 首屏 SSR 实时渲染 ext-i18n 覆写词条 "${customContactLabel}"`,
        },
      )
      .toContain(customContactLabel);
  });
});
