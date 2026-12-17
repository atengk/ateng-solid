import { request as playwrightRequest } from '@playwright/test';
import { SolidApiClient, type RouteMenuResponse } from '../../src/clients/api-client';
import { assertCloudInternalShellsReady } from '../../src/clients/cloud-probe-client';
import { DictConfigAuditApiClient } from '../../src/clients/dict-config-audit-api-client';
import { ExtI18nApiClient } from '../../src/clients/ext-i18n-api-client';
import { RbacApiClient, type MenuTreeNode } from '../../src/clients/rbac-api-client';
import { TenantGovernanceApi } from '../../src/clients/tenant-api-client';
import { assertSameTokenRejected } from '../../src/core/cloud-parity-rules';
import {
  EXT_I18N_CODES,
  EXT_I18N_EXCEL_HEADERS,
  EXT_I18N_EXTENSION_ID,
  EXT_I18N_MENU_IDS,
  EXT_I18N_PLATFORM_ONLY_MENU_IDS,
  EXT_I18N_SEED_LANGUAGE_IDS,
  EXT_I18N_TABLES,
  assertNoI18nEmptySentinel,
  assertPublicBundleUiOnly,
  assertPublicI18nCacheHeaders,
  buildI18nExcelFixtureBuffer,
  buildOverDepthJsonString,
  buildPrototypePollutionAndNonStringJsonString,
} from '../../src/core/ext-i18n-rules';
import { parseXlsxBuffer } from '../../src/core/xlsx-codec';
import { expect, test } from '../../src/fixtures/test-fixtures';
import {
  loginPreservingLocaleThroughUi,
  openExtI18nPage,
  openLoginPageWithI18nSlot,
  submitLoginExpectErrorAlert,
  switchLocaleThroughUi,
  verifyMissingFilterAndInlineFillUi,
} from '../../src/pages/ext-i18n-actions';

/**
 * 工单 `#307` `ext-i18n` 企业动态多语言国际化治理离线双态双端黑盒 E2E 闭环验收（`@ext-i18n`）：
 * 零公网、零额外 Mock 进程、零静态测试后门，在 `bootstrap` 单体与 Cloud 微服务三壳（`cloud-gateway` / `cloud-auth` / `cloud-system`）
 * × 双管理端（`admin-web` / `admin-web-vben`）贯通：
 * 1. 登录前 `'login-header-right'` 英文切换触发 `cloud-auth` 错密英文翻译，同时自定义 `BusinessException` 文案不被覆写；
 * 2. 只读 Redis L2 适配器防 `__ATENG_I18N_EMPTY__` 空哨兵投毒观测；
 * 3. `[C22]` Dubbo `Locale` 双向透传与 `/admin/auth/routes` 英文动态菜单；
 * 4. `/admin/system/dict/data/type/*` 拷贝翻译与共享 `DictDataCache` 零串味、管理态 CRUD 保持原文；
 * 5. `enum.CommonStatusEnum.NORMAL` 热改 + `afterCommit` 广播刷新静态枚举；
 * 6. 平台热增 `ja-JP` 前端组件库平滑回退（零异常）与 `64000` 缺失筛查行内补译保存；
 * 7. 租户 `UI` 覆写、超管观察态透视与物理删除还原基线、二次覆写零唯一键碰撞；
 * 8. `/public/ext/i18n/bundle` 仅含 `UI`、匿名防伪造 `X-Tenant-Id`、强 `ETag`/`304` 穿透（含 `[C23]`）与 `Cache-Control`/`Vary` 头；
 * 9. JSON 原型污染/超深度/非字符串阻断与 Excel 校验失败 `feedbackToken` 原子回滚及跨人 `403`；
 * 10. 双端（自研 & VBen）原地 5 步无刷新热切换（零 `load` 重载）与 VBen 反复切语不抹除远端动态词条。
 *
 * @author Ateng
 * @since 2026-12-17
 */

function collectGrantableMenuIds(
  nodes: Array<RouteMenuResponse | MenuTreeNode>,
  includeExtI18n: boolean,
): string[] {
  const i18nSet = new Set<string>(EXT_I18N_MENU_IDS);
  const platformOnlySet = new Set<string>(EXT_I18N_PLATFORM_ONLY_MENU_IDS);
  const collected = new Set<string>();
  const walk = (list: Array<RouteMenuResponse | MenuTreeNode>): void => {
    for (const node of list) {
      if (node.platformOnly === true) {
        continue;
      }
      const id = String(node.id);
      if (includeExtI18n || !i18nSet.has(id)) {
        collected.add(id);
      }
      if (Array.isArray(node.children) && node.children.length > 0) {
        walk(node.children);
      }
    }
  };
  walk(nodes);
  if (includeExtI18n) {
    for (const id of EXT_I18N_MENU_IDS) {
      if (!platformOnlySet.has(id)) {
        collected.add(id);
      }
    }
  }
  return Array.from(collected);
}

test.describe('ext-i18n 动态多语言治理离线双态双端黑盒闭环 @ext-i18n', () => {
  test('贯通 Cloud 零信任、只读 L2 零哨兵、双端热切、读侧零污染、租户物理还原与导入原子回滚', async ({
    page,
    e2eConfig,
    targetVariant,
    db,
    redis,
    registerCleanup,
  }) => {
    test.setTimeout(e2eConfig.serverMode === 'cloud' ? 540_000 : 360_000);

    if (!e2eConfig.adminPassword) {
      throw new Error('未解析到超级管理员密码，请配置 E2E_ADMIN_PASSWORD 或本地 super-admin-password');
    }

    const reqCtx = await playwrightRequest.newContext();
    registerCleanup(async () => reqCtx.dispose());

    const baseApi = new SolidApiClient(reqCtx, e2eConfig.apiBaseUrl);
    const [captchaProbe, loginConfig] = await Promise.all([
      baseApi.getAuthCaptcha(),
      baseApi.getLoginConfig(),
    ]);
    expect(captchaProbe.tenantEnabled, 'ext-i18n E2E 要求多租户开启').toBe(true);
    expect(loginConfig.tenantEnabled).toBe(true);
    expect(
      loginConfig.loginExtensions.some((item) => item.id === EXT_I18N_EXTENSION_ID),
      '启用态 GET /admin/auth/login-config 必须包含 i18n 元数据',
    ).toBe(true);

    // ==================== 阶段 0：Cloud 零信任、Flyway 240 无软删双表与 Redis 零空哨兵 ====================
    if (e2eConfig.serverMode === 'cloud') {
      await assertCloudInternalShellsReady(
        reqCtx,
        e2eConfig.cloudAuthUrl,
        e2eConfig.cloudSystemUrl,
      );
      for (const directEndpoint of [
        '/admin/ext/i18n/languages',
        '/admin/ext/i18n/messages/page',
        '/admin/ext/i18n/messages/missing-summary',
        '/public/ext/i18n/bundle',
      ]) {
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
      await baseApi.callExpectBizError('GET', '/admin/ext/i18n/languages', [401]);
    }

    const superLogin = await baseApi.login({
      username: e2eConfig.adminUsername,
      password: e2eConfig.adminPassword,
      tenantCode: '000000',
    });
    const superApi = baseApi.withAuth(superLogin.tokenValue, '0');
    const superI18n = new ExtI18nApiClient(superApi, reqCtx, e2eConfig.apiBaseUrl, {
      token: superLogin.tokenValue,
      tenantId: '0',
    });
    registerCleanup(async () => {
      await superApi.logout().catch(() => {});
    });

    const superProfile = await superApi.getAuthInfo();
    expect(superProfile.enabledExtensions).toContain(EXT_I18N_EXTENSION_ID);

    // 校验 2 张物理表就绪且绝对不含 deleted 软删除列 + 64000~64009 种子及 64002 platform_only=1
    const existingTables = await db.queryAll<{ cnt: number }>(
      `SELECT COUNT(*) AS cnt FROM information_schema.tables WHERE table_name IN (${EXT_I18N_TABLES.map(() => '?').join(',')})`,
      [...EXT_I18N_TABLES],
    );
    expect(Number(existingTables[0]?.cnt ?? 0)).toBeGreaterThanOrEqual(EXT_I18N_TABLES.length);
    const deletedColRow = await db.queryOne<{ cnt: number }>(
      `SELECT COUNT(*) AS cnt FROM information_schema.columns WHERE table_name IN (${EXT_I18N_TABLES.map(() => '?').join(',')}) AND LOWER(column_name) = 'deleted'`,
      [...EXT_I18N_TABLES],
    );
    expect(Number(deletedColRow?.cnt ?? 0), 'ext_i18n 双表严禁包含 deleted 列').toBe(0);

    const langManageMenu = await db.queryOne<{ platform_only: number }>(
      'SELECT platform_only FROM sys_menu WHERE id = 64002 AND deleted = 0',
    );
    expect(Number(langManageMenu?.platform_only ?? 0), '64002 必须为 platform_only=1').toBe(1);

    // 场景 2：触发一次冷读取前/后扫描共享 Redis L2 桶，严禁存在 __ATENG_I18N_EMPTY__ 空哨兵
    const anonI18n = new ExtI18nApiClient(baseApi, reqCtx, e2eConfig.apiBaseUrl, { tenantId: '0' });
    await anonI18n.getPublicBundle({ lang: 'en-US' });
    const i18nRedisKeys = await redis.scanKeys('i18n:*', 200);
    const scannedRedisEntries: Array<{ key: string; value: string }> = [];
    for (const fullKey of i18nRedisKeys) {
      if (fullKey.includes('excel:feedback:')) {
        continue;
      }
      try {
        const strVal = await redis.get(fullKey, false);
        if (strVal !== null) {
          scannedRedisEntries.push({ key: fullKey, value: strVal });
        }
      } catch {
        const hashVal = await redis.hgetall(fullKey, false);
        scannedRedisEntries.push({ key: fullKey, value: JSON.stringify(hashVal) });
      }
    }
    assertNoI18nEmptySentinel(scannedRedisEntries, '共享 Redis L2 词条桶');

    // ==================== 阶段 1：公开 2 端点、防伪造 X-Tenant-Id、仅 UI 与强 ETag / 304 穿透 ====================
    const langNeg = await anonI18n.getPublicLanguages({ lang: 'en-GB' });
    expect(langNeg.data.resolvedLocale).toBe('en-US');
    assertPublicI18nCacheHeaders(langNeg.headers, 'en-US', 'GET /public/ext/i18n/languages');

    // 匿名请求故意伪造 X-Tenant-Id: 999999，后端与网关必须锁定 tenantId=0
    const forgedClient = new ExtI18nApiClient(baseApi, reqCtx, e2eConfig.apiBaseUrl, {
      tenantId: '999999',
    });
    const anonBundle = await forgedClient.getPublicBundle({ lang: 'en-US' });
    expect(anonBundle.data).not.toBeNull();
    expect(String(anonBundle.data?.tenantId)).toBe('0');
    expect(anonBundle.data?.messages['ui.login.title']).toBe('Sign In');
    assertPublicBundleUiOnly(anonBundle.data?.messages ?? {}, '匿名公开 UI 语言包');
    assertPublicI18nCacheHeaders(anonBundle.headers, 'en-US', '匿名 200 UI 语言包', {
      requireEtag: true,
    });

    const cached304 = await anonI18n.getPublicBundle({
      lang: 'en-US',
      ifNoneMatch: anonBundle.data?.etag,
    });
    expect(cached304.status, '命中 If-None-Match 必须返回 HTTP 304（含网关 C23 跳过）').toBe(304);
    assertPublicI18nCacheHeaders(cached304.headers, 'en-US', '匿名 304 响应', {
      requireEtag: true,
    });

    // ==================== 阶段 2：全员切语 vs 64000 套餐门控、平台排他语种权与热增 ja-JP ====================
    const suffix = `${targetVariant === 'admin-web-vben' ? 'vb' : 'aw'}_${Date.now().toString(36)}`;
    const rbacSuper = new RbacApiClient(superApi);
    const tenantGov = new TenantGovernanceApi(superApi);
    const grantableTree = await rbacSuper.getRoleGrantableMenuTree();

    const noI18nPkgId = await tenantGov.createTestPackage({
      packageName: `e2e_i18n_off_${suffix}`,
      menuIds: collectGrantableMenuIds(grantableTree, false),
    });
    const i18nPkgId = await tenantGov.createTestPackage({
      packageName: `e2e_i18n_on_${suffix}`,
      menuIds: collectGrantableMenuIds(grantableTree, true),
    });
    registerCleanup(async () => {
      await tenantGov.deletePackages([i18nPkgId, noI18nPkgId]).catch(() => {});
    });

    const tenantPwd = 'E2eI18nSecret@2026';
    const tenantCodeA = `e2e_ia_${suffix}`.slice(0, 24);
    const tenantAdminA = `e2e_ia_adm_${suffix}`;
    const tenantA = await tenantGov.createTestTenant({
      tenantCode: tenantCodeA,
      tenantName: `e2e_i18n_no_menu_${suffix}`,
      packageId: noI18nPkgId,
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
    // isTenantPackageGated=false：即便未在套餐勾选 64000，enabledExtensions 仍保留 "i18n" 供顶栏切语，但管理端点被 403 拦截
    expect((await tAApi.getAuthInfo()).enabledExtensions).toContain(EXT_I18N_EXTENSION_ID);
    await tAApi.callExpectBizError('GET', '/admin/ext/i18n/messages/page', [403]);

    const tenantCodeB = `e2e_ib_${suffix}`.slice(0, 24);
    const tenantAdminB = `e2e_ib_adm_${suffix}`;
    const tenantB = await tenantGov.createTestTenant({
      tenantCode: tenantCodeB,
      tenantName: `e2e_i18n_mgr_${suffix}`,
      packageId: i18nPkgId,
      accountCount: 12,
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
    const tBI18n = new ExtI18nApiClient(tBApi, reqCtx, e2eConfig.apiBaseUrl, {
      token: tBLogin.tokenValue,
      tenantId: tenantB.tenantId,
    });
    registerCleanup(async () => {
      await tBApi.logout().catch(() => {});
    });

    // 普通租户缺 64002 调语种写接口返回 403；平台超管观察态调语种写接口返回 125007
    await tBI18n.createLanguageExpectError({ localeCode: 'fr-FR', displayName: 'Français' }, [403]);
    const obsSuperI18n = new ExtI18nApiClient(
      superApi.withTenant(tenantB.tenantId),
      reqCtx,
      e2eConfig.apiBaseUrl,
      { token: superLogin.tokenValue, tenantId: tenantB.tenantId },
    );
    await obsSuperI18n.createLanguageExpectError(
      { localeCode: 'fr-FR', displayName: 'Français' },
      [EXT_I18N_CODES.PLATFORM_LANGUAGE_ONLY],
    );

    // 默认语种停用防线 (125004) 与有词条引用禁删防线 (125006)
    await superI18n.updateLanguageStatusExpectError(EXT_I18N_SEED_LANGUAGE_IDS.ZH_CN, 1, [
      EXT_I18N_CODES.DEFAULT_LANGUAGE_PROTECTED,
    ]);
    await superI18n.deleteLanguageExpectError(EXT_I18N_SEED_LANGUAGE_IDS.EN_US, [
      EXT_I18N_CODES.LANGUAGE_IN_USE,
    ]);

    // 场景 6 准备：平台热增第三语种 ja-JP（并测试停用语种禁设默认 125005），测后先清词条再物理删语种
    const existingLangs = await superI18n.listLanguages();
    const preExistingJa = existingLangs.find((item) => item.localeCode === 'ja-JP');
    let createdJaId: string | null = null;
    const jaMessageIdsToCleanup: string[] = [];
    if (!preExistingJa) {
      createdJaId = await superI18n.createLanguage({
        localeCode: 'ja-JP',
        displayName: '日本語',
        englishName: 'Japanese',
        sort: 3,
        status: 0,
        remark: `E2E_TEMP_${suffix}`,
      });
      registerCleanup(async () => {
        if (jaMessageIdsToCleanup.length > 0) {
          await superI18n.deleteMessages(jaMessageIdsToCleanup).catch(() => {});
        }
        const remainingJaRows = await db.queryAll<{ id: string }>(
          'SELECT id FROM ext_i18n_message WHERE locale_code = ?',
          ['ja-JP'],
        );
        if (remainingJaRows.length > 0) {
          await superI18n.deleteMessages(remainingJaRows.map((row) => String(row.id))).catch(() => {});
        }
        if (createdJaId) {
          await superI18n.deleteLanguage(createdJaId).catch(() => {});
        }
      });

      await superI18n.updateLanguageStatus(createdJaId, 1);
      await superI18n.setDefaultLanguageExpectError(createdJaId, [
        EXT_I18N_CODES.DISABLED_LANGUAGE_CANNOT_BE_DEFAULT,
      ]);
      await superI18n.updateLanguageStatus(createdJaId, 0);
    }

    // ==================== 阶段 3：错码翻译、自定义动态文案保真、菜单、字典零污染与枚举热刷新 ====================
    // 场景 1：匿名 X-Locale: en-US 错密登录返回 101002 英文文案；自定义动态异常不被模板覆盖
    const badLoginResp = await baseApi.fetchRaw('POST', '/admin/auth/login', {
      headers: { 'X-Locale': 'en-US' },
      data: {
        grantType: 'password',
        username: e2eConfig.adminUsername,
        password: 'WrongI18nPassword@999',
        tenantCode: '000000',
      },
    });
    const badLoginEnv = (await badLoginResp.json()) as { code: number; msg: string };
    expect(badLoginEnv.code).toBe(101002);
    expect(badLoginEnv.msg).toBe('Invalid username or password');

    const notFoundErr = await superApi.callExpectBizError(
      'GET',
      '/admin/ext/i18n/languages/999999999',
      [EXT_I18N_CODES.LANGUAGE_NOT_FOUND],
      { headers: { 'X-Locale': 'en-US' } },
    );
    expect(notFoundErr.msg).toBe('Target language does not exist');

    const customMsgErr = await superI18n.createMessageExpectError(
      {
        localeCode: 'en-US',
        category: 'UI',
        messageKey: 'error.e2eCustomProbe',
        messageValue: 'Should Keep Dynamic Msg',
      },
      [EXT_I18N_CODES.CATEGORY_PREFIX_MISMATCH],
      { 'X-Locale': 'en-US' },
    );
    expect(
      customMsgErr.msg,
      '显式传入自定义文案的 BusinessException 不得被 error.125010 英文基线覆盖',
    ).toContain('UI 分类禁止占用');

    // 场景 3：[C22] 携 X-Locale: en-US 获取动态菜单译为英文，而系统菜单管理树保持原始中文
    const enRoutes = await superApi.call<RouteMenuResponse[]>('GET', '/admin/auth/routes', {
      headers: { 'X-Locale': 'en-US' },
    });
    const flatRouteTitles = new Map<string, string>();
    const walkRoutes = (list: RouteMenuResponse[]): void => {
      for (const item of list) {
        flatRouteTitles.set(String(item.id), item.title);
        if (item.children?.length) walkRoutes(item.children);
      }
    };
    walkRoutes(enRoutes);
    expect(flatRouteTitles.get('1000')).toBe('Organization & Access');
    expect(flatRouteTitles.get('64000')).toBe('Multilingual');

    const adminMenuTree = await superApi.call<MenuTreeNode[]>('GET', '/admin/system/menu/tree', {
      headers: { 'X-Locale': 'en-US' },
    });
    const sysDirAdminNode = adminMenuTree.find((node) => String(node.id) === '1000');
    expect(sysDirAdminNode?.title, '管理态菜单树必须保留数据库原始文案').not.toBe(
      'Organization & Access',
    );

    // 场景 4：动态字典读侧拷贝翻译（en-US -> Male 后紧接 zh-CN -> 男，DictDataCache 零串味，管理态分页保持原文）
    const enDictItems = await superApi.call<Array<{ dictValue: string; dictLabel: string }>>(
      'GET',
      '/admin/system/dict/data/type/sys_user_gender',
      { headers: { 'X-Locale': 'en-US' } },
    );
    expect(enDictItems.find((d) => d.dictValue === '0')?.dictLabel).toBe('Male');

    const zhDictItems = await superApi.call<Array<{ dictValue: string; dictLabel: string }>>(
      'GET',
      '/admin/system/dict/data/type/sys_user_gender',
      { headers: { 'X-Locale': 'zh-CN' } },
    );
    expect(
      zhDictItems.find((d) => d.dictValue === '0')?.dictLabel,
      '切换回 zh-CN 后字典标签必须仍为中文，严禁污染 DictDataCache',
    ).toBe('男');

    const dictAdminPage = await superApi.call<{
      records: Array<{ dictValue: string; dictLabel: string }>;
    }>('GET', '/admin/system/dict/data/page', {
      params: { dictType: 'sys_user_gender', current: 1, size: 20 },
      headers: { 'X-Locale': 'en-US' },
    });
    expect(dictAdminPage.records.find((d) => d.dictValue === '0')?.dictLabel).toBe('男');

    // 场景 5：修改 enum.CommonStatusEnum.NORMAL 译文并依事务 afterCommit 广播立即生效于枚举端点
    const enumPage = await superI18n.pageMessages({
      targetLocale: 'en-US',
      category: 'ENUM',
      keyword: 'enum.CommonStatusEnum.NORMAL',
    });
    const enumTarget = enumPage.records.find(
      (item) => item.messageKey === 'enum.CommonStatusEnum.NORMAL',
    );
    expect(enumTarget?.id).toBeTruthy();
    const enumMsgId = String(enumTarget!.id);
    const originalEnumVal = enumTarget?.effectiveValue || 'Normal';
    registerCleanup(async () => {
      await superI18n.updateMessage(enumMsgId, { messageValue: originalEnumVal, status: 0 }).catch(() => {});
      await superI18n.refreshCache('en-US').catch(() => {});
    });

    const superDictClient = new DictConfigAuditApiClient(superApi);
    await superI18n.updateMessage(enumMsgId, { messageValue: 'Active_E2E', status: 0 });
    await expect
      .poll(
        async () => {
          const items = await superApi.call<Array<{ code: string | number; label: string }>>(
            'GET',
            '/admin/system/enums/commonStatus',
            { headers: { 'X-Locale': 'en-US' } },
          );
          return items.find((opt) => String(opt.code) === '0')?.label ?? '';
        },
        { timeout: 10_000, intervals: [200, 500, 1000], message: '等待静态枚举热刷新为 Active_E2E' },
      )
      .toBe('Active_E2E');
    await superI18n.updateMessage(enumMsgId, { messageValue: originalEnumVal, status: 0 });
    const restoredEnums = superDictClient.withAuth(superLogin.tokenValue, '0');
    await expect
      .poll(
        async () => {
          const items = await restoredEnums.withAuth(superLogin.tokenValue, '0').getEnumByName('commonStatus');
          return items.find((opt) => String(opt.code) === '0')?.label ?? '';
        },
        { timeout: 10_000, intervals: [200, 500, 1000], message: '等待静态枚举恢复为原值' },
      )
      .toBe(originalEnumVal);

    // ==================== 阶段 4：租户覆写、超管观察态即时可见、物理删除还原与二次覆写零碰撞 ====================
    const tenantOverrideVal1 = `AcmePortal_${suffix}`;
    const tenantOverrideVal2 = `AcmePortalV2_${suffix}`;
    const overrideIdsToCleanup: string[] = [];
    registerCleanup(async () => {
      if (overrideIdsToCleanup.length > 0) {
        await tBI18n.deleteMessages(overrideIdsToCleanup).catch(() => {});
      }
    });

    const overrideId1 = await tBI18n.upsertMessage({
      localeCode: 'en-US',
      category: 'UI',
      messageKey: 'ui.login.title',
      messageValue: tenantOverrideVal1,
    });
    overrideIdsToCleanup.push(overrideId1);

    const tBBundle1 = await tBI18n.getPublicBundle({ lang: 'en-US' });
    expect(String(tBBundle1.data?.tenantId)).toBe(tenantB.tenantId);
    expect(tBBundle1.data?.messages['ui.login.title']).toBe(tenantOverrideVal1);

    // 平台超管观察态立即看到租户 B 覆写，但禁止在观察态篡改平台基线 64500 (125012)
    const obsBundle = await obsSuperI18n.getPublicBundle({ lang: 'en-US' });
    expect(String(obsBundle.data?.tenantId)).toBe(tenantB.tenantId);
    expect(obsBundle.data?.messages['ui.login.title']).toBe(tenantOverrideVal1);
    await obsSuperI18n.createMessageExpectError(
      {
        localeCode: 'en-US',
        category: 'UI',
        messageKey: 'ui.login.subtitle',
        messageValue: 'Blocked Obs',
      },
      [EXT_I18N_CODES.PLATFORM_MESSAGE_PROTECTED],
    );

    // 匿名未认证仍读平台基线
    const stillBaselineBundle = await anonI18n.getPublicBundle({ lang: 'en-US' });
    expect(stillBaselineBundle.data?.messages['ui.login.title']).toBe('Sign In');

    // 物理删除还原基线 -> DB 零行残留 -> 立刻复插同键无唯一键冲突
    await tBI18n.deleteMessages([overrideId1]);
    overrideIdsToCleanup.length = 0;
    const deletedCnt = await db.queryOne<{ cnt: number }>(
      "SELECT COUNT(*) AS cnt FROM ext_i18n_message WHERE tenant_id = ? AND locale_code = 'en-US' AND message_key = 'ui.login.title'",
      [tenantB.tenantId],
    );
    expect(Number(deletedCnt?.cnt ?? -1), '还原基线后必须物理删除租户覆写行').toBe(0);
    const restoredTenantBundle = await tBI18n.getPublicBundle({ lang: 'en-US' });
    expect(restoredTenantBundle.data?.messages['ui.login.title']).toBe('Sign In');

    const overrideId2 = await tBI18n.upsertMessage({
      localeCode: 'en-US',
      category: 'UI',
      messageKey: 'ui.login.title',
      messageValue: tenantOverrideVal2,
    });
    overrideIdsToCleanup.push(overrideId2);
    expect((await tBI18n.getPublicBundle({ lang: 'en-US' })).data?.messages['ui.login.title']).toBe(
      tenantOverrideVal2,
    );
    await tBI18n.deleteMessages([overrideId2]);
    overrideIdsToCleanup.length = 0;

    // ==================== 阶段 5：JSON 安全拦截 & Excel feedbackToken 原子回滚与跨人 403 ====================
    const rollbackJsonKey = `ui.e2e.rollback_${suffix}`;
    const badJsonImport = await tBI18n.importJsonPayload({
      localeCode: 'en-US',
      category: 'UI',
      conflictStrategy: 'OVERWRITE',
      rawJson: buildPrototypePollutionAndNonStringJsonString(rollbackJsonKey),
    });
    expect(badJsonImport.successCount).toBe(0);
    expect(badJsonImport.failCount).toBeGreaterThanOrEqual(2);
    expect(badJsonImport.errors.length).toBeGreaterThanOrEqual(2);
    const jsonRollbackRow = await db.queryOne<{ cnt: number }>(
      "SELECT COUNT(*) AS cnt FROM ext_i18n_message WHERE tenant_id = ? AND message_key = 'ui.goodProbe'",
      [tenantB.tenantId],
    );
    expect(Number(jsonRollbackRow?.cnt ?? -1), '混合非法 JSON 时整批必须 0 入库').toBe(0);

    await tBI18n.importJsonPayloadExpectError(
      {
        localeCode: 'en-US',
        category: 'UI',
        conflictStrategy: 'OVERWRITE',
        rawJson: buildOverDepthJsonString(11, 'tooDeep', 'Blocked'),
      },
      [EXT_I18N_CODES.IMPORT_LIMIT_EXCEEDED],
    );

    const validJsonKey = `ui.e2e.jsonok.${suffix}`;
    const validJsonImport = await tBI18n.importJsonPayload({
      localeCode: 'en-US',
      category: 'UI',
      conflictStrategy: 'OVERWRITE',
      payload: { [validJsonKey]: 'Valid Json Import' },
    });
    expect(validJsonImport.successCount).toBe(1);
    expect(validJsonImport.createdCount).toBe(1);
    registerCleanup(async () => {
      const rows = await db.queryAll<{ id: string }>(
        'SELECT id FROM ext_i18n_message WHERE tenant_id = ? AND message_key = ?',
        [tenantB.tenantId, validJsonKey],
      );
      if (rows.length > 0) {
        await tBI18n.deleteMessages(rows.map((r) => String(r.id))).catch(() => {});
      }
    });

    const jsonFlatResp = await tBI18n.exportJsonRaw({
      localeCode: 'en-US',
      category: 'UI',
      format: 'FLAT',
      scope: 'OVERRIDE_ONLY',
    });
    expect(jsonFlatResp.status()).toBe(200);
    const exportedFlatObj = JSON.parse((await jsonFlatResp.body()).toString('utf8')) as Record<
      string,
      string
    >;
    expect(exportedFlatObj[validJsonKey]).toBe('Valid Json Import');

    const excelGoodKey = `ui.e2e.excelRollback_${suffix}`;
    const badExcelBuf = buildI18nExcelFixtureBuffer([
      {
        localeCode: 'en-US',
        category: 'UI',
        messageKey: excelGoodKey,
        baselineValue: '回滚检测',
        messageValue: 'Should Not Commit',
      },
      {
        localeCode: 'en-US',
        category: 'UI',
        messageKey: '__proto__.polluteExcel',
        messageValue: 'Evil',
      },
    ]);
    const badExcelRes = await tBI18n.importExcel(
      { fileName: 'i18n_bad_mixed.xlsx', buffer: badExcelBuf },
      { defaultLocale: 'en-US', conflictStrategy: 'OVERWRITE' },
    );
    expect(badExcelRes.successCount).toBe(0);
    expect(badExcelRes.failCount).toBeGreaterThanOrEqual(1);
    expect(badExcelRes.feedbackToken).toBeTruthy();

    const excelRollbackRow = await db.queryOne<{ cnt: number }>(
      'SELECT COUNT(*) AS cnt FROM ext_i18n_message WHERE tenant_id = ? AND message_key = ?',
      [tenantB.tenantId, excelGoodKey],
    );
    expect(Number(excelRollbackRow?.cnt ?? -1), 'Excel 任意行校验失败必须整批 0 入库').toBe(0);

    // 本人下载标红批注工作簿成功；跨人/超管越权下载同一 feedbackToken 必须返 403
    const ownFeedbackResp = await tBI18n.downloadFeedbackRaw(badExcelRes.feedbackToken!);
    expect(ownFeedbackResp.status()).toBe(200);
    const feedbackWorkbook = parseXlsxBuffer(Buffer.from(await ownFeedbackResp.body()));
    expect(feedbackWorkbook.sheets.length).toBeGreaterThanOrEqual(1);

    const stolenFeedbackResp = await superI18n.downloadFeedbackRaw(badExcelRes.feedbackToken!);
    expect(stolenFeedbackResp.status(), '跨人越权下载 feedbackToken 必须返回 403').toBe(403);

    // 验证 MISSING_TEMPLATE 导出表头契约 1:1 对齐 7 列
    const missingExportResp = await superI18n.exportExcelRaw({
      targetLocale: 'en-US',
      baseLocale: 'zh-CN',
      mode: 'MISSING_TEMPLATE',
    });
    expect(missingExportResp.status()).toBe(200);
    const missingWb = parseXlsxBuffer(Buffer.from(await missingExportResp.body()));
    expect(missingWb.sheets[0]?.rows[0]).toEqual([...EXT_I18N_EXCEL_HEADERS]);

    // ==================== 阶段 6：双轨 UI 闭环（登录前切英文错密、热增 ja-JP 组件库平滑回退与行内补译、零 load 重载热切） ====================
    let loadCount = 0;
    const onFrameLoad = (): void => {
      loadCount += 1;
    };
    page.on('load', onFrameLoad);
    try {
      await openLoginPageWithI18nSlot(page);
      loadCount = 0;
      await page.evaluate(() => {
        (window as unknown as Record<string, string>).__e2eNoReloadMarker = 'ALIVE_LOGIN';
      });

      // 场景 1 & 11：登录页右上角切换到 en-US（零 page reload），提交错误密码展示英文文案
      await switchLocaleThroughUi(page, 'en-US');
      expect(loadCount, `${targetVariant} 登录页切语严禁触发浏览器 load 整页刷新`).toBe(0);
      expect(
        await page.evaluate(() => (window as unknown as Record<string, string>).__e2eNoReloadMarker),
      ).toBe('ALIVE_LOGIN');

      const loginAlertText = await submitLoginExpectErrorAlert(page, {
        tenantCode: '000000',
        username: e2eConfig.adminUsername,
        password: 'WrongUiI18nPassword@1',
      });
      expect(loginAlertText).toContain('Invalid username or password');

      // 保留 en-US 态登录进入工作台
      await loginPreservingLocaleThroughUi(page, targetVariant, {
        tenantCode: '000000',
        username: e2eConfig.adminUsername,
        password: e2eConfig.adminPassword,
      });

      // 重新锚定工作台原地无刷新守卫
      loadCount = 0;
      await page.evaluate(() => {
        (window as unknown as Record<string, string>).__e2eNoReloadMarker = 'ALIVE_WORKSPACE';
      });

      // 场景 6：切换至刚热增且无对应 UI 词条包 & 无组件库本地语言包的 ja-JP，必须平滑回退零崩溃
      await switchLocaleThroughUi(page, 'ja-JP');
      expect(loadCount, `${targetVariant} 工作台切换 ja-JP 不得整页刷新`).toBe(0);

      // 切回 en-US，进入 64000 多语言管理界面并执行「仅看缺失」筛选 + 行内补译 ui.i18n.page.title
      await switchLocaleThroughUi(page, 'en-US');
      await openExtI18nPage(page, targetVariant);
      await expect(page.getByTestId('i18n-lang-table').getByText('ja-JP').first()).toBeVisible({
        timeout: 10_000,
      });

      const jaPageTitleTranslation = `多言語管理_${suffix}`;
      await verifyMissingFilterAndInlineFillUi(page, targetVariant, {
        targetLocale: 'ja-JP',
        messageKey: 'ui.i18n.page.title',
        translationValue: jaPageTitleTranslation,
      });
      const jaCreatedRow = await db.queryOne<{ id: string }>(
        "SELECT id FROM ext_i18n_message WHERE tenant_id = 0 AND locale_code = 'ja-JP' AND message_key = 'ui.i18n.page.title'",
      );
      if (jaCreatedRow?.id && !preExistingJa) {
        jaMessageIdsToCleanup.push(String(jaCreatedRow.id));
      }

      // 场景 11：原地热切 ja-JP -> zh-CN -> ja-JP（VBen 切换语种绝不抹除远端动态词条），全程 loadCount === 0
      await switchLocaleThroughUi(page, 'ja-JP');
      await expect(page.getByRole('heading', { name: jaPageTitleTranslation }).first()).toBeVisible({
        timeout: 10_000,
      });
      await switchLocaleThroughUi(page, 'zh-CN');
      await switchLocaleThroughUi(page, 'ja-JP');
      await expect(
        page.getByRole('heading', { name: jaPageTitleTranslation }).first(),
        `${targetVariant} 切换语言往返后不得抹除已补译的动态远端词条`,
      ).toBeVisible({ timeout: 10_000 });

      expect(loadCount, `${targetVariant} 全程多语种原地热切换不得触发浏览器 load 重载`).toBe(0);
      expect(
        await page.evaluate(() => (window as unknown as Record<string, string>).__e2eNoReloadMarker),
      ).toBe('ALIVE_WORKSPACE');

      // 测后复位至简体中文
      await switchLocaleThroughUi(page, 'zh-CN');
    } finally {
      page.off('load', onFrameLoad);
    }
  });
});
