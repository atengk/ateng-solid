/**
 * 输入契约校验与样例配置生成单元测试。
 *
 * @author Ateng
 * @since 2026-11-29
 */

import assert from 'node:assert/strict';
import test from 'node:test';
import {
  SCHEMA_VERSION,
  SUPPORTED_SCHEMA_VERSIONS,
  generateExampleConfig,
  isValidPasswordPolicy,
  validateAndNormalizeInput,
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

test('validates schemaVersion 1.2, defaults example to none, and keeps 1.1 compatibility default all', () => {
  assert.equal(SCHEMA_VERSION, '1.2');
  assert.deepEqual(SUPPORTED_SCHEMA_VERSIONS, ['1.0', '1.1', '1.2']);

  const example = generateExampleConfig();
  assert.equal(example.schemaVersion, '1.2');
  assert.equal(example.extensions, 'none');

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
