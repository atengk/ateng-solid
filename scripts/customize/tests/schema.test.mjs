/**
 * 输入契约校验与样例配置生成单元测试。
 *
 * @author Ateng
 * @since 2026-11-29
 */

import assert from 'node:assert/strict';
import test from 'node:test';
import {
  DESKTOP_FORBIDDEN_SCHEMES,
  SCHEMA_VERSION,
  SUPPORTED_SCHEMA_VERSIONS,
  VALID_PORTAL_WEB_VARIANTS,
  generateExampleConfig,
  isValidPasswordPolicy,
  validateAndNormalizeInput,
  validateDesktopIdentifier,
  validateDesktopProductName,
  validateDesktopRustLib,
  validateDesktopUpdaterPubkey,
  validateDesktopUrlScheme,
  validateJavaPackage,
  validatePortalPublicOrigin,
} from '../schema.mjs';

test('validates standard full manifest and normalizes optional fields', () => {
  const sample = generateExampleConfig();
  const res = validateAndNormalizeInput(sample, { hasServer: true, hasAdminWeb: true });
  assert.equal(res.valid, true);
  assert.deepEqual(res.errors, []);
  assert.equal(res.config.projectSlug, 'acme-erp');
  assert.equal(res.config.javaPackage, 'com.acme.erp');
});

test('rejects invalid slugs, java keywords, and upstream foundation package collisions', () => {
  const res = validateAndNormalizeInput(
    {
      mode: 'full',
      topology: 'polyrepo',
      projectSlug: 'ateng-solid-clone',
      javaPackage: 'com.new.erp',
      brandShortName: '',
      appTitle: 'Demo',
      primaryColor: 'red',
      initPassword: '123',
    },
    { hasServer: true, hasAdminWeb: true },
  );
  assert.equal(res.valid, false);
  assert.ok(res.errors.some(e => e.includes('保留标识')));
  assert.ok(res.errors.some(e => e.includes('Java 保留关键字')));
  assert.ok(res.errors.some(e => e.includes('brandShortName')));
  assert.ok(res.errors.some(e => e.includes('primaryColor')));
  assert.ok(res.errors.some(e => e.includes('initPassword')));

  assert.ok(validateJavaPackage('io.github.atengk.boot.demo', 'full').length > 0);
  assert.ok(validateJavaPackage('io.github.atengk.cloud.demo', 'full').length > 0);
  assert.ok(validateJavaPackage('io.github.atengk.solid', 'full').length > 0);
  assert.equal(validateJavaPackage('io.github.atengk.solid', 'brand').length, 0);
});

test('enforces PasswordPolicyValidator complexity rules', () => {
  assert.equal(isValidPasswordPolicy('ChangeMe@2026'), true);
  assert.equal(isValidPasswordPolicy('12345678'), false);
  assert.equal(isValidPasswordPolicy('Ab1!'), false);
  assert.equal(isValidPasswordPolicy('Abcd 1234!'), false);
  assert.equal(isValidPasswordPolicy('A'.repeat(21)), false);
});

const SAMPLE_EXT_MANIFEST = [
  { id: 'file', label: '文件存储', description: '文件服务' },
  { id: 'notice', label: '站内信', requiresExtensions: ['file'] },
];

test('validates schemaVersion 1.6, defaults example to none, and keeps 1.1 compatibility default all', () => {
  assert.equal(SCHEMA_VERSION, '1.6');
  assert.deepEqual(SUPPORTED_SCHEMA_VERSIONS, ['1.0', '1.1', '1.2', '1.3', '1.4', '1.5', '1.6']);
  assert.deepEqual(VALID_PORTAL_WEB_VARIANTS, ['portal', 'none']);

  const example = generateExampleConfig();
  assert.equal(example.schemaVersion, '1.6');
  assert.equal(example.mpVariant, 'none');
  assert.equal(example.appVariant, 'none');
  assert.equal(example.desktopVariant, 'none');
  assert.equal(example.portalWebVariant, 'none');
  assert.equal(example.extensions, 'none');
  assert.equal(Object.hasOwn(example.overrides, 'desktopUpdaterEndpoint'), false);
  assert.equal(example.overrides.desktopUpdaterPubkey, '');
  assert.equal(example.overrides.portalWebRepoName, '');
  assert.equal(example.overrides.portalSiteTitle, '');
  assert.equal(example.overrides.portalPublicOrigin, '');

  const exampleRes = validateAndNormalizeInput(example, {
    hasServer: true,
    hasAdminWeb: true,
    extensionsManifest: SAMPLE_EXT_MANIFEST,
  });
  assert.equal(exampleRes.valid, true);
  assert.equal(exampleRes.config.extensionsSpec, 'none');
  assert.deepEqual(exampleRes.config.extensions, []);
  assert.equal(exampleRes.config.extensionsExplicit, true);

  const legacy11 = {
    schemaVersion: '1.1',
    mode: 'full',
    topology: 'polyrepo',
    projectSlug: 'acme-erp',
    javaPackage: 'com.acme.erp',
    brandShortName: 'Acme ERP',
    appTitle: '星辰管理后台',
  };
  const legacyRes = validateAndNormalizeInput(legacy11, {
    hasServer: true,
    hasAdminWeb: true,
    extensionsManifest: SAMPLE_EXT_MANIFEST,
  });
  assert.equal(legacyRes.valid, true);
  assert.equal(legacyRes.config.extensionsSpec, 'all');
  assert.deepEqual(legacyRes.config.extensions, ['file', 'notice']);
  assert.equal(legacyRes.config.extensionsExplicit, false);

  const unsupported = validateAndNormalizeInput({ ...legacy11, schemaVersion: '2.0' });
  assert.equal(unsupported.valid, false);
  assert.ok(unsupported.errors.some(err => err.includes('schemaVersion')));
});

test('parses extensions csv/array/keywords and rejects unknown or unmet dependencies', () => {
  const base = {
    schemaVersion: '1.2',
    mode: 'full',
    topology: 'polyrepo',
    projectSlug: 'acme-erp',
    javaPackage: 'com.acme.erp',
    brandShortName: 'Acme ERP',
    appTitle: '星辰管理后台',
  };

  const csvRes = validateAndNormalizeInput(
    { ...base, extensions: 'file, notice' },
    { extensionsManifest: SAMPLE_EXT_MANIFEST },
  );
  assert.equal(csvRes.valid, true);
  assert.equal(csvRes.config.extensionsSpec, 'all');
  assert.deepEqual(csvRes.config.extensions, ['file', 'notice']);

  const arrSingleRes = validateAndNormalizeInput(
    { ...base, extensions: ['FILE'] },
    { extensionsManifest: SAMPLE_EXT_MANIFEST },
  );
  assert.equal(arrSingleRes.valid, true);
  assert.equal(arrSingleRes.config.extensionsSpec, 'custom');
  assert.deepEqual(arrSingleRes.config.extensions, ['file']);

  const emptyArrRes = validateAndNormalizeInput(
    { ...base, extensions: [] },
    { extensionsManifest: SAMPLE_EXT_MANIFEST },
  );
  assert.equal(emptyArrRes.valid, true);
  assert.equal(emptyArrRes.config.extensionsSpec, 'none');
  assert.deepEqual(emptyArrRes.config.extensions, []);

  for (const bad of ['', 'file,', 'all,file', 'unknown', 'notice']) {
    const res = validateAndNormalizeInput(
      { ...base, extensions: bad },
      { extensionsManifest: SAMPLE_EXT_MANIFEST },
    );
    assert.equal(res.valid, false, `expected failure for extensions=${bad}`);
  }
});

const SAMPLE_MP_MANIFEST = [
  { id: 'member', label: '会员底座', requiresServer: true },
  { id: 'mall', label: '精品商城', requiresExtensions: ['member'], requiresServer: true },
];

test('validates mpVariant rules, v1.2 legacy auto-pruning, single-mp constraints and mpAppId format', () => {
  const base = {
    schemaVersion: '1.2',
    mode: 'full',
    topology: 'polyrepo',
    projectSlug: 'acme-shop',
    javaPackage: 'com.acme.shop',
    brandShortName: 'Acme',
    appTitle: 'Acme 后台',
  };

  // v1.2 无 mp 仓时默认 none
  const noMp = validateAndNormalizeInput(base, {
    hasServer: true,
    hasAdminWeb: true,
    hasMp: false,
    extensionsManifest: SAMPLE_MP_MANIFEST,
  });
  assert.equal(noMp.valid, true);
  assert.equal(noMp.config.mpVariant, 'none');
  assert.equal(noMp.config.mpAutoPrunedWithoutMember, false);

  // v1.2 有 mp 仓且保留 member 时默认 mp（防误删）
  const keepMpLegacy = validateAndNormalizeInput(
    { ...base, extensions: 'member' },
    { hasServer: true, hasAdminWeb: true, hasMp: true, extensionsManifest: SAMPLE_MP_MANIFEST },
  );
  assert.equal(keepMpLegacy.valid, true);
  assert.equal(keepMpLegacy.config.mpVariant, 'mp');

  // v1.2 有 mp 仓但显式排除 member 且未传 mpVariant 时自动收敛为 none
  const autoPrune = validateAndNormalizeInput(
    { ...base, extensions: 'none' },
    { hasServer: true, hasAdminWeb: true, hasMp: true, extensionsManifest: SAMPLE_MP_MANIFEST },
  );
  assert.equal(autoPrune.valid, true);
  assert.equal(autoPrune.config.mpVariant, 'none');
  assert.equal(autoPrune.config.mpAutoPrunedWithoutMember, true);

  // 显式传入 mpVariant=mp 且开启后端但缺 member 必须硬拦截
  const explicitMissingMember = validateAndNormalizeInput(
    { ...base, schemaVersion: '1.3', mpVariant: 'mp', extensions: 'none' },
    { hasServer: true, hasAdminWeb: true, hasMp: true, extensionsManifest: SAMPLE_MP_MANIFEST },
  );
  assert.equal(explicitMissingMember.valid, false);
  assert.ok(explicitMissingMember.errors.some(e => e.includes('member')));

  // single-mp 允许单裁商城（extensions=member），禁止 extensions=none
  const singleMpOk = validateAndNormalizeInput(
    {
      schemaVersion: '1.3',
      mode: 'full',
      topology: 'single',
      projectSlug: 'acme-shop',
      brandShortName: 'Acme',
      extensions: 'member',
      overrides: { mpAppId: 'wx0123456789abcdef' },
    },
    { contextMode: 'single-mp', hasServer: false, hasAdminWeb: false, hasMp: true, extensionsManifest: SAMPLE_MP_MANIFEST },
  );
  assert.equal(singleMpOk.valid, true);
  assert.equal(singleMpOk.config.mpVariant, 'mp');
  assert.equal(singleMpOk.config.overrides.mpAppId, 'wx0123456789abcdef');

  const singleMpBad = validateAndNormalizeInput(
    {
      schemaVersion: '1.3',
      mode: 'full',
      topology: 'single',
      projectSlug: 'acme-shop',
      brandShortName: 'Acme',
      extensions: 'none',
      overrides: { mpAppId: 'invalid-id' },
    },
    { contextMode: 'single-mp', hasServer: false, hasAdminWeb: false, hasMp: true, extensionsManifest: SAMPLE_MP_MANIFEST },
  );
  assert.equal(singleMpBad.valid, false);
  assert.ok(singleMpBad.errors.some(e => e.includes('member')));
  assert.ok(singleMpBad.errors.some(e => e.includes('mpAppId')));
});

test('validates v1.5 desktopVariant rules, legacy <=1.4 implicit pruning, single-desktop and four-domain strong guards', () => {
  assert.equal(DESKTOP_FORBIDDEN_SCHEMES.size, 23);

  const baseWorkspace = {
    mode: 'full',
    topology: 'polyrepo',
    serverMode: 'monolith',
    adminWebVariant: 'admin-web',
    extensions: 'none',
    projectSlug: 'acme-erp',
    javaPackage: 'com.acme.erp',
    brandShortName: 'Acme ERP',
    appTitle: '星辰 ERP 后台',
  };

  // 1. 消费 <= 1.4 旧清单且未显式传入 desktopVariant，工作区含桌面端时自动收敛为 none 并记录兼容标记
  for (const legacyVer of ['1.0', '1.1', '1.2', '1.3', '1.4']) {
    const legacyRes = validateAndNormalizeInput(
      { ...baseWorkspace, schemaVersion: legacyVer },
      { hasServer: true, hasAdminWeb: true, hasDesktop: true },
    );
    assert.equal(legacyRes.valid, true, `schemaVersion=${legacyVer} 应兼容通过: ${legacyRes.errors.join('; ')}`);
    assert.equal(legacyRes.config.desktopVariant, 'none');
    assert.equal(legacyRes.config.desktopAutoPrunedForLegacySchema, true);
  }

  // 2. 声明 1.5 或未声明旧版本且目录存在时默认保留 desktop（防非交互误删）
  const v15DefaultKeep = validateAndNormalizeInput(
    { ...baseWorkspace, schemaVersion: '1.5' },
    { hasServer: true, hasAdminWeb: true, hasDesktop: true },
  );
  assert.equal(v15DefaultKeep.valid, true);
  assert.equal(v15DefaultKeep.config.desktopVariant, 'desktop');
  assert.equal(v15DefaultKeep.config.desktopAutoPrunedForLegacySchema, false);

  const omittedVerKeep = validateAndNormalizeInput(baseWorkspace, {
    hasServer: true,
    hasAdminWeb: true,
    hasDesktop: true,
  });
  assert.equal(omittedVerKeep.valid, true);
  assert.equal(omittedVerKeep.config.desktopVariant, 'desktop');

  // 3. 六端不可全为 none
  const allNone = validateAndNormalizeInput(
    {
      ...baseWorkspace,
      schemaVersion: '1.6',
      serverMode: 'none',
      adminWebVariant: 'none',
      mpVariant: 'none',
      appVariant: 'none',
      desktopVariant: 'none',
      portalWebVariant: 'none',
    },
    { hasServer: true, hasAdminWeb: true, hasDesktop: true, hasPortalWeb: true },
  );
  assert.equal(allNone.valid, false);
  assert.ok(allNone.errors.some(e => e.includes('六端不能同时为 none')));

  // 4. single-desktop 允许 --extensions none 纯内核态且缺 --desktop-id 必硬拦截
  const singleDesktopMissingId = validateAndNormalizeInput(
    {
      schemaVersion: '1.5',
      mode: 'full',
      topology: 'single',
      extensions: 'none',
      projectSlug: 'acme-desk',
      brandShortName: 'Acme Desk',
    },
    { contextMode: 'single-desktop', hasServer: false, hasAdminWeb: false, hasDesktop: true },
  );
  assert.equal(singleDesktopMissingId.valid, false);
  assert.ok(singleDesktopMissingId.errors.some(e => e.includes('--desktop-id')));

  const singleDesktopOk = validateAndNormalizeInput(
    {
      schemaVersion: '1.5',
      mode: 'full',
      topology: 'single',
      extensions: 'none',
      projectSlug: 'acme-desk',
      brandShortName: 'Acme Desk',
      overrides: {
        desktopIdentifier: 'com.acme.desk',
        desktopUrlScheme: 'acme-desk',
      },
    },
    { contextMode: 'single-desktop', hasServer: false, hasAdminWeb: false, hasDesktop: true },
  );
  assert.equal(singleDesktopOk.valid, true, singleDesktopOk.errors.join('; '));
  assert.equal(singleDesktopOk.config.desktopVariant, 'desktop');
  assert.equal(singleDesktopOk.config.appTitle, 'Acme Desk 桌面端');

  // 5. 四域标识强校验拦截（Reverse-DNS、Rust 库名、深链协议、展示名非法字符、Updater 私钥）
  assert.ok(validateDesktopIdentifier('com.acme.my_desk', 'full').some(e => e.includes('下划线')));
  assert.ok(validateDesktopIdentifier('com.tauri.demo', 'full').some(e => e.includes('com.tauri')));
  assert.ok(validateDesktopIdentifier('com.example.demo', 'full').some(e => e.includes('com.example')));
  assert.ok(validateDesktopIdentifier('io.github.atengk.demo', 'full').some(e => e.includes('io.github.atengk')));
  assert.equal(validateDesktopIdentifier('com.acme.erp-desk', 'full').length, 0);

  assert.ok(validateDesktopRustLib('acme-desk-lib', 'full').some(e => e.includes('连字符')));
  assert.ok(validateDesktopRustLib('match', 'full').some(e => e.includes('Rust 保留关键字')));
  assert.ok(validateDesktopRustLib('ateng_solid_desktop_lib', 'full').some(e => e.includes('上游包名')));
  assert.equal(validateDesktopRustLib('acme_desk_lib', 'full').length, 0);

  assert.equal(validateDesktopUrlScheme('acme-erp-desktop', 'full').length, 0);
  assert.ok(validateDesktopUrlScheme('acme--desktop', 'full').some(e => e.includes('--')));
  assert.ok(validateDesktopUrlScheme('solid-desktop', 'full').some(e => e.includes('原厂标识')));
  assert.ok(validateDesktopUrlScheme('javascript', 'full').some(e => e.includes('高危协议黑名单')));
  assert.ok(validateDesktopUrlScheme('file', 'full').some(e => e.includes('高危协议黑名单')));
  assert.ok(validateDesktopUrlScheme('http', 'full').some(e => e.includes('标准 Web 协议')));

  assert.ok(validateDesktopProductName('Acme:Desk*').some(e => e.includes('文件名非法字符')));
  assert.equal(validateDesktopProductName('Acme ERP 桌面端').length, 0);

  const pemPrivateHeader = ['-----BEGIN ', 'PRIVATE KEY-----'].join('');
  const pemPrivateFooter = ['-----END ', 'PRIVATE KEY-----'].join('');
  assert.ok(
    validateDesktopUpdaterPubkey(`${pemPrivateHeader}\nabc\n${pemPrivateFooter}`).some(e =>
      e.includes('私钥'),
    ),
  );
  const b64Secret = Buffer.from('untrusted comment: minisign encrypted secret key\nRWQf6LRCGA9i53mlYecO4IzT51TGPpvW\n').toString('base64');
  assert.ok(validateDesktopUpdaterPubkey(b64Secret).some(e => e.includes('私钥')));
  const b64Pub = Buffer.from('untrusted comment: minisign public key: AABBCCDD\nRWQf6LRCGA9i53mlYecO4IzT51TGPpvW\n').toString('base64');
  assert.equal(validateDesktopUpdaterPubkey(b64Pub).length, 0);
});

const SAMPLE_PORTAL_MANIFEST = [
  { id: 'ai', label: 'AI 助手', requiresServer: true },
  { id: 'portal', label: '企业官网与多租户 CMS 内容门户', requiresServer: true },
];

test('validates v1.6 portalWebVariant, dual implicit convergence, 7 single-repo locks, and portal override guards', () => {
  const baseWorkspace = {
    mode: 'full',
    topology: 'polyrepo',
    serverMode: 'monolith',
    adminWebVariant: 'admin-web',
    projectSlug: 'acme-erp',
    javaPackage: 'com.acme.erp',
    brandShortName: 'Acme ERP',
    appTitle: '星辰 ERP 后台',
  };

  // 1. 消费显式 <= 1.5 旧清单且未显式传入 portalWebVariant 时自动收敛为 none（记录旧版收敛标记）
  for (const legacyVer of ['1.0', '1.1', '1.2', '1.3', '1.4', '1.5']) {
    const legacyRes = validateAndNormalizeInput(
      { ...baseWorkspace, schemaVersion: legacyVer, extensions: 'all' },
      { hasServer: true, hasAdminWeb: true, hasPortalWeb: true, extensionsManifest: SAMPLE_PORTAL_MANIFEST },
    );
    assert.equal(legacyRes.valid, true, `schemaVersion=${legacyVer} 应兼容通过: ${legacyRes.errors.join('; ')}`);
    assert.equal(legacyRes.config.portalWebVariant, 'none');
    assert.equal(legacyRes.config.portalWebAutoPrunedForLegacySchema, true);
    assert.equal(legacyRes.config.portalWebAutoPrunedWithoutPortal, false);
  }

  // 2. 未声明旧版本（或 1.6）且开启后端但排除 portal 扩展时，未显式传入 portalWebVariant 自动收敛为 none
  for (const extra of [{}, { schemaVersion: '1.6' }]) {
    const autoPruneNoExt = validateAndNormalizeInput(
      { ...baseWorkspace, ...extra, extensions: 'none' },
      { hasServer: true, hasAdminWeb: true, hasPortalWeb: true, extensionsManifest: SAMPLE_PORTAL_MANIFEST },
    );
    assert.equal(autoPruneNoExt.valid, true, autoPruneNoExt.errors.join('; '));
    assert.equal(autoPruneNoExt.config.portalWebVariant, 'none');
    assert.equal(autoPruneNoExt.config.portalWebAutoPrunedForLegacySchema, false);
    assert.equal(autoPruneNoExt.config.portalWebAutoPrunedWithoutPortal, true);
  }

  // 3. 1.6（或未声明版本）存在门户仓且满足 portal 扩展或纯前端模式时默认保留 portal（防非交互误删）
  const keepPortalDefault = validateAndNormalizeInput(
    { ...baseWorkspace, schemaVersion: '1.6', extensions: 'portal' },
    { hasServer: true, hasAdminWeb: true, hasPortalWeb: true, extensionsManifest: SAMPLE_PORTAL_MANIFEST },
  );
  assert.equal(keepPortalDefault.valid, true);
  assert.equal(keepPortalDefault.config.portalWebVariant, 'portal');
  assert.equal(keepPortalDefault.config.portalWebAutoPrunedForLegacySchema, false);
  assert.equal(keepPortalDefault.config.portalWebAutoPrunedWithoutPortal, false);

  const keepPortalFrontendOnly = validateAndNormalizeInput(
    {
      ...baseWorkspace,
      schemaVersion: '1.6',
      serverMode: 'none',
      adminWebVariant: 'none',
      extensions: 'none',
    },
    { hasServer: false, hasAdminWeb: false, hasPortalWeb: true, extensionsManifest: SAMPLE_PORTAL_MANIFEST },
  );
  assert.equal(keepPortalFrontendOnly.valid, true, keepPortalFrontendOnly.errors.join('; '));
  assert.equal(keepPortalFrontendOnly.config.portalWebVariant, 'portal');

  // 4. 显式传入 portalWebVariant=portal 且开启后端缺 portal 扩展必硬拦截；反向保留后端扩展裁门户前端允许通过
  const explicitMissingExt = validateAndNormalizeInput(
    { ...baseWorkspace, schemaVersion: '1.6', portalWebVariant: 'portal', extensions: 'none' },
    { hasServer: true, hasAdminWeb: true, hasPortalWeb: true, extensionsManifest: SAMPLE_PORTAL_MANIFEST },
  );
  assert.equal(explicitMissingExt.valid, false);
  assert.ok(explicitMissingExt.errors.some(e => e.includes('portal')));

  const reverseAllowed = validateAndNormalizeInput(
    { ...baseWorkspace, schemaVersion: '1.6', portalWebVariant: 'none', extensions: 'portal' },
    { hasServer: true, hasAdminWeb: true, hasPortalWeb: true, extensionsManifest: SAMPLE_PORTAL_MANIFEST },
  );
  assert.equal(reverseAllowed.valid, true, reverseAllowed.errors.join('; '));
  assert.equal(reverseAllowed.config.portalWebVariant, 'none');

  // 5. 既有 6 类单仓硬拦截 portalWebVariant=portal
  const singleContexts = [
    { contextMode: 'single-server', extra: { javaPackage: 'com.acme.erp', appTitle: 'Acme 后台' } },
    { contextMode: 'single-admin-web', extra: { appTitle: 'Acme 后台' } },
    { contextMode: 'single-admin-web-vben', extra: { appTitle: 'Acme 后台' } },
    { contextMode: 'single-mp', extra: { extensions: 'member' } },
    { contextMode: 'single-app', extra: { extensions: 'member', overrides: { appId: 'com.acme.app' } } },
    { contextMode: 'single-desktop', extra: { overrides: { desktopIdentifier: 'com.acme.desk' } } },
  ];
  for (const item of singleContexts) {
    const res = validateAndNormalizeInput(
      {
        schemaVersion: '1.6',
        mode: 'full',
        topology: 'single',
        portalWebVariant: 'portal',
        projectSlug: 'acme-erp',
        brandShortName: 'Acme ERP',
        ...item.extra,
      },
      { contextMode: item.contextMode, hasPortalWeb: false },
    );
    assert.equal(res.valid, false, `${item.contextMode} 必须拦截 portalWebVariant=portal`);
    assert.ok(res.errors.some(e => e.includes('portalWebVariant=portal')));
  }

  // 6. single-portal-web 强校其余五端为 none、不强制包含 portal 扩展、支持 appTitle 兜底
  const singlePortalOk = validateAndNormalizeInput(
    {
      schemaVersion: '1.6',
      mode: 'full',
      topology: 'single',
      extensions: 'none',
      projectSlug: 'acme-erp',
      brandShortName: 'Acme ERP',
      overrides: {
        portalWebRepoName: 'acme-portal',
        portalSiteTitle: 'Acme 官方门户',
        portalPublicOrigin: 'https://www.acme.com/',
      },
    },
    { contextMode: 'single-portal-web', hasServer: false, hasAdminWeb: false, hasPortalWeb: true, extensionsManifest: SAMPLE_PORTAL_MANIFEST },
  );
  assert.equal(singlePortalOk.valid, true, singlePortalOk.errors.join('; '));
  assert.equal(singlePortalOk.config.portalWebVariant, 'portal');
  assert.equal(singlePortalOk.config.serverMode, 'none');
  assert.equal(singlePortalOk.config.adminWebVariant, 'none');
  assert.equal(singlePortalOk.config.appTitle, 'Acme 官方门户');
  assert.equal(singlePortalOk.config.overrides.portalPublicOrigin, 'https://www.acme.com');

  const singlePortalBad = validateAndNormalizeInput(
    {
      schemaVersion: '1.6',
      mode: 'full',
      topology: 'single',
      serverMode: 'monolith',
      adminWebVariant: 'admin-web',
      mpVariant: 'mp',
      appVariant: 'app',
      desktopVariant: 'desktop',
      portalWebVariant: 'none',
      projectSlug: 'acme-erp',
      javaPackage: 'com.acme.erp',
      brandShortName: 'Acme ERP',
      overrides: {
        appId: 'com.acme.app',
        desktopIdentifier: 'com.acme.desk',
        portalWebRepoName: 'ateng-solid-portal-web',
        portalSiteTitle: 'A'.repeat(65),
        portalPublicOrigin: 'https://www.acme.com/docs',
      },
    },
    { contextMode: 'single-portal-web', hasServer: false, hasAdminWeb: false, hasPortalWeb: true },
  );
  assert.equal(singlePortalBad.valid, false);
  assert.ok(singlePortalBad.errors.some(e => e.includes('serverMode')));
  assert.ok(singlePortalBad.errors.some(e => e.includes('adminWebVariant')));
  assert.ok(singlePortalBad.errors.some(e => e.includes('mpVariant=mp')));
  assert.ok(singlePortalBad.errors.some(e => e.includes('appVariant=app')));
  assert.ok(singlePortalBad.errors.some(e => e.includes('desktopVariant=desktop')));
  assert.ok(singlePortalBad.errors.some(e => e.includes('portalWebVariant 必须为 portal')));
  assert.ok(singlePortalBad.errors.some(e => e.includes('portalWebRepoName')));
  assert.ok(singlePortalBad.errors.some(e => e.includes('portalSiteTitle')));
  assert.ok(singlePortalBad.errors.some(e => e.includes('portalPublicOrigin')));

  // 7. validatePortalPublicOrigin 专项边界校验（协议、路径、查询、片段、凭据、去尾斜杠）
  assert.deepEqual(validatePortalPublicOrigin(''), { errors: [], normalized: '' });
  assert.deepEqual(validatePortalPublicOrigin('https://portal.acme.com/'), {
    errors: [],
    normalized: 'https://portal.acme.com',
  });
  assert.deepEqual(validatePortalPublicOrigin('http://portal.internal:8080/'), {
    errors: [],
    normalized: 'http://portal.internal:8080',
  });
  for (const badOrigin of [
    'not-a-url',
    'ftp://portal.acme.com',
    'javascript:alert(1)',
    'https://portal.acme.com/subpath',
    'https://portal.acme.com/?a=1',
    'https://portal.acme.com/#hero',
    'https://user:pass@portal.acme.com',
  ]) {
    const r = validatePortalPublicOrigin(badOrigin);
    assert.ok(r.errors.length > 0, `portalPublicOrigin 应拦截非法值: ${badOrigin}`);
    assert.equal(r.normalized, '');
  }
});
