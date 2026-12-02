/**
 * 输入契约校验与样例配置生成单元测试。
 *
 * @author Ateng
 * @since 2026-11-29
 */

import assert from 'node:assert/strict';
import test from 'node:test';
import {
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
