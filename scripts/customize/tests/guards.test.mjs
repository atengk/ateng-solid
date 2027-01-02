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
import { customizeAdminWebVben } from '../adapters/admin-web-vben.mjs';
import { deriveIdentity } from '../derive.mjs';
import {
  OFFICIAL_EXTENSIONS,
  SHARED_FOUNDATION_ASSETS,
  collectExtensionExclusionPaths,
  normalizeExtensionsManifest,
  normalizeSharedFoundationAssets,
  pruneFrontendExtensionAssets,
  resolvePrunedSharedAssets,
} from '../extensions-manifest.mjs';
import { OpRecorder, cleanupCustomizerTools } from '../fs-ops.mjs';
import {
  captureFoundationSnapshot,
  checkPrereleaseFoundation,
  scanResiduals,
  verifyFoundationIntegrity,
} from '../guards.mjs';
import { validateAndNormalizeInput } from '../schema.mjs';
import {
  renderRootComposeCloudYaml,
  renderRootComposeYaml,
  renderRootDeployEnvExample,
} from '../templates/runtime-and-deploy.mjs';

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

  const ops = new OpRecorder(tmpDir, false);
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

test('declares 23rd portal extension, 5th vben-markdown-sanitize shared asset 4-state reference counting, and 7-repo cleanup', t => {
  const specs = normalizeExtensionsManifest(OFFICIAL_EXTENSIONS);
  const sharedAssets = normalizeSharedFoundationAssets(SHARED_FOUNDATION_ASSETS);
  assert.equal(specs.length, 24);
  assert.equal(sharedAssets.length, 5);

  const aiSpec = specs.find(s => s.id === 'ai');
  const portalSpec = specs.find(s => s.id === 'portal');
  const vbenShared = sharedAssets.find(a => a.id === 'vben-markdown-sanitize');
  assert.ok(aiSpec && portalSpec && vbenShared);

  // 1. 核验共享资产迁出与 portal 扩展关键资产清单完整度
  assert.deepEqual(vbenShared.owners, ['ai', 'portal']);
  assert.deepEqual(vbenShared.adminWebVbenPackageDependencies, ['markdown-it', 'dompurify']);
  assert.deepEqual(vbenShared.adminWebVbenCspellWords, ['dompurify']);
  assert.deepEqual(aiSpec.adminWebVben.packageDependencies, []);
  assert.equal(aiSpec.adminWebVben.cspellWords.includes('dompurify'), false);

  assert.deepEqual(portalSpec.server.mavenModules, ['ateng-solid-ext-portal']);
  assert.equal(portalSpec.server.hostDependencies.length, 2);
  assert.equal(portalSpec.server.extraPaths.length, 7);
  assert.deepEqual(portalSpec.server.classSuffixes, ['ExtPortalProperties']);
  assert.equal(portalSpec.server.yamlMarkerBlocks.length, 12);
  assert.equal(portalSpec.server.javaMarkerBlocks.length, 2);
  assert.deepEqual(portalSpec.server.gatewayRouteIds, [
    'solid-ext-portal-public-write',
    'solid-ext-portal-public-read',
    'solid-ext-portal-admin',
  ]);
  assert.deepEqual(portalSpec.server.gatewayExcludePaths, ['/portal/**']);
  assert.deepEqual(portalSpec.adminWeb.moduleDirs, ['src/modules/ext-portal']);
  assert.deepEqual(portalSpec.adminWeb.extraPaths, ['tests/extensions/extPortalViews.spec.ts']);
  assert.deepEqual(portalSpec.adminWeb.jsMarkerBlocks, [
    { fileRelPath: 'tests/extensions/extensionArchitecture.spec.ts', markerId: 'PORTAL_CFG' },
  ]);
  assert.deepEqual(portalSpec.adminWeb.packageDependencies, ['@atengk/editor-vue']);
  assert.deepEqual(portalSpec.adminWebVben.moduleDirs, ['apps/web-solid/src/modules/ext-portal']);
  assert.deepEqual(portalSpec.adminWebVben.cspellWords, []);
  assert.equal(portalSpec.compose.envVars.length, 10);
  assert.equal(portalSpec.e2e.extraPaths.length, 7);

  // 核验实仓 portal e2e.extraPaths 路径全部真实存在
  const realRoot = path.resolve(import.meta.dirname, '..', '..', '..');
  for (const rel of portalSpec.e2e.extraPaths) {
    assert.equal(fs.existsSync(path.join(realRoot, rel)), true, `portal.e2e.extraPaths 路径不存在: ${rel}`);
  }

  // 2. 四态引用计数（ai × portal）与 VBen package.json / pnpm-workspace.yaml / cspell.json 真实裁剪
  const allIds = specs.map(s => s.id);
  assert.equal(
    resolvePrunedSharedAssets(['ai', 'portal'], sharedAssets, { allExtensionIds: allIds }).some(
      a => a.id === 'vben-markdown-sanitize',
    ),
    false,
  );
  assert.equal(
    resolvePrunedSharedAssets(['portal'], sharedAssets, { allExtensionIds: allIds }).some(
      a => a.id === 'vben-markdown-sanitize',
    ),
    false,
  );
  assert.equal(
    resolvePrunedSharedAssets(['ai'], sharedAssets, { allExtensionIds: allIds }).some(
      a => a.id === 'vben-markdown-sanitize',
    ),
    false,
  );
  assert.equal(
    resolvePrunedSharedAssets([], sharedAssets, { allExtensionIds: allIds }).some(
      a => a.id === 'vben-markdown-sanitize',
    ),
    true,
  );

  const runVbenMatrixCase = selectedExts => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'solid-vben-shared-'));
    t.after(() => fs.rmSync(tmpDir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }));

    fs.mkdirSync(path.join(tmpDir, 'apps', 'web-solid', 'src', 'modules', 'ext-ai'), { recursive: true });
    fs.mkdirSync(path.join(tmpDir, 'apps', 'web-solid', 'src', 'modules', 'ext-portal'), { recursive: true });
    fs.writeFileSync(
      path.join(tmpDir, 'package.json'),
      JSON.stringify({ name: 'ateng-solid-admin-web-vben', private: true }, null, 2),
    );
    fs.writeFileSync(
      path.join(tmpDir, 'apps', 'web-solid', 'package.json'),
      JSON.stringify(
        {
          name: '@ateng-solid/web-solid',
          dependencies: {
            dompurify: 'catalog:',
            'markdown-it': 'catalog:',
            vue: 'catalog:',
          },
        },
        null,
        2,
      ),
    );
    fs.writeFileSync(
      path.join(tmpDir, 'pnpm-workspace.yaml'),
      'packages:\n  - apps/*\ncatalog:\n  dompurify: ^3.5.1\n  markdown-it: ^15.1.0\n  vue: ^3.5.0\n',
    );
    fs.writeFileSync(
      path.join(tmpDir, 'cspell.json'),
      JSON.stringify({ words: ['dompurify', 'extai', 'milvus', 'vben'] }, null, 2),
    );
    fs.writeFileSync(path.join(tmpDir, 'apps', 'web-solid', 'src', 'modules', 'ext-ai', 'index.ts'), 'export {};\n');
    fs.writeFileSync(
      path.join(tmpDir, 'apps', 'web-solid', 'src', 'modules', 'ext-portal', 'index.ts'),
      'export {};\n',
    );

    const { config } = validateAndNormalizeInput(
      {
        schemaVersion: '1.6',
        mode: 'full',
        topology: 'single',
        extensions: selectedExts,
        projectSlug: 'acme-erp',
        brandShortName: 'Acme ERP',
        appTitle: 'Acme 后台',
      },
      { contextMode: 'single-admin-web-vben', hasServer: false, hasAdminWeb: true },
    );
    const id = deriveIdentity(config);
    const ops = new OpRecorder(tmpDir, false);
    customizeAdminWebVben(tmpDir, id, ops, []);

    const appPkg = JSON.parse(fs.readFileSync(path.join(tmpDir, 'apps', 'web-admin', 'package.json'), 'utf8'));
    const wsYaml = fs.readFileSync(path.join(tmpDir, 'pnpm-workspace.yaml'), 'utf8');
    const cspell = JSON.parse(fs.readFileSync(path.join(tmpDir, 'cspell.json'), 'utf8'));
    return { appPkg, wsYaml, cspell, tmpDir };
  };

  // 单裁 ai、保留 portal：共享依赖与 dompurify 词条必须保留，ai 专属词条被清除
  const onlyPortal = runVbenMatrixCase('portal');
  assert.equal(onlyPortal.appPkg.dependencies['markdown-it'], 'catalog:');
  assert.equal(onlyPortal.appPkg.dependencies.dompurify, 'catalog:');
  assert.ok(onlyPortal.wsYaml.includes('markdown-it:'));
  assert.ok(onlyPortal.wsYaml.includes('dompurify:'));
  assert.equal(onlyPortal.cspell.words.includes('dompurify'), true);
  assert.equal(onlyPortal.cspell.words.includes('extai'), false);
  assert.equal(fs.existsSync(path.join(onlyPortal.tmpDir, 'apps', 'web-admin', 'src', 'modules', 'ext-ai')), false);
  assert.equal(fs.existsSync(path.join(onlyPortal.tmpDir, 'apps', 'web-admin', 'src', 'modules', 'ext-portal')), true);

  // 单裁 portal、保留 ai：共享依赖与 dompurify 词条必须保留
  const onlyAi = runVbenMatrixCase('ai');
  assert.equal(onlyAi.appPkg.dependencies['markdown-it'], 'catalog:');
  assert.equal(onlyAi.appPkg.dependencies.dompurify, 'catalog:');
  assert.equal(onlyAi.cspell.words.includes('dompurify'), true);
  assert.equal(onlyAi.cspell.words.includes('extai'), true);
  assert.equal(fs.existsSync(path.join(onlyAi.tmpDir, 'apps', 'web-admin', 'src', 'modules', 'ext-portal')), false);

  // 双裁 ai 与 portal：引用归零，全量净除共享依赖、catalog 与 dompurify 词条
  const neither = runVbenMatrixCase('none');
  assert.equal(neither.appPkg.dependencies['markdown-it'], undefined);
  assert.equal(neither.appPkg.dependencies.dompurify, undefined);
  assert.equal(neither.appPkg.dependencies.vue, 'catalog:');
  assert.equal(neither.wsYaml.includes('markdown-it:'), false);
  assert.equal(neither.wsYaml.includes('dompurify:'), false);
  assert.equal(neither.cspell.words.includes('dompurify'), false);
  assert.equal(neither.cspell.words.includes('extai'), false);
  assert.equal(neither.cspell.words.includes('vben'), true);

  // 3. 验证 cleanupCustomizerTools 覆盖第 7 仓 portalWebFinalDir
  const cleanRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'solid-portal-cleanup-'));
  t.after(() => fs.rmSync(cleanRoot, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }));
  const portalFinal = path.join(cleanRoot, 'acme-erp-portal-web');
  fs.mkdirSync(path.join(portalFinal, 'scripts', 'customize'), { recursive: true });
  fs.writeFileSync(path.join(portalFinal, 'scripts', 'customize.sh'), '#!/usr/bin/env bash\n');
  fs.writeFileSync(path.join(portalFinal, 'scripts', 'customize', 'index.mjs'), 'export {};\n');

  const cleanupOps = new OpRecorder(cleanRoot, false);
  const cleanupId = deriveIdentity(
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
        appTitle: 'Acme 官网',
      },
      { hasServer: true, hasAdminWeb: false, hasPortalWeb: true },
    ).config,
  );
  cleanupCustomizerTools(
    {
      mode: 'workspace',
      rootDir: cleanRoot,
      portalWebDir: path.join(cleanRoot, 'ateng-solid-portal-web'),
    },
    cleanupId,
    cleanupOps,
  );
  assert.equal(fs.existsSync(path.join(portalFinal, 'scripts', 'customize.sh')), false);
  assert.equal(fs.existsSync(path.join(portalFinal, 'scripts', 'customize')), false);
});

test('enforces v1.6 portal-web guards: anchors snapshot, prerelease local deps, ignored dirs/envs, and solid-portal residual boundary', t => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'solid-portal-guard-'));
  t.after(() => fs.rmSync(tmpDir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }));

  const portalDir = path.join(tmpDir, 'portal');
  fs.mkdirSync(path.join(portalDir, 'app', 'styles'), { recursive: true });
  fs.mkdirSync(path.join(portalDir, 'scripts'), { recursive: true });
  fs.mkdirSync(path.join(portalDir, '.react-router', 'types'), { recursive: true });
  fs.mkdirSync(path.join(portalDir, 'build', 'server'), { recursive: true });

  fs.writeFileSync(
    path.join(portalDir, 'package.json'),
    JSON.stringify({
      name: 'acme-erp-portal-web',
      dependencies: {
        react: '^19.3.1',
        'react-dom': '^19.3.1',
        'react-router': '^8.5.5',
        '@react-router/node': '^8.5.5',
        '@react-router/express': '^8.5.5',
        '@base-ui/react': '^1.10.0',
      },
    }),
  );
  fs.writeFileSync(path.join(portalDir, 'scripts', 'build-server.mjs'), "import '@react-router/express';\n");
  fs.writeFileSync(
    path.join(portalDir, 'app', 'styles', 'tokens.css'),
    ':root { --solid-portal-primary: #0f766e; }\n.solid-portal-card { border-color: var(--solid-portal-primary); }\n',
  );
  // 应被忽略的构建产物、路由缓存与本地分环境配置文件（不得触发残留误报）
  fs.writeFileSync(path.join(portalDir, '.react-router', 'types', 'gen.ts'), 'const x = "solid-portal";\n');
  fs.writeFileSync(path.join(portalDir, 'build', 'server', 'entry.mjs'), 'const y = "ateng-solid-portal-web";\n');
  fs.writeFileSync(path.join(portalDir, '.env.local'), 'PORTAL_ORIGIN=https://ateng-solid-portal-web.local\n');
  fs.writeFileSync(path.join(portalDir, '.env.development.local'), 'SOLID_PORTAL_DEBUG=1\n');
  fs.writeFileSync(path.join(portalDir, '.env.production.local'), 'SOLID_PORTAL_SECRET=solid-portal\n');

  // 1. PORTAL_WEB_ANCHORS 快照采集涵盖 6 项门户核心底座锚点（含 .mjs 文件）
  const snap = captureFoundationSnapshot({ portalWebDir: portalDir, keepPortalWeb: true });
  assert.ok(snap.react >= 1);
  assert.ok(snap['react-dom'] >= 1);
  assert.ok(snap['react-router'] >= 1);
  assert.ok(snap['@react-router/node'] >= 1);
  assert.ok(snap['@react-router/express'] >= 2);
  assert.ok(snap['@base-ui/react'] >= 1);
  assert.equal(verifyFoundationIntegrity(snap, snap).ok, true);

  // 2. 前置未锁版检查拦截 portalWebDir/package.json 的本地联调依赖，并支持 allowPrerelease / portalWebVariant=none 放行
  assert.equal(
    checkPrereleaseFoundation({ portalWebDir: portalDir }, false, {
      serverMode: 'none',
      adminWebVariant: 'none',
      portalWebVariant: 'portal',
    }).blocked,
    false,
  );
  fs.writeFileSync(
    path.join(portalDir, 'package.json'),
    JSON.stringify({
      name: 'acme-erp-portal-web',
      dependencies: {
        react: '^19.3.1',
        '@base-ui/react': 'file:.yalc/@base-ui/react',
      },
    }),
  );
  const blocked = checkPrereleaseFoundation({ portalWebDir: portalDir }, false, {
    serverMode: 'none',
    adminWebVariant: 'none',
    portalWebVariant: 'portal',
  });
  assert.equal(blocked.blocked, true);
  assert.equal(blocked.hits.length, 1);

  const prunedSkipped = checkPrereleaseFoundation({ portalWebDir: portalDir }, false, {
    serverMode: 'none',
    adminWebVariant: 'none',
    portalWebVariant: 'none',
  });
  assert.equal(prunedSkipped.blocked, false);

  const bypassed = checkPrereleaseFoundation({ portalWebDir: portalDir }, true, {
    serverMode: 'none',
    adminWebVariant: 'none',
    portalWebVariant: 'portal',
  });
  assert.equal(bypassed.blocked, false);
  assert.equal(bypassed.bypassed, true);

  // 3. 残留扫描放行 --solid-portal-* 与 .solid-portal-* 及忽略目录/本地环境文件，精准拦截 solid-portal / solid_portal / ateng-solid-portal-web
  const { config } = validateAndNormalizeInput(
    {
      schemaVersion: '1.6',
      mode: 'full',
      topology: 'single',
      extensions: 'none',
      projectSlug: 'acme-erp',
      brandShortName: 'Acme ERP',
    },
    { contextMode: 'single-portal-web', hasServer: false, hasAdminWeb: false, hasPortalWeb: true },
  );
  const id = deriveIdentity(config);
  assert.deepEqual(scanResiduals([portalDir], id), []);

  fs.writeFileSync(
    path.join(portalDir, 'app', 'leak.mts'),
    'export const a = "solid-portal";\nexport const b = "solid_portal";\nexport const c = "ateng-solid-portal-web";\n',
  );
  const leakHits = scanResiduals([portalDir], id);
  const matches = leakHits.map(h => h.match);
  assert.ok(matches.includes('solid-portal'));
  assert.ok(matches.includes('solid_portal'));
  assert.ok(matches.includes('ateng-solid-portal-web'));
});

test('declares 24th job extension, dual-web proxy/chunk boundaries, compose rendering, and ateng-job.version prerelease guard', t => {
  const specs = normalizeExtensionsManifest(OFFICIAL_EXTENSIONS);
  assert.equal(specs.length, 24);

  const jobSpec = specs.find(s => s.id === 'job');
  assert.ok(jobSpec);
  assert.deepEqual(jobSpec.requiresExtensions, []);
  assert.equal(jobSpec.requiresServer, true);
  assert.equal(jobSpec.skipProdFiles, false);
  assert.deepEqual(jobSpec.anchorsExclusionMarkerIds, [
    'JOB_DEP',
    'JOB_CFG',
    'JOB_COMPOSE',
    'JOB_PROXY',
    'JOB_CHUNK',
  ]);
  assert.deepEqual(jobSpec.runtimeToggleConfigKeys, ['ateng.solid.ext.job.enabled']);
  assert.deepEqual(jobSpec.runtimeToggleEnvVars, ['SOLID_EXT_JOB_ENABLED']);
  assert.deepEqual(jobSpec.server.mavenModules, ['ateng-solid-ext-job']);
  assert.equal(jobSpec.server.hostDependencies.length, 2);
  assert.equal(jobSpec.server.extraPaths.length, 2);
  assert.deepEqual(jobSpec.server.classSuffixes, [
    'ExtJobProperties',
    'JobDemoEchoHandler',
    'JobDemoShardingHandler',
    'JobDemoShowcaseHandlers',
  ]);
  assert.equal(jobSpec.server.yamlMarkerBlocks.length, 10);
  assert.equal(jobSpec.server.javaMarkerBlocks.length, 2);
  assert.deepEqual(jobSpec.server.gatewayRouteIds, ['solid-ext-job-stream', 'solid-ext-job']);
  assert.equal(jobSpec.server.gatewayExcludePaths.length, 6);
  assert.deepEqual(jobSpec.adminWeb.moduleDirs, ['src/modules/ext-job']);
  assert.deepEqual(jobSpec.adminWeb.extraPaths, ['tests/extensions/extJobViews.spec.ts']);
  assert.deepEqual(jobSpec.adminWeb.packageDependencies, ['@atengk/job-embed']);
  assert.equal(jobSpec.adminWeb.jsMarkerBlocks.length, 3);
  assert.deepEqual(jobSpec.adminWeb.nginxMarkerBlocks, [
    { fileRelPath: 'deploy/docker/default.conf.template', markerId: 'JOB_PROXY' },
  ]);
  assert.deepEqual(jobSpec.adminWebVben.moduleDirs, ['apps/web-solid/src/modules/ext-job']);
  assert.deepEqual(jobSpec.adminWebVben.packageDependencies, []);
  assert.deepEqual(jobSpec.adminWebVben.jsMarkerBlocks, [
    { fileRelPath: 'apps/web-solid/vite.config.ts', markerId: 'JOB_PROXY' },
  ]);
  assert.deepEqual(jobSpec.adminWebVben.nginxMarkerBlocks, [
    { fileRelPath: 'deploy/docker/default.conf.template', markerId: 'JOB_PROXY' },
  ]);
  assert.equal(jobSpec.e2e.extraPaths.length, 6);
  assert.deepEqual(jobSpec.compose.markerIds, ['JOB_COMPOSE']);
  assert.equal(jobSpec.compose.envVars.length, 13);
  assert.ok(jobSpec.compose.envVars.includes('SOLID_EXT_JOB_MODE'));
  assert.ok(jobSpec.compose.envVars.includes('SOLID_EXT_JOB_SCHEDULER_ENABLED'));
  assert.equal(jobSpec.compose.envDefaults.SOLID_EXT_JOB_MODE, 'embedded');
  assert.equal(jobSpec.compose.envDefaults.SOLID_EXT_JOB_SCHEDULER_ENABLED, 'true');

  // 核验双模式双 Starter（ateng-job-spring-boot-starter / ateng-job-ui / ateng-job-worker-spring-boot-starter）已纳入裁剪排除模式与实仓模块声明
  const patternSources = jobSpec.anchorsExclusionPatterns.map(p => (p instanceof RegExp ? p.source : String(p)));
  assert.ok(patternSources.includes('ateng-job-spring-boot-starter'));
  assert.ok(patternSources.includes('ateng-job-ui'));
  assert.ok(patternSources.includes('ateng-job-worker-spring-boot-starter'));

  // 核验实仓 job e2e.extraPaths 与 ext-job 模块双 Starter 依赖真实存在
  const realRoot = path.resolve(import.meta.dirname, '..', '..', '..');
  for (const rel of jobSpec.e2e.extraPaths) {
    assert.equal(fs.existsSync(path.join(realRoot, rel)), true, `job.e2e.extraPaths 路径不存在: ${rel}`);
  }
  // 聚合工作区存在子仓时，核验 ext-job 模块双 Starter 依赖真实声明（根仓独立 CI 无子仓目录时跳过）
  const extJobPomPath = path.join(realRoot, 'ateng-solid-server', 'ateng-solid-ext-job', 'pom.xml');
  if (fs.existsSync(extJobPomPath)) {
    const extJobPom = fs.readFileSync(extJobPomPath, 'utf8');
    assert.ok(extJobPom.includes('<artifactId>ateng-job-spring-boot-starter</artifactId>'));
    assert.ok(extJobPom.includes('<artifactId>ateng-job-ui</artifactId>'));
    assert.ok(extJobPom.includes('<artifactId>ateng-job-worker-spring-boot-starter</artifactId>'));
  }

  // 核验 Compose 模板渲染与无扩展裁剪对称性
  const fullWithJobId = deriveIdentity(
    validateAndNormalizeInput({
      schemaVersion: '1.6',
      mode: 'full',
      topology: 'polyrepo',
      serverMode: 'both',
      adminWebVariant: 'both',
      extensions: 'job',
      projectSlug: 'acme-erp',
      javaPackage: 'com.acme.erp',
      brandShortName: 'Acme ERP',
      appTitle: '星辰后台',
    }).config,
  );
  const envWithJob = renderRootDeployEnvExample(fullWithJobId);
  const composeWithJob = renderRootComposeYaml(fullWithJobId);
  const cloudWithJob = renderRootComposeCloudYaml(fullWithJobId);
  assert.match(envWithJob, /^ACME_ERP_EXT_JOB_ENABLED=true$/m);
  assert.match(envWithJob, /^ACME_ERP_EXT_JOB_MODE=embedded$/m);
  assert.match(envWithJob, /^ACME_ERP_EXT_JOB_SCHEDULER_ENABLED=true$/m);
  assert.match(envWithJob, /^ACME_ERP_EXT_JOB_WORKER_GROUP=solid-server$/m);
  assert.ok(composeWithJob.includes('EXT:JOB_COMPOSE:START'));
  assert.ok(composeWithJob.includes('ACME_ERP_EXT_JOB_MODE'));
  assert.ok(composeWithJob.includes('ACME_ERP_EXT_JOB_SCHEDULER_ENABLED'));
  assert.ok(composeWithJob.includes('ACME_ERP_EXT_JOB_CONSOLE_PROXY_SECRET'));
  assert.ok(cloudWithJob.includes('EXT:JOB_COMPOSE:START'));
  assert.ok(cloudWithJob.includes('ACME_ERP_EXT_JOB_MODE'));
  assert.ok(cloudWithJob.includes('ACME_ERP_EXT_JOB_SCHEDULER_ENABLED'));
  assert.ok(cloudWithJob.includes('ACME_ERP_EXT_JOB_CONSOLE_UPSTREAM_URL'));

  const fullNoneId = deriveIdentity(
    validateAndNormalizeInput({
      schemaVersion: '1.6',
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
  assert.equal(renderRootComposeYaml(fullNoneId).includes('EXT:JOB_COMPOSE'), false);
  assert.equal(renderRootComposeCloudYaml(fullNoneId).includes('EXT:JOB_COMPOSE'), false);
  assert.equal(renderRootDeployEnvExample(fullNoneId).includes('ACME_ERP_EXT_JOB_ENABLED'), false);
  assert.equal(renderRootDeployEnvExample(fullNoneId).includes('ACME_ERP_EXT_JOB_MODE'), false);
  assert.equal(renderRootDeployEnvExample(fullNoneId).includes('ACME_ERP_EXT_JOB_SCHEDULER_ENABLED'), false);

  // 核验 <ateng-job.version> -SNAPSHOT 前置未锁版拦截、裁剪跳过与 --allow-prerelease 放行
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'solid-job-prerelease-'));
  t.after(() => fs.rmSync(tmpDir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }));
  const srvDir = path.join(tmpDir, 'server');
  fs.mkdirSync(srvDir, { recursive: true });
  fs.writeFileSync(
    path.join(srvDir, 'pom.xml'),
    '<properties><ateng-boot.version>1.3.0</ateng-boot.version><ateng-job.version>0.3.0-SNAPSHOT</ateng-job.version></properties>',
  );

  const blocked = checkPrereleaseFoundation({ serverDir: srvDir }, false, {
    serverMode: 'monolith',
    adminWebVariant: 'none',
  });
  assert.equal(blocked.blocked, true);
  assert.equal(blocked.hits.length, 1);

  const prunedSkipped = checkPrereleaseFoundation({ serverDir: srvDir }, false, {
    serverMode: 'monolith',
    adminWebVariant: 'none',
    prunedServerModules: ['ateng-solid-ext-job'],
  });
  assert.equal(prunedSkipped.blocked, false);

  const bypassed = checkPrereleaseFoundation({ serverDir: srvDir }, true, {
    serverMode: 'monolith',
    adminWebVariant: 'none',
  });
  assert.equal(bypassed.blocked, false);
  assert.equal(bypassed.bypassed, true);
});
