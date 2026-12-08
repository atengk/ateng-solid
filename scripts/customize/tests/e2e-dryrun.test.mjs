/**
 * CLI 演练（--dry-run --json）与多拓扑脱壳端到端单元测试。
 *
 * @author Ateng
 * @since 2026-11-29
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { runCli } from '../index.mjs';

function buildMinimalWorkspaceFixture(rootDir, { prerelease = false } = {}) {
  const srvDir = path.join(rootDir, 'ateng-solid-server');
  const webDir = path.join(rootDir, 'ateng-solid-admin-web');

  fs.mkdirSync(path.join(rootDir, 'scripts'), { recursive: true });
  fs.mkdirSync(path.join(rootDir, 'docs', 'agents'), { recursive: true });
  fs.mkdirSync(path.join(rootDir, 'docs', 'adr'), { recursive: true });
  fs.mkdirSync(path.join(rootDir, '.agents', 'skills', 'project-customize'), { recursive: true });
  fs.mkdirSync(path.join(rootDir, '.agents', 'skills', 'solid-admin-ux'), { recursive: true });

  fs.writeFileSync(rootDir + '/.gitignore', '/ateng-solid-server/\n/ateng-solid-admin-web/\n');
  fs.writeFileSync(path.join(rootDir, 'scripts', 'workspace.sh'), 'REPOS=("ateng-solid-server|https://github.com/atengk/ateng-solid-server.git" "ateng-solid-admin-web|https://github.com/atengk/ateng-solid-admin-web.git")\n');
  fs.writeFileSync(path.join(rootDir, 'scripts', 'solid.sh'), '# ateng-solid-server\nSERVER_DIR="$ROOT_DIR/ateng-solid-server"\nADMIN_WEB_DIR="$ROOT_DIR/ateng-solid-admin-web"\n');
  fs.writeFileSync(path.join(rootDir, 'scripts', 'README.md'), '# scripts\nateng-solid 脚本指南\nSOLID_SERVER_PORT=28100\n');
  fs.writeFileSync(path.join(rootDir, 'docs', 'agents', 'foundation-first-gate.md'), '# gate\n');
  fs.writeFileSync(path.join(rootDir, 'docs', 'agents', 'issue-tracker.md'), '-R atengk/ateng-solid\n');
  fs.writeFileSync(path.join(rootDir, 'docs', 'adr', '0001-demo.md'), '# adr\n');
  fs.writeFileSync(path.join(rootDir, '.agents', 'skills', 'project-customize', 'SKILL.md'), '# customize\n');
  fs.writeFileSync(path.join(rootDir, '.agents', 'skills', 'solid-admin-ux', 'SKILL.md'), 'Use ateng-solid docs/specs/prd/design-system.md\n');

  // Minimal server fixture
  for (const mod of ['common', 'system-api', 'system', 'auth', 'bootstrap']) {
    fs.mkdirSync(path.join(srvDir, `ateng-solid-${mod}`), { recursive: true });
    fs.writeFileSync(
      path.join(srvDir, `ateng-solid-${mod}`, 'pom.xml'),
      `<project><parent><groupId>io.github.atengk</groupId><artifactId>ateng-solid-server</artifactId></parent><artifactId>ateng-solid-${mod}</artifactId></project>\n`,
    );
  }
  const bootJavaDir = path.join(srvDir, 'ateng-solid-bootstrap', 'src', 'main', 'java', 'io', 'github', 'atengk', 'solid');
  const bootResDir = path.join(srvDir, 'ateng-solid-bootstrap', 'src', 'main', 'resources');
  const sysSqlDir = path.join(srvDir, 'ateng-solid-system', 'src', 'main', 'resources', 'db', 'migration', 'system');
  fs.mkdirSync(bootJavaDir, { recursive: true });
  fs.mkdirSync(bootResDir, { recursive: true });
  fs.mkdirSync(sysSqlDir, { recursive: true });
  fs.mkdirSync(path.join(srvDir, 'scripts'), { recursive: true });

  fs.writeFileSync(
    path.join(srvDir, 'pom.xml'),
    `<project><groupId>io.github.atengk</groupId><artifactId>ateng-solid-server</artifactId><properties><ateng-boot.version>${prerelease ? '1.2.1-SNAPSHOT' : '1.2.0'}</ateng-boot.version></properties></project>\n`,
  );
  fs.writeFileSync(
    path.join(bootJavaDir, 'SolidApplication.java'),
    'package io.github.atengk.solid;\npublic class SolidApplication {}\n',
  );
  fs.writeFileSync(
    path.join(bootResDir, 'application.yml'),
    'spring:\n  application:\n    name: ateng-solid-server\nateng:\n  boot:\n    web:\n      enabled: true\n  solid:\n    tenant:\n      enabled: false\n',
  );
  fs.writeFileSync(path.join(sysSqlDir, 'V1.0.1__system_init_seed.sql'), "VALUES ('sys.user.initPassword', 'Ateng@2026');\n");
  fs.writeFileSync(path.join(srvDir, 'scripts', 'server.sh'), 'SOLID_DB_URL=${SOLID_DB_URL}\n');

  // Minimal admin-web fixture
  fs.mkdirSync(path.join(webDir, 'src', 'config'), { recursive: true });
  fs.mkdirSync(path.join(webDir, 'src', 'styles'), { recursive: true });
  fs.mkdirSync(path.join(webDir, 'public'), { recursive: true });
  fs.writeFileSync(
    path.join(webDir, 'package.json'),
    JSON.stringify({ name: 'ateng-solid-admin-web', dependencies: { '@atengk/core': prerelease ? 'file:.yalc/@atengk/core' : '^1.1.0' } }),
  );
  fs.writeFileSync(path.join(webDir, 'src', 'config', 'brand.ts'), 'export const BRAND_CONFIG = {};\n');
  fs.writeFileSync(path.join(webDir, 'src', 'styles', 'tokens.css'), ':root {\n  --solid-primary: #1d4ed8;\n}\n');
  fs.writeFileSync(path.join(webDir, 'index.html'), '<title>ateng-solid</title>\n<meta name="description" content="d" />\n');
  fs.writeFileSync(path.join(webDir, '.env.example'), 'VITE_APP_TITLE=ateng-solid 管理后台\n');
}

test('dry-run outputs valid JSON and performs zero disk writes', async t => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'solid-dryrun-'));
  t.after(() => fs.rmSync(tmpDir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }));
  buildMinimalWorkspaceFixture(tmpDir, { prerelease: false });

  const { exitCode, report } = await runCli([
    '--cwd',
    tmpDir,
    '--slug',
    'acme-erp',
    '--package',
    'com.acme.erp',
    '--brand',
    'Acme ERP',
    '--title',
    '星辰 ERP 管理后台',
    '--dry-run',
    '--json',
  ]);

  assert.equal(exitCode, 0);
  assert.equal(report.ok, true);
  assert.equal(report.dryRun, true);
  assert.equal(report.derivedIdentity.envPrefix, 'ACME_ERP');
  assert.ok(report.plannedOps.fileUpdatesCount > 0);
  // 演练模式绝对不改盘
  assert.equal(fs.existsSync(path.join(tmpDir, 'ateng-solid-server')), true);
  assert.equal(fs.existsSync(path.join(tmpDir, 'acme-erp-server')), false);
});

test('blocks prerelease fixture when allow-prerelease is omitted and succeeds on execution with flag', async t => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'solid-exec-'));
  t.after(() => fs.rmSync(tmpDir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }));
  buildMinimalWorkspaceFixture(tmpDir, { prerelease: true });

  const blocked = await runCli([
    '--cwd',
    tmpDir,
    '--slug',
    'acme-erp',
    '--package',
    'com.acme.erp',
    '--brand',
    'Acme ERP',
    '--title',
    '星辰 ERP 管理后台',
    '--json',
  ]);
  assert.equal(blocked.exitCode, 3);
  assert.equal(blocked.report.guardReport.prereleaseBlocked, true);

  const okRes = await runCli([
    '--cwd',
    tmpDir,
    '--slug',
    'acme-erp',
    '--package',
    'com.acme.erp',
    '--brand',
    'Acme ERP',
    '--title',
    '星辰 ERP 管理后台',
    '--allow-prerelease',
    '--json',
  ]);

  assert.equal(okRes.exitCode, 0);
  assert.equal(okRes.report.ok, true);
  assert.equal(okRes.report.guardReport.foundationIntegrityOk, true);
  assert.deepEqual(okRes.report.guardReport.residualHits, []);
  assert.equal(fs.existsSync(path.join(tmpDir, 'acme-erp-server', 'acme-erp-bootstrap', 'src', 'main', 'java', 'com', 'acme', 'erp', 'AcmeErpApplication.java')), true);
  assert.equal(fs.existsSync(path.join(tmpDir, 'acme-erp-admin-web', 'public', 'favicon.svg')), true);
  assert.equal(fs.existsSync(path.join(tmpDir, '.agents', 'skills', 'project-customize')), false);
  assert.equal(fs.existsSync(path.join(tmpDir, 'docs', 'agents', 'foundation-first-gate.md')), false);
  assert.equal(fs.existsSync(path.join(tmpDir, 'docs', 'agents', 'extension-guide.md')), true);
  const rewrittenScriptsReadme = fs.readFileSync(path.join(tmpDir, 'scripts', 'README.md'), 'utf8');
  assert.ok(rewrittenScriptsReadme.includes('acme-erp'));
  assert.ok(rewrittenScriptsReadme.includes('acme-erp.sh'));
  assert.ok(!rewrittenScriptsReadme.includes('ateng-solid'));
});
