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
  OFFICIAL_EXTENSIONS,
  collectExtensionExclusionPaths,
  normalizeExtensionsManifest,
  pruneFrontendExtensionAssets,
} from '../extensions-manifest.mjs';
import { OpRecorder } from '../fs-ops.mjs';
import {
  captureFoundationSnapshot,
  checkPrereleaseFoundation,
  scanResiduals,
  verifyFoundationIntegrity,
} from '../guards.mjs';
import { validateAndNormalizeInput } from '../schema.mjs';
import { renderRootComposeCloudYaml, renderRootDeployEnvExample } from '../templates/runtime-and-deploy.mjs';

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
    '{"dependencies":{"@wot-ui/ui":"^2.6.0","@dcloudio/uni-app":"file:.yalc/uni-app-local"}}',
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

test('enforces all 6 desktop React/Rust guards: anchors, prerelease Cargo path, ignored files, solid:// & --solid-desktop-* exemptions', t => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'solid-desktop-guard-'));
  t.after(() => fs.rmSync(tmpDir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }));

  const desktopDir = path.join(tmpDir, 'desktop');
  fs.mkdirSync(path.join(desktopDir, 'src', 'styles'), { recursive: true });
  fs.mkdirSync(path.join(desktopDir, 'src', 'bridge'), { recursive: true });
  fs.mkdirSync(path.join(desktopDir, 'src-tauri', 'src'), { recursive: true });
  fs.mkdirSync(path.join(desktopDir, 'src-tauri', 'gen', 'schemas'), { recursive: true });

  fs.writeFileSync(
    path.join(desktopDir, 'package.json'),
    JSON.stringify({
      name: 'acme-desk-desktop',
      dependencies: {
        react: '^19.3.1',
        '@base-ui/react': '^1.10.0',
        '@tauri-apps/api': '^2.13.0',
      },
    }),
  );
  fs.writeFileSync(
    path.join(desktopDir, 'src-tauri', 'Cargo.toml'),
    `[package]
name = "acme-desk-desktop"
[build-dependencies]
tauri-build = { version = "2" }
[dependencies]
tauri = { version = "2" }
# local_dev = { path = "../ignored-comment-crate" }
# === EXT:WORKSPACE:START ===
# extension block
# === EXT:WORKSPACE:END ===
`,
  );
  fs.writeFileSync(
    path.join(desktopDir, 'src', 'styles', 'tokens.css'),
    ':root { --solid-desktop-primary: #0f766e; color: var(--solid-desktop-brand); }\n',
  );
  fs.writeFileSync(
    path.join(desktopDir, 'src', 'bridge', 'events.ts'),
    "export const EVT = 'solid://theme-changed';\n",
  );
  fs.writeFileSync(
    path.join(desktopDir, 'src-tauri', 'src', 'lib.rs'),
    'pub const EVT: &str = "solid://auth-expired";\n// === EXT:WORKSPACE:START ===\n// workspace\n// === EXT:WORKSPACE:END ===\n',
  );
  // 应被忽略的文件与目录（不触发残留误报）
  fs.writeFileSync(path.join(desktopDir, 'src-tauri', 'Cargo.lock'), 'name = "ateng-solid-desktop"\n');
  fs.writeFileSync(path.join(desktopDir, 'src-tauri', 'tauri.local.conf.json'), '{"productName":"Ateng Solid"}\n');
  fs.writeFileSync(path.join(desktopDir, 'src-tauri', 'gen', 'schemas', 'desktop-schema.json'), '{"solid-desktop":true}\n');
  fs.writeFileSync(path.join(desktopDir, 'src-tauri', 'signing.key'), 'ateng_solid_desktop_lib\n');

  // 1. 注释掉的 path = "../" 不应误拦；未注释的 Cargo.toml 本地 path 依赖与 package.json yalc 必须拦截
  const cleanPre = checkPrereleaseFoundation({ desktopDir }, false, {
    serverMode: 'none',
    adminWebVariant: 'none',
    desktopVariant: 'desktop',
  });
  assert.equal(cleanPre.blocked, false);

  fs.appendFileSync(
    path.join(desktopDir, 'src-tauri', 'Cargo.toml'),
    '\nlocal_helper = { path = "../local-crate" }\n',
  );
  const cargoBlocked = checkPrereleaseFoundation({ desktopDir }, false, {
    serverMode: 'none',
    adminWebVariant: 'none',
    desktopVariant: 'desktop',
  });
  assert.equal(cargoBlocked.blocked, true);
  assert.equal(cargoBlocked.hits.length, 1);

  const cargoAllowed = checkPrereleaseFoundation({ desktopDir }, true, {
    serverMode: 'none',
    adminWebVariant: 'none',
    desktopVariant: 'desktop',
  });
  assert.equal(cargoAllowed.blocked, false);
  assert.equal(cargoAllowed.bypassed, true);

  // 2. DESKTOP_ANCHORS 快照覆盖 react / @base-ui/react / @tauri-apps/api / tauri-build / tauri =
  const snap = captureFoundationSnapshot({ desktopDir, keepDesktop: true });
  assert.ok(snap.react >= 1);
  assert.ok(snap['@base-ui/react'] >= 1);
  assert.ok(snap['@tauri-apps/api'] >= 1);
  assert.ok(snap['tauri-build'] >= 1);
  assert.ok(snap['tauri ='] >= 1);
  assert.equal(verifyFoundationIntegrity(snap, snap).ok, true);

  // 3. 残留扫描放行 solid://、--solid-desktop-*、Cargo.lock、gen/、*.key，精准捕获原厂桌面残留
  const { config } = validateAndNormalizeInput(
    {
      schemaVersion: '1.5',
      mode: 'full',
      topology: 'single',
      extensions: 'none',
      projectSlug: 'acme-desk',
      brandShortName: 'Acme Desk',
      overrides: { desktopIdentifier: 'com.acme.desk' },
    },
    { contextMode: 'single-desktop', hasServer: false, hasAdminWeb: false, hasDesktop: true },
  );
  const id = deriveIdentity(config);
  assert.deepEqual(scanResiduals([desktopDir], id), []);

  fs.writeFileSync(
    path.join(desktopDir, 'src-tauri', 'src', 'leak.rs'),
    'const A: &str = "ateng_solid_desktop_lib";\nconst B: &str = "solid-desktop";\nconst C: &str = "AtengSolidDesktop";\n',
  );
  const leakHits = scanResiduals([desktopDir], id);
  assert.equal(leakHits.length, 3);
  assert.deepEqual(
    leakHits.map(h => h.match),
    ['ateng_solid_desktop_lib', 'solid-desktop', 'AtengSolidDesktop'],
  );
});

test('declares 7 desktop extension domains, prunes JS/Rust/TOML fences & exclusive deps, and aligns Compose/E2E manifests', t => {
  const specs = normalizeExtensionsManifest(OFFICIAL_EXTENSIONS);
  const desktopIds = ['desktop', 'workspace', 'notice', 'workflow', 'file', 'document', 'task-center'];
  for (const extId of desktopIds) {
    const spec = specs.find(s => s.id === extId);
    assert.ok(spec, `缺少桌面扩展声明: ${extId}`);
    assert.deepEqual(spec.desktop.moduleDirs, [`src/modules/ext-${extId}`]);
    assert.equal(spec.desktop.extraPaths.length, 4);
    assert.equal(spec.desktop.jsMarkerBlocks.length, 2);
    assert.equal(spec.desktop.rustMarkerBlocks.length, 2);
    assert.equal(spec.desktop.tomlMarkerBlocks.length, 1);
  }
  const wsSpec = specs.find(s => s.id === 'workspace');
  const docSpec = specs.find(s => s.id === 'document');
  assert.equal(wsSpec.desktop.packageDependencies.length, 6);
  assert.deepEqual(docSpec.desktop.packageDependencies, ['pdfjs-dist']);

  // 校验 collectExtensionExclusionPaths 支持 desktop 作用域
  const desktopExcl = collectExtensionExclusionPaths([wsSpec], 'desktop');
  assert.ok(desktopExcl.includes('/src/modules/ext-workspace'));
  assert.ok(desktopExcl.includes('/src-tauri/src/modules/ext_workspace.rs'));

  // 校验 pruneFrontendExtensionAssets 对 desktop 作用域的 JS/Rust/TOML 围栏与独占依赖物理裁剪
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'solid-desktop-prune-'));
  t.after(() => fs.rmSync(tmpDir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }));
  fs.mkdirSync(path.join(tmpDir, 'src', 'modules', 'ext-workspace'), { recursive: true });
  fs.mkdirSync(path.join(tmpDir, 'src', 'app'), { recursive: true });
  fs.mkdirSync(path.join(tmpDir, 'src', 'bridge'), { recursive: true });
  fs.mkdirSync(path.join(tmpDir, 'src-tauri', 'src', 'modules'), { recursive: true });
  fs.mkdirSync(path.join(tmpDir, 'src-tauri', 'capabilities'), { recursive: true });
  fs.mkdirSync(path.join(tmpDir, 'test', 'modules'), { recursive: true });

  fs.writeFileSync(path.join(tmpDir, 'src', 'modules', 'ext-workspace', 'index.ts'), 'export const ws = 1;\n');
  fs.writeFileSync(path.join(tmpDir, 'src', 'bridge', 'ext-workspace.ts'), 'export const b = 1;\n');
  fs.writeFileSync(path.join(tmpDir, 'src-tauri', 'src', 'modules', 'ext_workspace.rs'), 'pub fn init() {}\n');
  fs.writeFileSync(path.join(tmpDir, 'src-tauri', 'capabilities', 'ext-workspace.json'), '{}\n');
  fs.writeFileSync(path.join(tmpDir, 'test', 'modules', 'ext-workspace.test.tsx'), 'export {};\n');
  fs.writeFileSync(
    path.join(tmpDir, 'src', 'app', 'extension-wiring.ts'),
    'export const wiring = [\n// === EXT:WORKSPACE:START ===\n  "workspace",\n// === EXT:WORKSPACE:END ===\n];\n',
  );
  fs.writeFileSync(
    path.join(tmpDir, 'src', 'bridge', 'index.ts'),
    '// === EXT:WORKSPACE:START ===\nexport * from "./ext-workspace";\n// === EXT:WORKSPACE:END ===\n',
  );
  fs.writeFileSync(
    path.join(tmpDir, 'src-tauri', 'src', 'modules', 'mod.rs'),
    '// === EXT:WORKSPACE:START ===\npub mod ext_workspace;\n// === EXT:WORKSPACE:END ===\n',
  );
  fs.writeFileSync(
    path.join(tmpDir, 'src-tauri', 'src', 'lib.rs'),
    '// === EXT:WORKSPACE:START ===\n// workspace cmd\n// === EXT:WORKSPACE:END ===\n',
  );
  fs.writeFileSync(
    path.join(tmpDir, 'src-tauri', 'Cargo.toml'),
    '[dependencies]\ntauri = "2"\n# === EXT:WORKSPACE:START ===\n# ws dep\n# === EXT:WORKSPACE:END ===\n',
  );
  fs.writeFileSync(
    path.join(tmpDir, 'package.json'),
    JSON.stringify(
      {
        name: 'ateng-solid-desktop',
        dependencies: {
          react: '^19.3.1',
          '@tiptap/react': '^3.35.3',
          'pdfjs-dist': '^6.5.438',
        },
      },
      null,
      2,
    ),
  );

  const ops = new OpRecorder({ dryRun: false });
  pruneFrontendExtensionAssets(tmpDir, [wsSpec], 'desktop', ops);
  assert.equal(fs.existsSync(path.join(tmpDir, 'src', 'modules', 'ext-workspace')), false);
  assert.equal(fs.existsSync(path.join(tmpDir, 'src-tauri', 'capabilities', 'ext-workspace.json')), false);
  assert.equal(fs.existsSync(path.join(tmpDir, 'test', 'modules', 'ext-workspace.test.tsx')), false);
  assert.equal(fs.readFileSync(path.join(tmpDir, 'src', 'app', 'extension-wiring.ts'), 'utf8').includes('EXT:WORKSPACE'), false);
  assert.equal(fs.readFileSync(path.join(tmpDir, 'src-tauri', 'src', 'modules', 'mod.rs'), 'utf8').includes('ext_workspace'), false);
  assert.equal(fs.readFileSync(path.join(tmpDir, 'src-tauri', 'Cargo.toml'), 'utf8').includes('EXT:WORKSPACE'), false);
  const prunedPkg = JSON.parse(fs.readFileSync(path.join(tmpDir, 'package.json'), 'utf8'));
  assert.equal(prunedPkg.dependencies['@tiptap/react'], undefined);
  assert.equal(prunedPkg.dependencies['pdfjs-dist'], '^6.5.438');

  // 校验 3 组 Spec 13A Compose 环境变量在动态模板对称透传与按需裁剪
  const fullAllId = deriveIdentity(
    validateAndNormalizeInput({
      schemaVersion: '1.5',
      mode: 'full',
      topology: 'polyrepo',
      serverMode: 'both',
      adminWebVariant: 'both',
      extensions: 'all',
      projectSlug: 'acme-erp',
      javaPackage: 'com.acme.erp',
      brandShortName: 'Acme ERP',
      appTitle: '星辰后台',
    }).config,
  );
  const fullEnv = renderRootDeployEnvExample(fullAllId);
  assert.match(fullEnv, /^# ACME_ERP_CORS_ALLOWED_CUSTOM_SCHEMES=$/m);
  assert.match(fullEnv, /^ACME_ERP_EXT_SSO_SERVER_ALLOWED_CUSTOM_SCHEMES=$/m);
  assert.match(fullEnv, /^ACME_ERP_EXT_FILE_SHARE_GW_REPLENISH=30$/m);
  assert.match(fullEnv, /^ACME_ERP_EXT_FILE_SHARE_GW_BURST=60$/m);
  const fullCloudYaml = renderRootComposeCloudYaml(fullAllId);
  assert.ok(fullCloudYaml.includes('ACME_ERP_EXT_FILE_SHARE_GW_REPLENISH'));
  assert.ok(fullCloudYaml.includes('ACME_ERP_EXT_FILE_SHARE_GW_BURST'));

  const fullNoneId = deriveIdentity(
    validateAndNormalizeInput({
      schemaVersion: '1.5',
      mode: 'full',
      topology: 'polyrepo',
      serverMode: 'both',
      adminWebVariant: 'both',
      extensions: 'none',
      projectSlug: 'acme-erp',
      javaPackage: 'com.acme.erp',
      brandShortName: 'Acme ERP',
      appTitle: '星辰后台',
    }).config,
  );
  assert.equal(renderRootComposeCloudYaml(fullNoneId).includes('EXT:FILE_COMPOSE'), false);

  // 校验实仓全部 desktop/workspace/file/notice/workflow/document e2e.extraPaths 均真实存在
  const realRoot = path.resolve(import.meta.dirname, '..', '..', '..');
  for (const extId of ['desktop', 'workspace', 'file', 'notice', 'workflow', 'document']) {
    const spec = specs.find(s => s.id === extId);
    assert.ok(spec.e2e.extraPaths.length >= 5, `${extId} 应登记完整 e2e.extraPaths`);
    for (const rel of spec.e2e.extraPaths) {
      assert.equal(fs.existsSync(path.join(realRoot, rel)), true, `${extId}.e2e.extraPaths 路径不存在: ${rel}`);
    }
  }
});
