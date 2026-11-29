/**
 * 上游底座哨兵保护替换与 Spring YAML 嵌套配置块重组单元测试。
 *
 * @author Ateng
 * @since 2026-11-29
 */

import assert from 'node:assert/strict';
import test from 'node:test';
import { rewriteSolidConfigYamlBlock, safeReplaceWithProtection } from '../fs-ops.mjs';

test('protects upstream foundation references and @author Ateng during aggressive replacements', () => {
  const input = `
package io.github.atengk.solid.system;

import io.github.atengk.boot.core.model.Result;
import io.github.atengk.boot.satoken.annotation.Anonymous;
import io.github.atengk.solid.common.constant.SolidConstants;
// @author Ateng
// ateng-boot 与 ateng-cloud 以及 @atengk/element-plus 的 AtengTable 严禁篡改
// 默认密码 Ateng@2026 应当替换，环境变量 SOLID_DB_HOST 应当替换
public class Sample {
  String app = "ateng-solid-bootstrap";
}
`;

  const output = safeReplaceWithProtection(
    input,
    [
      [/\bSolidConstants\b/g, 'AcmeErpConstants'],
      [/io\.github\.atengk\.solid/g, 'com.acme.erp'],
      [/ateng-solid-bootstrap/g, 'acme-erp-bootstrap'],
      [/Ateng@2026/g, 'ChangeMe@2026'],
      [/\bSOLID_([A-Z0-9_]+)\b/g, 'ACME_ERP_$1'],
    ],
    { replaceAuthor: false },
  );

  assert.ok(output.includes('package com.acme.erp.system;'));
  assert.ok(output.includes('import com.acme.erp.common.constant.AcmeErpConstants;'));
  assert.ok(output.includes('String app = "acme-erp-bootstrap";'));
  assert.ok(output.includes('ChangeMe@2026'));
  assert.ok(output.includes('ACME_ERP_DB_HOST'));

  // 严禁被误伤的上游底座与原作者署名
  assert.ok(output.includes('import io.github.atengk.boot.core.model.Result;'));
  assert.ok(output.includes('import io.github.atengk.boot.satoken.annotation.Anonymous;'));
  assert.ok(output.includes('ateng-boot'));
  assert.ok(output.includes('ateng-cloud'));
  assert.ok(output.includes('@atengk/element-plus'));
  assert.ok(output.includes('AtengTable'));
  assert.ok(output.includes('@author Ateng'));
});

test('protects ateng-boot-* POM dependencies while replacing internal groupId', () => {
  const pom = `<dependencies>
    <dependency>
        <groupId>io.github.atengk</groupId>
        <artifactId>ateng-solid-common</artifactId>
    </dependency>
    <dependency>
        <groupId>io.github.atengk</groupId>
        <artifactId>ateng-boot-web</artifactId>
    </dependency>
    <dependency>
        <groupId>io.github.atengk</groupId>
        <artifactId>ateng-boot-bom</artifactId>
        <version>\${ateng-boot.version}</version>
        <type>pom</type>
        <scope>import</scope>
    </dependency>
</dependencies>`;

  const next = safeReplaceWithProtection(pom, [
    [/<groupId>io\.github\.atengk<\/groupId>/g, '<groupId>com.acme</groupId>'],
    [/ateng-solid-common/g, 'acme-erp-common'],
  ]);

  assert.ok(next.includes('<groupId>com.acme</groupId>\n        <artifactId>acme-erp-common</artifactId>'));
  assert.ok(next.includes('<groupId>io.github.atengk</groupId>\n        <artifactId>ateng-boot-web</artifactId>'));
  assert.ok(next.includes('<groupId>io.github.atengk</groupId>\n        <artifactId>ateng-boot-bom</artifactId>'));
});

test('extracts ateng.solid YAML block out of ateng: while preserving ateng.boot', () => {
  const yaml = `ateng:
  boot:
    web:
      trace:
        enabled: true
  solid:
    tenant:
      enabled: false
    init:
      super-admin-username: superadmin

logging:
  level:
    root: INFO
`;

  const next = rewriteSolidConfigYamlBlock(yaml, 'acme.erp');
  assert.ok(next.includes('ateng:\n  boot:\n    web:'));
  assert.ok(!next.includes('\n  solid:\n'));
  assert.ok(next.includes('acme:\n  erp:\n    tenant:\n      enabled: false\n    init:\n      super-admin-username: superadmin'));
  assert.ok(next.includes('logging:\n  level:\n    root: INFO'));
});
