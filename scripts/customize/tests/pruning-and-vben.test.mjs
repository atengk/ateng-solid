/**
 * 架构形态裁剪（Stack Profile Pruning）、VBen 全量适配与基础容器镜像保护自动化测试套件。
 *
 * 覆盖 7 大选型组合、单仓模式、单侧 none、VBen 全保护清单与生成脚本 `bash -n` 静态校验。
 *
 * @author Ateng
 * @since 2026-12-02
 */

import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { deriveIdentity } from '../derive.mjs';
import { safeReplaceWithProtection } from '../fs-ops.mjs';
import { captureFoundationSnapshot, checkPrereleaseFoundation, scanResiduals, verifyFoundationIntegrity } from '../guards.mjs';
import { runCli } from '../index.mjs';
import { validateAndNormalizeInput } from '../schema.mjs';

function writeTextFile(filePath, content) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, content, 'utf8');
}

function resolveBashExecutable() {
  if (process.platform === 'win32') {
    const candidates = [
      process.env.GIT_BASH_PATH,
      process.env.ProgramFiles ? path.join(process.env.ProgramFiles, 'Git', 'bin', 'bash.exe') : undefined,
      process.env['ProgramFiles(x86)']
        ? path.join(process.env['ProgramFiles(x86)'], 'Git', 'bin', 'bash.exe')
        : undefined,
      process.env.LOCALAPPDATA
        ? path.join(process.env.LOCALAPPDATA, 'Programs', 'Git', 'bin', 'bash.exe')
        : undefined,
    ];
    for (const candidate of candidates) {
      if (candidate && fs.existsSync(candidate)) {
        return candidate;
      }
    }
  }
  return 'bash';
}

const BASH_BIN = resolveBashExecutable();

function assertBashSyntaxOk(shPath) {
  execFileSync(BASH_BIN, ['-n', path.basename(shPath)], {
    cwd: path.dirname(shPath),
    stdio: 'pipe',
  });
}

/**
 * 在 OS 临时目录构建模拟全端工作区骨架（含 server / admin-web / admin-web-vben / e2e / deploy/compose）。
 */
function createFullStackFixture(opts = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'solid-prune-'));
  const srv = path.join(root, 'ateng-solid-server');
  const web = path.join(root, 'ateng-solid-admin-web');
  const vben = path.join(root, 'ateng-solid-admin-web-vben');
  const mp = path.join(root, 'ateng-solid-mp');
  const portalWeb = path.join(root, 'ateng-solid-portal-web');
  const bootVer = opts.prerelease ? '1.2.1-SNAPSHOT' : '1.2.0';
  const cloudVer = opts.prerelease ? '1.0.1-SNAPSHOT' : '1.0.0';
  const uiDep = opts.prerelease ? 'file:.yalc/@atengk/core' : '^1.0.0';

  // Root workspace files
  writeTextFile(path.join(root, '.gitignore'), [
    '# 子工程目录',
    '/ateng-solid-server/',
    '/ateng-solid-admin-web/',
    '/ateng-solid-admin-web-vben/',
    '/ateng-solid-app/',
    ...(opts.withPortalWeb ? ['/ateng-solid-portal-web/'] : []),
    '',
    '# E2E',
    'e2e/node_modules/',
    'e2e/.env.local',
    '',
  ].join('\n'));
  writeTextFile(path.join(root, 'scripts', 'workspace.sh'), [
    '#!/usr/bin/env bash',
    'REPOS=(',
    '  "ateng-solid-server|https://github.com/atengk/ateng-solid-server.git"',
    '  "ateng-solid-admin-web|https://github.com/atengk/ateng-solid-admin-web.git"',
    '  "ateng-solid-admin-web-vben|https://github.com/atengk/ateng-solid-admin-web-vben.git"',
    ...(opts.withPortalWeb ? ['  "ateng-solid-portal-web|https://github.com/atengk/ateng-solid-portal-web.git"'] : []),
    ')',
    '# === CUSTOMIZE_TOOLS_START ===',
    'get_repo_adapter_file() {',
    '  case "$1" in',
    '    ateng-solid-server) printf \'%s\\n\' "scripts/customize/adapters/server.mjs" ;;',
    '    ateng-solid-admin-web) printf \'%s\\n\' "scripts/customize/adapters/admin-web.mjs" ;;',
    '    ateng-solid-admin-web-vben) printf \'%s\\n\' "scripts/customize/adapters/admin-web-vben.mjs" ;;',
    ...(opts.withPortalWeb
      ? ['    ateng-solid-portal-web) printf \'%s\\n\' "scripts/customize/adapters/portal-web.mjs" ;;']
      : []),
    '    *) printf \'%s\\n\' "" ;;',
    '  esac',
    '}',
    '# === CUSTOMIZE_TOOLS_END ===',
    'sync_tools() { echo ok; }',
    '',
  ].join('\n'));
  writeTextFile(path.join(root, 'scripts', 'solid.sh'), '#!/usr/bin/env bash\necho "ateng-solid $SOLID_SERVER_PORT"\n');
  writeTextFile(path.join(root, '.github', 'workflows', 'ci.yml'), [
    'name: Workspace CI',
    'jobs:',
    '  verify-scripts-and-contracts:',
    '    steps:',
    '      - run: test -s docs/agents/foundation-first-gate.md',
    '      # === CUSTOMIZE_CI_START ===',
    '      - run: echo customize',
    '      # === CUSTOMIZE_CI_END ===',
    '  verify-e2e-static:',
    '    runs-on: ubuntu-latest',
    '    steps:',
    '      - run: pnpm --dir e2e run test:unit',
    '  lint-workflows:',
    '    runs-on: ubuntu-latest',
    '  all-checks-passed:',
    '    needs: [detect-changes, validate-pr-title, verify-scripts-and-contracts, verify-e2e-static, lint-workflows]',
    '    steps:',
    '      - run: |',
    '          for res in "${{ needs.validate-pr-title.result }}" "${{ needs.verify-e2e-static.result }}" "${{ needs.lint-workflows.result }}"; do echo "$res"; done',
    '          echo "| **E2E 静态检查与离线单测** | ${{ needs.verify-e2e-static.result }} |"',
    '',
  ].join('\n'));
  writeTextFile(path.join(root, 'docs', 'agents', 'contracts.md'), 'See [gate](./foundation-first-gate.md) and ateng-solid.\n');
  writeTextFile(path.join(root, 'docs', 'agents', 'foundation-first-gate.md'), '# upstream gate\n');
  writeTextFile(path.join(root, 'docs', 'adr', '0001.md'), '# ADR\n');
  writeTextFile(path.join(root, '.agents', 'skills', 'solid-admin-ux', 'SKILL.md'), '# ateng-solid-admin-web UX\n');
  writeTextFile(path.join(root, '.agents', 'skills', 'project-customize', 'SKILL.md'), '# customizer\n');
  writeTextFile(path.join(root, 'deploy', 'compose', 'compose.yaml'), 'services:\n  server:\n    image: ateng-solid-server\n');
  writeTextFile(path.join(root, 'deploy', 'compose', 'compose.cloud.yaml'), 'services:\n  gateway:\n    image: ateng-solid-cloud-gateway\n');
  writeTextFile(path.join(root, 'deploy', 'compose', '.env.example'), 'SOLID_SERVER_PORT=28100\n');
  writeTextFile(path.join(root, 'deploy', 'compose', 'deploy.sh'), '#!/usr/bin/env bash\necho deploy\n');

  // e2e fixture
  writeTextFile(path.join(root, 'e2e', 'package.json'), '{"name":"@ateng-solid/e2e"}\n');
  writeTextFile(path.join(root, 'e2e', 'src', 'core', 'config.ts'), 'export const P = "../ateng-solid-server/ateng-solid-bootstrap/src/main/resources/application-local.yml"; export const E = "SOLID_DB_URL";\n');
  writeTextFile(path.join(root, 'e2e', 'tests', 'e2e', 'cloud-parity.spec.ts'), 'import "../cloud";\n');
  writeTextFile(path.join(root, 'e2e', 'tests', 'unit', 'orchestration.spec.ts'), 'const S = "scripts/solid.sh"; const T = "ateng_solid";\n');

  // Server fixture (shared core + bootstrap + cloud shells)
  writeTextFile(path.join(srv, 'pom.xml'), [
    '<project>',
    '  <groupId>io.github.atengk</groupId>',
    '  <artifactId>ateng-solid-server</artifactId>',
    '  <description>ateng-solid backend</description>',
    '  <properties>',
    `    <ateng-boot.version>${bootVer}</ateng-boot.version>`,
    `    <ateng-cloud.version>${cloudVer}</ateng-cloud.version>`,
    '  </properties>',
    '  <modules>',
    '    <module>ateng-solid-common</module>',
    '    <module>ateng-solid-system-api</module>',
    '    <module>ateng-solid-security</module>',
    '    <module>ateng-solid-system</module>',
    '    <module>ateng-solid-auth</module>',
    '    <module>ateng-solid-bootstrap</module>',
    '    <module>ateng-solid-cloud</module>',
    '  </modules>',
    '  <dependencyManagement><dependencies>',
    '    <dependency><groupId>io.github.atengk</groupId><artifactId>ateng-boot-bom</artifactId></dependency>',
    '    <!-- ateng-cloud-bom -->',
    '    <dependency><groupId>io.github.atengk</groupId><artifactId>ateng-cloud-bom</artifactId><version>${ateng-cloud.version}</version></dependency>',
    '  </dependencies></dependencyManagement>',
    '</project>',
    '',
  ].join('\n'));
  writeTextFile(path.join(srv, '.git', 'HEAD'), 'ref: refs/heads/dev\n');
  for (const mod of ['ateng-solid-common', 'ateng-solid-system-api', 'ateng-solid-security', 'ateng-solid-system', 'ateng-solid-auth']) {
    writeTextFile(path.join(srv, mod, 'pom.xml'), `<project><parent><groupId>io.github.atengk</groupId><artifactId>ateng-solid-server</artifactId></parent><artifactId>${mod}</artifactId></project>\n`);
    writeTextFile(path.join(srv, mod, 'CONTEXT.md'), `# ${mod}\n`);
  }
  writeTextFile(path.join(srv, 'ateng-solid-security', 'src', 'main', 'java', 'io', 'github', 'atengk', 'solid', 'security', 'SolidSecurityAutoConfiguration.java'), 'package io.github.atengk.solid.security;\npublic class SolidSecurityAutoConfiguration {}\n');
  writeTextFile(path.join(srv, 'ateng-solid-security', 'src', 'main', 'resources', 'META-INF', 'spring', 'org.springframework.boot.autoconfigure.AutoConfiguration.imports'), 'io.github.atengk.solid.security.SolidSecurityAutoConfiguration\n');
  writeTextFile(path.join(srv, 'ateng-solid-system', 'src', 'main', 'resources', 'db', 'migration', 'system', 'mysql', 'V1.0.1__init.sql'), "VALUES ('Ateng@2026', '平台默认租户', '平台总部');\n");
  writeTextFile(path.join(srv, 'ateng-solid-bootstrap', 'pom.xml'), [
    '<project>',
    '  <parent><groupId>io.github.atengk</groupId><artifactId>ateng-solid-server</artifactId></parent>',
    '  <artifactId>ateng-solid-bootstrap</artifactId>',
    '  <description>bootstrap host</description>',
    '  <build><plugins><plugin><artifactId>spring-boot-maven-plugin</artifactId><executions>',
    '    <execution><id>build-info</id><goals><goal>build-info</goal></goals></execution>',
    '    <execution><goals><goal>repackage</goal></goals></execution>',
    '  </executions></plugin></plugins></build>',
    '</project>',
    '',
  ].join('\n'));
  writeTextFile(path.join(srv, 'ateng-solid-bootstrap', 'src', 'main', 'java', 'io', 'github', 'atengk', 'solid', 'SolidApplication.java'), 'package io.github.atengk.solid;\nimport io.github.atengk.boot.core.X;\npublic class SolidApplication {}\n');
  writeTextFile(path.join(srv, 'ateng-solid-bootstrap', 'src', 'main', 'resources', 'application.yml'), 'ateng:\n  boot:\n    k: v\n  solid:\n    auth:\n      captcha-enabled: ${SOLID_AUTH_CAPTCHA_ENABLED:true}\nspring:\n  application:\n    name: ateng-solid-server\n');
  writeTextFile(path.join(srv, 'ateng-solid-bootstrap', 'src', 'main', 'resources', 'application-test.yml'), 'spring:\n  datasource:\n    hikari:\n      pool-name: ateng-solid-hikari\n');
  writeTextFile(path.join(srv, 'ateng-solid-bootstrap', 'src', 'test', 'java', 'io', 'github', 'atengk', 'solid', 'ObservabilityTest.java'), 'package io.github.atengk.solid;\npublic class ObservabilityTest { String a = "ateng-solid-bootstrap"; Class<?> c = SolidApplication.class; }\n');

  writeTextFile(path.join(srv, 'ateng-solid-cloud', 'pom.xml'), '<project><artifactId>ateng-solid-cloud</artifactId></project>\n');
  writeTextFile(path.join(srv, 'ateng-solid-cloud', 'application-cloud-local.example.yml'), 'ateng:\n  solid:\n    auth:\n      k: v\n');
  for (const [shell, cls] of [
    ['ateng-solid-cloud-gateway', 'SolidCloudGatewayApplication'],
    ['ateng-solid-cloud-auth', 'SolidCloudAuthApplication'],
    ['ateng-solid-cloud-system', 'SolidCloudSystemApplication'],
  ]) {
    writeTextFile(path.join(srv, 'ateng-solid-cloud', shell, 'pom.xml'), `<project><artifactId>${shell}</artifactId></project>\n`);
    writeTextFile(path.join(srv, 'ateng-solid-cloud', shell, 'src', 'main', 'java', 'io', 'github', 'atengk', 'solid', 'cloud', `${cls}.java`), `package io.github.atengk.solid.cloud;\nimport io.github.atengk.cloud.X;\npublic class ${cls} {}\n`);
    writeTextFile(path.join(srv, 'ateng-solid-cloud', shell, 'src', 'main', 'resources', 'application.yml'), `spring:\n  application:\n    name: ${shell}\n`);
  }
  writeTextFile(path.join(srv, 'deploy', 'docker', 'Dockerfile'), [
    'FROM ghcr.io/atengk/openjdk21-jre:21 AS builder',
    '#   - ateng-solid-bootstrap',
    '#   - ateng-solid-cloud/ateng-solid-cloud-gateway',
    'ARG MODULE_PATH=ateng-solid-bootstrap',
    '',
  ].join('\n'));
  writeTextFile(path.join(srv, 'deploy', 'nacos', 'ateng-solid-common.yaml'), 'ateng:\n  solid:\n    k: v\n');
  writeTextFile(path.join(srv, 'scripts', 'server.sh'), '#!/usr/bin/env bash\necho ateng-solid-bootstrap\n');
  writeTextFile(path.join(srv, 'scripts', 'cloud.sh'), '#!/usr/bin/env bash\necho ateng-solid-cloud-gateway\n');
  writeTextFile(path.join(srv, '.github', 'workflows', 'release.yml'), [
    'jobs:',
    '  build-artifacts:',
    '    steps:',
    '      - run: |',
    '          for dir in \\',
    '            "ateng-solid-bootstrap/target" \\',
    '            "ateng-solid-cloud/ateng-solid-cloud-gateway/target" \\',
    '            "ateng-solid-cloud/ateng-solid-cloud-auth/target" \\',
    '            "ateng-solid-cloud/ateng-solid-cloud-system/target"; do echo "$dir"; done',
    '          [ "${#jar_files[@]}" -ne 4 ] # 预期收集 4 枚可执行 Fat JAR',
    '  publish-docker:',
    '    strategy:',
    '      matrix:',
    '        include:',
    '          - image_name: ateng-solid-server',
    '            module_path: ateng-solid-bootstrap',
    '          - image_name: ateng-solid-cloud-gateway',
    '            module_path: ateng-solid-cloud/ateng-solid-cloud-gateway',
    '          - image_name: ateng-solid-cloud-auth',
    '            module_path: ateng-solid-cloud/ateng-solid-cloud-auth',
    '          - image_name: ateng-solid-cloud-system',
    '            module_path: ateng-solid-cloud/ateng-solid-cloud-system',
    '    steps:',
    '      - run: echo ok',
    '',
  ].join('\n'));

  // admin-web fixture
  writeTextFile(path.join(web, 'package.json'), JSON.stringify({ name: 'ateng-solid-admin-web', dependencies: { '@atengk/core': uiDep }, scripts: { dev: 'vite' } }, null, 2));
  writeTextFile(path.join(web, 'src', 'config', 'brand.ts'), 'export const BRAND_CONFIG = {};\n');
  writeTextFile(path.join(web, 'src', 'styles', 'tokens.css'), ':root { --brand-primary: #1d4ed8; }\n');
  writeTextFile(path.join(web, 'index.html'), '<title>Ateng Solid</title><meta name="description" content="d" /><link rel="icon" type="image/svg+xml" href="/favicon.svg" />\n');
  writeTextFile(path.join(web, 'deploy', 'docker', 'Dockerfile'), 'FROM ghcr.io/atengk/nginx-unprivileged:1.29\n');

  // admin-web-vben fixture
  writeTextFile(path.join(vben, 'NOTICE'), 'Vue Vben Admin Copyright ateng-solid\n');
  writeTextFile(path.join(vben, 'cspell.json'), '{"words":["ateng-solid","vben"]}\n');
  writeTextFile(path.join(vben, 'pnpm-workspace.yaml'), 'packages:\n  - apps/*\n  - packages/*\n');
  writeTextFile(path.join(vben, 'package.json'), JSON.stringify({
    name: 'ateng-solid-admin-web-vben',
    description: 'ateng-solid VBen',
    keywords: ['ateng-solid', 'vben'],
    scripts: { dev: 'pnpm -F @ateng-solid/web-solid run dev' },
  }, null, 2));
  writeTextFile(path.join(vben, 'pnpm-lock.yaml'), 'lockfileVersion: \'9.0\'\nimporters:\n  .:\n    dependencies: {}\n  apps/web-solid:\n    dependencies: {}\n');
  writeTextFile(path.join(vben, 'vitest.config.ts'), "alias: { '#': fileURLToPath(new URL('apps/web-solid/src', import.meta.url)) }\n");
  writeTextFile(path.join(vben, 'packages', 'effects', 'access', 'src', '__tests__', 'solid-access.spec.ts'), "import { x } from '@vben/preferences';\ndescribe('ateng-solid access extensions', () => {});\n");
  writeTextFile(path.join(vben, 'apps', 'web-solid', 'package.json'), JSON.stringify({
    name: '@ateng-solid/web-solid',
    repository: { type: 'git', url: 'https://github.com/atengk/ateng-solid-admin-web-vben.git', directory: 'apps/web-solid' },
    dependencies: { '@vben/layouts': 'workspace:*', '@vben/request': 'workspace:*' },
  }, null, 2));
  writeTextFile(path.join(vben, 'apps', 'web-solid', '.env'), 'VITE_APP_TITLE=Ateng Solid 管理后台\nVITE_APP_NAMESPACE=solid-vben\nVITE_APP_STORE_SECURE_KEY=ateng-solid-vben-storage-key\n');
  writeTextFile(path.join(vben, 'apps', 'web-solid', '.env.example'), 'VITE_APP_TITLE=Ateng Solid 管理后台\nVITE_APP_NAMESPACE=solid-vben\n');
  writeTextFile(path.join(vben, 'apps', 'web-solid', 'index.html'), '<meta name="description" content="old" /><meta name="keywords" content="k" /><link rel="icon" type="image/svg+xml" href="/favicon.svg" />\n');
  writeTextFile(path.join(vben, 'apps', 'web-solid', 'public', 'favicon.svg'), '<svg/>');
  writeTextFile(path.join(vben, 'apps', 'web-solid', 'src', 'preferences.ts'), "import { defineOverridesPreferences } from '@vben/preferences';\nexport const cfg = { companyName: 'ateng-solid', companySiteLink: 'https://github.com/atengk/ateng-solid', source: '/logo.svg', colorPrimary: '#1d4ed8' };\n");
  writeTextFile(path.join(vben, 'apps', 'web-solid', 'src', 'locales', 'langs', 'zh-CN', 'authentication.json'), '{"pageTitle":"稳固底座 · 精密治理","pageDesc":"企业级统一认证、多租户与系统运维工作台"}\n');
  writeTextFile(path.join(vben, 'apps', 'web-solid', 'src', 'store', 'tenant.ts'), "export const K = 'solid-vben-active-tenant-id';\n");
  writeTextFile(path.join(vben, 'apps', 'web-solid', 'src', 'utils', '__tests__', 'mask-and-password.spec.ts'), "expect(evaluate('Ateng@2026')).toBeTruthy();\n");
  writeTextFile(path.join(vben, 'apps', 'web-solid', 'src', '__tests__', 'brand-and-layout.spec.ts'), "import { readFileSync } from 'node:fs';\nexpect('VITE_APP_TITLE=Ateng Solid 管理后台');\nconst faviconSvg = readFileSync('', 'utf8'); expect(faviconSvg).not.toContain('<rect'); expect(faviconSvg).toContain('#1d4ed8');\n");
  writeTextFile(path.join(vben, 'apps', 'web-solid', 'vite.config.ts'), "const r = 'https://github.com/atengk/ateng-solid-admin-web-vben'; const n = 'ateng-solid Repo';\n");
  writeTextFile(path.join(vben, 'deploy', 'docker', 'Dockerfile'), 'FROM ghcr.io/atengk/nginx-unprivileged:1.29\nCOPY /workspace/apps/web-solid/dist /usr/share/nginx/html\n');
  writeTextFile(path.join(vben, 'docs', 'agents', 'vben-and-antdv-next.md'), '# VBen apps/web-solid solid-vben\n');
  writeTextFile(path.join(vben, '.github', 'workflows', 'release.yml'), 'DEPLOY_TARGET: admin-web-vben\n');

  if (opts.withMp) {
    writeTextFile(path.join(mp, '.git', 'HEAD'), 'ref: refs/heads/dev\n');
    writeTextFile(path.join(mp, 'NOTICE'), 'ateng-solid-mp\nCopyright 2026 Ateng (atengk)\n');
    writeTextFile(path.join(mp, 'LICENSE'), 'Apache License\n');
    writeTextFile(
      path.join(mp, 'package.json'),
      JSON.stringify(
        {
          name: 'ateng-solid-mp',
          description: 'ateng-solid mp',
          dependencies: { '@dcloudio/uni-app': '3.0.0', '@wot-ui/ui': '^2.6.0' },
        },
        null,
        2,
      ),
    );
    writeTextFile(path.join(mp, '.env.example'), '# ateng-solid-mp\nVITE_WX_APPID=\nVITE_APP_TITLE=Ateng Solid 精品商城\n');
    writeTextFile(path.join(mp, '.env.development'), 'VITE_WX_APPID=\nVITE_APP_TITLE=Ateng Solid 精品商城\n');
    writeTextFile(path.join(mp, '.env.production'), 'VITE_WX_APPID=\nVITE_APP_TITLE=Ateng Solid 精品商城\n');
    writeTextFile(path.join(mp, 'index.html'), '<head><link rel="icon" type="image/svg+xml" href="/favicon.svg" /></head>\n');
    writeTextFile(path.join(mp, 'public', 'favicon.svg'), '<svg/>');
    writeTextFile(path.join(mp, 'src', 'static', 'favicon.svg'), '<svg/>');
    writeTextFile(path.join(mp, 'src', 'styles', 'main.scss'), ':root { --solid-mp-primary: #1d4ed8; --solid-mp-primary-hover: #1e40af; --solid-mp-primary-soft: #eff6ff; }\n');
    writeTextFile(
      path.join(mp, 'src', 'config', 'brand.ts'),
      "export const BRAND_CONFIG = {\n  shortName: 'Ateng Solid',\n  appTitle: 'Ateng Solid 精品商城',\n  storagePrefix: 'solid-mp',\n  markMode: 'default',\n  customLogoUrl: '',\n  primary: '#1D4ED8',\n  primaryHover: '#1E40AF',\n  primarySoft: '#EFF6FF',\n}\n",
    );
    writeTextFile(
      path.join(mp, 'pages.config.ts'),
      "export default { globalStyle: { navigationBarTitleText: 'Ateng Solid' }, tabBar: { selectedColor: '#1D4ED8', list: [\n  { pagePath: 'pages/home/index', text: '首页' },\n  // === EXT:MALL:START ===\n  { pagePath: 'pages/category/index', text: '分类' },\n  // === EXT:MALL:END ===\n  { pagePath: 'pages/mine/index', text: '我的' },\n] } }\n",
    );
    writeTextFile(path.join(mp, 'uno.config.ts'), "export default { theme: { colors: { primary: 'var(--wot-color-theme, #1D4ED8)' } } }\n");
    writeTextFile(path.join(mp, 'manifest.config.ts'), "export default { name: env.VITE_APP_TITLE || 'Ateng Solid 精品商城', description: 'ateng-solid 官方 C 端移动端小程序与 H5 消费端' }\n");
    writeTextFile(path.join(mp, 'vite.config.ts'), "const t = 'Ateng Solid 精品商城'\nconst s = [\n  'src/pages-member',\n  // === EXT:MALL:START ===\n  'src/pages-mall',\n  // === EXT:MALL:END ===\n]\n");
    writeTextFile(path.join(mp, 'scripts', 'ensure-base-files.mjs'), "const p = { globalStyle: { navigationBarTitleText: 'Ateng Solid' }, pages: [\n  // === EXT:MALL:START ===\n  { path: 'pages/category/index' },\n  // === EXT:MALL:END ===\n] }\n");
    writeTextFile(path.join(mp, 'src', 'tabbar', 'config.ts'), "export const TABBAR_ITEMS = [\n  { pagePath: 'pages/home/index' },\n  // === EXT:MALL:START ===\n  { pagePath: 'pages/cart/index' },\n  // === EXT:MALL:END ===\n]\n");
    writeTextFile(path.join(mp, 'src', 'App.vue'), "<script setup lang=\"ts\">\nimport { onLaunch } from '@dcloudio/uni-app'\n// === EXT:MALL:START ===\nimport { useCartStore } from '@/stores/cart'\n// === EXT:MALL:END ===\n</script>\n");
    writeTextFile(path.join(mp, 'src', 'pages', 'home', 'index.vue'), "<script setup lang=\"ts\">\n// === EXT:MALL:START ===\nconst mall = true\n// === EXT:MALL:END ===\n</script>\n<template>\n  <view>\n    <!-- === EXT:MALL:START === -->\n    <view>mall</view>\n    <!-- === EXT:MALL:END === -->\n  </view>\n</template>\n");
    writeTextFile(path.join(mp, 'src', 'pages', 'mine', 'index.vue'), "<script setup lang=\"ts\">\n// === EXT:MALL:START ===\nfunction openOrder() {}\n// === EXT:MALL:END ===\n</script>\n<template>\n  <view>\n    <!-- === EXT:MALL:START === -->\n    <view>orders</view>\n    <!-- === EXT:MALL:END === -->\n  </view>\n</template>\n");
    writeTextFile(path.join(mp, 'src', 'pages', 'category', 'index.vue'), '<template><view/></template>\n');
    writeTextFile(path.join(mp, 'src', 'pages', 'cart', 'index.vue'), '<template><view/></template>\n');
    writeTextFile(path.join(mp, 'src', 'pages-mall', 'product', 'list.vue'), '<template><view/></template>\n');
    writeTextFile(path.join(mp, 'src', 'api', 'mall.ts'), 'export const list = () => []\n');
    writeTextFile(path.join(mp, 'src', 'stores', 'cart.ts'), 'export const useCartStore = () => ({})\n');
    writeTextFile(path.join(mp, 'src', 'utils', 'sku.ts'), 'export const sku = 1\n');
    writeTextFile(path.join(mp, 'src', 'pages.json'), '{}\n');
    writeTextFile(path.join(mp, 'src', 'manifest.json'), '{}\n');
    writeTextFile(path.join(mp, 'src', 'types', 'uni-pages.d.ts'), '// gen\n');
    writeTextFile(path.join(mp, '__tests__', 'brand.spec.ts'), "expect(resolveBrandMonogram('Ateng Solid')).toBe('A')\n");
    for (const f of ['cart.spec.ts', 'sku-selector.spec.ts', 'checkout-and-pay.spec.ts', 'fulfillment-and-after-sale.spec.ts']) {
      writeTextFile(path.join(mp, '__tests__', f), 'export {}\n');
    }
    writeTextFile(path.join(mp, '.cliff.toml'), 'owner = "atengk"\nrepo = "ateng-solid-mp"\n');
    writeTextFile(path.join(mp, 'SECURITY.md'), 'ateng-solid-mp https://github.com/atengk/ateng-solid-mp\n');
    writeTextFile(path.join(mp, 'CONTRIBUTING.md'), 'ateng-solid-mp\n');
    writeTextFile(path.join(mp, '.github', 'CODEOWNERS'), '* @atengk\n');
    writeTextFile(path.join(mp, 'docs', 'agents', 'contracts.md'), 'ateng-solid-mp foundation-first-gate.md\n');
    writeTextFile(path.join(mp, 'docs', 'agents', 'foundation-first-gate.md'), '# upstream\n');
  }

  if (opts.withPortalWeb) {
    writeTextFile(path.join(portalWeb, '.git', 'HEAD'), 'ref: refs/heads/dev\n');
    writeTextFile(path.join(portalWeb, 'react-router.config.ts'), 'export default { ssr: true };\n');
    writeTextFile(
      path.join(portalWeb, 'package.json'),
      JSON.stringify(
        {
          name: 'ateng-solid-portal-web',
          description: 'ateng-solid portal web',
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
    writeTextFile(path.join(portalWeb, 'pnpm-lock.yaml'), "lockfileVersion: '9.0'\n");
    writeTextFile(
      path.join(portalWeb, 'app', 'config', 'brand.ts'),
      "export const BRAND_CONFIG = {\n  shortName: 'Ateng Solid',\n  siteTitle: import.meta.env.VITE_APP_TITLE || 'Ateng Solid',\n  metaDescription: 'desc',\n  footerText: '© 2027 Ateng Solid',\n  storagePrefix: 'solid-portal',\n  markMode: 'default',\n  customLogoSrc: '',\n  faviconSrc: '/favicon.svg',\n  primaryColorLight: '#1D4ED8',\n  primaryColorDark: '#3B82F6',\n};\n",
    );
    writeTextFile(
      path.join(portalWeb, 'app', 'styles', 'tokens.css'),
      ':root {\n  /* === BRAND_PRIMARY_TOKENS_START === */\n  --solid-portal-primary-light: #1d4ed8;\n  --solid-portal-primary-dark: #3b82f6;\n  --solid-portal-primary-hover-light: #1e40af;\n  --solid-portal-primary-hover-dark: #2563eb;\n  --solid-portal-primary-soft-light: #eff6ff;\n  --solid-portal-primary-soft-dark: rgba(59, 130, 246, 0.16);\n  --solid-portal-primary-border-light: rgba(29, 78, 216, 0.24);\n  --solid-portal-primary-border-dark: rgba(59, 130, 246, 0.36);\n  /* === BRAND_PRIMARY_TOKENS_END === */\n}\n',
    );
    writeTextFile(path.join(portalWeb, 'public', 'favicon.svg'), '<svg/>\n');
    writeTextFile(path.join(portalWeb, '.env.example'), '# ateng-solid-portal-web\n# PORTAL_PUBLIC_ORIGIN=\nVITE_APP_TITLE=Ateng Solid\n');
    writeTextFile(path.join(portalWeb, '.github', 'workflows', 'ci.yml'), 'name: Portal CI\n');
    writeTextFile(path.join(portalWeb, 'docs', 'deployment.md'), '# ateng-solid-portal-web deploy\n');
    writeTextFile(path.join(portalWeb, 'docs', 'agents', 'foundation-first-gate.md'), '# gate\n');
    writeTextFile(path.join(root, 'e2e', 'tests', 'e2e', 'ext-portal.spec.ts'), "export const EXT_PORTAL = 'ok';\n");
    writeTextFile(path.join(root, 'e2e', 'tests', 'e2e', 'portal-core.spec.ts'), "export const PORTAL_CORE = 'ok';\n");
    writeTextFile(path.join(root, 'e2e', 'tests', 'e2e', 'portal-collab.spec.ts'), "export const PORTAL_COLLAB = 'ok';\n");
  }

  return { root, srv, web, vben, mp, portalWeb };
}

test('schema rejects none+none and allows serverMode=none without javaPackage', () => {
  const bothNone = validateAndNormalizeInput({
    mode: 'full',
    topology: 'polyrepo',
    serverMode: 'none',
    adminWebVariant: 'none',
    mpVariant: 'none',
    appVariant: 'none',
    desktopVariant: 'none',
    portalWebVariant: 'none',
    projectSlug: 'only-err',
    brandShortName: 'Err',
    appTitle: 'Err Console',
  });
  assert.equal(bothNone.valid, false);
  assert.ok(bothNone.errors.some(e => e.includes('六端不能同时为 none')));

  const frontendOnly = validateAndNormalizeInput({
    mode: 'full',
    topology: 'polyrepo',
    serverMode: 'none',
    adminWebVariant: 'admin-web',
    projectSlug: 'front-only',
    brandShortName: 'Front',
    appTitle: 'Front Console',
  });
  assert.equal(frontendOnly.valid, true);
  assert.equal(frontendOnly.config.javaPackage, '');

  const singleVben = deriveIdentity(validateAndNormalizeInput({
    mode: 'full',
    topology: 'polyrepo',
    serverMode: 'monolith',
    adminWebVariant: 'admin-web-vben',
    projectSlug: 'nova-app',
    javaPackage: 'com.nova.app',
    brandShortName: 'Nova',
    appTitle: 'Nova App',
  }).config);
  assert.equal(singleVben.adminWebVbenRepoName, 'nova-app-admin-web');
  assert.equal(singleVben.vbenNamespace, 'nova-app');
  assert.equal(singleVben.vbenAppDir, 'apps/web-admin');
});

test('base container images and @vben/* packages are protected and ignored by residual scan', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'solid-img-prot-'));
  try {
    const docker = 'FROM ghcr.io/atengk/openjdk21-jre:21\nFROM registry.cn-chengdu.aliyuncs.com/atengk/nginx-unprivileged:1.29\nCOPY ateng-solid-server.jar /app.jar\n';
    const replaced = safeReplaceWithProtection(docker, [[/ateng-solid-server/g, 'acme-erp-server'], [/atengk\/ateng-solid/g, 'acme/acme-erp']]);
    assert.ok(replaced.includes('ghcr.io/atengk/openjdk21-jre:21'));
    assert.ok(replaced.includes('registry.cn-chengdu.aliyuncs.com/atengk/nginx-unprivileged:1.29'));
    assert.ok(replaced.includes('acme-erp-server.jar'));

    const vbenSrc = "import '@vben/preferences';\nimport '@vben-core/shadcn-ui';\nconst k = 'solid-vben-key';";
    const vbenOut = safeReplaceWithProtection(vbenSrc, [[/solid-vben-/g, 'acme-'], [/@vben\//g, '@acme/']]);
    assert.ok(vbenOut.includes('@vben/preferences'));
    assert.ok(vbenOut.includes('@vben-core/shadcn-ui'));
    assert.ok(vbenOut.includes('acme-key'));

    writeTextFile(path.join(tmp, 'deploy', 'Dockerfile'), 'FROM ghcr.io/atengk/openjdk21-jre:21\nFROM registry.cn-chengdu.aliyuncs.com/atengk/nginx-unprivileged:1.29\n');
    writeTextFile(path.join(tmp, 'packages', 'effects', 'access', 'a.spec.ts'), "describe('ateng-solid access', () => {});\n");
    const id = deriveIdentity(validateAndNormalizeInput({
      mode: 'full',
      topology: 'polyrepo',
      serverMode: 'cloud',
      adminWebVariant: 'admin-web-vben',
      projectSlug: 'acme',
      javaPackage: 'com.acme.app',
      brandShortName: 'Acme',
      appTitle: 'Acme',
    }).config);
    assert.deepEqual(scanResiduals([tmp], id), []);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  }
});

test('E2E-1: monolith + admin-web prunes cloud, vben and e2e cleanly', async () => {
  const { root } = createFullStackFixture();
  try {
    const res = await runCli([
      '--cwd', root, '--mode', 'full', '--topology', 'polyrepo',
      '--server-mode', 'monolith', '--admin-web', 'admin-web',
      '--slug', 'acme-erp', '--package', 'com.acme.erp',
      '--brand', 'Acme ERP', '--title', 'Acme ERP 管理后台', '--force', '--json',
    ]);
    assert.equal(res.exitCode, 0);
    assert.equal(res.report.ok, true);
    assert.equal(res.report.guardReport.foundationIntegrityOk, true);
    assert.deepEqual(res.report.guardReport.residualHits, []);
    assert.equal(fs.existsSync(path.join(root, 'ateng-solid-admin-web-vben')), false);
    assert.equal(fs.existsSync(path.join(root, 'e2e')), false);
    assert.equal(fs.existsSync(path.join(root, 'acme-erp-server', 'ateng-solid-cloud')), false);
    assert.equal(fs.existsSync(path.join(root, 'acme-erp-server', 'deploy', 'nacos')), false);
    assert.equal(fs.existsSync(path.join(root, 'acme-erp-server', 'scripts', 'cloud.sh')), false);
    assert.equal(fs.existsSync(path.join(root, 'deploy', 'compose', 'compose.cloud.yaml')), false);
    assert.equal(fs.existsSync(path.join(root, '.agents', 'skills', 'solid-admin-ux', 'SKILL.md')), true);

    const rootPom = fs.readFileSync(path.join(root, 'acme-erp-server', 'pom.xml'), 'utf8');
    assert.ok(!rootPom.includes('ateng-cloud-bom'));
    assert.ok(!rootPom.includes('ateng-cloud.version'));

    const shPath = path.join(root, 'scripts', 'acme-erp.sh');
    assert.ok(fs.existsSync(shPath));
    assertBashSyntaxOk(shPath);
    assertBashSyntaxOk(path.join(root, 'scripts', 'workspace.sh'));
    assertBashSyntaxOk(path.join(root, 'deploy', 'compose', 'deploy.sh'));
    const shText = fs.readFileSync(shPath, 'utf8');
    assert.ok(!shText.includes('cmd_test()'));
    assert.ok(!shText.includes('CLOUD_SCRIPT'));

    const ciText = fs.readFileSync(path.join(root, '.github', 'workflows', 'ci.yml'), 'utf8');
    assert.ok(!ciText.includes('verify-e2e-static'));
  } finally {
    fs.rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  }
});

test('E2E-2: cloud + admin-web-vben converges single vben name and retains core-tests', async () => {
  const { root } = createFullStackFixture();
  try {
    const res = await runCli([
      '--cwd', root, '--mode', 'full', '--topology', 'polyrepo',
      '--server-mode', 'cloud', '--admin-web', 'admin-web-vben',
      '--slug', 'nova-cloud', '--package', 'com.nova.cloud',
      '--brand', "Nova's Cloud", '--title', 'Nova 云控制台', '--force', '--json',
    ]);
    assert.equal(res.exitCode, 0);
    assert.equal(res.report.ok, true);
    assert.equal(res.report.guardReport.foundationIntegrityOk, true);
    assert.deepEqual(res.report.guardReport.residualHits, []);
    assert.equal(fs.existsSync(path.join(root, 'ateng-solid-admin-web')), false);
    assert.equal(fs.existsSync(path.join(root, '.agents', 'skills', 'solid-admin-ux')), false);
    assert.equal(fs.existsSync(path.join(root, 'deploy', 'compose', 'compose.yaml')), false);

    const vbenDir = path.join(root, 'nova-cloud-admin-web');
    assert.ok(fs.existsSync(path.join(vbenDir, 'apps', 'web-admin', 'package.json')));
    assert.equal(fs.existsSync(path.join(vbenDir, 'apps', 'web-solid')), false);
    const lockText = fs.readFileSync(path.join(vbenDir, 'pnpm-lock.yaml'), 'utf8');
    assert.ok(lockText.includes('  apps/web-admin:'));
    assert.ok(!lockText.includes('apps/web-solid:'));
    const faviconSvg = fs.readFileSync(path.join(vbenDir, 'apps', 'web-admin', 'public', 'favicon.svg'), 'utf8');
    assert.ok(!faviconSvg.includes('<rect'));
    assert.ok(faviconSvg.includes('prefers-color-scheme: dark'));
    assert.ok(fs.readFileSync(path.join(vbenDir, 'apps', 'web-admin', 'src', 'preferences.ts'), 'utf8').includes("Nova\\'s Cloud"));

    const coreTestsDir = path.join(root, 'nova-cloud-server', 'nova-cloud-core-tests');
    assert.equal(fs.existsSync(path.join(coreTestsDir, 'src', 'main')), false);
    assert.ok(fs.existsSync(path.join(coreTestsDir, 'src', 'test', 'java', 'com', 'nova', 'cloud', 'NovaCloudApplication.java')));
    assert.ok(fs.existsSync(path.join(coreTestsDir, 'src', 'test', 'resources', 'application.yml')));
    const corePom = fs.readFileSync(path.join(coreTestsDir, 'pom.xml'), 'utf8');
    assert.ok(corePom.includes('<goal>build-info</goal>'));
    assert.ok(!corePom.includes('<goal>repackage</goal>'));
    assert.equal(fs.existsSync(path.join(root, 'nova-cloud-server', 'scripts', 'server.sh')), false);
    assert.ok(fs.readFileSync(path.join(root, 'nova-cloud-server', '.github', 'workflows', 'release.yml'), 'utf8').includes('"-ne 3"'.slice(1, -1)));

    const composeCloud = fs.readFileSync(path.join(root, 'deploy', 'compose', 'compose.cloud.yaml'), 'utf8');
    assert.ok(composeCloud.includes('  admin-web:'));
    assert.ok(composeCloud.includes('nova-cloud-admin-web:'));
    assert.ok(composeCloud.includes('NOVA_CLOUD_WEB_PORT:-28001'));

    assertBashSyntaxOk(path.join(root, 'scripts', 'nova-cloud.sh'));
    assertBashSyntaxOk(path.join(root, 'deploy', 'compose', 'deploy.sh'));
  } finally {
    fs.rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  }
});

test('E2E-3 & E2E-4: both+both --keep-e2e and monorepo monolith+vben both pass guards', async () => {
  const f3 = createFullStackFixture();
  try {
    const r3 = await runCli([
      '--cwd', f3.root, '--mode', 'full', '--topology', 'polyrepo',
      '--server-mode', 'both', '--admin-web', 'both', '--keep-e2e',
      '--slug', 'omni-hub', '--package', 'com.omni.hub',
      '--brand', 'OmniHub', '--title', 'OmniHub Platform', '--force', '--json',
    ]);
    assert.equal(r3.exitCode, 0);
    assert.equal(r3.report.guardReport.foundationIntegrityOk, true);
    assert.deepEqual(r3.report.guardReport.residualHits, []);
    assert.ok(fs.existsSync(path.join(f3.root, 'omni-hub-admin-web-vben')));
    assert.ok(fs.existsSync(path.join(f3.root, 'e2e', 'tests', 'e2e', 'cloud-parity.spec.ts')));
    assertBashSyntaxOk(path.join(f3.root, 'scripts', 'omni-hub.sh'));
    assertBashSyntaxOk(path.join(f3.root, 'deploy', 'compose', 'deploy.sh'));
  } finally {
    fs.rmSync(f3.root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  }

  const f4 = createFullStackFixture();
  try {
    const r4 = await runCli([
      '--cwd', f4.root, '--mode', 'full', '--topology', 'monorepo',
      '--server-mode', 'monolith', '--admin-web', 'admin-web-vben',
      '--slug', 'mono-erp', '--package', 'com.mono.erp',
      '--brand', 'Mono ERP', '--title', 'Mono ERP', '--force', '--json',
    ]);
    assert.equal(r4.exitCode, 0);
    assert.equal(r4.report.guardReport.foundationIntegrityOk, true);
    assert.deepEqual(r4.report.guardReport.residualHits, []);
    assert.equal(fs.existsSync(path.join(f4.root, 'mono-erp-admin-web', '.git')), false);
    assert.equal(fs.existsSync(path.join(f4.root, 'mono-erp-admin-web', '.github')), false);
    assert.ok(fs.existsSync(path.join(f4.root, 'mono-erp-admin-web', 'docs', 'agents', 'vben-and-antdv-next.md')));
    assertBashSyntaxOk(path.join(f4.root, 'scripts', 'workspace.sh'));
  } finally {
    fs.rmSync(f4.root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  }
});

test('E2E-5..7: brand pruning, single-side none, and prerelease scoping', async () => {
  const f5 = createFullStackFixture({ prerelease: true });
  try {
    const blocked = await runCli([
      '--cwd', f5.root, '--mode', 'brand', '--topology', 'polyrepo',
      '--server-mode', 'monolith', '--admin-web', 'admin-web-vben',
      '--slug', 'brand-vben', '--brand', 'BrandVBen', '--title', 'Brand VBen', '--force', '--json',
    ]);
    assert.equal(blocked.exitCode, 3);
    assert.equal(blocked.report.guardReport.prereleaseBlocked, true);

    const allowed = await runCli([
      '--cwd', f5.root, '--mode', 'brand', '--topology', 'polyrepo',
      '--server-mode', 'monolith', '--admin-web', 'admin-web-vben',
      '--slug', 'brand-vben', '--brand', 'BrandVBen', '--title', 'Brand VBen', '--allow-prerelease', '--force', '--json',
    ]);
    assert.equal(allowed.exitCode, 0);
    assert.equal(fs.existsSync(path.join(f5.root, 'ateng-solid-admin-web')), false);
    assert.equal(fs.existsSync(path.join(f5.root, 'ateng-solid-server', 'ateng-solid-cloud')), false);
    assert.ok(fs.existsSync(path.join(f5.root, 'ateng-solid-admin-web-vben', 'apps', 'web-solid')));
    assertBashSyntaxOk(path.join(f5.root, 'scripts', 'solid.sh'));
  } finally {
    fs.rmSync(f5.root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  }

  const f6 = createFullStackFixture();
  try {
    const r6 = await runCli([
      '--cwd', f6.root, '--mode', 'full', '--topology', 'polyrepo',
      '--server-mode', 'none', '--admin-web', 'admin-web',
      '--slug', 'ui-only', '--brand', 'UIOnly', '--title', 'UI Only', '--force', '--json',
    ]);
    assert.equal(r6.exitCode, 0);
    assert.equal(fs.existsSync(path.join(f6.root, 'ateng-solid-server')), false);
    assert.equal(fs.existsSync(path.join(f6.root, 'deploy', 'compose')), false);
    assert.equal(fs.existsSync(path.join(f6.root, 'deploy')), false);
    assertBashSyntaxOk(path.join(f6.root, 'scripts', 'ui-only.sh'));
  } finally {
    fs.rmSync(f6.root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  }

  // Scoped prerelease gate ignores pruned repos/cloud modules
  const f7 = createFullStackFixture({ prerelease: true });
  try {
    // Make boot 1.2.0 locked while cloud stays 1.0.1-SNAPSHOT and admin-web stays .yalc
    writeTextFile(path.join(f7.srv, 'pom.xml'), '<project><properties><ateng-boot.version>1.2.0</ateng-boot.version><ateng-cloud.version>1.0.1-SNAPSHOT</ateng-cloud.version></properties></project>');
    const gate = checkPrereleaseFoundation(
      { serverDir: f7.srv, adminWebDir: f7.web, adminWebVbenDir: f7.vben },
      false,
      { serverMode: 'monolith', adminWebVariant: 'admin-web-vben' },
    );
    assert.equal(gate.blocked, false);

    const before = captureFoundationSnapshot({ serverDir: f7.srv, adminWebDir: f7.web, adminWebVbenDir: f7.vben, keepServer: true, keepCloud: false, keepAdminWeb: false, keepAdminWebVben: true });
    assert.equal(before['io.github.atengk.cloud.'], undefined);
    assert.equal(verifyFoundationIntegrity(before, before).ok, true);
  } finally {
    fs.rmSync(f7.root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  }
});

test('single-repo contexts (single-server cloud & single-admin-web-vben) and monolith+none pass guards', async () => {
  const fSingleSrv = createFullStackFixture();
  try {
    const rSrv = await runCli([
      '--cwd', fSingleSrv.srv, '--mode', 'full', '--topology', 'single',
      '--server-mode', 'cloud', '--slug', 'srv-cloud', '--package', 'com.srv.cloud',
      '--brand', 'SrvCloud', '--title', 'Srv Cloud', '--force', '--json',
    ]);
    assert.equal(rSrv.exitCode, 0);
    assert.equal(rSrv.report.guardReport.foundationIntegrityOk, true);
    assert.deepEqual(rSrv.report.guardReport.residualHits, []);
    assert.ok(fs.existsSync(path.join(fSingleSrv.srv, 'srv-cloud-core-tests', 'src', 'test', 'java', 'com', 'srv', 'cloud', 'SrvCloudApplication.java')));
    assert.equal(fs.existsSync(path.join(fSingleSrv.srv, 'scripts', 'server.sh')), false);
  } finally {
    fs.rmSync(fSingleSrv.root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  }

  const fSingleVben = createFullStackFixture();
  try {
    const customFav = path.join(fSingleVben.root, 'brand.png');
    fs.writeFileSync(customFav, Buffer.from([0x89, 0x50, 0x4e, 0x47]));
    const rVben = await runCli([
      '--cwd', fSingleVben.vben, '--mode', 'full', '--topology', 'single',
      '--slug', 'vben-only', '--brand', 'VbenOnly', '--title', 'Vben Only',
      '--favicon', customFav, '--force', '--json',
    ]);
    assert.equal(rVben.exitCode, 0);
    assert.equal(rVben.report.guardReport.foundationIntegrityOk, true);
    assert.deepEqual(rVben.report.guardReport.residualHits, []);
    assert.ok(fs.existsSync(path.join(fSingleVben.vben, 'apps', 'web-admin', 'public', 'favicon.png')));
    assert.equal(fs.existsSync(path.join(fSingleVben.vben, 'apps', 'web-admin', 'public', 'favicon.svg')), false);
    const brandSpec = fs.readFileSync(path.join(fSingleVben.vben, 'apps', 'web-admin', 'src', '__tests__', 'brand-and-layout.spec.ts'), 'utf8');
    assert.ok(brandSpec.includes("public/favicon.png"));
  } finally {
    fs.rmSync(fSingleVben.root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  }

  const fSrvOnly = createFullStackFixture();
  try {
    const rSrvOnly = await runCli([
      '--cwd', fSrvOnly.root, '--mode', 'full', '--topology', 'polyrepo',
      '--server-mode', 'monolith', '--admin-web', 'none',
      '--slug', 'api-core', '--package', 'com.api.core',
      '--brand', 'ApiCore', '--title', 'API Core', '--force', '--json',
    ]);
    assert.equal(rSrvOnly.exitCode, 0);
    assert.equal(rSrvOnly.report.ok, true);
    assert.equal(fs.existsSync(path.join(fSrvOnly.root, 'ateng-solid-admin-web')), false);
    assert.equal(fs.existsSync(path.join(fSrvOnly.root, 'ateng-solid-admin-web-vben')), false);
    assert.equal(fs.existsSync(path.join(fSrvOnly.root, '.agents', 'skills', 'solid-admin-ux')), false);
    assert.equal(fs.existsSync(path.join(fSrvOnly.root, 'deploy', 'compose')), false);
    assertBashSyntaxOk(path.join(fSrvOnly.root, 'scripts', 'api-core.sh'));
  } finally {
    fs.rmSync(fSrvOnly.root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  }
});

test('single-mp prunes mall cleanly and writes mpAppId only to .env.local', async () => {
  const fMp = createFullStackFixture({ withMp: true });
  try {
    const res = await runCli([
      '--cwd', fMp.mp,
      '--mode', 'full',
      '--topology', 'single',
      '--extensions', 'member',
      '--slug', 'nova-shop',
      '--brand', 'Nova',
      '--primary-color', '#0f766e',
      '--mp-appid', 'wx0123456789abcdef',
      '--force',
      '--json',
    ]);
    assert.equal(res.exitCode, 0);
    assert.equal(res.report.ok, true);
    assert.equal(res.report.schemaVersion, '1.6');
    assert.equal(res.report.stackProfile.mpVariant, 'mp');
    assert.equal(res.report.guardReport.foundationIntegrityOk, true);
    assert.deepEqual(res.report.guardReport.residualHits, []);
    assert.equal(fs.existsSync(path.join(fMp.mp, 'src', 'pages-mall')), false);
    assert.equal(fs.existsSync(path.join(fMp.mp, 'src', 'pages', 'category')), false);
    assert.equal(fs.existsSync(path.join(fMp.mp, 'src', 'pages', 'cart')), false);
    assert.equal(fs.existsSync(path.join(fMp.mp, 'src', 'pages.json')), false);
    assert.ok(!fs.readFileSync(path.join(fMp.mp, '.env.example'), 'utf8').includes('wx0123456789abcdef'));
    assert.ok(!fs.readFileSync(path.join(fMp.mp, '.env.development'), 'utf8').includes('wx0123456789abcdef'));
    assert.ok(!fs.readFileSync(path.join(fMp.mp, '.env.production'), 'utf8').includes('wx0123456789abcdef'));
    assert.ok(fs.readFileSync(path.join(fMp.mp, '.env.local'), 'utf8').includes('VITE_WX_APPID=wx0123456789abcdef'));
    assert.ok(fs.readFileSync(path.join(fMp.mp, 'src', 'styles', 'main.scss'), 'utf8').includes('--solid-mp-primary: #0f766e;'));
    assert.ok(!fs.readFileSync(path.join(fMp.mp, 'pages.config.ts'), 'utf8').includes('EXT:MALL'));
    assert.ok(!fs.readFileSync(path.join(fMp.mp, 'src', 'pages', 'home', 'index.vue'), 'utf8').includes('EXT:MALL'));
  } finally {
    fs.rmSync(fMp.root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  }
});

test('portal-web workspace compose retention matrix (server+portal no profile, full-stack with profile, brand single-prune)', async () => {
  // 1. 纯后端 + 门户（无管理端）：保留根 deploy/compose，portal-web 去 Profile，deploy.sh 无守卫
  const fSrvPortal = createFullStackFixture({ withPortalWeb: true });
  try {
    const res = await runCli([
      '--cwd', fSrvPortal.root,
      '--mode', 'full',
      '--topology', 'polyrepo',
      '--server-mode', 'monolith',
      '--admin-web', 'none',
      '--portal-web', 'portal',
      '--extensions', 'portal',
      '--slug', 'acme-portal',
      '--package', 'com.acme.portal',
      '--brand', 'Acme Portal',
      '--title', '星辰集团平台',
      '--portal-title', '星辰集团官网',
      '--force',
      '--json',
    ]);
    assert.equal(res.exitCode, 0);
    assert.equal(res.report.ok, true);
    assert.equal(res.report.schemaVersion, '1.6');
    assert.equal(res.report.guardReport.foundationIntegrityOk, true);
    assert.deepEqual(res.report.guardReport.residualHits, []);
    assert.equal(fs.existsSync(path.join(fSrvPortal.root, 'acme-portal-portal-web', 'AGENTS.md')), true);
    assert.equal(fs.existsSync(path.join(fSrvPortal.root, 'ateng-solid-admin-web')), false);
    assert.equal(fs.existsSync(path.join(fSrvPortal.root, 'ateng-solid-admin-web-vben')), false);

    const composeYaml = fs.readFileSync(path.join(fSrvPortal.root, 'deploy', 'compose', 'compose.yaml'), 'utf8');
    assert.ok(composeYaml.includes('  portal-web:'));
    assert.equal(composeYaml.includes('profiles: ["portal"]'), false);
    assert.equal(composeYaml.includes('profiles:'), false);
    const deployShPath = path.join(fSrvPortal.root, 'deploy', 'compose', 'deploy.sh');
    const deploySh = fs.readFileSync(deployShPath, 'utf8');
    assert.ok(deploySh.includes('portal-web'));
    assert.equal(deploySh.includes('enforce_portal_profile_guard'), false);
    assertBashSyntaxOk(deployShPath);

    const runtimeShPath = path.join(fSrvPortal.root, 'scripts', 'acme-portal.sh');
    const runtimeSh = fs.readFileSync(runtimeShPath, 'utf8');
    assert.ok(runtimeSh.includes('PORTAL_WEB_DIR='));
    assert.ok(runtimeSh.includes('is_http_healthz_ok'));
    assertBashSyntaxOk(runtimeShPath);

    const gi = fs.readFileSync(path.join(fSrvPortal.root, '.gitignore'), 'utf8');
    assert.ok(gi.includes('/acme-portal-portal-web/'));
  } finally {
    fs.rmSync(fSrvPortal.root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  }

  // 2. 全栈（双后端 + 双管理端 + 门户）：Compose 保留 portal Profile，deploy.sh 含 Profile 守卫
  const fFullPortal = createFullStackFixture({ withPortalWeb: true });
  try {
    const res = await runCli([
      '--cwd', fFullPortal.root,
      '--mode', 'full',
      '--topology', 'polyrepo',
      '--server-mode', 'both',
      '--admin-web', 'both',
      '--portal-web', 'portal',
      '--extensions', 'all',
      '--slug', 'omni-site',
      '--package', 'com.omni.site',
      '--brand', 'Omni Site',
      '--title', 'Omni 控制台',
      '--portal-title', 'Omni 官网',
      '--force',
      '--json',
    ]);
    assert.equal(res.exitCode, 0);
    assert.equal(res.report.ok, true);
    assert.equal(res.report.guardReport.foundationIntegrityOk, true);
    assert.deepEqual(res.report.guardReport.residualHits, []);

    const monoCompose = fs.readFileSync(path.join(fFullPortal.root, 'deploy', 'compose', 'compose.yaml'), 'utf8');
    const cloudCompose = fs.readFileSync(path.join(fFullPortal.root, 'deploy', 'compose', 'compose.cloud.yaml'), 'utf8');
    assert.ok(monoCompose.includes('  portal-web:'));
    assert.ok(monoCompose.includes('profiles: ["portal"]'));
    assert.ok(cloudCompose.includes('  portal-web:'));
    assert.ok(cloudCompose.includes('profiles: ["portal"]'));

    const deployEnv = fs.readFileSync(path.join(fFullPortal.root, 'deploy', 'compose', '.env.example'), 'utf8');
    assert.ok(deployEnv.includes('# COMPOSE_PROFILES=portal'));
    assert.ok(deployEnv.includes('PORTAL_WEB_PORT=28004'));

    const deployShPath = path.join(fFullPortal.root, 'deploy', 'compose', 'deploy.sh');
    const deploySh = fs.readFileSync(deployShPath, 'utf8');
    assert.ok(deploySh.includes('enforce_portal_profile_guard'));
    assertBashSyntaxOk(deployShPath);
    assertBashSyntaxOk(path.join(fFullPortal.root, 'scripts', 'omni-site.sh'));
  } finally {
    fs.rmSync(fFullPortal.root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  }

  // 3. brand 模式仅单裁门户（server=both + admin-web=both + portal-web=none）：触发 Compose 重写并净除 portal-web
  const fBrandPrunePortal = createFullStackFixture({ withPortalWeb: true });
  try {
    const res = await runCli([
      '--cwd', fBrandPrunePortal.root,
      '--mode', 'brand',
      '--topology', 'polyrepo',
      '--server-mode', 'both',
      '--admin-web', 'both',
      '--portal-web', 'none',
      '--slug', 'brand-core',
      '--brand', 'Brand Core',
      '--title', 'Brand Core 控制台',
      '--force',
      '--json',
    ]);
    assert.equal(res.exitCode, 0);
    assert.equal(res.report.ok, true);
    assert.equal(fs.existsSync(path.join(fBrandPrunePortal.root, 'ateng-solid-portal-web')), false);

    const monoCompose = fs.readFileSync(path.join(fBrandPrunePortal.root, 'deploy', 'compose', 'compose.yaml'), 'utf8');
    const cloudCompose = fs.readFileSync(path.join(fBrandPrunePortal.root, 'deploy', 'compose', 'compose.cloud.yaml'), 'utf8');
    assert.equal(monoCompose.includes('portal-web'), false);
    assert.equal(cloudCompose.includes('portal-web'), false);

    const deployShPath = path.join(fBrandPrunePortal.root, 'deploy', 'compose', 'deploy.sh');
    const deploySh = fs.readFileSync(deployShPath, 'utf8');
    assert.equal(deploySh.includes('portal-web'), false);
    assert.equal(deploySh.includes('enforce_portal_profile_guard'), false);
    assertBashSyntaxOk(deployShPath);
  } finally {
    fs.rmSync(fBrandPrunePortal.root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  }
});

test('monorepo portal-web CI/gitignore linkage and --keep-e2e selective portal spec pruning', async () => {
  // 1. Monorepo 保留门户：生成 portal-web-ci、.gitignore 追加 .react-router/ 与 build/、清理嵌套 .git/.github
  const fMono = createFullStackFixture({ withPortalWeb: true });
  try {
    const res = await runCli([
      '--cwd', fMono.root,
      '--mode', 'full',
      '--topology', 'monorepo',
      '--server-mode', 'monolith',
      '--admin-web', 'admin-web',
      '--portal-web', 'portal',
      '--extensions', 'portal',
      '--slug', 'mono-portal',
      '--package', 'com.mono.portal',
      '--brand', 'Mono Portal',
      '--title', 'Mono 控制台',
      '--portal-title', 'Mono 官网',
      '--force',
      '--json',
    ]);
    assert.equal(res.exitCode, 0);
    assert.equal(res.report.ok, true);
    assert.equal(res.report.guardReport.foundationIntegrityOk, true);
    assert.deepEqual(res.report.guardReport.residualHits, []);

    assert.equal(fs.existsSync(path.join(fMono.root, 'mono-portal-portal-web', 'AGENTS.md')), true);
    assert.equal(fs.existsSync(path.join(fMono.root, 'mono-portal-portal-web', '.git')), false);
    assert.equal(fs.existsSync(path.join(fMono.root, 'mono-portal-portal-web', '.github')), false);

    const monoCi = fs.readFileSync(path.join(fMono.root, '.github', 'workflows', 'ci.yml'), 'utf8');
    assert.ok(monoCi.includes('portal_web_changed:'));
    assert.ok(monoCi.includes('portal-web-ci:'));
    assert.ok(monoCi.includes('node --check build/server-entry.mjs'));

    const monoGi = fs.readFileSync(path.join(fMono.root, '.gitignore'), 'utf8');
    assert.ok(monoGi.includes('.react-router/'));
    assert.ok(monoGi.includes('build/'));
    assertBashSyntaxOk(path.join(fMono.root, 'scripts', 'workspace.sh'));
  } finally {
    fs.rmSync(fMono.root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  }

  // 2. --keep-e2e 且保留 portal 扩展但裁剪 portal-web：保留 ext-portal.spec.ts，精准删 portal-core/collab
  const fE2e = createFullStackFixture({ withPortalWeb: true });
  try {
    const res = await runCli([
      '--cwd', fE2e.root,
      '--mode', 'full',
      '--topology', 'polyrepo',
      '--server-mode', 'monolith',
      '--admin-web', 'admin-web',
      '--portal-web', 'none',
      '--extensions', 'portal',
      '--keep-e2e',
      '--slug', 'cms-only',
      '--package', 'com.cms.only',
      '--brand', 'Cms Only',
      '--title', 'CMS 控制台',
      '--force',
      '--json',
    ]);
    assert.equal(res.exitCode, 0);
    assert.equal(res.report.ok, true);
    assert.equal(fs.existsSync(path.join(fE2e.root, 'ateng-solid-portal-web')), false);
    assert.equal(fs.existsSync(path.join(fE2e.root, 'e2e', 'tests', 'e2e', 'ext-portal.spec.ts')), true);
    assert.equal(fs.existsSync(path.join(fE2e.root, 'e2e', 'tests', 'e2e', 'portal-core.spec.ts')), false);
    assert.equal(fs.existsSync(path.join(fE2e.root, 'e2e', 'tests', 'e2e', 'portal-collab.spec.ts')), false);
    assertBashSyntaxOk(path.join(fE2e.root, 'scripts', 'cms-only.sh'));
  } finally {
    fs.rmSync(fE2e.root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  }
});
