import { createHash } from 'node:crypto';
import { request as playwrightRequest, type Page } from '@playwright/test';
import { SolidApiClient, type AdminLoginResponse, type ResultEnvelope } from '../../src/clients/api-client';
import { assertCloudInternalShellsReady } from '../../src/clients/cloud-probe-client';
import {
  EXT_FILE_DESKTOP_CODES,
  ExtFileApiClient,
} from '../../src/clients/ext-file-api-client';
import { RbacApiClient } from '../../src/clients/rbac-api-client';
import { assertSameTokenRejected } from '../../src/core/cloud-parity-rules';
import { buildLargeTextBytes, buildValidPngBytes } from '../../src/core/ext-file-rules';
import { expect, test } from '../../src/fixtures/test-fixtures';
import {
  fillTestIdInput,
  waitForLoginConfigResponse,
  type AdminWebVariant,
} from '../../src/pages/admin-actions';
import {
  openExtFilePageThroughUi,
  verifyFileShareTabAndRevokeThroughUi,
} from '../../src/pages/ext-file-actions';

/**
 * `ext-file` 桌面端协同增量双态闭环（`@ext-file @desktop-collab`）。
 *
 * 覆盖 Spec 13A 文件快传与受控外链分享全部增量契约：
 * 1. Cloud 零信任直连防护：绕过网关直击 `cloud-system` `/public/ext/file/share/**` 与 `/admin/ext/file/{my,shares}/**` 缺 `SA-SAME-TOKEN` 返 `403`；
 * 2. 个人快传空间 `/admin/ext/file/my/**`（零管理权限员工）：多片上传、断点续传查询 `/upload/session/{token}` 续签绝不延长 `expireAt`、
 *    跨人/跨视角会话隔离（`110004`）及越权访问/删除他人文件拦截（`110016`）；
 * 3. 同作用域 SHA-256 秒传与跨人防 Hash-Oracle 隔离：本人同租户私有文件秒传命中且生成独立 `fileId`/`objectKey`，
 *    同租户另一员工传相同 SHA-256 严禁命中秒传（`instantUploaded=false`）；
 * 4. 双轨管理端 `/ext/file`「外链分享」Tab 脱敏（`extractCode=null` 零明文）与二次确认撤销；
 * 5. 公开两步匿名提取 `/public/ext/file/share/{code}` 与 `/access`：非法分享参数 `110015`、错码 `110013`、
 *    独立短码 5 次错码防爆破锁定 `110014`（锁定期正确码仍被拒）、原子限次扣减 `110012` 与撤销失效 `110011`。
 *
 * @author Ateng
 * @since 2026-12-30
 */

const TEST_PASSWORD = 'E2e@FileDesk2026!';

function sha256Hex(buf: Buffer): string {
  return createHash('sha256').update(buf).digest('hex');
}

async function loginAdminForFileUi(
  page: Page,
  variant: AdminWebVariant,
  creds: { tenantCode?: string; username: string; password: string },
): Promise<AdminLoginResponse> {
  if (page.url() && page.url() !== 'about:blank') {
    await page.evaluate(() => {
      localStorage.clear();
      sessionStorage.clear();
    });
  }
  const loginConfig = await waitForLoginConfigResponse(page, () => page.goto('/login'), false);
  if (loginConfig.captchaEnabled) {
    throw new Error('ext-file-desktop 用例需在 SOLID_AUTH_CAPTCHA_ENABLED=false 下执行');
  }
  if (loginConfig.tenantEnabled && creds.tenantCode) {
    await fillTestIdInput(page, 'login-tenant-input', creds.tenantCode);
  }
  await fillTestIdInput(page, 'login-username-input', creds.username);
  await fillTestIdInput(page, 'login-password-input', creds.password);

  const loginRespPromise = page.waitForResponse(
    (resp) => resp.url().includes('/admin/auth/login') && resp.request().method() === 'POST',
  );
  await page.getByTestId('login-submit-btn').click();
  const loginResp = await loginRespPromise;
  expect(loginResp.status(), `${variant} 登录应返回 HTTP 200`).toBe(200);
  const envelope = (await loginResp.json()) as ResultEnvelope<AdminLoginResponse>;
  expect(envelope.code, `${variant} 登录失败: ${envelope.msg}`).toBe(200);
  await expect(page).toHaveURL(/\/dashboard/, { timeout: 15_000 });
  await expect(page.getByTestId('dashboard-page')).toBeVisible({ timeout: 15_000 });
  return envelope.data;
}

test.describe('ext-file 个人快传、断点续传、SHA-256 秒传与受控外链双态闭环 @ext-file @desktop-collab', () => {
  test('贯通个人快传、不延 TTL 续传、防 Hash-Oracle 秒传、双端外链 Tab 撤销与匿名提取限次锁码', async ({
    page,
    e2eConfig,
    targetVariant,
    registerCleanup,
  }) => {
    test.setTimeout(e2eConfig.serverMode === 'cloud' ? 420_000 : 300_000);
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
    const anonFileApi = new ExtFileApiClient(anonApi, anonCtx, e2eConfig.apiBaseUrl);

    const suffix = `${targetVariant === 'admin-web-vben' ? 'vb' : 'aw'}_${Date.now().toString(36)}`;
    const superLogin = await baseApi.login({
      username: e2eConfig.adminUsername,
      password: e2eConfig.adminPassword,
      tenantCode: '000000',
    });
    const superApi = baseApi.withAuth(superLogin.tokenValue, '0');
    const superFileApi = new ExtFileApiClient(superApi, reqCtx, e2eConfig.apiBaseUrl);
    const rbacApi = new RbacApiClient(superApi);

    // 1. Cloud 零信任直连防护：绕过网关直击 cloud-system 公开与认证文件端点无 SA-SAME-TOKEN 均返 403
    if (e2eConfig.serverMode === 'cloud') {
      await assertCloudInternalShellsReady(
        reqCtx,
        e2eConfig.cloudAuthUrl,
        e2eConfig.cloudSystemUrl,
      );
      const cleanSysUrl = e2eConfig.cloudSystemUrl.replace(/\/+$/, '');
      for (const target of [
        {
          label: '直连 cloud-system /public/ext/file/share/dummy1234567（无 SA-SAME-TOKEN）',
          path: '/public/ext/file/share/dummy1234567',
          headers: undefined as Record<string, string> | undefined,
        },
        {
          label: '直连 cloud-system /admin/ext/file/my/page（携 satoken-admin 但无 SA-SAME-TOKEN）',
          path: '/admin/ext/file/my/page',
          headers: { 'satoken-admin': superLogin.tokenValue, 'X-Tenant-Id': '0' },
        },
        {
          label: '直连 cloud-system /admin/ext/file/shares/page（携 satoken-admin 但无 SA-SAME-TOKEN）',
          path: '/admin/ext/file/shares/page',
          headers: { 'satoken-admin': superLogin.tokenValue, 'X-Tenant-Id': '0' },
        },
      ]) {
        const directResp = await reqCtx.fetch(`${cleanSysUrl}${target.path}`, {
          method: 'GET',
          headers: target.headers,
          timeout: 10_000,
        });
        assertSameTokenRejected(
          {
            status: directResp.status(),
            headers: directResp.headers(),
            bodyText: await directResp.text(),
          },
          target.label,
        );
      }
    }

    // 2. 创建 2 名零后台文件管理权限的普通员工（验证个人空间仅需登录态）
    const depts = await rbacApi.getDeptTree();
    expect(depts.length).toBeGreaterThan(0);
    const rootDeptId = depts[0]!.id;

    const minRoleId = await superApi.createTestRole({
      roleName: `e2e_file_min_${suffix}`,
      roleKey: `e2e_file_min_${suffix}`,
      menuIds: [],
    });
    registerCleanup(async () => {
      await superApi.deleteRoles([minRoleId]).catch(() => {});
    });

    const empAUsername = `e2e_fla_${suffix}`;
    const empBUsername = `e2e_flb_${suffix}`;
    const empAUserId = await superApi.createTestUser({
      username: empAUsername,
      nickname: `快传甲_${suffix}`,
      password: TEST_PASSWORD,
      deptId: rootDeptId,
      roleIds: [minRoleId],
    });
    registerCleanup(async () => {
      await superApi.deleteUsers([empAUserId], [empAUsername]).catch(() => {});
    });

    const empBUserId = await superApi.createTestUser({
      username: empBUsername,
      nickname: `快传乙_${suffix}`,
      password: TEST_PASSWORD,
      deptId: rootDeptId,
      roleIds: [minRoleId],
    });
    registerCleanup(async () => {
      await superApi.deleteUsers([empBUserId], [empBUsername]).catch(() => {});
    });

    const empALogin = await baseApi.login({
      username: empAUsername,
      password: TEST_PASSWORD,
      tenantCode: '000000',
    });
    const empBLogin = await baseApi.login({
      username: empBUsername,
      password: TEST_PASSWORD,
      tenantCode: '000000',
    });
    const empAApi = baseApi.withAuth(empALogin.tokenValue, '0');
    const empBApi = baseApi.withAuth(empBLogin.tokenValue, '0');
    const empAFileApi = new ExtFileApiClient(empAApi, reqCtx, e2eConfig.apiBaseUrl);
    const empBFileApi = new ExtFileApiClient(empBApi, reqCtx, e2eConfig.apiBaseUrl);
    registerCleanup(async () => {
      await empAApi.logout().catch(() => {});
      await empBApi.logout().catch(() => {});
    });

    // 3. 个人空间多片上传 + 断点续传查询（续签绝不延长原 TTL + 跨人/跨视角 110004 拦截）
    const resumeBytes = buildLargeTextBytes(5_300_000, `e2e_resume_${suffix}`);
    let checkedResumeSession = false;
    const { file: resumeFile } = await empAFileApi.uploadMyFileComplete({
      fileName: `e2e_resume_${suffix}.txt`,
      contentType: 'text/plain',
      bytes: resumeBytes,
      accessLevel: 'PRIVATE',
      auth: { token: empALogin.tokenValue, tenantId: '0' },
      onAfterFirstPart: async (initVo) => {
        const sessionVo = await empAFileApi.getMyUploadSession(initVo.uploadToken);
        expect(
          sessionVo.expireAt,
          '断点续传查询续签绝不得延长原上传会话 expireAt TTL',
        ).toBe(initVo.expireAt);
        if (initVo.totalParts > 1) {
          expect(sessionVo.uploadedParts, '上传第 1 片后 uploadedParts 应包含分片 1').toContain(1);
        }
        // 跨人查询会话返 110004；跨视角用后台接口查个人会话同样返 110004
        await empBFileApi.getMyUploadSessionExpectError(initVo.uploadToken, [
          EXT_FILE_DESKTOP_CODES.UPLOAD_SESSION_INVALID,
        ]);
        await superFileApi.getUploadSessionExpectError(initVo.uploadToken, [
          EXT_FILE_DESKTOP_CODES.UPLOAD_SESSION_INVALID,
        ]);
        checkedResumeSession = true;
      },
    });
    expect(checkedResumeSession, '断点续传会话断言应完整执行').toBe(true);
    expect(resumeFile.bizScope).toBe('PERSONAL_DROP');
    registerCleanup(async () => {
      await empAFileApi.deleteMyFiles([resumeFile.id]).catch(() => {});
    });

    // 验证 empA 个人空间分页可见且 empB 越权下载/删除均返 110016
    const myPage = await empAFileApi.pageMyFiles({ originalName: `e2e_resume_${suffix}` });
    expect(myPage.records.some((r) => r.id === resumeFile.id)).toBe(true);
    await empBFileApi.getMyAccessUrlExpectError(resumeFile.id, [
      EXT_FILE_DESKTOP_CODES.FILE_PERSONAL_ACCESS_DENIED,
    ]);
    await empBFileApi.deleteMyFilesExpectError(resumeFile.id, [
      EXT_FILE_DESKTOP_CODES.FILE_PERSONAL_ACCESS_DENIED,
    ]);

    // 4. 同作用域 SHA-256 秒传与跨人防 Hash-Oracle 隔离
    // 构造本次测试唯一的合法 PNG（在标准 PNG 尾部附加唯一标记字节不影响 PNG 魔数）
    const uniquePngBytes = Buffer.concat([
      buildValidPngBytes(),
      Buffer.from(`e2e_dedup_${suffix}`, 'utf8'),
    ]);
    const uniqueSha256 = sha256Hex(uniquePngBytes);

    const { file: sourceFile } = await empAFileApi.uploadMyFileComplete({
      fileName: `e2e_dedup_src_${suffix}.png`,
      contentType: 'image/png',
      bytes: uniquePngBytes,
      accessLevel: 'PRIVATE',
      contentSha256: uniqueSha256,
      auth: { token: empALogin.tokenValue, tenantId: '0' },
    });
    expect(sourceFile.contentSha256).toBe(uniqueSha256);
    registerCleanup(async () => {
      await empAFileApi.deleteMyFiles([sourceFile.id]).catch(() => {});
    });

    // 4.1 同一员工 empA 再次上传同 SHA-256 文件：命中秒传，且服务端复制出独立 objectKey 与 fileId
    const instantInit = await empAFileApi.initMyUpload({
      originalName: `e2e_dedup_copy_${suffix}.png`,
      fileSize: uniquePngBytes.byteLength,
      contentType: 'image/png',
      accessLevel: 'PRIVATE',
      contentSha256: uniqueSha256,
    });
    expect(instantInit.instantUploaded, '本人同作用域重复 SHA-256 应命中秒传').toBe(true);
    expect(instantInit.uploadToken, '秒传命中时不应签发上传令牌').toBeNull();
    expect(instantInit.file, '秒传命中应直接返回新建文件记录').toBeTruthy();
    expect(instantInit.file!.id, '秒传记录必须持有独立 fileId').not.toBe(sourceFile.id);
    expect(instantInit.objectKey, '秒传必须经对象复制生成独立 objectKey').not.toBe(
      sourceFile.objectKey,
    );
    registerCleanup(async () => {
      if (instantInit.file?.id) {
        await empAFileApi.deleteMyFiles([instantInit.file.id]).catch(() => {});
      }
    });

    // 4.2 同租户另一员工 empB 传入相同 SHA-256：严禁命中秒传（防 Hash-Oracle 探测他人私有文件）
    const crossUserInit = await empBFileApi.initMyUpload({
      originalName: `e2e_dedup_probe_${suffix}.png`,
      fileSize: uniquePngBytes.byteLength,
      contentType: 'image/png',
      accessLevel: 'PRIVATE',
      contentSha256: uniqueSha256,
    });
    expect(crossUserInit.instantUploaded, '他人私有文件严禁对同租户其他员工触发秒传').toBe(false);
    expect(crossUserInit.file).toBeNull();
    expect(crossUserInit.uploadToken).toBeTruthy();
    await empBFileApi.abortMyUpload(crossUserInit.uploadToken);

    // 5. 受控外链分享：非法参数 110015、列表零明文提取码、公开两步匿名提取（110013/110012/110014/110011）
    await superFileApi.createShareExpectError(
      { fileId: sourceFile.id, permanent: true },
      [EXT_FILE_DESKTOP_CODES.FILE_SHARE_PARAM_INVALID],
    );
    await superFileApi.createShareExpectError(
      { fileId: sourceFile.id, expireDays: 99 },
      [EXT_FILE_DESKTOP_CODES.FILE_SHARE_PARAM_INVALID],
    );
    await superFileApi.createShareExpectError(
      { fileId: sourceFile.id, extractCode: '!!' },
      [EXT_FILE_DESKTOP_CODES.FILE_SHARE_PARAM_INVALID],
    );

    // 5.1 Share A：验证正常两步提取、提取码错误 110013 与原子限次扣减 110012
    const shareMain = await empAFileApi.createMyShare({
      fileId: sourceFile.id,
      expireDays: 7,
      extractCode: 'AB12',
      maxDownloads: 2,
    });
    expect(shareMain.extractCode).toBe('AB12');
    expect(shareMain.hasExtractCode).toBe(true);
    registerCleanup(async () => {
      await superFileApi.revokeShare(shareMain.id).catch(() => {});
    });

    // 后台外链列表接口严禁回传明文 extractCode
    const adminSharePage = await superFileApi.pageShares({ shareCode: shareMain.shareCode });
    const matchedAdminShare = adminSharePage.records.find((r) => r.id === shareMain.id);
    expect(matchedAdminShare).toBeDefined();
    expect(matchedAdminShare!.extractCode ?? null).toBeNull();
    expect(matchedAdminShare!.hasExtractCode).toBe(true);

    // 公开元信息接口严禁泄漏内部敏感字段
    const rawMetaResp = await anonApi.fetchRaw(
      'GET',
      `/public/ext/file/share/${encodeURIComponent(shareMain.shareCode)}`,
    );
    expect(rawMetaResp.status()).toBe(200);
    const rawMetaText = await rawMetaResp.text();
    for (const forbiddenKey of ['objectKey', 'tenantId', 'creatorUserId', 'extractCode']) {
      expect(rawMetaText, `公开分享元信息严禁暴露字段 ${forbiddenKey}`).not.toContain(
        `"${forbiddenKey}"`,
      );
    }
    const metaEnvelope = JSON.parse(rawMetaText) as ResultEnvelope<{
      available: boolean;
      hasExtractCode: boolean;
      remainingDownloads: number | null;
    }>;
    expect(metaEnvelope.code).toBe(200);
    expect(metaEnvelope.data.available).toBe(true);
    expect(metaEnvelope.data.hasExtractCode).toBe(true);
    expect(metaEnvelope.data.remainingDownloads).toBe(2);

    // 错提取码返 110013
    await anonFileApi.accessPublicShareExpectError(
      shareMain.shareCode,
      [EXT_FILE_DESKTOP_CODES.FILE_SHARE_EXTRACT_CODE_INVALID],
      'ZZZZ',
    );
    // 正确提取码第 1 次与第 2 次扣减，第 3 次原子硬阻断 110012
    const access1 = await anonFileApi.accessPublicShare(shareMain.shareCode, 'AB12');
    expect(access1.downloadUrl).toBeTruthy();
    expect(access1.remainingDownloads).toBe(1);

    const access2 = await anonFileApi.accessPublicShare(shareMain.shareCode, 'AB12');
    expect(access2.downloadUrl).toBeTruthy();
    expect(access2.remainingDownloads).toBe(0);

    await anonFileApi.accessPublicShareExpectError(
      shareMain.shareCode,
      [EXT_FILE_DESKTOP_CODES.FILE_SHARE_DOWNLOAD_LIMIT_EXCEEDED],
      'AB12',
    );

    // 5.2 Share B（独立短码）：连续 5 次错码触发防爆破锁定 110014，锁定期正确码仍返 110014
    const shareLock = await empAFileApi.createMyShare({
      fileId: sourceFile.id,
      expireDays: 7,
      extractCode: 'CD34',
      maxDownloads: 10,
    });
    registerCleanup(async () => {
      await superFileApi.revokeShare(shareLock.id).catch(() => {});
    });

    for (let attempt = 1; attempt <= 4; attempt += 1) {
      await anonFileApi.accessPublicShareExpectError(
        shareLock.shareCode,
        [EXT_FILE_DESKTOP_CODES.FILE_SHARE_EXTRACT_CODE_INVALID],
        `W00${attempt}`,
      );
    }
    await anonFileApi.accessPublicShareExpectError(
      shareLock.shareCode,
      [EXT_FILE_DESKTOP_CODES.FILE_SHARE_LOCKED],
      'W005',
    );
    await anonFileApi.accessPublicShareExpectError(
      shareLock.shareCode,
      [EXT_FILE_DESKTOP_CODES.FILE_SHARE_LOCKED],
      'CD34',
    );

    // 5.3 Share C：通过双轨管理端 /ext/file「外链分享」Tab 校验脱敏并撤销，撤销后匿名提取返 110011
    const shareRevoke = await empAFileApi.createMyShare({
      fileId: sourceFile.id,
      expireDays: 7,
      extractCode: 'EF56',
      maxDownloads: 5,
    });
    registerCleanup(async () => {
      await superFileApi.revokeShare(shareRevoke.id).catch(() => {});
    });

    await loginAdminForFileUi(page, targetVariant, {
      tenantCode: '000000',
      username: e2eConfig.adminUsername,
      password: e2eConfig.adminPassword,
    });
    await openExtFilePageThroughUi(page, { expectInitialFetch: true });
    await verifyFileShareTabAndRevokeThroughUi(page, targetVariant, {
      shareId: shareRevoke.id,
      shareCode: shareRevoke.shareCode,
      originalName: sourceFile.originalName,
      rawExtractCode: 'EF56',
    });

    await anonFileApi.accessPublicShareExpectError(
      shareRevoke.shareCode,
      [EXT_FILE_DESKTOP_CODES.FILE_SHARE_EXPIRED_OR_REVOKED],
      'EF56',
    );
  });
});
