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

function buildMinimalDesktopFixture(desktopDir, { includeAllExts = true } = {}) {
  fs.mkdirSync(path.join(desktopDir, 'src', 'core', 'config'), { recursive: true });
  fs.mkdirSync(path.join(desktopDir, 'src', 'styles'), { recursive: true });
  fs.mkdirSync(path.join(desktopDir, 'src', 'bridge'), { recursive: true });
  fs.mkdirSync(path.join(desktopDir, 'src', 'app'), { recursive: true });
  fs.mkdirSync(path.join(desktopDir, 'test', 'core'), { recursive: true });
  fs.mkdirSync(path.join(desktopDir, 'test', 'modules'), { recursive: true });
  fs.mkdirSync(path.join(desktopDir, 'src-tauri', 'src', 'core'), { recursive: true });
  fs.mkdirSync(path.join(desktopDir, 'src-tauri', 'src', 'modules'), { recursive: true });
  fs.mkdirSync(path.join(desktopDir, 'src-tauri', 'capabilities'), { recursive: true });
  fs.mkdirSync(path.join(desktopDir, 'src-tauri', 'icons'), { recursive: true });
  fs.mkdirSync(path.join(desktopDir, 'docs', 'agents'), { recursive: true });
  fs.mkdirSync(path.join(desktopDir, 'docs', 'adr'), { recursive: true });
  fs.mkdirSync(path.join(desktopDir, 'scripts'), { recursive: true });
  fs.mkdirSync(path.join(desktopDir, '.github', 'workflows'), { recursive: true });

  fs.writeFileSync(
    path.join(desktopDir, 'package.json'),
    `${JSON.stringify(
      {
        name: 'ateng-solid-desktop',
        version: '0.1.0',
        description: 'ateng-solid 跨平台企业员工桌面效率工作台（Tauri v2 + React 19）',
        repository: { type: 'git', url: 'https://github.com/atengk/ateng-solid-desktop.git' },
        dependencies: {
          react: '^19.3.1',
          '@base-ui/react': '^1.10.0',
          '@tauri-apps/api': '^2.13.0',
          'pdfjs-dist': '^6.5.438',
          '@tiptap/react': '^3.35.3',
        },
      },
      null,
      2,
    )}\n`,
  );
  fs.writeFileSync(path.join(desktopDir, 'pnpm-lock.yaml'), "lockfileVersion: '9.0'\n");
  fs.writeFileSync(path.join(desktopDir, 'LICENSE'), 'Apache License 2.0\nCopyright 2026 Ateng (atengk)\n');
  fs.writeFileSync(path.join(desktopDir, '.env.example'), '# ateng-solid-desktop\nVITE_APP_TITLE=Ateng Solid Desktop\n');
  fs.writeFileSync(path.join(desktopDir, '.env.development'), 'VITE_APP_TITLE=Ateng Solid Desktop\n');
  fs.writeFileSync(path.join(desktopDir, '.env.production'), 'VITE_APP_TITLE=Ateng Solid Desktop\n');
  fs.writeFileSync(path.join(desktopDir, '.env.local'), 'VITE_PROXY_TARGET=http://127.0.0.1:29999\n');
  fs.writeFileSync(
    path.join(desktopDir, 'vite.config.ts'),
    `const defaults = {\n  shortName: readString('shortName', 'Ateng Solid'),\n  appTitle: readString('appTitle', 'Ateng Solid Desktop'),\n  storagePrefix: readString('storagePrefix', 'solid-desktop'),\n};\nexport const plugin = { name: 'solid-desktop-brand-html-sync' };\n`,
  );
  fs.writeFileSync(
    path.join(desktopDir, 'src', 'core', 'config', 'brand.ts'),
    `/**\n * 品牌配置。\n *\n * @author Ateng\n */\n\nexport const BRAND_CONFIG = {\n  shortName: 'Ateng Solid',\n  appTitle: import.meta.env.VITE_APP_TITLE || 'Ateng Solid Desktop',\n  identifier: 'io.github.atengk.solid.desktop',\n  storagePrefix: 'solid-desktop',\n  urlScheme: 'solid-desktop',\n  markMode: 'default',\n  customLogoSrc: '',\n  primaryColorLight: '#1D4ED8',\n  primaryColorDark: '#3B82F6',\n};\n`,
  );
  fs.writeFileSync(
    path.join(desktopDir, 'src', 'styles', 'tokens.css'),
    `/* Ateng Solid Desktop · Precision Slate & Cobalt (--solid-desktop-*) */\n:root {\n  /* === BRAND_PRIMARY_TOKENS_START === */\n  --solid-desktop-primary-light: #1d4ed8;\n  --solid-desktop-primary-dark: #3b82f6;\n  --solid-desktop-primary-hover-light: #1e40af;\n  --solid-desktop-primary-hover-dark: #2563eb;\n  --solid-desktop-primary-soft-light: #eff6ff;\n  --solid-desktop-primary-soft-dark: rgba(59, 130, 246, 0.16);\n  /* === BRAND_PRIMARY_TOKENS_END === */\n}\n`,
  );
  fs.writeFileSync(
    path.join(desktopDir, 'src', 'bridge', 'events.ts'),
    `export const SOLID_EVENTS = {\n  STATE_CHANGED: 'solid://state-changed',\n} as const;\n`,
  );
  fs.writeFileSync(
    path.join(desktopDir, 'src', 'bridge', 'index.ts'),
    `export { SOLID_EVENTS } from './events';\n// === EXT:FILE:START ===\nexport * from './ext-file';\n// === EXT:FILE:END ===\n// === EXT:DOCUMENT:START ===\nexport * from './ext-document';\n// === EXT:DOCUMENT:END ===\n`,
  );
  fs.writeFileSync(
    path.join(desktopDir, 'src', 'app', 'extension-wiring.ts'),
    `// === EXT:FILE:START ===\nimport { extFile } from '@/modules/ext-file';\n// === EXT:FILE:END ===\n// === EXT:DOCUMENT:START ===\nimport { extDoc } from '@/modules/ext-document';\n// === EXT:DOCUMENT:END ===\nexport const slices = [];\n`,
  );
  fs.writeFileSync(
    path.join(desktopDir, 'test', 'core', 'shell-smoke.test.tsx'),
    `render(<SolidBrandMark />);\nexpect(screen.getByTestId('brand-mark-default')).toBeInTheDocument();\n`,
  );
  fs.writeFileSync(
    path.join(desktopDir, 'test', 'modules', 'all-extensions-integration.test.tsx'),
    'export const allExt = true;\n',
  );
  if (includeAllExts) {
    for (const [kebab, snake] of [
      ['file', 'file'],
      ['document', 'document'],
    ]) {
      fs.mkdirSync(path.join(desktopDir, 'src', 'modules', `ext-${kebab}`), { recursive: true });
      fs.writeFileSync(path.join(desktopDir, 'src', 'modules', `ext-${kebab}`, 'index.ts'), `export const ext = '${kebab}';\n`);
      fs.writeFileSync(path.join(desktopDir, 'src', 'bridge', `ext-${kebab}.ts`), `export const bridge = '${kebab}';\n`);
      fs.writeFileSync(path.join(desktopDir, 'src-tauri', 'src', 'modules', `ext_${snake}.rs`), `pub fn init() {}\n`);
      fs.writeFileSync(path.join(desktopDir, 'src-tauri', 'capabilities', `ext-${kebab}.json`), `{"identifier":"ext-${kebab}"}\n`);
      fs.writeFileSync(path.join(desktopDir, 'test', 'modules', `ext-${kebab}.test.tsx`), `export const t = '${kebab}';\n`);
    }
  }
  fs.writeFileSync(
    path.join(desktopDir, 'src-tauri', 'tauri.conf.json'),
    `${JSON.stringify(
      {
        productName: 'Ateng Solid Desktop',
        version: '0.1.0',
        identifier: 'io.github.atengk.solid.desktop',
        mainBinaryName: 'ateng-solid-desktop',
        build: { devUrl: 'http://localhost:28003', frontendDist: '../dist' },
        app: {
          windows: [
            { label: 'main', title: 'Ateng Solid Desktop' },
            { label: 'spotlight', title: 'Ateng Solid Spotlight' },
            { label: 'tray-popover', title: 'Ateng Solid Tray' },
          ],
          security: { csp: "default-src 'self'" },
        },
        plugins: {
          'deep-link': { desktop: { schemes: ['solid-desktop'] } },
          updater: { pubkey: 'UPSTREAM_OLD_PUBKEY' },
        },
      },
      null,
      2,
    )}\n`,
  );
  fs.writeFileSync(path.join(desktopDir, 'src-tauri', 'tauri.local.conf.json'), '{"productName":"LocalOverride"}\n');
  fs.writeFileSync(path.join(desktopDir, 'src-tauri', 'Cargo.lock'), 'name = "ateng-solid-desktop"\n');
  fs.writeFileSync(
    path.join(desktopDir, 'src-tauri', 'Cargo.toml'),
    `[package]\nname = "ateng-solid-desktop"\nversion = "0.1.0"\ndescription = "ateng-solid 跨平台企业员工桌面效率工作台原生内核"\nauthors = ["Ateng"]\nrepository = "https://github.com/atengk/ateng-solid-desktop"\n\n[lib]\nname = "ateng_solid_desktop_lib"\n\n[build-dependencies]\ntauri-build = "2"\n\n[dependencies]\ntauri = "2"\n# === EXT:DOCUMENT:START ===\nwindows = "0.62"\n# === EXT:DOCUMENT:END ===\n`,
  );
  fs.writeFileSync(
    path.join(desktopDir, 'src-tauri', 'src', 'main.rs'),
    `//! Ateng Solid Desktop 原生二进制入口。\nfn main() {\n    ateng_solid_desktop_lib::run();\n}\n`,
  );
  fs.writeFileSync(
    path.join(desktopDir, 'src-tauri', 'src', 'lib.rs'),
    `//! Ateng Solid Desktop 原生内核库入口。\n// === EXT:FILE:START ===\npub fn use_file() {}\n// === EXT:FILE:END ===\n// === EXT:DOCUMENT:START ===\npub fn use_doc() {}\n// === EXT:DOCUMENT:END ===\n`,
  );
  fs.writeFileSync(
    path.join(desktopDir, 'src-tauri', 'src', 'modules', 'mod.rs'),
    `// === EXT:FILE:START ===\npub mod ext_file;\n// === EXT:FILE:END ===\n// === EXT:DOCUMENT:START ===\npub mod ext_document;\n// === EXT:DOCUMENT:END ===\n`,
  );
  fs.writeFileSync(
    path.join(desktopDir, 'src-tauri', 'src', 'core', 'brand.rs'),
    `pub const APP_SHORT_NAME: &str = "Ateng Solid";\npub const APP_DISPLAY_NAME: &str = "Ateng Solid Desktop";\npub const APP_STORAGE_PREFIX: &str = "solid-desktop";\npub const APP_USER_AGENT_PRODUCT: &str = "AtengSolidDesktop";\npub const APP_IDENTIFIER: &str = "io.github.atengk.solid.desktop";\npub const PREFERENCES_STORE_FILE: &str = "solid-desktop-preferences.json";\npub const URL_SCHEME: &str = "solid-desktop";\npub const TRAY_ICON_ID: &str = "solid-desktop-tray";\npub const EVENT_STATE_CHANGED: &str = "solid://state-changed";\n`,
  );
  fs.writeFileSync(
    path.join(desktopDir, 'src-tauri', 'src', 'core', 'secrets.rs'),
    `pub fn is_dev() -> bool { std::env::var("SOLID_DESKTOP_DEV_MEMORY_KEYRING").as_deref() == Ok("1") }\n`,
  );
  fs.writeFileSync(path.join(desktopDir, 'docs', 'agents', 'foundation-first-gate.md'), '# gate\n');
  fs.writeFileSync(path.join(desktopDir, 'docs', 'agents', 'issue-tracker.md'), '-R atengk/ateng-solid\n');
  fs.writeFileSync(path.join(desktopDir, 'docs', 'adr', '0001-demo.md'), '# adr\n');
  fs.writeFileSync(path.join(desktopDir, '.github', 'workflows', 'build-native.yml'), 'SOLID_DESKTOP_UPDATER_PUBKEY: ${{ secrets.SOLID_DESKTOP_UPDATER_PUBKEY }}\nreleaseName: Ateng Solid Desktop\n');
}

test('single-desktop detection precedes single-admin-web, executes full/brand adaptation, dual lockfile policy, and logo slots', async t => {
  // 1. full 模式 + --logo + 仅留 file 扩展（裁掉 document 触发 pnpm-lock.yaml 清理与 all-extensions-integration 清理）
  const fullDir = fs.mkdtempSync(path.join(os.tmpdir(), 'solid-single-desktop-full-'));
  const logoFile = path.join(fullDir, '_input-logo.png');
  t.after(() => fs.rmSync(fullDir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }));
  buildMinimalDesktopFixture(fullDir);
  // 故意放置 src/config/brand.ts 验证 single-desktop 探测顺位严格优先于 single-admin-web
  fs.mkdirSync(path.join(fullDir, 'src', 'config'), { recursive: true });
  fs.writeFileSync(path.join(fullDir, 'src', 'config', 'brand.ts'), 'export const placeholder = 1;\n');
  fs.writeFileSync(logoFile, Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));

  const dryRes = await runCli([
    '--cwd',
    fullDir,
    '--slug',
    'acme-desk',
    '--brand',
    'Acme Desk',
    '--title',
    '星辰桌面端',
    '--desktop-id',
    'com.acme.desk',
    '--extensions',
    'file',
    '--primary-color',
    '#0f766e',
    '--logo',
    logoFile,
    '--dry-run',
    '--json',
  ]);
  assert.equal(dryRes.exitCode, 0);
  assert.equal(dryRes.report.schemaVersion, '1.6');
  assert.equal(dryRes.report.stackProfile.desktopVariant, 'desktop');
  assert.equal(dryRes.report.derivedIdentity.desktopIdentifier, 'com.acme.desk');
  assert.equal(dryRes.report.derivedIdentity.desktopRustLib, 'acme_desk_desktop_lib');
  // 演练零落盘
  assert.equal(fs.existsSync(path.join(fullDir, 'src-tauri', 'Cargo.lock')), true);

  const execRes = await runCli([
    '--cwd',
    fullDir,
    '--slug',
    'acme-desk',
    '--brand',
    'Acme Desk',
    '--title',
    '星辰桌面端',
    '--desktop-id',
    'com.acme.desk',
    '--extensions',
    'file',
    '--primary-color',
    '#0f766e',
    '--logo',
    logoFile,
    '--json',
  ]);
  assert.equal(execRes.exitCode, 0);
  assert.equal(execRes.report.ok, true);
  assert.equal(execRes.report.guardReport.foundationIntegrityOk, true);
  assert.deepEqual(execRes.report.guardReport.residualHits, []);

  // 双锁文件与总集成测试清理
  assert.equal(fs.existsSync(path.join(fullDir, 'src-tauri', 'Cargo.lock')), false);
  assert.equal(fs.existsSync(path.join(fullDir, 'pnpm-lock.yaml')), false);
  assert.equal(fs.existsSync(path.join(fullDir, 'test', 'modules', 'all-extensions-integration.test.tsx')), false);
  assert.equal(fs.existsSync(path.join(fullDir, 'src', 'modules', 'ext-document')), false);
  assert.equal(fs.existsSync(path.join(fullDir, 'src', 'modules', 'ext-file')), true);

  // Tauri 配置、受保护字段与公钥清洗
  const tauriConf = JSON.parse(fs.readFileSync(path.join(fullDir, 'src-tauri', 'tauri.conf.json'), 'utf8'));
  assert.equal(tauriConf.identifier, 'com.acme.desk');
  assert.equal(tauriConf.mainBinaryName, 'acme-desk-desktop');
  assert.equal(tauriConf.build.devUrl, 'http://localhost:28003');
  assert.equal(tauriConf.build.frontendDist, '../dist');
  assert.equal(tauriConf.app.security.csp, "default-src 'self'");
  assert.equal(tauriConf.plugins.updater.pubkey, '');
  assert.deepEqual(tauriConf.plugins['deep-link'].desktop.schemes, ['acme-desk-desktop']);

  // Rust 与前端品牌单源、solid:// 保护、Logo 槽位与私有文件保护
  const brandRs = fs.readFileSync(path.join(fullDir, 'src-tauri', 'src', 'core', 'brand.rs'), 'utf8');
  assert.ok(brandRs.includes('APP_IDENTIFIER: &str = "com.acme.desk"'));
  assert.ok(brandRs.includes('EVENT_STATE_CHANGED: &str = "solid://state-changed"'));
  const brandTs = fs.readFileSync(path.join(fullDir, 'src', 'core', 'config', 'brand.ts'), 'utf8');
  assert.ok(brandTs.includes("import customBrandLogo from '@/assets/brand/logo.png';"));
  assert.ok(brandTs.includes("markMode: 'custom'"));
  assert.ok(brandTs.includes("identifier: 'com.acme.desk'"));
  assert.equal(fs.existsSync(path.join(fullDir, 'src', 'assets', 'brand', 'logo.png')), true);
  assert.equal(fs.existsSync(path.join(fullDir, 'src-tauri', 'icons', 'source-logo.png')), true);
  assert.equal(fs.readFileSync(path.join(fullDir, '.env.local'), 'utf8'), 'VITE_PROXY_TARGET=http://127.0.0.1:29999\n');
  assert.equal(fs.readFileSync(path.join(fullDir, 'src-tauri', 'tauri.local.conf.json'), 'utf8'), '{"productName":"LocalOverride"}\n');
  assert.ok(fs.readFileSync(path.join(fullDir, 'LICENSE'), 'utf8').includes('Copyright 2026 Ateng'));
  assert.ok(execRes.report.nextSteps.some(s => s.includes('pnpm tauri icon src-tauri/icons/source-logo.png')));
  assert.ok(execRes.report.nextSteps.some(s => s.includes('pnpm install')));

  // 2. brand 模式（不传 --logo）：双锁保留、四域工程标识保持原厂、markMode 切换为 monogram
  const brandDir = fs.mkdtempSync(path.join(os.tmpdir(), 'solid-single-desktop-brand-'));
  t.after(() => fs.rmSync(brandDir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }));
  buildMinimalDesktopFixture(brandDir);

  const brandRes = await runCli([
    '--cwd',
    brandDir,
    '--mode',
    'brand',
    '--slug',
    'nova-desk',
    '--brand',
    'Nova Desk',
    '--title',
    '星云工作台',
    '--desktop-title',
    '星云桌面端',
    '--json',
  ]);
  assert.equal(brandRes.exitCode, 0);
  assert.equal(brandRes.report.ok, true);
  assert.equal(fs.existsSync(path.join(brandDir, 'src-tauri', 'Cargo.lock')), true);
  assert.equal(fs.existsSync(path.join(brandDir, 'pnpm-lock.yaml')), true);
  const brandTauri = JSON.parse(fs.readFileSync(path.join(brandDir, 'src-tauri', 'tauri.conf.json'), 'utf8'));
  assert.equal(brandTauri.productName, '星云桌面端');
  assert.equal(brandTauri.identifier, 'io.github.atengk.solid.desktop');
  const brandTsAfter = fs.readFileSync(path.join(brandDir, 'src', 'core', 'config', 'brand.ts'), 'utf8');
  assert.ok(brandTsAfter.includes("markMode: 'monogram'"));
});

test('monorepo workspace handles desktop retention (desktop-ci + gitignore) and desktop pruning (zero residue)', async t => {
  // 1. 保留 desktop 的 Monorepo
  const keepDir = fs.mkdtempSync(path.join(os.tmpdir(), 'solid-mono-desktop-keep-'));
  t.after(() => fs.rmSync(keepDir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }));
  buildMinimalWorkspaceFixture(keepDir);
  buildMinimalDesktopFixture(path.join(keepDir, 'ateng-solid-desktop'));
  fs.mkdirSync(path.join(keepDir, '.github', 'workflows'), { recursive: true });
  fs.writeFileSync(path.join(keepDir, '.github', 'workflows', 'ci.yml'), 'name: CI\n');
  fs.appendFileSync(path.join(keepDir, '.gitignore'), '/ateng-solid-desktop/\n');

  const keepRes = await runCli([
    '--cwd',
    keepDir,
    '--topology',
    'monorepo',
    '--server-mode',
    'monolith',
    '--admin-web',
    'admin-web',
    '--desktop',
    'desktop',
    '--extensions',
    'none',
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
  assert.equal(keepRes.exitCode, 0);
  assert.equal(keepRes.report.ok, true);
  assert.equal(fs.existsSync(path.join(keepDir, 'acme-erp-desktop', 'AGENTS.md')), true);
  const monoCi = fs.readFileSync(path.join(keepDir, '.github', 'workflows', 'ci.yml'), 'utf8');
  assert.ok(monoCi.includes('desktop-ci:'));
  assert.ok(monoCi.includes('runs-on: ubuntu-24.04'));
  assert.ok(monoCi.includes('pnpm check:ext-prune'));
  const monoGi = fs.readFileSync(path.join(keepDir, '.gitignore'), 'utf8');
  assert.ok(monoGi.includes('src-tauri/target/'));
  assert.ok(monoGi.includes('src-tauri/gen/'));
  assert.ok(monoGi.includes('tauri.local.conf.json'));
  const runtimeSh = fs.readFileSync(path.join(keepDir, 'scripts', 'acme-erp.sh'), 'utf8');
  assert.ok(runtimeSh.includes('desktop_start()'));
  assert.ok(runtimeSh.includes('desktop_build()'));

  // 2. 裁剪 desktop 的 Monorepo：根仓脚本、忽略规则与 CI 零桌面残留
  const pruneDir = fs.mkdtempSync(path.join(os.tmpdir(), 'solid-mono-desktop-prune-'));
  t.after(() => fs.rmSync(pruneDir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }));
  buildMinimalWorkspaceFixture(pruneDir);
  buildMinimalDesktopFixture(path.join(pruneDir, 'ateng-solid-desktop'));
  fs.mkdirSync(path.join(pruneDir, '.github', 'workflows'), { recursive: true });
  fs.writeFileSync(path.join(pruneDir, '.github', 'workflows', 'ci.yml'), 'name: CI\n');
  fs.appendFileSync(path.join(pruneDir, '.gitignore'), '/ateng-solid-desktop/\n');

  const pruneRes = await runCli([
    '--cwd',
    pruneDir,
    '--topology',
    'monorepo',
    '--server-mode',
    'monolith',
    '--admin-web',
    'admin-web',
    '--desktop',
    'none',
    '--extensions',
    'none',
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
  assert.equal(pruneRes.exitCode, 0);
  assert.equal(pruneRes.report.ok, true);
  assert.equal(fs.existsSync(path.join(pruneDir, 'ateng-solid-desktop')), false);
  assert.equal(fs.existsSync(path.join(pruneDir, 'acme-erp-desktop')), false);
  const prunedCi = fs.readFileSync(path.join(pruneDir, '.github', 'workflows', 'ci.yml'), 'utf8');
  assert.equal(prunedCi.includes('desktop-ci'), false);
  const prunedGi = fs.readFileSync(path.join(pruneDir, '.gitignore'), 'utf8');
  assert.equal(prunedGi.includes('src-tauri'), false);
  assert.equal(prunedGi.includes('desktop'), false);
  const prunedSh = fs.readFileSync(path.join(pruneDir, 'scripts', 'acme-erp.sh'), 'utf8');
  assert.equal(prunedSh.includes('desktop_start'), false);
  assert.equal(prunedSh.includes('DESKTOP_DIR'), false);
});

function buildMinimalPortalWebFixture(portalDir) {
  fs.mkdirSync(path.join(portalDir, 'app', 'config'), { recursive: true });
  fs.mkdirSync(path.join(portalDir, 'app', 'styles'), { recursive: true });
  fs.mkdirSync(path.join(portalDir, 'src', 'config'), { recursive: true });
  fs.mkdirSync(path.join(portalDir, 'public'), { recursive: true });
  fs.mkdirSync(path.join(portalDir, 'server'), { recursive: true });
  fs.mkdirSync(path.join(portalDir, 'test'), { recursive: true });
  fs.mkdirSync(path.join(portalDir, 'scripts'), { recursive: true });
  fs.mkdirSync(path.join(portalDir, 'deploy', 'docker'), { recursive: true });
  fs.mkdirSync(path.join(portalDir, 'deploy', 'compose'), { recursive: true });
  fs.mkdirSync(path.join(portalDir, '.github', 'workflows'), { recursive: true });
  fs.mkdirSync(path.join(portalDir, 'docs', 'adr'), { recursive: true });
  fs.mkdirSync(path.join(portalDir, 'docs', 'agents'), { recursive: true });

  // 故意放置 src/config/brand.ts，校验 detectWorkspaceContext 将 single-portal-web 严格排在 single-admin-web 之前
  fs.writeFileSync(path.join(portalDir, 'src', 'config', 'brand.ts'), 'export const LEGACY_PROBE_GUARD = true;\n');
  fs.writeFileSync(path.join(portalDir, 'react-router.config.ts'), 'export default { ssr: true };\n');
  fs.writeFileSync(
    path.join(portalDir, 'package.json'),
    JSON.stringify(
      {
        name: 'ateng-solid-portal-web',
        version: '0.1.0',
        description: 'ateng-solid portal web',
        repository: { type: 'git', url: 'https://github.com/atengk/ateng-solid-portal-web.git' },
        dependencies: {
          '@base-ui/react': '^1.0.0',
          '@react-router/express': '^7.0.0',
          '@react-router/node': '^7.0.0',
          react: '^19.0.0',
          'react-dom': '^19.0.0',
          'react-router': '^7.0.0',
        },
      },
      null,
      2,
    ),
  );
  fs.writeFileSync(path.join(portalDir, 'pnpm-lock.yaml'), "lockfileVersion: '9.0'\n");
  fs.writeFileSync(
    path.join(portalDir, 'app', 'config', 'brand.ts'),
    `export const BRAND_CONFIG = {
  shortName: 'Ateng Solid',
  siteTitle: import.meta.env.VITE_APP_TITLE || 'Ateng Solid',
  metaDescription: '原厂门户简介',
  footerText: '© 2027 Ateng Solid. All rights reserved.',
  storagePrefix: 'solid-portal',
  markMode: 'default',
  customLogoSrc: '',
  faviconSrc: '/favicon.svg',
  primaryColorLight: '#1D4ED8',
  primaryColorDark: '#3B82F6',
};
`,
  );
  fs.writeFileSync(
    path.join(portalDir, 'app', 'styles', 'tokens.css'),
    `:root {
  /* === BRAND_PRIMARY_TOKENS_START === */
  --solid-portal-primary-light: #1d4ed8;
  --solid-portal-primary-dark: #3b82f6;
  --solid-portal-primary-hover-light: #1e40af;
  --solid-portal-primary-hover-dark: #2563eb;
  --solid-portal-primary-soft-light: #eff6ff;
  --solid-portal-primary-soft-dark: rgba(59, 130, 246, 0.16);
  --solid-portal-primary-border-light: rgba(29, 78, 216, 0.24);
  --solid-portal-primary-border-dark: rgba(59, 130, 246, 0.36);
  /* === BRAND_PRIMARY_TOKENS_END === */
}
`,
  );
  fs.writeFileSync(path.join(portalDir, 'public', 'favicon.svg'), '<svg><rect width="32" height="32"/></svg>\n');
  fs.writeFileSync(
    path.join(portalDir, '.env.example'),
    '# ateng-solid-portal-web\n# PORTAL_PUBLIC_ORIGIN=https://www.example.com\nVITE_APP_TITLE=Ateng Solid\n',
  );
  fs.writeFileSync(
    path.join(portalDir, '.env.development'),
    'API_UPSTREAM=http://127.0.0.1:28100\nPORTAL_PUBLIC_ORIGIN=https://dev.example.com\nVITE_APP_TITLE=Ateng Solid\n',
  );
  fs.writeFileSync(
    path.join(portalDir, '.env.production'),
    'PORTAL_PUBLIC_ORIGIN=https://prod.example.com\nVITE_APP_TITLE=Ateng Solid\n',
  );
  fs.writeFileSync(path.join(portalDir, '.env.local'), 'API_UPSTREAM=http://127.0.0.1:29100\n');
  fs.writeFileSync(path.join(portalDir, '.env.production.local'), 'PORTAL_PUBLIC_ORIGIN=https://local-override.internal\n');
  fs.writeFileSync(
    path.join(portalDir, 'deploy', 'docker', 'Dockerfile'),
    'ARG BASE_IMAGE_REGISTRY=docker.io\nARG NODE_IMAGE_TAG=22-alpine\nFROM ${BASE_IMAGE_REGISTRY}/library/node:${NODE_IMAGE_TAG}\nLABEL org.opencontainers.image.description="ateng-solid-portal-web"\n',
  );
  fs.writeFileSync(
    path.join(portalDir, 'deploy', 'compose', 'compose.yaml'),
    'services:\n  portal-web:\n    image: ghcr.io/atengk/ateng-solid-portal-web:latest\n    container_name: ateng-solid-portal-web\n',
  );
  fs.writeFileSync(
    path.join(portalDir, 'deploy', 'compose', '.env.example'),
    '# ateng-solid-portal-web\n# PORTAL_PUBLIC_ORIGIN=https://www.example.com\n',
  );
  fs.writeFileSync(
    path.join(portalDir, '.github', 'workflows', 'ci.yml'),
    'name: CI\n# ateng-solid-portal-web\n',
  );
  fs.writeFileSync(
    path.join(portalDir, '.github', 'workflows', 'release.yml'),
    'name: Release\nenv:\n  IMAGE: ghcr.io/atengk/ateng-solid-portal-web\n',
  );
  fs.writeFileSync(path.join(portalDir, 'eslint.config.mjs'), '// ateng-solid-portal-web eslint\nexport default [];\n');
  fs.writeFileSync(path.join(portalDir, '.cliff.toml'), 'owner = "atengk"\nrepo = "ateng-solid-portal-web"\n');
  fs.writeFileSync(path.join(portalDir, 'SECURITY.md'), 'https://github.com/atengk/ateng-solid-portal-web\n');
  fs.writeFileSync(path.join(portalDir, 'CONTRIBUTING.md'), 'ateng-solid-portal-web\n');
  fs.writeFileSync(path.join(portalDir, 'CONTEXT.md'), '# ateng-solid-portal-web\n');
  fs.writeFileSync(path.join(portalDir, 'docs', 'adr', '0001-portal.md'), '# ADR\n');
  fs.writeFileSync(path.join(portalDir, 'docs', 'deployment.md'), '# ateng-solid-portal-web 部署手册\n');
  fs.writeFileSync(path.join(portalDir, 'docs', 'agents', 'foundation-first-gate.md'), '# gate\n');
  fs.writeFileSync(path.join(portalDir, 'docs', 'agents', 'contracts.md'), 'see foundation-first-gate.md and ateng-solid-portal-web\n');
}

test('single-portal-web orthogonal detection, dry-run, full execution and brand mode pass all guards', async t => {
  // 1. dry-run 与 full 模式
  const fullDir = fs.mkdtempSync(path.join(os.tmpdir(), 'solid-single-portal-full-'));
  const logoFile = path.join(os.tmpdir(), `solid-portal-logo-${Date.now()}.png`);
  const favFile = path.join(os.tmpdir(), `solid-portal-fav-${Date.now()}.png`);
  t.after(() => {
    fs.rmSync(fullDir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    fs.rmSync(logoFile, { force: true });
    fs.rmSync(favFile, { force: true });
  });
  buildMinimalPortalWebFixture(fullDir);
  fs.writeFileSync(logoFile, Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a]));
  fs.writeFileSync(favFile, Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a]));

  const dryRes = await runCli([
    '--cwd',
    fullDir,
    '--slug',
    'acme-site',
    '--brand',
    'Acme Portal',
    '--portal-title',
    '星辰集团官网',
    '--dry-run',
    '--json',
  ]);
  assert.equal(dryRes.exitCode, 0);
  assert.equal(dryRes.report.ok, true);
  assert.equal(dryRes.report.dryRun, true);
  assert.equal(dryRes.report.schemaVersion, '1.6');
  assert.equal(dryRes.report.stackProfile.portalWebVariant, 'portal');
  assert.equal(dryRes.report.stackProfile.adminWebVariant, 'none');
  assert.equal(dryRes.report.derivedIdentity.portalWebRepoName, 'acme-site-portal-web');
  assert.equal(dryRes.report.derivedIdentity.portalPublicOrigin, '');
  // 演练零落盘
  assert.equal(fs.existsSync(path.join(fullDir, 'docs', 'adr', '0001-portal.md')), true);

  const execRes = await runCli([
    '--cwd',
    fullDir,
    '--slug',
    'acme-site',
    '--brand',
    'Acme Portal',
    '--portal-title',
    '星辰集团官网',
    '--primary-color',
    '#0f766e',
    '--logo',
    logoFile,
    '--favicon',
    favFile,
    '--json',
  ]);
  assert.equal(execRes.exitCode, 0);
  assert.equal(execRes.report.ok, true);
  assert.equal(execRes.report.guardReport.foundationIntegrityOk, true);
  assert.deepEqual(execRes.report.guardReport.residualHits, []);

  // 锁文件、本地私有配置、部署文档保留；非 .svg Favicon 清理旧 .svg
  assert.equal(fs.existsSync(path.join(fullDir, 'pnpm-lock.yaml')), true);
  assert.equal(fs.readFileSync(path.join(fullDir, '.env.local'), 'utf8'), 'API_UPSTREAM=http://127.0.0.1:29100\n');
  assert.equal(
    fs.readFileSync(path.join(fullDir, '.env.production.local'), 'utf8'),
    'PORTAL_PUBLIC_ORIGIN=https://local-override.internal\n',
  );
  assert.equal(fs.existsSync(path.join(fullDir, 'public', 'brand-logo.png')), true);
  assert.equal(fs.existsSync(path.join(fullDir, 'public', 'favicon.png')), true);
  assert.equal(fs.existsSync(path.join(fullDir, 'public', 'favicon.svg')), false);
  assert.equal(fs.existsSync(path.join(fullDir, 'docs', 'adr')), false);
  assert.ok(fs.readFileSync(path.join(fullDir, 'docs', 'deployment.md'), 'utf8').includes('acme-site-portal-web'));

  // 品牌单源、--solid-portal-* 前缀保护与未传 --portal-origin 显式置空
  const brandTs = fs.readFileSync(path.join(fullDir, 'app', 'config', 'brand.ts'), 'utf8');
  assert.ok(brandTs.includes("shortName: 'Acme Portal'"));
  assert.ok(brandTs.includes("storagePrefix: 'acme-site-portal'"));
  assert.ok(brandTs.includes("markMode: 'custom'"));
  assert.ok(brandTs.includes("customLogoSrc: '/brand-logo.png'"));
  assert.ok(brandTs.includes("faviconSrc: '/favicon.png'"));
  const tokensCss = fs.readFileSync(path.join(fullDir, 'app', 'styles', 'tokens.css'), 'utf8');
  assert.ok(tokensCss.includes('--solid-portal-primary-light: #0f766e;'));
  const envExample = fs.readFileSync(path.join(fullDir, '.env.example'), 'utf8');
  assert.ok(envExample.includes('VITE_APP_TITLE=星辰集团官网'));
  assert.ok(/^PORTAL_PUBLIC_ORIGIN=$/m.test(envExample));
  const envProd = fs.readFileSync(path.join(fullDir, '.env.production'), 'utf8');
  assert.ok(/^PORTAL_PUBLIC_ORIGIN=$/m.test(envProd));

  // Dockerfile 保留参数化基础镜像变量
  const dockerfile = fs.readFileSync(path.join(fullDir, 'deploy', 'docker', 'Dockerfile'), 'utf8');
  assert.ok(dockerfile.includes('${BASE_IMAGE_REGISTRY}/library/node:${NODE_IMAGE_TAG}'));
  assert.ok(dockerfile.includes('星辰集团官网'));

  // 2. brand 模式：保留原厂仓名与 storagePrefix，写入显式 --portal-origin，重绘无 <rect> 透明暗黑 Favicon
  const brandDir = fs.mkdtempSync(path.join(os.tmpdir(), 'solid-single-portal-brand-'));
  t.after(() => fs.rmSync(brandDir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }));
  buildMinimalPortalWebFixture(brandDir);

  const brandRes = await runCli([
    '--cwd',
    brandDir,
    '--mode',
    'brand',
    '--slug',
    'nova-site',
    '--brand',
    'Nova Portal',
    '--portal-title',
    '星云对外门户',
    '--portal-origin',
    'https://brand.nova.com/',
    '--json',
  ]);
  assert.equal(brandRes.exitCode, 0);
  assert.equal(brandRes.report.ok, true);
  assert.equal(JSON.parse(fs.readFileSync(path.join(brandDir, 'package.json'), 'utf8')).name, 'ateng-solid-portal-web');
  const brandTsAfter = fs.readFileSync(path.join(brandDir, 'app', 'config', 'brand.ts'), 'utf8');
  assert.ok(brandTsAfter.includes("storagePrefix: 'solid-portal'"));
  assert.ok(brandTsAfter.includes("markMode: 'monogram'"));
  const brandEnv = fs.readFileSync(path.join(brandDir, '.env.example'), 'utf8');
  assert.ok(brandEnv.includes('VITE_APP_TITLE=星云对外门户'));
  assert.ok(brandEnv.includes('PORTAL_PUBLIC_ORIGIN=https://brand.nova.com'));
  const brandFav = fs.readFileSync(path.join(brandDir, 'public', 'favicon.svg'), 'utf8');
  assert.equal(brandFav.includes('<rect'), false);
  assert.ok(brandFav.includes('prefers-color-scheme: dark'));
});
