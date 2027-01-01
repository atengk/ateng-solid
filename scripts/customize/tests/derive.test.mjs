/**
 * 工程标识派生规则与十六进制主色色阶计算单元测试。
 *
 * @author Ateng
 * @since 2026-11-29
 */

import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildTestPassword,
  computeBrandColorPalette,
  deriveIdentity,
  extractGitOrg,
} from '../derive.mjs';
import { validateAndNormalizeInput } from '../schema.mjs';

test('derives all 15+ project identity fields deterministically in full mode', () => {
  const { config } = validateAndNormalizeInput({
    mode: 'full',
    topology: 'polyrepo',
    projectSlug: 'acme-erp',
    javaPackage: 'com.acme.erp',
    brandShortName: 'Acme ERP',
    appTitle: '星辰 ERP 管理后台',
    gitBaseUrl: 'https://github.com/acme-org',
    primaryColor: '#0f766e',
  });
  const id = deriveIdentity(config);

  assert.equal(id.groupId, 'com.acme');
  assert.equal(id.artifactPrefix, 'acme-erp');
  assert.equal(id.serverRepoName, 'acme-erp-server');
  assert.equal(id.adminWebRepoName, 'acme-erp-admin-web');
  assert.equal(id.moduleNames.common, 'acme-erp-common');
  assert.equal(id.moduleNames.systemApi, 'acme-erp-system-api');
  assert.equal(id.moduleNames.system, 'acme-erp-system');
  assert.equal(id.moduleNames.auth, 'acme-erp-auth');
  assert.equal(id.moduleNames.bootstrap, 'acme-erp-bootstrap');
  assert.equal(id.classPrefix, 'AcmeErp');
  assert.equal(id.configPrefix, 'acme.erp');
  assert.equal(id.envPrefix, 'ACME_ERP');
  assert.equal(id.redisKeyPrefix, 'acme_erp:');
  assert.equal(id.dbName, 'acme_erp');
  assert.equal(id.testDbName, 'acme_erp_test');
  assert.equal(id.storagePrefix, 'acme-erp');
  assert.equal(id.hikariPoolName, 'acme-erp-hikari');
  assert.equal(id.gitOrg, 'acme-org');
  assert.equal(id.monogramChar, 'A');
  assert.equal(id.initPassword, 'ChangeMe@2026');
  assert.ok(id.palette);
  assert.equal(id.palette.light.primary, '#0f766e');
  assert.ok(id.palette.dark.primary.startsWith('#'));
});

test('caps derived test password length within 8..20 chars and extracts SSH git org', () => {
  const pwd = buildTestPassword('VeryLongEnterprisePlatformPrefix');
  assert.ok(pwd.length >= 8 && pwd.length <= 20);
  assert.equal(extractGitOrg('git@gitlab.internal.com:fin-core'), 'fin-core');
  assert.equal(extractGitOrg('https://github.com/acme-org/'), 'acme-org');

  const palette = computeBrandColorPalette('#0f766e');
  assert.match(palette.light.hover, /^#[0-9a-f]{6}$/);
  assert.match(palette.dark.soft, /^rgba\(/);
});

test('keeps java coordinates and module prefixes intact in brand mode', () => {
  const { config } = validateAndNormalizeInput({
    mode: 'brand',
    topology: 'polyrepo',
    projectSlug: 'acme-erp',
    brandShortName: 'Acme ERP',
    appTitle: '星辰 ERP 管理后台',
  });
  const id = deriveIdentity(config);
  assert.equal(id.groupId, 'io.github.atengk');
  assert.equal(id.moduleNames.bootstrap, 'ateng-solid-bootstrap');
  assert.equal(id.configPrefix, 'ateng.solid');
  assert.equal(id.envPrefix, 'SOLID');
  assert.equal(id.redisKeyPrefix, 'acme_erp:');
  assert.equal(id.dbName, 'acme_erp');
});

test('derives mp identity fields according to mall extension retention and brand mode', () => {
  const withMall = deriveIdentity(
    validateAndNormalizeInput(
      {
        schemaVersion: '1.3',
        mode: 'full',
        topology: 'polyrepo',
        serverMode: 'monolith',
        adminWebVariant: 'none',
        mpVariant: 'mp',
        extensions: 'member,mall',
        projectSlug: 'nova-shop',
        javaPackage: 'com.nova.shop',
        brandShortName: 'Nova',
        appTitle: 'Nova 后台',
      },
      { hasServer: true, hasAdminWeb: false, hasMp: true },
    ).config,
  );
  assert.equal(withMall.keepMp, true);
  assert.equal(withMall.keepMallInMp, true);
  assert.equal(withMall.mpRepoName, 'nova-shop-mp');
  assert.equal(withMall.mpStoragePrefix, 'nova-shop-mp');
  assert.equal(withMall.mpAppTitle, 'Nova 商城');

  const pureMember = deriveIdentity(
    validateAndNormalizeInput(
      {
        schemaVersion: '1.3',
        mode: 'full',
        topology: 'single',
        extensions: 'member',
        projectSlug: 'nova-member',
        brandShortName: 'Nova',
        overrides: { mpRepoName: 'nova-mini', mpAppId: 'wxabcdef0123456789' },
      },
      { contextMode: 'single-mp', hasServer: false, hasAdminWeb: false, hasMp: true },
    ).config,
  );
  assert.equal(pureMember.keepMallInMp, false);
  assert.equal(pureMember.mpRepoName, 'nova-mini');
  assert.equal(pureMember.mpAppTitle, 'Nova');
  assert.equal(pureMember.mpAppId, 'wxabcdef0123456789');

  const brandMp = deriveIdentity(
    validateAndNormalizeInput(
      {
        schemaVersion: '1.3',
        mode: 'brand',
        topology: 'polyrepo',
        serverMode: 'monolith',
        adminWebVariant: 'none',
        mpVariant: 'mp',
        extensions: 'member,mall',
        projectSlug: 'nova-shop',
        brandShortName: 'Nova',
        appTitle: 'Nova 后台',
        overrides: { mpAppTitle: 'Nova 官方商城' },
      },
      { hasServer: true, hasAdminWeb: false, hasMp: true },
    ).config,
  );
  assert.equal(brandMp.mpRepoName, 'ateng-solid-mp');
  assert.equal(brandMp.mpAppTitle, 'Nova 官方商城');
});

test('derives desktop four-domain identity fields in full and brand modes with 32-char scheme cap', () => {
  const fullDesk = deriveIdentity(
    validateAndNormalizeInput(
      {
        schemaVersion: '1.5',
        mode: 'full',
        topology: 'polyrepo',
        serverMode: 'monolith',
        adminWebVariant: 'admin-web',
        desktopVariant: 'desktop',
        extensions: 'desktop,workspace',
        projectSlug: 'acme-erp',
        javaPackage: 'com.acme.my_erp',
        brandShortName: 'Acme ERP',
        appTitle: 'Acme ERP 后台',
      },
      { hasServer: true, hasAdminWeb: true, hasDesktop: true },
    ).config,
  );
  assert.equal(fullDesk.keepDesktop, true);
  assert.equal(fullDesk.desktopRepoName, 'acme-erp-desktop');
  assert.equal(fullDesk.desktopProductName, 'Acme ERP 桌面端');
  assert.equal(fullDesk.desktopIdentifier, 'com.acme.myerp.desktop');
  assert.equal(fullDesk.desktopRustLib, 'acme_erp_desktop_lib');
  assert.equal(fullDesk.desktopUrlScheme, 'acme-erp-desktop');
  assert.equal(fullDesk.desktopStoragePrefix, 'acme-erp-desktop');

  // 超 32 位截断并去尾连字符验证
  const longSlugDesk = deriveIdentity(
    validateAndNormalizeInput(
      {
        schemaVersion: '1.5',
        mode: 'full',
        topology: 'single',
        extensions: 'none',
        projectSlug: 'super-long-enterprise-app-name',
        brandShortName: 'LongApp',
        overrides: { desktopIdentifier: 'com.acme.longapp.desktop' },
      },
      { contextMode: 'single-desktop', hasServer: false, hasAdminWeb: false, hasDesktop: true },
    ).config,
  );
  assert.ok(longSlugDesk.desktopUrlScheme.length <= 32);
  assert.equal(longSlugDesk.desktopUrlScheme.endsWith('-'), false);

  const brandDesk = deriveIdentity(
    validateAndNormalizeInput(
      {
        schemaVersion: '1.5',
        mode: 'brand',
        topology: 'polyrepo',
        serverMode: 'monolith',
        adminWebVariant: 'admin-web',
        desktopVariant: 'desktop',
        projectSlug: 'acme-erp',
        brandShortName: 'Acme ERP',
        appTitle: 'Acme ERP 后台',
        overrides: { desktopProductName: 'Acme 桌面工作台' },
      },
      { hasServer: true, hasAdminWeb: true, hasDesktop: true },
    ).config,
  );
  assert.equal(brandDesk.desktopRepoName, 'ateng-solid-desktop');
  assert.equal(brandDesk.desktopProductName, 'Acme 桌面工作台');
  assert.equal(brandDesk.desktopIdentifier, 'io.github.atengk.solid.desktop');
  assert.equal(brandDesk.desktopRustLib, 'ateng_solid_desktop_lib');
  assert.equal(brandDesk.desktopUrlScheme, 'solid-desktop');
  assert.equal(brandDesk.desktopStoragePrefix, 'solid-desktop');
});

test('derives v1.6 portal-web identity fields in full, override and brand modes with empty default origin', () => {
  const fullPortalDefault = deriveIdentity(
    validateAndNormalizeInput(
      {
        schemaVersion: '1.6',
        mode: 'full',
        topology: 'polyrepo',
        serverMode: 'monolith',
        adminWebVariant: 'none',
        portalWebVariant: 'portal',
        extensions: 'portal',
        projectSlug: 'acme-erp',
        javaPackage: 'com.acme.erp',
        brandShortName: 'Acme ERP',
        appTitle: 'Acme ERP 门户',
      },
      { hasServer: true, hasAdminWeb: false, hasPortalWeb: true },
    ).config,
  );
  assert.equal(fullPortalDefault.keepPortalWeb, true);
  assert.equal(fullPortalDefault.hasAnyAdminWeb, false);
  assert.equal(fullPortalDefault.hasAnyFrontend, true);
  assert.equal(fullPortalDefault.portalWebRepoName, 'acme-erp-portal-web');
  assert.equal(fullPortalDefault.portalSiteTitle, 'Acme ERP 官网');
  assert.equal(fullPortalDefault.portalPublicOrigin, '');
  assert.equal(fullPortalDefault.portalStoragePrefix, 'acme-erp-portal');

  const fullPortalOverride = deriveIdentity(
    validateAndNormalizeInput(
      {
        schemaVersion: '1.6',
        mode: 'full',
        topology: 'single',
        extensions: 'none',
        projectSlug: 'acme-erp',
        brandShortName: 'Acme ERP',
        overrides: {
          portalWebRepoName: 'acme-site',
          portalSiteTitle: '星辰企业官网',
          portalPublicOrigin: 'https://www.acme.com/',
          storagePrefix: 'acme-portal-store',
        },
      },
      { contextMode: 'single-portal-web', hasServer: false, hasAdminWeb: false, hasPortalWeb: true },
    ).config,
  );
  assert.equal(fullPortalOverride.keepPortalWeb, true);
  assert.equal(fullPortalOverride.portalWebRepoName, 'acme-site');
  assert.equal(fullPortalOverride.portalSiteTitle, '星辰企业官网');
  assert.equal(fullPortalOverride.portalPublicOrigin, 'https://www.acme.com');
  assert.equal(fullPortalOverride.portalStoragePrefix, 'acme-portal-store-portal');

  const brandPortal = deriveIdentity(
    validateAndNormalizeInput(
      {
        schemaVersion: '1.6',
        mode: 'brand',
        topology: 'polyrepo',
        serverMode: 'monolith',
        adminWebVariant: 'admin-web',
        portalWebVariant: 'portal',
        projectSlug: 'acme-erp',
        brandShortName: 'Acme ERP',
        appTitle: 'Acme ERP 后台',
        overrides: {
          portalSiteTitle: 'Acme 官方门户',
        },
      },
      { hasServer: true, hasAdminWeb: true, hasPortalWeb: true },
    ).config,
  );
  assert.equal(brandPortal.portalWebRepoName, 'ateng-solid-portal-web');
  assert.equal(brandPortal.portalSiteTitle, 'Acme 官方门户');
  assert.equal(brandPortal.portalPublicOrigin, '');
  assert.equal(brandPortal.portalStoragePrefix, 'solid-portal');

  const brandPortalWithOrigin = deriveIdentity(
    validateAndNormalizeInput(
      {
        schemaVersion: '1.6',
        mode: 'brand',
        topology: 'single',
        projectSlug: 'acme-erp',
        brandShortName: 'Acme ERP',
        overrides: {
          portalPublicOrigin: 'https://brand.acme.com/',
        },
      },
      { contextMode: 'single-portal-web', hasServer: false, hasAdminWeb: false, hasPortalWeb: true },
    ).config,
  );
  assert.equal(brandPortalWithOrigin.portalPublicOrigin, 'https://brand.acme.com');
});
