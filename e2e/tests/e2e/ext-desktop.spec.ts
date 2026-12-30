import { request as playwrightRequest } from '@playwright/test';
import { SolidApiClient, type RouteMenuResponse } from '../../src/clients/api-client';
import { assertCloudInternalShellsReady } from '../../src/clients/cloud-probe-client';
import { ExtDesktopApiClient } from '../../src/clients/ext-desktop-api-client';
import { RbacApiClient, type MenuTreeNode } from '../../src/clients/rbac-api-client';
import { TenantGovernanceApi } from '../../src/clients/tenant-api-client';
import { assertSameTokenRejected } from '../../src/core/cloud-parity-rules';
import {
  EXT_DESKTOP_CODES,
  EXT_DESKTOP_EXTENSION_ID,
  EXT_DESKTOP_TABLES,
  assertDesktopDeviceSecretNeverLeaked,
  assertDesktopSnowflakeStringIds,
  assertTauriBareUpdaterManifest,
  buildSyntheticEd25519Signature,
  createDesktopProofRequestPayload,
} from '../../src/core/ext-desktop-rules';
import { expect, test } from '../../src/fixtures/test-fixtures';
import {
  createDesktopReleaseThroughUi,
  deleteDesktopReleaseThroughUi,
  filterDesktopDevicesByKeyword,
  loginForDesktopThroughUi,
  openDesktopDeviceDetailAndAssertWipedThroughUi,
  openExtDesktopDevicesPage,
  openExtDesktopReleasesPage,
  revokeDesktopDeviceThroughUi,
  toggleDesktopReleasePublishThroughUi,
  trustDesktopDeviceThroughUi,
  wipeDesktopDeviceThroughUi,
} from '../../src/pages/ext-desktop-actions';
import { collectRoutePaths } from '../../src/pages/tenant-actions';

/**
 * 工单 `#441`（`Spec 13E-T3`）`ext-desktop` 跨平台桌面端发版与终端治理双态闭环（`@ext-desktop @desktop-core`）：
 * 在 `bootstrap` 单体与 Cloud 微服务三壳双态 × 双轨管理端（`admin-web` / `admin-web-vben`）下串联：
 * 1. Cloud 直击内部 `cloud-system`（`28102`）匿名 `/public/ext/desktop/**` 与认证 `/admin/ext/desktop/**` 缺 `SA-SAME-TOKEN` 全返 `403`；
 * 2. 只读 DB 核验 2 张桌面表与 `68100` `platform_only=1` / `68200` `platform_only=0` 隔离（非平台租户访问版本发布被拒）；
 * 3. 双轨管理端 `68100` 版本发布 CRUD、草稿/发布/下线流转、非 HTTPS 返 `129005` 与已发布禁直接删除返 `129004`；
 * 4. Tauri 原生公开更新端点裸 JSON `200` / 最新版 `204` 与 `/policy` 三态裁决（`UP_TO_DATE` / `OPTIONAL` / `FORCE`）；
 * 5. 终端心跳首次一次性签发 `deviceSecret`（二次恒 `null`、DB `device_secret_enc` 密文落库）、禁自擦当前设备 `129008`；
 * 6. 双轨管理端 `68200` 吊销（`ACTIVE -> REVOKED` + 强退 + 心跳 `129009`）、恢复信任（`REVOKED -> ACTIVE` + 旧密钥作废 `129012` + 轮换新密钥）；
 * 7. 双轨管理端远程擦除（`WIPE_PENDING` + 离职员工软删穿透擦除 `129010` + 跨端点与同 `nonce` 重放拒止 `129012` + `WIPE_ACK -> WIPED` + 详情抽屉 `wipedAt` 回显）。
 *
 * @author Ateng
 * @since 2026-12-30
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

test.describe('ext-desktop 桌面发版与终端信任擦除双态闭环 @ext-desktop @desktop-core', () => {
  test('贯通 Cloud 零信任、68100 版本发布与 Tauri 裸清单、68200 吊销轮换与防伪穿透擦除闭环', async ({
    page,
    e2eConfig,
    targetVariant,
    db,
    registerCleanup,
  }) => {
    test.setTimeout(e2eConfig.serverMode === 'cloud' ? 540_000 : 420_000);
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
    const anonDesktopApi = new ExtDesktopApiClient(anonApi);

    const suffix = `${targetVariant === 'admin-web-vben' ? 'vb' : 'aw'}_${Date.now().toString(36)}`;
    const releaseMinor = (Number(String(Date.now()).slice(-4)) % 700) + 200;
    const testVersion = `99.${releaseMinor}.0`;
    const minSupportedVersion = `99.${releaseMinor - 1}.0`;
    const downloadUrl = `https://downloads.example.com/e2e/desktop/${testVersion}/app-x64.nsis.zip`;
    const validSignature = buildSyntheticEd25519Signature(suffix);
    const releaseNotes = `e2e_desktop_notes_${suffix}`;

    // ==================== 阶段 1：超管双轨 UI 登录与只读 DB / Cloud 零信任核验 ====================
    const adminLogin = await loginForDesktopThroughUi(page, targetVariant, {
      username: e2eConfig.adminUsername,
      password: e2eConfig.adminPassword,
      tenantCode: '000000',
    });
    const adminApi = baseApi.withAuth(adminLogin.tokenValue, adminLogin.tenantId || '0');
    const adminDesktopApi = new ExtDesktopApiClient(adminApi);
    registerCleanup(async () => {
      await adminApi.logout().catch(() => {});
    });

    const [adminInfo, adminRoutes] = await Promise.all([
      adminApi.getAuthInfo(),
      adminApi.getAuthRoutes(),
    ]);
    expect(
      adminInfo.enabledExtensions ?? [],
      `${targetVariant} 启用 ext-desktop 时 enabledExtensions 应包含 desktop`,
    ).toContain(EXT_DESKTOP_EXTENSION_ID);
    const routePaths = collectRoutePaths(adminRoutes);
    expect(routePaths).toContain('/ext/desktop/releases');
    expect(routePaths).toContain('/ext/desktop/devices');

    // 只读 DB 核验 2 张桌面物理表与 68100/68200 platform_only 种子
    for (const table of EXT_DESKTOP_TABLES) {
      const cntRow = await db.queryOne<{ cnt: number | string }>(
        `SELECT COUNT(*) AS cnt FROM ${table}`,
      );
      expect(cntRow, `物理表 ${table} 必须已初始化可读`).not.toBeNull();
    }
    const menu68100 = await db.queryOne<{ platform_only: number | string }>(
      'SELECT platform_only FROM sys_menu WHERE id = 68100 AND deleted = 0',
    );
    const menu68200 = await db.queryOne<{ platform_only: number | string }>(
      'SELECT platform_only FROM sys_menu WHERE id = 68200 AND deleted = 0',
    );
    expect(Number(menu68100?.platform_only ?? 0), '68100 版本发布菜单必须为 platform_only=1').toBe(1);
    expect(Number(menu68200?.platform_only ?? 1), '68200 终端治理菜单必须为 platform_only=0').toBe(0);

    // Cloud 部署态零信任直连防护：绕过网关直击 cloud-system (28102) 缺 SA-SAME-TOKEN 全返 403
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
          label: '直连 cloud-system 匿名 /public/ext/desktop/updates',
          method: 'GET',
          endpoint: '/public/ext/desktop/updates/stable/windows/x86_64/0.1.0',
        },
        {
          label: '直连 cloud-system 匿名 /public/ext/desktop/devices/wipe-check',
          method: 'POST',
          endpoint: '/public/ext/desktop/devices/wipe-check',
        },
        {
          label: '直连 cloud-system 认证 /admin/ext/desktop/releases/page',
          method: 'GET',
          endpoint: '/admin/ext/desktop/releases/page',
          headers: { 'satoken-admin': adminLogin.tokenValue, 'X-Tenant-Id': '0' },
        },
        {
          label: '直连 cloud-system 认证 /admin/ext/desktop/devices/my',
          method: 'GET',
          endpoint: '/admin/ext/desktop/devices/my',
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

    // ==================== 阶段 2：非平台业务租户 platform_only 隔离核验 ====================
    const rbacApi = new RbacApiClient(adminApi);
    const tenantGov = new TenantGovernanceApi(adminApi);
    const fullMenuTree = await rbacApi.getRoleGrantableMenuTree();
    const tenantPkgMenuIds = collectNonPlatformMenuIds(fullMenuTree);

    const pkgId = await tenantGov.createTestPackage({
      packageName: `e2e_dt_pkg_${suffix}`,
      menuIds: tenantPkgMenuIds,
    });
    registerCleanup(async () => {
      await tenantGov.deletePackages([pkgId]).catch(() => {});
    });

    const tenantCode = `e2e_dt_${suffix.slice(-10)}`;
    const tenantAdminPwd = 'E2eDtTenant@2026';
    const createdTenant = await tenantGov.createTestTenant({
      tenantCode,
      tenantName: `e2e_dt_租户_${suffix}`,
      packageId: pkgId,
      accountCount: 10,
      adminUsername: `e2e_dt_adm_${suffix.slice(-8)}`,
      adminPassword: tenantAdminPwd,
    });
    registerCleanup(async () => {
      await tenantGov.deleteTestTenants([createdTenant.tenantId], [tenantCode]).catch(() => {});
    });

    const tenantAdminLogin = await baseApi.login({
      username: createdTenant.adminUsername,
      password: tenantAdminPwd,
      tenantCode,
    });
    const tenantAdminApi = baseApi.withAuth(tenantAdminLogin.tokenValue, createdTenant.tenantId);
    const tenantDesktopApi = new ExtDesktopApiClient(tenantAdminApi);
    registerCleanup(async () => {
      await tenantAdminApi.logout().catch(() => {});
    });

    const tenantRoutes = collectRoutePaths(await tenantAdminApi.getAuthRoutes());
    expect(tenantRoutes, '非平台租户动态路由不应包含 platform_only 版本发布页').not.toContain(
      '/ext/desktop/releases',
    );
    await tenantDesktopApi.pageReleasesExpectError([
      403,
      EXT_DESKTOP_CODES.RELEASE_PLATFORM_ONLY,
    ]);
    await tenantDesktopApi.createReleaseExpectError(
      {
        channel: 'stable',
        target: 'windows',
        arch: 'x86_64',
        version: `98.${releaseMinor}.0`,
        downloadUrl,
        signature: validSignature,
        status: 1,
      },
      [403, EXT_DESKTOP_CODES.RELEASE_PLATFORM_ONLY],
    );

    // ==================== 阶段 3：68100 版本发布双轨 UI、安全校验与 Tauri 原生更新契约 ====================
    // 非 HTTPS 下载地址必须返 129005
    await adminDesktopApi.createReleaseExpectError(
      {
        channel: 'stable',
        target: 'windows',
        arch: 'x86_64',
        version: `99.${releaseMinor}.1`,
        downloadUrl: 'http://insecure.example.com/desktop/setup.exe',
        signature: validSignature,
        status: 1,
      },
      [EXT_DESKTOP_CODES.RELEASE_DOWNLOAD_URL_INSECURE],
    );

    await openExtDesktopReleasesPage(page);
    const createdRelease = await createDesktopReleaseThroughUi(page, targetVariant, {
      version: testVersion,
      minSupportedVersion,
      downloadUrl,
      signature: validSignature,
      releaseNotes,
      remark: `e2e_remark_${suffix}`,
    });
    assertDesktopSnowflakeStringIds(createdRelease as unknown as Record<string, unknown>, ['id']);
    expect(createdRelease.version).toBe(testVersion);
    expect(createdRelease.status).toBe(1);

    let releaseDeletedInFlow = false;
    registerCleanup(async () => {
      if (releaseDeletedInFlow) {
        return;
      }
      await adminDesktopApi.updateReleaseStatus(createdRelease.id, 1).catch(() => {});
      await adminDesktopApi.deleteRelease(createdRelease.id).catch(() => {});
    });

    // 通过 UI 将草稿版本切换为已发布（status=0），校验已发布态删除按钮禁用且 API 返回 129004
    const publishedRelease = await toggleDesktopReleasePublishThroughUi(
      page,
      targetVariant,
      createdRelease.id,
      '发布',
    );
    expect(publishedRelease.status).toBe(0);
    await expect(page.getByTestId(`desktop-release-delete-btn-${createdRelease.id}`)).toBeDisabled({
      timeout: 10_000,
    });
    await adminDesktopApi.deleteReleaseExpectError(createdRelease.id, [
      EXT_DESKTOP_CODES.RELEASE_PUBLISHED_CANNOT_DELETE,
    ]);

    // 校验 Tauri v2 Updater 公开端点：旧版本返 HTTP 200 裸 JSON（绝不包 Result<T>），最新版本返 HTTP 204
    const manifestProbe = await anonDesktopApi.fetchTauriUpdateRaw(
      'stable',
      'windows',
      'x86_64',
      '0.1.0',
    );
    expect(manifestProbe.status, '存在新版本时 Tauri Updater 应返回 HTTP 200').toBe(200);
    assertTauriBareUpdaterManifest(manifestProbe.json, {
      version: testVersion,
      url: downloadUrl,
      signature: validSignature,
      notesContains: releaseNotes,
    });

    const upToDateProbe = await anonDesktopApi.fetchTauriUpdateRaw(
      'stable',
      'windows',
      'x86_64',
      testVersion,
    );
    expect(upToDateProbe.status, '当前已是最新版本时应返回 HTTP 204 无正文').toBe(204);
    expect(upToDateProbe.bodyText.trim()).toBe('');

    // 校验三态更新策略（UP_TO_DATE / OPTIONAL / FORCE）
    const [policyUpToDate, policyOptional, policyForce] = await Promise.all([
      anonDesktopApi.checkUpdatePolicy('stable', 'windows', 'x86_64', testVersion),
      anonDesktopApi.checkUpdatePolicy('stable', 'windows', 'x86_64', minSupportedVersion),
      anonDesktopApi.checkUpdatePolicy('stable', 'windows', 'x86_64', '0.1.0'),
    ]);
    expect(policyUpToDate.updateType).toBe('UP_TO_DATE');
    expect(policyUpToDate.forceUpdate).toBe(false);
    expect(policyOptional.updateType).toBe('OPTIONAL');
    expect(policyOptional.forceUpdate).toBe(false);
    expect(policyForce.updateType).toBe('FORCE');
    expect(policyForce.forceUpdate).toBe(true);
    expect(policyForce.latestVersion).toBe(testVersion);
    expect(policyForce.minSupportedVersion).toBe(minSupportedVersion);

    // 通过 UI 下线并删除测试版本，闭环完整发布/草稿/删除流转
    const offlinedRelease = await toggleDesktopReleasePublishThroughUi(
      page,
      targetVariant,
      createdRelease.id,
      '下线',
    );
    expect(offlinedRelease.status).toBe(1);
    await deleteDesktopReleaseThroughUi(page, targetVariant, createdRelease.id);
    releaseDeletedInFlow = true;

    // ==================== 阶段 4：终端台账、一次性密钥下发、68200 吊销/恢复轮换与穿透擦除 ====================
    const deptId = await adminApi.createTestDept({
      parentId: '100',
      deptName: `e2e_dt_dept_${suffix}`,
    });
    registerCleanup(async () => {
      await adminApi.deleteDept(deptId).catch(() => {});
    });

    const roleId = await adminApi.createTestRole({
      roleName: `e2e_dt_role_${suffix}`,
      roleKey: `e2e_dt_role_${suffix}`,
      menuIds: ['1000'],
    });
    registerCleanup(async () => {
      await adminApi.deleteRoles([roleId]).catch(() => {});
    });

    const empUsername = `e2e_dt_emp_${suffix.slice(-9)}`;
    const empPassword = 'E2eDtEmp@2026';
    const empUserId = await adminApi.createTestUser({
      username: empUsername,
      nickname: `桌面测试员工_${suffix}`,
      password: empPassword,
      deptId,
      roleIds: [roleId],
    });
    let empDeletedInFlow = false;
    registerCleanup(async () => {
      if (!empDeletedInFlow) {
        await adminApi.deleteUsers([empUserId], [empUsername]).catch(() => {});
      }
    });

    const deviceId = `e2e-dt-dev-${suffix}`;
    const deviceName = `e2e_workstation_${suffix}`;
    const desktopLoginHeaders = {
      'X-Client-Device': 'DESKTOP',
      'X-Device-Id': deviceId,
    };

    // 1. 员工在 DESKTOP 设备首次登录并上报两次心跳：首返一次性 32B deviceSecret，二次恒为 null
    const empLogin1 = await baseApi.login({
      username: empUsername,
      password: empPassword,
      tenantCode: '000000',
      headers: desktopLoginHeaders,
    });
    const empApi1 = baseApi.withAuth(empLogin1.tokenValue, empLogin1.tenantId || '0');
    const empDesktop1 = new ExtDesktopApiClient(empApi1);
    registerCleanup(async () => {
      await empApi1.logout().catch(() => {});
    });

    const hb1 = await empDesktop1.heartbeat(
      {
        deviceName,
        osType: 'WINDOWS',
        osVersion: 'Windows 11 24H2',
        arch: 'x86_64',
        appVersion: '1.0.0',
        channel: 'stable',
      },
      { deviceId },
    );
    assertDesktopSnowflakeStringIds(hb1 as unknown as Record<string, unknown>, ['deviceRecordId']);
    expect(hb1.trustStatus).toBe('ACTIVE');
    expect(hb1.deviceSecret, '首次心跳必须一次性签发明文 deviceSecret').toBeTruthy();
    const secret1 = hb1.deviceSecret!;
    const deviceRecordId = hb1.deviceRecordId;

    const hb2 = await empDesktop1.heartbeat(
      {
        deviceName,
        osType: 'WINDOWS',
        osVersion: 'Windows 11 24H2',
        arch: 'x86_64',
        appVersion: '1.0.0',
        channel: 'stable',
      },
      { deviceId },
    );
    expect(hb2.deviceRecordId).toBe(deviceRecordId);
    expect(hb2.deviceSecret, '常规二次心跳 deviceSecret 必须恒为 null').toBeNull();

    // 只读 DB 校验 device_secret_enc 密文落库（绝不等于明文）
    const deviceDbRow1 = await db.queryOne<{
      device_secret_enc: string | null;
      trust_status: string;
    }>('SELECT device_secret_enc, trust_status FROM ext_desktop_device WHERE id = ?', [
      deviceRecordId,
    ]);
    expect(deviceDbRow1?.trust_status).toBe('ACTIVE');
    expect(deviceDbRow1?.device_secret_enc).toBeTruthy();
    expect(deviceDbRow1?.device_secret_enc).not.toBe(secret1);

    // 校验 /devices/my 标注 currentDevice=true、零密钥泄漏且严禁自擦当前本机设备（129008）
    const myDevices = await empDesktop1.listMyDevices(deviceId);
    assertDesktopDeviceSecretNeverLeaked(myDevices, secret1, '/admin/ext/desktop/devices/my');
    const currentDeviceItem = myDevices.find((item) => item.id === deviceRecordId);
    expect(currentDeviceItem?.currentDevice).toBe(true);
    await empDesktop1.wipeMyDeviceExpectError(
      deviceRecordId,
      [EXT_DESKTOP_CODES.DEVICE_STATE_INVALID],
      { reason: 'e2e 自擦拦截校验', deviceId },
    );

    // 2. 双轨管理端 68200 执行「仅吊销」（ACTIVE -> REVOKED）：强退原会话 + 再次心跳返 129009
    await openExtDesktopDevicesPage(page);
    await filterDesktopDevicesByKeyword(page, empUsername);
    const revokeReason = `e2e_revoke_${suffix}`;
    await revokeDesktopDeviceThroughUi(page, targetVariant, deviceRecordId, revokeReason);

    await empApi1.callExpectBizError('GET', '/admin/auth/info', [401]);

    const empLogin2 = await baseApi.login({
      username: empUsername,
      password: empPassword,
      tenantCode: '000000',
      headers: desktopLoginHeaders,
    });
    const empApi2 = baseApi.withAuth(empLogin2.tokenValue, empLogin2.tenantId || '0');
    const empDesktop2 = new ExtDesktopApiClient(empApi2);
    registerCleanup(async () => {
      await empApi2.logout().catch(() => {});
    });
    await empDesktop2.heartbeatExpectError(
      { deviceName, osType: 'WINDOWS', arch: 'x86_64', appVersion: '1.0.0', channel: 'stable' },
      desktopLoginHeaders,
      [EXT_DESKTOP_CODES.DEVICE_REVOKED],
    );

    // 3. 双轨管理端 68200 执行「恢复信任」（REVOKED -> ACTIVE）：旧密钥清空失效（129012），下次心跳强制轮换新 secret2
    await trustDesktopDeviceThroughUi(page, targetVariant, deviceRecordId);
    const serverSecBeforeRotate = Math.floor((await baseApi.getServerClockMs()) / 1000);
    await anonDesktopApi.wipeCheckExpectError(
      createDesktopProofRequestPayload({
        deviceSecret: secret1,
        action: 'WIPE_CHECK',
        deviceRecordId,
        deviceId,
        timestampSeconds: serverSecBeforeRotate,
        nonce: `e2e_oldkey_${Date.now().toString(36)}_01`,
      }),
      [EXT_DESKTOP_CODES.DEVICE_PROOF_INVALID],
    );

    const empLogin3 = await baseApi.login({
      username: empUsername,
      password: empPassword,
      tenantCode: '000000',
      headers: desktopLoginHeaders,
    });
    const empApi3 = baseApi.withAuth(empLogin3.tokenValue, empLogin3.tenantId || '0');
    const empDesktop3 = new ExtDesktopApiClient(empApi3);
    registerCleanup(async () => {
      await empApi3.logout().catch(() => {});
    });
    const hbRotated = await empDesktop3.heartbeat(
      { deviceName, osType: 'WINDOWS', arch: 'x86_64', appVersion: '1.0.0', channel: 'stable' },
      { deviceId },
    );
    expect(hbRotated.deviceSecret, '恢复信任后首次心跳必须轮换签发全新 deviceSecret').toBeTruthy();
    expect(hbRotated.deviceSecret).not.toBe(secret1);
    const secret2 = hbRotated.deviceSecret!;

    // 4. 双轨管理端 68200 执行「远程擦除」（WIPE_PENDING）+ 离职软删穿透擦除（129010）+ 防跨端点/重放（129012）+ WIPE_ACK -> WIPED
    const wipeReason = `e2e_wipe_penetration_${suffix}`;
    await wipeDesktopDeviceThroughUi(page, targetVariant, deviceRecordId, wipeReason);
    await empApi3.callExpectBizError('GET', '/admin/auth/info', [401]);

    // 离职软删该测试员工，验证匿名防伪擦除可穿透离职态下达 129010 并完成回执
    await adminApi.deleteUsers([empUserId], [empUsername]);
    empDeletedInFlow = true;

    const serverSec = Math.floor((await baseApi.getServerClockMs()) / 1000);
    const nonceCheck = `e2e_chk_${Date.now().toString(36)}_a1b2c3`;
    const wipeCheckPayload = createDesktopProofRequestPayload({
      deviceSecret: secret2,
      action: 'WIPE_CHECK',
      deviceRecordId,
      deviceId,
      timestampSeconds: serverSec,
      nonce: nonceCheck,
    });

    // 首次合法 WIPE_CHECK 签名命中 129010 穿透擦除指令
    await anonDesktopApi.wipeCheckExpectError(wipeCheckPayload, [
      EXT_DESKTOP_CODES.DEVICE_WIPE_REQUIRED,
    ]);

    // 跨端点重放拦截：将 WIPE_CHECK 签名直接提交到 wipe-ack 必须返 129012
    await anonDesktopApi.wipeAckExpectError(wipeCheckPayload, [
      EXT_DESKTOP_CODES.DEVICE_PROOF_INVALID,
    ]);

    // 同 nonce 重放拦截：复用已消费 nonceCheck 再调 wipe-check 必须返 129012
    await anonDesktopApi.wipeCheckExpectError(wipeCheckPayload, [
      EXT_DESKTOP_CODES.DEVICE_PROOF_INVALID,
    ]);

    // 使用 WIPE_ACK 动作前缀 + 全新 nonce 回执，原子推进至 WIPED 并落库 wiped_at
    const nonceAck = `e2e_ack_${Date.now().toString(36)}_d4e5f6`;
    const wipeAckResp = await anonDesktopApi.wipeAck(
      createDesktopProofRequestPayload({
        deviceSecret: secret2,
        action: 'WIPE_ACK',
        deviceRecordId,
        deviceId,
        timestampSeconds: serverSec,
        nonce: nonceAck,
      }),
    );
    expect(wipeAckResp.deviceRecordId).toBe(deviceRecordId);
    expect(wipeAckResp.trustStatus).toBe('WIPED');
    expect(wipeAckResp.wipedAt).toBeTruthy();

    // 5. 返回双轨管理端 68200 刷新列表并在详情抽屉观测 WIPED 状态与 wiped_at 回执
    await filterDesktopDevicesByKeyword(page, empUsername);
    await openDesktopDeviceDetailAndAssertWipedThroughUi(
      page,
      deviceRecordId,
      deviceId,
      wipeReason,
    );
  });
});
