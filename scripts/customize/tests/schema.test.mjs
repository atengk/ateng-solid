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
  generateExampleConfig,
  isValidPasswordPolicy,
  validateAndNormalizeInput,
  validateDesktopIdentifier,
  validateDesktopProductName,
  validateDesktopRustLib,
  validateDesktopUpdaterPubkey,
  validateDesktopUrlScheme,
  validateJavaPackage,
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

test('validates schemaVersion 1.5, defaults example to none, and keeps 1.1 compatibility default all', () => {
  assert.equal(SCHEMA_VERSION, '1.5');
  assert.deepEqual(SUPPORTED_SCHEMA_VERSIONS, ['1.0', '1.1', '1.2', '1.3', '1.4', '1.5']);

  const example = generateExampleConfig();
  assert.equal(example.schemaVersion, '1.5');
  assert.equal(example.mpVariant, 'none');
  assert.equal(example.appVariant, 'none');
  assert.equal(example.desktopVariant, 'none');
  assert.equal(example.extensions, 'none');
  assert.equal(Object.hasOwn(example.overrides, 'desktopUpdaterEndpoint'), false);
  assert.equal(example.overrides.desktopUpdaterPubkey, '');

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

  // 3. 五端不可全为 none
  const allNone = validateAndNormalizeInput(
    {
      ...baseWorkspace,
      schemaVersion: '1.5',
      serverMode: 'none',
      adminWebVariant: 'none',
      mpVariant: 'none',
      appVariant: 'none',
      desktopVariant: 'none',
    },
    { hasServer: true, hasAdminWeb: true, hasDesktop: true },
  );
  assert.equal(allNone.valid, false);
  assert.ok(allNone.errors.some(e => e.includes('五端不能同时为 none')));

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
