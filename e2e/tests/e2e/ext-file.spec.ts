import { expect, request as playwrightRequest } from '@playwright/test';
import { SolidApiClient } from '../../src/clients/api-client';
import {
  assertCloudInternalShellsReady,
  callThroughGatewayAndVerifyHeaders,
} from '../../src/clients/cloud-probe-client';
import { ExtFileApiClient, type ExtFileVO } from '../../src/clients/ext-file-api-client';
import { RbacApiClient } from '../../src/clients/rbac-api-client';
import { TenantGovernanceApi } from '../../src/clients/tenant-api-client';
import { assertSameTokenRejected } from '../../src/core/cloud-parity-rules';
import {
  assertAdminProfileExtFileOn,
  assertExtFileAccessUrlContract,
  assertExtFileLedgerRecord,
  assertMenuTreeExcludesExtFile,
  assertMenuTreeHasExtFile,
  buildLargeTextBytes,
  buildOversizedAvatarPngBytes,
  buildSpoofedPayloadBytes,
  buildTextWithXssPayload,
  buildValidPngBytes,
} from '../../src/core/ext-file-rules';
import { test } from '../../src/fixtures/test-fixtures';
import { preflightTenantMode } from '../../src/pages/tenant-actions';
import {
  batchDeleteThroughUi,
  filterExtFileByNameThroughUi,
  loginExtThroughUi,
  openExtFilePageThroughUi,
  uploadFileThroughUi,
  verifyCopyUrlAndToastThroughUi,
  verifyOversizedAvatarBlockedThroughUi,
  verifyPreviewThroughUi,
} from '../../src/pages/ext-file-actions';

/**
 * 工单 #142 `ext-file` 双端双态全栈 E2E 黑盒验收（`@ext-file`）：
 * 1. 验证未购套餐租户菜单不可见且直访 `/admin/ext/file/**` 返回 403，授权后自动显现、回收后隐藏且 DB 种子无损；
 * 2. 验证全局附件放宽至 500MB 时，个人中心头像 `<=2MB` 与仅允许图片类型的独立防线仍严格返回 `100004`；
 * 3. 验证 `SERVER_PROXY` 单片/多片及就绪态 `AUTO`/S3 预签名直传、8KB 魔数拦截与 zero-residue 清理、
 *    `PRIVATE`/`PUBLIC` 访问链接、安全图片/XSS 转义纯文本预览、剪贴板提示文案与批量删除异步清理；
 * 4. 在 Cloud 模式下额外校验网关路由透传与 `SA-SAME-TOKEN` 零信任直击拦截。
 *
 * @author Ateng
 * @since 2026-12-04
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

const EXT_FILE_MENU_IDS = ['51000', '51001', '51002', '51003', '51004'];

test.describe('ext-file 全栈黑盒验收闭环 @ext-file', () => {
  test('租户套餐门控、2MB头像守卫、三态上传安全闸、安全预览、批量清理与Cloud穿透防护', async ({
    page,
    e2eConfig,
    targetVariant,
    api,
    db,
    redis,
    registerCleanup,
  }) => {
    test.setTimeout(process.env.E2E_EXT_FILE_PRESIGNED_MULTIPART === 'true' ? 360_000 : 240_000);
    await preflightTenantMode(api, true);

    const reqCtx = await playwrightRequest.newContext();
    registerCleanup(async () => reqCtx.dispose());

    // 1. 平台超管登录校验 ext-file 已在后端开启，并在 Cloud 模式下核验网关路由与 SA-SAME-TOKEN 防护
    const superLogin = await api.login({
      tenantCode: '000000',
      username: e2eConfig.adminUsername,
      password: e2eConfig.adminPassword,
    });
    const superAdminApi = api.withAuth(superLogin.tokenValue, '0');
    registerCleanup(async () => {
      try {
        await superAdminApi.logout();
      } catch {
        // 清理阶段容错忽略
      }
    });

    const [superInfo, superRoutes] = await Promise.all([
      superAdminApi.getAuthInfo(),
      superAdminApi.getAuthRoutes(),
    ]);
    assertAdminProfileExtFileOn(superInfo, '平台超管开启态 /admin/auth/info');
    assertMenuTreeHasExtFile(superRoutes, '平台超管开启态 /admin/auth/routes');

    const dbMenus = await db.queryAll<{ id: string | number }>(
      'SELECT id FROM sys_menu WHERE id BETWEEN 51000 AND 51004 AND deleted = 0 ORDER BY id',
    );
    expect(dbMenus, 'ext-file 启用后 sys_menu 应持久化 51000~51004 确定性菜单').toHaveLength(5);

    if (e2eConfig.serverMode === 'cloud') {
      await assertCloudInternalShellsReady(
        reqCtx,
        e2eConfig.cloudAuthUrl,
        e2eConfig.cloudSystemUrl,
      );
      await callThroughGatewayAndVerifyHeaders(superAdminApi, 'GET', '/admin/ext/file/page', {
        params: { current: 1, size: 5 },
      });

      const directResp = await reqCtx.fetch(
        `${e2eConfig.cloudSystemUrl.replace(/\/+$/, '')}/admin/ext/file/page`,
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
        '直连 cloud-system /admin/ext/file/page (无 SA-SAME-TOKEN)',
      );
    }

    // 2. 创建未购买 ext-file 套餐的隔离租户与管理员，验证菜单隐藏、403 阻断与动态授权生效
    const tenantApi = new TenantGovernanceApi(superAdminApi);
    const suffix = `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
    const pkgName = `e2e_file_pkg_${suffix}`;
    const tenantCode = `e2e_ft_${suffix}`;
    const tenantName = `e2e_文件测试租户_${suffix}`;
    const tenantAdminUsername = `e2e_ftadm_${suffix}`;
    const tenantAdminPassword = `ExtFile#${Date.now().toString(36).slice(-4)}Az`;

    const createdFileIds: string[] = [];
    let packageDeleted = false;
    let tenantDeleted = false;

    const packageId = await tenantApi.createTestPackage({
      packageName: pkgName,
      menuIds: BASE_TENANT_PACKAGE_MENU_IDS,
    });
    registerCleanup(async () => {
      if (!packageDeleted) {
        await tenantApi.deletePackages([packageId]);
      }
    });

    const createdTenant = await tenantApi.createTestTenant({
      tenantCode,
      tenantName,
      packageId,
      accountCount: 5,
      status: 0,
      adminUsername: tenantAdminUsername,
      adminPassword: tenantAdminPassword,
    });
    const tenantId = createdTenant.tenantId;
    registerCleanup(async () => {
      if (createdFileIds.length > 0) {
        try {
          const cleanupLogin = await api.login({
            tenantCode,
            username: tenantAdminUsername,
            password: tenantAdminPassword,
          });
          const cleanupExtApi = new ExtFileApiClient(
            api.withAuth(cleanupLogin.tokenValue, tenantId),
            reqCtx,
            e2eConfig.apiBaseUrl,
          );
          await cleanupExtApi.deleteFiles(createdFileIds);
          await api.withAuth(cleanupLogin.tokenValue, tenantId).logout().catch(() => {});
        } catch {
          // 测试文件若已在用例内删除则容错忽略
        }
      }
      if (!tenantDeleted) {
        await tenantApi.deleteTestTenants([tenantId], [tenantCode]);
      }
    });

    // 2.1 未购 ext-file 套餐前 UI 登录：菜单不可见、直访 403
    await loginExtThroughUi(
      page,
      targetVariant,
      { tenantCode, username: tenantAdminUsername, password: tenantAdminPassword },
      { expectExtFileOn: false, expectExtFileMenu: false },
    );
    await expect(page.getByRole('menuitem', { name: '文件管理', exact: true })).toBeHidden();

    const tenantCtx = await playwrightRequest.newContext();
    registerCleanup(async () => tenantCtx.dispose());
    const rawTenantClient = new SolidApiClient(tenantCtx, e2eConfig.apiBaseUrl);
    const tenantLoginNoPerm = await rawTenantClient.login({
      tenantCode,
      username: tenantAdminUsername,
      password: tenantAdminPassword,
    });
    const tenantApiNoPerm = rawTenantClient.withAuth(tenantLoginNoPerm.tokenValue, tenantId);
    const extApiNoPerm = new ExtFileApiClient(tenantApiNoPerm, tenantCtx, e2eConfig.apiBaseUrl);
    const forbiddenProbe = await extApiNoPerm.probePageAccess();
    expect(
      forbiddenProbe.status === 403 || forbiddenProbe.code === 403,
      `未购套餐租户直访 /admin/ext/file/page 应返回 403，实际: ${JSON.stringify(forbiddenProbe)}`,
    ).toBe(true);
    await tenantApiNoPerm.logout().catch(() => {});

    // 2.2 给套餐动态追加 ext-file 菜单 (51000~51004) 并同步授予该租户 tenant_admin 角色后，重新登录验证菜单出现且数据库绑定落盘
    await tenantApi.updateTestPackage({
      id: packageId,
      packageName: pkgName,
      menuIds: [...BASE_TENANT_PACKAGE_MENU_IDS, ...EXT_FILE_MENU_IDS],
    });
    const pkgGrantCount = await db.queryOne<{ cnt: number | string }>(
      'SELECT COUNT(*) AS cnt FROM sys_tenant_package_menu WHERE package_id = ? AND menu_id BETWEEN 51000 AND 51004',
      [packageId],
    );
    expect(Number(pkgGrantCount?.cnt ?? 0)).toBe(5);

    const superInTenantApi = api.withAuth(superLogin.tokenValue, tenantId);
    const tenantRbac = new RbacApiClient(superInTenantApi);
    const tenantRolePage = await tenantRbac.pageRoles({ roleKey: 'tenant_admin' });
    const tenantAdminRole = tenantRolePage.records.find((r) => r.roleKey === 'tenant_admin');
    expect(tenantAdminRole, `租户 ${tenantId} 缺少 tenant_admin 角色`).toBeDefined();
    await superInTenantApi.call<void>('PUT', '/admin/system/role', {
      data: {
        id: tenantAdminRole!.id,
        roleName: tenantAdminRole!.roleName,
        roleKey: tenantAdminRole!.roleKey,
        sort: tenantAdminRole!.sort ?? 1,
        status: tenantAdminRole!.status ?? 0,
        menuCheckStrictly: true,
        menuIds: [...BASE_TENANT_PACKAGE_MENU_IDS, ...EXT_FILE_MENU_IDS],
      },
    });

    // UI 注销重登刷新租户扩展权与动态路由
    await page.evaluate(() => localStorage.clear());
    const tenantUiLogin = await loginExtThroughUi(
      page,
      targetVariant,
      { tenantCode, username: tenantAdminUsername, password: tenantAdminPassword },
      { expectExtFileOn: true, expectExtFileMenu: true },
    );
    await openExtFilePageThroughUi(page, { expectInitialFetch: true });

    // 3. 验证测试租户下个人头像 `<=2MB` 与仅允许图片类型的独立守卫在 `ext=on` 后依然严格生效
    const tenantLoginWithPerm = await rawTenantClient.login({
      tenantCode,
      username: tenantAdminUsername,
      password: tenantAdminPassword,
    });
    const tenantApiWithPerm = rawTenantClient.withAuth(tenantLoginWithPerm.tokenValue, tenantId);
    const extApi = new ExtFileApiClient(tenantApiWithPerm, tenantCtx, e2eConfig.apiBaseUrl);

    const oversizedAvatar = buildOversizedAvatarPngBytes();
    const oversizedApiRes = await extApi.uploadProfileAvatarRaw(
      `e2e_big_avatar_${suffix}.png`,
      'image/png',
      oversizedAvatar,
      { token: tenantLoginWithPerm.tokenValue, tenantId },
    );
    expect(oversizedApiRes.envelope.code).toBe(100004);

    const fakeImageAvatarRes = await extApi.uploadProfileAvatarRaw(
      `e2e_fake_avatar_${suffix}.png`,
      'image/png',
      buildSpoofedPayloadBytes('html'),
      { token: tenantLoginWithPerm.tokenValue, tenantId },
    );
    expect(fakeImageAvatarRes.envelope.code).toBe(100004);

    await verifyOversizedAvatarBlockedThroughUi(page, targetVariant, oversizedAvatar);

    // 回到文件管理页进行文件链路全验收
    await openExtFilePageThroughUi(page);

    // 4. 探测当前后端激活的传输模式 (SERVER_PROXY vs AUTO/S3 PRESIGNED_SINGLE) 与公开直链基址
    const probeFileName = `e2e_mode_probe_${suffix}.png`;
    const modeProbeInit = await extApi.initUpload({
      originalName: probeFileName,
      fileSize: 67,
      contentType: 'image/png',
      accessLevel: 'PRIVATE',
    });
    await extApi.abortUpload(modeProbeInit.uploadToken);
    const uploadMode = modeProbeInit.uploadMode;
    const expectedPublicBaseUrl = (process.env.E2E_EXT_FILE_PUBLIC_BASE_URL ?? '').trim();

    // 5. 上传、魔数安全闸、预览、访问链接与批量清理闭环验收
    const uiFilesToBatchDelete: ExtFileVO[] = [];
    const presignedUrlsBeforeDelete: string[] = [];
    const remainingPresignedUrlsBeforeDelete: string[] = [];

    // 5.1 伪造魔数拦截与 zero-residue 验证：
    // SERVER_PROXY 单片在代理流写入 StorageGuard 时即阻断(40010)；S3 直传在 confirm 8KB 嗅探时阻断(110002)
    const spoofExeName = `e2e_spoof_pe_${suffix}.jpg`;
    const spoofInit = await extApi.initUpload({
      originalName: spoofExeName,
      fileSize: buildSpoofedPayloadBytes('exe').byteLength,
      contentType: 'image/jpeg',
      accessLevel: 'PRIVATE',
    });
    const spoofBytes = buildSpoofedPayloadBytes('exe');
    if (spoofInit.uploadMode === 'SERVER_PROXY') {
      const proxyRes = await extApi.uploadProxyPartRaw(spoofInit.uploadToken, 1, spoofBytes, {
        token: tenantLoginWithPerm.tokenValue,
        tenantId,
      });
      if (proxyRes.envelope.code !== 200) {
        expect([40010, 110002]).toContain(proxyRes.envelope.code);
        await extApi.abortUpload(spoofInit.uploadToken);
      } else {
        const spoofConfirmErr = await extApi.confirmUploadExpectBizError(spoofInit.uploadToken, [
          110002,
        ]);
        expect(spoofConfirmErr.code).toBe(110002);
      }
    } else if (spoofInit.uploadMode === 'PRESIGNED_SINGLE' && spoofInit.uploadUrl) {
      await extApi.uploadPresignedPut(
        spoofInit.uploadUrl,
        spoofBytes,
        spoofInit.uploadHeaders,
      );
      const spoofConfirmErr = await extApi.confirmUploadExpectBizError(spoofInit.uploadToken, [
        110002,
      ]);
      expect(spoofConfirmErr.code).toBe(110002);
    }

    const spoofDbRows = await db.queryAll(
      'SELECT id FROM ext_file WHERE tenant_id = ? AND original_name = ? AND deleted = 0',
      [tenantId, spoofExeName],
    );
    expect(spoofDbRows, '伪装可执行头被拒绝后不应残留 ext_file 台账').toHaveLength(0);
    const leakedSessionKeys = await redis.scanKeys(`*${spoofInit.uploadToken}*`, 50, false);
    expect(leakedSessionKeys, 'confirm 拦截失败后上传会话键应已被清除').toHaveLength(0);

    // 5.2 按当前后端模式执行完整上传 + UI 安全预览 + 复制提示 + 魔数 UI 拦截
    const privateImgName = `e2e_ui_${suffix}_priv.png`;
    const publicTextName = `e2e_ui_${suffix}_pub.txt`;
    const publicXssMarker = `marker_${suffix}`;
    const publicTextBytes = Buffer.from(buildTextWithXssPayload(publicXssMarker), 'utf8');

    let browserDirectUploadSupported = uploadMode === 'SERVER_PROXY';
    if (uploadMode !== 'SERVER_PROXY') {
      // 探测远端对象存储是否对当前本地前端 Origin 开放 CORS（未开放时不强迫浏览器跨域 PUT，改由 API 跑通 S3 预签名直传并在 UI 验收回显/预览/复制/删除）
      const corsProbeInit = await extApi.initUpload({
        originalName: `e2e_cors_probe_${suffix}.png`,
        fileSize: 67,
        contentType: 'image/png',
      });
      if (corsProbeInit.uploadUrl) {
        try {
          const origin = new URL(page.url()).origin;
          const corsResp = await tenantCtx.fetch(corsProbeInit.uploadUrl, {
            method: 'OPTIONS',
            headers: {
              Origin: origin,
              'Access-Control-Request-Method': 'PUT',
            },
            timeout: 5_000,
          });
          const allowOrigin = corsResp.headers()['access-control-allow-origin'] ?? '';
          browserDirectUploadSupported = allowOrigin === '*' || allowOrigin === origin;
        } catch {
          browserDirectUploadSupported = false;
        }
      }
      await extApi.abortUpload(corsProbeInit.uploadToken).catch(() => {});
    }

    if (browserDirectUploadSupported) {
      // UI 拦截伪装 HTML 改名 .png（SERVER_PROXY 代理层 40010 或 confirm 8KB 嗅探 110002）
      await uploadFileThroughUi(page, targetVariant, {
        fileName: `e2e_ui_spoof_${suffix}.png`,
        mimeType: 'image/png',
        bytes: buildSpoofedPayloadBytes('html'),
        accessLevel: 'PRIVATE',
        expectRejectedCodes: [40010, 110002],
      });
      const uiSpoofDbCount = await db.queryOne<{ cnt: number | string }>(
        'SELECT COUNT(*) AS cnt FROM ext_file WHERE tenant_id = ? AND original_name = ? AND deleted = 0',
        [tenantId, `e2e_ui_spoof_${suffix}.png`],
      );
      expect(Number(uiSpoofDbCount?.cnt ?? 0)).toBe(0);

      // UI 上传 PRIVATE PNG & PUBLIC XSS 纯文本
      const privRes = await uploadFileThroughUi(page, targetVariant, {
        fileName: privateImgName,
        mimeType: 'image/png',
        bytes: buildValidPngBytes(),
        accessLevel: 'PRIVATE',
        bizType: 'e2e_avatar_alt',
        remark: 'UI私有图片验证',
      });
      const privFile = privRes.file!;
      createdFileIds.push(privFile.id);
      uiFilesToBatchDelete.push(privFile);

      const pubRes = await uploadFileThroughUi(page, targetVariant, {
        fileName: publicTextName,
        mimeType: 'text/plain',
        bytes: publicTextBytes,
        accessLevel: 'PUBLIC',
        bizType: 'e2e_notice',
        remark: 'UI公开纯文本XSS验证',
      });
      const pubFile = pubRes.file!;
      createdFileIds.push(pubFile.id);
      uiFilesToBatchDelete.push(pubFile);
    } else {
      // S3 PRESIGNED_SINGLE 直传闭环
      const privUploaded = await extApi.uploadFileComplete({
        fileName: privateImgName,
        contentType: 'image/png',
        bytes: buildValidPngBytes(),
        accessLevel: 'PRIVATE',
        bizType: 'e2e_presigned',
        auth: { token: tenantLoginWithPerm.tokenValue, tenantId },
      });
      expect(privUploaded.init.uploadMode).toBe('PRESIGNED_SINGLE');
      createdFileIds.push(privUploaded.file.id);
      uiFilesToBatchDelete.push(privUploaded.file);

      const pubUploaded = await extApi.uploadFileComplete({
        fileName: publicTextName,
        contentType: 'text/plain',
        bytes: publicTextBytes,
        accessLevel: 'PUBLIC',
        bizType: 'e2e_presigned',
        auth: { token: tenantLoginWithPerm.tokenValue, tenantId },
      });
      expect(pubUploaded.init.uploadMode).toBe('PRESIGNED_SINGLE');
      createdFileIds.push(pubUploaded.file.id);
      uiFilesToBatchDelete.push(pubUploaded.file);
    }

    // 5.3 SERVER_PROXY 模式下追加 >5MB 多片并发代理上传闭环（验证 totalParts = 2 与大文件入库）；
    // 开启 E2E_EXT_FILE_PRESIGNED_MULTIPART=true 且为 S3 AUTO 模式时追加 >=20MB 分片预签名直传闭环（totalParts = 5）
    if (uploadMode === 'SERVER_PROXY') {
      const multipartSize = 5 * 1024 * 1024 + 2048;
      const multipartName = `e2e_multipart_${suffix}.txt`;
      const multipartRes = await extApi.uploadFileComplete({
        fileName: multipartName,
        contentType: 'text/plain',
        bytes: buildLargeTextBytes(multipartSize, `multipart_${suffix}`),
        accessLevel: 'PRIVATE',
        bizType: 'e2e_multipart',
        auth: { token: tenantLoginWithPerm.tokenValue, tenantId },
      });
      expect(multipartRes.init.uploadMode).toBe('SERVER_PROXY');
      expect(multipartRes.init.totalParts).toBe(2);
      expect(Number(multipartRes.file.fileSize)).toBe(multipartSize);
      createdFileIds.push(multipartRes.file.id);
      assertExtFileLedgerRecord(multipartRes.file, {
        tenantId,
        accessLevel: 'PRIVATE',
        fileExt: 'txt',
      });
    } else if (process.env.E2E_EXT_FILE_PRESIGNED_MULTIPART === 'true') {
      const multipartSize = 20 * 1024 * 1024 + 2048;
      const multipartName = `e2e_presigned_mp_${suffix}.txt`;
      const multipartRes = await extApi.uploadFileComplete({
        fileName: multipartName,
        contentType: 'text/plain',
        bytes: buildLargeTextBytes(multipartSize, `presigned_mp_${suffix}`),
        accessLevel: 'PRIVATE',
        bizType: 'e2e_presigned_multipart',
        auth: { token: tenantLoginWithPerm.tokenValue, tenantId },
      });
      expect(multipartRes.init.uploadMode).toBe('PRESIGNED_MULTIPART');
      expect(multipartRes.init.totalParts).toBe(5);
      expect(multipartRes.init.partUrls ?? []).toHaveLength(5);
      expect(Number(multipartRes.file.fileSize)).toBe(multipartSize);
      createdFileIds.push(multipartRes.file.id);
      assertExtFileLedgerRecord(multipartRes.file, {
        tenantId,
        accessLevel: 'PRIVATE',
        fileExt: 'txt',
      });
      const mpAccessUrl = await extApi.getAccessUrl(multipartRes.file.id, 'attachment');
      assertExtFileAccessUrlContract(mpAccessUrl, { accessLevel: 'PRIVATE' });
      const mpGetResp = await tenantCtx.fetch(mpAccessUrl.url, {
        method: 'GET',
        timeout: 30_000,
      });
      expect(mpGetResp.status(), 'PRESIGNED_MULTIPART 合并后文件应可通过预签名 GET 访问').toBe(200);
      const mpBody = await mpGetResp.body();
      expect(mpBody.byteLength).toBe(multipartSize);
      expect(mpBody.subarray(0, 16).toString('utf8')).toContain('# presigned_mp_');
      remainingPresignedUrlsBeforeDelete.push(mpAccessUrl.url);
    }

    // 5.4 验证不可变台账契约、PRIVATE/PUBLIC 链接契约、UI 复制提示及图片/纯文本原生安全预览
    const [privFile, pubFile] = uiFilesToBatchDelete;
    assertExtFileLedgerRecord(privFile!, { tenantId, accessLevel: 'PRIVATE', fileExt: 'png' });
    assertExtFileLedgerRecord(pubFile!, { tenantId, accessLevel: 'PUBLIC', fileExt: 'txt' });

    const resolveFetchUrl = (rawUrl: string): string => {
      const trimmed = rawUrl.trim();
      if (trimmed.startsWith('/')) {
        return `${e2eConfig.apiBaseUrl.replace(/\/+$/, '')}${trimmed}`;
      }
      return trimmed;
    };

    const privDownloadUrl = await extApi.getAccessUrl(privFile!.id, 'attachment');
    assertExtFileAccessUrlContract(privDownloadUrl, {
      accessLevel: 'PRIVATE',
      storageType: privFile!.storageType,
    });
    const privDownloadResp = await tenantCtx.fetch(resolveFetchUrl(privDownloadUrl.url), {
      timeout: 15_000,
    });
    expect(privDownloadResp.status(), 'PRIVATE 预签名下载链接应真实可读').toBe(200);
    presignedUrlsBeforeDelete.push(resolveFetchUrl(privDownloadUrl.url));

    const pubAccessUrl = await extApi.getAccessUrl(pubFile!.id, 'inline');
    assertExtFileAccessUrlContract(pubAccessUrl, {
      accessLevel: 'PUBLIC',
      expectedPublicBaseUrl,
      storageType: pubFile!.storageType,
    });
    if (pubAccessUrl.urlType === 'PRESIGNED') {
      presignedUrlsBeforeDelete.push(resolveFetchUrl(pubAccessUrl.url));
    }

    await filterExtFileByNameThroughUi(page, privFile!.originalName);
    await verifyCopyUrlAndToastThroughUi(page, targetVariant, privFile!, expectedPublicBaseUrl);
    await verifyPreviewThroughUi(page, targetVariant, privFile!, 'image');

    await filterExtFileByNameThroughUi(page, pubFile!.originalName);
    await verifyCopyUrlAndToastThroughUi(page, targetVariant, pubFile!, expectedPublicBaseUrl);
    await verifyPreviewThroughUi(page, targetVariant, pubFile!, 'text', publicXssMarker);

    // 5.5 通过 UI 检索并批量删除（精准过滤 e2e_ui_${suffix} 同时命中两条记录）
    await filterExtFileByNameThroughUi(page, `e2e_ui_${suffix}`);
    await batchDeleteThroughUi(
      page,
      targetVariant,
      uiFilesToBatchDelete.map((item) => item.originalName),
    );

    const remainingDb = await db.queryOne<{ cnt: number | string }>(
      `SELECT COUNT(*) AS cnt FROM ext_file WHERE tenant_id = ? AND id IN (${uiFilesToBatchDelete.map(() => '?').join(',')}) AND deleted = 0`,
      [tenantId, ...uiFilesToBatchDelete.map((item) => item.id)],
    );
    expect(Number(remainingDb?.cnt ?? 0), '批量删除后数据库逻辑删除标志应生效').toBe(0);

    // 对删前采集的 S3 预签名下载链接轮询，确认底层异步清理已将存储对象移除
    for (const urlBeforeDelete of presignedUrlsBeforeDelete) {
      await expect
        .poll(
          async () => {
            const probeResp = await tenantCtx
              .fetch(urlBeforeDelete, { method: 'GET', timeout: 5_000 })
              .catch(() => null);
            return probeResp ? probeResp.status() : 404;
          },
          { timeout: 15_000, intervals: [500, 1000] },
        )
        .not.toBe(200);
    }

    // 清理尚未在 UI 批量删除中的剩余文件（如 >5MB / >=20MB 多片测试文件），确保在套餐收回 ext:file:delete 权限前完成存储与台账清理
    const batchDeletedIds = new Set(uiFilesToBatchDelete.map((item) => item.id));
    const remainingFileIds = createdFileIds.filter((id) => !batchDeletedIds.has(id));
    if (remainingFileIds.length > 0) {
      await extApi.deleteFiles(remainingFileIds);
      for (const urlBeforeDelete of remainingPresignedUrlsBeforeDelete) {
        await expect
          .poll(
            async () => {
              const probeResp = await tenantCtx
                .fetch(urlBeforeDelete, { method: 'GET', timeout: 5_000 })
                .catch(() => null);
              return probeResp ? probeResp.status() : 404;
            },
            { timeout: 15_000, intervals: [500, 1000] },
          )
          .not.toBe(200);
      }
    }
    createdFileIds.length = 0;

    // 6. 套餐回收验证：取消 51000~51004 授权后菜单隐藏且直访接口回退 403；数据库种子仍完整保留
    await tenantApi.updateTestPackage({
      id: packageId,
      packageName: pkgName,
      menuIds: BASE_TENANT_PACKAGE_MENU_IDS,
    });
    const afterRevokeRoutes = await tenantApiWithPerm.getAuthRoutes();
    assertMenuTreeExcludesExtFile(afterRevokeRoutes, '回收套餐 ext-file 授权后路由');
    const afterRevokeProbe = await extApi.probePageAccess();
    expect(afterRevokeProbe.status === 403 || afterRevokeProbe.code === 403).toBe(true);

    const dbMenusAfterRevoke = await db.queryOne<{ cnt: number | string }>(
      'SELECT COUNT(*) AS cnt FROM sys_menu WHERE id BETWEEN 51000 AND 51004 AND deleted = 0',
    );
    expect(Number(dbMenusAfterRevoke?.cnt ?? 0)).toBe(5);

    // 退出前清理临时租户/套餐
    await tenantApiWithPerm.logout().catch(() => {});
    await tenantApi.deleteTestTenants([tenantId], [tenantCode]);
    tenantDeleted = true;
    await tenantApi.deletePackages([packageId]);
    packageDeleted = true;
    expect(tenantUiLogin.auth.tokenValue).toBeTruthy();
  });
});
