/**
 * 前置未锁版防呆与事后双红线守卫单元测试。
 *
 * @author Ateng
 * @since 2026-11-29
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { deriveIdentity } from '../derive.mjs';
import {
  captureFoundationSnapshot,
  checkPrereleaseFoundation,
  scanResiduals,
  verifyFoundationIntegrity,
} from '../guards.mjs';
import { validateAndNormalizeInput } from '../schema.mjs';

test('blocks prerelease SNAPSHOT and yalc dependencies unless allowPrerelease is true', t => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'solid-guard-test-'));
  t.after(() => fs.rmSync(tmpDir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }));

  const srvDir = path.join(tmpDir, 'server');
  const webDir = path.join(tmpDir, 'web');
  fs.mkdirSync(srvDir, { recursive: true });
  fs.mkdirSync(webDir, { recursive: true });
  fs.writeFileSync(path.join(srvDir, 'pom.xml'), '<properties><ateng-boot.version>1.2.1-SNAPSHOT</ateng-boot.version></properties>');
  fs.writeFileSync(path.join(webDir, 'package.json'), '{"dependencies":{"@atengk/core":"file:.yalc/@atengk/core"}}');

  const blocked = checkPrereleaseFoundation({ serverDir: srvDir, adminWebDir: webDir }, false);
  assert.equal(blocked.blocked, true);
  assert.equal(blocked.hits.length, 2);

  const allowed = checkPrereleaseFoundation({ serverDir: srvDir, adminWebDir: webDir }, true);
  assert.equal(allowed.blocked, false);
  assert.equal(allowed.bypassed, true);
});

test('verifies foundation integrity and catches residual solid identifiers while ignoring allowed tokens', t => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'solid-res-test-'));
  t.after(() => fs.rmSync(tmpDir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }));

  const srcDir = path.join(tmpDir, 'src');
  fs.mkdirSync(srcDir, { recursive: true });
  fs.writeFileSync(
    path.join(srcDir, 'Demo.java'),
    `// ateng-boot-bom io.github.atengk.boot.core ateng.boot.web
// 允许保留 sys_user 与 --solid-primary 与 @author Ateng
public class Demo {}
`,
  );

  const before = captureFoundationSnapshot([tmpDir]);
  const after = captureFoundationSnapshot([tmpDir]);
  assert.equal(verifyFoundationIntegrity(before, after).ok, true);

  const { config } = validateAndNormalizeInput({
    mode: 'full',
    topology: 'polyrepo',
    projectSlug: 'acme-erp',
    javaPackage: 'com.acme.erp',
    brandShortName: 'Acme ERP',
    appTitle: '星辰 ERP 管理后台',
  });
  const id = deriveIdentity(config);

  assert.equal(scanResiduals([tmpDir], id).length, 0);

  fs.writeFileSync(path.join(srcDir, 'Leak.ts'), 'const title = "ateng-solid";\nconst pwd = "Ateng@2026";\n');
  const hits = scanResiduals([tmpDir], id);
  assert.equal(hits.length, 2);
});

test('brand mode scanResiduals ignores Ateng@Test2026 and docs/ while catching runtime Ateng@2026 leaks', t => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'solid-brand-guard-'));
  t.after(() => fs.rmSync(tmpDir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }));

  const docsDir = path.join(tmpDir, 'docs', 'specs');
  const srcDir = path.join(tmpDir, 'src', 'test');
  fs.mkdirSync(docsDir, { recursive: true });
  fs.mkdirSync(srcDir, { recursive: true });

  fs.writeFileSync(path.join(docsDir, 'history.md'), 'legacy Ateng@2026\n');
  fs.writeFileSync(path.join(srcDir, 'Fixture.java'), 'String pass = "Ateng@Test2026";\n');

  const { config } = validateAndNormalizeInput({
    mode: 'brand',
    topology: 'polyrepo',
    projectSlug: 'star-oa',
    brandShortName: 'Star OA',
    appTitle: '星耀协同办公',
    overrides: { initPassword: 'StarInit@2026' },
  });
  const id = deriveIdentity(config);

  assert.equal(scanResiduals([tmpDir], id).length, 0);

  fs.writeFileSync(path.join(srcDir, 'V1.0.1__seed.sql'), "VALUES ('Ateng@2026');\n");
  const hits = scanResiduals([tmpDir], id);
  assert.equal(hits.length, 1);
  assert.equal(hits[0].match, 'Ateng@2026');
});

test('checks mp anchors, blocks mp local deps and exempts --solid-mp- CSS variables while catching solid-mp leaks', t => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'solid-mp-guard-'));
  t.after(() => fs.rmSync(tmpDir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }));

  const mpDir = path.join(tmpDir, 'mp');
  fs.mkdirSync(path.join(mpDir, 'src', 'styles'), { recursive: true });
  fs.writeFileSync(
    path.join(mpDir, 'package.json'),
    '{"dependencies":{"@wot-ui/ui":"^2.6.0","@dcloudio/uni-app":"file:.yalc/@dcloudio/uni-app"}}',
  );
  fs.writeFileSync(
    path.join(mpDir, 'src', 'styles', 'main.scss'),
    ':root { --solid-mp-primary: #1d4ed8; color: var(--solid-mp-primary); }\n',
  );

  const blocked = checkPrereleaseFoundation({ mpDir }, false, { serverMode: 'none', adminWebVariant: 'none', mpVariant: 'mp' });
  assert.equal(blocked.blocked, true);
  assert.equal(blocked.hits.length, 1);

  const snap = captureFoundationSnapshot({ mpDir, keepMp: true });
  assert.equal(snap['@wot-ui/ui'], 1);
  assert.equal(snap['@dcloudio/uni-app'], 1);
  assert.equal(verifyFoundationIntegrity(snap, snap).ok, true);

  const { config } = validateAndNormalizeInput(
    {
      schemaVersion: '1.3',
      mode: 'full',
      topology: 'single',
      extensions: 'member',
      projectSlug: 'nova-mp',
      brandShortName: 'Nova',
    },
    { contextMode: 'single-mp', hasServer: false, hasAdminWeb: false, hasMp: true },
  );
  const id = deriveIdentity(config);
  assert.deepEqual(scanResiduals([mpDir], id), []);

  fs.writeFileSync(path.join(mpDir, 'src', 'leak.ts'), "export const prefix = 'solid-mp';\n");
  const leakHits = scanResiduals([mpDir], id);
  assert.equal(leakHits.length, 1);
  assert.equal(leakHits[0].match, 'solid-mp');
});
