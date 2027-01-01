/**
 * 脚手架 1.2 声明式扩展裁剪、brand 运行期开关与底座快照预排除集成测试。
 *
 * @author Ateng
 * @since 2026-12-03
 */

import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { PassThrough } from 'node:stream';
import test from 'node:test';
import {
  OFFICIAL_EXTENSIONS,
  SHARED_FOUNDATION_ASSETS,
  parseExtensionSelection,
  pruneFrontendExtensionAssets,
  removeMavenDependencies,
  removePackageDependencies,
  removePackageScripts,
  removePnpmCatalogDependencies,
  removeYamlExcludePaths,
  resolvePrunedSharedAssets,
  stripJsMarkerBlocks,
  stripYamlMarkerBlocks,
} from '../extensions-manifest.mjs';
import { deriveIdentity } from '../derive.mjs';
import { OpRecorder } from '../fs-ops.mjs';
import { captureFoundationSnapshot, scanResiduals, verifyFoundationIntegrity } from '../guards.mjs';
import { promptInteractive, runCli } from '../index.mjs';
import { validateAndNormalizeInput } from '../schema.mjs';
import {
  renderRootComposeCloudYaml,
  renderRootComposeYaml,
  renderRootDeployEnvExample,
} from '../templates/runtime-and-deploy.mjs';

const SYNTHETIC_EXTENSIONS = [
  {
    id: 'alpha',
    label: '扩展 Alpha',
    description: '合成测试扩展 Alpha（启用 prod 跳过与后端强依赖）',
    requiresServer: true,
    skipProdFiles: true,
    anchorsExclusionMarkerIds: ['EXT_ALPHA_DEP', 'EXT_ALPHA_CFG', 'EXT_ALPHA_COMPOSE'],
    anchorsExclusionPatterns: [/ateng\.boot\.alpha-helper[^\r\n]*/g],
    runtimeToggleConfigKeys: ['ateng.solid.ext.alpha.enabled'],
    runtimeToggleEnvVars: ['SOLID_EXT_ALPHA_ENABLED'],
    server: {
      mavenModules: ['ateng-solid-ext-alpha'],
      hostDependencies: [
        { pomRelPath: 'ateng-solid-bootstrap/pom.xml', artifactId: 'ateng-solid-ext-alpha', markerId: 'EXT_ALPHA_DEP' },
        {
          pomRelPath: 'ateng-solid-cloud/ateng-solid-cloud-system/pom.xml',
          artifactId: 'ateng-solid-ext-alpha',
          markerId: 'EXT_ALPHA_DEP',
        },
      ],
      extraPaths: ['docs/agents/ext-alpha.md'],
      classSuffixes: ['ExtAlphaAutoConfiguration'],
      yamlMarkerBlocks: [
        { fileRelPath: 'ateng-solid-bootstrap/src/main/resources/application.yml', markerId: 'EXT_ALPHA_CFG' },
        { fileRelPath: 'deploy/nacos/ateng-solid-cloud-gateway.yaml', markerId: 'EXT_ALPHA_CFG' },
      ],
      gatewayRouteIds: ['solid-ext-alpha'],
      gatewayExcludePaths: ['/ext-alpha/public/**'],
      securityExcludePaths: ['/api/ext-alpha/**'],
    },
    adminWeb: {
      moduleDirs: ['src/modules/ext-alpha'],
    },
    adminWebVben: {
      moduleDirs: ['apps/web-solid/src/modules/ext-alpha'],
      cspellWords: ['extalpha'],
    },
    compose: {
      markerIds: ['EXT_ALPHA_COMPOSE'],
      envVars: ['SOLID_EXT_ALPHA_BUCKET'],
    },
  },
  {
    id: 'beta',
    label: '扩展 Beta',
    description: '合成测试扩展 Beta（强依赖 Alpha 且含底座锚点）',
    requiresExtensions: ['alpha'],
    requiresServer: true,
    skipProdFiles: false,
    anchorsExclusionMarkerIds: ['EXT_BETA_DEP', 'EXT_BETA_CFG', 'EXT_BETA_COMPOSE'],
    runtimeToggleConfigKeys: ['ateng.solid.ext.beta.enabled'],
    runtimeToggleEnvVars: ['SOLID_EXT_BETA_ENABLED'],
    server: {
      mavenModules: ['ateng-solid-ext-beta'],
      hostDependencies: [
        { pomRelPath: 'ateng-solid-bootstrap/pom.xml', artifactId: 'ateng-solid-ext-beta', markerId: 'EXT_BETA_DEP' },
        {
          pomRelPath: 'ateng-solid-cloud/ateng-solid-cloud-system/pom.xml',
          artifactId: 'ateng-solid-ext-beta',
          markerId: 'EXT_BETA_DEP',
        },
      ],
      extraPaths: ['docs/agents/ext-beta.md'],
      classSuffixes: ['ExtBetaAutoConfiguration'],
      yamlMarkerBlocks: [
        { fileRelPath: 'ateng-solid-bootstrap/src/main/resources/application.yml', markerId: 'EXT_BETA_CFG' },
        { fileRelPath: 'deploy/nacos/ateng-solid-cloud-gateway.yaml', markerId: 'EXT_BETA_CFG' },
      ],
      gatewayRouteIds: ['solid-ext-beta'],
      gatewayExcludePaths: ['/ext-beta/webhook/**'],
      securityExcludePaths: ['/api/ext-beta/callback'],
    },
    adminWeb: {
      moduleDirs: ['src/modules/ext-beta'],
      extraPaths: ['src/api/ext-beta.ts'],
    },
    adminWebVben: {
      moduleDirs: ['apps/web-solid/src/modules/ext-beta'],
      extraPaths: ['apps/web-solid/src/api/ext-beta.ts'],
      cspellWords: ['extbeta', 'betaprop'],
    },
    compose: {
      markerIds: ['EXT_BETA_COMPOSE'],
      envVars: ['SOLID_EXT_BETA_TOKEN'],
    },
  },
];

function writeFile(targetPath, content) {
  fs.mkdirSync(path.dirname(targetPath), { recursive: true });
  fs.writeFileSync(targetPath, content, 'utf8');
}

function createExtFullStackFixture(baseDir) {
  writeFile(
    path.join(baseDir, 'scripts', 'solid.sh'),
    '#!/usr/bin/env bash\nPROJECT="ateng-solid"\necho "$PROJECT"\n',
  );
  writeFile(
    path.join(baseDir, 'README.md'),
    '# Ateng Solid\n\nRepo: https://github.com/atengk/ateng-solid\n',
  );
  writeFile(path.join(baseDir, 'AGENTS.md'), '# ateng-solid AGENTS\n');
  writeFile(path.join(baseDir, 'llms.txt'), '# ateng-solid\n');
  writeFile(path.join(baseDir, 'CONTEXT-MAP.md'), '# CONTEXT-MAP\n');
  writeFile(path.join(baseDir, 'docs', 'agents', 'foundation-first-gate.md'), '# gate\n');
  writeFile(path.join(baseDir, 'docs', 'agents', 'issue-tracker.md'), '# tracker\n');

  writeFile(
    path.join(baseDir, 'deploy', 'compose', 'compose.yaml'),
    `services:
  server:
    image: ateng-solid-server:latest
# === EXT:EXT_BETA_COMPOSE:START ===
  beta-worker:
    image: busybox:1.36
    environment:
      TOKEN: \${SOLID_EXT_BETA_TOKEN}
# === EXT:EXT_BETA_COMPOSE:END ===
`,
  );
  writeFile(
    path.join(baseDir, 'deploy', 'compose', 'compose.cloud.yaml'),
    'services:\n  gateway:\n    image: ateng-solid-cloud-gateway:latest\n',
  );
  writeFile(
    path.join(baseDir, 'deploy', 'compose', '.env.example'),
    `COMPOSE_PROJECT_NAME=ateng-solid
SOLID_TENANT_ENABLED=false
SOLID_AUTH_CAPTCHA_ENABLED=true
# === EXT:EXT_ALPHA_COMPOSE:START ===
SOLID_EXT_ALPHA_ENABLED=false
SOLID_EXT_ALPHA_BUCKET=solid-bucket
# === EXT:EXT_ALPHA_COMPOSE:END ===
# === EXT:EXT_BETA_COMPOSE:START ===
SOLID_EXT_BETA_ENABLED=true
SOLID_EXT_BETA_TOKEN=placeholder
# === EXT:EXT_BETA_COMPOSE:END ===
`,
  );
  writeFile(path.join(baseDir, 'deploy', 'compose', 'deploy.sh'), '#!/usr/bin/env bash\necho ok\n');
  writeFile(path.join(baseDir, 'deploy', 'compose', 'update.sh'), '#!/usr/bin/env bash\necho old\n');

  const srv = path.join(baseDir, 'ateng-solid-server');
  writeFile(
    path.join(srv, 'pom.xml'),
    `<project>
  <modelVersion>4.0.0</modelVersion>
  <groupId>io.github.atengk</groupId>
  <artifactId>ateng-solid-server</artifactId>
  <version>1.0.0</version>
  <packaging>pom</packaging>
  <description>ateng-solid backend</description>
  <modules>
    <module>ateng-solid-common</module>
    <module>ateng-solid-system-api</module>
    <module>ateng-solid-security</module>
    <module>ateng-solid-system</module>
    <module>ateng-solid-auth</module>
    <module>ateng-solid-bootstrap</module>
    <module>ateng-solid-ext-alpha</module>
    <module>ateng-solid-ext-beta</module>
    <module>ateng-solid-cloud</module>
  </modules>
  <properties>
    <ateng-boot.version>1.0.0</ateng-boot.version>
    <ateng-cloud.version>1.0.0</ateng-cloud.version>
  </properties>
  <dependencyManagement>
    <dependencies>
      <dependency>
        <groupId>io.github.atengk</groupId>
        <artifactId>ateng-boot-bom</artifactId>
        <version>\${ateng-boot.version}</version>
      </dependency>
      <dependency>
        <groupId>io.github.atengk</groupId>
        <artifactId>ateng-cloud-bom</artifactId>
        <version>\${ateng-cloud.version}</version>
      </dependency>
    </dependencies>
  </dependencyManagement>
</project>
`,
  );

  for (const coreMod of ['ateng-solid-common', 'ateng-solid-system-api', 'ateng-solid-system', 'ateng-solid-auth']) {
    writeFile(
      path.join(srv, coreMod, 'pom.xml'),
      `<project>
  <parent>
    <groupId>io.github.atengk</groupId>
    <artifactId>ateng-solid-server</artifactId>
    <version>1.0.0</version>
  </parent>
  <artifactId>${coreMod}</artifactId>
</project>
`,
    );
  }
  writeFile(
    path.join(srv, 'ateng-solid-common', 'src', 'main', 'java', 'io', 'github', 'atengk', 'solid', 'common', 'SolidConstants.java'),
    `package io.github.atengk.solid.common;

import io.github.atengk.boot.core.BaseConstant;

public final class SolidConstants {
  public static final String PREFIX = "solid:";
}
`,
  );

  writeFile(
    path.join(srv, 'ateng-solid-security', 'pom.xml'),
    `<project>
  <parent>
    <groupId>io.github.atengk</groupId>
    <artifactId>ateng-solid-server</artifactId>
    <version>1.0.0</version>
  </parent>
  <artifactId>ateng-solid-security</artifactId>
</project>
`,
  );
  writeFile(
    path.join(srv, 'ateng-solid-security', 'src', 'main', 'java', 'io', 'github', 'atengk', 'solid', 'security', 'SolidSecurityAutoConfiguration.java'),
    `package io.github.atengk.solid.security;

public class SolidSecurityAutoConfiguration {
}
`,
  );
  writeFile(
    path.join(srv, 'ateng-solid-security', 'src', 'main', 'java', 'io', 'github', 'atengk', 'solid', 'security', 'SolidSecurityWebMvcConfigurer.java'),
    `package io.github.atengk.solid.security;

import java.util.List;

public class SolidSecurityWebMvcConfigurer {
  public List<String> excludes() {
    return List.of(
      "/auth/login",
      "/api/ext-alpha/**",
      "/api/ext-beta/callback"
    );
  }
}
`,
  );

  writeFile(
    path.join(srv, 'ateng-solid-bootstrap', 'pom.xml'),
    `<project>
  <parent>
    <groupId>io.github.atengk</groupId>
    <artifactId>ateng-solid-server</artifactId>
    <version>1.0.0</version>
  </parent>
  <artifactId>ateng-solid-bootstrap</artifactId>
  <dependencies>
    <dependency>
      <groupId>io.github.atengk</groupId>
      <artifactId>ateng-solid-system</artifactId>
    </dependency>
    <!-- === EXT:EXT_ALPHA_DEP:START === -->
    <dependency>
      <groupId>io.github.atengk</groupId>
      <artifactId>ateng-solid-ext-alpha</artifactId>
    </dependency>
    <!-- === EXT:EXT_ALPHA_DEP:END === -->
    <!-- === EXT:EXT_BETA_DEP:START === -->
    <dependency>
      <groupId>io.github.atengk</groupId>
      <artifactId>ateng-solid-ext-beta</artifactId>
    </dependency>
    <!-- === EXT:EXT_BETA_DEP:END === -->
  </dependencies>
</project>
`,
  );
  writeFile(
    path.join(srv, 'ateng-solid-bootstrap', 'src', 'main', 'java', 'io', 'github', 'atengk', 'solid', 'SolidApplication.java'),
    `package io.github.atengk.solid;

public class SolidApplication {
  public static void main(String[] args) {}
}
`,
  );
  writeFile(
    path.join(srv, 'ateng-solid-bootstrap', 'src', 'main', 'resources', 'application.yml'),
    `spring:
  application:
    name: ateng-solid-server
ateng:
  boot:
    web: true
  solid:
    ext:
      alpha:
        enabled: false
      beta:
        enabled: \${SOLID_EXT_BETA_ENABLED:true}
# === EXT:EXT_ALPHA_CFG:START ===
ateng.boot.alpha-helper: true
# === EXT:EXT_ALPHA_CFG:END ===
# === EXT:EXT_BETA_CFG:START ===
ateng.boot.beta-magic: true
# === EXT:EXT_BETA_CFG:END ===
`,
  );
  writeFile(
    path.join(srv, 'ateng-solid-bootstrap', 'src', 'main', 'resources', 'application-prod.yml'),
    `ateng:
  solid:
    ext:
      alpha:
        enabled: false
      beta:
        enabled: true
`,
  );

  // 合成扩展 Alpha 模块
  writeFile(
    path.join(srv, 'ateng-solid-ext-alpha', 'pom.xml'),
    `<project>
  <parent>
    <groupId>io.github.atengk</groupId>
    <artifactId>ateng-solid-server</artifactId>
    <version>1.0.0</version>
  </parent>
  <artifactId>ateng-solid-ext-alpha</artifactId>
  <dependencies>
    <dependency>
      <groupId>io.github.atengk</groupId>
      <artifactId>ateng-boot-starter-oss</artifactId>
    </dependency>
  </dependencies>
</project>
`,
  );
  writeFile(
    path.join(srv, 'ateng-solid-ext-alpha', 'src', 'main', 'java', 'io', 'github', 'atengk', 'solid', 'ext', 'alpha', 'SolidExtAlphaAutoConfiguration.java'),
    `package io.github.atengk.solid.ext.alpha;

import io.github.atengk.boot.web.BaseResponse;

public class SolidExtAlphaAutoConfiguration {
  public String routeId() {
    return "solid-ext-alpha";
  }
}
`,
  );
  writeFile(
    path.join(srv, 'ateng-solid-ext-alpha', 'src', 'main', 'resources', 'META-INF', 'spring', 'org.springframework.boot.autoconfigure.AutoConfiguration.imports'),
    'io.github.atengk.solid.ext.alpha.SolidExtAlphaAutoConfiguration\n',
  );
  writeFile(path.join(srv, 'ateng-solid-ext-alpha', 'README.md'), '# ateng-solid-ext-alpha\n');
  writeFile(path.join(srv, 'docs', 'agents', 'ext-alpha.md'), '# alpha doc\n');

  // 合成扩展 Beta 模块
  writeFile(
    path.join(srv, 'ateng-solid-ext-beta', 'pom.xml'),
    `<project>
  <parent>
    <groupId>io.github.atengk</groupId>
    <artifactId>ateng-solid-server</artifactId>
    <version>1.0.0</version>
  </parent>
  <artifactId>ateng-solid-ext-beta</artifactId>
  <dependencies>
    <dependency>
      <groupId>io.github.atengk</groupId>
      <artifactId>ateng-boot-starter-notice</artifactId>
    </dependency>
  </dependencies>
</project>
`,
  );
  writeFile(
    path.join(srv, 'ateng-solid-ext-beta', 'src', 'main', 'java', 'io', 'github', 'atengk', 'solid', 'ext', 'beta', 'SolidExtBetaAutoConfiguration.java'),
    `package io.github.atengk.solid.ext.beta;

import io.github.atengk.boot.core.BaseEntity;
import io.github.atengk.cloud.common.CloudContext;

public class SolidExtBetaAutoConfiguration {
  public String routeId() {
    return "solid-ext-beta";
  }
}
`,
  );
  writeFile(
    path.join(srv, 'ateng-solid-ext-beta', 'src', 'main', 'resources', 'META-INF', 'spring', 'org.springframework.boot.autoconfigure.AutoConfiguration.imports'),
    'io.github.atengk.solid.ext.beta.SolidExtBetaAutoConfiguration\n',
  );
  writeFile(path.join(srv, 'docs', 'agents', 'ext-beta.md'), '# beta doc\n');

  // Cloud 三壳与 Nacos 网关路由 / 白名单
  writeFile(
    path.join(srv, 'ateng-solid-cloud', 'pom.xml'),
    `<project>
  <parent>
    <groupId>io.github.atengk</groupId>
    <artifactId>ateng-solid-server</artifactId>
    <version>1.0.0</version>
  </parent>
  <artifactId>ateng-solid-cloud</artifactId>
  <packaging>pom</packaging>
  <modules>
    <module>ateng-solid-cloud-gateway</module>
    <module>ateng-solid-cloud-auth</module>
    <module>ateng-solid-cloud-system</module>
  </modules>
</project>
`,
  );
  for (const shell of ['ateng-solid-cloud-gateway', 'ateng-solid-cloud-auth', 'ateng-solid-cloud-system']) {
    const depBlock =
      shell === 'ateng-solid-cloud-system'
        ? `  <dependencies>
    <!-- === EXT:EXT_ALPHA_DEP:START === -->
    <dependency>
      <groupId>io.github.atengk</groupId>
      <artifactId>ateng-solid-ext-alpha</artifactId>
    </dependency>
    <!-- === EXT:EXT_ALPHA_DEP:END === -->
    <!-- === EXT:EXT_BETA_DEP:START === -->
    <dependency>
      <groupId>io.github.atengk</groupId>
      <artifactId>ateng-solid-ext-beta</artifactId>
    </dependency>
    <!-- === EXT:EXT_BETA_DEP:END === -->
  </dependencies>\n`
        : '';
    writeFile(
      path.join(srv, 'ateng-solid-cloud', shell, 'pom.xml'),
      `<project>
  <parent>
    <groupId>io.github.atengk</groupId>
    <artifactId>ateng-solid-cloud</artifactId>
    <version>1.0.0</version>
  </parent>
  <artifactId>${shell}</artifactId>
${depBlock}</project>
`,
    );
  }
  writeFile(
    path.join(srv, 'ateng-solid-cloud', 'ateng-solid-cloud-gateway', 'src', 'main', 'resources', 'application.yml'),
    `ateng:
  solid:
    gateway:
      exclude-paths:
        - /auth/login
        - /ext-alpha/public/**
        - /ext-beta/webhook/**
`,
  );
  writeFile(
    path.join(srv, 'deploy', 'nacos', 'gateway-routes.json'),
    JSON.stringify(
      [
        { id: 'solid-system', uri: 'lb://solid-system', predicates: [] },
        { id: 'solid-ext-alpha', uri: 'lb://solid-ext-alpha', predicates: [] },
        { id: 'solid-ext-beta', uri: 'lb://solid-ext-beta', predicates: [] },
      ],
      null,
      2,
    ),
  );
  writeFile(
    path.join(srv, 'deploy', 'nacos', 'ateng-solid-cloud-gateway.yaml'),
    `ateng:
  solid:
    gateway:
      exclude-paths:
        - /auth/login
        - /ext-alpha/public/**
        - /ext-beta/webhook/**
    ext:
      alpha:
        enabled: false
      beta:
        enabled: true
# === EXT:EXT_ALPHA_CFG:START ===
ateng.boot.alpha-gateway: true
# === EXT:EXT_ALPHA_CFG:END ===
# === EXT:EXT_BETA_CFG:START ===
ateng.boot.beta-gateway: true
# === EXT:EXT_BETA_CFG:END ===
`,
  );
  writeFile(
    path.join(srv, 'scripts', 'server.sh'),
    '#!/usr/bin/env bash\necho "ateng-solid-bootstrap ateng-solid-ext-alpha ateng-solid-ext-beta"\n',
  );
  writeFile(
    path.join(srv, 'scripts', 'cloud.sh'),
    '#!/usr/bin/env bash\necho "ateng-solid-cloud-gateway"\n',
  );
  writeFile(
    path.join(srv, 'deploy', 'compose', '.env.example'),
    `SOLID_SERVER_PORT=8080
# === EXT:EXT_ALPHA_COMPOSE:START ===
SOLID_EXT_ALPHA_ENABLED=false
SOLID_EXT_ALPHA_BUCKET=solid-bucket
# === EXT:EXT_ALPHA_COMPOSE:END ===
# === EXT:EXT_BETA_COMPOSE:START ===
SOLID_EXT_BETA_ENABLED=true
SOLID_EXT_BETA_TOKEN=placeholder
# === EXT:EXT_BETA_COMPOSE:END ===
`,
  );
  writeFile(
    path.join(srv, 'deploy', 'compose', 'compose.yaml'),
    'services:\n  app:\n    image: ateng-solid-server:latest\n',
  );
  writeFile(path.join(srv, 'docs', 'agents', 'foundation-first-gate.md'), '# gate\n');
  writeFile(path.join(srv, 'docs', 'agents', 'issue-tracker.md'), '# tracker\n');

  // 自研前端 admin-web
  const web = path.join(baseDir, 'ateng-solid-admin-web');
  writeFile(
    path.join(web, 'package.json'),
    JSON.stringify(
      {
        name: 'ateng-solid-admin-web',
        dependencies: { '@atengk/vue': '^1.0.0', '@atengk/components': '^1.0.0' },
      },
      null,
      2,
    ),
  );
  writeFile(path.join(web, 'index.html'), '<title>Ateng Solid</title>\n');
  writeFile(
    path.join(web, 'src', 'config', 'brand.ts'),
    `export const BRAND_NAME = 'Ateng Solid';
export const STORAGE_PREFIX = 'solid';
`,
  );
  writeFile(
    path.join(web, 'src', 'views', 'Home.vue'),
    `<script setup lang="ts">
import { useTable } from '@atengk/vue';
</script>
`,
  );
  writeFile(
    path.join(web, 'src', 'modules', 'ext-alpha', 'index.ts'),
    `import { useTable } from '@atengk/vue';
export const extAlphaRoute = 'solid-ext-alpha';
`,
  );
  writeFile(
    path.join(web, 'src', 'modules', 'ext-beta', 'index.ts'),
    `import { useTable } from '@atengk/vue';
import { Button } from '@atengk/components';
export const extBetaRoute = 'solid-ext-beta';
`,
  );
  writeFile(path.join(web, 'src', 'api', 'ext-beta.ts'), 'export const betaApi = "/api/ext-beta";\n');

  // VBen 前端 admin-web-vben
  const vben = path.join(baseDir, 'ateng-solid-admin-web-vben');
  writeFile(
    path.join(vben, 'package.json'),
    JSON.stringify({ name: 'ateng-solid-admin-web-vben', private: true }, null, 2),
  );
  writeFile(
    path.join(vben, 'cspell.json'),
    JSON.stringify({ version: '0.2', words: ['vben', 'extalpha', 'extbeta', 'betaprop'] }, null, 2),
  );
  const vbenApp = path.join(vben, 'apps', 'web-solid');
  writeFile(
    path.join(vbenApp, 'package.json'),
    JSON.stringify(
      {
        name: '@ateng-solid/web-solid',
        dependencies: { '@vben/preferences': 'workspace:*', '@atengk/vue': '^1.0.0' },
      },
      null,
      2,
    ),
  );
  writeFile(
    path.join(vbenApp, 'src', 'preferences.ts'),
    `import { defineOverridesPreferences } from '@vben/preferences';
export const overridesPreferences = defineOverridesPreferences({ app: { name: 'Ateng Solid' } });
`,
  );
  writeFile(
    path.join(vbenApp, 'src', 'modules', 'ext-alpha', 'index.ts'),
    `import { defineOverridesPreferences } from '@vben/preferences';
export const alphaTag = 'solid-ext-alpha';
`,
  );
  writeFile(
    path.join(vbenApp, 'src', 'modules', 'ext-beta', 'index.ts'),
    `import { defineOverridesPreferences } from '@vben/preferences';
export const betaTag = 'solid-ext-beta';
`,
  );
  writeFile(path.join(vbenApp, 'src', 'api', 'ext-beta.ts'), 'export const vbenBeta = "/api/ext-beta";\n');
  writeFile(path.join(vben, 'apps', 'web-solid', 'public', 'logo.svg'), '<svg></svg>');
}

function makeTempDir(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function commonCliArgs(extra = []) {
  return [
    '--slug',
    'acme-erp',
    '--package',
    'com.acme.erp',
    '--brand',
    'Acme ERP',
    '--title',
    '星辰后台',
    '--server-mode',
    'both',
    '--admin-web',
    'both',
    '--force',
    '--no-verify',
    '--json',
    ...extra,
  ];
}

test('E2E-EXT-1: omitting --extensions and 1.1 schema default to keeping all extensions cleanly in full mode', async () => {
  const dirDefault = makeTempDir('solid-ext-keep-all-');
  const dirLegacy11 = makeTempDir('solid-ext-legacy11-');
  try {
    createExtFullStackFixture(dirDefault);
    createExtFullStackFixture(dirLegacy11);

    const prevCwd = process.cwd();
    let res1;
    let res2;
    try {
      process.chdir(dirDefault);
      res1 = await runCli(commonCliArgs(), { extensionsManifest: SYNTHETIC_EXTENSIONS });

      const manifestPath = path.join(os.tmpdir(), `legacy11-${Date.now()}.json`);
      fs.writeFileSync(
        manifestPath,
        JSON.stringify({
          schemaVersion: '1.1',
          mode: 'full',
          topology: 'polyrepo',
          serverMode: 'both',
          adminWebVariant: 'both',
          projectSlug: 'acme-erp',
          javaPackage: 'com.acme.erp',
          brandShortName: 'Acme ERP',
          appTitle: '星辰后台',
        }),
        'utf8',
      );
      process.chdir(dirLegacy11);
      try {
        res2 = await runCli(['--config', manifestPath, '--force', '--no-verify', '--json'], {
          extensionsManifest: SYNTHETIC_EXTENSIONS,
        });
      } finally {
        fs.rmSync(manifestPath, { force: true });
      }
    } finally {
      process.chdir(prevCwd);
    }

    assert.equal(res1.exitCode, 0);
    assert.equal(res1.report.ok, true);
    assert.equal(res1.report.stackProfile.extensionsSpec, 'all');
    assert.deepEqual(res1.report.stackProfile.selectedExtensions, ['alpha', 'beta']);
    assert.deepEqual(res1.report.stackProfile.prunedExtensions, []);
    assert.equal(res1.report.guardReport.foundationIntegrityOk, true);
    assert.deepEqual(res1.report.guardReport.residualHits, []);

    const srv1 = path.join(dirDefault, 'acme-erp-server');
    assert.equal(
      fs.existsSync(
        path.join(
          srv1,
          'acme-erp-ext-alpha',
          'src',
          'main',
          'java',
          'com',
          'acme',
          'erp',
          'ext',
          'alpha',
          'AcmeErpExtAlphaAutoConfiguration.java',
        ),
      ),
      true,
    );
    const routes1 = JSON.parse(fs.readFileSync(path.join(srv1, 'deploy', 'nacos', 'gateway-routes.json'), 'utf8'));
    assert.deepEqual(
      routes1.map(r => r.id),
      ['acme-erp-system', 'acme-erp-ext-alpha', 'acme-erp-ext-beta'],
    );

    assert.equal(res2.exitCode, 0);
    assert.equal(res2.report.stackProfile.extensionsSpec, 'all');
    assert.deepEqual(res2.report.stackProfile.selectedExtensions, ['alpha', 'beta']);
    assert.equal(res2.report.guardReport.foundationIntegrityOk, true);
    assert.deepEqual(res2.report.guardReport.residualHits, []);
  } finally {
    fs.rmSync(dirDefault, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    fs.rmSync(dirLegacy11, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  }
});

test('E2E-EXT-2: --mode full --extensions alpha physically prunes beta across server/gateway/frontends/compose while passing guards', async () => {
  const dir = makeTempDir('solid-ext-partial-');
  try {
    createExtFullStackFixture(dir);
    const prevCwd = process.cwd();
    let dryRes;
    let res;
    try {
      process.chdir(dir);
      dryRes = await runCli(commonCliArgs(['--extensions', 'alpha', '--dry-run']), {
        extensionsManifest: SYNTHETIC_EXTENSIONS,
      });
      res = await runCli(commonCliArgs(['--extensions', 'alpha']), {
        extensionsManifest: SYNTHETIC_EXTENSIONS,
      });
    } finally {
      process.chdir(prevCwd);
    }

    assert.equal(dryRes.exitCode, 0);
    assert.equal(dryRes.report.ok, true);
    assert.ok(dryRes.report.plannedOps.fileDeletes.includes('ateng-solid-server/docs/agents/ext-beta.md'));
    assert.ok(dryRes.report.plannedOps.dirDeletes.includes('ateng-solid-server/ateng-solid-ext-beta'));

    assert.equal(res.exitCode, 0);
    assert.equal(res.report.ok, true);
    assert.equal(res.report.stackProfile.extensionsSpec, 'custom');
    assert.deepEqual(res.report.stackProfile.selectedExtensions, ['alpha']);
    assert.deepEqual(res.report.stackProfile.prunedExtensions, ['beta']);
    assert.equal(res.report.guardReport.foundationIntegrityOk, true);
    assert.deepEqual(res.report.guardReport.residualHits, []);
    assert.ok(res.report.warnings.some(w => w.startsWith('EXTENSION_PRUNING_DELETIONS:')));

    const srv = path.join(dir, 'acme-erp-server');
    // Beta 被完全删除，Alpha 保留并完成改名
    assert.equal(fs.existsSync(path.join(srv, 'ateng-solid-ext-beta')), false);
    assert.equal(fs.existsSync(path.join(srv, 'acme-erp-ext-beta')), false);
    assert.equal(fs.existsSync(path.join(srv, 'docs', 'agents', 'ext-beta.md')), false);
    assert.equal(fs.existsSync(path.join(srv, 'acme-erp-ext-alpha')), true);
    assert.equal(fs.existsSync(path.join(srv, 'docs', 'agents', 'ext-alpha.md')), true);

    const rootPom = fs.readFileSync(path.join(srv, 'pom.xml'), 'utf8');
    assert.equal(rootPom.includes('ext-beta'), false);
    assert.ok(rootPom.includes('<module>acme-erp-ext-alpha</module>'));

    const bootPom = fs.readFileSync(path.join(srv, 'acme-erp-bootstrap', 'pom.xml'), 'utf8');
    assert.equal(bootPom.includes('ext-beta'), false);
    assert.ok(bootPom.includes('acme-erp-ext-alpha'));

    const bootAppYaml = fs.readFileSync(path.join(srv, 'acme-erp-bootstrap', 'src', 'main', 'resources', 'application.yml'), 'utf8');
    assert.equal(bootAppYaml.includes('EXT_BETA_CFG'), false);
    assert.equal(bootAppYaml.includes('beta-magic'), false);
    assert.ok(bootAppYaml.includes('alpha-helper: true'));

    const routes = JSON.parse(fs.readFileSync(path.join(srv, 'deploy', 'nacos', 'gateway-routes.json'), 'utf8'));
    assert.deepEqual(
      routes.map(r => r.id),
      ['acme-erp-system', 'acme-erp-ext-alpha'],
    );

    const gwYml = fs.readFileSync(
      path.join(srv, 'acme-erp-cloud', 'acme-erp-cloud-gateway', 'src', 'main', 'resources', 'application.yml'),
      'utf8',
    );
    assert.equal(gwYml.includes('/ext-beta/webhook/**'), false);
    assert.ok(gwYml.includes('/ext-alpha/public/**'));

    const secCfg = fs.readFileSync(
      path.join(srv, 'acme-erp-security', 'src', 'main', 'java', 'com', 'acme', 'erp', 'security', 'AcmeErpSecurityWebMvcConfigurer.java'),
      'utf8',
    );
    assert.equal(secCfg.includes('/api/ext-beta/callback'), false);
    assert.ok(secCfg.includes('/api/ext-alpha/**'));
    assert.equal(/,\s*\)/.test(secCfg), false);

    // 双轨前端
    const web = path.join(dir, 'acme-erp-admin-web');
    assert.equal(fs.existsSync(path.join(web, 'src', 'modules', 'ext-beta')), false);
    assert.equal(fs.existsSync(path.join(web, 'src', 'api', 'ext-beta.ts')), false);
    const webAlphaIdx = path.join(web, 'src', 'modules', 'ext-alpha', 'index.ts');
    assert.equal(fs.existsSync(webAlphaIdx), true);
    assert.ok(fs.readFileSync(webAlphaIdx, 'utf8').includes('acme-erp-ext-alpha'));

    const vben = path.join(dir, 'acme-erp-admin-web-vben');
    assert.equal(fs.existsSync(path.join(vben, 'apps', 'web-admin', 'src', 'modules', 'ext-beta')), false);
    assert.equal(fs.existsSync(path.join(vben, 'apps', 'web-admin', 'src', 'api', 'ext-beta.ts')), false);
    const vbenAlphaIdx = path.join(vben, 'apps', 'web-admin', 'src', 'modules', 'ext-alpha', 'index.ts');
    assert.equal(fs.existsSync(vbenAlphaIdx), true);
    assert.ok(fs.readFileSync(vbenAlphaIdx, 'utf8').includes('acme-erp-ext-alpha'));

    const cspell = JSON.parse(fs.readFileSync(path.join(vben, 'cspell.json'), 'utf8'));
    assert.deepEqual(cspell.words, ['vben', 'extalpha']);

    // Compose & Env
    const rootEnv = fs.readFileSync(path.join(dir, 'deploy', 'compose', '.env.example'), 'utf8');
    assert.equal(rootEnv.includes('EXT_BETA'), false);
    assert.ok(rootEnv.includes('ACME_ERP_EXT_ALPHA_ENABLED=true'));
    assert.ok(rootEnv.includes('ACME_ERP_EXT_ALPHA_BUCKET='));

    const srvEnv = fs.readFileSync(path.join(srv, 'deploy', 'compose', '.env.example'), 'utf8');
    assert.equal(srvEnv.includes('EXT_BETA'), false);
    assert.ok(srvEnv.includes('ACME_ERP_EXT_ALPHA_BUCKET'));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  }
});

test('E2E-EXT-3: --mode full --extensions none prunes all extensions cleanly', async () => {
  const dir = makeTempDir('solid-ext-none-');
  try {
    createExtFullStackFixture(dir);
    const prevCwd = process.cwd();
    let res;
    try {
      process.chdir(dir);
      res = await runCli(commonCliArgs(['--extensions', 'none']), {
        extensionsManifest: SYNTHETIC_EXTENSIONS,
      });
    } finally {
      process.chdir(prevCwd);
    }

    assert.equal(res.exitCode, 0);
    assert.equal(res.report.ok, true);
    assert.equal(res.report.stackProfile.extensionsSpec, 'none');
    assert.deepEqual(res.report.stackProfile.selectedExtensions, []);
    assert.deepEqual(res.report.stackProfile.prunedExtensions, ['alpha', 'beta']);
    assert.equal(res.report.guardReport.foundationIntegrityOk, true);
    assert.deepEqual(res.report.guardReport.residualHits, []);

    const srv = path.join(dir, 'acme-erp-server');
    assert.equal(fs.existsSync(path.join(srv, 'ateng-solid-ext-alpha')), false);
    assert.equal(fs.existsSync(path.join(srv, 'ateng-solid-ext-beta')), false);
    assert.equal(fs.existsSync(path.join(srv, 'acme-erp-ext-alpha')), false);
    assert.equal(fs.existsSync(path.join(srv, 'acme-erp-ext-beta')), false);

    const routes = JSON.parse(fs.readFileSync(path.join(srv, 'deploy', 'nacos', 'gateway-routes.json'), 'utf8'));
    assert.deepEqual(
      routes.map(r => r.id),
      ['acme-erp-system'],
    );
    const cspell = JSON.parse(fs.readFileSync(path.join(dir, 'acme-erp-admin-web-vben', 'cspell.json'), 'utf8'));
    assert.deepEqual(cspell.words, ['vben']);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  }
});

test('E2E-EXT-4: --mode brand preserves all extension files while flipping non-prod runtime toggles and skipping prod/nacos for skipProdFiles', async () => {
  const dirAlpha = makeTempDir('solid-ext-brand-alpha-');
  const dirNone = makeTempDir('solid-ext-brand-none-');
  const dirImplicitPruned = makeTempDir('solid-ext-brand-implicit-');
  try {
    createExtFullStackFixture(dirAlpha);
    createExtFullStackFixture(dirNone);
    createExtFullStackFixture(dirImplicitPruned);

    const prevCwd = process.cwd();
    let resAlpha;
    let resNone;
    let resImplicitPruned;
    try {
      process.chdir(dirAlpha);
      resAlpha = await runCli(
        [
          '--mode',
          'brand',
          '--slug',
          'acme-erp',
          '--brand',
          'Acme ERP',
          '--title',
          '星辰后台',
          '--server-mode',
          'both',
          '--admin-web',
          'both',
          '--extensions',
          'alpha',
          '--force',
          '--no-verify',
          '--json',
        ],
        { extensionsManifest: SYNTHETIC_EXTENSIONS },
      );

      process.chdir(dirNone);
      resNone = await runCli(
        [
          '--mode',
          'brand',
          '--slug',
          'acme-erp',
          '--brand',
          'Acme ERP',
          '--title',
          '星辰后台',
          '--server-mode',
          'both',
          '--admin-web',
          'both',
          '--extensions',
          'none',
          '--force',
          '--no-verify',
          '--json',
        ],
        { extensionsManifest: SYNTHETIC_EXTENSIONS },
      );

      process.chdir(dirImplicitPruned);
      resImplicitPruned = await runCli(
        [
          '--mode',
          'brand',
          '--slug',
          'acme-erp',
          '--brand',
          'Acme ERP',
          '--title',
          '星辰后台',
          '--server-mode',
          'monolith',
          '--admin-web',
          'admin-web',
          '--force',
          '--no-verify',
          '--json',
        ],
        { extensionsManifest: SYNTHETIC_EXTENSIONS },
      );
    } finally {
      process.chdir(prevCwd);
    }

    assert.equal(resAlpha.exitCode, 0);
    assert.equal(resAlpha.report.guardReport.foundationIntegrityOk, true);
    assert.ok(resAlpha.report.warnings.some(w => w.startsWith('BRAND_MODE_EXTENSIONS_PRESERVED:')));

    const srv = path.join(dirAlpha, 'ateng-solid-server');
    assert.equal(fs.existsSync(path.join(srv, 'ateng-solid-ext-beta')), true);
    assert.equal(fs.existsSync(path.join(dirAlpha, 'ateng-solid-admin-web-vben', 'apps', 'web-solid', 'src', 'modules', 'ext-beta')), true);
    const cspell = JSON.parse(fs.readFileSync(path.join(dirAlpha, 'ateng-solid-admin-web-vben', 'cspell.json'), 'utf8'));
    assert.equal(cspell.words.includes('extbeta'), true);

    const appYml = fs.readFileSync(path.join(srv, 'ateng-solid-bootstrap', 'src', 'main', 'resources', 'application.yml'), 'utf8');
    assert.match(appYml, /alpha:\s*\r?\n\s*enabled:\s*true/);
    assert.match(appYml, /beta:\s*\r?\n\s*enabled:\s*\$\{SOLID_EXT_BETA_ENABLED:false\}/);

    const prodYml = fs.readFileSync(path.join(srv, 'ateng-solid-bootstrap', 'src', 'main', 'resources', 'application-prod.yml'), 'utf8');
    assert.match(prodYml, /alpha:\s*\r?\n\s*enabled:\s*false/);
    assert.match(prodYml, /beta:\s*\r?\n\s*enabled:\s*false/);

    // Nacos 网关模板受 prod 导入链约束，必须遵守 skipProdFiles（alpha 保持 false，beta 变为 false）
    const nacosGw = fs.readFileSync(path.join(srv, 'deploy', 'nacos', 'ateng-solid-cloud-gateway.yaml'), 'utf8');
    assert.match(nacosGw, /alpha:\s*\r?\n\s*enabled:\s*false/);
    assert.match(nacosGw, /beta:\s*\r?\n\s*enabled:\s*false/);

    const rootEnv = fs.readFileSync(path.join(dirAlpha, 'deploy', 'compose', '.env.example'), 'utf8');
    assert.match(rootEnv, /^SOLID_EXT_ALPHA_ENABLED=true$/m);
    assert.match(rootEnv, /^SOLID_EXT_BETA_ENABLED=false$/m);

    assert.equal(resNone.exitCode, 0);
    const srvNone = path.join(dirNone, 'ateng-solid-server');
    const noneYml = fs.readFileSync(path.join(srvNone, 'ateng-solid-bootstrap', 'src', 'main', 'resources', 'application.yml'), 'utf8');
    assert.match(noneYml, /alpha:\s*\r?\n\s*enabled:\s*false/);
    assert.match(noneYml, /beta:\s*\r?\n\s*enabled:\s*\$\{SOLID_EXT_BETA_ENABLED:false\}/);

    assert.equal(resImplicitPruned.exitCode, 0);
    const implicitRootEnv = fs.readFileSync(path.join(dirImplicitPruned, 'deploy', 'compose', '.env.example'), 'utf8');
    assert.match(implicitRootEnv, /^SOLID_EXT_ALPHA_ENABLED=false$/m);
    assert.match(implicitRootEnv, /^SOLID_EXT_BETA_ENABLED=false$/m);
  } finally {
    fs.rmSync(dirAlpha, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    fs.rmSync(dirNone, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    fs.rmSync(dirImplicitPruned, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  }
});

test('E2E-EXT-5: verifyFoundationIntegrity still rejects non-extension anchor drops and guards path boundary safely', () => {
  const dir = makeTempDir('solid-ext-boundary-');
  try {
    createExtFullStackFixture(dir);
    // extra dir named ext-alpha vs prefix ext-a (boundary check)
    writeFile(
      path.join(dir, 'ateng-solid-admin-web', 'src', 'modules', 'ext-alpha', 'Keep.vue'),
      '<script setup lang="ts">\nimport "@atengk/vue";\n</script>\n',
    );
    const boundaryBefore = captureFoundationSnapshot({
      serverDir: path.join(dir, 'ateng-solid-server'),
      adminWebDir: path.join(dir, 'ateng-solid-admin-web'),
      adminWebVbenDir: path.join(dir, 'ateng-solid-admin-web-vben'),
      keepCloud: true,
      keepAdminWebVben: true,
      prunedExtensionSpecs: [{ id: 'a', adminWeb: { moduleDirs: ['src/modules/ext-a'] } }],
    });
    const fullBefore = captureFoundationSnapshot({
      serverDir: path.join(dir, 'ateng-solid-server'),
      adminWebDir: path.join(dir, 'ateng-solid-admin-web'),
      adminWebVbenDir: path.join(dir, 'ateng-solid-admin-web-vben'),
      keepCloud: true,
      keepAdminWebVben: true,
    });
    // ext-a 不得误跳 ext-alpha
    assert.equal(boundaryBefore['@atengk/vue'], fullBefore['@atengk/vue']);

    //  验证 anchorsExclusionPatterns 在保留宿主 Java 中精准剥离专属扩展底座引用
    writeFile(
      path.join(dir, 'ateng-solid-server', 'ateng-solid-common', 'src', 'main', 'java', 'io', 'github', 'atengk', 'solid', 'common', 'CoreAnchorHost.java'),
      'import io.github.atengk.boot.core.BaseCore;\nimport io.github.atengk.boot.BetaHelper;\n',
    );
    const baselineSrvSnap = captureFoundationSnapshot({
      serverDir: path.join(dir, 'ateng-solid-server'),
      keepCloud: true,
    });
    const patternExcludedSnap = captureFoundationSnapshot({
      serverDir: path.join(dir, 'ateng-solid-server'),
      keepCloud: true,
      prunedExtensionSpecs: [{ id: 'beta', anchorsExclusionPatterns: [/io\.github\.atengk\.boot\.BetaHelper/g] }],
    });
    assert.equal(patternExcludedSnap['io.github.atengk.boot.'], baselineSrvSnap['io.github.atengk.boot.'] - 1);

    // 验证 removeMavenDependencies 遇到 <exclusions> 内的同名 artifactId 不会误删宿主保留依赖
    const pomWithExclusions = `<dependencies>
  <dependency>
    <groupId>io.github.atengk</groupId>
    <artifactId>ateng-boot-starter-kept</artifactId>
    <exclusions>
      <exclusion>
        <groupId>io.github.atengk</groupId>
        <artifactId>ateng-solid-ext-beta</artifactId>
      </exclusion>
    </exclusions>
  </dependency>
  <dependency>
    <groupId>io.github.atengk</groupId>
    <artifactId>ateng-solid-ext-beta</artifactId>
  </dependency>
</dependencies>
`;
    const prunedPom = removeMavenDependencies(pomWithExclusions, ['ateng-solid-ext-beta']);
    assert.ok(prunedPom.includes('<artifactId>ateng-boot-starter-kept</artifactId>'));
    assert.equal((prunedPom.match(/<dependency>/g) || []).length, 1);

    // 删除核心文件 src/views/Home.vue 后，非扩展底座丢失仍必须报错拦截
    fs.rmSync(path.join(dir, 'ateng-solid-admin-web', 'src', 'views', 'Home.vue'));
    const afterCoreDrop = captureFoundationSnapshot({
      serverDir: path.join(dir, 'ateng-solid-server'),
      adminWebDir: path.join(dir, 'ateng-solid-admin-web'),
      adminWebVbenDir: path.join(dir, 'ateng-solid-admin-web-vben'),
      keepCloud: true,
      keepAdminWebVben: true,
    });
    const integrity = verifyFoundationIntegrity(fullBefore, afterCoreDrop);
    assert.equal(integrity.ok, false);
    assert.ok(integrity.diffs.some(d => d.anchor === '@atengk/vue'));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  }
});

test('E2E-EXT-6: single-repo contexts (single-server & single-admin-web-vben) support standalone extension pruning', async () => {
  const srvWs = makeTempDir('solid-ext-single-srv-');
  const vbenWs = makeTempDir('solid-ext-single-vben-');
  try {
    createExtFullStackFixture(srvWs);
    createExtFullStackFixture(vbenWs);

    const prevCwd = process.cwd();
    let srvRes;
    let vbenRes;
    try {
      process.chdir(path.join(srvWs, 'ateng-solid-server'));
      srvRes = await runCli(
        [
          '--topology',
          'single',
          '--server-mode',
          'monolith',
          '--extensions',
          'alpha',
          '--slug',
          'acme-erp',
          '--package',
          'com.acme.erp',
          '--brand',
          'Acme ERP',
          '--title',
          '星辰后端',
          '--force',
          '--no-verify',
          '--json',
        ],
        { extensionsManifest: SYNTHETIC_EXTENSIONS },
      );

      process.chdir(path.join(vbenWs, 'ateng-solid-admin-web-vben'));
      vbenRes = await runCli(
        [
          '--topology',
          'single',
          '--extensions',
          'alpha',
          '--slug',
          'acme-erp',
          '--brand',
          'Acme ERP',
          '--title',
          '星辰前端',
          '--force',
          '--no-verify',
          '--json',
        ],
        { extensionsManifest: SYNTHETIC_EXTENSIONS },
      );
    } finally {
      process.chdir(prevCwd);
    }

    assert.equal(srvRes.exitCode, 0);
    assert.equal(srvRes.report.ok, true);
    assert.equal(srvRes.report.guardReport.foundationIntegrityOk, true);
    assert.deepEqual(srvRes.report.guardReport.residualHits, []);
    assert.equal(fs.existsSync(path.join(srvWs, 'ateng-solid-server', 'ateng-solid-ext-beta')), false);
    assert.equal(fs.existsSync(path.join(srvWs, 'ateng-solid-server', 'acme-erp-ext-alpha')), true);

    assert.equal(vbenRes.exitCode, 0);
    assert.equal(vbenRes.report.ok, true);
    assert.equal(vbenRes.report.guardReport.foundationIntegrityOk, true);
    assert.deepEqual(vbenRes.report.guardReport.residualHits, []);
    assert.ok(vbenRes.report.warnings.some(w => w.startsWith('EXTENSION_REQUIRES_SERVER:')));
    assert.equal(
      fs.existsSync(path.join(vbenWs, 'ateng-solid-admin-web-vben', 'apps', 'web-admin', 'src', 'modules', 'ext-beta')),
      false,
    );
    const vbenCspell = JSON.parse(fs.readFileSync(path.join(vbenWs, 'ateng-solid-admin-web-vben', 'cspell.json'), 'utf8'));
    assert.deepEqual(vbenCspell.words, ['vben', 'extalpha']);
  } finally {
    fs.rmSync(srvWs, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    fs.rmSync(vbenWs, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  }
});

test('E2E-EXT-7: promptInteractive defaults extensions selection to none when user accepts defaults', async () => {
  const input = new PassThrough();
  const output = new PassThrough();
  const promptPromise = promptInteractive(
    {},
    { mode: 'workspace' },
    { input, output, extensionsManifest: SYNTHETIC_EXTENSIONS },
  );
  let settled = false;
  promptPromise.finally(() => {
    settled = true;
  });
  for (let i = 0; i < 25 && !settled; i += 1) {
    await new Promise(resolve => setImmediate(resolve));
    if (!settled) {
      input.write('\n');
    }
  }
  if (!input.writableEnded) {
    input.end();
  }

  const collected = await promptPromise;
  assert.equal(collected.extensions, 'none');
  assert.equal(collected.serverMode, 'monolith');
  assert.equal(collected.adminWebVariant, 'admin-web');
  assert.equal(collected.mpVariant, 'none');
  assert.equal(collected.appVariant, 'none');
  assert.equal(collected.desktopVariant, 'none');
});

test('REAL-EXT-1: OFFICIAL_EXTENSIONS registers file cleanly and preserves SOLID_S3_PRESIGN_ENDPOINT across full/brand env templates', () => {
  const fileSpec = OFFICIAL_EXTENSIONS.find(spec => spec.id === 'file');
  assert.ok(fileSpec);
  assert.equal(fileSpec.compose.envVars.includes('SOLID_S3_PRESIGN_ENDPOINT'), false);
  assert.deepEqual(fileSpec.compose.envVars, [
    'SOLID_EXT_FILE_ENABLED',
    'SOLID_EXT_FILE_PUBLIC_BASE_URL',
    'SOLID_EXT_FILE_SHARE_GW_REPLENISH',
    'SOLID_EXT_FILE_SHARE_GW_BURST',
  ]);
  assert.deepEqual(fileSpec.compose.envDefaults, {
    SOLID_EXT_FILE_SHARE_GW_REPLENISH: '30',
    SOLID_EXT_FILE_SHARE_GW_BURST: '60',
  });
  assert.deepEqual(fileSpec.server.gatewayRouteIds, ['solid-ext-file', 'solid-ext-file-public']);
  assert.deepEqual(fileSpec.server.gatewayExcludePaths, ['/public/ext/file/share/**']);

  const buildEnv = (mode, extensions) => {
    const { valid, errors, config } = validateAndNormalizeInput({
      mode,
      topology: 'polyrepo',
      serverMode: 'both',
      adminWebVariant: 'both',
      extensions,
      projectSlug: 'acme-erp',
      javaPackage: mode === 'full' ? 'com.acme.erp' : '',
      brandShortName: 'Acme ERP',
      appTitle: '星辰后台',
    });
    assert.equal(valid, true, errors.join('; '));
    return renderRootDeployEnvExample(deriveIdentity(config));
  };

  const fullNoneEnv = buildEnv('full', 'none');
  assert.match(fullNoneEnv, /^ACME_ERP_S3_PRESIGN_ENDPOINT=$/m);
  assert.equal(fullNoneEnv.includes('EXT_FILE'), false);
  assert.equal(fullNoneEnv.includes('EXT_NOTICE'), false);
  assert.equal(fullNoneEnv.includes('EXT_OPENAPI'), false);
  assert.equal(fullNoneEnv.includes('EXT_AUTH_OTP'), false);
  assert.equal(fullNoneEnv.includes('EXT_JOB_LOCAL'), false);
  assert.equal(fullNoneEnv.includes('EXT_AUTH_SOCIAL'), false);
  assert.equal(fullNoneEnv.includes('SOCIAL_BOOT'), false);
  assert.equal(fullNoneEnv.includes('EXT_AUTH_MFA'), false);
  assert.equal(fullNoneEnv.includes('EXT_OPEN_PLATFORM'), false);
  assert.equal(fullNoneEnv.includes('EXT_SCREEN'), false);
  assert.equal(fullNoneEnv.includes('EXT_MESSAGE'), false);
  assert.equal(fullNoneEnv.includes('EXT_TASK_CENTER'), false);
  assert.equal(fullNoneEnv.includes('EXT_AUDIT_DIFF'), false);
  assert.equal(fullNoneEnv.includes('EXT_SSO_SERVER'), false);
  assert.equal(fullNoneEnv.includes('EXT_WORKFLOW'), false);
  assert.equal(fullNoneEnv.includes('EXT_PAY'), false);
  assert.equal(fullNoneEnv.includes('EXT_DOCUMENT'), false);
  assert.equal(fullNoneEnv.includes('EXT_I18N'), false);
  assert.equal(fullNoneEnv.includes('EXT_AI'), false);
  assert.equal(fullNoneEnv.includes('EXT_MEMBER'), false);
  assert.equal(fullNoneEnv.includes('EXT_MALL'), false);

  const fullFileEnv = buildEnv('full', 'file');
  assert.match(fullFileEnv, /^ACME_ERP_S3_PRESIGN_ENDPOINT=$/m);
  assert.match(fullFileEnv, /^ACME_ERP_EXT_FILE_ENABLED=true$/m);
  assert.match(fullFileEnv, /^ACME_ERP_EXT_FILE_PUBLIC_BASE_URL=$/m);
  assert.equal(fullFileEnv.includes('EXT_NOTICE'), false);
  assert.equal(fullFileEnv.includes('EXT_OPENAPI'), false);
  assert.equal(fullFileEnv.includes('EXT_AUTH_OTP'), false);
  assert.equal(fullFileEnv.includes('EXT_JOB_LOCAL'), false);
  assert.equal(fullFileEnv.includes('EXT_AUTH_SOCIAL'), false);
  assert.equal(fullFileEnv.includes('SOCIAL_BOOT'), false);
  assert.equal(fullFileEnv.includes('EXT_AUTH_MFA'), false);
  assert.equal(fullFileEnv.includes('EXT_OPEN_PLATFORM'), false);
  assert.equal(fullFileEnv.includes('EXT_SCREEN'), false);
  assert.equal(fullFileEnv.includes('EXT_MESSAGE'), false);
  assert.equal(fullFileEnv.includes('EXT_TASK_CENTER'), false);
  assert.equal(fullFileEnv.includes('EXT_AUDIT_DIFF'), false);
  assert.equal(fullFileEnv.includes('EXT_SSO_SERVER'), false);
  assert.equal(fullFileEnv.includes('EXT_WORKFLOW'), false);
  assert.equal(fullFileEnv.includes('EXT_PAY'), false);
  assert.equal(fullFileEnv.includes('EXT_DOCUMENT'), false);
  assert.equal(fullFileEnv.includes('EXT_I18N'), false);
  assert.equal(fullFileEnv.includes('EXT_AI'), false);
  assert.equal(fullFileEnv.includes('EXT_MEMBER'), false);
  assert.equal(fullFileEnv.includes('EXT_MALL'), false);

  const brandNoneEnv = buildEnv('brand', 'none');
  assert.match(brandNoneEnv, /^SOLID_S3_PRESIGN_ENDPOINT=$/m);
  assert.match(brandNoneEnv, /^SOLID_EXT_FILE_ENABLED=false$/m);
  assert.match(brandNoneEnv, /^SOLID_EXT_FILE_PUBLIC_BASE_URL=$/m);
  assert.match(brandNoneEnv, /^SOLID_EXT_NOTICE_ENABLED=false$/m);
  assert.match(brandNoneEnv, /^SOLID_EXT_NOTICE_REALTIME_ENABLED=false$/m);
  assert.match(brandNoneEnv, /^SOLID_EXT_OPENAPI_ENABLED=false$/m);
  assert.match(brandNoneEnv, /^SOLID_EXT_AUTH_OTP_ENABLED=false$/m);
  assert.match(brandNoneEnv, /^SOLID_EXT_AUTH_OTP_SMS_ENABLED=false$/m);
  assert.match(brandNoneEnv, /^SOLID_EXT_AUTH_OTP_EMAIL_ENABLED=false$/m);
  assert.match(brandNoneEnv, /^SOLID_EXT_JOB_LOCAL_ENABLED=false$/m);
  assert.match(brandNoneEnv, /^SOLID_EXT_JOB_LOCAL_LOG_RETENTION_DAYS=30$/m);
  assert.match(brandNoneEnv, /^SOLID_EXT_JOB_LOCAL_CLUSTER_SYNC_ENABLED=false$/m);
  assert.match(brandNoneEnv, /^SOLID_EXT_JOB_LOCAL_DEMO_HANDLER_ENABLED=false$/m);
  assert.match(brandNoneEnv, /^SOLID_EXT_AUTH_SOCIAL_ENABLED=false$/m);
  assert.match(brandNoneEnv, /^SOLID_SOCIAL_BOOT_ENABLED=false$/m);
  assert.match(brandNoneEnv, /^SOLID_SOCIAL_GITHUB_CLIENT_ID=YOUR_SOCIAL_GITHUB_CLIENT_ID$/m);
  assert.match(brandNoneEnv, /^SOLID_EXT_AUTH_MFA_ENABLED=false$/m);
  assert.match(brandNoneEnv, /^SOLID_EXT_AUTH_MFA_ENFORCE_POLICY=OPTIONAL$/m);
  assert.match(brandNoneEnv, /^SOLID_EXT_AUTH_MFA_ISSUER=Acme ERP$/m);
  assert.match(brandNoneEnv, /^SOLID_EXT_OPEN_PLATFORM_ENABLED=false$/m);
  assert.match(brandNoneEnv, /^SOLID_EXT_OPEN_PLATFORM_LOG_RETENTION_DAYS=30$/m);
  assert.match(brandNoneEnv, /^SOLID_EXT_OPEN_PLATFORM_DEFAULT_RL_PER_MIN=600$/m);
  assert.match(brandNoneEnv, /^SOLID_EXT_SCREEN_ENABLED=false$/m);
  assert.match(brandNoneEnv, /^SOLID_EXT_SCREEN_REALTIME_ENABLED=false$/m);
  assert.match(brandNoneEnv, /^SOLID_EXT_SCREEN_DEMO_METRICS_ENABLED=false$/m);
  assert.match(brandNoneEnv, /^SOLID_EXT_MESSAGE_ENABLED=false$/m);
  assert.match(brandNoneEnv, /^SOLID_EXT_MESSAGE_ALLOW_PLATFORM_FALLBACK=false$/m);
  assert.match(brandNoneEnv, /^SOLID_EXT_TASK_CENTER_ENABLED=false$/m);
  assert.match(brandNoneEnv, /^SOLID_EXT_TASK_CENTER_UPLOAD_MODE=AUTO$/m);
  assert.match(brandNoneEnv, /^SOLID_EXT_AUDIT_DIFF_ENABLED=false$/m);
  assert.match(brandNoneEnv, /^SOLID_EXT_AUDIT_DIFF_RETENTION_DAYS=180$/m);
  assert.match(brandNoneEnv, /^SOLID_EXT_SSO_SERVER_ENABLED=false$/m);
  assert.match(brandNoneEnv, /^SOLID_EXT_SSO_SERVER_ISSUER=$/m);
  assert.match(brandNoneEnv, /^SOLID_EXT_SSO_SERVER_ADMIN_ORIGIN=http:\/\/localhost:28000$/m);
  assert.match(brandNoneEnv, /^SOLID_EXT_SSO_SERVER_ALLOW_INSECURE_HTTP=false$/m);
  assert.match(brandNoneEnv, /^SOLID_EXT_WORKFLOW_ENABLED=false$/m);
  assert.match(brandNoneEnv, /^SOLID_EXT_WORKFLOW_UPLOAD_MODE=AUTO$/m);
  assert.match(brandNoneEnv, /^SOLID_EXT_WORKFLOW_NOTICE_ENABLED=true$/m);
  assert.match(brandNoneEnv, /^SOLID_EXT_PAY_ENABLED=false$/m);
  assert.match(brandNoneEnv, /^SOLID_EXT_PAY_ALLOW_MOCK_IN_PROD=false$/m);
  assert.match(brandNoneEnv, /^SOLID_EXT_PAY_PUBLIC_NOTIFY_BASE_URL=https:\/\/pay-notify\.example\.com$/m);
  assert.match(brandNoneEnv, /^SOLID_EXT_DOCUMENT_ENABLED=false$/m);
  assert.match(brandNoneEnv, /^SOLID_DOCUMENT_GOTENBERG_ENABLED=false$/m);
  assert.match(brandNoneEnv, /^SOLID_DOCUMENT_GOTENBERG_URL=$/m);
  assert.match(brandNoneEnv, /^SOLID_EXT_I18N_ENABLED=false$/m);
  assert.match(brandNoneEnv, /^SOLID_EXT_AI_ENABLED=false$/m);
  assert.match(brandNoneEnv, /^SOLID_EXT_AI_VECTOR_MODE=db$/m);
  assert.match(brandNoneEnv, /^SOLID_EXT_MEMBER_ENABLED=false$/m);
  assert.match(brandNoneEnv, /^SOLID_EXT_MEMBER_MOCK_LOGIN_ENABLED=false$/m);
  assert.match(brandNoneEnv, /^SOLID_EXT_MEMBER_ALLOW_MOCK_IN_PROD=false$/m);
  assert.match(brandNoneEnv, /^SOLID_EXT_MALL_ENABLED=false$/m);
  assert.match(brandNoneEnv, /^SOLID_EXT_MALL_MOCK_PAY_ENABLED=false$/m);
  assert.match(brandNoneEnv, /^SOLID_EXT_MALL_ALLOW_MOCK_IN_PROD=false$/m);
});

test('REAL-EXT-3: OFFICIAL_EXTENSIONS registers notice cleanly and toggles dual switches across full and brand compose env', () => {
  const noticeSpec = OFFICIAL_EXTENSIONS.find(spec => spec.id === 'notice');
  assert.ok(noticeSpec);
  assert.deepEqual(noticeSpec.server.mavenModules, ['ateng-solid-ext-notice']);
  assert.deepEqual(noticeSpec.server.gatewayRouteIds, ['solid-ext-notice', 'solid-ext-notice-stream']);
  assert.deepEqual(noticeSpec.server.classSuffixes, ['ExtNoticeProperties', 'ExtNoticePropertiesTest']);
  assert.deepEqual(noticeSpec.runtimeToggleConfigKeys, [
    'ateng.solid.ext.notice.enabled',
    'ateng.solid.ext.notice.realtime-enabled',
  ]);
  assert.deepEqual(noticeSpec.runtimeToggleEnvVars, ['SOLID_EXT_NOTICE_ENABLED', 'SOLID_EXT_NOTICE_REALTIME_ENABLED']);
  assert.deepEqual(noticeSpec.compose.markerIds, ['NOTICE_COMPOSE']);
  assert.deepEqual(noticeSpec.compose.envVars, ['SOLID_EXT_NOTICE_ENABLED', 'SOLID_EXT_NOTICE_REALTIME_ENABLED']);
  assert.deepEqual(noticeSpec.adminWeb.moduleDirs, ['src/modules/ext-notice']);
  assert.deepEqual(noticeSpec.adminWebVben.moduleDirs, ['apps/web-solid/src/modules/ext-notice']);

  const buildEnv = (mode, extensions) => {
    const { valid, errors, config } = validateAndNormalizeInput({
      mode,
      topology: 'polyrepo',
      serverMode: 'both',
      adminWebVariant: 'both',
      extensions,
      projectSlug: 'acme-erp',
      javaPackage: mode === 'full' ? 'com.acme.erp' : '',
      brandShortName: 'Acme ERP',
      appTitle: '星辰后台',
    });
    assert.equal(valid, true, errors.join('; '));
    return renderRootDeployEnvExample(deriveIdentity(config));
  };

  const fullAllEnv = buildEnv('full', 'all');
  assert.match(fullAllEnv, /^ACME_ERP_EXT_FILE_ENABLED=true$/m);
  assert.match(fullAllEnv, /^ACME_ERP_EXT_NOTICE_ENABLED=true$/m);
  assert.match(fullAllEnv, /^ACME_ERP_EXT_NOTICE_REALTIME_ENABLED=true$/m);
  assert.equal(fullAllEnv.includes('SOLID_EXT_NOTICE'), false);

  const brandNoticeEnv = buildEnv('brand', 'notice');
  assert.match(brandNoticeEnv, /^SOLID_EXT_FILE_ENABLED=false$/m);
  assert.match(brandNoticeEnv, /^SOLID_EXT_NOTICE_ENABLED=true$/m);
  assert.match(brandNoticeEnv, /^SOLID_EXT_NOTICE_REALTIME_ENABLED=true$/m);
});

function copyRealWorkspaceWithoutHeavyDirs(srcRoot, dstRoot) {
  const skipDirs = new Set([
    '.git',
    'node_modules',
    'target',
    'dist',
    '.yalc',
    '.turbo',
    '.idea',
    'logs',
    'tmp',
    '.dart_tool',
    'build',
    '.react-router',
    'coverage',
    '.gradle',
    'Pods',
    '.symlinks',
    'ephemeral',
    'DerivedData',
    '.fvm',
  ]);
  const skipFiles = new Set([
    'application-local.yml',
    'application-cloud-local.yml',
    '.env.local',
    '.env.development.local',
    '.env.production.local',
    'dart_defines.local.json',
    'key.properties',
    'local.properties',
    '.flutter-plugins-dependencies',
    'Generated.xcconfig',
    'flutter_export_environment.sh',
    'tauri.local.conf.json',
  ]);
  const desktopSensitiveFileRegex = /\.(?:key|pem|p12|pfx)$/i;
  const stack = [[srcRoot, dstRoot]];
  while (stack.length > 0) {
    const [curSrc, curDst] = stack.pop();
    const curDirName = path.basename(curSrc);
    fs.mkdirSync(curDst, { recursive: true });
    for (const entry of fs.readdirSync(curSrc, { withFileTypes: true })) {
      if (entry.isDirectory()) {
        // 精准跳过重型缓存与桌面端 Tauri 自动生成的 src-tauri/gen 目录（不误伤业务 src/gen 目录）
        if (skipDirs.has(entry.name) || (entry.name === 'gen' && curDirName === 'src-tauri')) continue;
        stack.push([path.join(curSrc, entry.name), path.join(curDst, entry.name)]);
      } else if (entry.isFile()) {
        if (
          skipFiles.has(entry.name) ||
          entry.name.endsWith('.iml') ||
          /^GeneratedPluginRegistrant\./.test(entry.name) ||
          desktopSensitiveFileRegex.test(entry.name)
        ) {
          continue;
        }
        fs.copyFileSync(path.join(curSrc, entry.name), path.join(curDst, entry.name));
      }
    }
  }
}

test('REAL-EXT-2: real workspace full pruning (--extensions none), retention (--extensions file) and brand mode pass all guards', async () => {
  const realRoot = path.resolve(import.meta.dirname, '..', '..', '..');
  if (!fs.existsSync(path.join(realRoot, 'ateng-solid-server', 'ateng-solid-ext-file'))) {
    return;
  }

  const dirPruned = makeTempDir('solid-real-ext-none-');
  const dirKept = makeTempDir('solid-real-ext-file-');
  const dirBrand = makeTempDir('solid-real-ext-brand-');
  try {
    copyRealWorkspaceWithoutHeavyDirs(realRoot, dirPruned);
    copyRealWorkspaceWithoutHeavyDirs(realRoot, dirKept);
    copyRealWorkspaceWithoutHeavyDirs(realRoot, dirBrand);

    const prevCwd = process.cwd();
    let resPruned;
    let resKept;
    let resBrand;
    try {
      process.chdir(dirPruned);
      resPruned = await runCli(commonCliArgs(['--extensions', 'none', '--allow-prerelease']));
      process.chdir(dirKept);
      resKept = await runCli(commonCliArgs(['--extensions', 'file', '--allow-prerelease']));
      process.chdir(dirBrand);
      resBrand = await runCli([
        '--mode',
        'brand',
        '--slug',
        'acme-erp',
        '--brand',
        'Acme ERP',
        '--title',
        '星辰后台',
        '--server-mode',
        'both',
        '--admin-web',
        'both',
        '--extensions',
        'file',
        '--allow-prerelease',
        '--force',
        '--no-verify',
        '--json',
      ]);
    } finally {
      process.chdir(prevCwd);
    }

    assert.equal(resPruned.exitCode, 0);
    assert.equal(resPruned.report.guardReport.foundationIntegrityOk, true);
    assert.deepEqual(resPruned.report.guardReport.residualHits, []);
    const prunedSrv = path.join(dirPruned, 'acme-erp-server');
    assert.equal(fs.existsSync(path.join(prunedSrv, 'ateng-solid-ext-file')), false);
    assert.equal(fs.existsSync(path.join(prunedSrv, 'acme-erp-ext-file')), false);
    assert.equal(fs.existsSync(path.join(prunedSrv, 'ateng-solid-ext-notice')), false);
    assert.equal(fs.existsSync(path.join(prunedSrv, 'acme-erp-ext-notice')), false);
    assert.equal(
      fs.existsSync(path.join(dirPruned, 'acme-erp-admin-web', 'src', 'modules', 'ext-file')),
      false,
    );
    assert.equal(
      fs.existsSync(path.join(dirPruned, 'acme-erp-admin-web', 'src', 'modules', 'ext-notice')),
      false,
    );
    assert.equal(
      fs.existsSync(path.join(dirPruned, 'acme-erp-admin-web', 'tests', 'extensions', 'extNoticeRealtime.spec.ts')),
      false,
    );
    assert.equal(
      fs.existsSync(path.join(dirPruned, 'acme-erp-admin-web-vben', 'apps', 'web-admin', 'src', 'modules', 'ext-file')),
      false,
    );
    assert.equal(
      fs.existsSync(path.join(dirPruned, 'acme-erp-admin-web-vben', 'apps', 'web-admin', 'src', 'modules', 'ext-notice')),
      false,
    );
    const prunedRootEnv = fs.readFileSync(path.join(dirPruned, 'deploy', 'compose', '.env.example'), 'utf8');
    assert.match(prunedRootEnv, /^ACME_ERP_S3_PRESIGN_ENDPOINT=$/m);
    assert.equal(prunedRootEnv.includes('EXT_FILE'), false);
    assert.equal(prunedRootEnv.includes('EXT_NOTICE'), false);
    assert.equal(prunedRootEnv.includes('EXT_OPENAPI'), false);
    assert.equal(prunedRootEnv.includes('EXT:OPENAPI_COMPOSE'), false);
    assert.equal(prunedRootEnv.includes('EXT_AUTH_OTP'), false);
    assert.equal(prunedRootEnv.includes('EXT:AUTH_OTP_COMPOSE'), false);
    assert.equal(prunedRootEnv.includes('EXT_JOB_LOCAL'), false);
    assert.equal(prunedRootEnv.includes('EXT:JOB_LOCAL_COMPOSE'), false);
    assert.equal(prunedRootEnv.includes('EXT_AUTH_SOCIAL'), false);
    assert.equal(prunedRootEnv.includes('EXT:AUTH_SOCIAL_COMPOSE'), false);
    assert.equal(prunedRootEnv.includes('EXT_AUTH_MFA'), false);
    assert.equal(prunedRootEnv.includes('EXT:AUTH_MFA_COMPOSE'), false);
    assert.equal(prunedRootEnv.includes('EXT_OPEN_PLATFORM'), false);
    assert.equal(prunedRootEnv.includes('EXT:OPEN_PLATFORM_COMPOSE'), false);
    assert.equal(prunedRootEnv.includes('EXT_SCREEN'), false);
    assert.equal(prunedRootEnv.includes('EXT:SCREEN_COMPOSE'), false);
    const prunedSrvEnv = fs.readFileSync(path.join(prunedSrv, 'deploy', 'compose', '.env.example'), 'utf8');
    assert.equal(prunedSrvEnv.includes('EXT:FILE_COMPOSE'), false);
    assert.equal(prunedSrvEnv.includes('EXT:NOTICE_COMPOSE'), false);
    assert.equal(prunedSrvEnv.includes('EXT:OPENAPI_COMPOSE'), false);
    assert.equal(prunedSrvEnv.includes('EXT:AUTH_OTP_COMPOSE'), false);
    assert.equal(prunedSrvEnv.includes('EXT:JOB_LOCAL_COMPOSE'), false);
    assert.equal(prunedSrvEnv.includes('EXT:AUTH_SOCIAL_COMPOSE'), false);
    assert.equal(prunedSrvEnv.includes('EXT:AUTH_MFA_COMPOSE'), false);
    assert.equal(prunedSrvEnv.includes('EXT:OPEN_PLATFORM_COMPOSE'), false);
    assert.equal(prunedSrvEnv.includes('EXT:SCREEN_COMPOSE'), false);
    assert.equal(/^[A-Z0-9_]*EXT_FILE_/m.test(prunedSrvEnv), false);
    assert.equal(/^[A-Z0-9_]*EXT_NOTICE_/m.test(prunedSrvEnv), false);
    assert.equal(/^[A-Z0-9_]*EXT_OPENAPI_/m.test(prunedSrvEnv), false);
    assert.equal(/^[A-Z0-9_]*EXT_AUTH_OTP_/m.test(prunedSrvEnv), false);
    assert.equal(/^[A-Z0-9_]*EXT_JOB_LOCAL_/m.test(prunedSrvEnv), false);
    assert.equal(/^[A-Z0-9_]*EXT_AUTH_SOCIAL_/m.test(prunedSrvEnv), false);
    assert.equal(/^[A-Z0-9_]*EXT_AUTH_MFA_/m.test(prunedSrvEnv), false);
    assert.equal(/^[A-Z0-9_]*EXT_OPEN_PLATFORM_/m.test(prunedSrvEnv), false);
    assert.equal(/^[A-Z0-9_]*EXT_SCREEN_/m.test(prunedSrvEnv), false);
    assert.equal(fs.existsSync(path.join(prunedSrv, 'ateng-solid-ext-openapi')), false);
    assert.equal(fs.existsSync(path.join(prunedSrv, 'acme-erp-ext-openapi')), false);
    assert.equal(fs.existsSync(path.join(prunedSrv, 'ateng-solid-ext-auth-otp')), false);
    assert.equal(fs.existsSync(path.join(prunedSrv, 'acme-erp-ext-auth-otp')), false);
    assert.equal(fs.existsSync(path.join(prunedSrv, 'ateng-solid-ext-job-local')), false);
    assert.equal(fs.existsSync(path.join(prunedSrv, 'acme-erp-ext-job-local')), false);
    assert.equal(fs.existsSync(path.join(prunedSrv, 'ateng-solid-ext-auth-social-api')), false);
    assert.equal(fs.existsSync(path.join(prunedSrv, 'ateng-solid-ext-auth-social-auth')), false);
    assert.equal(fs.existsSync(path.join(prunedSrv, 'ateng-solid-ext-auth-social-storage')), false);
    assert.equal(fs.existsSync(path.join(prunedSrv, 'acme-erp-ext-auth-social-api')), false);
    assert.equal(fs.existsSync(path.join(prunedSrv, 'acme-erp-ext-auth-social-auth')), false);
    assert.equal(fs.existsSync(path.join(prunedSrv, 'acme-erp-ext-auth-social-storage')), false);
    assert.equal(fs.existsSync(path.join(prunedSrv, 'ateng-solid-ext-auth-mfa-api')), false);
    assert.equal(fs.existsSync(path.join(prunedSrv, 'ateng-solid-ext-auth-mfa-auth')), false);
    assert.equal(fs.existsSync(path.join(prunedSrv, 'ateng-solid-ext-auth-mfa-storage')), false);
    assert.equal(fs.existsSync(path.join(prunedSrv, 'acme-erp-ext-auth-mfa-api')), false);
    assert.equal(fs.existsSync(path.join(prunedSrv, 'acme-erp-ext-auth-mfa-auth')), false);
    assert.equal(fs.existsSync(path.join(prunedSrv, 'acme-erp-ext-auth-mfa-storage')), false);
    assert.equal(fs.existsSync(path.join(prunedSrv, 'ateng-solid-ext-open-platform')), false);
    assert.equal(fs.existsSync(path.join(prunedSrv, 'acme-erp-ext-open-platform')), false);
    assert.equal(fs.existsSync(path.join(prunedSrv, 'ateng-solid-ext-screen')), false);
    assert.equal(fs.existsSync(path.join(prunedSrv, 'acme-erp-ext-screen')), false);
    assert.equal(fs.existsSync(path.join(dirPruned, 'acme-erp-admin-web', 'src', 'modules', 'ext-openapi')), false);
    assert.equal(fs.existsSync(path.join(dirPruned, 'acme-erp-admin-web', 'src', 'modules', 'ext-auth-otp')), false);
    assert.equal(fs.existsSync(path.join(dirPruned, 'acme-erp-admin-web', 'src', 'modules', 'ext-job-local')), false);
    assert.equal(fs.existsSync(path.join(dirPruned, 'acme-erp-admin-web', 'src', 'modules', 'ext-auth-social')), false);
    assert.equal(fs.existsSync(path.join(dirPruned, 'acme-erp-admin-web', 'src', 'modules', 'ext-auth-mfa')), false);
    assert.equal(fs.existsSync(path.join(dirPruned, 'acme-erp-admin-web', 'src', 'modules', 'ext-open-platform')), false);
    assert.equal(fs.existsSync(path.join(dirPruned, 'acme-erp-admin-web', 'src', 'modules', 'ext-screen')), false);
    assert.equal(
      fs.existsSync(path.join(dirPruned, 'acme-erp-admin-web', 'tests', 'extensions', 'extAuthOtpLogin.spec.ts')),
      false,
    );
    assert.equal(
      fs.existsSync(path.join(dirPruned, 'acme-erp-admin-web', 'tests', 'extensions', 'extJobLocalViews.spec.ts')),
      false,
    );
    assert.equal(
      fs.existsSync(path.join(dirPruned, 'acme-erp-admin-web', 'tests', 'extensions', 'extAuthSocialViews.spec.ts')),
      false,
    );
    assert.equal(
      fs.existsSync(path.join(dirPruned, 'acme-erp-admin-web', 'tests', 'extensions', 'extAuthMfaViews.spec.ts')),
      false,
    );
    assert.equal(
      fs.existsSync(path.join(dirPruned, 'acme-erp-admin-web', 'tests', 'extensions', 'extOpenPlatformViews.spec.ts')),
      false,
    );
    assert.equal(
      fs.existsSync(path.join(dirPruned, 'acme-erp-admin-web', 'tests', 'extensions', 'extScreenViews.spec.ts')),
      false,
    );
    const prunedAdminWebPkg = JSON.parse(
      fs.readFileSync(path.join(dirPruned, 'acme-erp-admin-web', 'package.json'), 'utf8'),
    );
    assert.equal(Object.hasOwn(prunedAdminWebPkg.dependencies || {}, '@atengk/barcode-vue'), false);
    assert.equal(Object.hasOwn(prunedAdminWebPkg.dependencies || {}, '@atengk/grid-layout-vue'), false);
    assert.equal(Object.hasOwn(prunedAdminWebPkg.dependencies || {}, '@atengk/echarts-vue'), false);
    assert.equal(Object.hasOwn(prunedAdminWebPkg.dependencies || {}, 'echarts'), false);
    assert.equal(Object.hasOwn(prunedAdminWebPkg.dependencies || {}, '@atengk/vue'), true);
    assert.equal(
      fs.existsSync(path.join(dirPruned, 'acme-erp-admin-web-vben', 'apps', 'web-admin', 'src', 'modules', 'ext-openapi')),
      false,
    );
    assert.equal(
      fs.existsSync(path.join(dirPruned, 'acme-erp-admin-web-vben', 'apps', 'web-admin', 'src', 'modules', 'ext-auth-otp')),
      false,
    );
    assert.equal(
      fs.existsSync(path.join(dirPruned, 'acme-erp-admin-web-vben', 'apps', 'web-admin', 'src', 'modules', 'ext-job-local')),
      false,
    );
    assert.equal(
      fs.existsSync(path.join(dirPruned, 'acme-erp-admin-web-vben', 'apps', 'web-admin', 'src', 'modules', 'ext-auth-social')),
      false,
    );
    assert.equal(
      fs.existsSync(path.join(dirPruned, 'acme-erp-admin-web-vben', 'apps', 'web-admin', 'src', 'modules', 'ext-auth-mfa')),
      false,
    );
    assert.equal(
      fs.existsSync(
        path.join(dirPruned, 'acme-erp-admin-web-vben', 'apps', 'web-admin', 'src', 'modules', 'ext-open-platform'),
      ),
      false,
    );
    assert.equal(
      fs.existsSync(
        path.join(dirPruned, 'acme-erp-admin-web-vben', 'apps', 'web-admin', 'src', 'modules', 'ext-screen'),
      ),
      false,
    );
    const prunedAdminVite = fs.readFileSync(path.join(dirPruned, 'acme-erp-admin-web', 'vite.config.ts'), 'utf8');
    assert.equal(prunedAdminVite.includes('EXT:OPENAPI_PROXY'), false);
    assert.equal(prunedAdminVite.includes('/swagger-ui'), false);
    assert.equal(prunedAdminVite.includes('EXT:SCREEN_PROXY'), false);
    assert.equal(prunedAdminVite.includes('/public/ext/screen'), false);
    const prunedVbenVite = fs.readFileSync(
      path.join(dirPruned, 'acme-erp-admin-web-vben', 'apps', 'web-admin', 'vite.config.ts'),
      'utf8',
    );
    assert.equal(prunedVbenVite.includes('EXT:OPENAPI_PROXY'), false);
    assert.equal(prunedVbenVite.includes('/swagger-ui'), false);
    assert.equal(prunedVbenVite.includes('EXT:SCREEN_PROXY'), false);
    assert.equal(prunedVbenVite.includes('/public/ext/screen'), false);
    const prunedRoutesJson = fs.readFileSync(path.join(prunedSrv, 'deploy', 'nacos', 'gateway-routes.json'), 'utf8');
    assert.equal(prunedRoutesJson.includes('ext-file'), false);
    assert.equal(prunedRoutesJson.includes('ext-notice'), false);
    assert.equal(prunedRoutesJson.includes('ext-auth-otp'), false);
    assert.equal(prunedRoutesJson.includes('ext-job-local'), false);
    assert.equal(prunedRoutesJson.includes('ext-auth-social'), false);
    assert.equal(prunedRoutesJson.includes('ext-auth-mfa'), false);
    assert.equal(prunedRoutesJson.includes('ext-open-platform'), false);
    assert.equal(prunedRoutesJson.includes('ext-screen'), false);

    assert.equal(resKept.exitCode, 0);
    assert.equal(resKept.report.guardReport.foundationIntegrityOk, true);
    assert.deepEqual(resKept.report.guardReport.residualHits, []);
    const keptSrv = path.join(dirKept, 'acme-erp-server');
    assert.equal(fs.existsSync(path.join(keptSrv, 'acme-erp-ext-file')), true);
    assert.equal(fs.existsSync(path.join(keptSrv, 'acme-erp-ext-notice')), false);
    assert.equal(fs.existsSync(path.join(keptSrv, 'ateng-solid-ext-notice')), false);
    assert.equal(
      fs.existsSync(
        path.join(
          keptSrv,
          'acme-erp-bootstrap',
          'src',
          'test',
          'java',
          'com',
          'acme',
          'erp',
          'ExtNoticeInboxAndSseIntegrationTest.java',
        ),
      ),
      false,
    );
    assert.equal(
      fs.existsSync(path.join(dirKept, 'acme-erp-admin-web', 'src', 'modules', 'ext-file')),
      true,
    );
    assert.equal(
      fs.existsSync(path.join(dirKept, 'acme-erp-admin-web', 'src', 'modules', 'ext-notice')),
      false,
    );
    assert.equal(
      fs.existsSync(path.join(dirKept, 'acme-erp-admin-web-vben', 'apps', 'web-admin', 'src', 'modules', 'ext-notice')),
      false,
    );
    const keptBootYml = fs.readFileSync(
      path.join(keptSrv, 'acme-erp-bootstrap', 'src', 'main', 'resources', 'application.yml'),
      'utf8',
    );
    assert.equal(keptBootYml.includes('EXT:NOTICE_CFG'), false);
    assert.equal(keptBootYml.includes('realtime:'), false);
    assert.match(keptBootYml, /file:\s*\r?\n\s*enabled:\s*\$\{ACME_ERP_EXT_FILE_ENABLED:false\}/);
    const keptRoutesJson = JSON.parse(
      fs.readFileSync(path.join(keptSrv, 'deploy', 'nacos', 'gateway-routes.json'), 'utf8'),
    );
    assert.equal(keptRoutesJson.some(r => r.id === 'acme-erp-ext-file'), true);
    assert.equal(keptRoutesJson.some(r => String(r.id).includes('ext-notice')), false);
    const keptRootEnv = fs.readFileSync(path.join(dirKept, 'deploy', 'compose', '.env.example'), 'utf8');
    assert.match(keptRootEnv, /^ACME_ERP_EXT_FILE_ENABLED=true$/m);
    assert.equal(keptRootEnv.includes('EXT_NOTICE'), false);
    assert.equal(
      fs.existsSync(
        path.join(
          keptSrv,
          'acme-erp-ext-file',
          'src',
          'main',
          'java',
          'com',
          'acme',
          'erp',
          'ext',
          'file',
          'properties',
          'AcmeErpExtFileProperties.java',
        ),
      ),
      true,
    );

    assert.equal(resBrand.exitCode, 0);
    assert.equal(resBrand.report.guardReport.foundationIntegrityOk, true);
    assert.deepEqual(resBrand.report.guardReport.residualHits, []);
    const brandBootYml = fs.readFileSync(
      path.join(dirBrand, 'ateng-solid-server', 'ateng-solid-bootstrap', 'src', 'main', 'resources', 'application.yml'),
      'utf8',
    );
    assert.match(brandBootYml, /file:\s*\r?\n\s*enabled:\s*\$\{SOLID_EXT_FILE_ENABLED:true\}/);
    assert.match(brandBootYml, /realtime:\s*\r?\n(?:\s*#[^\r\n]*\r?\n)*\s*cluster-mode:\s*AUTO/);
    assert.match(brandBootYml, /notice:\s*\r?\n\s*enabled:\s*\$\{SOLID_EXT_NOTICE_ENABLED:false\}\r?\n\s*realtime-enabled:\s*\$\{SOLID_EXT_NOTICE_REALTIME_ENABLED:false\}/);
    assert.match(
      brandBootYml,
      /screen:\s*\r?\n\s*enabled:\s*\$\{SOLID_EXT_SCREEN_ENABLED:false\}\r?\n\s*realtime-enabled:\s*\$\{SOLID_EXT_SCREEN_REALTIME_ENABLED:false\}/,
    );
  } finally {
    fs.rmSync(dirPruned, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    fs.rmSync(dirKept, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    fs.rmSync(dirBrand, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  }
});

test('REAL-EXT-4: real workspace full retention (--extensions all) and brand (--extensions notice) keep all notice assets and switch toggles accurately', async () => {
  const realRoot = path.resolve(import.meta.dirname, '..', '..', '..');
  if (!fs.existsSync(path.join(realRoot, 'ateng-solid-server', 'ateng-solid-ext-notice'))) {
    return;
  }

  const dirAll = makeTempDir('solid-real-ext-all-');
  const dirBrandNotice = makeTempDir('solid-real-brand-notice-');
  try {
    copyRealWorkspaceWithoutHeavyDirs(realRoot, dirAll);
    copyRealWorkspaceWithoutHeavyDirs(realRoot, dirBrandNotice);

    const prevCwd = process.cwd();
    let resAll;
    let resBrandNotice;
    try {
      process.chdir(dirAll);
      resAll = await runCli(commonCliArgs(['--extensions', 'all', '--allow-prerelease']));
      process.chdir(dirBrandNotice);
      resBrandNotice = await runCli([
        '--mode',
        'brand',
        '--slug',
        'acme-erp',
        '--brand',
        'Acme ERP',
        '--title',
        '星辰后台',
        '--server-mode',
        'both',
        '--admin-web',
        'both',
        '--extensions',
        'notice',
        '--allow-prerelease',
        '--force',
        '--no-verify',
        '--json',
      ]);
    } finally {
      process.chdir(prevCwd);
    }

    assert.equal(resAll.exitCode, 0);
    assert.equal(resAll.report.guardReport.foundationIntegrityOk, true);
    assert.deepEqual(resAll.report.guardReport.residualHits, []);
    const allSrv = path.join(dirAll, 'acme-erp-server');
    assert.equal(fs.existsSync(path.join(allSrv, 'acme-erp-ext-file')), true);
    assert.equal(fs.existsSync(path.join(allSrv, 'acme-erp-ext-notice')), true);
    assert.equal(
      fs.existsSync(
        path.join(
          allSrv,
          'acme-erp-ext-notice',
          'src',
          'main',
          'java',
          'com',
          'acme',
          'erp',
          'ext',
          'notice',
          'properties',
          'AcmeErpExtNoticeProperties.java',
        ),
      ),
      true,
    );
    assert.equal(
      fs.existsSync(path.join(dirAll, 'acme-erp-admin-web', 'src', 'modules', 'ext-notice')),
      true,
    );
    assert.equal(
      fs.existsSync(path.join(dirAll, 'acme-erp-admin-web', 'tests', 'extensions', 'extNoticeRealtime.spec.ts')),
      true,
    );
    assert.equal(
      fs.existsSync(path.join(dirAll, 'acme-erp-admin-web-vben', 'apps', 'web-admin', 'src', 'modules', 'ext-notice')),
      true,
    );
    const allRoutesJson = JSON.parse(
      fs.readFileSync(path.join(allSrv, 'deploy', 'nacos', 'gateway-routes.json'), 'utf8'),
    );
    assert.equal(allRoutesJson.some(r => r.id === 'acme-erp-ext-file'), true);
    assert.equal(allRoutesJson.some(r => r.id === 'acme-erp-ext-notice-stream'), true);
    assert.equal(allRoutesJson.some(r => r.id === 'acme-erp-ext-notice'), true);
    assert.equal(allRoutesJson.some(r => r.id === 'acme-erp-ext-auth-otp'), true);
    assert.equal(allRoutesJson.some(r => r.id === 'acme-erp-ext-job-local'), true);
    assert.equal(allRoutesJson.some(r => r.id === 'acme-erp-ext-auth-social-bindings'), true);
    assert.equal(allRoutesJson.some(r => r.id === 'acme-erp-ext-auth-social'), true);
    assert.equal(allRoutesJson.some(r => r.id === 'acme-erp-ext-auth-mfa-manage'), true);
    assert.equal(allRoutesJson.some(r => r.id === 'acme-erp-ext-auth-mfa-setup'), true);
    assert.equal(allRoutesJson.some(r => r.id === 'acme-erp-ext-open-platform-admin'), true);
    assert.equal(allRoutesJson.some(r => r.id === 'acme-erp-ext-open-platform-ingress'), true);
    assert.equal(allRoutesJson.some(r => r.id === 'acme-erp-ext-screen-ws'), true);
    assert.equal(allRoutesJson.some(r => r.id === 'acme-erp-ext-screen-public'), true);
    assert.equal(allRoutesJson.some(r => r.id === 'acme-erp-ext-screen'), true);
    const allRootEnv = fs.readFileSync(path.join(dirAll, 'deploy', 'compose', '.env.example'), 'utf8');
    assert.match(allRootEnv, /^ACME_ERP_EXT_FILE_ENABLED=true$/m);
    assert.match(allRootEnv, /^ACME_ERP_EXT_NOTICE_ENABLED=true$/m);
    assert.match(allRootEnv, /^ACME_ERP_EXT_NOTICE_REALTIME_ENABLED=true$/m);
    assert.match(allRootEnv, /^ACME_ERP_EXT_OPENAPI_ENABLED=true$/m);
    assert.match(allRootEnv, /^ACME_ERP_EXT_AUTH_OTP_ENABLED=true$/m);
    assert.match(allRootEnv, /^ACME_ERP_EXT_AUTH_OTP_SMS_ENABLED=true$/m);
    assert.match(allRootEnv, /^ACME_ERP_EXT_AUTH_OTP_EMAIL_ENABLED=true$/m);
    assert.match(allRootEnv, /^ACME_ERP_EXT_JOB_LOCAL_ENABLED=true$/m);
    assert.match(allRootEnv, /^ACME_ERP_EXT_JOB_LOCAL_LOG_RETENTION_DAYS=30$/m);
    assert.match(allRootEnv, /^ACME_ERP_EXT_JOB_LOCAL_CLUSTER_SYNC_ENABLED=true$/m);
    assert.match(allRootEnv, /^ACME_ERP_EXT_JOB_LOCAL_DEMO_HANDLER_ENABLED=false$/m);
    assert.match(allRootEnv, /^ACME_ERP_EXT_AUTH_SOCIAL_ENABLED=true$/m);
    assert.match(allRootEnv, /^ACME_ERP_SOCIAL_BOOT_ENABLED=true$/m);
    assert.match(allRootEnv, /^ACME_ERP_EXT_AUTH_MFA_ENABLED=true$/m);
    assert.match(allRootEnv, /^ACME_ERP_EXT_AUTH_MFA_ENFORCE_POLICY=OPTIONAL$/m);
    assert.match(allRootEnv, /^ACME_ERP_EXT_AUTH_MFA_ISSUER=Acme ERP$/m);
    assert.match(allRootEnv, /^ACME_ERP_EXT_OPEN_PLATFORM_ENABLED=true$/m);
    assert.match(allRootEnv, /^ACME_ERP_EXT_OPEN_PLATFORM_LOG_RETENTION_DAYS=30$/m);
    assert.match(allRootEnv, /^ACME_ERP_EXT_OPEN_PLATFORM_DEFAULT_RL_PER_MIN=600$/m);
    assert.match(allRootEnv, /^ACME_ERP_EXT_SCREEN_ENABLED=true$/m);
    assert.match(allRootEnv, /^ACME_ERP_EXT_SCREEN_REALTIME_ENABLED=true$/m);
    assert.match(allRootEnv, /^ACME_ERP_EXT_SCREEN_DEMO_METRICS_ENABLED=false$/m);
    if (fs.existsSync(path.join(realRoot, 'ateng-solid-server', 'ateng-solid-ext-auth-otp'))) {
      assert.equal(fs.existsSync(path.join(allSrv, 'acme-erp-ext-auth-otp')), true);
      assert.equal(
        fs.existsSync(
          path.join(
            allSrv,
            'acme-erp-ext-auth-otp',
            'src',
            'main',
            'java',
            'com',
            'acme',
            'erp',
            'ext',
            'auth',
            'otp',
            'properties',
            'AcmeErpExtAuthOtpProperties.java',
          ),
        ),
        true,
      );
      assert.equal(
        fs.existsSync(path.join(dirAll, 'acme-erp-admin-web', 'src', 'modules', 'ext-auth-otp')),
        true,
      );
      assert.equal(
        fs.existsSync(path.join(dirAll, 'acme-erp-admin-web', 'tests', 'extensions', 'extAuthOtpLogin.spec.ts')),
        true,
      );
      assert.equal(
        fs.existsSync(path.join(dirAll, 'acme-erp-admin-web-vben', 'apps', 'web-admin', 'src', 'modules', 'ext-auth-otp')),
        true,
      );
    }
    if (fs.existsSync(path.join(realRoot, 'ateng-solid-server', 'ateng-solid-ext-openapi'))) {
      assert.equal(fs.existsSync(path.join(allSrv, 'acme-erp-ext-openapi')), true);
      assert.equal(
        fs.existsSync(
          path.join(
            allSrv,
            'acme-erp-ext-openapi',
            'src',
            'main',
            'java',
            'com',
            'acme',
            'erp',
            'ext',
            'openapi',
            'properties',
            'AcmeErpExtOpenApiProperties.java',
          ),
        ),
        true,
      );
      const springFactories = fs.readFileSync(
        path.join(allSrv, 'acme-erp-ext-openapi', 'src', 'main', 'resources', 'META-INF', 'spring.factories'),
        'utf8',
      );
      assert.match(springFactories, /com\.acme\.erp\.ext\.openapi\.env\.ExtOpenApiEnvironmentPostProcessor/);
      assert.equal(
        fs.existsSync(path.join(dirAll, 'acme-erp-admin-web', 'src', 'modules', 'ext-openapi')),
        true,
      );
      assert.equal(
        fs.existsSync(path.join(dirAll, 'acme-erp-admin-web-vben', 'apps', 'web-admin', 'src', 'modules', 'ext-openapi')),
        true,
      );
    }
    if (fs.existsSync(path.join(realRoot, 'ateng-solid-server', 'ateng-solid-ext-job-local'))) {
      assert.equal(fs.existsSync(path.join(allSrv, 'acme-erp-ext-job-local')), true);
      assert.equal(
        fs.existsSync(
          path.join(
            allSrv,
            'acme-erp-ext-job-local',
            'src',
            'main',
            'java',
            'com',
            'acme',
            'erp',
            'ext',
            'job',
            'local',
            'properties',
            'AcmeErpExtJobLocalProperties.java',
          ),
        ),
        true,
      );
      assert.equal(
        fs.existsSync(
          path.join(
            allSrv,
            'acme-erp-ext-job-local',
            'src',
            'main',
            'java',
            'com',
            'acme',
            'erp',
            'ext',
            'job',
            'local',
            'spi',
            'AcmeErpLocalJobHandler.java',
          ),
        ),
        true,
      );
      const jobLocalFactories = fs.readFileSync(
        path.join(allSrv, 'acme-erp-ext-job-local', 'src', 'main', 'resources', 'META-INF', 'spring.factories'),
        'utf8',
      );
      assert.match(jobLocalFactories, /com\.acme\.erp\.ext\.job\.local\.env\.ExtJobLocalEnvironmentPostProcessor/);
      assert.equal(
        fs.existsSync(path.join(dirAll, 'acme-erp-admin-web', 'src', 'modules', 'ext-job-local')),
        true,
      );
      assert.equal(
        fs.existsSync(path.join(dirAll, 'acme-erp-admin-web', 'tests', 'extensions', 'extJobLocalViews.spec.ts')),
        true,
      );
      assert.equal(
        fs.existsSync(path.join(dirAll, 'acme-erp-admin-web-vben', 'apps', 'web-admin', 'src', 'modules', 'ext-job-local')),
        true,
      );
    }
    if (fs.existsSync(path.join(realRoot, 'ateng-solid-server', 'ateng-solid-ext-auth-social-api'))) {
      assert.equal(fs.existsSync(path.join(allSrv, 'acme-erp-ext-auth-social-api')), true);
      assert.equal(fs.existsSync(path.join(allSrv, 'acme-erp-ext-auth-social-auth')), true);
      assert.equal(fs.existsSync(path.join(allSrv, 'acme-erp-ext-auth-social-storage')), true);
      assert.equal(
        fs.existsSync(
          path.join(
            allSrv,
            'acme-erp-ext-auth-social-auth',
            'src',
            'main',
            'java',
            'com',
            'acme',
            'erp',
            'ext',
            'auth',
            'social',
            'auth',
            'properties',
            'AcmeErpExtAuthSocialProperties.java',
          ),
        ),
        true,
      );
      assert.equal(
        fs.existsSync(path.join(dirAll, 'acme-erp-admin-web', 'src', 'modules', 'ext-auth-social')),
        true,
      );
      assert.equal(
        fs.existsSync(path.join(dirAll, 'acme-erp-admin-web', 'tests', 'extensions', 'extAuthSocialViews.spec.ts')),
        true,
      );
      assert.equal(
        fs.existsSync(
          path.join(dirAll, 'acme-erp-admin-web-vben', 'apps', 'web-admin', 'src', 'modules', 'ext-auth-social'),
        ),
        true,
      );
    }
    if (fs.existsSync(path.join(realRoot, 'ateng-solid-server', 'ateng-solid-ext-auth-mfa-api'))) {
      assert.equal(fs.existsSync(path.join(allSrv, 'acme-erp-ext-auth-mfa-api')), true);
      assert.equal(fs.existsSync(path.join(allSrv, 'acme-erp-ext-auth-mfa-auth')), true);
      assert.equal(fs.existsSync(path.join(allSrv, 'acme-erp-ext-auth-mfa-storage')), true);
      assert.equal(
        fs.existsSync(
          path.join(
            allSrv,
            'acme-erp-ext-auth-mfa-api',
            'src',
            'main',
            'java',
            'com',
            'acme',
            'erp',
            'ext',
            'auth',
            'mfa',
            'api',
            'properties',
            'AcmeErpExtAuthMfaProperties.java',
          ),
        ),
        true,
      );
      assert.equal(
        fs.existsSync(path.join(dirAll, 'acme-erp-admin-web', 'src', 'modules', 'ext-auth-mfa')),
        true,
      );
      assert.equal(
        fs.existsSync(path.join(dirAll, 'acme-erp-admin-web', 'tests', 'extensions', 'extAuthMfaViews.spec.ts')),
        true,
      );
      const allAdminWebPkg = JSON.parse(
        fs.readFileSync(path.join(dirAll, 'acme-erp-admin-web', 'package.json'), 'utf8'),
      );
      assert.equal(Object.hasOwn(allAdminWebPkg.dependencies || {}, '@atengk/barcode-vue'), true);
      assert.equal(
        fs.existsSync(
          path.join(dirAll, 'acme-erp-admin-web-vben', 'apps', 'web-admin', 'src', 'modules', 'ext-auth-mfa'),
        ),
        true,
      );
    }
    if (fs.existsSync(path.join(realRoot, 'ateng-solid-server', 'ateng-solid-ext-open-platform'))) {
      assert.equal(fs.existsSync(path.join(allSrv, 'acme-erp-ext-open-platform')), true);
      assert.equal(
        fs.existsSync(
          path.join(
            allSrv,
            'acme-erp-ext-open-platform',
            'src',
            'main',
            'java',
            'com',
            'acme',
            'erp',
            'ext',
            'open',
            'platform',
            'properties',
            'AcmeErpExtOpenPlatformProperties.java',
          ),
        ),
        true,
      );
      assert.equal(
        fs.existsSync(path.join(dirAll, 'acme-erp-admin-web', 'src', 'modules', 'ext-open-platform')),
        true,
      );
      assert.equal(
        fs.existsSync(
          path.join(dirAll, 'acme-erp-admin-web', 'tests', 'extensions', 'extOpenPlatformViews.spec.ts'),
        ),
        true,
      );
      assert.equal(
        fs.existsSync(
          path.join(dirAll, 'acme-erp-admin-web-vben', 'apps', 'web-admin', 'src', 'modules', 'ext-open-platform'),
        ),
        true,
      );
    }

    assert.equal(resBrandNotice.exitCode, 0);
    assert.equal(resBrandNotice.report.guardReport.foundationIntegrityOk, true);
    assert.deepEqual(resBrandNotice.report.guardReport.residualHits, []);
    const brandBootYml = fs.readFileSync(
      path.join(dirBrandNotice, 'ateng-solid-server', 'ateng-solid-bootstrap', 'src', 'main', 'resources', 'application.yml'),
      'utf8',
    );
    assert.match(brandBootYml, /file:\s*\r?\n\s*enabled:\s*\$\{SOLID_EXT_FILE_ENABLED:false\}/);
    assert.match(brandBootYml, /realtime:\s*\r?\n(?:\s*#[^\r\n]*\r?\n)*\s*cluster-mode:\s*AUTO/);
    assert.match(brandBootYml, /notice:\s*\r?\n\s*enabled:\s*\$\{SOLID_EXT_NOTICE_ENABLED:true\}\r?\n\s*realtime-enabled:\s*\$\{SOLID_EXT_NOTICE_REALTIME_ENABLED:true\}/);
    assert.match(
      brandBootYml,
      /screen:\s*\r?\n\s*enabled:\s*\$\{SOLID_EXT_SCREEN_ENABLED:false\}\r?\n\s*realtime-enabled:\s*\$\{SOLID_EXT_SCREEN_REALTIME_ENABLED:false\}/,
    );
    const brandRootEnv = fs.readFileSync(path.join(dirBrandNotice, 'deploy', 'compose', '.env.example'), 'utf8');
    assert.match(brandRootEnv, /^SOLID_EXT_FILE_ENABLED=false$/m);
    assert.match(brandRootEnv, /^SOLID_EXT_NOTICE_ENABLED=true$/m);
    assert.match(brandRootEnv, /^SOLID_EXT_NOTICE_REALTIME_ENABLED=true$/m);
    assert.match(brandRootEnv, /^SOLID_EXT_OPENAPI_ENABLED=false$/m);
    assert.match(brandRootEnv, /^SOLID_EXT_AUTH_OTP_ENABLED=false$/m);
    assert.match(brandRootEnv, /^SOLID_EXT_AUTH_OTP_SMS_ENABLED=false$/m);
    assert.match(brandRootEnv, /^SOLID_EXT_AUTH_OTP_EMAIL_ENABLED=false$/m);
    assert.match(brandRootEnv, /^SOLID_EXT_JOB_LOCAL_ENABLED=false$/m);
    assert.match(brandRootEnv, /^SOLID_EXT_JOB_LOCAL_LOG_RETENTION_DAYS=30$/m);
    assert.match(brandRootEnv, /^SOLID_EXT_JOB_LOCAL_CLUSTER_SYNC_ENABLED=false$/m);
    assert.match(brandRootEnv, /^SOLID_EXT_JOB_LOCAL_DEMO_HANDLER_ENABLED=false$/m);
    assert.match(brandRootEnv, /^SOLID_EXT_AUTH_SOCIAL_ENABLED=false$/m);
    assert.match(brandRootEnv, /^SOLID_SOCIAL_BOOT_ENABLED=false$/m);
    assert.match(brandRootEnv, /^SOLID_EXT_AUTH_MFA_ENABLED=false$/m);
    assert.match(brandRootEnv, /^SOLID_EXT_AUTH_MFA_ENFORCE_POLICY=OPTIONAL$/m);
    assert.match(brandRootEnv, /^SOLID_EXT_AUTH_MFA_ISSUER=Acme ERP$/m);
    assert.match(brandRootEnv, /^SOLID_EXT_OPEN_PLATFORM_ENABLED=false$/m);
    assert.match(brandRootEnv, /^SOLID_EXT_OPEN_PLATFORM_LOG_RETENTION_DAYS=30$/m);
    assert.match(brandRootEnv, /^SOLID_EXT_OPEN_PLATFORM_DEFAULT_RL_PER_MIN=600$/m);
    assert.match(brandRootEnv, /^SOLID_EXT_SCREEN_ENABLED=false$/m);
    assert.match(brandRootEnv, /^SOLID_EXT_SCREEN_REALTIME_ENABLED=false$/m);
    assert.match(brandRootEnv, /^SOLID_EXT_SCREEN_DEMO_METRICS_ENABLED=false$/m);
  } finally {
    fs.rmSync(dirAll, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    fs.rmSync(dirBrandNotice, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  }
});

test('REAL-EXT-5: OFFICIAL_EXTENSIONS registers openapi with skipProdFiles=true and stripJsMarkerBlocks strips proxy fences cleanly', () => {
  const openapiSpec = OFFICIAL_EXTENSIONS.find(spec => spec.id === 'openapi');
  assert.ok(openapiSpec);
  assert.equal(openapiSpec.skipProdFiles, true);
  assert.deepEqual(openapiSpec.server.mavenModules, ['ateng-solid-ext-openapi']);
  assert.deepEqual(openapiSpec.server.classSuffixes, ['ExtOpenApiProperties']);
  assert.deepEqual(openapiSpec.runtimeToggleConfigKeys, ['ateng.solid.ext.openapi.enabled']);
  assert.deepEqual(openapiSpec.runtimeToggleEnvVars, ['SOLID_EXT_OPENAPI_ENABLED']);
  assert.deepEqual(openapiSpec.compose.markerIds, ['OPENAPI_COMPOSE']);
  assert.deepEqual(openapiSpec.compose.envVars, ['SOLID_EXT_OPENAPI_ENABLED']);
  assert.deepEqual(openapiSpec.adminWeb.moduleDirs, ['src/modules/ext-openapi']);
  assert.deepEqual(openapiSpec.adminWeb.extraPaths, ['tests/extensions/extOpenApiSlotAndViews.spec.ts']);
  assert.deepEqual(openapiSpec.adminWeb.jsMarkerBlocks, [{ fileRelPath: 'vite.config.ts', markerId: 'OPENAPI_PROXY' }]);
  assert.deepEqual(openapiSpec.adminWebVben.moduleDirs, ['apps/web-solid/src/modules/ext-openapi']);
  assert.deepEqual(openapiSpec.adminWebVben.jsMarkerBlocks, [
    { fileRelPath: 'apps/web-solid/vite.config.ts', markerId: 'OPENAPI_PROXY' },
  ]);
  assert.deepEqual(
    openapiSpec.server.hostDependencies.map(d => d.pomRelPath),
    [
      'ateng-solid-bootstrap/pom.xml',
      'ateng-solid-cloud/ateng-solid-cloud-auth/pom.xml',
      'ateng-solid-cloud/ateng-solid-cloud-system/pom.xml',
    ],
  );
  assert.equal(openapiSpec.server.yamlMarkerBlocks.length, 18);

  const sampleViteTs = [
    'const proxy = {',
    "  '/admin': { target: 'http://127.0.0.1:28100' },",
    '  // === EXT:OPENAPI_PROXY:START ===',
    "  '/swagger-ui': { target: 'http://127.0.0.1:28100' },",
    "  '/v3/api-docs': { target: 'http://127.0.0.1:28100' },",
    '  // === EXT:OPENAPI_PROXY:END ===',
    '};',
  ].join('\n');
  const strippedVite = stripJsMarkerBlocks(sampleViteTs, ['OPENAPI_PROXY']);
  assert.equal(strippedVite.includes('EXT:OPENAPI_PROXY'), false);
  assert.equal(strippedVite.includes('/swagger-ui'), false);
  assert.match(strippedVite, /'\/admin':/);
});

test('REAL-EXT-6: real workspace prunes openapi cleanly on --extensions file,notice and keeps all prod configs false on --mode brand --extensions openapi', async () => {
  const realRoot = path.resolve(import.meta.dirname, '..', '..', '..');
  if (!fs.existsSync(path.join(realRoot, 'ateng-solid-server', 'ateng-solid-ext-openapi'))) {
    return;
  }

  const dirFileNoticeOnly = makeTempDir('solid-real-ext-fn-');
  const dirBrandOpenApi = makeTempDir('solid-real-brand-openapi-');
  try {
    copyRealWorkspaceWithoutHeavyDirs(realRoot, dirFileNoticeOnly);
    copyRealWorkspaceWithoutHeavyDirs(realRoot, dirBrandOpenApi);

    const prevCwd = process.cwd();
    let resFileNoticeOnly;
    let resBrandOpenApi;
    try {
      process.chdir(dirFileNoticeOnly);
      resFileNoticeOnly = await runCli(commonCliArgs(['--extensions', 'file,notice', '--allow-prerelease']));
      process.chdir(dirBrandOpenApi);
      resBrandOpenApi = await runCli([
        '--mode',
        'brand',
        '--slug',
        'acme-erp',
        '--brand',
        'Acme ERP',
        '--title',
        '星辰后台',
        '--server-mode',
        'both',
        '--admin-web',
        'both',
        '--extensions',
        'openapi',
        '--allow-prerelease',
        '--force',
        '--no-verify',
        '--json',
      ]);
    } finally {
      process.chdir(prevCwd);
    }

    assert.equal(resFileNoticeOnly.exitCode, 0);
    assert.equal(resFileNoticeOnly.report.guardReport.foundationIntegrityOk, true);
    assert.deepEqual(resFileNoticeOnly.report.guardReport.residualHits, []);

    const fnSrv = path.join(dirFileNoticeOnly, 'acme-erp-server');
    assert.equal(fs.existsSync(path.join(fnSrv, 'acme-erp-ext-file')), true);
    assert.equal(fs.existsSync(path.join(fnSrv, 'acme-erp-ext-notice')), true);
    assert.equal(fs.existsSync(path.join(fnSrv, 'ateng-solid-ext-openapi')), false);
    assert.equal(fs.existsSync(path.join(fnSrv, 'acme-erp-ext-openapi')), false);

    for (const pomRel of [
      'acme-erp-bootstrap/pom.xml',
      'acme-erp-cloud/acme-erp-cloud-auth/pom.xml',
      'acme-erp-cloud/acme-erp-cloud-system/pom.xml',
    ]) {
      const pomContent = fs.readFileSync(path.join(fnSrv, pomRel), 'utf8');
      assert.equal(pomContent.includes('ext-openapi'), false);
      assert.equal(pomContent.includes('EXT:OPENAPI_DEP'), false);
    }

    for (const yamlRel of [
      'acme-erp-bootstrap/src/main/resources/application-dev.yml',
      'acme-erp-cloud/acme-erp-cloud-auth/src/main/resources/application-dev.yml',
      'acme-erp-cloud/acme-erp-cloud-system/src/main/resources/application-dev.yml',
      'acme-erp-cloud/acme-erp-cloud-auth/src/main/resources/application-prod.yml',
      'acme-erp-cloud/acme-erp-cloud-system/src/main/resources/application-prod.yml',
      'deploy/nacos/acme-erp-cloud-auth.yaml',
      'deploy/nacos/acme-erp-cloud-system.yaml',
    ]) {
      const yamlContent = fs.readFileSync(path.join(fnSrv, yamlRel), 'utf8');
      assert.equal(yamlContent.includes('EXT:OPENAPI_CFG'), false);
    }

    const fnAuthDev = fs.readFileSync(
      path.join(fnSrv, 'acme-erp-cloud/acme-erp-cloud-auth/src/main/resources/application-dev.yml'),
      'utf8',
    );
    assert.equal(fnAuthDev.includes('/swagger-ui'), false);
    assert.equal(fs.existsSync(path.join(dirFileNoticeOnly, 'acme-erp-admin-web', 'src', 'modules', 'ext-openapi')), false);
    assert.equal(
      fs.existsSync(
        path.join(dirFileNoticeOnly, 'acme-erp-admin-web', 'tests', 'extensions', 'extOpenApiSlotAndViews.spec.ts'),
      ),
      false,
    );
    assert.equal(
      fs.existsSync(
        path.join(dirFileNoticeOnly, 'acme-erp-admin-web-vben', 'apps', 'web-admin', 'src', 'modules', 'ext-openapi'),
      ),
      false,
    );
    const fnAdminVite = fs.readFileSync(path.join(dirFileNoticeOnly, 'acme-erp-admin-web', 'vite.config.ts'), 'utf8');
    const fnVbenVite = fs.readFileSync(
      path.join(dirFileNoticeOnly, 'acme-erp-admin-web-vben', 'apps', 'web-admin', 'vite.config.ts'),
      'utf8',
    );
    assert.equal(fnAdminVite.includes('EXT:OPENAPI_PROXY'), false);
    assert.equal(fnAdminVite.includes('/v3/api-docs'), false);
    assert.equal(fnVbenVite.includes('EXT:OPENAPI_PROXY'), false);
    assert.equal(fnVbenVite.includes('/swagger-ui'), false);

    const fnRootEnv = fs.readFileSync(path.join(dirFileNoticeOnly, 'deploy', 'compose', '.env.example'), 'utf8');
    assert.equal(fnRootEnv.includes('EXT_OPENAPI'), false);
    assert.equal(fnRootEnv.includes('EXT:OPENAPI_COMPOSE'), false);

    // brand --extensions openapi：非 prod 开关随指令切为 true，但三壳 prod 与 Nacos 模板必须保持 false 零改动
    assert.equal(resBrandOpenApi.exitCode, 0);
    assert.equal(resBrandOpenApi.report.guardReport.foundationIntegrityOk, true);
    assert.deepEqual(resBrandOpenApi.report.guardReport.residualHits, []);
    const brandSrv = path.join(dirBrandOpenApi, 'ateng-solid-server');

    for (const prodRel of [
      'ateng-solid-bootstrap/src/main/resources/application-prod.yml',
      'ateng-solid-cloud/ateng-solid-cloud-auth/src/main/resources/application-prod.yml',
      'ateng-solid-cloud/ateng-solid-cloud-system/src/main/resources/application-prod.yml',
    ]) {
      const prodContent = fs.readFileSync(path.join(brandSrv, prodRel), 'utf8');
      assert.match(prodContent, /ateng:[\s\S]*?boot:[\s\S]*?openapi:\s*\r?\n\s*enabled:\s*false/);
      assert.match(prodContent, /solid:\s*[\s\S]*?ext:\s*[\s\S]*?openapi:\s*\r?\n\s*enabled:\s*false/);
    }
    for (const nacosRel of [
      'deploy/nacos/ateng-solid-cloud-auth.yaml',
      'deploy/nacos/ateng-solid-cloud-system.yaml',
    ]) {
      const nacosContent = fs.readFileSync(path.join(brandSrv, nacosRel), 'utf8');
      assert.match(nacosContent, /openapi:\s*\r?\n\s*enabled:\s*\$\{SOLID_EXT_OPENAPI_ENABLED:false\}/);
    }

    const brandBootBase = fs.readFileSync(
      path.join(brandSrv, 'ateng-solid-bootstrap/src/main/resources/application.yml'),
      'utf8',
    );
    assert.match(brandBootBase, /openapi:\s*\r?\n\s*enabled:\s*\$\{SOLID_EXT_OPENAPI_ENABLED:true\}/);
    assert.match(brandBootBase, /file:\s*\r?\n\s*enabled:\s*\$\{SOLID_EXT_FILE_ENABLED:false\}/);
    assert.match(brandBootBase, /notice:\s*\r?\n\s*enabled:\s*\$\{SOLID_EXT_NOTICE_ENABLED:false\}/);
  } finally {
    fs.rmSync(dirFileNoticeOnly, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    fs.rmSync(dirBrandOpenApi, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  }
});

test('REAL-EXT-7: OFFICIAL_EXTENSIONS registers auth-otp cleanly and toggles triple switches across full and brand compose env', () => {
  const otpSpec = OFFICIAL_EXTENSIONS.find(spec => spec.id === 'auth-otp');
  assert.ok(otpSpec);
  assert.equal(otpSpec.requiresServer, true);
  assert.equal(otpSpec.skipProdFiles, false);
  assert.deepEqual(otpSpec.server.mavenModules, ['ateng-solid-ext-auth-otp']);
  assert.deepEqual(
    otpSpec.server.hostDependencies.map(d => d.pomRelPath),
    ['ateng-solid-bootstrap/pom.xml', 'ateng-solid-cloud/ateng-solid-cloud-auth/pom.xml'],
  );
  assert.equal(otpSpec.server.extraPaths.length, 4);
  assert.deepEqual(otpSpec.server.classSuffixes, ['ExtAuthOtpProperties']);
  assert.equal(otpSpec.server.yamlMarkerBlocks.length, 8);
  assert.deepEqual(otpSpec.server.gatewayRouteIds, ['solid-ext-auth-otp']);
  assert.deepEqual(otpSpec.server.gatewayExcludePaths, ['/admin/ext/auth-otp/send']);
  assert.deepEqual(otpSpec.server.securityExcludePaths, ['/admin/ext/auth-otp/send']);
  assert.deepEqual(otpSpec.runtimeToggleConfigKeys, [
    'ateng.solid.ext.auth-otp.enabled',
    'ateng.solid.ext.auth-otp.sms.enabled',
    'ateng.solid.ext.auth-otp.email.enabled',
  ]);
  assert.deepEqual(otpSpec.runtimeToggleEnvVars, [
    'SOLID_EXT_AUTH_OTP_ENABLED',
    'SOLID_EXT_AUTH_OTP_SMS_ENABLED',
    'SOLID_EXT_AUTH_OTP_EMAIL_ENABLED',
  ]);
  assert.deepEqual(otpSpec.compose.markerIds, ['AUTH_OTP_COMPOSE']);
  assert.deepEqual(otpSpec.compose.envVars, [
    'SOLID_EXT_AUTH_OTP_ENABLED',
    'SOLID_EXT_AUTH_OTP_SMS_ENABLED',
    'SOLID_EXT_AUTH_OTP_EMAIL_ENABLED',
  ]);
  assert.deepEqual(otpSpec.anchorsExclusionMarkerIds, ['AUTH_OTP_DEP', 'AUTH_OTP_CFG', 'AUTH_OTP_COMPOSE']);
  assert.deepEqual(otpSpec.anchorsExclusionPatterns, []);
  assert.deepEqual(otpSpec.adminWeb.moduleDirs, ['src/modules/ext-auth-otp']);
  assert.deepEqual(otpSpec.adminWeb.extraPaths, ['tests/extensions/extAuthOtpLogin.spec.ts']);
  assert.deepEqual(otpSpec.adminWebVben.moduleDirs, ['apps/web-solid/src/modules/ext-auth-otp']);

  const buildEnv = (mode, extensions) => {
    const { valid, errors, config } = validateAndNormalizeInput({
      mode,
      topology: 'polyrepo',
      serverMode: 'both',
      adminWebVariant: 'both',
      extensions,
      projectSlug: 'acme-erp',
      javaPackage: mode === 'full' ? 'com.acme.erp' : '',
      brandShortName: 'Acme ERP',
      appTitle: '星辰后台',
    });
    assert.equal(valid, true, errors.join('; '));
    return renderRootDeployEnvExample(deriveIdentity(config));
  };

  const fullAllEnv = buildEnv('full', 'all');
  assert.match(fullAllEnv, /^ACME_ERP_EXT_AUTH_OTP_ENABLED=true$/m);
  assert.match(fullAllEnv, /^ACME_ERP_EXT_AUTH_OTP_SMS_ENABLED=true$/m);
  assert.match(fullAllEnv, /^ACME_ERP_EXT_AUTH_OTP_EMAIL_ENABLED=true$/m);
  assert.equal(fullAllEnv.includes('SOLID_EXT_AUTH_OTP'), false);

  const fullOtpOnlyEnv = buildEnv('full', 'auth-otp');
  assert.match(fullOtpOnlyEnv, /^ACME_ERP_EXT_AUTH_OTP_ENABLED=true$/m);
  assert.match(fullOtpOnlyEnv, /^ACME_ERP_EXT_AUTH_OTP_SMS_ENABLED=true$/m);
  assert.match(fullOtpOnlyEnv, /^ACME_ERP_EXT_AUTH_OTP_EMAIL_ENABLED=true$/m);
  assert.equal(fullOtpOnlyEnv.includes('EXT_FILE'), false);
  assert.equal(fullOtpOnlyEnv.includes('EXT_NOTICE'), false);
  assert.equal(fullOtpOnlyEnv.includes('EXT_OPENAPI'), false);
  assert.equal(fullOtpOnlyEnv.includes('EXT_JOB_LOCAL'), false);
  assert.equal(fullOtpOnlyEnv.includes('EXT_AUTH_SOCIAL'), false);
  assert.equal(fullOtpOnlyEnv.includes('SOCIAL_BOOT'), false);
  assert.equal(fullOtpOnlyEnv.includes('EXT_AUTH_MFA'), false);
  assert.equal(fullOtpOnlyEnv.includes('EXT_OPEN_PLATFORM'), false);
  assert.equal(fullOtpOnlyEnv.includes('EXT_MESSAGE'), false);
  assert.equal(fullOtpOnlyEnv.includes('EXT_TASK_CENTER'), false);
  assert.equal(fullOtpOnlyEnv.includes('EXT_AUDIT_DIFF'), false);
  assert.equal(fullOtpOnlyEnv.includes('EXT_SSO_SERVER'), false);
  assert.equal(fullOtpOnlyEnv.includes('EXT_WORKFLOW'), false);
  assert.equal(fullOtpOnlyEnv.includes('EXT_PAY'), false);
  assert.equal(fullOtpOnlyEnv.includes('EXT_DOCUMENT'), false);
  assert.equal(fullOtpOnlyEnv.includes('EXT_I18N'), false);
  assert.equal(fullOtpOnlyEnv.includes('EXT_AI'), false);
  assert.equal(fullOtpOnlyEnv.includes('EXT_MEMBER'), false);
  assert.equal(fullOtpOnlyEnv.includes('EXT_MALL'), false);

  const brandOtpEnv = buildEnv('brand', 'auth-otp');
  assert.match(brandOtpEnv, /^SOLID_EXT_FILE_ENABLED=false$/m);
  assert.match(brandOtpEnv, /^SOLID_EXT_NOTICE_ENABLED=false$/m);
  assert.match(brandOtpEnv, /^SOLID_EXT_OPENAPI_ENABLED=false$/m);
  assert.match(brandOtpEnv, /^SOLID_EXT_AUTH_OTP_ENABLED=true$/m);
  assert.match(brandOtpEnv, /^SOLID_EXT_AUTH_OTP_SMS_ENABLED=true$/m);
  assert.match(brandOtpEnv, /^SOLID_EXT_AUTH_OTP_EMAIL_ENABLED=true$/m);
  assert.match(brandOtpEnv, /^SOLID_EXT_JOB_LOCAL_ENABLED=false$/m);
  assert.match(brandOtpEnv, /^SOLID_EXT_JOB_LOCAL_LOG_RETENTION_DAYS=30$/m);
  assert.match(brandOtpEnv, /^SOLID_EXT_JOB_LOCAL_CLUSTER_SYNC_ENABLED=false$/m);
  assert.match(brandOtpEnv, /^SOLID_EXT_JOB_LOCAL_DEMO_HANDLER_ENABLED=false$/m);
  assert.match(brandOtpEnv, /^SOLID_EXT_AUTH_SOCIAL_ENABLED=false$/m);
  assert.match(brandOtpEnv, /^SOLID_SOCIAL_BOOT_ENABLED=false$/m);
  assert.match(brandOtpEnv, /^SOLID_EXT_AUTH_MFA_ENABLED=false$/m);
  assert.match(brandOtpEnv, /^SOLID_EXT_AUTH_MFA_ENFORCE_POLICY=OPTIONAL$/m);
  assert.match(brandOtpEnv, /^SOLID_EXT_AUTH_MFA_ISSUER=Acme ERP$/m);
  assert.match(brandOtpEnv, /^SOLID_EXT_OPEN_PLATFORM_ENABLED=false$/m);
  assert.match(brandOtpEnv, /^SOLID_EXT_OPEN_PLATFORM_LOG_RETENTION_DAYS=30$/m);
  assert.match(brandOtpEnv, /^SOLID_EXT_OPEN_PLATFORM_DEFAULT_RL_PER_MIN=600$/m);
});

test('REAL-EXT-8: real workspace prunes auth-otp cleanly on --extensions file,notice,openapi, keeps only auth-otp on --extensions auth-otp, and switches brand toggles cleanly', async () => {
  const realRoot = path.resolve(import.meta.dirname, '..', '..', '..');
  if (!fs.existsSync(path.join(realRoot, 'ateng-solid-server', 'ateng-solid-ext-auth-otp'))) {
    return;
  }

  const dirNoAuthOtp = makeTempDir('solid-real-ext-no-otp-');
  const dirAuthOtpOnly = makeTempDir('solid-real-ext-otp-only-');
  const dirBrandAuthOtp = makeTempDir('solid-real-brand-otp-');
  try {
    copyRealWorkspaceWithoutHeavyDirs(realRoot, dirNoAuthOtp);
    copyRealWorkspaceWithoutHeavyDirs(realRoot, dirAuthOtpOnly);
    copyRealWorkspaceWithoutHeavyDirs(realRoot, dirBrandAuthOtp);

    const prevCwd = process.cwd();
    let resNoAuthOtp;
    let resAuthOtpOnly;
    let resBrandAuthOtp;
    try {
      process.chdir(dirNoAuthOtp);
      resNoAuthOtp = await runCli(commonCliArgs(['--extensions', 'file,notice,openapi', '--allow-prerelease']));
      process.chdir(dirAuthOtpOnly);
      resAuthOtpOnly = await runCli(commonCliArgs(['--extensions', 'auth-otp', '--allow-prerelease']));
      process.chdir(dirBrandAuthOtp);
      resBrandAuthOtp = await runCli([
        '--mode',
        'brand',
        '--slug',
        'acme-erp',
        '--brand',
        'Acme ERP',
        '--title',
        '星辰后台',
        '--server-mode',
        'both',
        '--admin-web',
        'both',
        '--extensions',
        'auth-otp',
        '--allow-prerelease',
        '--force',
        '--no-verify',
        '--json',
      ]);
    } finally {
      process.chdir(prevCwd);
    }

    // 1. 组合 1：--extensions file,notice,openapi 物理净除全部 auth-otp 资产与引用
    assert.equal(resNoAuthOtp.exitCode, 0);
    assert.equal(resNoAuthOtp.report.guardReport.foundationIntegrityOk, true);
    assert.deepEqual(resNoAuthOtp.report.guardReport.residualHits, []);

    const noOtpSrv = path.join(dirNoAuthOtp, 'acme-erp-server');
    assert.equal(fs.existsSync(path.join(noOtpSrv, 'ateng-solid-ext-auth-otp')), false);
    assert.equal(fs.existsSync(path.join(noOtpSrv, 'acme-erp-ext-auth-otp')), false);
    assert.equal(fs.existsSync(path.join(dirNoAuthOtp, 'acme-erp-admin-web', 'src', 'modules', 'ext-auth-otp')), false);
    assert.equal(
      fs.existsSync(path.join(dirNoAuthOtp, 'acme-erp-admin-web', 'tests', 'extensions', 'extAuthOtpLogin.spec.ts')),
      false,
    );
    assert.equal(
      fs.existsSync(path.join(dirNoAuthOtp, 'acme-erp-admin-web-vben', 'apps', 'web-admin', 'src', 'modules', 'ext-auth-otp')),
      false,
    );

    for (const removedTestRel of [
      'acme-erp-bootstrap/src/test/java/com/acme/erp/ExtAuthOtpLifecycleAndApiIntegrationTest.java',
      'acme-erp-cloud/acme-erp-cloud-auth/src/test/java/com/acme/erp/cloud/auth/CloudAuthExtAuthOtpIntegrationTest.java',
      'acme-erp-cloud/acme-erp-cloud-gateway/src/test/java/com/acme/erp/cloud/gateway/CloudGatewayExtAuthOtpContractTest.java',
      'acme-erp-cloud/acme-erp-cloud-gateway/src/test/java/com/acme/erp/cloud/gateway/CloudGatewayExtAuthOtpRouteIntegrationTest.java',
    ]) {
      assert.equal(fs.existsSync(path.join(noOtpSrv, removedTestRel)), false);
    }

    for (const pomRel of ['acme-erp-bootstrap/pom.xml', 'acme-erp-cloud/acme-erp-cloud-auth/pom.xml']) {
      const pomContent = fs.readFileSync(path.join(noOtpSrv, pomRel), 'utf8');
      assert.equal(pomContent.includes('ext-auth-otp'), false);
      assert.equal(pomContent.includes('EXT:AUTH_OTP_DEP'), false);
    }

    for (const yamlRel of [
      'acme-erp-bootstrap/src/main/resources/application.yml',
      'acme-erp-bootstrap/src/main/resources/application-local.example.yml',
      'acme-erp-cloud/acme-erp-cloud-auth/src/main/resources/application.yml',
      'acme-erp-cloud/acme-erp-cloud-auth/src/main/resources/application-local.example.yml',
      'acme-erp-cloud/acme-erp-cloud-gateway/src/main/resources/application.yml',
      'acme-erp-cloud/application-cloud-local.example.yml',
      'deploy/nacos/acme-erp-cloud-auth.yaml',
      'deploy/nacos/acme-erp-cloud-gateway.yaml',
    ]) {
      const yamlContent = fs.readFileSync(path.join(noOtpSrv, yamlRel), 'utf8');
      assert.equal(yamlContent.includes('EXT:AUTH_OTP_CFG'), false);
      assert.equal(yamlContent.includes('/admin/ext/auth-otp/send'), false);
    }

    const noOtpRoutesJson = fs.readFileSync(path.join(noOtpSrv, 'deploy', 'nacos', 'gateway-routes.json'), 'utf8');
    assert.equal(noOtpRoutesJson.includes('ext-auth-otp'), false);

    for (const cleanedJavaRel of [
      'acme-erp-security/src/main/java/com/acme/erp/security/AcmeErpSecurityWebMvcConfigurer.java',
      'acme-erp-security/src/test/java/com/acme/erp/security/AcmeErpSecuritySpiTest.java',
      'acme-erp-cloud/acme-erp-cloud-gateway/src/test/java/com/acme/erp/cloud/gateway/CloudConfigTemplatesContractTest.java',
      'acme-erp-cloud/acme-erp-cloud-gateway/src/test/java/com/acme/erp/cloud/gateway/GatewayYamlBaselineTest.java',
    ]) {
      const javaContent = fs.readFileSync(path.join(noOtpSrv, cleanedJavaRel), 'utf8');
      assert.equal(javaContent.includes('/admin/ext/auth-otp/send'), false);
      assert.equal(/,\s*\)/.test(javaContent), false);
    }

    const noOtpRootEnv = fs.readFileSync(path.join(dirNoAuthOtp, 'deploy', 'compose', '.env.example'), 'utf8');
    const noOtpSrvEnv = fs.readFileSync(path.join(noOtpSrv, 'deploy', 'compose', '.env.example'), 'utf8');
    assert.equal(noOtpRootEnv.includes('EXT_AUTH_OTP'), false);
    assert.equal(noOtpRootEnv.includes('EXT:AUTH_OTP_COMPOSE'), false);
    assert.equal(noOtpSrvEnv.includes('EXT_AUTH_OTP'), false);
    assert.equal(noOtpSrvEnv.includes('EXT:AUTH_OTP_COMPOSE'), false);

    // 2. 组合 2：--extensions auth-otp 仅保留 auth-otp 并裁剪其余三个扩展
    assert.equal(resAuthOtpOnly.exitCode, 0);
    assert.equal(resAuthOtpOnly.report.guardReport.foundationIntegrityOk, true);
    assert.deepEqual(resAuthOtpOnly.report.guardReport.residualHits, []);

    const otpOnlySrv = path.join(dirAuthOtpOnly, 'acme-erp-server');
    assert.equal(fs.existsSync(path.join(otpOnlySrv, 'acme-erp-ext-auth-otp')), true);
    assert.equal(
      fs.existsSync(
        path.join(
          otpOnlySrv,
          'acme-erp-ext-auth-otp',
          'src',
          'main',
          'java',
          'com',
          'acme',
          'erp',
          'ext',
          'auth',
          'otp',
          'properties',
          'AcmeErpExtAuthOtpProperties.java',
        ),
      ),
      true,
    );
    assert.equal(fs.existsSync(path.join(otpOnlySrv, 'acme-erp-ext-file')), false);
    assert.equal(fs.existsSync(path.join(otpOnlySrv, 'acme-erp-ext-notice')), false);
    assert.equal(fs.existsSync(path.join(otpOnlySrv, 'acme-erp-ext-openapi')), false);
    assert.equal(fs.existsSync(path.join(otpOnlySrv, 'acme-erp-ext-auth-social-api')), false);
    assert.equal(fs.existsSync(path.join(otpOnlySrv, 'acme-erp-ext-auth-social-auth')), false);
    assert.equal(fs.existsSync(path.join(otpOnlySrv, 'acme-erp-ext-auth-social-storage')), false);
    assert.equal(fs.existsSync(path.join(otpOnlySrv, 'acme-erp-ext-auth-mfa-api')), false);
    assert.equal(fs.existsSync(path.join(otpOnlySrv, 'acme-erp-ext-auth-mfa-auth')), false);
    assert.equal(fs.existsSync(path.join(otpOnlySrv, 'acme-erp-ext-auth-mfa-storage')), false);
    assert.equal(fs.existsSync(path.join(otpOnlySrv, 'acme-erp-ext-open-platform')), false);
    assert.equal(fs.existsSync(path.join(dirAuthOtpOnly, 'acme-erp-admin-web', 'src', 'modules', 'ext-auth-otp')), true);
    assert.equal(
      fs.existsSync(path.join(dirAuthOtpOnly, 'acme-erp-admin-web', 'tests', 'extensions', 'extAuthOtpLogin.spec.ts')),
      true,
    );
    assert.equal(
      fs.existsSync(path.join(dirAuthOtpOnly, 'acme-erp-admin-web-vben', 'apps', 'web-admin', 'src', 'modules', 'ext-auth-otp')),
      true,
    );
    assert.equal(fs.existsSync(path.join(dirAuthOtpOnly, 'acme-erp-admin-web', 'src', 'modules', 'ext-file')), false);
    assert.equal(fs.existsSync(path.join(dirAuthOtpOnly, 'acme-erp-admin-web', 'src', 'modules', 'ext-notice')), false);
    assert.equal(fs.existsSync(path.join(dirAuthOtpOnly, 'acme-erp-admin-web', 'src', 'modules', 'ext-openapi')), false);
    assert.equal(fs.existsSync(path.join(dirAuthOtpOnly, 'acme-erp-admin-web', 'src', 'modules', 'ext-auth-mfa')), false);
    assert.equal(
      fs.existsSync(path.join(dirAuthOtpOnly, 'acme-erp-admin-web', 'src', 'modules', 'ext-open-platform')),
      false,
    );

    const otpOnlyRoutes = JSON.parse(fs.readFileSync(path.join(otpOnlySrv, 'deploy', 'nacos', 'gateway-routes.json'), 'utf8'));
    assert.equal(otpOnlyRoutes.some(r => r.id === 'acme-erp-ext-auth-otp'), true);
    assert.equal(otpOnlyRoutes.some(r => String(r.id).includes('ext-file')), false);
    assert.equal(otpOnlyRoutes.some(r => String(r.id).includes('ext-notice')), false);
    assert.equal(otpOnlyRoutes.some(r => String(r.id).includes('ext-auth-mfa')), false);
    assert.equal(otpOnlyRoutes.some(r => String(r.id).includes('ext-open-platform')), false);

    const otpOnlyRootEnv = fs.readFileSync(path.join(dirAuthOtpOnly, 'deploy', 'compose', '.env.example'), 'utf8');
    assert.match(otpOnlyRootEnv, /^ACME_ERP_EXT_AUTH_OTP_ENABLED=true$/m);
    assert.match(otpOnlyRootEnv, /^ACME_ERP_EXT_AUTH_OTP_SMS_ENABLED=true$/m);
    assert.match(otpOnlyRootEnv, /^ACME_ERP_EXT_AUTH_OTP_EMAIL_ENABLED=true$/m);
    assert.equal(otpOnlyRootEnv.includes('EXT_FILE'), false);
    assert.equal(otpOnlyRootEnv.includes('EXT_NOTICE'), false);
    assert.equal(otpOnlyRootEnv.includes('EXT_OPENAPI'), false);
    assert.equal(otpOnlyRootEnv.includes('EXT_AUTH_MFA'), false);
    assert.equal(otpOnlyRootEnv.includes('EXT_OPEN_PLATFORM'), false);

    // 3. 组合 3：--mode brand --extensions auth-otp 精确切换三重开关且不误改 ateng.boot.sms.enabled
    assert.equal(resBrandAuthOtp.exitCode, 0);
    assert.equal(resBrandAuthOtp.report.guardReport.foundationIntegrityOk, true);
    assert.deepEqual(resBrandAuthOtp.report.guardReport.residualHits, []);

    const brandOtpSrv = path.join(dirBrandAuthOtp, 'ateng-solid-server');
    for (const ymlRel of [
      'ateng-solid-bootstrap/src/main/resources/application.yml',
      'ateng-solid-cloud/ateng-solid-cloud-auth/src/main/resources/application.yml',
      'deploy/nacos/ateng-solid-cloud-auth.yaml',
    ]) {
      const ymlText = fs.readFileSync(path.join(brandOtpSrv, ymlRel), 'utf8');
      assert.match(ymlText, /auth-otp:\s*\r?\n\s*enabled:\s*\$\{SOLID_EXT_AUTH_OTP_ENABLED:true\}/);
      assert.match(ymlText, /auth-otp:[\s\S]*?sms:\s*\r?\n\s*enabled:\s*\$\{SOLID_EXT_AUTH_OTP_SMS_ENABLED:true\}/);
      assert.match(ymlText, /auth-otp:[\s\S]*?email:\s*\r?\n\s*enabled:\s*\$\{SOLID_EXT_AUTH_OTP_EMAIL_ENABLED:true\}/);
      assert.equal(ymlText.includes('EXT:SMS_MAIL_SHARED_CFG'), true);
      assert.doesNotMatch(ymlText, /\r?\n[ \t]*sms:\s*\r?\n[ \t]*enabled:\s*\$\{SOLID_SMS_ENABLED:false\}/);
    }

    const brandBootBaseYml = fs.readFileSync(
      path.join(brandOtpSrv, 'ateng-solid-bootstrap/src/main/resources/application.yml'),
      'utf8',
    );
    assert.match(brandBootBaseYml, /file:\s*\r?\n\s*enabled:\s*\$\{SOLID_EXT_FILE_ENABLED:false\}/);
    assert.match(brandBootBaseYml, /notice:\s*\r?\n\s*enabled:\s*\$\{SOLID_EXT_NOTICE_ENABLED:false\}/);
    assert.match(brandBootBaseYml, /openapi:\s*\r?\n\s*enabled:\s*\$\{SOLID_EXT_OPENAPI_ENABLED:false\}/);

    for (const envPath of [
      path.join(dirBrandAuthOtp, 'deploy', 'compose', '.env.example'),
      path.join(brandOtpSrv, 'deploy', 'compose', '.env.example'),
    ]) {
      const envContent = fs.readFileSync(envPath, 'utf8');
      assert.match(envContent, /^SOLID_EXT_AUTH_OTP_ENABLED=true$/m);
      assert.match(envContent, /^SOLID_EXT_AUTH_OTP_SMS_ENABLED=true$/m);
      assert.match(envContent, /^SOLID_EXT_AUTH_OTP_EMAIL_ENABLED=true$/m);
      assert.match(envContent, /^SOLID_EXT_FILE_ENABLED=false$/m);
      assert.match(envContent, /^SOLID_EXT_NOTICE_ENABLED=false$/m);
      assert.match(envContent, /^SOLID_EXT_OPENAPI_ENABLED=false$/m);
    }
  } finally {
    fs.rmSync(dirNoAuthOtp, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    fs.rmSync(dirAuthOtpOnly, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    fs.rmSync(dirBrandAuthOtp, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  }
});

test('REAL-EXT-9: OFFICIAL_EXTENSIONS registers job-local cleanly and emits safe non-boolean defaults across full/brand compose env', () => {
  const jobSpec = OFFICIAL_EXTENSIONS.find(spec => spec.id === 'job-local');
  assert.ok(jobSpec);
  assert.deepEqual(jobSpec.requiresExtensions, []);
  assert.equal(jobSpec.requiresServer, true);
  assert.equal(jobSpec.skipProdFiles, false);
  assert.deepEqual(jobSpec.anchorsExclusionMarkerIds, ['JOB_LOCAL_DEP', 'JOB_LOCAL_CFG', 'JOB_LOCAL_COMPOSE']);
  assert.equal(jobSpec.anchorsExclusionPatterns.length, 2);
  assert.deepEqual(jobSpec.runtimeToggleConfigKeys, [
    'ateng.solid.ext.job-local.enabled',
    'ateng.boot.job.local.cluster-sync.enabled',
  ]);
  assert.deepEqual(jobSpec.runtimeToggleEnvVars, [
    'SOLID_EXT_JOB_LOCAL_ENABLED',
    'SOLID_EXT_JOB_LOCAL_CLUSTER_SYNC_ENABLED',
  ]);
  assert.deepEqual(jobSpec.server.mavenModules, ['ateng-solid-ext-job-local']);
  assert.deepEqual(
    jobSpec.server.hostDependencies.map(d => d.pomRelPath),
    ['ateng-solid-bootstrap/pom.xml', 'ateng-solid-cloud/ateng-solid-cloud-system/pom.xml'],
  );
  assert.equal(jobSpec.server.extraPaths.length, 5);
  assert.deepEqual(jobSpec.server.classSuffixes, ['ExtJobLocalProperties', 'LocalJobHandler']);
  assert.equal(jobSpec.server.yamlMarkerBlocks.length, 14);
  assert.deepEqual(jobSpec.server.gatewayRouteIds, ['solid-ext-job-local']);
  assert.deepEqual(jobSpec.server.gatewayExcludePaths, []);
  assert.deepEqual(jobSpec.server.securityExcludePaths, []);
  assert.deepEqual(jobSpec.adminWeb.moduleDirs, ['src/modules/ext-job-local']);
  assert.deepEqual(jobSpec.adminWeb.extraPaths, ['tests/extensions/extJobLocalViews.spec.ts']);
  assert.deepEqual(jobSpec.adminWebVben.moduleDirs, ['apps/web-solid/src/modules/ext-job-local']);
  assert.deepEqual(jobSpec.adminWebVben.extraPaths, []);
  assert.deepEqual(jobSpec.adminWebVben.cspellWords, []);
  assert.deepEqual(jobSpec.compose.markerIds, ['JOB_LOCAL_COMPOSE']);
  assert.deepEqual(jobSpec.compose.envVars, [
    'SOLID_EXT_JOB_LOCAL_ENABLED',
    'SOLID_EXT_JOB_LOCAL_LOG_RETENTION_DAYS',
    'SOLID_EXT_JOB_LOCAL_CLUSTER_SYNC_ENABLED',
    'SOLID_EXT_JOB_LOCAL_DEMO_HANDLER_ENABLED',
  ]);
  assert.deepEqual(jobSpec.compose.envDefaults, {
    SOLID_EXT_JOB_LOCAL_LOG_RETENTION_DAYS: '30',
    SOLID_EXT_JOB_LOCAL_DEMO_HANDLER_ENABLED: 'false',
  });

  const buildEnv = (mode, extensions) => {
    const { valid, errors, config } = validateAndNormalizeInput({
      mode,
      topology: 'polyrepo',
      serverMode: 'both',
      adminWebVariant: 'both',
      extensions,
      projectSlug: 'acme-erp',
      javaPackage: mode === 'full' ? 'com.acme.erp' : '',
      brandShortName: 'Acme ERP',
      appTitle: '星辰后台',
    });
    assert.equal(valid, true, errors.join('; '));
    return renderRootDeployEnvExample(deriveIdentity(config));
  };

  const fullAllEnv = buildEnv('full', 'all');
  assert.match(fullAllEnv, /^ACME_ERP_EXT_JOB_LOCAL_ENABLED=true$/m);
  assert.match(fullAllEnv, /^ACME_ERP_EXT_JOB_LOCAL_LOG_RETENTION_DAYS=30$/m);
  assert.match(fullAllEnv, /^ACME_ERP_EXT_JOB_LOCAL_CLUSTER_SYNC_ENABLED=true$/m);
  assert.match(fullAllEnv, /^ACME_ERP_EXT_JOB_LOCAL_DEMO_HANDLER_ENABLED=false$/m);
  assert.equal(fullAllEnv.includes('SOLID_EXT_JOB_LOCAL'), false);

  const fullJobOnlyEnv = buildEnv('full', 'job-local');
  assert.match(fullJobOnlyEnv, /^ACME_ERP_EXT_JOB_LOCAL_ENABLED=true$/m);
  assert.match(fullJobOnlyEnv, /^ACME_ERP_EXT_JOB_LOCAL_LOG_RETENTION_DAYS=30$/m);
  assert.match(fullJobOnlyEnv, /^ACME_ERP_EXT_JOB_LOCAL_CLUSTER_SYNC_ENABLED=true$/m);
  assert.match(fullJobOnlyEnv, /^ACME_ERP_EXT_JOB_LOCAL_DEMO_HANDLER_ENABLED=false$/m);
  assert.equal(fullJobOnlyEnv.includes('EXT_FILE'), false);
  assert.equal(fullJobOnlyEnv.includes('EXT_NOTICE'), false);
  assert.equal(fullJobOnlyEnv.includes('EXT_OPENAPI'), false);
  assert.equal(fullJobOnlyEnv.includes('EXT_AUTH_OTP'), false);
  assert.equal(fullJobOnlyEnv.includes('EXT_AUTH_SOCIAL'), false);
  assert.equal(fullJobOnlyEnv.includes('SOCIAL_BOOT'), false);
  assert.equal(fullJobOnlyEnv.includes('EXT_AUTH_MFA'), false);
  assert.equal(fullJobOnlyEnv.includes('EXT_OPEN_PLATFORM'), false);

  const brandJobEnv = buildEnv('brand', 'job-local');
  assert.match(brandJobEnv, /^SOLID_EXT_FILE_ENABLED=false$/m);
  assert.match(brandJobEnv, /^SOLID_EXT_NOTICE_ENABLED=false$/m);
  assert.match(brandJobEnv, /^SOLID_EXT_OPENAPI_ENABLED=false$/m);
  assert.match(brandJobEnv, /^SOLID_EXT_AUTH_OTP_ENABLED=false$/m);
  assert.match(brandJobEnv, /^SOLID_EXT_JOB_LOCAL_ENABLED=true$/m);
  assert.match(brandJobEnv, /^SOLID_EXT_JOB_LOCAL_LOG_RETENTION_DAYS=30$/m);
  assert.match(brandJobEnv, /^SOLID_EXT_JOB_LOCAL_CLUSTER_SYNC_ENABLED=true$/m);
  assert.match(brandJobEnv, /^SOLID_EXT_JOB_LOCAL_DEMO_HANDLER_ENABLED=false$/m);
  assert.match(brandJobEnv, /^SOLID_EXT_AUTH_SOCIAL_ENABLED=false$/m);
  assert.match(brandJobEnv, /^SOLID_SOCIAL_BOOT_ENABLED=false$/m);
  assert.match(brandJobEnv, /^SOLID_EXT_AUTH_MFA_ENABLED=false$/m);
  assert.match(brandJobEnv, /^SOLID_EXT_AUTH_MFA_ENFORCE_POLICY=OPTIONAL$/m);
  assert.match(brandJobEnv, /^SOLID_EXT_AUTH_MFA_ISSUER=Acme ERP$/m);
  assert.match(brandJobEnv, /^SOLID_EXT_OPEN_PLATFORM_ENABLED=false$/m);
  assert.match(brandJobEnv, /^SOLID_EXT_OPEN_PLATFORM_LOG_RETENTION_DAYS=30$/m);
  assert.match(brandJobEnv, /^SOLID_EXT_OPEN_PLATFORM_DEFAULT_RL_PER_MIN=600$/m);

  const brandNoneEnv = buildEnv('brand', 'none');
  assert.match(brandNoneEnv, /^SOLID_EXT_JOB_LOCAL_ENABLED=false$/m);
  assert.match(brandNoneEnv, /^SOLID_EXT_JOB_LOCAL_LOG_RETENTION_DAYS=30$/m);
  assert.match(brandNoneEnv, /^SOLID_EXT_JOB_LOCAL_CLUSTER_SYNC_ENABLED=false$/m);
  assert.match(brandNoneEnv, /^SOLID_EXT_JOB_LOCAL_DEMO_HANDLER_ENABLED=false$/m);
  assert.match(brandNoneEnv, /^SOLID_EXT_AUTH_SOCIAL_ENABLED=false$/m);
  assert.match(brandNoneEnv, /^SOLID_SOCIAL_BOOT_ENABLED=false$/m);
  assert.match(brandNoneEnv, /^SOLID_EXT_AUTH_MFA_ENABLED=false$/m);
  assert.match(brandNoneEnv, /^SOLID_EXT_AUTH_MFA_ENFORCE_POLICY=OPTIONAL$/m);
  assert.match(brandNoneEnv, /^SOLID_EXT_AUTH_MFA_ISSUER=Acme ERP$/m);
  assert.match(brandNoneEnv, /^SOLID_EXT_OPEN_PLATFORM_ENABLED=false$/m);
  assert.match(brandNoneEnv, /^SOLID_EXT_OPEN_PLATFORM_LOG_RETENTION_DAYS=30$/m);
  assert.match(brandNoneEnv, /^SOLID_EXT_OPEN_PLATFORM_DEFAULT_RL_PER_MIN=600$/m);
});

test('REAL-EXT-10: real workspace prunes job-local cleanly on --extensions file,notice,openapi,auth-otp, keeps only job-local on --extensions job-local, and switches brand toggles safely', async () => {
  const realRoot = path.resolve(import.meta.dirname, '..', '..', '..');
  if (!fs.existsSync(path.join(realRoot, 'ateng-solid-server', 'ateng-solid-ext-job-local'))) {
    return;
  }

  const dirNoJobLocal = makeTempDir('solid-real-ext-no-job-');
  const dirJobLocalOnly = makeTempDir('solid-real-ext-job-only-');
  const dirBrandJobLocal = makeTempDir('solid-real-brand-job-');
  try {
    copyRealWorkspaceWithoutHeavyDirs(realRoot, dirNoJobLocal);
    copyRealWorkspaceWithoutHeavyDirs(realRoot, dirJobLocalOnly);
    copyRealWorkspaceWithoutHeavyDirs(realRoot, dirBrandJobLocal);

    const prevCwd = process.cwd();
    let resNoJobLocal;
    let resJobLocalOnly;
    let resBrandJobLocal;
    try {
      process.chdir(dirNoJobLocal);
      resNoJobLocal = await runCli(commonCliArgs(['--extensions', 'file,notice,openapi,auth-otp', '--allow-prerelease']));
      process.chdir(dirJobLocalOnly);
      resJobLocalOnly = await runCli(commonCliArgs(['--extensions', 'job-local', '--allow-prerelease']));
      process.chdir(dirBrandJobLocal);
      resBrandJobLocal = await runCli([
        '--mode',
        'brand',
        '--slug',
        'acme-erp',
        '--brand',
        'Acme ERP',
        '--title',
        '星辰后台',
        '--server-mode',
        'both',
        '--admin-web',
        'both',
        '--extensions',
        'job-local',
        '--allow-prerelease',
        '--force',
        '--no-verify',
        '--json',
      ]);
    } finally {
      process.chdir(prevCwd);
    }

    // 1. 组合 1：--extensions file,notice,openapi,auth-otp 物理净除全部 job-local 资产与引用
    assert.equal(resNoJobLocal.exitCode, 0);
    assert.equal(resNoJobLocal.report.guardReport.foundationIntegrityOk, true);
    assert.deepEqual(resNoJobLocal.report.guardReport.residualHits, []);

    const noJobSrv = path.join(dirNoJobLocal, 'acme-erp-server');
    assert.equal(fs.existsSync(path.join(noJobSrv, 'ateng-solid-ext-job-local')), false);
    assert.equal(fs.existsSync(path.join(noJobSrv, 'acme-erp-ext-job-local')), false);
    assert.equal(fs.existsSync(path.join(dirNoJobLocal, 'acme-erp-admin-web', 'src', 'modules', 'ext-job-local')), false);
    assert.equal(
      fs.existsSync(path.join(dirNoJobLocal, 'acme-erp-admin-web', 'tests', 'extensions', 'extJobLocalViews.spec.ts')),
      false,
    );
    assert.equal(
      fs.existsSync(
        path.join(dirNoJobLocal, 'acme-erp-admin-web-vben', 'apps', 'web-admin', 'src', 'modules', 'ext-job-local'),
      ),
      false,
    );

    for (const removedTestRel of [
      'acme-erp-bootstrap/src/test/java/com/acme/erp/ExtJobLocalLifecycleAndApiIntegrationTest.java',
      'acme-erp-cloud/acme-erp-cloud-system/src/test/java/com/acme/erp/cloud/system/CloudSystemExtJobLocalAssemblyIntegrationTest.java',
      'acme-erp-cloud/acme-erp-cloud-system/src/test/java/com/acme/erp/cloud/system/CloudSystemExtJobLocalEnabledIntegrationTest.java',
      'acme-erp-cloud/acme-erp-cloud-gateway/src/test/java/com/acme/erp/cloud/gateway/CloudGatewayExtJobLocalContractTest.java',
      'acme-erp-cloud/acme-erp-cloud-gateway/src/test/java/com/acme/erp/cloud/gateway/CloudGatewayExtJobLocalRouteIntegrationTest.java',
    ]) {
      assert.equal(fs.existsSync(path.join(noJobSrv, removedTestRel)), false);
    }

    for (const pomRel of ['pom.xml', 'acme-erp-bootstrap/pom.xml', 'acme-erp-cloud/acme-erp-cloud-system/pom.xml']) {
      const pomContent = fs.readFileSync(path.join(noJobSrv, pomRel), 'utf8');
      assert.equal(pomContent.includes('ext-job-local'), false);
      assert.equal(pomContent.includes('EXT:JOB_LOCAL_DEP'), false);
    }

    for (const yamlRel of [
      'acme-erp-bootstrap/src/main/resources/application.yml',
      'acme-erp-bootstrap/src/main/resources/application-dev.yml',
      'acme-erp-bootstrap/src/main/resources/application-test.yml',
      'acme-erp-bootstrap/src/main/resources/application-prod.yml',
      'acme-erp-bootstrap/src/main/resources/application-local.example.yml',
      'acme-erp-cloud/acme-erp-cloud-system/src/main/resources/application.yml',
      'acme-erp-cloud/acme-erp-cloud-system/src/main/resources/application-dev.yml',
      'acme-erp-cloud/acme-erp-cloud-system/src/main/resources/application-test.yml',
      'acme-erp-cloud/acme-erp-cloud-system/src/main/resources/application-prod.yml',
      'acme-erp-cloud/acme-erp-cloud-system/src/main/resources/application-local.example.yml',
      'acme-erp-cloud/acme-erp-cloud-gateway/src/main/resources/application.yml',
      'acme-erp-cloud/application-cloud-local.example.yml',
      'deploy/nacos/acme-erp-cloud-system.yaml',
      'deploy/nacos/acme-erp-cloud-gateway.yaml',
    ]) {
      const yamlContent = fs.readFileSync(path.join(noJobSrv, yamlRel), 'utf8');
      assert.equal(yamlContent.includes('EXT:JOB_LOCAL_CFG'), false);
      assert.equal(yamlContent.includes('job-local:'), false);
      assert.equal(yamlContent.includes('cluster-sync:'), false);
      assert.equal(yamlContent.includes('/admin/ext/job-local'), false);
    }

    const noJobRoutesJson = fs.readFileSync(path.join(noJobSrv, 'deploy', 'nacos', 'gateway-routes.json'), 'utf8');
    assert.equal(noJobRoutesJson.includes('ext-job-local'), false);

    const noJobRootEnv = fs.readFileSync(path.join(dirNoJobLocal, 'deploy', 'compose', '.env.example'), 'utf8');
    const noJobSrvEnv = fs.readFileSync(path.join(noJobSrv, 'deploy', 'compose', '.env.example'), 'utf8');
    assert.equal(noJobRootEnv.includes('EXT_JOB_LOCAL'), false);
    assert.equal(noJobRootEnv.includes('EXT:JOB_LOCAL_COMPOSE'), false);
    assert.equal(noJobSrvEnv.includes('EXT_JOB_LOCAL'), false);
    assert.equal(noJobSrvEnv.includes('EXT:JOB_LOCAL_COMPOSE'), false);

    // 2. 组合 2：--extensions job-local 仅保留 job-local 并彻底裁剪其余 4 个扩展
    assert.equal(resJobLocalOnly.exitCode, 0);
    assert.equal(resJobLocalOnly.report.guardReport.foundationIntegrityOk, true);
    assert.deepEqual(resJobLocalOnly.report.guardReport.residualHits, []);

    const jobOnlySrv = path.join(dirJobLocalOnly, 'acme-erp-server');
    assert.equal(fs.existsSync(path.join(jobOnlySrv, 'acme-erp-ext-job-local')), true);
    assert.equal(
      fs.existsSync(
        path.join(
          jobOnlySrv,
          'acme-erp-ext-job-local',
          'src',
          'main',
          'java',
          'com',
          'acme',
          'erp',
          'ext',
          'job',
          'local',
          'properties',
          'AcmeErpExtJobLocalProperties.java',
        ),
      ),
      true,
    );
    assert.equal(
      fs.existsSync(
        path.join(
          jobOnlySrv,
          'acme-erp-ext-job-local',
          'src',
          'main',
          'java',
          'com',
          'acme',
          'erp',
          'ext',
          'job',
          'local',
          'spi',
          'AcmeErpLocalJobHandler.java',
        ),
      ),
      true,
    );
    const jobOnlyFactories = fs.readFileSync(
      path.join(jobOnlySrv, 'acme-erp-ext-job-local', 'src', 'main', 'resources', 'META-INF', 'spring.factories'),
      'utf8',
    );
    assert.match(jobOnlyFactories, /com\.acme\.erp\.ext\.job\.local\.env\.ExtJobLocalEnvironmentPostProcessor/);

    assert.equal(fs.existsSync(path.join(jobOnlySrv, 'acme-erp-ext-file')), false);
    assert.equal(fs.existsSync(path.join(jobOnlySrv, 'acme-erp-ext-notice')), false);
    assert.equal(fs.existsSync(path.join(jobOnlySrv, 'acme-erp-ext-openapi')), false);
    assert.equal(fs.existsSync(path.join(jobOnlySrv, 'acme-erp-ext-auth-otp')), false);
    assert.equal(fs.existsSync(path.join(jobOnlySrv, 'acme-erp-ext-auth-social-api')), false);
    assert.equal(fs.existsSync(path.join(jobOnlySrv, 'acme-erp-ext-auth-social-auth')), false);
    assert.equal(fs.existsSync(path.join(jobOnlySrv, 'acme-erp-ext-auth-social-storage')), false);
    assert.equal(fs.existsSync(path.join(jobOnlySrv, 'acme-erp-ext-auth-mfa-api')), false);
    assert.equal(fs.existsSync(path.join(jobOnlySrv, 'acme-erp-ext-auth-mfa-auth')), false);
    assert.equal(fs.existsSync(path.join(jobOnlySrv, 'acme-erp-ext-auth-mfa-storage')), false);
    assert.equal(fs.existsSync(path.join(jobOnlySrv, 'acme-erp-ext-open-platform')), false);

    assert.equal(fs.existsSync(path.join(dirJobLocalOnly, 'acme-erp-admin-web', 'src', 'modules', 'ext-job-local')), true);
    assert.equal(
      fs.existsSync(path.join(dirJobLocalOnly, 'acme-erp-admin-web', 'tests', 'extensions', 'extJobLocalViews.spec.ts')),
      true,
    );
    assert.equal(
      fs.existsSync(
        path.join(dirJobLocalOnly, 'acme-erp-admin-web-vben', 'apps', 'web-admin', 'src', 'modules', 'ext-job-local'),
      ),
      true,
    );
    assert.equal(fs.existsSync(path.join(dirJobLocalOnly, 'acme-erp-admin-web', 'src', 'modules', 'ext-file')), false);
    assert.equal(fs.existsSync(path.join(dirJobLocalOnly, 'acme-erp-admin-web', 'src', 'modules', 'ext-notice')), false);
    assert.equal(fs.existsSync(path.join(dirJobLocalOnly, 'acme-erp-admin-web', 'src', 'modules', 'ext-openapi')), false);
    assert.equal(fs.existsSync(path.join(dirJobLocalOnly, 'acme-erp-admin-web', 'src', 'modules', 'ext-auth-otp')), false);
    assert.equal(fs.existsSync(path.join(dirJobLocalOnly, 'acme-erp-admin-web', 'src', 'modules', 'ext-auth-social')), false);
    assert.equal(fs.existsSync(path.join(dirJobLocalOnly, 'acme-erp-admin-web', 'src', 'modules', 'ext-auth-mfa')), false);
    assert.equal(
      fs.existsSync(path.join(dirJobLocalOnly, 'acme-erp-admin-web', 'src', 'modules', 'ext-open-platform')),
      false,
    );

    const jobOnlyRoutes = JSON.parse(
      fs.readFileSync(path.join(jobOnlySrv, 'deploy', 'nacos', 'gateway-routes.json'), 'utf8'),
    );
    assert.equal(jobOnlyRoutes.some(r => r.id === 'acme-erp-ext-job-local'), true);
    assert.equal(jobOnlyRoutes.some(r => String(r.id).includes('ext-file')), false);
    assert.equal(jobOnlyRoutes.some(r => String(r.id).includes('ext-notice')), false);
    assert.equal(jobOnlyRoutes.some(r => String(r.id).includes('ext-auth-otp')), false);
    assert.equal(jobOnlyRoutes.some(r => String(r.id).includes('ext-auth-social')), false);
    assert.equal(jobOnlyRoutes.some(r => String(r.id).includes('ext-auth-mfa')), false);
    assert.equal(jobOnlyRoutes.some(r => String(r.id).includes('ext-open-platform')), false);

    const jobOnlyRootEnv = fs.readFileSync(path.join(dirJobLocalOnly, 'deploy', 'compose', '.env.example'), 'utf8');
    assert.match(jobOnlyRootEnv, /^ACME_ERP_EXT_JOB_LOCAL_ENABLED=true$/m);
    assert.match(jobOnlyRootEnv, /^ACME_ERP_EXT_JOB_LOCAL_LOG_RETENTION_DAYS=30$/m);
    assert.match(jobOnlyRootEnv, /^ACME_ERP_EXT_JOB_LOCAL_CLUSTER_SYNC_ENABLED=true$/m);
    assert.match(jobOnlyRootEnv, /^ACME_ERP_EXT_JOB_LOCAL_DEMO_HANDLER_ENABLED=false$/m);
    assert.equal(jobOnlyRootEnv.includes('EXT_FILE'), false);
    assert.equal(jobOnlyRootEnv.includes('EXT_NOTICE'), false);
    assert.equal(jobOnlyRootEnv.includes('EXT_OPENAPI'), false);
    assert.equal(jobOnlyRootEnv.includes('EXT_AUTH_OTP'), false);
    assert.equal(jobOnlyRootEnv.includes('EXT_AUTH_SOCIAL'), false);
    assert.equal(jobOnlyRootEnv.includes('EXT_AUTH_MFA'), false);
    assert.equal(jobOnlyRootEnv.includes('EXT_OPEN_PLATFORM'), false);

    // 3. 组合 3：--mode brand --extensions job-local 精确切换开关并保持日志保留与 demo-handler 安全默认
    assert.equal(resBrandJobLocal.exitCode, 0);
    assert.equal(resBrandJobLocal.report.guardReport.foundationIntegrityOk, true);
    assert.deepEqual(resBrandJobLocal.report.guardReport.residualHits, []);

    const brandJobSrv = path.join(dirBrandJobLocal, 'ateng-solid-server');
    for (const ymlRel of [
      'ateng-solid-bootstrap/src/main/resources/application.yml',
      'ateng-solid-cloud/ateng-solid-cloud-system/src/main/resources/application.yml',
      'deploy/nacos/ateng-solid-cloud-system.yaml',
    ]) {
      const ymlText = fs.readFileSync(path.join(brandJobSrv, ymlRel), 'utf8');
      assert.match(ymlText, /job-local:\s*\r?\n\s*enabled:\s*\$\{SOLID_EXT_JOB_LOCAL_ENABLED:true\}/);
      assert.match(ymlText, /cluster-sync:\s*\r?\n\s*enabled:\s*\$\{SOLID_EXT_JOB_LOCAL_CLUSTER_SYNC_ENABLED:true\}/);
      assert.match(ymlText, /log-retention-days:\s*\$\{SOLID_EXT_JOB_LOCAL_LOG_RETENTION_DAYS:30\}/);
      assert.match(ymlText, /demo-handler-enabled:\s*\$\{SOLID_EXT_JOB_LOCAL_DEMO_HANDLER_ENABLED:false\}/);
    }

    for (const prodRel of [
      'ateng-solid-bootstrap/src/main/resources/application-prod.yml',
      'ateng-solid-cloud/ateng-solid-cloud-system/src/main/resources/application-prod.yml',
    ]) {
      const prodText = fs.readFileSync(path.join(brandJobSrv, prodRel), 'utf8');
      assert.match(prodText, /demo-handler-enabled:\s*\$\{SOLID_EXT_JOB_LOCAL_DEMO_HANDLER_ENABLED:false\}/);
    }

    for (const devRel of [
      'ateng-solid-bootstrap/src/main/resources/application-dev.yml',
      'ateng-solid-cloud/ateng-solid-cloud-system/src/main/resources/application-dev.yml',
    ]) {
      const devText = fs.readFileSync(path.join(brandJobSrv, devRel), 'utf8');
      assert.match(devText, /demo-handler-enabled:\s*\$\{SOLID_EXT_JOB_LOCAL_DEMO_HANDLER_ENABLED:true\}/);
    }

    const brandBootBaseYml = fs.readFileSync(
      path.join(brandJobSrv, 'ateng-solid-bootstrap/src/main/resources/application.yml'),
      'utf8',
    );
    assert.match(brandBootBaseYml, /file:\s*\r?\n\s*enabled:\s*\$\{SOLID_EXT_FILE_ENABLED:false\}/);
    assert.match(brandBootBaseYml, /notice:\s*\r?\n\s*enabled:\s*\$\{SOLID_EXT_NOTICE_ENABLED:false\}/);
    assert.match(brandBootBaseYml, /openapi:\s*\r?\n\s*enabled:\s*\$\{SOLID_EXT_OPENAPI_ENABLED:false\}/);
    assert.match(brandBootBaseYml, /auth-otp:\s*\r?\n\s*enabled:\s*\$\{SOLID_EXT_AUTH_OTP_ENABLED:false\}/);

    for (const envPath of [
      path.join(dirBrandJobLocal, 'deploy', 'compose', '.env.example'),
      path.join(brandJobSrv, 'deploy', 'compose', '.env.example'),
    ]) {
      const envContent = fs.readFileSync(envPath, 'utf8');
      assert.match(envContent, /^SOLID_EXT_JOB_LOCAL_ENABLED=true$/m);
      assert.match(envContent, /^SOLID_EXT_JOB_LOCAL_LOG_RETENTION_DAYS=30$/m);
      assert.match(envContent, /^SOLID_EXT_JOB_LOCAL_CLUSTER_SYNC_ENABLED=true$/m);
      assert.match(envContent, /^SOLID_EXT_JOB_LOCAL_DEMO_HANDLER_ENABLED=false$/m);
      assert.match(envContent, /^SOLID_EXT_FILE_ENABLED=false$/m);
      assert.match(envContent, /^SOLID_EXT_NOTICE_ENABLED=false$/m);
      assert.match(envContent, /^SOLID_EXT_OPENAPI_ENABLED=false$/m);
      assert.match(envContent, /^SOLID_EXT_AUTH_OTP_ENABLED=false$/m);
      assert.match(envContent, /^SOLID_EXT_AUTH_SOCIAL_ENABLED=false$/m);
      assert.match(envContent, /^SOLID_SOCIAL_BOOT_ENABLED=false$/m);
      assert.match(envContent, /^SOLID_EXT_AUTH_MFA_ENABLED=false$/m);
      assert.match(envContent, /^SOLID_EXT_AUTH_MFA_ENFORCE_POLICY=OPTIONAL$/m);
      assert.match(envContent, /^SOLID_EXT_AUTH_MFA_ISSUER=Acme ERP$/m);
      assert.match(envContent, /^SOLID_EXT_OPEN_PLATFORM_ENABLED=false$/m);
      assert.match(envContent, /^SOLID_EXT_OPEN_PLATFORM_LOG_RETENTION_DAYS=30$/m);
      assert.match(envContent, /^SOLID_EXT_OPEN_PLATFORM_DEFAULT_RL_PER_MIN=600$/m);
    }
  } finally {
    fs.rmSync(dirNoJobLocal, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    fs.rmSync(dirJobLocalOnly, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    fs.rmSync(dirBrandJobLocal, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  }
});

test('REAL-EXT-11: OFFICIAL_EXTENSIONS registers auth-social completely and renders safe compose env defaults', () => {
  const socialSpec = OFFICIAL_EXTENSIONS.find(spec => spec.id === 'auth-social');
  assert.ok(socialSpec);
  assert.deepEqual(socialSpec.requiresExtensions, []);
  assert.equal(socialSpec.requiresServer, true);
  assert.equal(socialSpec.skipProdFiles, false);
  assert.deepEqual(socialSpec.anchorsExclusionMarkerIds, ['AUTH_SOCIAL_DEP', 'AUTH_SOCIAL_CFG', 'AUTH_SOCIAL_COMPOSE']);
  assert.equal(socialSpec.anchorsExclusionPatterns.length, 2);
  assert.deepEqual(socialSpec.runtimeToggleConfigKeys, ['ateng.solid.ext.auth-social.enabled', 'ateng.boot.social.enabled']);
  assert.deepEqual(socialSpec.runtimeToggleEnvVars, ['SOLID_EXT_AUTH_SOCIAL_ENABLED', 'SOLID_SOCIAL_BOOT_ENABLED']);
  assert.deepEqual(socialSpec.server.mavenModules, [
    'ateng-solid-ext-auth-social-api',
    'ateng-solid-ext-auth-social-auth',
    'ateng-solid-ext-auth-social-storage',
  ]);
  assert.equal(socialSpec.server.hostDependencies.length, 4);
  assert.equal(socialSpec.server.extraPaths.length, 8);
  assert.deepEqual(socialSpec.server.classSuffixes, ['ExtAuthSocialProperties', 'SocialAppConfigProvider']);
  assert.equal(socialSpec.server.yamlMarkerBlocks.length, 11);
  assert.deepEqual(socialSpec.server.gatewayRouteIds, ['solid-ext-auth-social-bindings', 'solid-ext-auth-social']);
  assert.deepEqual(socialSpec.server.gatewayExcludePaths, ['/admin/ext/auth-social/authorize', '/admin/ext/auth-social/callback']);
  assert.deepEqual(socialSpec.server.securityExcludePaths, ['/admin/ext/auth-social/authorize', '/admin/ext/auth-social/callback']);
  assert.deepEqual(socialSpec.adminWeb.moduleDirs, ['src/modules/ext-auth-social']);
  assert.deepEqual(socialSpec.adminWeb.extraPaths, ['tests/extensions/extAuthSocialViews.spec.ts']);
  assert.deepEqual(socialSpec.adminWebVben.moduleDirs, ['apps/web-solid/src/modules/ext-auth-social']);
  assert.deepEqual(socialSpec.adminWebVben.cspellWords, ['dingtalk', 'feishu', 'gitee', 'oidc', 'wecom']);
  assert.equal(socialSpec.e2e.extraPaths.length, 6);
  assert.deepEqual(socialSpec.compose.markerIds, ['AUTH_SOCIAL_COMPOSE']);
  assert.equal(socialSpec.compose.envVars.length, 20);
  assert.equal(Object.keys(socialSpec.compose.envDefaults).length, 18);

  const buildEnv = (mode, extensions) => {
    const { valid, errors, config } = validateAndNormalizeInput({
      mode,
      topology: 'polyrepo',
      serverMode: 'both',
      adminWebVariant: 'both',
      extensions,
      projectSlug: 'acme-erp',
      javaPackage: mode === 'full' ? 'com.acme.erp' : '',
      brandShortName: 'Acme ERP',
      appTitle: '星辰后台',
    });
    assert.equal(valid, true, errors.join('; '));
    return renderRootDeployEnvExample(deriveIdentity(config));
  };

  const fullAllEnv = buildEnv('full', 'all');
  assert.match(fullAllEnv, /^ACME_ERP_EXT_AUTH_SOCIAL_ENABLED=true$/m);
  assert.match(fullAllEnv, /^ACME_ERP_SOCIAL_BOOT_ENABLED=true$/m);
  assert.match(fullAllEnv, /^ACME_ERP_EXT_AUTH_SOCIAL_ALLOWED_REDIRECT_ORIGINS=$/m);
  assert.match(fullAllEnv, /^ACME_ERP_SOCIAL_GITHUB_CLIENT_ID=YOUR_SOCIAL_GITHUB_CLIENT_ID$/m);
  assert.match(fullAllEnv, /^ACME_ERP_SOCIAL_WECOM_CORP_ID=YOUR_SOCIAL_WECOM_CORP_ID$/m);
  assert.match(fullAllEnv, /^ACME_ERP_SOCIAL_DINGTALK_CLIENT_ID=YOUR_SOCIAL_DINGTALK_CLIENT_ID$/m);
  assert.match(fullAllEnv, /^ACME_ERP_SOCIAL_FEISHU_CLIENT_ID=YOUR_SOCIAL_FEISHU_CLIENT_ID$/m);
  assert.match(fullAllEnv, /^ACME_ERP_SOCIAL_WECHAT_OPEN_CLIENT_ID=YOUR_SOCIAL_WECHAT_OPEN_CLIENT_ID$/m);
  assert.match(fullAllEnv, /^ACME_ERP_SOCIAL_OIDC_CLIENT_SECRET=YOUR_SOCIAL_OIDC_CLIENT_SECRET$/m);
  assert.equal(fullAllEnv.includes('SOLID_EXT_AUTH_SOCIAL'), false);
  assert.equal(fullAllEnv.includes('SOLID_SOCIAL_'), false);

  const fullSocialOnlyEnv = buildEnv('full', 'auth-social');
  assert.match(fullSocialOnlyEnv, /^ACME_ERP_EXT_AUTH_SOCIAL_ENABLED=true$/m);
  assert.match(fullSocialOnlyEnv, /^ACME_ERP_SOCIAL_BOOT_ENABLED=true$/m);
  assert.match(fullSocialOnlyEnv, /^ACME_ERP_SOCIAL_GITEE_CLIENT_ID=YOUR_SOCIAL_GITEE_CLIENT_ID$/m);
  assert.match(fullSocialOnlyEnv, /^ACME_ERP_SOCIAL_DINGTALK_CLIENT_ID=YOUR_SOCIAL_DINGTALK_CLIENT_ID$/m);
  assert.match(fullSocialOnlyEnv, /^ACME_ERP_SOCIAL_FEISHU_CLIENT_ID=YOUR_SOCIAL_FEISHU_CLIENT_ID$/m);
  assert.match(fullSocialOnlyEnv, /^ACME_ERP_SOCIAL_WECHAT_OPEN_CLIENT_ID=YOUR_SOCIAL_WECHAT_OPEN_CLIENT_ID$/m);
  assert.equal(fullSocialOnlyEnv.includes('EXT_FILE'), false);
  assert.equal(fullSocialOnlyEnv.includes('EXT_NOTICE'), false);
  assert.equal(fullSocialOnlyEnv.includes('EXT_OPENAPI'), false);
  assert.equal(fullSocialOnlyEnv.includes('EXT_AUTH_OTP'), false);
  assert.equal(fullSocialOnlyEnv.includes('EXT_JOB_LOCAL'), false);
  assert.equal(fullSocialOnlyEnv.includes('EXT_AUTH_MFA'), false);
  assert.equal(fullSocialOnlyEnv.includes('EXT_OPEN_PLATFORM'), false);

  const brandSocialEnv = buildEnv('brand', 'auth-social');
  assert.match(brandSocialEnv, /^SOLID_EXT_FILE_ENABLED=false$/m);
  assert.match(brandSocialEnv, /^SOLID_EXT_NOTICE_ENABLED=false$/m);
  assert.match(brandSocialEnv, /^SOLID_EXT_OPENAPI_ENABLED=false$/m);
  assert.match(brandSocialEnv, /^SOLID_EXT_AUTH_OTP_ENABLED=false$/m);
  assert.match(brandSocialEnv, /^SOLID_EXT_JOB_LOCAL_ENABLED=false$/m);
  assert.match(brandSocialEnv, /^SOLID_EXT_AUTH_SOCIAL_ENABLED=true$/m);
  assert.match(brandSocialEnv, /^SOLID_SOCIAL_BOOT_ENABLED=true$/m);
  assert.match(brandSocialEnv, /^SOLID_SOCIAL_GITHUB_CLIENT_SECRET=YOUR_SOCIAL_GITHUB_CLIENT_SECRET$/m);
  assert.match(brandSocialEnv, /^SOLID_EXT_AUTH_MFA_ENABLED=false$/m);
  assert.match(brandSocialEnv, /^SOLID_EXT_AUTH_MFA_ENFORCE_POLICY=OPTIONAL$/m);
  assert.match(brandSocialEnv, /^SOLID_EXT_AUTH_MFA_ISSUER=Acme ERP$/m);
  assert.match(brandSocialEnv, /^SOLID_EXT_OPEN_PLATFORM_ENABLED=false$/m);
  assert.match(brandSocialEnv, /^SOLID_EXT_OPEN_PLATFORM_LOG_RETENTION_DAYS=30$/m);
  assert.match(brandSocialEnv, /^SOLID_EXT_OPEN_PLATFORM_DEFAULT_RL_PER_MIN=600$/m);

  const brandNoneEnv = buildEnv('brand', 'none');
  assert.match(brandNoneEnv, /^SOLID_EXT_AUTH_SOCIAL_ENABLED=false$/m);
  assert.match(brandNoneEnv, /^SOLID_SOCIAL_BOOT_ENABLED=false$/m);
  assert.match(brandNoneEnv, /^SOLID_EXT_AUTH_MFA_ENABLED=false$/m);
  assert.match(brandNoneEnv, /^SOLID_EXT_AUTH_MFA_ENFORCE_POLICY=OPTIONAL$/m);
  assert.match(brandNoneEnv, /^SOLID_EXT_AUTH_MFA_ISSUER=Acme ERP$/m);
  assert.match(brandNoneEnv, /^SOLID_EXT_OPEN_PLATFORM_ENABLED=false$/m);
  assert.match(brandNoneEnv, /^SOLID_EXT_OPEN_PLATFORM_LOG_RETENTION_DAYS=30$/m);
  assert.match(brandNoneEnv, /^SOLID_EXT_OPEN_PLATFORM_DEFAULT_RL_PER_MIN=600$/m);
});

test('REAL-EXT-12: real workspace prunes auth-social and synthetic e2e paths cleanly, keeps UserDeletedEvent, and supports auth-social-only and brand modes', async () => {
  const realRoot = path.resolve(import.meta.dirname, '..', '..', '..');
  if (!fs.existsSync(path.join(realRoot, 'ateng-solid-server', 'ateng-solid-ext-auth-social-api'))) {
    return;
  }

  const dirNoAuthSocial = makeTempDir('solid-real-ext-no-social-');
  const dirAuthSocialOnly = makeTempDir('solid-real-ext-social-only-');
  const dirBrandAuthSocial = makeTempDir('solid-real-brand-social-');
  try {
    copyRealWorkspaceWithoutHeavyDirs(realRoot, dirNoAuthSocial);
    copyRealWorkspaceWithoutHeavyDirs(realRoot, dirAuthSocialOnly);
    copyRealWorkspaceWithoutHeavyDirs(realRoot, dirBrandAuthSocial);

    // 为裁剪黑盒用例预置 T6 预留路径占位，验证 customize.sh --mode full --keep-e2e 可精准删除 auth-social 专属 E2E 文件
    for (const rel of [
      'e2e/src/mocks/oidc-mock-idp.ts',
      'e2e/src/clients/ext-auth-social-api-client.ts',
      'e2e/src/core/ext-auth-social-rules.ts',
      'e2e/src/pages/ext-auth-social-actions.ts',
      'e2e/tests/e2e/ext-auth-social.spec.ts',
      'e2e/tests/unit/ext-auth-social-rules.spec.ts',
    ]) {
      writeFile(path.join(dirNoAuthSocial, rel), 'export const socialFixture = "ateng-solid";\n');
    }

    const prevCwd = process.cwd();
    let resNoAuthSocial;
    let resAuthSocialOnly;
    let resBrandAuthSocial;
    try {
      process.chdir(dirNoAuthSocial);
      resNoAuthSocial = await runCli(
        commonCliArgs(['--extensions', 'file,notice,openapi,auth-otp,job-local', '--keep-e2e', '--allow-prerelease']),
      );
      process.chdir(dirAuthSocialOnly);
      resAuthSocialOnly = await runCli(commonCliArgs(['--extensions', 'auth-social', '--allow-prerelease']));
      process.chdir(dirBrandAuthSocial);
      resBrandAuthSocial = await runCli([
        '--mode',
        'brand',
        '--slug',
        'acme-erp',
        '--brand',
        'Acme ERP',
        '--title',
        '星辰后台',
        '--server-mode',
        'both',
        '--admin-web',
        'both',
        '--extensions',
        'auth-social',
        '--allow-prerelease',
        '--force',
        '--no-verify',
        '--json',
      ]);
    } finally {
      process.chdir(prevCwd);
    }

    // 1. 组合 1：仅裁除 auth-social（保留其余 5 个扩展、UserDeletedEvent 与非社交 E2E）
    assert.equal(resNoAuthSocial.exitCode, 0);
    assert.equal(resNoAuthSocial.report.guardReport.foundationIntegrityOk, true);
    assert.deepEqual(resNoAuthSocial.report.guardReport.residualHits, []);

    const noSocialSrv = path.join(dirNoAuthSocial, 'acme-erp-server');
    const userDeletedEventPath = path.join(
      noSocialSrv,
      'acme-erp-common',
      'src',
      'main',
      'java',
      'com',
      'acme',
      'erp',
      'common',
      'event',
      'UserDeletedEvent.java',
    );
    assert.equal(fs.existsSync(userDeletedEventPath), true);

    for (const modName of [
      'ateng-solid-ext-auth-social-api',
      'ateng-solid-ext-auth-social-auth',
      'ateng-solid-ext-auth-social-storage',
      'acme-erp-ext-auth-social-api',
      'acme-erp-ext-auth-social-auth',
      'acme-erp-ext-auth-social-storage',
      'acme-erp-ext-open-platform',
    ]) {
      assert.equal(fs.existsSync(path.join(noSocialSrv, modName)), false);
    }

    for (const extraRel of [
      'acme-erp-cloud/acme-erp-cloud-auth/src/main/java/com/acme/erp/cloud/auth/config/ExtAuthSocialDubboReferenceConfiguration.java',
      'acme-erp-cloud/acme-erp-cloud-system/src/main/java/com/acme/erp/cloud/system/facade/RemoteSocialBindingDubboFacade.java',
      'acme-erp-bootstrap/src/test/java/com/acme/erp/ExtAuthSocialLifecycleAndApiIntegrationTest.java',
      'acme-erp-cloud/acme-erp-cloud-auth/src/test/java/com/acme/erp/cloud/auth/CloudAuthExtAuthSocialIntegrationTest.java',
      'acme-erp-cloud/acme-erp-cloud-system/src/test/java/com/acme/erp/cloud/system/CloudSystemExtAuthSocialAssemblyIntegrationTest.java',
      'acme-erp-cloud/acme-erp-cloud-system/src/test/java/com/acme/erp/cloud/system/CloudSystemExtAuthSocialEnabledIntegrationTest.java',
      'acme-erp-cloud/acme-erp-cloud-gateway/src/test/java/com/acme/erp/cloud/gateway/CloudGatewayExtAuthSocialContractTest.java',
      'acme-erp-cloud/acme-erp-cloud-gateway/src/test/java/com/acme/erp/cloud/gateway/CloudGatewayExtAuthSocialRouteIntegrationTest.java',
    ]) {
      assert.equal(fs.existsSync(path.join(noSocialSrv, extraRel)), false);
    }

    for (const pomRel of [
      'pom.xml',
      'acme-erp-bootstrap/pom.xml',
      'acme-erp-cloud/acme-erp-cloud-auth/pom.xml',
      'acme-erp-cloud/acme-erp-cloud-system/pom.xml',
    ]) {
      const pomText = fs.readFileSync(path.join(noSocialSrv, pomRel), 'utf8');
      assert.equal(pomText.includes('ext-auth-social'), false);
      assert.equal(pomText.includes('EXT:AUTH_SOCIAL_DEP'), false);
    }

    for (const yamlRel of [
      'acme-erp-bootstrap/src/main/resources/application.yml',
      'acme-erp-bootstrap/src/main/resources/application-local.example.yml',
      'acme-erp-cloud/acme-erp-cloud-auth/src/main/resources/application.yml',
      'acme-erp-cloud/acme-erp-cloud-auth/src/main/resources/application-local.example.yml',
      'acme-erp-cloud/acme-erp-cloud-system/src/main/resources/application.yml',
      'acme-erp-cloud/acme-erp-cloud-system/src/main/resources/application-local.example.yml',
      'acme-erp-cloud/acme-erp-cloud-gateway/src/main/resources/application.yml',
      'acme-erp-cloud/application-cloud-local.example.yml',
      'deploy/nacos/acme-erp-cloud-auth.yaml',
      'deploy/nacos/acme-erp-cloud-system.yaml',
      'deploy/nacos/acme-erp-cloud-gateway.yaml',
    ]) {
      const yamlText = fs.readFileSync(path.join(noSocialSrv, yamlRel), 'utf8');
      assert.equal(yamlText.includes('EXT:AUTH_SOCIAL_CFG'), false);
      assert.equal(yamlText.includes('auth-social:'), false);
      assert.equal(yamlText.includes('ateng.boot.social'), false);
      assert.equal(yamlText.includes('SOLID_SOCIAL_'), false);
      assert.equal(yamlText.includes('ACME_ERP_SOCIAL_'), false);
      assert.equal(yamlText.includes('/admin/ext/auth-social/'), false);
    }

    const noSocialRoutesJson = fs.readFileSync(
      path.join(noSocialSrv, 'deploy', 'nacos', 'gateway-routes.json'),
      'utf8',
    );
    assert.equal(noSocialRoutesJson.includes('ext-auth-social'), false);

    for (const coreJavaRel of [
      'acme-erp-security/src/main/java/com/acme/erp/security/AcmeErpSecurityWebMvcConfigurer.java',
      'acme-erp-security/src/test/java/com/acme/erp/security/AcmeErpSecuritySpiTest.java',
      'acme-erp-cloud/acme-erp-cloud-gateway/src/test/java/com/acme/erp/cloud/gateway/CloudConfigTemplatesContractTest.java',
      'acme-erp-cloud/acme-erp-cloud-gateway/src/test/java/com/acme/erp/cloud/gateway/GatewayYamlBaselineTest.java',
      'acme-erp-cloud/acme-erp-cloud-system/src/test/java/com/acme/erp/cloud/system/CloudSystemFacadeAndGuardTest.java',
      'acme-erp-cloud/acme-erp-cloud-system/src/test/java/com/acme/erp/cloud/system/RemoteDubboFacadesUnitTest.java',
    ]) {
      const javaText = fs.readFileSync(path.join(noSocialSrv, coreJavaRel), 'utf8');
      assert.equal(javaText.includes('/admin/ext/auth-social/'), false);
      assert.equal(javaText.includes('RemoteSocialBindingDubboFacade'), false);
      assert.equal(javaText.includes('ExtAuthSocial'), false);
      assert.equal(javaText.includes('ext-auth-social'), false);
      assert.equal(/,\s*\)/.test(javaText), false);
    }

    assert.equal(
      fs.existsSync(path.join(dirNoAuthSocial, 'acme-erp-admin-web', 'src', 'modules', 'ext-auth-social')),
      false,
    );
    assert.equal(
      fs.existsSync(
        path.join(dirNoAuthSocial, 'acme-erp-admin-web', 'tests', 'extensions', 'extAuthSocialViews.spec.ts'),
      ),
      false,
    );
    assert.equal(
      fs.existsSync(
        path.join(
          dirNoAuthSocial,
          'acme-erp-admin-web-vben',
          'apps',
          'web-admin',
          'src',
          'modules',
          'ext-auth-social',
        ),
      ),
      false,
    );

    const noSocialVbenCspell = JSON.parse(
      fs.readFileSync(path.join(dirNoAuthSocial, 'acme-erp-admin-web-vben', 'cspell.json'), 'utf8'),
    );
    for (const removedWord of ['dingtalk', 'feishu', 'gitee', 'oidc', 'wecom']) {
      assert.equal(noSocialVbenCspell.words.includes(removedWord), false);
    }
    assert.equal(noSocialVbenCspell.words.includes('satoken'), true);

    const noSocialRootEnv = fs.readFileSync(path.join(dirNoAuthSocial, 'deploy', 'compose', '.env.example'), 'utf8');
    const noSocialSrvEnv = fs.readFileSync(path.join(noSocialSrv, 'deploy', 'compose', '.env.example'), 'utf8');
    assert.equal(noSocialRootEnv.includes('EXT_AUTH_SOCIAL'), false);
    assert.equal(noSocialRootEnv.includes('SOCIAL_BOOT'), false);
    assert.equal(noSocialRootEnv.includes('EXT:AUTH_SOCIAL_COMPOSE'), false);
    assert.equal(noSocialSrvEnv.includes('EXT:AUTH_SOCIAL_COMPOSE'), false);
    assert.equal(/^[A-Z0-9_]*EXT_AUTH_SOCIAL_/m.test(noSocialSrvEnv), false);
    assert.equal(/^[A-Z0-9_]*SOCIAL_GITHUB_/m.test(noSocialSrvEnv), false);

    for (const prunedE2eRel of [
      'e2e/src/mocks/oidc-mock-idp.ts',
      'e2e/src/clients/ext-auth-social-api-client.ts',
      'e2e/src/core/ext-auth-social-rules.ts',
      'e2e/src/pages/ext-auth-social-actions.ts',
      'e2e/tests/e2e/ext-auth-social.spec.ts',
      'e2e/tests/unit/ext-auth-social-rules.spec.ts',
    ]) {
      assert.equal(fs.existsSync(path.join(dirNoAuthSocial, prunedE2eRel)), false);
    }
    assert.equal(fs.existsSync(path.join(dirNoAuthSocial, 'e2e', 'tests', 'e2e', 'ext-file.spec.ts')), true);

    // 2. 组合 2：--extensions auth-social 仅保留 auth-social 并裁剪其余 5 个扩展
    assert.equal(resAuthSocialOnly.exitCode, 0);
    assert.equal(resAuthSocialOnly.report.guardReport.foundationIntegrityOk, true);
    assert.deepEqual(resAuthSocialOnly.report.guardReport.residualHits, []);

    const socialOnlySrv = path.join(dirAuthSocialOnly, 'acme-erp-server');
    assert.equal(fs.existsSync(path.join(socialOnlySrv, 'acme-erp-ext-auth-social-api')), true);
    assert.equal(fs.existsSync(path.join(socialOnlySrv, 'acme-erp-ext-auth-social-auth')), true);
    assert.equal(fs.existsSync(path.join(socialOnlySrv, 'acme-erp-ext-auth-social-storage')), true);
    assert.equal(
      fs.existsSync(
        path.join(
          socialOnlySrv,
          'acme-erp-ext-auth-social-auth',
          'src',
          'main',
          'java',
          'com',
          'acme',
          'erp',
          'ext',
          'auth',
          'social',
          'auth',
          'properties',
          'AcmeErpExtAuthSocialProperties.java',
        ),
      ),
      true,
    );
    assert.equal(
      fs.existsSync(
        path.join(
          socialOnlySrv,
          'acme-erp-ext-auth-social-auth',
          'src',
          'main',
          'java',
          'com',
          'acme',
          'erp',
          'ext',
          'auth',
          'social',
          'auth',
          'config',
          'AcmeErpSocialAppConfigProvider.java',
        ),
      ),
      true,
    );
    const ticketStoreJava = fs.readFileSync(
      path.join(
        socialOnlySrv,
        'acme-erp-ext-auth-social-auth',
        'src',
        'main',
        'java',
        'com',
        'acme',
        'erp',
        'ext',
        'auth',
        'social',
        'auth',
        'store',
        'RedisSocialTicketStore.java',
      ),
      'utf8',
    );
    assert.equal(ticketStoreJava.includes('"acme_erp:ext:auth-social:login-ticket:"'), true);
    assert.equal(ticketStoreJava.includes('"acme_erp:ext:auth-social:bind-ticket:"'), true);

    for (const removedMod of [
      'acme-erp-ext-file',
      'acme-erp-ext-notice',
      'acme-erp-ext-openapi',
      'acme-erp-ext-auth-otp',
      'acme-erp-ext-job-local',
      'acme-erp-ext-auth-mfa-api',
      'acme-erp-ext-auth-mfa-auth',
      'acme-erp-ext-auth-mfa-storage',
      'acme-erp-ext-open-platform',
    ]) {
      assert.equal(fs.existsSync(path.join(socialOnlySrv, removedMod)), false);
    }

    assert.equal(
      fs.existsSync(path.join(dirAuthSocialOnly, 'acme-erp-admin-web', 'src', 'modules', 'ext-auth-social')),
      true,
    );
    assert.equal(
      fs.existsSync(
        path.join(dirAuthSocialOnly, 'acme-erp-admin-web', 'tests', 'extensions', 'extAuthSocialViews.spec.ts'),
      ),
      true,
    );
    assert.equal(
      fs.existsSync(
        path.join(
          dirAuthSocialOnly,
          'acme-erp-admin-web-vben',
          'apps',
          'web-admin',
          'src',
          'modules',
          'ext-auth-social',
        ),
      ),
      true,
    );
    const socialOnlyVbenCspell = JSON.parse(
      fs.readFileSync(path.join(dirAuthSocialOnly, 'acme-erp-admin-web-vben', 'cspell.json'), 'utf8'),
    );
    for (const keptWord of ['dingtalk', 'feishu', 'gitee', 'oidc', 'satoken', 'wecom']) {
      assert.equal(socialOnlyVbenCspell.words.includes(keptWord), true);
    }

    const socialOnlyRoutes = JSON.parse(
      fs.readFileSync(path.join(socialOnlySrv, 'deploy', 'nacos', 'gateway-routes.json'), 'utf8'),
    );
    assert.equal(socialOnlyRoutes.some(r => r.id === 'acme-erp-ext-auth-social-bindings'), true);
    assert.equal(socialOnlyRoutes.some(r => r.id === 'acme-erp-ext-auth-social'), true);
    assert.equal(socialOnlyRoutes.some(r => String(r.id).includes('ext-file')), false);
    assert.equal(socialOnlyRoutes.some(r => String(r.id).includes('ext-job-local')), false);
    assert.equal(socialOnlyRoutes.some(r => String(r.id).includes('ext-auth-mfa')), false);
    assert.equal(socialOnlyRoutes.some(r => String(r.id).includes('ext-open-platform')), false);

    const socialOnlyRootEnv = fs.readFileSync(
      path.join(dirAuthSocialOnly, 'deploy', 'compose', '.env.example'),
      'utf8',
    );
    assert.match(socialOnlyRootEnv, /^ACME_ERP_EXT_AUTH_SOCIAL_ENABLED=true$/m);
    assert.match(socialOnlyRootEnv, /^ACME_ERP_SOCIAL_BOOT_ENABLED=true$/m);
    assert.match(socialOnlyRootEnv, /^ACME_ERP_SOCIAL_GITHUB_CLIENT_ID=YOUR_SOCIAL_GITHUB_CLIENT_ID$/m);
    assert.equal(socialOnlyRootEnv.includes('EXT_FILE'), false);
    assert.equal(socialOnlyRootEnv.includes('EXT_NOTICE'), false);
    assert.equal(socialOnlyRootEnv.includes('EXT_OPENAPI'), false);
    assert.equal(socialOnlyRootEnv.includes('EXT_AUTH_OTP'), false);
    assert.equal(socialOnlyRootEnv.includes('EXT_JOB_LOCAL'), false);
    assert.equal(socialOnlyRootEnv.includes('EXT_AUTH_MFA'), false);
    assert.equal(socialOnlyRootEnv.includes('EXT_OPEN_PLATFORM'), false);

    // 3. 组合 3：--mode brand --extensions auth-social 切换双开关并保持 cloud-system 零私钥/零 ateng.boot.social
    assert.equal(resBrandAuthSocial.exitCode, 0);
    assert.equal(resBrandAuthSocial.report.guardReport.foundationIntegrityOk, true);
    assert.deepEqual(resBrandAuthSocial.report.guardReport.residualHits, []);

    const brandSocialSrv = path.join(dirBrandAuthSocial, 'ateng-solid-server');
    const brandBootstrapYml = fs.readFileSync(
      path.join(brandSocialSrv, 'ateng-solid-bootstrap/src/main/resources/application.yml'),
      'utf8',
    );
    assert.match(
      brandBootstrapYml,
      /auth-social:\s*\r?\n(?:\s*#[^\r\n]*\r?\n)*\s*enabled:\s*\$\{SOLID_EXT_AUTH_SOCIAL_ENABLED:true\}/,
    );
    assert.equal(
      brandBootstrapYml.includes('ateng.boot.social.enabled 由 ExtAuthSocial / ExtMember EnvironmentPostProcessor'),
      true,
    );
    for (const authYmlRel of [
      'ateng-solid-cloud/ateng-solid-cloud-auth/src/main/resources/application.yml',
      'deploy/nacos/ateng-solid-cloud-auth.yaml',
    ]) {
      const ymlText = fs.readFileSync(path.join(brandSocialSrv, authYmlRel), 'utf8');
      assert.match(ymlText, /social:\s*\r?\n(?:\s*#[^\r\n]*\r?\n)*\s*enabled:\s*\$\{SOLID_SOCIAL_BOOT_ENABLED:true\}/);
      assert.match(ymlText, /auth-social:\s*\r?\n(?:\s*#[^\r\n]*\r?\n)*\s*enabled:\s*\$\{SOLID_EXT_AUTH_SOCIAL_ENABLED:true\}/);
    }
    for (const sysYmlRel of [
      'ateng-solid-cloud/ateng-solid-cloud-system/src/main/resources/application.yml',
      'deploy/nacos/ateng-solid-cloud-system.yaml',
    ]) {
      const sysYmlText = fs.readFileSync(path.join(brandSocialSrv, sysYmlRel), 'utf8');
      assert.match(sysYmlText, /auth-social:\s*\r?\n\s*enabled:\s*\$\{SOLID_EXT_AUTH_SOCIAL_ENABLED:true\}/);
      assert.equal(sysYmlText.includes('ateng.boot.social'), false);
      assert.equal(sysYmlText.includes('providers:'), false);
    }

    for (const envPath of [
      path.join(dirBrandAuthSocial, 'deploy', 'compose', '.env.example'),
      path.join(brandSocialSrv, 'deploy', 'compose', '.env.example'),
    ]) {
      const envContent = fs.readFileSync(envPath, 'utf8');
      assert.match(envContent, /^SOLID_EXT_AUTH_SOCIAL_ENABLED=true$/m);
      assert.match(envContent, /^SOLID_SOCIAL_BOOT_ENABLED=true$/m);
      assert.match(envContent, /^SOLID_EXT_FILE_ENABLED=false$/m);
      assert.match(envContent, /^SOLID_EXT_NOTICE_ENABLED=false$/m);
      assert.match(envContent, /^SOLID_EXT_OPENAPI_ENABLED=false$/m);
      assert.match(envContent, /^SOLID_EXT_AUTH_OTP_ENABLED=false$/m);
      assert.match(envContent, /^SOLID_EXT_JOB_LOCAL_ENABLED=false$/m);
      assert.match(envContent, /^SOLID_EXT_AUTH_MFA_ENABLED=false$/m);
      assert.match(envContent, /^SOLID_EXT_AUTH_MFA_ENFORCE_POLICY=OPTIONAL$/m);
      assert.match(envContent, /^SOLID_EXT_AUTH_MFA_ISSUER=Acme ERP$/m);
      assert.match(envContent, /^SOLID_EXT_OPEN_PLATFORM_ENABLED=false$/m);
      assert.match(envContent, /^SOLID_EXT_OPEN_PLATFORM_LOG_RETENTION_DAYS=30$/m);
      assert.match(envContent, /^SOLID_EXT_OPEN_PLATFORM_DEFAULT_RL_PER_MIN=600$/m);
    }
  } finally {
    fs.rmSync(dirNoAuthSocial, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    fs.rmSync(dirAuthSocialOnly, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    fs.rmSync(dirBrandAuthSocial, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  }
});

test('REAL-EXT-13: OFFICIAL_EXTENSIONS registers auth-mfa completely, removePackageDependencies prunes optional npm deps, and env defaults replace Ateng Solid cleanly', () => {
  const mfaSpec = OFFICIAL_EXTENSIONS.find(spec => spec.id === 'auth-mfa');
  assert.ok(mfaSpec);
  assert.deepEqual(mfaSpec.requiresExtensions, []);
  assert.equal(mfaSpec.requiresServer, true);
  assert.equal(mfaSpec.skipProdFiles, false);
  assert.deepEqual(mfaSpec.anchorsExclusionMarkerIds, ['AUTH_MFA_DEP', 'AUTH_MFA_CFG', 'AUTH_MFA_COMPOSE']);
  assert.equal(mfaSpec.anchorsExclusionPatterns.length, 2);
  assert.deepEqual(mfaSpec.runtimeToggleConfigKeys, ['ateng.solid.ext.auth-mfa.enabled', 'ateng.boot.mfa.enabled']);
  assert.deepEqual(mfaSpec.runtimeToggleEnvVars, ['SOLID_EXT_AUTH_MFA_ENABLED']);
  assert.deepEqual(mfaSpec.server.mavenModules, [
    'ateng-solid-ext-auth-mfa-api',
    'ateng-solid-ext-auth-mfa-auth',
    'ateng-solid-ext-auth-mfa-storage',
  ]);
  assert.equal(mfaSpec.server.hostDependencies.length, 4);
  assert.equal(mfaSpec.server.extraPaths.length, 5);
  assert.deepEqual(mfaSpec.server.classSuffixes, ['ExtAuthMfaProperties']);
  assert.equal(mfaSpec.server.yamlMarkerBlocks.length, 11);
  assert.deepEqual(mfaSpec.server.gatewayRouteIds, ['solid-ext-auth-mfa-manage', 'solid-ext-auth-mfa-setup']);
  assert.deepEqual(mfaSpec.server.gatewayExcludePaths, ['/admin/ext/auth-mfa/setup/**']);
  assert.deepEqual(mfaSpec.server.securityExcludePaths, ['/admin/ext/auth-mfa/setup/**']);
  assert.deepEqual(mfaSpec.adminWeb.moduleDirs, ['src/modules/ext-auth-mfa']);
  assert.deepEqual(mfaSpec.adminWeb.extraPaths, ['tests/extensions/extAuthMfaViews.spec.ts']);
  assert.deepEqual(mfaSpec.adminWeb.packageDependencies, []);
  assert.deepEqual(mfaSpec.adminWebVben.moduleDirs, ['apps/web-solid/src/modules/ext-auth-mfa']);
  assert.deepEqual(mfaSpec.adminWebVben.cspellWords, ['otpauth', 'totp']);
  assert.equal(mfaSpec.e2e.extraPaths.length, 6);
  assert.deepEqual(mfaSpec.compose.markerIds, ['AUTH_MFA_COMPOSE']);
  assert.deepEqual(mfaSpec.compose.envVars, [
    'SOLID_EXT_AUTH_MFA_ENABLED',
    'SOLID_EXT_AUTH_MFA_ENFORCE_POLICY',
    'SOLID_EXT_AUTH_MFA_ISSUER',
  ]);
  assert.deepEqual(mfaSpec.compose.envDefaults, {
    SOLID_EXT_AUTH_MFA_ENFORCE_POLICY: 'OPTIONAL',
    SOLID_EXT_AUTH_MFA_ISSUER: 'Ateng Solid',
  });

  // 验证 removePackageDependencies 精准删除扩展专属依赖并保留基础底座依赖
  const samplePkg = JSON.stringify(
    {
      name: 'ateng-solid-admin-web',
      dependencies: {
        '@atengk/barcode-vue': 'file:.yalc/@atengk/barcode-vue',
        '@atengk/core': '^1.0.0',
        '@atengk/vue': '^1.0.0',
      },
      devDependencies: {
        vitest: '^3.0.0',
      },
    },
    null,
    2,
  ) + '\n';
  const prunedPkgText = removePackageDependencies(samplePkg, ['@atengk/barcode-vue']);
  const prunedPkgObj = JSON.parse(prunedPkgText);
  assert.equal(Object.hasOwn(prunedPkgObj.dependencies, '@atengk/barcode-vue'), false);
  assert.equal(prunedPkgObj.dependencies['@atengk/core'], '^1.0.0');
  assert.equal(prunedPkgObj.dependencies['@atengk/vue'], '^1.0.0');
  assert.equal(prunedPkgObj.devDependencies.vitest, '^3.0.0');
  assert.equal(removePackageDependencies(samplePkg, ['non-existent-pkg']), samplePkg);
  assert.throws(() => removePackageDependencies('{invalid json', ['@atengk/barcode-vue']), /package\.json/);

  const buildEnv = (mode, extensions) => {
    const { valid, errors, config } = validateAndNormalizeInput({
      mode,
      topology: 'polyrepo',
      serverMode: 'both',
      adminWebVariant: 'both',
      extensions,
      projectSlug: 'acme-erp',
      javaPackage: mode === 'full' ? 'com.acme.erp' : '',
      brandShortName: 'Acme ERP',
      appTitle: '星辰后台',
    });
    assert.equal(valid, true, errors.join('; '));
    return renderRootDeployEnvExample(deriveIdentity(config));
  };

  const fullAllEnv = buildEnv('full', 'all');
  assert.match(fullAllEnv, /^ACME_ERP_EXT_AUTH_MFA_ENABLED=true$/m);
  assert.match(fullAllEnv, /^ACME_ERP_EXT_AUTH_MFA_ENFORCE_POLICY=OPTIONAL$/m);
  assert.match(fullAllEnv, /^ACME_ERP_EXT_AUTH_MFA_ISSUER=Acme ERP$/m);
  assert.equal(fullAllEnv.includes('SOLID_EXT_AUTH_MFA'), false);
  assert.equal(fullAllEnv.includes('Ateng Solid'), false);

  const fullMfaOnlyEnv = buildEnv('full', 'auth-mfa');
  assert.match(fullMfaOnlyEnv, /^ACME_ERP_EXT_AUTH_MFA_ENABLED=true$/m);
  assert.match(fullMfaOnlyEnv, /^ACME_ERP_EXT_AUTH_MFA_ENFORCE_POLICY=OPTIONAL$/m);
  assert.match(fullMfaOnlyEnv, /^ACME_ERP_EXT_AUTH_MFA_ISSUER=Acme ERP$/m);
  assert.equal(fullMfaOnlyEnv.includes('EXT_FILE'), false);
  assert.equal(fullMfaOnlyEnv.includes('EXT_NOTICE'), false);
  assert.equal(fullMfaOnlyEnv.includes('EXT_OPENAPI'), false);
  assert.equal(fullMfaOnlyEnv.includes('EXT_AUTH_OTP'), false);
  assert.equal(fullMfaOnlyEnv.includes('EXT_JOB_LOCAL'), false);
  assert.equal(fullMfaOnlyEnv.includes('EXT_AUTH_SOCIAL'), false);
  assert.equal(fullMfaOnlyEnv.includes('EXT_OPEN_PLATFORM'), false);

  const brandMfaEnv = buildEnv('brand', 'auth-mfa');
  assert.match(brandMfaEnv, /^SOLID_EXT_FILE_ENABLED=false$/m);
  assert.match(brandMfaEnv, /^SOLID_EXT_NOTICE_ENABLED=false$/m);
  assert.match(brandMfaEnv, /^SOLID_EXT_OPENAPI_ENABLED=false$/m);
  assert.match(brandMfaEnv, /^SOLID_EXT_AUTH_OTP_ENABLED=false$/m);
  assert.match(brandMfaEnv, /^SOLID_EXT_JOB_LOCAL_ENABLED=false$/m);
  assert.match(brandMfaEnv, /^SOLID_EXT_AUTH_SOCIAL_ENABLED=false$/m);
  assert.match(brandMfaEnv, /^SOLID_EXT_AUTH_MFA_ENABLED=true$/m);
  assert.match(brandMfaEnv, /^SOLID_EXT_AUTH_MFA_ENFORCE_POLICY=OPTIONAL$/m);
  assert.match(brandMfaEnv, /^SOLID_EXT_AUTH_MFA_ISSUER=Acme ERP$/m);
  assert.match(brandMfaEnv, /^SOLID_EXT_OPEN_PLATFORM_ENABLED=false$/m);
  assert.match(brandMfaEnv, /^SOLID_EXT_OPEN_PLATFORM_LOG_RETENTION_DAYS=30$/m);
  assert.match(brandMfaEnv, /^SOLID_EXT_OPEN_PLATFORM_DEFAULT_RL_PER_MIN=600$/m);

  const brandNoneEnv = buildEnv('brand', 'none');
  assert.match(brandNoneEnv, /^SOLID_EXT_AUTH_MFA_ENABLED=false$/m);
  assert.match(brandNoneEnv, /^SOLID_EXT_AUTH_MFA_ENFORCE_POLICY=OPTIONAL$/m);
  assert.match(brandNoneEnv, /^SOLID_EXT_AUTH_MFA_ISSUER=Acme ERP$/m);
  assert.match(brandNoneEnv, /^SOLID_EXT_OPEN_PLATFORM_ENABLED=false$/m);
  assert.match(brandNoneEnv, /^SOLID_EXT_OPEN_PLATFORM_LOG_RETENTION_DAYS=30$/m);
  assert.match(brandNoneEnv, /^SOLID_EXT_OPEN_PLATFORM_DEFAULT_RL_PER_MIN=600$/m);
});

test('REAL-EXT-14: real workspace prunes auth-mfa (including @atengk/barcode-vue and synthetic e2e paths) cleanly, and supports auth-mfa-only and brand modes', async () => {
  const realRoot = path.resolve(import.meta.dirname, '..', '..', '..');
  if (!fs.existsSync(path.join(realRoot, 'ateng-solid-server', 'ateng-solid-ext-auth-mfa-api'))) {
    return;
  }

  const dirNoAuthMfa = makeTempDir('solid-real-ext-no-mfa-');
  const dirAuthMfaOnly = makeTempDir('solid-real-ext-mfa-only-');
  const dirBrandAuthMfa = makeTempDir('solid-real-brand-mfa-');
  try {
    copyRealWorkspaceWithoutHeavyDirs(realRoot, dirNoAuthMfa);
    copyRealWorkspaceWithoutHeavyDirs(realRoot, dirAuthMfaOnly);
    copyRealWorkspaceWithoutHeavyDirs(realRoot, dirBrandAuthMfa);

    // 预置 Spec 8A E2E 路径占位（当前 workspace 未直接包含或已有完整实现），验证 customize.sh --mode full --keep-e2e 可精准删除全部 6 个 auth-mfa 专属 E2E 文件
    for (const rel of [
      'e2e/src/clients/ext-auth-mfa-api-client.ts',
      'e2e/src/core/ext-auth-mfa-rules.ts',
      'e2e/src/pages/ext-auth-mfa-actions.ts',
      'e2e/src/utils/totp.ts',
      'e2e/tests/e2e/ext-auth-mfa.spec.ts',
      'e2e/tests/unit/ext-auth-mfa-rules.spec.ts',
    ]) {
      writeFile(path.join(dirNoAuthMfa, rel), 'export const mfaFixture = "ateng-solid";\n');
    }

    const prevCwd = process.cwd();
    let resNoAuthMfa;
    let resAuthMfaOnly;
    let resBrandAuthMfa;
    try {
      process.chdir(dirNoAuthMfa);
      resNoAuthMfa = await runCli(
        commonCliArgs(['--extensions', 'file,notice,openapi,auth-otp,job-local,auth-social', '--keep-e2e', '--allow-prerelease']),
      );
      process.chdir(dirAuthMfaOnly);
      resAuthMfaOnly = await runCli(commonCliArgs(['--extensions', 'auth-mfa', '--allow-prerelease']));
      process.chdir(dirBrandAuthMfa);
      resBrandAuthMfa = await runCli([
        '--mode',
        'brand',
        '--slug',
        'acme-erp',
        '--brand',
        'Acme ERP',
        '--title',
        '星辰后台',
        '--server-mode',
        'both',
        '--admin-web',
        'both',
        '--extensions',
        'auth-mfa',
        '--allow-prerelease',
        '--force',
        '--no-verify',
        '--json',
      ]);
    } finally {
      process.chdir(prevCwd);
    }

    // 1. 组合 1：仅裁除 auth-mfa（保留其余 6 个扩展、core 与非 MFA E2E）
    assert.equal(resNoAuthMfa.exitCode, 0);
    assert.equal(resNoAuthMfa.report.guardReport.foundationIntegrityOk, true);
    assert.deepEqual(resNoAuthMfa.report.guardReport.residualHits, []);

    const noMfaSrv = path.join(dirNoAuthMfa, 'acme-erp-server');
    for (const modName of [
      'ateng-solid-ext-auth-mfa-api',
      'ateng-solid-ext-auth-mfa-auth',
      'ateng-solid-ext-auth-mfa-storage',
      'acme-erp-ext-auth-mfa-api',
      'acme-erp-ext-auth-mfa-auth',
      'acme-erp-ext-auth-mfa-storage',
      'acme-erp-ext-open-platform',
    ]) {
      assert.equal(fs.existsSync(path.join(noMfaSrv, modName)), false);
    }

    for (const extraRel of [
      'acme-erp-cloud/acme-erp-cloud-auth/src/main/java/com/acme/erp/cloud/auth/config/ExtAuthMfaDubboReferenceConfiguration.java',
      'acme-erp-cloud/acme-erp-cloud-system/src/main/java/com/acme/erp/cloud/system/facade/RemoteMfaCredentialDubboFacade.java',
      'acme-erp-cloud/acme-erp-cloud-auth/src/test/java/com/acme/erp/cloud/auth/CloudAuthExtAuthMfaIntegrationTest.java',
      'acme-erp-cloud/acme-erp-cloud-system/src/test/java/com/acme/erp/cloud/system/RemoteMfaCredentialDubboFacadeTest.java',
      'acme-erp-cloud/acme-erp-cloud-gateway/src/test/java/com/acme/erp/cloud/gateway/CloudGatewayExtAuthMfaContractTest.java',
    ]) {
      assert.equal(fs.existsSync(path.join(noMfaSrv, extraRel)), false);
    }

    for (const pomRel of [
      'pom.xml',
      'acme-erp-bootstrap/pom.xml',
      'acme-erp-cloud/acme-erp-cloud-auth/pom.xml',
      'acme-erp-cloud/acme-erp-cloud-system/pom.xml',
    ]) {
      const pomText = fs.readFileSync(path.join(noMfaSrv, pomRel), 'utf8');
      assert.equal(pomText.includes('ext-auth-mfa'), false);
      assert.equal(pomText.includes('EXT:AUTH_MFA_DEP'), false);
    }

    for (const yamlRel of [
      'acme-erp-bootstrap/src/main/resources/application.yml',
      'acme-erp-bootstrap/src/main/resources/application-local.example.yml',
      'acme-erp-cloud/acme-erp-cloud-auth/src/main/resources/application.yml',
      'acme-erp-cloud/acme-erp-cloud-auth/src/main/resources/application-local.example.yml',
      'acme-erp-cloud/acme-erp-cloud-system/src/main/resources/application.yml',
      'acme-erp-cloud/acme-erp-cloud-system/src/main/resources/application-local.example.yml',
      'acme-erp-cloud/acme-erp-cloud-gateway/src/main/resources/application.yml',
      'acme-erp-cloud/application-cloud-local.example.yml',
      'deploy/nacos/acme-erp-cloud-auth.yaml',
      'deploy/nacos/acme-erp-cloud-system.yaml',
      'deploy/nacos/acme-erp-cloud-gateway.yaml',
    ]) {
      const yamlText = fs.readFileSync(path.join(noMfaSrv, yamlRel), 'utf8');
      assert.equal(yamlText.includes('EXT:AUTH_MFA_CFG'), false);
      assert.equal(yamlText.includes('auth-mfa:'), false);
      assert.equal(yamlText.includes('ateng.boot.mfa'), false);
      assert.equal(yamlText.includes('/admin/ext/auth-mfa/'), false);
    }

    const noMfaRoutesJson = fs.readFileSync(
      path.join(noMfaSrv, 'deploy', 'nacos', 'gateway-routes.json'),
      'utf8',
    );
    assert.equal(noMfaRoutesJson.includes('ext-auth-mfa'), false);

    for (const coreJavaRel of [
      'acme-erp-security/src/main/java/com/acme/erp/security/AcmeErpSecurityWebMvcConfigurer.java',
      'acme-erp-security/src/test/java/com/acme/erp/security/AcmeErpSecuritySpiTest.java',
      'acme-erp-cloud/acme-erp-cloud-gateway/src/test/java/com/acme/erp/cloud/gateway/CloudConfigTemplatesContractTest.java',
      'acme-erp-cloud/acme-erp-cloud-gateway/src/test/java/com/acme/erp/cloud/gateway/GatewayYamlBaselineTest.java',
    ]) {
      const javaText = fs.readFileSync(path.join(noMfaSrv, coreJavaRel), 'utf8');
      assert.equal(javaText.includes('/admin/ext/auth-mfa/'), false);
      assert.equal(/,\s*\)/.test(javaText), false);
    }

    assert.equal(
      fs.existsSync(path.join(dirNoAuthMfa, 'acme-erp-admin-web', 'src', 'modules', 'ext-auth-mfa')),
      false,
    );
    assert.equal(
      fs.existsSync(
        path.join(dirNoAuthMfa, 'acme-erp-admin-web', 'tests', 'extensions', 'extAuthMfaViews.spec.ts'),
      ),
      false,
    );
    const noMfaAdminPkg = JSON.parse(
      fs.readFileSync(path.join(dirNoAuthMfa, 'acme-erp-admin-web', 'package.json'), 'utf8'),
    );
    assert.equal(Object.hasOwn(noMfaAdminPkg.dependencies || {}, '@atengk/barcode-vue'), false);
    assert.equal(Object.hasOwn(noMfaAdminPkg.dependencies || {}, '@atengk/vue'), true);
    assert.equal(Object.hasOwn(noMfaAdminPkg.dependencies || {}, '@atengk/element-plus'), true);

    assert.equal(
      fs.existsSync(
        path.join(
          dirNoAuthMfa,
          'acme-erp-admin-web-vben',
          'apps',
          'web-admin',
          'src',
          'modules',
          'ext-auth-mfa',
        ),
      ),
      false,
    );

    const noMfaVbenCspell = JSON.parse(
      fs.readFileSync(path.join(dirNoAuthMfa, 'acme-erp-admin-web-vben', 'cspell.json'), 'utf8'),
    );
    for (const removedWord of ['otpauth', 'totp']) {
      assert.equal(noMfaVbenCspell.words.includes(removedWord), false);
    }
    assert.equal(noMfaVbenCspell.words.includes('satoken'), true);

    const noMfaRootEnv = fs.readFileSync(path.join(dirNoAuthMfa, 'deploy', 'compose', '.env.example'), 'utf8');
    const noMfaSrvEnv = fs.readFileSync(path.join(noMfaSrv, 'deploy', 'compose', '.env.example'), 'utf8');
    assert.equal(noMfaRootEnv.includes('EXT_AUTH_MFA'), false);
    assert.equal(noMfaRootEnv.includes('EXT:AUTH_MFA_COMPOSE'), false);
    assert.equal(noMfaSrvEnv.includes('EXT:AUTH_MFA_COMPOSE'), false);
    assert.equal(/^[A-Z0-9_]*EXT_AUTH_MFA_/m.test(noMfaSrvEnv), false);

    for (const prunedE2eRel of [
      'e2e/src/clients/ext-auth-mfa-api-client.ts',
      'e2e/src/core/ext-auth-mfa-rules.ts',
      'e2e/src/pages/ext-auth-mfa-actions.ts',
      'e2e/src/utils/totp.ts',
      'e2e/tests/e2e/ext-auth-mfa.spec.ts',
      'e2e/tests/unit/ext-auth-mfa-rules.spec.ts',
    ]) {
      assert.equal(fs.existsSync(path.join(dirNoAuthMfa, prunedE2eRel)), false);
    }
    assert.equal(fs.existsSync(path.join(dirNoAuthMfa, 'e2e', 'tests', 'e2e', 'ext-file.spec.ts')), true);

    // 2. 组合 2：--extensions auth-mfa 仅保留 auth-mfa 并裁剪其余 6 个扩展
    assert.equal(resAuthMfaOnly.exitCode, 0);
    assert.equal(resAuthMfaOnly.report.guardReport.foundationIntegrityOk, true);
    assert.deepEqual(resAuthMfaOnly.report.guardReport.residualHits, []);

    const mfaOnlySrv = path.join(dirAuthMfaOnly, 'acme-erp-server');
    assert.equal(fs.existsSync(path.join(mfaOnlySrv, 'acme-erp-ext-auth-mfa-api')), true);
    assert.equal(fs.existsSync(path.join(mfaOnlySrv, 'acme-erp-ext-auth-mfa-auth')), true);
    assert.equal(fs.existsSync(path.join(mfaOnlySrv, 'acme-erp-ext-auth-mfa-storage')), true);
    assert.equal(
      fs.existsSync(
        path.join(
          mfaOnlySrv,
          'acme-erp-ext-auth-mfa-api',
          'src',
          'main',
          'java',
          'com',
          'acme',
          'erp',
          'ext',
          'auth',
          'mfa',
          'api',
          'properties',
          'AcmeErpExtAuthMfaProperties.java',
        ),
      ),
      true,
    );
    const mfaSpringFactories = fs.readFileSync(
      path.join(
        mfaOnlySrv,
        'acme-erp-ext-auth-mfa-api',
        'src',
        'main',
        'resources',
        'META-INF',
        'spring.factories',
      ),
      'utf8',
    );
    assert.match(mfaSpringFactories, /com\.acme\.erp\.ext\.auth\.mfa\.api\.env\.ExtAuthMfaEnvironmentPostProcessor/);

    const mfaChallengeStoreJava = fs.readFileSync(
      path.join(
        mfaOnlySrv,
        'acme-erp-ext-auth-mfa-auth',
        'src',
        'main',
        'java',
        'com',
        'acme',
        'erp',
        'ext',
        'auth',
        'mfa',
        'auth',
        'store',
        'MfaChallengeStore.java',
      ),
      'utf8',
    );
    assert.equal(mfaChallengeStoreJava.includes('"acme_erp:ext:auth-mfa:challenge:"'), true);
    assert.equal(mfaChallengeStoreJava.includes('"acme_erp:ext:auth-mfa:setup-secret:"'), true);

    const mfaBindSessionStoreJava = fs.readFileSync(
      path.join(
        mfaOnlySrv,
        'acme-erp-ext-auth-mfa-storage',
        'src',
        'main',
        'java',
        'com',
        'acme',
        'erp',
        'ext',
        'auth',
        'mfa',
        'storage',
        'support',
        'MfaBindSessionStore.java',
      ),
      'utf8',
    );
    assert.equal(mfaBindSessionStoreJava.includes('"acme_erp:ext:auth-mfa:bind:"'), true);

    const mfaEnvPostProcessorJava = fs.readFileSync(
      path.join(
        mfaOnlySrv,
        'acme-erp-ext-auth-mfa-api',
        'src',
        'main',
        'java',
        'com',
        'acme',
        'erp',
        'ext',
        'auth',
        'mfa',
        'api',
        'env',
        'ExtAuthMfaEnvironmentPostProcessor.java',
      ),
      'utf8',
    );
    assert.equal(mfaEnvPostProcessorJava.includes('"acme_erp:mfa:replay:"'), true);

    for (const removedMod of [
      'acme-erp-ext-file',
      'acme-erp-ext-notice',
      'acme-erp-ext-openapi',
      'acme-erp-ext-auth-otp',
      'acme-erp-ext-job-local',
      'acme-erp-ext-auth-social-api',
      'acme-erp-ext-auth-social-auth',
      'acme-erp-ext-auth-social-storage',
      'acme-erp-ext-open-platform',
    ]) {
      assert.equal(fs.existsSync(path.join(mfaOnlySrv, removedMod)), false);
    }

    assert.equal(
      fs.existsSync(path.join(dirAuthMfaOnly, 'acme-erp-admin-web', 'src', 'modules', 'ext-auth-mfa')),
      true,
    );
    assert.equal(
      fs.existsSync(
        path.join(dirAuthMfaOnly, 'acme-erp-admin-web', 'tests', 'extensions', 'extAuthMfaViews.spec.ts'),
      ),
      true,
    );
    const mfaOnlyAdminPkg = JSON.parse(
      fs.readFileSync(path.join(dirAuthMfaOnly, 'acme-erp-admin-web', 'package.json'), 'utf8'),
    );
    assert.equal(Object.hasOwn(mfaOnlyAdminPkg.dependencies || {}, '@atengk/barcode-vue'), true);

    assert.equal(
      fs.existsSync(
        path.join(
          dirAuthMfaOnly,
          'acme-erp-admin-web-vben',
          'apps',
          'web-admin',
          'src',
          'modules',
          'ext-auth-mfa',
        ),
      ),
      true,
    );
    const mfaOnlyVbenCspell = JSON.parse(
      fs.readFileSync(path.join(dirAuthMfaOnly, 'acme-erp-admin-web-vben', 'cspell.json'), 'utf8'),
    );
    for (const keptWord of ['otpauth', 'satoken', 'totp']) {
      assert.equal(mfaOnlyVbenCspell.words.includes(keptWord), true);
    }

    const mfaOnlyRoutes = JSON.parse(
      fs.readFileSync(path.join(mfaOnlySrv, 'deploy', 'nacos', 'gateway-routes.json'), 'utf8'),
    );
    assert.equal(mfaOnlyRoutes.some(r => r.id === 'acme-erp-ext-auth-mfa-manage'), true);
    assert.equal(mfaOnlyRoutes.some(r => r.id === 'acme-erp-ext-auth-mfa-setup'), true);
    assert.equal(mfaOnlyRoutes.some(r => String(r.id).includes('ext-file')), false);
    assert.equal(mfaOnlyRoutes.some(r => String(r.id).includes('ext-auth-social')), false);
    assert.equal(mfaOnlyRoutes.some(r => String(r.id).includes('ext-open-platform')), false);

    const mfaOnlyRootEnv = fs.readFileSync(
      path.join(dirAuthMfaOnly, 'deploy', 'compose', '.env.example'),
      'utf8',
    );
    assert.match(mfaOnlyRootEnv, /^ACME_ERP_EXT_AUTH_MFA_ENABLED=true$/m);
    assert.match(mfaOnlyRootEnv, /^ACME_ERP_EXT_AUTH_MFA_ENFORCE_POLICY=OPTIONAL$/m);
    assert.match(mfaOnlyRootEnv, /^ACME_ERP_EXT_AUTH_MFA_ISSUER=Acme ERP$/m);
    assert.equal(mfaOnlyRootEnv.includes('Ateng Solid'), false);
    assert.equal(mfaOnlyRootEnv.includes('EXT_FILE'), false);
    assert.equal(mfaOnlyRootEnv.includes('EXT_NOTICE'), false);
    assert.equal(mfaOnlyRootEnv.includes('EXT_OPENAPI'), false);
    assert.equal(mfaOnlyRootEnv.includes('EXT_AUTH_OTP'), false);
    assert.equal(mfaOnlyRootEnv.includes('EXT_JOB_LOCAL'), false);
    assert.equal(mfaOnlyRootEnv.includes('EXT_AUTH_SOCIAL'), false);
    assert.equal(mfaOnlyRootEnv.includes('EXT_OPEN_PLATFORM'), false);

    // 3. 组合 3：--mode brand --extensions auth-mfa 切换开关并改写 issuer 品牌短名
    assert.equal(resBrandAuthMfa.exitCode, 0);
    assert.equal(resBrandAuthMfa.report.guardReport.foundationIntegrityOk, true);
    assert.deepEqual(resBrandAuthMfa.report.guardReport.residualHits, []);

    const brandMfaSrv = path.join(dirBrandAuthMfa, 'ateng-solid-server');
    for (const mfaYmlRel of [
      'ateng-solid-bootstrap/src/main/resources/application.yml',
      'ateng-solid-cloud/ateng-solid-cloud-auth/src/main/resources/application.yml',
      'ateng-solid-cloud/ateng-solid-cloud-system/src/main/resources/application.yml',
      'deploy/nacos/ateng-solid-cloud-auth.yaml',
      'deploy/nacos/ateng-solid-cloud-system.yaml',
    ]) {
      const ymlText = fs.readFileSync(path.join(brandMfaSrv, mfaYmlRel), 'utf8');
      assert.match(
        ymlText,
        /mfa:\s*\r?\n\s*enabled:\s*\$\{SOLID_EXT_AUTH_MFA_ENABLED:\$\{ateng\.solid\.ext\.auth-mfa\.enabled:false\}\}/,
      );
      assert.match(
        ymlText,
        /auth-mfa:\s*\r?\n(?:\s*#[^\r\n]*\r?\n)*\s*enabled:\s*\$\{SOLID_EXT_AUTH_MFA_ENABLED:true\}/,
      );
      assert.match(ymlText, /issuer:\s*\$\{SOLID_EXT_AUTH_MFA_ISSUER:Acme ERP\}/);
    }

    for (const envPath of [
      path.join(dirBrandAuthMfa, 'deploy', 'compose', '.env.example'),
      path.join(brandMfaSrv, 'deploy', 'compose', '.env.example'),
    ]) {
      const envContent = fs.readFileSync(envPath, 'utf8');
      assert.match(envContent, /^SOLID_EXT_AUTH_MFA_ENABLED=true$/m);
      assert.match(envContent, /^SOLID_EXT_AUTH_MFA_ENFORCE_POLICY=OPTIONAL$/m);
      assert.match(envContent, /^SOLID_EXT_AUTH_MFA_ISSUER=Acme ERP$/m);
      assert.match(envContent, /^SOLID_EXT_OPEN_PLATFORM_ENABLED=false$/m);
      assert.match(envContent, /^SOLID_EXT_OPEN_PLATFORM_LOG_RETENTION_DAYS=30$/m);
      assert.match(envContent, /^SOLID_EXT_OPEN_PLATFORM_DEFAULT_RL_PER_MIN=600$/m);
      assert.match(envContent, /^SOLID_EXT_FILE_ENABLED=false$/m);
      assert.match(envContent, /^SOLID_EXT_NOTICE_ENABLED=false$/m);
      assert.match(envContent, /^SOLID_EXT_OPENAPI_ENABLED=false$/m);
      assert.match(envContent, /^SOLID_EXT_AUTH_OTP_ENABLED=false$/m);
      assert.match(envContent, /^SOLID_EXT_JOB_LOCAL_ENABLED=false$/m);
      assert.match(envContent, /^SOLID_EXT_AUTH_SOCIAL_ENABLED=false$/m);
      assert.match(envContent, /^SOLID_SOCIAL_BOOT_ENABLED=false$/m);
      assert.match(envContent, /^SOLID_EXT_OPEN_PLATFORM_ENABLED=false$/m);
      assert.match(envContent, /^SOLID_EXT_OPEN_PLATFORM_LOG_RETENTION_DAYS=30$/m);
      assert.match(envContent, /^SOLID_EXT_OPEN_PLATFORM_DEFAULT_RL_PER_MIN=600$/m);
    }
  } finally {
    fs.rmSync(dirNoAuthMfa, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    fs.rmSync(dirAuthMfaOnly, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    fs.rmSync(dirBrandAuthMfa, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  }
});

test('REAL-EXT-15: OFFICIAL_EXTENSIONS registers open-platform completely and removeYamlExcludePaths strips both exclude-paths and anonymous-only-paths', () => {
  const openPlatformSpec = OFFICIAL_EXTENSIONS.find(spec => spec.id === 'open-platform');
  assert.ok(openPlatformSpec);
  assert.deepEqual(openPlatformSpec.requiresExtensions, []);
  assert.equal(openPlatformSpec.requiresServer, true);
  assert.equal(openPlatformSpec.skipProdFiles, false);
  assert.deepEqual(openPlatformSpec.anchorsExclusionMarkerIds, [
    'OPEN_PLATFORM_DEP',
    'OPEN_PLATFORM_CFG',
    'OPEN_PLATFORM_COMPOSE',
  ]);
  assert.equal(openPlatformSpec.anchorsExclusionPatterns.length, 2);
  assert.deepEqual(openPlatformSpec.runtimeToggleConfigKeys, [
    'ateng.solid.ext.open-platform.enabled',
    'ateng.boot.webhook.enabled',
  ]);
  assert.deepEqual(openPlatformSpec.runtimeToggleEnvVars, ['SOLID_EXT_OPEN_PLATFORM_ENABLED']);
  assert.deepEqual(openPlatformSpec.server.mavenModules, ['ateng-solid-ext-open-platform']);
  assert.equal(openPlatformSpec.server.hostDependencies.length, 2);
  assert.equal(openPlatformSpec.server.extraPaths.length, 6);
  assert.deepEqual(openPlatformSpec.server.classSuffixes, ['ExtOpenPlatformProperties']);
  assert.equal(openPlatformSpec.server.yamlMarkerBlocks.length, 10);
  assert.equal(openPlatformSpec.server.javaMarkerBlocks.length, 2);
  assert.deepEqual(openPlatformSpec.server.gatewayRouteIds, [
    'solid-ext-open-platform-admin',
    'solid-ext-open-platform-ingress',
  ]);
  assert.deepEqual(openPlatformSpec.server.gatewayExcludePaths, ['/open/**']);
  assert.deepEqual(openPlatformSpec.server.securityExcludePaths, []);
  assert.deepEqual(openPlatformSpec.adminWeb.moduleDirs, ['src/modules/ext-open-platform']);
  assert.deepEqual(openPlatformSpec.adminWeb.extraPaths, ['tests/extensions/extOpenPlatformViews.spec.ts']);
  assert.deepEqual(openPlatformSpec.adminWebVben.moduleDirs, ['apps/web-solid/src/modules/ext-open-platform']);
  assert.deepEqual(openPlatformSpec.adminWebVben.cspellWords, ['hmac', 'ssrf', 'whsec']);
  assert.equal(openPlatformSpec.e2e.extraPaths.length, 6);
  assert.deepEqual(openPlatformSpec.compose.markerIds, ['OPEN_PLATFORM_COMPOSE']);
  assert.deepEqual(openPlatformSpec.compose.envVars, [
    'SOLID_EXT_OPEN_PLATFORM_ENABLED',
    'SOLID_EXT_OPEN_PLATFORM_LOG_RETENTION_DAYS',
    'SOLID_EXT_OPEN_PLATFORM_DEFAULT_RL_PER_MIN',
  ]);
  assert.deepEqual(openPlatformSpec.compose.envDefaults, {
    SOLID_EXT_OPEN_PLATFORM_LOG_RETENTION_DAYS: '30',
    SOLID_EXT_OPEN_PLATFORM_DEFAULT_RL_PER_MIN: '600',
  });

  // 验证 removeYamlExcludePaths 同步清空唯一项的 anonymous-only-paths 块，并保留存在兄弟项的块头
  const singleAnonYaml = [
    'ateng:',
    '  cloud:',
    '    gateway:',
    '      security:',
    '        exclude-paths:',
    '          - /admin/auth/login',
    '          - /open/**',
    '        anonymous-only-paths:',
    '          - /open/**',
    '      tenant:',
    '        enabled: true',
  ].join('\n');
  const cleanedSingleAnon = removeYamlExcludePaths(singleAnonYaml, ['/open/**']);
  assert.equal(cleanedSingleAnon.includes('/open/**'), false);
  assert.equal(cleanedSingleAnon.includes('anonymous-only-paths:'), false);
  assert.match(cleanedSingleAnon, /exclude-paths:\n\s+- \/admin\/auth\/login\n\s+tenant:/);

  const multiAnonYaml = [
    '      security:',
    '        anonymous-only-paths:',
    '          - /open/**',
    '          - /public/webhook/**',
  ].join('\n');
  const cleanedMultiAnon = removeYamlExcludePaths(multiAnonYaml, ['/open/**']);
  assert.equal(cleanedMultiAnon.includes('/open/**'), false);
  assert.match(cleanedMultiAnon, /anonymous-only-paths:\n\s+- \/public\/webhook\/\*\*/);

  const buildEnv = (mode, extensions) => {
    const { valid, errors, config } = validateAndNormalizeInput({
      mode,
      topology: 'polyrepo',
      serverMode: 'both',
      adminWebVariant: 'both',
      extensions,
      projectSlug: 'acme-erp',
      javaPackage: mode === 'full' ? 'com.acme.erp' : '',
      brandShortName: 'Acme ERP',
      appTitle: '星辰后台',
    });
    assert.equal(valid, true, errors.join('; '));
    return renderRootDeployEnvExample(deriveIdentity(config));
  };

  const fullAllEnv = buildEnv('full', 'all');
  assert.match(fullAllEnv, /^ACME_ERP_EXT_OPEN_PLATFORM_ENABLED=true$/m);
  assert.match(fullAllEnv, /^ACME_ERP_EXT_OPEN_PLATFORM_LOG_RETENTION_DAYS=30$/m);
  assert.match(fullAllEnv, /^ACME_ERP_EXT_OPEN_PLATFORM_DEFAULT_RL_PER_MIN=600$/m);
  assert.equal(fullAllEnv.includes('SOLID_EXT_OPEN_PLATFORM'), false);

  const fullOpenOnlyEnv = buildEnv('full', 'open-platform');
  assert.match(fullOpenOnlyEnv, /^ACME_ERP_EXT_OPEN_PLATFORM_ENABLED=true$/m);
  assert.match(fullOpenOnlyEnv, /^ACME_ERP_EXT_OPEN_PLATFORM_LOG_RETENTION_DAYS=30$/m);
  assert.match(fullOpenOnlyEnv, /^ACME_ERP_EXT_OPEN_PLATFORM_DEFAULT_RL_PER_MIN=600$/m);
  assert.equal(fullOpenOnlyEnv.includes('EXT_FILE'), false);
  assert.equal(fullOpenOnlyEnv.includes('EXT_NOTICE'), false);
  assert.equal(fullOpenOnlyEnv.includes('EXT_OPENAPI'), false);
  assert.equal(fullOpenOnlyEnv.includes('EXT_AUTH_OTP'), false);
  assert.equal(fullOpenOnlyEnv.includes('EXT_JOB_LOCAL'), false);
  assert.equal(fullOpenOnlyEnv.includes('EXT_AUTH_SOCIAL'), false);
  assert.equal(fullOpenOnlyEnv.includes('EXT_AUTH_MFA'), false);
  assert.equal(fullOpenOnlyEnv.includes('EXT_SCREEN'), false);

  const brandOpenEnv = buildEnv('brand', 'open-platform');
  assert.match(brandOpenEnv, /^SOLID_EXT_OPEN_PLATFORM_ENABLED=true$/m);
  assert.match(brandOpenEnv, /^SOLID_EXT_OPEN_PLATFORM_LOG_RETENTION_DAYS=30$/m);
  assert.match(brandOpenEnv, /^SOLID_EXT_OPEN_PLATFORM_DEFAULT_RL_PER_MIN=600$/m);
  assert.match(brandOpenEnv, /^SOLID_EXT_OPENAPI_ENABLED=false$/m);
  assert.match(brandOpenEnv, /^SOLID_EXT_AUTH_MFA_ENABLED=false$/m);
  assert.match(brandOpenEnv, /^SOLID_EXT_SCREEN_ENABLED=false$/m);

  const brandNoneEnv = buildEnv('brand', 'none');
  assert.match(brandNoneEnv, /^SOLID_EXT_OPEN_PLATFORM_ENABLED=false$/m);
  assert.match(brandNoneEnv, /^SOLID_EXT_OPEN_PLATFORM_LOG_RETENTION_DAYS=30$/m);
  assert.match(brandNoneEnv, /^SOLID_EXT_OPEN_PLATFORM_DEFAULT_RL_PER_MIN=600$/m);
  assert.match(brandNoneEnv, /^SOLID_EXT_SCREEN_ENABLED=false$/m);
});

test('REAL-EXT-16: real workspace prunes open-platform cleanly (without harming ext-openapi) and supports open-platform-only and brand modes', async () => {
  const realRoot = path.resolve(import.meta.dirname, '..', '..', '..');
  if (!fs.existsSync(path.join(realRoot, 'ateng-solid-server', 'ateng-solid-ext-open-platform'))) {
    return;
  }

  const dirNoOpenPlatform = makeTempDir('solid-real-ext-no-open-');
  const dirOpenPlatformOnly = makeTempDir('solid-real-ext-open-only-');
  const dirBrandOpenPlatform = makeTempDir('solid-real-brand-open-');
  try {
    copyRealWorkspaceWithoutHeavyDirs(realRoot, dirNoOpenPlatform);
    copyRealWorkspaceWithoutHeavyDirs(realRoot, dirOpenPlatformOnly);
    copyRealWorkspaceWithoutHeavyDirs(realRoot, dirBrandOpenPlatform);

    // 预置 Spec 8B T6 E2E 路径占位，验证 --mode full --keep-e2e 可精准删除全部 open-platform 专属 E2E 资产
    for (const rel of [
      'e2e/src/clients/ext-open-platform-api-client.ts',
      'e2e/src/core/ext-open-platform-rules.ts',
      'e2e/src/mocks/webhook-mock-receiver.ts',
      'e2e/src/pages/ext-open-platform-actions.ts',
      'e2e/tests/e2e/ext-open-platform.spec.ts',
      'e2e/tests/unit/ext-open-platform-rules.spec.ts',
    ]) {
      writeFile(path.join(dirNoOpenPlatform, rel), 'export const openPlatformFixture = "ateng-solid";\n');
    }

    const prevCwd = process.cwd();
    let resNoOpenPlatform;
    let resOpenPlatformOnly;
    let resBrandOpenPlatform;
    try {
      process.chdir(dirNoOpenPlatform);
      resNoOpenPlatform = await runCli(
        commonCliArgs([
          '--extensions',
          'file,notice,openapi,auth-otp,job-local,auth-social,auth-mfa',
          '--keep-e2e',
          '--allow-prerelease',
        ]),
      );
      process.chdir(dirOpenPlatformOnly);
      resOpenPlatformOnly = await runCli(commonCliArgs(['--extensions', 'open-platform', '--allow-prerelease']));
      process.chdir(dirBrandOpenPlatform);
      resBrandOpenPlatform = await runCli([
        '--mode',
        'brand',
        '--slug',
        'acme-erp',
        '--brand',
        'Acme ERP',
        '--title',
        '星辰后台',
        '--server-mode',
        'both',
        '--admin-web',
        'both',
        '--extensions',
        'open-platform',
        '--allow-prerelease',
        '--force',
        '--no-verify',
        '--json',
      ]);
    } finally {
      process.chdir(prevCwd);
    }

    // 1. 组合 1：裁除 open-platform 并完整保留 Wave 1 ext-openapi 及另外 6 个扩展
    assert.equal(resNoOpenPlatform.exitCode, 0);
    assert.equal(resNoOpenPlatform.report.guardReport.foundationIntegrityOk, true);
    assert.deepEqual(resNoOpenPlatform.report.guardReport.residualHits, []);

    const noOpenSrv = path.join(dirNoOpenPlatform, 'acme-erp-server');
    assert.equal(fs.existsSync(path.join(noOpenSrv, 'ateng-solid-ext-open-platform')), false);
    assert.equal(fs.existsSync(path.join(noOpenSrv, 'acme-erp-ext-open-platform')), false);

    for (const removedTestRel of [
      'acme-erp-bootstrap/src/test/java/com/acme/erp/ExtOpenPlatformLifecycleAndApiIntegrationTest.java',
      'acme-erp-bootstrap/src/test/java/com/acme/erp/ExtOpenPlatformWebhookIntegrationTest.java',
      'acme-erp-cloud/acme-erp-cloud-system/src/test/java/com/acme/erp/cloud/system/CloudSystemExtOpenPlatformAssemblyIntegrationTest.java',
      'acme-erp-cloud/acme-erp-cloud-system/src/test/java/com/acme/erp/cloud/system/CloudSystemExtOpenPlatformEnabledIntegrationTest.java',
      'acme-erp-cloud/acme-erp-cloud-gateway/src/test/java/com/acme/erp/cloud/gateway/CloudGatewayExtOpenPlatformContractTest.java',
      'acme-erp-cloud/acme-erp-cloud-gateway/src/test/java/com/acme/erp/cloud/gateway/CloudGatewayExtOpenPlatformRouteIntegrationTest.java',
    ]) {
      assert.equal(fs.existsSync(path.join(noOpenSrv, removedTestRel)), false);
    }

    for (const pomRel of ['pom.xml', 'acme-erp-bootstrap/pom.xml', 'acme-erp-cloud/acme-erp-cloud-system/pom.xml']) {
      const pomText = fs.readFileSync(path.join(noOpenSrv, pomRel), 'utf8');
      assert.equal(pomText.includes('ext-open-platform'), false);
      assert.equal(pomText.includes('EXT:OPEN_PLATFORM_DEP'), false);
    }

    for (const yamlRel of [
      'acme-erp-bootstrap/src/main/resources/application.yml',
      'acme-erp-bootstrap/src/main/resources/application-prod.yml',
      'acme-erp-bootstrap/src/main/resources/application-local.example.yml',
      'acme-erp-cloud/acme-erp-cloud-system/src/main/resources/application.yml',
      'acme-erp-cloud/acme-erp-cloud-system/src/main/resources/application-prod.yml',
      'acme-erp-cloud/acme-erp-cloud-system/src/main/resources/application-local.example.yml',
      'acme-erp-cloud/acme-erp-cloud-gateway/src/main/resources/application.yml',
      'acme-erp-cloud/application-cloud-local.example.yml',
      'deploy/nacos/acme-erp-cloud-system.yaml',
      'deploy/nacos/acme-erp-cloud-gateway.yaml',
    ]) {
      const yamlText = fs.readFileSync(path.join(noOpenSrv, yamlRel), 'utf8');
      assert.equal(yamlText.includes('EXT:OPEN_PLATFORM_CFG'), false);
      assert.equal(yamlText.includes('open-platform:'), false);
      assert.equal(yamlText.includes('ateng.boot.webhook'), false);
      if (yamlRel.includes('gateway')) {
        // 本组合保留了 file 扩展（含 /public/ext/file/share/** 外链匿名只读白名单），anonymous-only-paths 块应保留文件外链并彻底清除 /open/**
        assert.equal(yamlText.includes('anonymous-only-paths:'), true);
        assert.equal(yamlText.includes('/public/ext/file/share/**'), true);
      } else {
        assert.equal(yamlText.includes('anonymous-only-paths'), false);
      }
      assert.equal(yamlText.includes('/open/**'), false);
      assert.equal(yamlText.includes('/admin/ext/open-platform/'), false);
      assert.equal(yamlText.includes('X-App-Key'), false);
      assert.equal(yamlText.includes('EXT_OPEN_PLATFORM'), false);
    }

    const noOpenRoutesJson = fs.readFileSync(
      path.join(noOpenSrv, 'deploy', 'nacos', 'gateway-routes.json'),
      'utf8',
    );
    assert.equal(noOpenRoutesJson.includes('ext-open-platform'), false);
    assert.equal(noOpenRoutesJson.includes('/open/**'), false);

    for (const gwContractJavaRel of [
      'acme-erp-cloud/acme-erp-cloud-gateway/src/test/java/com/acme/erp/cloud/gateway/CloudConfigTemplatesContractTest.java',
      'acme-erp-cloud/acme-erp-cloud-gateway/src/test/java/com/acme/erp/cloud/gateway/GatewayYamlBaselineTest.java',
    ]) {
      const javaText = fs.readFileSync(path.join(noOpenSrv, gwContractJavaRel), 'utf8');
      assert.equal(javaText.includes('EXT:OPEN_PLATFORM_CFG'), false);
      assert.equal(javaText.includes('/open/**'), false);
      assert.equal(javaText.includes('X-App-Key'), false);
      assert.equal(javaText.includes('ateng.boot.webhook'), false);
      assert.equal(javaText.includes('ext.open-platform'), false);
    }

    assert.equal(
      fs.existsSync(path.join(dirNoOpenPlatform, 'acme-erp-admin-web', 'src', 'modules', 'ext-open-platform')),
      false,
    );
    assert.equal(
      fs.existsSync(
        path.join(dirNoOpenPlatform, 'acme-erp-admin-web', 'tests', 'extensions', 'extOpenPlatformViews.spec.ts'),
      ),
      false,
    );
    assert.equal(
      fs.existsSync(
        path.join(
          dirNoOpenPlatform,
          'acme-erp-admin-web-vben',
          'apps',
          'web-admin',
          'src',
          'modules',
          'ext-open-platform',
        ),
      ),
      false,
    );

    const noOpenVbenCspell = JSON.parse(
      fs.readFileSync(path.join(dirNoOpenPlatform, 'acme-erp-admin-web-vben', 'cspell.json'), 'utf8'),
    );
    for (const removedWord of ['hmac', 'ssrf', 'whsec']) {
      assert.equal(noOpenVbenCspell.words.includes(removedWord), false);
    }
    assert.equal(noOpenVbenCspell.words.includes('satoken'), true);

    const noOpenRootEnv = fs.readFileSync(path.join(dirNoOpenPlatform, 'deploy', 'compose', '.env.example'), 'utf8');
    const noOpenSrvEnv = fs.readFileSync(path.join(noOpenSrv, 'deploy', 'compose', '.env.example'), 'utf8');
    assert.equal(noOpenRootEnv.includes('EXT_OPEN_PLATFORM'), false);
    assert.equal(noOpenRootEnv.includes('EXT:OPEN_PLATFORM_COMPOSE'), false);
    assert.equal(noOpenSrvEnv.includes('EXT:OPEN_PLATFORM_COMPOSE'), false);
    assert.equal(/^[A-Z0-9_]*EXT_OPEN_PLATFORM_/m.test(noOpenSrvEnv), false);

    for (const prunedE2eRel of [
      'e2e/src/clients/ext-open-platform-api-client.ts',
      'e2e/src/core/ext-open-platform-rules.ts',
      'e2e/src/mocks/webhook-mock-receiver.ts',
      'e2e/src/pages/ext-open-platform-actions.ts',
      'e2e/tests/e2e/ext-open-platform.spec.ts',
      'e2e/tests/unit/ext-open-platform-rules.spec.ts',
    ]) {
      assert.equal(fs.existsSync(path.join(dirNoOpenPlatform, prunedE2eRel)), false);
    }
    assert.equal(fs.existsSync(path.join(dirNoOpenPlatform, 'e2e', 'tests', 'e2e', 'ext-file.spec.ts')), true);
    assert.equal(fs.existsSync(path.join(dirNoOpenPlatform, 'e2e', 'tests', 'e2e', 'ext-openapi.spec.ts')), true);

    // 验证 Wave 1 ext-openapi 完整保留零误伤
    assert.equal(fs.existsSync(path.join(noOpenSrv, 'acme-erp-ext-openapi')), true);
    assert.equal(
      fs.existsSync(path.join(dirNoOpenPlatform, 'acme-erp-admin-web', 'src', 'modules', 'ext-openapi')),
      true,
    );
    assert.equal(
      fs.existsSync(
        path.join(dirNoOpenPlatform, 'acme-erp-admin-web', 'tests', 'extensions', 'extOpenApiSlotAndViews.spec.ts'),
      ),
      true,
    );
    assert.equal(
      fs.existsSync(
        path.join(dirNoOpenPlatform, 'acme-erp-admin-web-vben', 'apps', 'web-admin', 'src', 'modules', 'ext-openapi'),
      ),
      true,
    );
    assert.match(noOpenRootEnv, /^ACME_ERP_EXT_OPENAPI_ENABLED=true$/m);

    // 2. 组合 2：--extensions open-platform 仅保留 open-platform 并完整裁除 ext-openapi 与其余 6 个扩展
    assert.equal(resOpenPlatformOnly.exitCode, 0);
    assert.equal(resOpenPlatformOnly.report.guardReport.foundationIntegrityOk, true);
    assert.deepEqual(resOpenPlatformOnly.report.guardReport.residualHits, []);

    const openOnlySrv = path.join(dirOpenPlatformOnly, 'acme-erp-server');
    assert.equal(fs.existsSync(path.join(openOnlySrv, 'acme-erp-ext-open-platform')), true);
    assert.equal(
      fs.existsSync(
        path.join(
          openOnlySrv,
          'acme-erp-ext-open-platform',
          'src',
          'main',
          'java',
          'com',
          'acme',
          'erp',
          'ext',
          'open',
          'platform',
          'properties',
          'AcmeErpExtOpenPlatformProperties.java',
        ),
      ),
      true,
    );
    const openFactories = fs.readFileSync(
      path.join(openOnlySrv, 'acme-erp-ext-open-platform', 'src', 'main', 'resources', 'META-INF', 'spring.factories'),
      'utf8',
    );
    assert.match(openFactories, /com\.acme\.erp\.ext\.open\.platform\.env\.ExtOpenPlatformEnvironmentPostProcessor/);
    const openAutoImports = fs.readFileSync(
      path.join(
        openOnlySrv,
        'acme-erp-ext-open-platform',
        'src',
        'main',
        'resources',
        'META-INF',
        'spring',
        'org.springframework.boot.autoconfigure.AutoConfiguration.imports',
      ),
      'utf8',
    );
    assert.match(openAutoImports, /com\.acme\.erp\.ext\.open\.platform\.autoconfigure\.ExtOpenPlatformAutoConfiguration/);

    const cleanupSchedulerJava = fs.readFileSync(
      path.join(
        openOnlySrv,
        'acme-erp-ext-open-platform',
        'src',
        'main',
        'java',
        'com',
        'acme',
        'erp',
        'ext',
        'open',
        'platform',
        'scheduler',
        'OpenPlatformLogCleanupScheduler.java',
      ),
      'utf8',
    );
    assert.equal(cleanupSchedulerJava.includes('"acme_erp:ext:open-platform:log-cleanup-lock"'), true);

    const nonceSupportJava = fs.readFileSync(
      path.join(
        openOnlySrv,
        'acme-erp-ext-open-platform',
        'src',
        'main',
        'java',
        'com',
        'acme',
        'erp',
        'ext',
        'open',
        'platform',
        'support',
        'OpenPlatformNonceRateLimitSupport.java',
      ),
      'utf8',
    );
    assert.equal(nonceSupportJava.includes('"acme_erp:ext:open:nonce:"'), true);

    for (const removedMod of [
      'acme-erp-ext-file',
      'acme-erp-ext-notice',
      'acme-erp-ext-openapi',
      'acme-erp-ext-auth-otp',
      'acme-erp-ext-job-local',
      'acme-erp-ext-auth-social-api',
      'acme-erp-ext-auth-social-auth',
      'acme-erp-ext-auth-social-storage',
      'acme-erp-ext-auth-mfa-api',
      'acme-erp-ext-auth-mfa-auth',
      'acme-erp-ext-auth-mfa-storage',
      'acme-erp-ext-screen',
    ]) {
      assert.equal(fs.existsSync(path.join(openOnlySrv, removedMod)), false);
    }

    assert.equal(
      fs.existsSync(path.join(dirOpenPlatformOnly, 'acme-erp-admin-web', 'src', 'modules', 'ext-open-platform')),
      true,
    );
    assert.equal(
      fs.existsSync(
        path.join(dirOpenPlatformOnly, 'acme-erp-admin-web', 'tests', 'extensions', 'extOpenPlatformViews.spec.ts'),
      ),
      true,
    );
    assert.equal(
      fs.existsSync(
        path.join(
          dirOpenPlatformOnly,
          'acme-erp-admin-web-vben',
          'apps',
          'web-admin',
          'src',
          'modules',
          'ext-open-platform',
        ),
      ),
      true,
    );
    assert.equal(fs.existsSync(path.join(dirOpenPlatformOnly, 'acme-erp-admin-web', 'src', 'modules', 'ext-openapi')), false);
    assert.equal(
      fs.existsSync(
        path.join(dirOpenPlatformOnly, 'acme-erp-admin-web-vben', 'apps', 'web-admin', 'src', 'modules', 'ext-openapi'),
      ),
      false,
    );

    const openOnlyVbenCspell = JSON.parse(
      fs.readFileSync(path.join(dirOpenPlatformOnly, 'acme-erp-admin-web-vben', 'cspell.json'), 'utf8'),
    );
    for (const keptWord of ['hmac', 'satoken', 'ssrf', 'whsec']) {
      assert.equal(openOnlyVbenCspell.words.includes(keptWord), true);
    }

    const openOnlyRoutes = JSON.parse(
      fs.readFileSync(path.join(openOnlySrv, 'deploy', 'nacos', 'gateway-routes.json'), 'utf8'),
    );
    assert.equal(openOnlyRoutes.some(r => r.id === 'acme-erp-ext-open-platform-admin'), true);
    assert.equal(openOnlyRoutes.some(r => r.id === 'acme-erp-ext-open-platform-ingress'), true);
    assert.equal(openOnlyRoutes.some(r => String(r.id).includes('ext-file')), false);
    assert.equal(openOnlyRoutes.some(r => String(r.id).includes('ext-auth-mfa')), false);

    const openOnlyRootEnv = fs.readFileSync(
      path.join(dirOpenPlatformOnly, 'deploy', 'compose', '.env.example'),
      'utf8',
    );
    assert.match(openOnlyRootEnv, /^ACME_ERP_EXT_OPEN_PLATFORM_ENABLED=true$/m);
    assert.match(openOnlyRootEnv, /^ACME_ERP_EXT_OPEN_PLATFORM_LOG_RETENTION_DAYS=30$/m);
    assert.match(openOnlyRootEnv, /^ACME_ERP_EXT_OPEN_PLATFORM_DEFAULT_RL_PER_MIN=600$/m);
    assert.equal(openOnlyRootEnv.includes('EXT_FILE'), false);
    assert.equal(openOnlyRootEnv.includes('EXT_NOTICE'), false);
    assert.equal(openOnlyRootEnv.includes('EXT_OPENAPI'), false);
    assert.equal(openOnlyRootEnv.includes('EXT_AUTH_OTP'), false);
    assert.equal(openOnlyRootEnv.includes('EXT_JOB_LOCAL'), false);
    assert.equal(openOnlyRootEnv.includes('EXT_AUTH_SOCIAL'), false);
    assert.equal(openOnlyRootEnv.includes('EXT_AUTH_MFA'), false);
    assert.equal(openOnlyRootEnv.includes('EXT_SCREEN'), false);

    // 3. 组合 3：--mode brand --extensions open-platform 精确切换开关并保持其余扩展关闭
    assert.equal(resBrandOpenPlatform.exitCode, 0);
    assert.equal(resBrandOpenPlatform.report.guardReport.foundationIntegrityOk, true);
    assert.deepEqual(resBrandOpenPlatform.report.guardReport.residualHits, []);

    const brandOpenSrv = path.join(dirBrandOpenPlatform, 'ateng-solid-server');
    for (const openYmlRel of [
      'ateng-solid-bootstrap/src/main/resources/application.yml',
      'ateng-solid-cloud/ateng-solid-cloud-system/src/main/resources/application.yml',
      'deploy/nacos/ateng-solid-cloud-system.yaml',
    ]) {
      const ymlText = fs.readFileSync(path.join(brandOpenSrv, openYmlRel), 'utf8');
      assert.match(
        ymlText,
        /webhook:\s*\r?\n\s*enabled:\s*\$\{SOLID_EXT_OPEN_PLATFORM_ENABLED:\$\{ateng\.solid\.ext\.open-platform\.enabled:false\}\}/,
      );
      assert.match(
        ymlText,
        /open-platform:\s*\r?\n(?:\s*#[^\r\n]*\r?\n)*\s*enabled:\s*\$\{SOLID_EXT_OPEN_PLATFORM_ENABLED:true\}/,
      );
    }

    for (const envPath of [
      path.join(dirBrandOpenPlatform, 'deploy', 'compose', '.env.example'),
      path.join(brandOpenSrv, 'deploy', 'compose', '.env.example'),
    ]) {
      const envContent = fs.readFileSync(envPath, 'utf8');
      assert.match(envContent, /^SOLID_EXT_OPEN_PLATFORM_ENABLED=true$/m);
      assert.match(envContent, /^SOLID_EXT_OPEN_PLATFORM_LOG_RETENTION_DAYS=30$/m);
      assert.match(envContent, /^SOLID_EXT_OPEN_PLATFORM_DEFAULT_RL_PER_MIN=600$/m);
      assert.match(envContent, /^SOLID_EXT_FILE_ENABLED=false$/m);
      assert.match(envContent, /^SOLID_EXT_NOTICE_ENABLED=false$/m);
      assert.match(envContent, /^SOLID_EXT_OPENAPI_ENABLED=false$/m);
      assert.match(envContent, /^SOLID_EXT_AUTH_OTP_ENABLED=false$/m);
      assert.match(envContent, /^SOLID_EXT_JOB_LOCAL_ENABLED=false$/m);
      assert.match(envContent, /^SOLID_EXT_AUTH_SOCIAL_ENABLED=false$/m);
      assert.match(envContent, /^SOLID_SOCIAL_BOOT_ENABLED=false$/m);
      assert.match(envContent, /^SOLID_EXT_AUTH_MFA_ENABLED=false$/m);
      assert.match(envContent, /^SOLID_EXT_SCREEN_ENABLED=false$/m);
    }
  } finally {
    fs.rmSync(dirNoOpenPlatform, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    fs.rmSync(dirOpenPlatformOnly, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    fs.rmSync(dirBrandOpenPlatform, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  }
});

test('REAL-EXT-17: SHARED_FOUNDATION_ASSETS refcount resolver, screen manifest, Nginx marker strip, and env rendering work cleanly', () => {
  const realtimeAsset = SHARED_FOUNDATION_ASSETS.find(asset => asset.id === 'realtime');
  assert.ok(realtimeAsset);
  assert.deepEqual(realtimeAsset.owners, ['notice', 'screen']);
  assert.deepEqual(realtimeAsset.anchorsExclusionMarkerIds, ['REALTIME_SHARED_DEP', 'REALTIME_SHARED_CFG']);
  assert.equal(realtimeAsset.anchorsExclusionPatterns.length, 2);
  assert.equal(realtimeAsset.hostDependencies.length, 2);
  assert.equal(realtimeAsset.yamlMarkerBlocks.length, 6);

  // notice × screen、auth-otp × message、auth-mfa × pay、ai × document 与 ai × portal 引用计数归零判定
  assert.deepEqual(resolvePrunedSharedAssets(['notice', 'auth-otp', 'auth-mfa', 'document', 'portal']), []);
  assert.deepEqual(resolvePrunedSharedAssets(['screen', 'message', 'pay', 'ai']), []);
  assert.deepEqual(
    resolvePrunedSharedAssets(['notice', 'screen', 'auth-otp', 'message', 'auth-mfa', 'pay', 'document', 'portal']),
    [],
  );
  assert.deepEqual(
    resolvePrunedSharedAssets(['notice', 'auth-mfa', 'document', 'portal']).map(a => a.id),
    ['sms-mail'],
  );
  assert.deepEqual(
    resolvePrunedSharedAssets(['auth-otp', 'pay', 'ai']).map(a => a.id),
    ['realtime'],
  );
  assert.deepEqual(
    resolvePrunedSharedAssets(['file', 'openapi']).map(a => a.id),
    ['realtime', 'sms-mail', 'barcode-qrcode', 'document', 'vben-markdown-sanitize'],
  );
  assert.deepEqual(
    resolvePrunedSharedAssets([]).map(a => a.id),
    ['realtime', 'sms-mail', 'barcode-qrcode', 'document', 'vben-markdown-sanitize'],
  );
  assert.deepEqual(resolvePrunedSharedAssets(['alpha'], SHARED_FOUNDATION_ASSETS, { allExtensionIds: ['alpha', 'beta'] }), []);

  // 多共享底座共存无冲突扩展示意
  const multiSharedAssets = [
    ...SHARED_FOUNDATION_ASSETS,
    {
      id: 'custom-shared',
      label: '自定义双扩展共享资产',
      owners: ['file', 'openapi'],
      hostDependencies: [],
      yamlMarkerBlocks: [],
    },
  ];
  assert.deepEqual(
    resolvePrunedSharedAssets(['auth-otp', 'screen', 'auth-mfa', 'document', 'portal', 'file'], multiSharedAssets),
    [],
  );
  assert.deepEqual(
    resolvePrunedSharedAssets(['screen', 'message', 'pay', 'ai'], multiSharedAssets).map(a => a.id),
    ['custom-shared'],
  );
  assert.deepEqual(
    resolvePrunedSharedAssets(['job-local'], multiSharedAssets).map(a => a.id),
    ['realtime', 'sms-mail', 'barcode-qrcode', 'document', 'vben-markdown-sanitize', 'custom-shared'],
  );

  // screen 扩展声明校验
  const screenSpec = OFFICIAL_EXTENSIONS.find(spec => spec.id === 'screen');
  assert.ok(screenSpec);
  assert.deepEqual(screenSpec.requiresExtensions, []);
  assert.equal(screenSpec.requiresServer, true);
  assert.equal(screenSpec.skipProdFiles, false);
  assert.deepEqual(screenSpec.anchorsExclusionMarkerIds, [
    'SCREEN_DEP',
    'SCREEN_CFG',
    'SCREEN_PROXY',
    'SCREEN_COMPOSE',
  ]);
  assert.deepEqual(screenSpec.runtimeToggleConfigKeys, [
    'ateng.solid.ext.screen.enabled',
    'ateng.solid.ext.screen.realtime-enabled',
  ]);
  assert.deepEqual(screenSpec.runtimeToggleEnvVars, [
    'SOLID_EXT_SCREEN_ENABLED',
    'SOLID_EXT_SCREEN_REALTIME_ENABLED',
  ]);
  assert.deepEqual(screenSpec.server.mavenModules, ['ateng-solid-ext-screen']);
  assert.equal(screenSpec.server.hostDependencies.length, 2);
  assert.equal(screenSpec.server.extraPaths.length, 5);
  assert.deepEqual(screenSpec.server.classSuffixes, ['ExtScreenProperties', 'MetricDataProvider']);
  assert.equal(screenSpec.server.yamlMarkerBlocks.length, 12);
  assert.equal(screenSpec.server.javaMarkerBlocks.length, 2);
  assert.deepEqual(screenSpec.server.gatewayRouteIds, [
    'solid-ext-screen-ws',
    'solid-ext-screen-public',
    'solid-ext-screen',
  ]);
  assert.deepEqual(screenSpec.server.gatewayExcludePaths, ['/admin/ext/screen/ws', '/public/ext/screen/**']);
  assert.deepEqual(screenSpec.server.securityExcludePaths, ['/admin/ext/screen/ws']);
  assert.deepEqual(screenSpec.adminWeb.moduleDirs, ['src/modules/ext-screen']);
  assert.deepEqual(screenSpec.adminWeb.extraPaths, ['tests/extensions/extScreenViews.spec.ts']);
  assert.deepEqual(screenSpec.adminWeb.jsMarkerBlocks, [{ fileRelPath: 'vite.config.ts', markerId: 'SCREEN_PROXY' }]);
  assert.deepEqual(screenSpec.adminWeb.nginxMarkerBlocks, [
    { fileRelPath: 'deploy/docker/default.conf.template', markerId: 'SCREEN_PROXY' },
  ]);
  assert.deepEqual(screenSpec.adminWeb.packageDependencies, [
    '@atengk/grid-layout-vue',
    '@atengk/echarts-vue',
    'echarts',
  ]);
  assert.deepEqual(screenSpec.adminWebVben.moduleDirs, ['apps/web-solid/src/modules/ext-screen']);
  assert.deepEqual(screenSpec.adminWebVben.jsMarkerBlocks, [
    { fileRelPath: 'apps/web-solid/vite.config.ts', markerId: 'SCREEN_PROXY' },
  ]);
  assert.deepEqual(screenSpec.adminWebVben.nginxMarkerBlocks, [
    { fileRelPath: 'deploy/docker/default.conf.template', markerId: 'SCREEN_PROXY' },
  ]);
  assert.deepEqual(screenSpec.adminWebVben.cspellWords, ['droppable', 'gridstack', 'passcode', 'rtkt', 'scalebox']);
  assert.equal(screenSpec.e2e.extraPaths.length, 6);
  assert.deepEqual(screenSpec.compose.markerIds, ['SCREEN_COMPOSE']);
  assert.deepEqual(screenSpec.compose.envVars, [
    'SOLID_EXT_SCREEN_ENABLED',
    'SOLID_EXT_SCREEN_REALTIME_ENABLED',
    'SOLID_EXT_SCREEN_DEMO_METRICS_ENABLED',
  ]);
  assert.deepEqual(screenSpec.compose.envDefaults, {
    SOLID_EXT_SCREEN_DEMO_METRICS_ENABLED: 'false',
  });

  // Nginx .template 注释围栏剥离校验
  const nginxSample = [
    '  location = /admin/ext/notice/stream {',
    '    proxy_pass ${API_UPSTREAM};',
    '  }',
    '',
    '  # === EXT:SCREEN_PROXY:START ===',
    '  location = /admin/ext/screen/ws {',
    '    proxy_pass ${API_UPSTREAM};',
    '  }',
    '  location = /public/ext/screen/ws {',
    '    proxy_pass ${API_UPSTREAM};',
    '  }',
    '  location ^~ /public/ext/screen/ {',
    '    proxy_pass ${API_UPSTREAM};',
    '  }',
    '  # === EXT:SCREEN_PROXY:END ===',
    '',
    '  location ^~ /admin/ {',
    '    proxy_pass ${API_UPSTREAM};',
    '  }',
  ].join('\n');
  const strippedNginx = stripYamlMarkerBlocks(nginxSample, ['SCREEN_PROXY']);
  assert.equal(strippedNginx.includes('EXT:SCREEN_PROXY'), false);
  assert.equal(strippedNginx.includes('/admin/ext/screen/ws'), false);
  assert.equal(strippedNginx.includes('/public/ext/screen/'), false);
  assert.equal(strippedNginx.includes('/admin/ext/notice/stream'), true);
  assert.equal(strippedNginx.includes('location ^~ /admin/'), true);

  // Compose Env 渲染四态校验
  const buildEnv = (mode, extensions) => {
    const { valid, errors, config } = validateAndNormalizeInput({
      mode,
      topology: 'polyrepo',
      serverMode: 'both',
      adminWebVariant: 'both',
      extensions,
      projectSlug: 'acme-erp',
      javaPackage: mode === 'full' ? 'com.acme.erp' : '',
      brandShortName: 'Acme ERP',
      appTitle: '星辰后台',
    });
    assert.equal(valid, true, errors.join('; '));
    return renderRootDeployEnvExample(deriveIdentity(config));
  };

  const fullAllEnv = buildEnv('full', 'all');
  assert.match(fullAllEnv, /^ACME_ERP_EXT_SCREEN_ENABLED=true$/m);
  assert.match(fullAllEnv, /^ACME_ERP_EXT_SCREEN_REALTIME_ENABLED=true$/m);
  assert.match(fullAllEnv, /^ACME_ERP_EXT_SCREEN_DEMO_METRICS_ENABLED=false$/m);

  const fullScreenOnlyEnv = buildEnv('full', 'screen');
  assert.match(fullScreenOnlyEnv, /^ACME_ERP_EXT_SCREEN_ENABLED=true$/m);
  assert.match(fullScreenOnlyEnv, /^ACME_ERP_EXT_SCREEN_REALTIME_ENABLED=true$/m);
  assert.match(fullScreenOnlyEnv, /^ACME_ERP_EXT_SCREEN_DEMO_METRICS_ENABLED=false$/m);
  assert.equal(fullScreenOnlyEnv.includes('EXT_NOTICE'), false);

  const brandScreenEnv = buildEnv('brand', 'screen');
  assert.match(brandScreenEnv, /^SOLID_EXT_SCREEN_ENABLED=true$/m);
  assert.match(brandScreenEnv, /^SOLID_EXT_SCREEN_REALTIME_ENABLED=true$/m);
  assert.match(brandScreenEnv, /^SOLID_EXT_SCREEN_DEMO_METRICS_ENABLED=false$/m);
  assert.match(brandScreenEnv, /^SOLID_EXT_NOTICE_ENABLED=false$/m);
  assert.match(brandScreenEnv, /^SOLID_EXT_NOTICE_REALTIME_ENABLED=false$/m);
});

test('REAL-EXT-18: real workspace 4-state notice × screen matrix passes full pruning and SHARED_FOUNDATION_ASSETS refcount guards', async () => {
  const realRoot = path.resolve(import.meta.dirname, '..', '..', '..');
  if (!fs.existsSync(path.join(realRoot, 'ateng-solid-server', 'ateng-solid-ext-screen'))) {
    return;
  }

  const dirScreenOnlyRt = makeTempDir('solid-real-rt-screen-only-');
  const dirNoticeOnlyRt = makeTempDir('solid-real-rt-notice-only-');
  const dirZeroRt = makeTempDir('solid-real-rt-zero-');
  const dirAllRt = makeTempDir('solid-real-rt-all-');

  try {
    copyRealWorkspaceWithoutHeavyDirs(realRoot, dirScreenOnlyRt);
    copyRealWorkspaceWithoutHeavyDirs(realRoot, dirNoticeOnlyRt);
    copyRealWorkspaceWithoutHeavyDirs(realRoot, dirZeroRt);
    copyRealWorkspaceWithoutHeavyDirs(realRoot, dirAllRt);

    const e2eScreenFixtures = [
      'e2e/src/clients/ext-screen-api-client.ts',
      'e2e/src/core/ext-screen-rules.ts',
      'e2e/src/pages/ext-screen-actions.ts',
      'e2e/tests/e2e/ext-screen.spec.ts',
      'e2e/tests/e2e/ext-screen-degraded.spec.ts',
      'e2e/tests/unit/ext-screen-rules.spec.ts',
    ];
    for (const targetDir of [dirNoticeOnlyRt, dirZeroRt]) {
      for (const rel of e2eScreenFixtures) {
        writeFile(path.join(targetDir, rel), 'export const screenE2eFixture = "ateng-solid";\n');
      }
    }

    const prevCwd = process.cwd();
    let resScreenOnlyRt;
    let resNoticeOnlyRt;
    let resZeroRt;
    let resAllRt;
    try {
      process.chdir(dirScreenOnlyRt);
      resScreenOnlyRt = await runCli(
        commonCliArgs([
          '--extensions',
          'file,openapi,auth-otp,job-local,auth-social,auth-mfa,open-platform,screen',
          '--keep-e2e',
          '--allow-prerelease',
        ]),
      );
      process.chdir(dirNoticeOnlyRt);
      resNoticeOnlyRt = await runCli(
        commonCliArgs([
          '--extensions',
          'file,notice,openapi,auth-otp,job-local,auth-social,auth-mfa,open-platform',
          '--keep-e2e',
          '--allow-prerelease',
        ]),
      );
      process.chdir(dirZeroRt);
      resZeroRt = await runCli(
        commonCliArgs([
          '--extensions',
          'file,openapi,auth-otp,job-local,auth-social,auth-mfa,open-platform',
          '--keep-e2e',
          '--allow-prerelease',
        ]),
      );
      process.chdir(dirAllRt);
      resAllRt = await runCli(commonCliArgs(['--extensions', 'all', '--allow-prerelease']));
    } finally {
      process.chdir(prevCwd);
    }

    // 1. 组合 1：单裁 notice（保留 screen）-> 保留 ateng-boot-realtime 与 REALTIME_SHARED_*，仅清除 notice
    assert.equal(resScreenOnlyRt.exitCode, 0);
    assert.equal(resScreenOnlyRt.report.guardReport.foundationIntegrityOk, true);
    assert.deepEqual(resScreenOnlyRt.report.guardReport.residualHits, []);
    assert.deepEqual(
      [...resScreenOnlyRt.report.stackProfile.prunedSharedAssets].sort(),
      ['document', 'vben-markdown-sanitize'],
    );

    const srvScreenOnly = path.join(dirScreenOnlyRt, 'acme-erp-server');
    assert.equal(fs.existsSync(path.join(srvScreenOnly, 'ateng-solid-ext-notice')), false);
    assert.equal(fs.existsSync(path.join(srvScreenOnly, 'acme-erp-ext-notice')), false);
    assert.equal(fs.existsSync(path.join(srvScreenOnly, 'acme-erp-ext-screen')), true);
    assert.equal(
      fs.existsSync(
        path.join(
          srvScreenOnly,
          'acme-erp-ext-screen',
          'src',
          'main',
          'java',
          'com',
          'acme',
          'erp',
          'ext',
          'screen',
          'properties',
          'AcmeErpExtScreenProperties.java',
        ),
      ),
      true,
    );
    assert.equal(
      fs.existsSync(
        path.join(
          srvScreenOnly,
          'acme-erp-common',
          'src',
          'main',
          'java',
          'com',
          'acme',
          'erp',
          'common',
          'spi',
          'screen',
          'AcmeErpMetricDataProvider.java',
        ),
      ),
      true,
    );
    const commonAutoImports = fs.readFileSync(
      path.join(
        srvScreenOnly,
        'acme-erp-common',
        'src',
        'main',
        'resources',
        'META-INF',
        'spring',
        'org.springframework.boot.autoconfigure.AutoConfiguration.imports',
      ),
      'utf8',
    );
    assert.match(commonAutoImports, /com\.acme\.erp\.common\.autoconfigure\.ScreenCommonAutoConfiguration/);

    for (const pomRel of ['acme-erp-bootstrap/pom.xml', 'acme-erp-cloud/acme-erp-cloud-system/pom.xml']) {
      const pomText = fs.readFileSync(path.join(srvScreenOnly, pomRel), 'utf8');
      assert.equal(pomText.includes('ateng-boot-realtime'), true);
      assert.equal(pomText.includes('EXT:REALTIME_SHARED_DEP'), true);
      assert.equal(pomText.includes('acme-erp-ext-screen'), true);
      assert.equal(pomText.includes('ext-notice'), false);
      assert.equal(pomText.includes('EXT:NOTICE_DEP'), false);
    }

    for (const sharedYmlRel of [
      'acme-erp-bootstrap/src/main/resources/application.yml',
      'acme-erp-bootstrap/src/main/resources/application-local.example.yml',
      'acme-erp-cloud/acme-erp-cloud-system/src/main/resources/application.yml',
      'acme-erp-cloud/acme-erp-cloud-system/src/main/resources/application-local.example.yml',
      'acme-erp-cloud/application-cloud-local.example.yml',
      'deploy/nacos/acme-erp-cloud-system.yaml',
    ]) {
      const ymlText = fs.readFileSync(path.join(srvScreenOnly, sharedYmlRel), 'utf8');
      assert.equal(ymlText.includes('EXT:REALTIME_SHARED_CFG'), true);
      assert.equal(ymlText.includes('realtime:'), true);
      assert.equal(ymlText.includes('EXT:SCREEN_CFG'), true);
      assert.equal(ymlText.includes('EXT:NOTICE_CFG'), false);
      assert.equal(ymlText.includes('sse:'), false);
    }

    const screenOnlyRoutes = JSON.parse(
      fs.readFileSync(path.join(srvScreenOnly, 'deploy', 'nacos', 'gateway-routes.json'), 'utf8'),
    );
    assert.equal(screenOnlyRoutes.some(r => r.id === 'acme-erp-ext-screen-ws'), true);
    assert.equal(screenOnlyRoutes.some(r => r.id === 'acme-erp-ext-screen-public'), true);
    assert.equal(screenOnlyRoutes.some(r => r.id === 'acme-erp-ext-screen'), true);
    assert.equal(screenOnlyRoutes.some(r => String(r.id).includes('ext-notice')), false);

    assert.equal(
      fs.existsSync(path.join(dirScreenOnlyRt, 'acme-erp-admin-web', 'src', 'modules', 'ext-notice')),
      false,
    );
    assert.equal(
      fs.existsSync(path.join(dirScreenOnlyRt, 'acme-erp-admin-web', 'src', 'modules', 'ext-screen')),
      true,
    );
    assert.equal(
      fs.existsSync(path.join(dirScreenOnlyRt, 'acme-erp-admin-web-vben', 'apps', 'web-admin', 'src', 'modules', 'ext-screen')),
      true,
    );
    const adminWebScreenHelper = fs.readFileSync(
      path.join(dirScreenOnlyRt, 'acme-erp-admin-web', 'src', 'modules', 'ext-screen', 'screenHelper.ts'),
      'utf8',
    );
    const vbenScreenHelper = fs.readFileSync(
      path.join(dirScreenOnlyRt, 'acme-erp-admin-web-vben', 'apps', 'web-admin', 'src', 'modules', 'ext-screen', 'screen-helper.ts'),
      'utf8',
    );
    assert.equal(adminWebScreenHelper.includes("'acme-erp-screen'"), true);
    assert.equal(vbenScreenHelper.includes("'acme-erp-screen'"), true);
    assert.equal(
      fs.readFileSync(path.join(dirScreenOnlyRt, 'acme-erp-admin-web', 'deploy', 'docker', 'default.conf.template'), 'utf8').includes('EXT:SCREEN_PROXY'),
      true,
    );
    assert.equal(
      fs.readFileSync(path.join(dirScreenOnlyRt, 'acme-erp-admin-web-vben', 'deploy', 'docker', 'default.conf.template'), 'utf8').includes('EXT:SCREEN_PROXY'),
      true,
    );

    // 2. 组合 2：单裁 screen（保留 notice）-> 精准净除 screen 与自研端可选 npm 依赖，保留 ateng-boot-realtime 与 ext-notice
    assert.equal(resNoticeOnlyRt.exitCode, 0);
    assert.equal(resNoticeOnlyRt.report.guardReport.foundationIntegrityOk, true);
    assert.deepEqual(resNoticeOnlyRt.report.guardReport.residualHits, []);
    assert.deepEqual(
      [...resNoticeOnlyRt.report.stackProfile.prunedSharedAssets].sort(),
      ['document', 'vben-markdown-sanitize'],
    );

    const srvNoticeOnly = path.join(dirNoticeOnlyRt, 'acme-erp-server');
    assert.equal(fs.existsSync(path.join(srvNoticeOnly, 'ateng-solid-ext-screen')), false);
    assert.equal(fs.existsSync(path.join(srvNoticeOnly, 'acme-erp-ext-screen')), false);
    assert.equal(fs.existsSync(path.join(srvNoticeOnly, 'acme-erp-ext-notice')), true);

    for (const removedScreenTestRel of [
      'acme-erp-bootstrap/src/test/java/com/acme/erp/ExtScreenLifecycleAndApiIntegrationTest.java',
      'acme-erp-bootstrap/src/test/java/com/acme/erp/ExtScreenShareAndRealtimeIntegrationTest.java',
      'acme-erp-cloud/acme-erp-cloud-system/src/test/java/com/acme/erp/cloud/system/CloudSystemExtScreenAssemblyIntegrationTest.java',
      'acme-erp-cloud/acme-erp-cloud-gateway/src/test/java/com/acme/erp/cloud/gateway/CloudGatewayExtScreenContractTest.java',
      'acme-erp-cloud/acme-erp-cloud-gateway/src/test/java/com/acme/erp/cloud/gateway/CloudGatewayExtScreenRouteIntegrationTest.java',
    ]) {
      assert.equal(fs.existsSync(path.join(srvNoticeOnly, removedScreenTestRel)), false);
    }

    for (const pomRel of ['acme-erp-bootstrap/pom.xml', 'acme-erp-cloud/acme-erp-cloud-system/pom.xml']) {
      const pomText = fs.readFileSync(path.join(srvNoticeOnly, pomRel), 'utf8');
      assert.equal(pomText.includes('ateng-boot-realtime'), true);
      assert.equal(pomText.includes('EXT:REALTIME_SHARED_DEP'), true);
      assert.equal(pomText.includes('acme-erp-ext-notice'), true);
      assert.equal(pomText.includes('ext-screen'), false);
      assert.equal(pomText.includes('EXT:SCREEN_DEP'), false);
    }

    for (const screenYmlRel of [
      'acme-erp-bootstrap/src/main/resources/application.yml',
      'acme-erp-bootstrap/src/main/resources/application-dev.yml',
      'acme-erp-bootstrap/src/main/resources/application-prod.yml',
      'acme-erp-bootstrap/src/main/resources/application-local.example.yml',
      'acme-erp-cloud/acme-erp-cloud-system/src/main/resources/application.yml',
      'acme-erp-cloud/acme-erp-cloud-system/src/main/resources/application-dev.yml',
      'acme-erp-cloud/acme-erp-cloud-system/src/main/resources/application-prod.yml',
      'acme-erp-cloud/acme-erp-cloud-system/src/main/resources/application-local.example.yml',
      'acme-erp-cloud/acme-erp-cloud-gateway/src/main/resources/application.yml',
      'acme-erp-cloud/application-cloud-local.example.yml',
      'deploy/nacos/acme-erp-cloud-system.yaml',
      'deploy/nacos/acme-erp-cloud-gateway.yaml',
    ]) {
      const ymlText = fs.readFileSync(path.join(srvNoticeOnly, screenYmlRel), 'utf8');
      assert.equal(ymlText.includes('EXT:SCREEN_CFG'), false);
      assert.equal(ymlText.includes('/admin/ext/screen/ws'), false);
      assert.equal(ymlText.includes('/public/ext/screen/**'), false);
      assert.equal(ymlText.includes('demo-metrics-enabled'), false);
    }
    for (const sharedNoticeYmlRel of [
      'acme-erp-bootstrap/src/main/resources/application.yml',
      'acme-erp-cloud/acme-erp-cloud-system/src/main/resources/application.yml',
      'deploy/nacos/acme-erp-cloud-system.yaml',
    ]) {
      const ymlText = fs.readFileSync(path.join(srvNoticeOnly, sharedNoticeYmlRel), 'utf8');
      assert.equal(ymlText.includes('EXT:REALTIME_SHARED_CFG'), true);
      assert.equal(ymlText.includes('realtime:'), true);
      assert.equal(ymlText.includes('/admin/ext/notice/stream'), true);
    }
    for (const gwYmlRel of [
      'acme-erp-cloud/acme-erp-cloud-gateway/src/main/resources/application.yml',
      'deploy/nacos/acme-erp-cloud-gateway.yaml',
    ]) {
      const gwYmlText = fs.readFileSync(path.join(srvNoticeOnly, gwYmlRel), 'utf8');
      assert.equal(gwYmlText.includes('anonymous-only-paths:'), true);
      assert.equal(gwYmlText.includes('/open/**'), true);
    }

    for (const gwJavaRel of [
      'acme-erp-cloud/acme-erp-cloud-gateway/src/test/java/com/acme/erp/cloud/gateway/CloudConfigTemplatesContractTest.java',
      'acme-erp-cloud/acme-erp-cloud-gateway/src/test/java/com/acme/erp/cloud/gateway/GatewayYamlBaselineTest.java',
    ]) {
      const javaText = fs.readFileSync(path.join(srvNoticeOnly, gwJavaRel), 'utf8');
      assert.equal(javaText.includes('EXT:SCREEN_CFG'), false);
      assert.equal(javaText.includes('/admin/ext/screen/ws'), false);
      assert.equal(javaText.includes('/public/ext/screen/**'), false);
    }
    for (const secJavaRel of [
      'acme-erp-security/src/main/java/com/acme/erp/security/AcmeErpSecurityWebMvcConfigurer.java',
      'acme-erp-security/src/test/java/com/acme/erp/security/AcmeErpSecuritySpiTest.java',
    ]) {
      assert.equal(fs.readFileSync(path.join(srvNoticeOnly, secJavaRel), 'utf8').includes('/admin/ext/screen/ws'), false);
    }

    const noticeOnlyRoutes = JSON.parse(
      fs.readFileSync(path.join(srvNoticeOnly, 'deploy', 'nacos', 'gateway-routes.json'), 'utf8'),
    );
    assert.equal(noticeOnlyRoutes.some(r => r.id === 'acme-erp-ext-notice'), true);
    assert.equal(noticeOnlyRoutes.some(r => r.id === 'acme-erp-ext-notice-stream'), true);
    assert.equal(noticeOnlyRoutes.some(r => String(r.id).includes('ext-screen')), false);

    assert.equal(
      fs.existsSync(path.join(dirNoticeOnlyRt, 'acme-erp-admin-web', 'src', 'modules', 'ext-screen')),
      false,
    );
    assert.equal(
      fs.existsSync(path.join(dirNoticeOnlyRt, 'acme-erp-admin-web', 'tests', 'extensions', 'extScreenViews.spec.ts')),
      false,
    );
    const noticeOnlyAdminPkg = JSON.parse(
      fs.readFileSync(path.join(dirNoticeOnlyRt, 'acme-erp-admin-web', 'package.json'), 'utf8'),
    );
    assert.equal(Object.hasOwn(noticeOnlyAdminPkg.dependencies || {}, '@atengk/grid-layout-vue'), false);
    assert.equal(Object.hasOwn(noticeOnlyAdminPkg.dependencies || {}, '@atengk/echarts-vue'), false);
    assert.equal(Object.hasOwn(noticeOnlyAdminPkg.dependencies || {}, 'echarts'), false);
    assert.equal(Object.hasOwn(noticeOnlyAdminPkg.dependencies || {}, '@atengk/vue'), true);
    assert.equal(Object.hasOwn(noticeOnlyAdminPkg.dependencies || {}, '@atengk/barcode-vue'), true);

    const noticeOnlyAdminVite = fs.readFileSync(path.join(dirNoticeOnlyRt, 'acme-erp-admin-web', 'vite.config.ts'), 'utf8');
    const noticeOnlyAdminNginx = fs.readFileSync(
      path.join(dirNoticeOnlyRt, 'acme-erp-admin-web', 'deploy', 'docker', 'default.conf.template'),
      'utf8',
    );
    assert.equal(noticeOnlyAdminVite.includes('EXT:SCREEN_PROXY'), false);
    assert.equal(noticeOnlyAdminVite.includes('/public/ext/screen'), false);
    assert.equal(noticeOnlyAdminVite.includes('/admin/ext/notice/stream'), true);
    assert.equal(noticeOnlyAdminNginx.includes('EXT:SCREEN_PROXY'), false);
    assert.equal(noticeOnlyAdminNginx.includes('/admin/ext/screen/ws'), false);
    assert.equal(noticeOnlyAdminNginx.includes('/public/ext/screen/'), false);
    assert.equal(noticeOnlyAdminNginx.includes('/admin/ext/notice/stream'), true);

    assert.equal(
      fs.existsSync(
        path.join(dirNoticeOnlyRt, 'acme-erp-admin-web-vben', 'apps', 'web-admin', 'src', 'modules', 'ext-screen'),
      ),
      false,
    );
    const noticeOnlyVbenVite = fs.readFileSync(
      path.join(dirNoticeOnlyRt, 'acme-erp-admin-web-vben', 'apps', 'web-admin', 'vite.config.ts'),
      'utf8',
    );
    const noticeOnlyVbenNginx = fs.readFileSync(
      path.join(dirNoticeOnlyRt, 'acme-erp-admin-web-vben', 'deploy', 'docker', 'default.conf.template'),
      'utf8',
    );
    assert.equal(noticeOnlyVbenVite.includes('EXT:SCREEN_PROXY'), false);
    assert.equal(noticeOnlyVbenVite.includes('/public/ext/screen'), false);
    assert.equal(noticeOnlyVbenNginx.includes('EXT:SCREEN_PROXY'), false);
    assert.equal(noticeOnlyVbenNginx.includes('/public/ext/screen/'), false);

    const noticeOnlyVbenCspell = JSON.parse(
      fs.readFileSync(path.join(dirNoticeOnlyRt, 'acme-erp-admin-web-vben', 'cspell.json'), 'utf8'),
    );
    for (const removedWord of ['droppable', 'gridstack', 'passcode', 'rtkt', 'scalebox']) {
      assert.equal(noticeOnlyVbenCspell.words.includes(removedWord), false);
    }
    assert.equal(noticeOnlyVbenCspell.words.includes('satoken'), true);
    assert.equal(noticeOnlyVbenCspell.words.includes('atengk'), true);

    for (const rel of e2eScreenFixtures) {
      assert.equal(fs.existsSync(path.join(dirNoticeOnlyRt, rel)), false);
    }
    assert.equal(fs.existsSync(path.join(dirNoticeOnlyRt, 'e2e', 'tests', 'e2e', 'ext-notice.spec.ts')), true);

    const noticeOnlyRootEnv = fs.readFileSync(path.join(dirNoticeOnlyRt, 'deploy', 'compose', '.env.example'), 'utf8');
    const noticeOnlySrvEnv = fs.readFileSync(path.join(srvNoticeOnly, 'deploy', 'compose', '.env.example'), 'utf8');
    assert.equal(noticeOnlyRootEnv.includes('EXT_SCREEN'), false);
    assert.equal(noticeOnlyRootEnv.includes('EXT:SCREEN_COMPOSE'), false);
    assert.equal(noticeOnlySrvEnv.includes('EXT:SCREEN_COMPOSE'), false);
    assert.equal(/^[A-Z0-9_]*EXT_SCREEN_/m.test(noticeOnlySrvEnv), false);
    assert.match(noticeOnlyRootEnv, /^ACME_ERP_EXT_NOTICE_ENABLED=true$/m);
    assert.match(noticeOnlyRootEnv, /^ACME_ERP_EXT_NOTICE_REALTIME_ENABLED=true$/m);

    // 3. 组合 3：同时裁剪 notice 与 screen（引用计数归零）-> 彻底净除 ateng-boot-realtime 与全套 REALTIME_SHARED_*
    assert.equal(resZeroRt.exitCode, 0);
    assert.equal(resZeroRt.report.guardReport.foundationIntegrityOk, true);
    assert.deepEqual(resZeroRt.report.guardReport.residualHits, []);
    assert.deepEqual(
      [...resZeroRt.report.stackProfile.prunedSharedAssets].sort(),
      ['document', 'realtime', 'vben-markdown-sanitize'],
    );

    const srvZeroRt = path.join(dirZeroRt, 'acme-erp-server');
    assert.equal(fs.existsSync(path.join(srvZeroRt, 'acme-erp-ext-notice')), false);
    assert.equal(fs.existsSync(path.join(srvZeroRt, 'acme-erp-ext-screen')), false);

    for (const pomRel of ['acme-erp-bootstrap/pom.xml', 'acme-erp-cloud/acme-erp-cloud-system/pom.xml']) {
      const pomText = fs.readFileSync(path.join(srvZeroRt, pomRel), 'utf8');
      assert.equal(pomText.includes('ateng-boot-realtime'), false);
      assert.equal(pomText.includes('EXT:REALTIME_SHARED_DEP'), false);
      assert.equal(pomText.includes('EXT:NOTICE_DEP'), false);
      assert.equal(pomText.includes('EXT:SCREEN_DEP'), false);
    }

    for (const sharedYmlRel of [
      'acme-erp-bootstrap/src/main/resources/application.yml',
      'acme-erp-bootstrap/src/main/resources/application-local.example.yml',
      'acme-erp-cloud/acme-erp-cloud-system/src/main/resources/application.yml',
      'acme-erp-cloud/acme-erp-cloud-system/src/main/resources/application-local.example.yml',
      'acme-erp-cloud/application-cloud-local.example.yml',
      'deploy/nacos/acme-erp-cloud-system.yaml',
    ]) {
      const ymlText = fs.readFileSync(path.join(srvZeroRt, sharedYmlRel), 'utf8');
      assert.equal(ymlText.includes('EXT:REALTIME_SHARED_CFG'), false);
      assert.equal(ymlText.includes('REALTIME_SHARED'), false);
      assert.equal(ymlText.includes('realtime:'), false);
      assert.equal(ymlText.includes('ateng.boot.realtime'), false);
      assert.equal(ymlText.includes('EXT:NOTICE_CFG'), false);
      assert.equal(ymlText.includes('EXT:SCREEN_CFG'), false);
    }
    for (const rel of e2eScreenFixtures) {
      assert.equal(fs.existsSync(path.join(dirZeroRt, rel)), false);
    }

    // 4. 组合 4：全部保留场景 -> notice + screen + ateng-boot-realtime 均完整保留且双红线全绿
    assert.equal(resAllRt.exitCode, 0);
    assert.equal(resAllRt.report.guardReport.foundationIntegrityOk, true);
    assert.deepEqual(resAllRt.report.guardReport.residualHits, []);
    assert.deepEqual(resAllRt.report.stackProfile.prunedSharedAssets, []);

    const srvAllRt = path.join(dirAllRt, 'acme-erp-server');
    assert.equal(fs.existsSync(path.join(srvAllRt, 'acme-erp-ext-notice')), true);
    assert.equal(fs.existsSync(path.join(srvAllRt, 'acme-erp-ext-screen')), true);
    const allBootYml = fs.readFileSync(
      path.join(srvAllRt, 'acme-erp-bootstrap', 'src', 'main', 'resources', 'application.yml'),
      'utf8',
    );
    assert.equal(allBootYml.includes('EXT:REALTIME_SHARED_CFG'), true);
    assert.equal(allBootYml.includes('sse:'), true);
    assert.equal(allBootYml.includes('/public/ext/screen/ws'), true);
    const allAdminPkg = JSON.parse(
      fs.readFileSync(path.join(dirAllRt, 'acme-erp-admin-web', 'package.json'), 'utf8'),
    );
    assert.equal(Object.hasOwn(allAdminPkg.dependencies || {}, '@atengk/grid-layout-vue'), true);
    assert.equal(Object.hasOwn(allAdminPkg.dependencies || {}, '@atengk/echarts-vue'), true);
    assert.equal(Object.hasOwn(allAdminPkg.dependencies || {}, 'echarts'), true);
    assert.equal(
      fs.existsSync(path.join(dirAllRt, 'acme-erp-admin-web', 'src', 'modules', 'ext-screen')),
      true,
    );
    assert.equal(
      fs.existsSync(path.join(dirAllRt, 'acme-erp-admin-web-vben', 'apps', 'web-admin', 'src', 'modules', 'ext-screen')),
      true,
    );
  } finally {
    fs.rmSync(dirScreenOnlyRt, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    fs.rmSync(dirNoticeOnlyRt, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    fs.rmSync(dirZeroRt, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    fs.rmSync(dirAllRt, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  }
});

test('REAL-EXT-19: SHARED_FOUNDATION_ASSETS sms-mail refcount, message manifest, and compose env rendering work cleanly', () => {
  const smsMailAsset = SHARED_FOUNDATION_ASSETS.find(asset => asset.id === 'sms-mail');
  assert.ok(smsMailAsset);
  assert.deepEqual(smsMailAsset.owners, ['auth-otp', 'message', 'member']);
  assert.deepEqual(smsMailAsset.anchorsExclusionMarkerIds, ['SMS_MAIL_SHARED_DEP', 'SMS_MAIL_SHARED_CFG']);
  assert.equal(smsMailAsset.anchorsExclusionPatterns.length, 2);
  assert.equal(smsMailAsset.hostDependencies.length, 6);
  assert.equal(smsMailAsset.yamlMarkerBlocks.length, 9);
  assert.deepEqual(smsMailAsset.javaMarkerBlocks, []);

  // auth-otp × message 四态引用计数归零判定（结合 realtime、barcode-qrcode、document 与 vben-markdown-sanitize）
  assert.deepEqual(resolvePrunedSharedAssets(['notice', 'auth-otp', 'auth-mfa', 'document', 'portal']), []);
  assert.deepEqual(resolvePrunedSharedAssets(['screen', 'message', 'pay', 'ai']), []);
  assert.deepEqual(resolvePrunedSharedAssets(['notice', 'auth-otp', 'message', 'auth-mfa', 'document', 'portal']), []);
  assert.deepEqual(
    resolvePrunedSharedAssets(['notice', 'screen', 'pay', 'document', 'portal']).map(a => a.id),
    ['sms-mail'],
  );
  assert.deepEqual(
    resolvePrunedSharedAssets(['auth-otp', 'auth-mfa', 'document', 'portal']).map(a => a.id),
    ['realtime'],
  );
  assert.deepEqual(
    resolvePrunedSharedAssets(['file', 'openapi']).map(a => a.id),
    ['realtime', 'sms-mail', 'barcode-qrcode', 'document', 'vben-markdown-sanitize'],
  );
  assert.deepEqual(
    resolvePrunedSharedAssets([]).map(a => a.id),
    ['realtime', 'sms-mail', 'barcode-qrcode', 'document', 'vben-markdown-sanitize'],
  );

  // auth-otp 独占 sms/mail 正则必须已清空
  const otpSpec = OFFICIAL_EXTENSIONS.find(spec => spec.id === 'auth-otp');
  assert.ok(otpSpec);
  assert.deepEqual(otpSpec.anchorsExclusionPatterns, []);

  // message 扩展声明校验
  const messageSpec = OFFICIAL_EXTENSIONS.find(spec => spec.id === 'message');
  assert.ok(messageSpec);
  assert.deepEqual(messageSpec.requiresExtensions, []);
  assert.equal(messageSpec.requiresServer, true);
  assert.equal(messageSpec.skipProdFiles, false);
  assert.deepEqual(messageSpec.anchorsExclusionMarkerIds, ['MESSAGE_DEP', 'MESSAGE_CFG', 'MESSAGE_COMPOSE']);
  assert.equal(messageSpec.anchorsExclusionPatterns.length, 2);
  assert.deepEqual(messageSpec.runtimeToggleConfigKeys, ['ateng.solid.ext.message.enabled']);
  assert.deepEqual(messageSpec.runtimeToggleEnvVars, ['SOLID_EXT_MESSAGE_ENABLED']);
  assert.deepEqual(messageSpec.server.mavenModules, ['ateng-solid-ext-message']);
  assert.equal(messageSpec.server.hostDependencies.length, 2);
  assert.equal(messageSpec.server.extraPaths.length, 5);
  assert.deepEqual(messageSpec.server.classSuffixes, ['ExtMessageProperties']);
  assert.equal(messageSpec.server.yamlMarkerBlocks.length, 10);
  assert.equal(messageSpec.server.javaMarkerBlocks.length, 1);
  assert.deepEqual(messageSpec.server.gatewayRouteIds, ['solid-ext-message']);
  assert.deepEqual(messageSpec.server.gatewayExcludePaths, []);
  assert.deepEqual(messageSpec.server.securityExcludePaths, []);
  assert.deepEqual(messageSpec.adminWeb.moduleDirs, ['src/modules/ext-message']);
  assert.deepEqual(messageSpec.adminWeb.extraPaths, ['tests/extensions/extMessageViews.spec.ts']);
  assert.deepEqual(messageSpec.adminWebVben.moduleDirs, ['apps/web-solid/src/modules/ext-message']);
  assert.deepEqual(messageSpec.adminWebVben.cspellWords, [
    'aliyun',
    'chuanglan',
    'cloopen',
    'ctyun',
    'dingtalk',
    'extmsg',
    'feishu',
    'jdcloud',
    'qiniu',
    'retryable',
    'starttls',
    'unisms',
    'wathet',
    'wecom',
    'xoauth',
    'yunpian',
    'zhutong',
  ]);
  assert.equal(messageSpec.e2e.extraPaths.length, 6);
  assert.deepEqual(messageSpec.compose.markerIds, ['MESSAGE_COMPOSE']);
  assert.deepEqual(messageSpec.compose.envVars, [
    'SOLID_EXT_MESSAGE_ENABLED',
    'SOLID_EXT_MESSAGE_ALLOW_PLATFORM_FALLBACK',
  ]);
  assert.deepEqual(messageSpec.compose.envDefaults, {
    SOLID_EXT_MESSAGE_ALLOW_PLATFORM_FALLBACK: 'false',
  });

  // Compose Env 渲染四态校验（含 brand 态下 allow-platform-fallback 安全锁死 false）
  const buildEnv = (mode, extensions) => {
    const { valid, errors, config } = validateAndNormalizeInput({
      mode,
      topology: 'polyrepo',
      serverMode: 'both',
      adminWebVariant: 'both',
      extensions,
      projectSlug: 'acme-erp',
      javaPackage: mode === 'full' ? 'com.acme.erp' : '',
      brandShortName: 'Acme ERP',
      appTitle: '星辰后台',
    });
    assert.equal(valid, true, errors.join('; '));
    return renderRootDeployEnvExample(deriveIdentity(config));
  };

  const fullAllEnv = buildEnv('full', 'all');
  assert.match(fullAllEnv, /^ACME_ERP_EXT_MESSAGE_ENABLED=true$/m);
  assert.match(fullAllEnv, /^ACME_ERP_EXT_MESSAGE_ALLOW_PLATFORM_FALLBACK=false$/m);

  const fullMessageOnlyEnv = buildEnv('full', 'message');
  assert.match(fullMessageOnlyEnv, /^ACME_ERP_EXT_MESSAGE_ENABLED=true$/m);
  assert.match(fullMessageOnlyEnv, /^ACME_ERP_EXT_MESSAGE_ALLOW_PLATFORM_FALLBACK=false$/m);
  assert.equal(fullMessageOnlyEnv.includes('EXT_AUTH_OTP'), false);

  const brandMessageEnv = buildEnv('brand', 'message');
  assert.match(brandMessageEnv, /^SOLID_EXT_MESSAGE_ENABLED=true$/m);
  assert.match(brandMessageEnv, /^SOLID_EXT_MESSAGE_ALLOW_PLATFORM_FALLBACK=false$/m);
  assert.match(brandMessageEnv, /^SOLID_EXT_AUTH_OTP_ENABLED=false$/m);

  const brandNoneEnv = buildEnv('brand', 'none');
  assert.match(brandNoneEnv, /^SOLID_EXT_MESSAGE_ENABLED=false$/m);
  assert.match(brandNoneEnv, /^SOLID_EXT_MESSAGE_ALLOW_PLATFORM_FALLBACK=false$/m);
  assert.match(brandNoneEnv, /^SOLID_EXT_TASK_CENTER_ENABLED=false$/m);
  assert.match(brandNoneEnv, /^SOLID_EXT_TASK_CENTER_UPLOAD_MODE=AUTO$/m);
  assert.match(brandNoneEnv, /^SOLID_EXT_AUDIT_DIFF_ENABLED=false$/m);
  assert.match(brandNoneEnv, /^SOLID_EXT_AUDIT_DIFF_RETENTION_DAYS=180$/m);
  assert.match(brandNoneEnv, /^SOLID_EXT_SSO_SERVER_ENABLED=false$/m);
  assert.match(brandNoneEnv, /^SOLID_EXT_SSO_SERVER_ISSUER=$/m);
  assert.match(brandNoneEnv, /^SOLID_EXT_SSO_SERVER_ADMIN_ORIGIN=http:\/\/localhost:28000$/m);
  assert.match(brandNoneEnv, /^SOLID_EXT_SSO_SERVER_ALLOW_INSECURE_HTTP=false$/m);
  assert.match(brandNoneEnv, /^SOLID_EXT_WORKFLOW_ENABLED=false$/m);
  assert.match(brandNoneEnv, /^SOLID_EXT_WORKFLOW_UPLOAD_MODE=AUTO$/m);
  assert.match(brandNoneEnv, /^SOLID_EXT_WORKFLOW_NOTICE_ENABLED=true$/m);
  assert.match(brandNoneEnv, /^SOLID_EXT_PAY_ENABLED=false$/m);
  assert.match(brandNoneEnv, /^SOLID_EXT_PAY_ALLOW_MOCK_IN_PROD=false$/m);
  assert.match(brandNoneEnv, /^SOLID_EXT_PAY_PUBLIC_NOTIFY_BASE_URL=https:\/\/pay-notify\.example\.com$/m);
  assert.match(brandNoneEnv, /^SOLID_EXT_DOCUMENT_ENABLED=false$/m);
  assert.match(brandNoneEnv, /^SOLID_DOCUMENT_GOTENBERG_ENABLED=false$/m);
  assert.match(brandNoneEnv, /^SOLID_DOCUMENT_GOTENBERG_URL=$/m);
  assert.match(brandNoneEnv, /^SOLID_EXT_I18N_ENABLED=false$/m);
  assert.match(brandNoneEnv, /^SOLID_EXT_AI_ENABLED=false$/m);
  assert.match(brandNoneEnv, /^SOLID_EXT_AI_VECTOR_MODE=db$/m);
  assert.match(brandNoneEnv, /^SOLID_EXT_MEMBER_ENABLED=false$/m);
  assert.match(brandNoneEnv, /^SOLID_EXT_MEMBER_MOCK_LOGIN_ENABLED=false$/m);
  assert.match(brandNoneEnv, /^SOLID_EXT_MEMBER_ALLOW_MOCK_IN_PROD=false$/m);
  assert.match(brandNoneEnv, /^SOLID_EXT_MALL_ENABLED=false$/m);
  assert.match(brandNoneEnv, /^SOLID_EXT_MALL_MOCK_PAY_ENABLED=false$/m);
  assert.match(brandNoneEnv, /^SOLID_EXT_MALL_ALLOW_MOCK_IN_PROD=false$/m);
});

test('REAL-EXT-20: real workspace 4-state auth-otp × message matrix passes full pruning and SHARED_FOUNDATION_ASSETS sms-mail refcount guards', async () => {
  const realRoot = path.resolve(import.meta.dirname, '..', '..', '..');
  if (!fs.existsSync(path.join(realRoot, 'ateng-solid-server', 'ateng-solid-ext-message'))) {
    return;
  }

  const dirMessageOnlySms = makeTempDir('solid-real-sms-msg-only-');
  const dirOtpOnlySms = makeTempDir('solid-real-sms-otp-only-');
  const dirZeroSms = makeTempDir('solid-real-sms-zero-');
  const dirAllSms = makeTempDir('solid-real-sms-all-');

  try {
    copyRealWorkspaceWithoutHeavyDirs(realRoot, dirMessageOnlySms);
    copyRealWorkspaceWithoutHeavyDirs(realRoot, dirOtpOnlySms);
    copyRealWorkspaceWithoutHeavyDirs(realRoot, dirZeroSms);
    copyRealWorkspaceWithoutHeavyDirs(realRoot, dirAllSms);

    const e2eMessageFixtures = [
      'e2e/src/clients/ext-message-api-client.ts',
      'e2e/src/core/ext-message-rules.ts',
      'e2e/src/mocks/message-webhook-mock-receiver.ts',
      'e2e/src/pages/ext-message-actions.ts',
      'e2e/tests/e2e/ext-message.spec.ts',
      'e2e/tests/unit/ext-message-rules.spec.ts',
    ];
    for (const targetDir of [dirOtpOnlySms, dirZeroSms]) {
      for (const rel of e2eMessageFixtures) {
        writeFile(path.join(targetDir, rel), 'export const messageE2eFixture = "ateng-solid";\n');
      }
    }

    const prevCwd = process.cwd();
    let resMessageOnlySms;
    let resOtpOnlySms;
    let resZeroSms;
    let resAllSms;
    try {
      process.chdir(dirMessageOnlySms);
      resMessageOnlySms = await runCli(
        commonCliArgs([
          '--extensions',
          'file,notice,openapi,job-local,auth-social,auth-mfa,open-platform,screen,message',
          '--keep-e2e',
          '--allow-prerelease',
        ]),
      );
      process.chdir(dirOtpOnlySms);
      resOtpOnlySms = await runCli(
        commonCliArgs([
          '--extensions',
          'file,notice,openapi,auth-otp,job-local,auth-social,auth-mfa,open-platform,screen',
          '--keep-e2e',
          '--allow-prerelease',
        ]),
      );
      process.chdir(dirZeroSms);
      resZeroSms = await runCli(
        commonCliArgs([
          '--extensions',
          'file,notice,openapi,job-local,auth-social,auth-mfa,open-platform,screen',
          '--keep-e2e',
          '--allow-prerelease',
        ]),
      );
      process.chdir(dirAllSms);
      resAllSms = await runCli(commonCliArgs(['--extensions', 'all', '--allow-prerelease']));
    } finally {
      process.chdir(prevCwd);
    }

    // 1. 组合 1：单裁 auth-otp（保留 message）-> 保留 ateng-boot-{sms,mail} 与 SMS_MAIL_SHARED_*，仅清除 auth-otp
    assert.equal(resMessageOnlySms.exitCode, 0);
    assert.equal(resMessageOnlySms.report.guardReport.foundationIntegrityOk, true);
    assert.deepEqual(resMessageOnlySms.report.guardReport.residualHits, []);
    assert.deepEqual(
      [...resMessageOnlySms.report.stackProfile.prunedSharedAssets].sort(),
      ['document', 'vben-markdown-sanitize'],
    );

    const srvMessageOnly = path.join(dirMessageOnlySms, 'acme-erp-server');
    assert.equal(fs.existsSync(path.join(srvMessageOnly, 'ateng-solid-ext-auth-otp')), false);
    assert.equal(fs.existsSync(path.join(srvMessageOnly, 'acme-erp-ext-auth-otp')), false);
    assert.equal(fs.existsSync(path.join(srvMessageOnly, 'acme-erp-ext-message')), true);
    assert.equal(
      fs.existsSync(
        path.join(
          srvMessageOnly,
          'acme-erp-ext-message',
          'src',
          'main',
          'java',
          'com',
          'acme',
          'erp',
          'ext',
          'message',
          'properties',
          'AcmeErpExtMessageProperties.java',
        ),
      ),
      true,
    );
    assert.equal(
      fs.existsSync(
        path.join(
          srvMessageOnly,
          'acme-erp-common',
          'src',
          'main',
          'java',
          'com',
          'acme',
          'erp',
          'common',
          'autoconfigure',
          'MessageCommonAutoConfiguration.java',
        ),
      ),
      true,
    );

    for (const pomRel of [
      'acme-erp-bootstrap/pom.xml',
      'acme-erp-cloud/acme-erp-cloud-auth/pom.xml',
      'acme-erp-cloud/acme-erp-cloud-system/pom.xml',
    ]) {
      const pomText = fs.readFileSync(path.join(srvMessageOnly, pomRel), 'utf8');
      assert.equal(pomText.includes('ateng-boot-sms'), true);
      assert.equal(pomText.includes('ateng-boot-mail'), true);
      assert.equal(pomText.includes('EXT:SMS_MAIL_SHARED_DEP'), true);
      assert.equal(pomText.includes('ext-auth-otp'), false);
      assert.equal(pomText.includes('EXT:AUTH_OTP_DEP'), false);
    }
    assert.equal(
      fs.readFileSync(path.join(srvMessageOnly, 'acme-erp-bootstrap/pom.xml'), 'utf8').includes('acme-erp-ext-message'),
      true,
    );
    assert.equal(
      fs
        .readFileSync(path.join(srvMessageOnly, 'acme-erp-cloud/acme-erp-cloud-system/pom.xml'), 'utf8')
        .includes('acme-erp-ext-message'),
      true,
    );

    for (const sharedYmlRel of [
      'acme-erp-bootstrap/src/main/resources/application.yml',
      'acme-erp-bootstrap/src/main/resources/application-local.example.yml',
      'acme-erp-cloud/acme-erp-cloud-auth/src/main/resources/application.yml',
      'acme-erp-cloud/acme-erp-cloud-auth/src/main/resources/application-local.example.yml',
      'acme-erp-cloud/acme-erp-cloud-system/src/main/resources/application.yml',
      'acme-erp-cloud/acme-erp-cloud-system/src/main/resources/application-local.example.yml',
      'acme-erp-cloud/application-cloud-local.example.yml',
      'deploy/nacos/acme-erp-cloud-auth.yaml',
      'deploy/nacos/acme-erp-cloud-system.yaml',
    ]) {
      const ymlText = fs.readFileSync(path.join(srvMessageOnly, sharedYmlRel), 'utf8');
      assert.equal(ymlText.includes('EXT:SMS_MAIL_SHARED_CFG'), true);
      assert.equal(ymlText.includes('EXT:AUTH_OTP_CFG'), false);
    }

    for (const msgYmlRel of [
      'acme-erp-bootstrap/src/main/resources/application.yml',
      'acme-erp-cloud/acme-erp-cloud-system/src/main/resources/application.yml',
      'acme-erp-cloud/acme-erp-cloud-gateway/src/main/resources/application.yml',
      'deploy/nacos/acme-erp-cloud-system.yaml',
      'deploy/nacos/acme-erp-cloud-gateway.yaml',
    ]) {
      assert.equal(fs.readFileSync(path.join(srvMessageOnly, msgYmlRel), 'utf8').includes('EXT:MESSAGE_CFG'), true);
    }

    const msgOnlyRoutes = JSON.parse(
      fs.readFileSync(path.join(srvMessageOnly, 'deploy', 'nacos', 'gateway-routes.json'), 'utf8'),
    );
    assert.equal(msgOnlyRoutes.some(r => r.id === 'acme-erp-ext-message'), true);
    assert.equal(msgOnlyRoutes.some(r => String(r.id).includes('ext-auth-otp')), false);

    assert.equal(
      fs.existsSync(path.join(dirMessageOnlySms, 'acme-erp-admin-web', 'src', 'modules', 'ext-auth-otp')),
      false,
    );
    assert.equal(
      fs.existsSync(path.join(dirMessageOnlySms, 'acme-erp-admin-web', 'src', 'modules', 'ext-message')),
      true,
    );
    assert.equal(
      fs.existsSync(
        path.join(dirMessageOnlySms, 'acme-erp-admin-web-vben', 'apps', 'web-admin', 'src', 'modules', 'ext-message'),
      ),
      true,
    );
    const msgOnlyVbenCspell = JSON.parse(
      fs.readFileSync(path.join(dirMessageOnlySms, 'acme-erp-admin-web-vben', 'cspell.json'), 'utf8'),
    );
    for (const word of ['extmsg', 'retryable', 'dingtalk', 'feishu', 'wecom']) {
      assert.equal(msgOnlyVbenCspell.words.includes(word), true);
    }

    for (const envPath of [
      path.join(dirMessageOnlySms, 'deploy', 'compose', '.env.example'),
      path.join(srvMessageOnly, 'deploy', 'compose', '.env.example'),
    ]) {
      const envText = fs.readFileSync(envPath, 'utf8');
      assert.equal(envText.includes('EXT:AUTH_OTP_COMPOSE'), false);
      assert.equal(envText.includes('EXT_AUTH_OTP'), false);
      assert.match(envText, /^ACME_ERP_EXT_MESSAGE_ENABLED=true$/m);
      assert.match(envText, /^ACME_ERP_EXT_MESSAGE_ALLOW_PLATFORM_FALLBACK=false$/m);
    }

    // 2. 组合 2：单裁 message（保留 auth-otp）-> 精准净除 ext-message 与独占底座 ateng-boot-notification，保留 sms/mail 与 auth-otp
    assert.equal(resOtpOnlySms.exitCode, 0);
    assert.equal(resOtpOnlySms.report.guardReport.foundationIntegrityOk, true);
    assert.deepEqual(resOtpOnlySms.report.guardReport.residualHits, []);
    assert.deepEqual(
      [...resOtpOnlySms.report.stackProfile.prunedSharedAssets].sort(),
      ['document', 'vben-markdown-sanitize'],
    );

    const srvOtpOnly = path.join(dirOtpOnlySms, 'acme-erp-server');
    assert.equal(fs.existsSync(path.join(srvOtpOnly, 'ateng-solid-ext-message')), false);
    assert.equal(fs.existsSync(path.join(srvOtpOnly, 'acme-erp-ext-message')), false);
    assert.equal(fs.existsSync(path.join(srvOtpOnly, 'acme-erp-ext-auth-otp')), true);

    for (const removedMsgTestRel of [
      'acme-erp-bootstrap/src/test/java/com/acme/erp/ExtMessageLifecycleAndApiIntegrationTest.java',
      'acme-erp-bootstrap/src/test/java/com/acme/erp/ExtMessageSendResendAndCleanupIntegrationTest.java',
      'acme-erp-cloud/acme-erp-cloud-system/src/test/java/com/acme/erp/cloud/system/CloudSystemExtMessageAssemblyIntegrationTest.java',
      'acme-erp-cloud/acme-erp-cloud-gateway/src/test/java/com/acme/erp/cloud/gateway/CloudGatewayExtMessageContractTest.java',
      'acme-erp-cloud/acme-erp-cloud-gateway/src/test/java/com/acme/erp/cloud/gateway/CloudGatewayExtMessageRouteIntegrationTest.java',
    ]) {
      assert.equal(fs.existsSync(path.join(srvOtpOnly, removedMsgTestRel)), false);
    }

    for (const pomRel of [
      'acme-erp-bootstrap/pom.xml',
      'acme-erp-cloud/acme-erp-cloud-auth/pom.xml',
      'acme-erp-cloud/acme-erp-cloud-system/pom.xml',
    ]) {
      const pomText = fs.readFileSync(path.join(srvOtpOnly, pomRel), 'utf8');
      assert.equal(pomText.includes('ateng-boot-sms'), true);
      assert.equal(pomText.includes('ateng-boot-mail'), true);
      assert.equal(pomText.includes('EXT:SMS_MAIL_SHARED_DEP'), true);
      assert.equal(pomText.includes('ext-message'), false);
      assert.equal(pomText.includes('EXT:MESSAGE_DEP'), false);
      assert.equal(pomText.includes('ateng-boot-notification'), false);
    }
    assert.equal(
      fs.readFileSync(path.join(srvOtpOnly, 'acme-erp-bootstrap/pom.xml'), 'utf8').includes('acme-erp-ext-auth-otp'),
      true,
    );

    for (const msgYmlRel of [
      'acme-erp-bootstrap/src/main/resources/application.yml',
      'acme-erp-bootstrap/src/main/resources/application-prod.yml',
      'acme-erp-bootstrap/src/main/resources/application-local.example.yml',
      'acme-erp-cloud/acme-erp-cloud-system/src/main/resources/application.yml',
      'acme-erp-cloud/acme-erp-cloud-system/src/main/resources/application-prod.yml',
      'acme-erp-cloud/acme-erp-cloud-system/src/main/resources/application-local.example.yml',
      'acme-erp-cloud/acme-erp-cloud-gateway/src/main/resources/application.yml',
      'acme-erp-cloud/application-cloud-local.example.yml',
      'deploy/nacos/acme-erp-cloud-system.yaml',
      'deploy/nacos/acme-erp-cloud-gateway.yaml',
    ]) {
      const ymlText = fs.readFileSync(path.join(srvOtpOnly, msgYmlRel), 'utf8');
      assert.equal(ymlText.includes('EXT:MESSAGE_CFG'), false);
      assert.equal(ymlText.includes('allow-platform-fallback'), false);
    }

    for (const sharedOtpYmlRel of [
      'acme-erp-bootstrap/src/main/resources/application.yml',
      'acme-erp-cloud/acme-erp-cloud-auth/src/main/resources/application.yml',
      'acme-erp-cloud/acme-erp-cloud-system/src/main/resources/application.yml',
      'deploy/nacos/acme-erp-cloud-auth.yaml',
      'deploy/nacos/acme-erp-cloud-system.yaml',
    ]) {
      assert.equal(
        fs.readFileSync(path.join(srvOtpOnly, sharedOtpYmlRel), 'utf8').includes('EXT:SMS_MAIL_SHARED_CFG'),
        true,
      );
    }

    const gwContractJava = fs.readFileSync(
      path.join(
        srvOtpOnly,
        'acme-erp-cloud/acme-erp-cloud-gateway/src/test/java/com/acme/erp/cloud/gateway/CloudConfigTemplatesContractTest.java',
      ),
      'utf8',
    );
    assert.equal(gwContractJava.includes('EXT:MESSAGE_CFG'), false);
    assert.equal(gwContractJava.includes('ext.message.'), false);

    const otpOnlyRoutes = JSON.parse(
      fs.readFileSync(path.join(srvOtpOnly, 'deploy', 'nacos', 'gateway-routes.json'), 'utf8'),
    );
    assert.equal(otpOnlyRoutes.some(r => r.id === 'acme-erp-ext-auth-otp'), true);
    assert.equal(otpOnlyRoutes.some(r => String(r.id).includes('ext-message')), false);

    assert.equal(fs.existsSync(path.join(dirOtpOnlySms, 'acme-erp-admin-web', 'src', 'modules', 'ext-message')), false);
    assert.equal(
      fs.existsSync(path.join(dirOtpOnlySms, 'acme-erp-admin-web', 'tests', 'extensions', 'extMessageViews.spec.ts')),
      false,
    );
    assert.equal(
      fs.existsSync(
        path.join(dirOtpOnlySms, 'acme-erp-admin-web-vben', 'apps', 'web-admin', 'src', 'modules', 'ext-message'),
      ),
      false,
    );

    const otpOnlyVbenCspell = JSON.parse(
      fs.readFileSync(path.join(dirOtpOnlySms, 'acme-erp-admin-web-vben', 'cspell.json'), 'utf8'),
    );
    for (const removedWord of [
      'aliyun',
      'chuanglan',
      'cloopen',
      'ctyun',
      'extmsg',
      'jdcloud',
      'qiniu',
      'retryable',
      'starttls',
      'unisms',
      'wathet',
      'xoauth',
      'yunpian',
      'zhutong',
    ]) {
      assert.equal(otpOnlyVbenCspell.words.includes(removedWord), false);
    }
    for (const sharedWord of ['dingtalk', 'feishu', 'wecom', 'satoken', 'atengk']) {
      assert.equal(otpOnlyVbenCspell.words.includes(sharedWord), true);
    }

    for (const rel of e2eMessageFixtures) {
      assert.equal(fs.existsSync(path.join(dirOtpOnlySms, rel)), false);
    }

    for (const envPath of [
      path.join(dirOtpOnlySms, 'deploy', 'compose', '.env.example'),
      path.join(srvOtpOnly, 'deploy', 'compose', '.env.example'),
    ]) {
      const envText = fs.readFileSync(envPath, 'utf8');
      assert.equal(envText.includes('EXT:MESSAGE_COMPOSE'), false);
      assert.equal(/^[A-Z0-9_]*EXT_MESSAGE_/m.test(envText), false);
      assert.match(envText, /^ACME_ERP_EXT_AUTH_OTP_ENABLED=true$/m);
    }

    // 3. 组合 3：同时裁剪 auth-otp 与 message（引用计数归零）-> 彻底净除 ateng-boot-{sms,mail,notification} 与全套共享/独占围栏
    assert.equal(resZeroSms.exitCode, 0);
    assert.equal(resZeroSms.report.guardReport.foundationIntegrityOk, true);
    assert.deepEqual(resZeroSms.report.guardReport.residualHits, []);
    assert.deepEqual(
      [...resZeroSms.report.stackProfile.prunedSharedAssets].sort(),
      ['document', 'sms-mail', 'vben-markdown-sanitize'],
    );

    const srvZeroSms = path.join(dirZeroSms, 'acme-erp-server');
    assert.equal(fs.existsSync(path.join(srvZeroSms, 'acme-erp-ext-auth-otp')), false);
    assert.equal(fs.existsSync(path.join(srvZeroSms, 'acme-erp-ext-message')), false);

    for (const pomRel of [
      'acme-erp-bootstrap/pom.xml',
      'acme-erp-cloud/acme-erp-cloud-auth/pom.xml',
      'acme-erp-cloud/acme-erp-cloud-system/pom.xml',
    ]) {
      const pomText = fs.readFileSync(path.join(srvZeroSms, pomRel), 'utf8');
      assert.equal(pomText.includes('ateng-boot-sms'), false);
      assert.equal(pomText.includes('ateng-boot-mail'), false);
      assert.equal(pomText.includes('ateng-boot-notification'), false);
      assert.equal(pomText.includes('EXT:SMS_MAIL_SHARED_DEP'), false);
      assert.equal(pomText.includes('EXT:AUTH_OTP_DEP'), false);
      assert.equal(pomText.includes('EXT:MESSAGE_DEP'), false);
    }

    for (const sharedYmlRel of [
      'acme-erp-bootstrap/src/main/resources/application.yml',
      'acme-erp-bootstrap/src/main/resources/application-local.example.yml',
      'acme-erp-cloud/acme-erp-cloud-auth/src/main/resources/application.yml',
      'acme-erp-cloud/acme-erp-cloud-auth/src/main/resources/application-local.example.yml',
      'acme-erp-cloud/acme-erp-cloud-system/src/main/resources/application.yml',
      'acme-erp-cloud/acme-erp-cloud-system/src/main/resources/application-local.example.yml',
      'acme-erp-cloud/application-cloud-local.example.yml',
      'deploy/nacos/acme-erp-cloud-auth.yaml',
      'deploy/nacos/acme-erp-cloud-system.yaml',
    ]) {
      const ymlText = fs.readFileSync(path.join(srvZeroSms, sharedYmlRel), 'utf8');
      assert.equal(ymlText.includes('EXT:SMS_MAIL_SHARED_CFG'), false);
      assert.equal(ymlText.includes('SMS_MAIL_SHARED'), false);
      assert.equal(ymlText.includes('ateng.boot.sms'), false);
      assert.equal(ymlText.includes('ateng.boot.mail'), false);
      assert.equal(ymlText.includes('EXT:AUTH_OTP_CFG'), false);
      assert.equal(ymlText.includes('EXT:MESSAGE_CFG'), false);
    }

    for (const rel of e2eMessageFixtures) {
      assert.equal(fs.existsSync(path.join(dirZeroSms, rel)), false);
    }
    for (const envPath of [
      path.join(dirZeroSms, 'deploy', 'compose', '.env.example'),
      path.join(srvZeroSms, 'deploy', 'compose', '.env.example'),
    ]) {
      const envText = fs.readFileSync(envPath, 'utf8');
      assert.equal(envText.includes('EXT:AUTH_OTP_COMPOSE'), false);
      assert.equal(envText.includes('EXT:MESSAGE_COMPOSE'), false);
      assert.equal(envText.includes('EXT_AUTH_OTP'), false);
      assert.equal(envText.includes('EXT_MESSAGE'), false);
    }

    // 4. 组合 4：全部保留场景 -> auth-otp + message + ateng-boot-{sms,mail,notification} 均完整保留且双红线全绿
    assert.equal(resAllSms.exitCode, 0);
    assert.equal(resAllSms.report.guardReport.foundationIntegrityOk, true);
    assert.deepEqual(resAllSms.report.guardReport.residualHits, []);
    assert.deepEqual(resAllSms.report.stackProfile.prunedSharedAssets, []);

    const srvAllSms = path.join(dirAllSms, 'acme-erp-server');
    assert.equal(fs.existsSync(path.join(srvAllSms, 'acme-erp-ext-auth-otp')), true);
    assert.equal(fs.existsSync(path.join(srvAllSms, 'acme-erp-ext-message')), true);
    assert.equal(
      fs
        .readFileSync(path.join(srvAllSms, 'acme-erp-bootstrap', 'pom.xml'), 'utf8')
        .includes('EXT:SMS_MAIL_SHARED_DEP'),
      true,
    );
    const allBootYml = fs.readFileSync(
      path.join(srvAllSms, 'acme-erp-bootstrap', 'src', 'main', 'resources', 'application.yml'),
      'utf8',
    );
    assert.equal(allBootYml.includes('EXT:SMS_MAIL_SHARED_CFG'), true);
    assert.equal(allBootYml.includes('EXT:AUTH_OTP_CFG'), true);
    assert.equal(allBootYml.includes('EXT:MESSAGE_CFG'), true);
    assert.equal(
      fs.existsSync(path.join(dirAllSms, 'acme-erp-admin-web', 'src', 'modules', 'ext-message')),
      true,
    );
    assert.equal(
      fs.existsSync(
        path.join(dirAllSms, 'acme-erp-admin-web-vben', 'apps', 'web-admin', 'src', 'modules', 'ext-message'),
      ),
      true,
    );
    for (const envPath of [
      path.join(dirAllSms, 'deploy', 'compose', '.env.example'),
      path.join(srvAllSms, 'deploy', 'compose', '.env.example'),
    ]) {
      const envText = fs.readFileSync(envPath, 'utf8');
      assert.match(envText, /^ACME_ERP_EXT_MESSAGE_ENABLED=true$/m);
      assert.match(envText, /^ACME_ERP_EXT_MESSAGE_ALLOW_PLATFORM_FALLBACK=false$/m);
    }
  } finally {
    fs.rmSync(dirMessageOnlySms, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    fs.rmSync(dirOtpOnlySms, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    fs.rmSync(dirZeroSms, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    fs.rmSync(dirAllSms, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  }
});

test('REAL-EXT-21: OFFICIAL_EXTENSIONS registers task-center cleanly with zero new SHARED_FOUNDATION_ASSETS and renders full/brand compose env defaults', () => {
  // 1. 严禁新增共享底座引用计数条目，与 file 100% 正交独立
  assert.deepEqual(
    SHARED_FOUNDATION_ASSETS.map(asset => asset.id),
    ['realtime', 'sms-mail', 'barcode-qrcode', 'document', 'vben-markdown-sanitize'],
  );
  assert.deepEqual(
    resolvePrunedSharedAssets(['task-center']).map(asset => asset.id),
    ['realtime', 'sms-mail', 'barcode-qrcode', 'document', 'vben-markdown-sanitize'],
  );
  assert.deepEqual(
    resolvePrunedSharedAssets(['file', 'task-center']).map(asset => asset.id),
    ['realtime', 'sms-mail', 'barcode-qrcode', 'document', 'vben-markdown-sanitize'],
  );

  // 2. task-center 声明式清单字段完整性校验
  const taskCenterSpec = OFFICIAL_EXTENSIONS.find(spec => spec.id === 'task-center');
  assert.ok(taskCenterSpec);
  assert.deepEqual(taskCenterSpec.requiresExtensions, []);
  assert.equal(taskCenterSpec.requiresServer, true);
  assert.equal(taskCenterSpec.skipProdFiles, false);
  assert.deepEqual(taskCenterSpec.anchorsExclusionMarkerIds, [
    'TASK_CENTER_DEP',
    'TASK_CENTER_CFG',
    'TASK_CENTER_COMPOSE',
  ]);
  assert.equal(taskCenterSpec.anchorsExclusionPatterns.length, 2);
  assert.deepEqual(taskCenterSpec.runtimeToggleConfigKeys, ['ateng.solid.ext.task-center.enabled']);
  assert.deepEqual(taskCenterSpec.runtimeToggleEnvVars, ['SOLID_EXT_TASK_CENTER_ENABLED']);
  assert.deepEqual(taskCenterSpec.server.mavenModules, ['ateng-solid-ext-task-center']);
  assert.equal(taskCenterSpec.server.hostDependencies.length, 2);
  assert.equal(taskCenterSpec.server.extraPaths.length, 6);
  assert.deepEqual(taskCenterSpec.server.classSuffixes, ['ExtTaskCenterProperties', 'ExtTaskCenterPropertiesTest']);
  assert.equal(taskCenterSpec.server.yamlMarkerBlocks.length, 8);
  assert.equal(taskCenterSpec.server.javaMarkerBlocks.length, 1);
  assert.deepEqual(taskCenterSpec.server.gatewayRouteIds, ['solid-ext-task-center']);
  assert.equal(taskCenterSpec.server.gatewayRouteIds.includes('solid-storage-local'), false);
  assert.deepEqual(taskCenterSpec.server.gatewayExcludePaths, []);
  assert.deepEqual(taskCenterSpec.server.securityExcludePaths, []);
  assert.deepEqual(taskCenterSpec.adminWeb.moduleDirs, ['src/modules/ext-task-center']);
  assert.deepEqual(taskCenterSpec.adminWeb.extraPaths, ['tests/extensions/extTaskCenterViews.spec.ts']);
  assert.deepEqual(taskCenterSpec.adminWebVben.moduleDirs, ['apps/web-solid/src/modules/ext-task-center']);
  assert.deepEqual(taskCenterSpec.adminWebVben.cspellWords, ['taskcenter']);
  assert.equal(taskCenterSpec.e2e.extraPaths.length, 5);
  assert.deepEqual(taskCenterSpec.compose.markerIds, ['TASK_CENTER_COMPOSE']);
  assert.deepEqual(taskCenterSpec.compose.envVars, [
    'SOLID_EXT_TASK_CENTER_ENABLED',
    'SOLID_EXT_TASK_CENTER_UPLOAD_MODE',
  ]);
  assert.deepEqual(taskCenterSpec.compose.envDefaults, {
    SOLID_EXT_TASK_CENTER_UPLOAD_MODE: 'AUTO',
  });

  // 3. Compose Env 五态渲染与 file × task-center 正交隔离校验
  const buildEnv = (mode, extensions) => {
    const { valid, errors, config } = validateAndNormalizeInput({
      mode,
      topology: 'polyrepo',
      serverMode: 'both',
      adminWebVariant: 'both',
      extensions,
      projectSlug: 'acme-erp',
      javaPackage: mode === 'full' ? 'com.acme.erp' : '',
      brandShortName: 'Acme ERP',
      appTitle: '星辰后台',
    });
    assert.equal(valid, true, errors.join('; '));
    return renderRootDeployEnvExample(deriveIdentity(config));
  };

  const fullAllEnv = buildEnv('full', 'all');
  assert.match(fullAllEnv, /^ACME_ERP_EXT_TASK_CENTER_ENABLED=true$/m);
  assert.match(fullAllEnv, /^ACME_ERP_EXT_TASK_CENTER_UPLOAD_MODE=AUTO$/m);
  assert.match(fullAllEnv, /^ACME_ERP_EXT_FILE_ENABLED=true$/m);
  assert.match(fullAllEnv, /^ACME_ERP_S3_PRESIGN_ENDPOINT=$/m);

  const fullTaskCenterOnlyEnv = buildEnv('full', 'task-center');
  assert.match(fullTaskCenterOnlyEnv, /^ACME_ERP_EXT_TASK_CENTER_ENABLED=true$/m);
  assert.match(fullTaskCenterOnlyEnv, /^ACME_ERP_EXT_TASK_CENTER_UPLOAD_MODE=AUTO$/m);
  assert.match(fullTaskCenterOnlyEnv, /^ACME_ERP_S3_PRESIGN_ENDPOINT=$/m);
  assert.equal(fullTaskCenterOnlyEnv.includes('EXT_FILE'), false);

  const fullFileOnlyEnv = buildEnv('full', 'file');
  assert.match(fullFileOnlyEnv, /^ACME_ERP_EXT_FILE_ENABLED=true$/m);
  assert.match(fullFileOnlyEnv, /^ACME_ERP_S3_PRESIGN_ENDPOINT=$/m);
  assert.equal(fullFileOnlyEnv.includes('EXT_TASK_CENTER'), false);

  const brandTaskCenterEnv = buildEnv('brand', 'task-center');
  assert.match(brandTaskCenterEnv, /^SOLID_EXT_TASK_CENTER_ENABLED=true$/m);
  assert.match(brandTaskCenterEnv, /^SOLID_EXT_TASK_CENTER_UPLOAD_MODE=AUTO$/m);
  assert.match(brandTaskCenterEnv, /^SOLID_EXT_FILE_ENABLED=false$/m);
  assert.match(brandTaskCenterEnv, /^SOLID_S3_PRESIGN_ENDPOINT=$/m);

  const brandNoneEnv = buildEnv('brand', 'none');
  assert.match(brandNoneEnv, /^SOLID_EXT_TASK_CENTER_ENABLED=false$/m);
  assert.match(brandNoneEnv, /^SOLID_EXT_TASK_CENTER_UPLOAD_MODE=AUTO$/m);
  assert.match(brandNoneEnv, /^SOLID_EXT_FILE_ENABLED=false$/m);
  assert.match(brandNoneEnv, /^SOLID_S3_PRESIGN_ENDPOINT=$/m);
});

test('REAL-EXT-22: real workspace 3-way file × task-center matrix passes full pruning, preserves solid-storage-local 60s timeout and core bridges', async () => {
  const realRoot = path.resolve(import.meta.dirname, '..', '..', '..');
  if (!fs.existsSync(path.join(realRoot, 'ateng-solid-server', 'ateng-solid-ext-task-center'))) {
    return;
  }

  const dirFileOnlyPrunedTc = makeTempDir('solid-real-tc-pruned-');
  const dirTaskCenterOnlyPrunedFile = makeTempDir('solid-real-tc-kept-no-file-');
  const dirAllTc = makeTempDir('solid-real-tc-all-');

  try {
    copyRealWorkspaceWithoutHeavyDirs(realRoot, dirFileOnlyPrunedTc);
    copyRealWorkspaceWithoutHeavyDirs(realRoot, dirTaskCenterOnlyPrunedFile);
    copyRealWorkspaceWithoutHeavyDirs(realRoot, dirAllTc);

    const e2eTaskCenterFixtures = [
      'e2e/src/clients/ext-task-center-api-client.ts',
      'e2e/src/core/ext-task-center-rules.ts',
      'e2e/src/pages/ext-task-center-actions.ts',
      'e2e/tests/e2e/ext-task-center.spec.ts',
      'e2e/tests/unit/ext-task-center-rules.spec.ts',
    ];
    for (const rel of e2eTaskCenterFixtures) {
      writeFile(path.join(dirFileOnlyPrunedTc, rel), 'export const taskCenterE2eFixture = "ateng-solid";\n');
    }

    const prevCwd = process.cwd();
    let resPrunedTc;
    let resPrunedFileKeptTc;
    let resAllTc;
    try {
      process.chdir(dirFileOnlyPrunedTc);
      resPrunedTc = await runCli(
        commonCliArgs([
          '--extensions',
          'file,notice,openapi,auth-otp,job-local,auth-social,auth-mfa,open-platform,screen,message',
          '--keep-e2e',
          '--allow-prerelease',
        ]),
      );
      process.chdir(dirTaskCenterOnlyPrunedFile);
      resPrunedFileKeptTc = await runCli(
        commonCliArgs([
          '--extensions',
          'notice,openapi,auth-otp,job-local,auth-social,auth-mfa,open-platform,screen,message,task-center',
          '--keep-e2e',
          '--allow-prerelease',
        ]),
      );
      process.chdir(dirAllTc);
      resAllTc = await runCli(commonCliArgs(['--extensions', 'all', '--allow-prerelease']));
    } finally {
      process.chdir(prevCwd);
    }

    // 1. 组合 1：单裁 task-center（保留 file 等其余 10 个扩展）
    assert.equal(resPrunedTc.exitCode, 0);
    assert.equal(resPrunedTc.report.guardReport.foundationIntegrityOk, true);
    assert.deepEqual(resPrunedTc.report.guardReport.residualHits, []);
    assert.deepEqual(
      [...resPrunedTc.report.stackProfile.prunedSharedAssets].sort(),
      ['document', 'vben-markdown-sanitize'],
    );

    const srvPrunedTc = path.join(dirFileOnlyPrunedTc, 'acme-erp-server');
    assert.equal(fs.existsSync(path.join(srvPrunedTc, 'ateng-solid-ext-task-center')), false);
    assert.equal(fs.existsSync(path.join(srvPrunedTc, 'acme-erp-ext-task-center')), false);
    assert.equal(fs.existsSync(path.join(srvPrunedTc, 'acme-erp-ext-file')), true);

    for (const removedTcTestRel of [
      'acme-erp-bootstrap/src/test/java/com/acme/erp/ExtTaskCenterLifecycleAndApiIntegrationTest.java',
      'acme-erp-bootstrap/src/test/java/com/acme/erp/SysUserAsyncTaskIntegrationTest.java',
      'acme-erp-cloud/acme-erp-cloud-system/src/test/java/com/acme/erp/cloud/system/CloudSystemExtTaskCenterAssemblyIntegrationTest.java',
      'acme-erp-cloud/acme-erp-cloud-system/src/test/java/com/acme/erp/cloud/system/CloudSystemExtTaskCenterEnabledIntegrationTest.java',
      'acme-erp-cloud/acme-erp-cloud-gateway/src/test/java/com/acme/erp/cloud/gateway/CloudGatewayExtTaskCenterContractTest.java',
      'acme-erp-cloud/acme-erp-cloud-gateway/src/test/java/com/acme/erp/cloud/gateway/CloudGatewayExtTaskCenterRouteIntegrationTest.java',
    ]) {
      assert.equal(fs.existsSync(path.join(srvPrunedTc, removedTcTestRel)), false);
    }

    for (const pomRel of ['acme-erp-bootstrap/pom.xml', 'acme-erp-cloud/acme-erp-cloud-system/pom.xml']) {
      const pomText = fs.readFileSync(path.join(srvPrunedTc, pomRel), 'utf8');
      assert.equal(pomText.includes('ext-task-center'), false);
      assert.equal(pomText.includes('EXT:TASK_CENTER_DEP'), false);
      assert.equal(pomText.includes('acme-erp-ext-file'), true);
      assert.equal(pomText.includes('EXT:FILE_DEP'), true);
    }
    const sysPomPrunedTc = fs.readFileSync(path.join(srvPrunedTc, 'acme-erp-system/pom.xml'), 'utf8');
    assert.equal(sysPomPrunedTc.includes('ateng-boot-storage'), true);
    assert.equal(sysPomPrunedTc.includes('ateng-boot-excel'), true);

    for (const tcYmlRel of [
      'acme-erp-bootstrap/src/main/resources/application.yml',
      'acme-erp-bootstrap/src/main/resources/application-local.example.yml',
      'acme-erp-cloud/acme-erp-cloud-system/src/main/resources/application.yml',
      'acme-erp-cloud/acme-erp-cloud-system/src/main/resources/application-local.example.yml',
      'acme-erp-cloud/acme-erp-cloud-gateway/src/main/resources/application.yml',
      'acme-erp-cloud/application-cloud-local.example.yml',
      'deploy/nacos/acme-erp-cloud-system.yaml',
      'deploy/nacos/acme-erp-cloud-gateway.yaml',
    ]) {
      const ymlText = fs.readFileSync(path.join(srvPrunedTc, tcYmlRel), 'utf8');
      assert.equal(ymlText.includes('EXT:TASK_CENTER_CFG'), false);
      assert.equal(ymlText.includes('task-center.'), false);
      assert.equal(ymlText.includes('EXT:FILE_CFG'), true);
    }

    const gwContractPrunedTc = fs.readFileSync(
      path.join(
        srvPrunedTc,
        'acme-erp-cloud/acme-erp-cloud-gateway/src/test/java/com/acme/erp/cloud/gateway/CloudConfigTemplatesContractTest.java',
      ),
      'utf8',
    );
    assert.equal(gwContractPrunedTc.includes('EXT:TASK_CENTER_CFG'), false);
    assert.equal(gwContractPrunedTc.includes('ext.task-center.'), false);

    // 关键门禁：裁剪 task-center 绝不可误伤核心本地下载路由 solid-storage-local 的 60000ms 超时
    const prunedTcRoutes = JSON.parse(
      fs.readFileSync(path.join(srvPrunedTc, 'deploy', 'nacos', 'gateway-routes.json'), 'utf8'),
    );
    assert.equal(prunedTcRoutes.some(r => String(r.id).includes('ext-task-center')), false);
    assert.equal(prunedTcRoutes.some(r => r.id === 'acme-erp-ext-file'), true);
    const localDownloadRoutePrunedTc = prunedTcRoutes.find(r => r.id === 'acme-erp-storage-local');
    assert.ok(localDownloadRoutePrunedTc);
    assert.equal(localDownloadRoutePrunedTc.metadata?.['response-timeout'], 60000);

    for (const gwRouteYmlRel of [
      'acme-erp-cloud/acme-erp-cloud-gateway/src/main/resources/application.yml',
      'deploy/nacos/acme-erp-cloud-gateway.yaml',
    ]) {
      const gwYml = fs.readFileSync(path.join(srvPrunedTc, gwRouteYmlRel), 'utf8');
      assert.match(gwYml, /id:\s*acme-erp-storage-local[\s\S]*?response-timeout:\s*60000/);
      assert.equal(gwYml.includes('ext-task-center'), false);
    }

    const archGuardPrunedTc = fs.readFileSync(
      path.join(srvPrunedTc, 'acme-erp-bootstrap/src/test/java/com/acme/erp/ArchitectureGuardTest.java'),
      'utf8',
    );
    assert.equal(archGuardPrunedTc.includes('ExtMessageProperties'), false);
    assert.equal(archGuardPrunedTc.includes('ExtTaskCenterProperties'), false);
    assert.equal(
      fs.existsSync(
        path.join(srvPrunedTc, 'acme-erp-bootstrap/src/test/java/com/acme/erp/ext/taskcenter/ArchGuardValidTaskCenterSample.java'),
      ),
      true,
    );

    assert.equal(fs.existsSync(path.join(dirFileOnlyPrunedTc, 'acme-erp-admin-web', 'src', 'modules', 'ext-task-center')), false);
    assert.equal(
      fs.existsSync(path.join(dirFileOnlyPrunedTc, 'acme-erp-admin-web', 'tests', 'extensions', 'extTaskCenterViews.spec.ts')),
      false,
    );
    assert.equal(fs.existsSync(path.join(dirFileOnlyPrunedTc, 'acme-erp-admin-web', 'src', 'modules', 'ext-file')), true);
    assert.equal(
      fs.existsSync(path.join(dirFileOnlyPrunedTc, 'acme-erp-admin-web', 'src', 'extensions', 'asyncTaskBridge.ts')),
      true,
    );
    assert.equal(
      fs.existsSync(
        path.join(dirFileOnlyPrunedTc, 'acme-erp-admin-web-vben', 'apps', 'web-admin', 'src', 'modules', 'ext-task-center'),
      ),
      false,
    );
    assert.equal(
      fs.existsSync(path.join(dirFileOnlyPrunedTc, 'acme-erp-admin-web-vben', 'apps', 'web-admin', 'src', 'modules', 'ext-file')),
      true,
    );
    assert.equal(
      fs.existsSync(
        path.join(dirFileOnlyPrunedTc, 'acme-erp-admin-web-vben', 'apps', 'web-admin', 'src', 'extensions', 'async-task-bridge.ts'),
      ),
      true,
    );
    const prunedTcCspell = JSON.parse(
      fs.readFileSync(path.join(dirFileOnlyPrunedTc, 'acme-erp-admin-web-vben', 'cspell.json'), 'utf8'),
    );
    assert.equal(prunedTcCspell.words.includes('taskcenter'), false);

    for (const rel of e2eTaskCenterFixtures) {
      assert.equal(fs.existsSync(path.join(dirFileOnlyPrunedTc, rel)), false);
    }
    assert.equal(fs.existsSync(path.join(dirFileOnlyPrunedTc, 'e2e', 'tests', 'e2e', 'ext-file.spec.ts')), true);

    for (const envPath of [
      path.join(dirFileOnlyPrunedTc, 'deploy', 'compose', '.env.example'),
      path.join(srvPrunedTc, 'deploy', 'compose', '.env.example'),
    ]) {
      const envText = fs.readFileSync(envPath, 'utf8');
      assert.equal(envText.includes('EXT:TASK_CENTER_COMPOSE'), false);
      assert.equal(/^[A-Z0-9_]*EXT_TASK_CENTER_/m.test(envText), false);
      assert.match(envText, /^ACME_ERP_EXT_FILE_ENABLED=true$/m);
      assert.match(envText, /^ACME_ERP_S3_PRESIGN_ENDPOINT=$/m);
    }

    // 2. 组合 2：单裁 file（保留 task-center 等其余 10 个扩展）
    assert.equal(resPrunedFileKeptTc.exitCode, 0);
    assert.equal(resPrunedFileKeptTc.report.guardReport.foundationIntegrityOk, true);
    assert.deepEqual(resPrunedFileKeptTc.report.guardReport.residualHits, []);
    assert.deepEqual(
      [...resPrunedFileKeptTc.report.stackProfile.prunedSharedAssets].sort(),
      ['document', 'vben-markdown-sanitize'],
    );

    const srvKeptTc = path.join(dirTaskCenterOnlyPrunedFile, 'acme-erp-server');
    assert.equal(fs.existsSync(path.join(srvKeptTc, 'ateng-solid-ext-file')), false);
    assert.equal(fs.existsSync(path.join(srvKeptTc, 'acme-erp-ext-file')), false);
    assert.equal(fs.existsSync(path.join(srvKeptTc, 'acme-erp-ext-task-center')), true);
    assert.equal(
      fs.existsSync(
        path.join(
          srvKeptTc,
          'acme-erp-ext-task-center',
          'src',
          'main',
          'java',
          'com',
          'acme',
          'erp',
          'ext',
          'taskcenter',
          'properties',
          'AcmeErpExtTaskCenterProperties.java',
        ),
      ),
      true,
    );
    assert.equal(
      fs.existsSync(
        path.join(
          srvKeptTc,
          'acme-erp-ext-task-center',
          'src',
          'test',
          'java',
          'com',
          'acme',
          'erp',
          'ext',
          'taskcenter',
          'properties',
          'AcmeErpExtTaskCenterPropertiesTest.java',
        ),
      ),
      true,
    );
    assert.equal(
      fs.existsSync(
        path.join(
          srvKeptTc,
          'acme-erp-bootstrap',
          'src',
          'test',
          'java',
          'com',
          'acme',
          'erp',
          'SysUserAsyncTaskIntegrationTest.java',
        ),
      ),
      true,
    );

    for (const pomRel of ['acme-erp-bootstrap/pom.xml', 'acme-erp-cloud/acme-erp-cloud-system/pom.xml']) {
      const pomText = fs.readFileSync(path.join(srvKeptTc, pomRel), 'utf8');
      assert.equal(pomText.includes('ext-file'), false);
      assert.equal(pomText.includes('EXT:FILE_DEP'), false);
      assert.equal(pomText.includes('acme-erp-ext-task-center'), true);
      assert.equal(pomText.includes('EXT:TASK_CENTER_DEP'), true);
    }
    const sysPomKeptTc = fs.readFileSync(path.join(srvKeptTc, 'acme-erp-system/pom.xml'), 'utf8');
    assert.equal(sysPomKeptTc.includes('ateng-boot-storage'), true);
    assert.equal(sysPomKeptTc.includes('ateng-boot-excel'), true);

    for (const ymlRel of [
      'acme-erp-bootstrap/src/main/resources/application.yml',
      'acme-erp-cloud/acme-erp-cloud-system/src/main/resources/application.yml',
      'deploy/nacos/acme-erp-cloud-system.yaml',
    ]) {
      const ymlText = fs.readFileSync(path.join(srvKeptTc, ymlRel), 'utf8');
      assert.equal(ymlText.includes('EXT:FILE_CFG'), false);
      assert.equal(ymlText.includes('EXT:TASK_CENTER_CFG'), true);
    }

    const keptTcRoutes = JSON.parse(
      fs.readFileSync(path.join(srvKeptTc, 'deploy', 'nacos', 'gateway-routes.json'), 'utf8'),
    );
    assert.equal(keptTcRoutes.some(r => String(r.id).includes('ext-file')), false);
    const tcRouteKept = keptTcRoutes.find(r => r.id === 'acme-erp-ext-task-center');
    assert.ok(tcRouteKept);
    assert.equal(tcRouteKept.metadata?.['response-timeout'], 60000);
    const localDownloadRouteKeptTc = keptTcRoutes.find(r => r.id === 'acme-erp-storage-local');
    assert.ok(localDownloadRouteKeptTc);
    assert.equal(localDownloadRouteKeptTc.metadata?.['response-timeout'], 60000);

    assert.equal(
      fs.existsSync(path.join(dirTaskCenterOnlyPrunedFile, 'acme-erp-admin-web', 'src', 'modules', 'ext-file')),
      false,
    );
    assert.equal(
      fs.existsSync(path.join(dirTaskCenterOnlyPrunedFile, 'acme-erp-admin-web', 'src', 'modules', 'ext-task-center')),
      true,
    );
    assert.equal(
      fs.existsSync(
        path.join(dirTaskCenterOnlyPrunedFile, 'acme-erp-admin-web-vben', 'apps', 'web-admin', 'src', 'modules', 'ext-file'),
      ),
      false,
    );
    assert.equal(
      fs.existsSync(
        path.join(
          dirTaskCenterOnlyPrunedFile,
          'acme-erp-admin-web-vben',
          'apps',
          'web-admin',
          'src',
          'modules',
          'ext-task-center',
        ),
      ),
      true,
    );

    for (const envPath of [
      path.join(dirTaskCenterOnlyPrunedFile, 'deploy', 'compose', '.env.example'),
      path.join(srvKeptTc, 'deploy', 'compose', '.env.example'),
    ]) {
      const envText = fs.readFileSync(envPath, 'utf8');
      assert.equal(envText.includes('EXT:FILE_COMPOSE'), false);
      assert.equal(/^[A-Z0-9_]*EXT_FILE_/m.test(envText), false);
      assert.match(envText, /^ACME_ERP_EXT_TASK_CENTER_ENABLED=true$/m);
      assert.match(envText, /^ACME_ERP_EXT_TASK_CENTER_UPLOAD_MODE=AUTO$/m);
      assert.match(envText, /^ACME_ERP_S3_PRESIGN_ENDPOINT=$/m);
    }

    // 3. 组合 3：全部保留（--extensions all）-> 双扩展、路由与前端均完整保留且零残留命中
    assert.equal(resAllTc.exitCode, 0);
    assert.equal(resAllTc.report.guardReport.foundationIntegrityOk, true);
    assert.deepEqual(resAllTc.report.guardReport.residualHits, []);
    assert.deepEqual(resAllTc.report.stackProfile.prunedSharedAssets, []);

    const srvAllTc = path.join(dirAllTc, 'acme-erp-server');
    assert.equal(fs.existsSync(path.join(srvAllTc, 'acme-erp-ext-file')), true);
    assert.equal(fs.existsSync(path.join(srvAllTc, 'acme-erp-ext-task-center')), true);
    assert.equal(
      fs.existsSync(path.join(dirAllTc, 'acme-erp-admin-web', 'src', 'modules', 'ext-task-center')),
      true,
    );
    assert.equal(
      fs.existsSync(path.join(dirAllTc, 'acme-erp-admin-web-vben', 'apps', 'web-admin', 'src', 'modules', 'ext-task-center')),
      true,
    );
    const allTcRoutes = JSON.parse(
      fs.readFileSync(path.join(srvAllTc, 'deploy', 'nacos', 'gateway-routes.json'), 'utf8'),
    );
    assert.equal(allTcRoutes.find(r => r.id === 'acme-erp-storage-local')?.metadata?.['response-timeout'], 60000);
    assert.equal(allTcRoutes.find(r => r.id === 'acme-erp-ext-file')?.metadata?.['response-timeout'], 60000);
    assert.equal(allTcRoutes.find(r => r.id === 'acme-erp-ext-task-center')?.metadata?.['response-timeout'], 60000);
    for (const envPath of [
      path.join(dirAllTc, 'deploy', 'compose', '.env.example'),
      path.join(srvAllTc, 'deploy', 'compose', '.env.example'),
    ]) {
      const envText = fs.readFileSync(envPath, 'utf8');
      assert.match(envText, /^ACME_ERP_EXT_FILE_ENABLED=true$/m);
      assert.match(envText, /^ACME_ERP_EXT_TASK_CENTER_ENABLED=true$/m);
      assert.match(envText, /^ACME_ERP_EXT_TASK_CENTER_UPLOAD_MODE=AUTO$/m);
    }
  } finally {
    fs.rmSync(dirFileOnlyPrunedTc, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    fs.rmSync(dirTaskCenterOnlyPrunedFile, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    fs.rmSync(dirAllTc, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  }
});

test('REAL-EXT-23: OFFICIAL_EXTENSIONS registers audit-diff cleanly with zero new SHARED_FOUNDATION_ASSETS and renders full/brand compose env defaults', () => {
  // 1. 共享底座断言：audit-diff 仅依赖 core SPI，不向 SHARED_FOUNDATION_ASSETS 新增任何条目
  assert.deepEqual(
    SHARED_FOUNDATION_ASSETS.map(asset => asset.id),
    ['realtime', 'sms-mail', 'barcode-qrcode', 'document', 'vben-markdown-sanitize'],
  );
  assert.deepEqual(resolvePrunedSharedAssets(['audit-diff']).map(asset => asset.id), [
    'realtime',
    'sms-mail',
    'barcode-qrcode',
    'document',
    'vben-markdown-sanitize',
  ]);
  assert.deepEqual(
    resolvePrunedSharedAssets(['notice', 'auth-otp', 'auth-mfa', 'audit-diff', 'document', 'portal']).map(
      asset => asset.id,
    ),
    [],
  );

  // 2. audit-diff 声明式清单字段完整性校验
  const auditDiffSpec = OFFICIAL_EXTENSIONS.find(spec => spec.id === 'audit-diff');
  assert.ok(auditDiffSpec);
  assert.deepEqual(auditDiffSpec.requiresExtensions, []);
  assert.equal(auditDiffSpec.requiresServer, true);
  assert.equal(auditDiffSpec.skipProdFiles, false);
  assert.deepEqual(auditDiffSpec.anchorsExclusionMarkerIds, [
    'AUDIT_DIFF_DEP',
    'AUDIT_DIFF_CFG',
    'AUDIT_DIFF_COMPOSE',
  ]);
  assert.deepEqual(auditDiffSpec.runtimeToggleConfigKeys, ['ateng.solid.ext.audit-diff.enabled']);
  assert.deepEqual(auditDiffSpec.runtimeToggleEnvVars, ['SOLID_EXT_AUDIT_DIFF_ENABLED']);
  assert.deepEqual(auditDiffSpec.server.mavenModules, ['ateng-solid-ext-audit-diff']);
  assert.equal(auditDiffSpec.server.hostDependencies.length, 2);
  assert.equal(auditDiffSpec.server.extraPaths.length, 6);
  assert.deepEqual(auditDiffSpec.server.classSuffixes, [
    'AuditDiffOperatorProvider',
    'ExtAuditDiffProperties',
    'ExtAuditDiffPropertiesTest',
  ]);
  assert.equal(auditDiffSpec.server.yamlMarkerBlocks.length, 8);
  assert.equal(auditDiffSpec.server.javaMarkerBlocks.length, 1);
  assert.deepEqual(auditDiffSpec.server.gatewayRouteIds, ['solid-ext-audit-diff']);
  assert.deepEqual(auditDiffSpec.server.gatewayExcludePaths, []);
  assert.deepEqual(auditDiffSpec.server.securityExcludePaths, []);
  assert.deepEqual(auditDiffSpec.adminWeb.moduleDirs, ['src/modules/ext-audit-diff']);
  assert.deepEqual(auditDiffSpec.adminWeb.extraPaths, ['tests/extensions/extAuditDiffViews.spec.ts']);
  assert.deepEqual(auditDiffSpec.adminWebVben.moduleDirs, ['apps/web-solid/src/modules/ext-audit-diff']);
  assert.deepEqual(auditDiffSpec.adminWebVben.cspellWords, ['auditdiff']);
  assert.equal(auditDiffSpec.e2e.extraPaths.length, 5);
  assert.deepEqual(auditDiffSpec.compose.markerIds, ['AUDIT_DIFF_COMPOSE']);
  assert.deepEqual(auditDiffSpec.compose.envVars, [
    'SOLID_EXT_AUDIT_DIFF_ENABLED',
    'SOLID_EXT_AUDIT_DIFF_RETENTION_DAYS',
  ]);
  assert.deepEqual(auditDiffSpec.compose.envDefaults, {
    SOLID_EXT_AUDIT_DIFF_RETENTION_DAYS: '180',
  });

  // 3. Compose Env 五态渲染与 audit-diff × task-center 正交隔离校验
  const buildEnv = (mode, extensions) => {
    const { valid, errors, config } = validateAndNormalizeInput({
      mode,
      topology: 'polyrepo',
      serverMode: 'both',
      adminWebVariant: 'both',
      extensions,
      projectSlug: 'acme-erp',
      javaPackage: mode === 'full' ? 'com.acme.erp' : '',
      brandShortName: 'Acme ERP',
      appTitle: '星辰后台',
    });
    assert.equal(valid, true, errors.join('; '));
    return renderRootDeployEnvExample(deriveIdentity(config));
  };

  const fullAllEnv = buildEnv('full', 'all');
  assert.match(fullAllEnv, /^ACME_ERP_EXT_AUDIT_DIFF_ENABLED=true$/m);
  assert.match(fullAllEnv, /^ACME_ERP_EXT_AUDIT_DIFF_RETENTION_DAYS=180$/m);

  const fullAuditDiffOnlyEnv = buildEnv('full', 'audit-diff');
  assert.match(fullAuditDiffOnlyEnv, /^ACME_ERP_EXT_AUDIT_DIFF_ENABLED=true$/m);
  assert.match(fullAuditDiffOnlyEnv, /^ACME_ERP_EXT_AUDIT_DIFF_RETENTION_DAYS=180$/m);
  assert.equal(fullAuditDiffOnlyEnv.includes('EXT_TASK_CENTER'), false);
  assert.equal(fullAuditDiffOnlyEnv.includes('EXT_SSO_SERVER'), false);
  assert.equal(fullAuditDiffOnlyEnv.includes('EXT_WORKFLOW'), false);
  assert.equal(fullAuditDiffOnlyEnv.includes('EXT_PAY'), false);

  const fullTaskCenterOnlyEnv = buildEnv('full', 'task-center');
  assert.equal(fullTaskCenterOnlyEnv.includes('EXT_AUDIT_DIFF'), false);

  const brandAuditDiffEnv = buildEnv('brand', 'audit-diff');
  assert.match(brandAuditDiffEnv, /^SOLID_EXT_AUDIT_DIFF_ENABLED=true$/m);
  assert.match(brandAuditDiffEnv, /^SOLID_EXT_AUDIT_DIFF_RETENTION_DAYS=180$/m);
  assert.match(brandAuditDiffEnv, /^SOLID_EXT_TASK_CENTER_ENABLED=false$/m);

  const brandNoneEnv = buildEnv('brand', 'none');
  assert.match(brandNoneEnv, /^SOLID_EXT_AUDIT_DIFF_ENABLED=false$/m);
  assert.match(brandNoneEnv, /^SOLID_EXT_AUDIT_DIFF_RETENTION_DAYS=180$/m);
  assert.match(brandNoneEnv, /^SOLID_EXT_SSO_SERVER_ENABLED=false$/m);
  assert.match(brandNoneEnv, /^SOLID_EXT_SSO_SERVER_ISSUER=$/m);
  assert.match(brandNoneEnv, /^SOLID_EXT_SSO_SERVER_ADMIN_ORIGIN=http:\/\/localhost:28000$/m);
  assert.match(brandNoneEnv, /^SOLID_EXT_SSO_SERVER_ALLOW_INSECURE_HTTP=false$/m);
});

test('REAL-EXT-24: real workspace 3-way audit-diff matrix passes full pruning, preserves Noop SPI bridges and oper-log-detail 6th slot', async () => {
  const realRoot = path.resolve(import.meta.dirname, '..', '..', '..');
  if (!fs.existsSync(path.join(realRoot, 'ateng-solid-server', 'ateng-solid-ext-audit-diff'))) {
    return;
  }

  const dirPrunedAuditDiff = makeTempDir('solid-real-audit-diff-pruned-');
  const dirAuditDiffOnly = makeTempDir('solid-real-audit-diff-only-');
  const dirAllAuditDiff = makeTempDir('solid-real-audit-diff-all-');

  try {
    copyRealWorkspaceWithoutHeavyDirs(realRoot, dirPrunedAuditDiff);
    copyRealWorkspaceWithoutHeavyDirs(realRoot, dirAuditDiffOnly);
    copyRealWorkspaceWithoutHeavyDirs(realRoot, dirAllAuditDiff);

    const e2eAuditDiffFixtures = [
      'e2e/src/clients/ext-audit-diff-api-client.ts',
      'e2e/src/core/ext-audit-diff-rules.ts',
      'e2e/src/pages/ext-audit-diff-actions.ts',
      'e2e/tests/e2e/ext-audit-diff.spec.ts',
      'e2e/tests/unit/ext-audit-diff-rules.spec.ts',
    ];

    const prevCwd = process.cwd();
    let resPrunedAuditDiff;
    let resAuditDiffOnly;
    let resAllAuditDiff;
    try {
      process.chdir(dirPrunedAuditDiff);
      resPrunedAuditDiff = await runCli(
        commonCliArgs([
          '--extensions',
          'file,notice,openapi,auth-otp,job-local,auth-social,auth-mfa,open-platform,screen,message,task-center',
          '--keep-e2e',
          '--allow-prerelease',
        ]),
      );
      process.chdir(dirAuditDiffOnly);
      resAuditDiffOnly = await runCli(
        commonCliArgs(['--extensions', 'audit-diff', '--keep-e2e', '--allow-prerelease']),
      );
      process.chdir(dirAllAuditDiff);
      resAllAuditDiff = await runCli(commonCliArgs(['--extensions', 'all', '--allow-prerelease']));
    } finally {
      process.chdir(prevCwd);
    }

    // 1. 组合 1：单裁 audit-diff（保留其余 11 个扩展、共享内核 SPI/Noop 自动装配与双轨 oper-log-detail 第 6 壳位）
    assert.equal(resPrunedAuditDiff.exitCode, 0);
    assert.equal(resPrunedAuditDiff.report.guardReport.foundationIntegrityOk, true);
    assert.deepEqual(resPrunedAuditDiff.report.guardReport.residualHits, []);
    assert.deepEqual(
      [...resPrunedAuditDiff.report.stackProfile.prunedSharedAssets].sort(),
      ['document', 'vben-markdown-sanitize'],
    );

    const srvPrunedAd = path.join(dirPrunedAuditDiff, 'acme-erp-server');
    assert.equal(fs.existsSync(path.join(srvPrunedAd, 'ateng-solid-ext-audit-diff')), false);
    assert.equal(fs.existsSync(path.join(srvPrunedAd, 'acme-erp-ext-audit-diff')), false);

    const rootPomPrunedAd = fs.readFileSync(path.join(srvPrunedAd, 'pom.xml'), 'utf8');
    assert.equal(rootPomPrunedAd.includes('ext-audit-diff'), false);
    assert.equal(rootPomPrunedAd.includes('AUDIT_DIFF'), false);

    for (const pomRel of ['acme-erp-bootstrap/pom.xml', 'acme-erp-cloud/acme-erp-cloud-system/pom.xml']) {
      const pomText = fs.readFileSync(path.join(srvPrunedAd, pomRel), 'utf8');
      assert.equal(pomText.includes('ext-audit-diff'), false);
      assert.equal(pomText.includes('EXT:AUDIT_DIFF_DEP'), false);
      assert.equal(pomText.includes('ateng-boot-audit-diff'), false);
    }

    for (const removedTestRel of [
      'acme-erp-bootstrap/src/test/java/com/acme/erp/ExtAuditDiffLifecycleAndApiIntegrationTest.java',
      'acme-erp-bootstrap/src/test/java/com/acme/erp/SystemGovernanceAuditDiffIntegrationTest.java',
      'acme-erp-cloud/acme-erp-cloud-system/src/test/java/com/acme/erp/cloud/system/CloudSystemExtAuditDiffAssemblyIntegrationTest.java',
      'acme-erp-cloud/acme-erp-cloud-system/src/test/java/com/acme/erp/cloud/system/CloudSystemExtAuditDiffEnabledIntegrationTest.java',
      'acme-erp-cloud/acme-erp-cloud-gateway/src/test/java/com/acme/erp/cloud/gateway/CloudGatewayExtAuditDiffContractTest.java',
      'acme-erp-cloud/acme-erp-cloud-gateway/src/test/java/com/acme/erp/cloud/gateway/CloudGatewayExtAuditDiffRouteIntegrationTest.java',
    ]) {
      assert.equal(fs.existsSync(path.join(srvPrunedAd, removedTestRel)), false);
    }

    for (const ymlRel of [
      'acme-erp-bootstrap/src/main/resources/application.yml',
      'acme-erp-bootstrap/src/main/resources/application-local.example.yml',
      'acme-erp-cloud/acme-erp-cloud-system/src/main/resources/application.yml',
      'acme-erp-cloud/acme-erp-cloud-system/src/main/resources/application-local.example.yml',
      'acme-erp-cloud/acme-erp-cloud-gateway/src/main/resources/application.yml',
      'acme-erp-cloud/application-cloud-local.example.yml',
      'deploy/nacos/acme-erp-cloud-system.yaml',
      'deploy/nacos/acme-erp-cloud-gateway.yaml',
    ]) {
      const ymlText = fs.readFileSync(path.join(srvPrunedAd, ymlRel), 'utf8');
      assert.equal(ymlText.includes('EXT:AUDIT_DIFF_CFG'), false);
      assert.equal(ymlText.includes('audit-diff:'), false);
    }

    const gwContractPrunedAd = fs.readFileSync(
      path.join(
        srvPrunedAd,
        'acme-erp-cloud/acme-erp-cloud-gateway/src/test/java/com/acme/erp/cloud/gateway/CloudConfigTemplatesContractTest.java',
      ),
      'utf8',
    );
    assert.equal(gwContractPrunedAd.includes('EXT:AUDIT_DIFF_CFG'), false);
    assert.equal(gwContractPrunedAd.includes('ext.audit-diff.'), false);

    const prunedAdRoutes = JSON.parse(
      fs.readFileSync(path.join(srvPrunedAd, 'deploy', 'nacos', 'gateway-routes.json'), 'utf8'),
    );
    assert.equal(prunedAdRoutes.some(r => String(r.id).includes('ext-audit-diff')), false);
    assert.equal(prunedAdRoutes.some(r => r.id === 'acme-erp-ext-task-center'), true);

    // 关键门禁：裁剪 audit-diff 后共享内核 Noop 自动装配、SPI 接口与 system 域落盘桥接完整留存
    for (const retainedKernelRel of [
      'acme-erp-common/src/main/java/com/acme/erp/common/autoconfigure/AuditDiffCommonAutoConfiguration.java',
      'acme-erp-common/src/main/java/com/acme/erp/common/spi/audit/NoopAuditDiffService.java',
      'acme-erp-common/src/main/java/com/acme/erp/common/spi/audit/AuditDiffService.java',
      'acme-erp-common/src/test/java/com/acme/erp/common/spi/audit/AuditDiffCommonSpiTest.java',
      'acme-erp-system/src/main/java/com/acme/erp/system/support/SystemAuditDiffRecorder.java',
      'acme-erp-system/src/main/java/com/acme/erp/system/support/SystemAuditDiffLabelResolver.java',
    ]) {
      assert.equal(fs.existsSync(path.join(srvPrunedAd, retainedKernelRel)), true);
    }

    assert.equal(
      fs.existsSync(path.join(dirPrunedAuditDiff, 'acme-erp-admin-web', 'src', 'modules', 'ext-audit-diff')),
      false,
    );
    assert.equal(
      fs.existsSync(
        path.join(dirPrunedAuditDiff, 'acme-erp-admin-web', 'tests', 'extensions', 'extAuditDiffViews.spec.ts'),
      ),
      false,
    );
    assert.equal(
      fs.existsSync(
        path.join(
          dirPrunedAuditDiff,
          'acme-erp-admin-web',
          'tests',
          'extensions',
          'extensionArchitecture.spec.ts',
        ),
      ),
      true,
    );
    for (const webSlotRel of [
      'src/extensions/types.ts',
      'src/extensions/SolidSlotOutlet.vue',
      'src/views/system/oper-log/components/OperLogDetailDrawer.vue',
    ]) {
      const slotHostText = fs.readFileSync(
        path.join(dirPrunedAuditDiff, 'acme-erp-admin-web', webSlotRel),
        'utf8',
      );
      assert.equal(slotHostText.includes('oper-log-detail'), true);
    }

    assert.equal(
      fs.existsSync(
        path.join(dirPrunedAuditDiff, 'acme-erp-admin-web-vben', 'apps', 'web-admin', 'src', 'modules', 'ext-audit-diff'),
      ),
      false,
    );
    for (const vbenSlotRel of [
      'apps/web-admin/src/extensions/types.ts',
      'apps/web-admin/src/extensions/solid-slot-outlet.vue',
      'apps/web-admin/src/views/system/oper-log/components/oper-log-detail-drawer.vue',
    ]) {
      const slotHostText = fs.readFileSync(
        path.join(dirPrunedAuditDiff, 'acme-erp-admin-web-vben', vbenSlotRel),
        'utf8',
      );
      assert.equal(slotHostText.includes('oper-log-detail'), true);
    }
    const prunedAdVbenCspell = JSON.parse(
      fs.readFileSync(path.join(dirPrunedAuditDiff, 'acme-erp-admin-web-vben', 'cspell.json'), 'utf8'),
    );
    assert.equal(prunedAdVbenCspell.words.includes('auditdiff'), false);

    for (const rel of e2eAuditDiffFixtures) {
      assert.equal(fs.existsSync(path.join(dirPrunedAuditDiff, rel)), false);
    }
    assert.equal(fs.existsSync(path.join(dirPrunedAuditDiff, 'e2e', 'tests', 'e2e', 'ext-task-center.spec.ts')), true);

    for (const envPath of [
      path.join(dirPrunedAuditDiff, 'deploy', 'compose', '.env.example'),
      path.join(srvPrunedAd, 'deploy', 'compose', '.env.example'),
    ]) {
      const envText = fs.readFileSync(envPath, 'utf8');
      assert.equal(envText.includes('EXT:AUDIT_DIFF_COMPOSE'), false);
      assert.equal(/^[A-Z0-9_]*EXT_AUDIT_DIFF_/m.test(envText), false);
    }

    // 2. 组合 2：单留 audit-diff（裁剪其余扩展）-> 完整保留 audit-diff 及关联测试/路由，且同时净除 realtime、sms-mail 与 barcode-qrcode 共享底座
    assert.equal(resAuditDiffOnly.exitCode, 0);
    assert.equal(resAuditDiffOnly.report.guardReport.foundationIntegrityOk, true);
    assert.deepEqual(resAuditDiffOnly.report.guardReport.residualHits, []);
    assert.deepEqual(
      [...resAuditDiffOnly.report.stackProfile.prunedSharedAssets].sort(),
      ['barcode-qrcode', 'document', 'realtime', 'sms-mail', 'vben-markdown-sanitize'],
    );

    const srvOnlyAd = path.join(dirAuditDiffOnly, 'acme-erp-server');
    assert.equal(fs.existsSync(path.join(srvOnlyAd, 'acme-erp-ext-audit-diff')), true);
    assert.equal(fs.existsSync(path.join(srvOnlyAd, 'acme-erp-ext-task-center')), false);
    assert.equal(fs.existsSync(path.join(srvOnlyAd, 'acme-erp-ext-file')), false);
    for (const retainedJavaRel of [
      'acme-erp-ext-audit-diff/src/main/java/com/acme/erp/ext/auditdiff/engine/AcmeErpAuditDiffOperatorProvider.java',
      'acme-erp-ext-audit-diff/src/main/java/com/acme/erp/ext/auditdiff/properties/AcmeErpExtAuditDiffProperties.java',
      'acme-erp-ext-audit-diff/src/test/java/com/acme/erp/ext/auditdiff/properties/AcmeErpExtAuditDiffPropertiesTest.java',
    ]) {
      assert.equal(fs.existsSync(path.join(srvOnlyAd, retainedJavaRel)), true);
    }

    for (const pomRel of ['acme-erp-bootstrap/pom.xml', 'acme-erp-cloud/acme-erp-cloud-system/pom.xml']) {
      const pomText = fs.readFileSync(path.join(srvOnlyAd, pomRel), 'utf8');
      assert.equal(pomText.includes('acme-erp-ext-audit-diff'), true);
      assert.equal(pomText.includes('EXT:AUDIT_DIFF_DEP'), true);
      assert.equal(pomText.includes('EXT:TASK_CENTER_DEP'), false);
    }

    const bootstrapYmlOnlyAd = fs.readFileSync(
      path.join(srvOnlyAd, 'acme-erp-bootstrap', 'src', 'main', 'resources', 'application.yml'),
      'utf8',
    );
    assert.equal(bootstrapYmlOnlyAd.includes('EXT:AUDIT_DIFF_CFG'), true);
    assert.equal(bootstrapYmlOnlyAd.includes('EXT:TASK_CENTER_CFG'), false);

    const onlyAdRoutes = JSON.parse(
      fs.readFileSync(path.join(srvOnlyAd, 'deploy', 'nacos', 'gateway-routes.json'), 'utf8'),
    );
    assert.equal(onlyAdRoutes.some(r => r.id === 'acme-erp-ext-audit-diff'), true);
    assert.equal(onlyAdRoutes.some(r => String(r.id).includes('ext-task-center')), false);

    assert.equal(
      fs.existsSync(path.join(dirAuditDiffOnly, 'acme-erp-admin-web', 'src', 'modules', 'ext-audit-diff')),
      true,
    );
    assert.equal(
      fs.existsSync(
        path.join(dirAuditDiffOnly, 'acme-erp-admin-web', 'tests', 'extensions', 'extAuditDiffViews.spec.ts'),
      ),
      true,
    );
    assert.equal(
      fs.existsSync(
        path.join(dirAuditDiffOnly, 'acme-erp-admin-web-vben', 'apps', 'web-admin', 'src', 'modules', 'ext-audit-diff'),
      ),
      true,
    );

    for (const rel of e2eAuditDiffFixtures) {
      assert.equal(fs.existsSync(path.join(dirAuditDiffOnly, rel)), true);
    }
    assert.equal(fs.existsSync(path.join(dirAuditDiffOnly, 'e2e', 'tests', 'e2e', 'ext-task-center.spec.ts')), false);

    for (const envPath of [
      path.join(dirAuditDiffOnly, 'deploy', 'compose', '.env.example'),
      path.join(srvOnlyAd, 'deploy', 'compose', '.env.example'),
    ]) {
      const envText = fs.readFileSync(envPath, 'utf8');
      assert.match(envText, /^ACME_ERP_EXT_AUDIT_DIFF_ENABLED=true$/m);
      assert.match(envText, /^ACME_ERP_EXT_AUDIT_DIFF_RETENTION_DAYS=180$/m);
    }

    // 3. 组合 3：全保留（--extensions all）-> audit-diff 与其余扩展完整共存，双红线全绿
    assert.equal(resAllAuditDiff.exitCode, 0);
    assert.equal(resAllAuditDiff.report.guardReport.foundationIntegrityOk, true);
    assert.deepEqual(resAllAuditDiff.report.guardReport.residualHits, []);
    assert.deepEqual(resAllAuditDiff.report.stackProfile.prunedSharedAssets, []);

    const srvAllAd = path.join(dirAllAuditDiff, 'acme-erp-server');
    assert.equal(fs.existsSync(path.join(srvAllAd, 'acme-erp-ext-audit-diff')), true);
    assert.equal(
      fs.existsSync(path.join(dirAllAuditDiff, 'acme-erp-admin-web', 'src', 'modules', 'ext-audit-diff')),
      true,
    );
    assert.equal(
      fs.existsSync(
        path.join(dirAllAuditDiff, 'acme-erp-admin-web-vben', 'apps', 'web-admin', 'src', 'modules', 'ext-audit-diff'),
      ),
      true,
    );
    const allAdRoutes = JSON.parse(
      fs.readFileSync(path.join(srvAllAd, 'deploy', 'nacos', 'gateway-routes.json'), 'utf8'),
    );
    assert.equal(allAdRoutes.some(r => r.id === 'acme-erp-ext-audit-diff'), true);
    for (const envPath of [
      path.join(dirAllAuditDiff, 'deploy', 'compose', '.env.example'),
      path.join(srvAllAd, 'deploy', 'compose', '.env.example'),
    ]) {
      const envText = fs.readFileSync(envPath, 'utf8');
      assert.match(envText, /^ACME_ERP_EXT_AUDIT_DIFF_ENABLED=true$/m);
      assert.match(envText, /^ACME_ERP_EXT_AUDIT_DIFF_RETENTION_DAYS=180$/m);
    }
  } finally {
    fs.rmSync(dirPrunedAuditDiff, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    fs.rmSync(dirAuditDiffOnly, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    fs.rmSync(dirAllAuditDiff, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  }
});

test('REAL-EXT-25: OFFICIAL_EXTENSIONS registers sso-server cleanly with zero new SHARED_FOUNDATION_ASSETS and renders full/brand compose env defaults', () => {
  // 1. 严禁向 SHARED_FOUNDATION_ASSETS 新增条目（AuthPostLogoutHook / getOidcUserClaims / allowZeroMenuAuth / /403 为常驻内核）
  assert.deepEqual(
    SHARED_FOUNDATION_ASSETS.map(asset => asset.id),
    ['realtime', 'sms-mail', 'barcode-qrcode', 'document', 'vben-markdown-sanitize'],
  );
  assert.deepEqual(
    resolvePrunedSharedAssets(['sso-server']).map(asset => asset.id).sort(),
    ['barcode-qrcode', 'document', 'realtime', 'sms-mail', 'vben-markdown-sanitize'],
  );
  assert.deepEqual(
    resolvePrunedSharedAssets(['notice', 'auth-otp', 'auth-mfa', 'document', 'portal']).map(asset => asset.id),
    [],
  );

  // 2. sso-server 声明式清单字段完整性校验
  const ssoSpec = OFFICIAL_EXTENSIONS.find(spec => spec.id === 'sso-server');
  assert.ok(ssoSpec);
  assert.deepEqual(ssoSpec.requiresExtensions, []);
  assert.equal(ssoSpec.requiresServer, true);
  assert.equal(ssoSpec.skipProdFiles, false);
  assert.deepEqual(ssoSpec.anchorsExclusionMarkerIds, [
    'SSO_SERVER_DEP',
    'SSO_SERVER_CFG',
    'SSO_SERVER_PROXY',
    'SSO_SERVER_COMPOSE',
  ]);
  assert.deepEqual(ssoSpec.runtimeToggleConfigKeys, ['ateng.solid.ext.sso-server.enabled']);
  assert.deepEqual(ssoSpec.runtimeToggleEnvVars, ['SOLID_EXT_SSO_SERVER_ENABLED']);
  assert.deepEqual(ssoSpec.server.mavenModules, [
    'ateng-solid-ext-sso-server-api',
    'ateng-solid-ext-sso-server-auth',
    'ateng-solid-ext-sso-server-storage',
  ]);
  assert.equal(ssoSpec.server.hostDependencies.length, 4);
  assert.equal(ssoSpec.server.extraPaths.length, 6);
  assert.deepEqual(ssoSpec.server.classSuffixes, [
    'ExtSsoServerProperties',
    'SsoClientLoader',
    'SsoConsentStore',
    'SsoJwkSetProvider',
    'SsoJwsSigner',
    'SsoSubjectResolver',
    'SsoUserClaimsProvider',
  ]);
  assert.equal(ssoSpec.server.yamlMarkerBlocks.length, 7);
  assert.equal(ssoSpec.server.javaMarkerBlocks.length, 2);
  assert.deepEqual(ssoSpec.server.gatewayRouteIds, [
    'solid-ext-sso-server-wellknown',
    'solid-ext-sso-server-protocol',
    'solid-ext-sso-server-auth-admin',
    'solid-ext-sso-server-manage',
  ]);
  assert.deepEqual(ssoSpec.server.gatewayExcludePaths, ['/.well-known/*', '/oauth2/*']);
  assert.deepEqual(ssoSpec.server.securityExcludePaths, []);
  assert.deepEqual(ssoSpec.adminWeb.moduleDirs, ['src/modules/ext-sso-server']);
  assert.deepEqual(ssoSpec.adminWeb.extraPaths, ['tests/extensions/extSsoServerViews.spec.ts']);
  assert.deepEqual(ssoSpec.adminWeb.jsMarkerBlocks, [{ fileRelPath: 'vite.config.ts', markerId: 'SSO_SERVER_PROXY' }]);
  assert.deepEqual(ssoSpec.adminWeb.nginxMarkerBlocks, [
    { fileRelPath: 'deploy/docker/default.conf.template', markerId: 'SSO_SERVER_PROXY' },
  ]);
  assert.deepEqual(ssoSpec.adminWebVben.moduleDirs, ['apps/web-solid/src/modules/ext-sso-server']);
  assert.deepEqual(ssoSpec.adminWebVben.jsMarkerBlocks, [
    { fileRelPath: 'apps/web-solid/vite.config.ts', markerId: 'SSO_SERVER_PROXY' },
  ]);
  assert.deepEqual(ssoSpec.adminWebVben.nginxMarkerBlocks, [
    { fileRelPath: 'deploy/docker/default.conf.template', markerId: 'SSO_SERVER_PROXY' },
  ]);
  assert.deepEqual(ssoSpec.adminWebVben.cspellWords, [
    'authreq',
    'jwks',
    'oidc',
    'openid',
    'pkce',
    'reauth',
    'rememberable',
    'ssocli',
    'ssosec',
    'userinfo',
  ]);
  assert.deepEqual(ssoSpec.e2e.extraPaths, [
    'e2e/src/clients/ext-sso-server-api-client.ts',
    'e2e/src/core/ext-sso-server-rules.ts',
    'e2e/src/pages/ext-sso-server-actions.ts',
    'e2e/tests/e2e/ext-sso-server.spec.ts',
    'e2e/tests/unit/ext-sso-server-rules.spec.ts',
  ]);
  assert.deepEqual(ssoSpec.compose.markerIds, ['SSO_SERVER_COMPOSE']);
  assert.deepEqual(ssoSpec.compose.envVars, [
    'SOLID_EXT_SSO_SERVER_ENABLED',
    'SOLID_EXT_SSO_SERVER_ISSUER',
    'SOLID_EXT_SSO_SERVER_ADMIN_ORIGIN',
    'SOLID_EXT_SSO_SERVER_ALLOW_INSECURE_HTTP',
    'SOLID_EXT_SSO_SERVER_ALLOWED_CUSTOM_SCHEMES',
  ]);
  assert.deepEqual(ssoSpec.compose.envDefaults, {
    SOLID_EXT_SSO_SERVER_ISSUER: '',
    SOLID_EXT_SSO_SERVER_ADMIN_ORIGIN: 'http://localhost:28000',
    SOLID_EXT_SSO_SERVER_ALLOW_INSECURE_HTTP: 'false',
    SOLID_EXT_SSO_SERVER_ALLOWED_CUSTOM_SCHEMES: '',
  });

  // 3. Compose Env 五态渲染与 sso-server × audit-diff 正交隔离校验
  const buildEnv = (mode, extensions) => {
    const { valid, errors, config } = validateAndNormalizeInput({
      mode,
      topology: 'polyrepo',
      serverMode: 'both',
      adminWebVariant: 'both',
      extensions,
      projectSlug: 'acme-erp',
      javaPackage: mode === 'full' ? 'com.acme.erp' : '',
      brandShortName: 'Acme ERP',
      appTitle: '星辰后台',
    });
    assert.equal(valid, true, errors.join('; '));
    return renderRootDeployEnvExample(deriveIdentity(config));
  };

  const fullAllEnv = buildEnv('full', 'all');
  assert.match(fullAllEnv, /^ACME_ERP_EXT_SSO_SERVER_ENABLED=true$/m);
  assert.match(fullAllEnv, /^ACME_ERP_EXT_SSO_SERVER_ISSUER=$/m);
  assert.match(fullAllEnv, /^ACME_ERP_EXT_SSO_SERVER_ADMIN_ORIGIN=http:\/\/localhost:28000$/m);
  assert.match(fullAllEnv, /^ACME_ERP_EXT_SSO_SERVER_ALLOW_INSECURE_HTTP=false$/m);

  const fullSsoOnlyEnv = buildEnv('full', 'sso-server');
  assert.match(fullSsoOnlyEnv, /^ACME_ERP_EXT_SSO_SERVER_ENABLED=true$/m);
  assert.match(fullSsoOnlyEnv, /^ACME_ERP_EXT_SSO_SERVER_ISSUER=$/m);
  assert.match(fullSsoOnlyEnv, /^ACME_ERP_EXT_SSO_SERVER_ADMIN_ORIGIN=http:\/\/localhost:28000$/m);
  assert.match(fullSsoOnlyEnv, /^ACME_ERP_EXT_SSO_SERVER_ALLOW_INSECURE_HTTP=false$/m);
  assert.equal(fullSsoOnlyEnv.includes('EXT_AUDIT_DIFF'), false);
  assert.equal(fullSsoOnlyEnv.includes('EXT_WORKFLOW'), false);
  assert.equal(fullSsoOnlyEnv.includes('EXT_PAY'), false);
  assert.equal(fullSsoOnlyEnv.includes('EXT_DOCUMENT'), false);
  assert.equal(fullSsoOnlyEnv.includes('EXT_I18N'), false);
  assert.equal(fullSsoOnlyEnv.includes('EXT_AI'), false);
  assert.equal(fullSsoOnlyEnv.includes('EXT_MEMBER'), false);
  assert.equal(fullSsoOnlyEnv.includes('EXT_MALL'), false);

  const fullAuditDiffOnlyEnv = buildEnv('full', 'audit-diff');
  assert.equal(fullAuditDiffOnlyEnv.includes('EXT_SSO_SERVER'), false);

  const brandSsoEnv = buildEnv('brand', 'sso-server');
  assert.match(brandSsoEnv, /^SOLID_EXT_SSO_SERVER_ENABLED=true$/m);
  assert.match(brandSsoEnv, /^SOLID_EXT_SSO_SERVER_ISSUER=$/m);
  assert.match(brandSsoEnv, /^SOLID_EXT_SSO_SERVER_ADMIN_ORIGIN=http:\/\/localhost:28000$/m);
  assert.match(brandSsoEnv, /^SOLID_EXT_SSO_SERVER_ALLOW_INSECURE_HTTP=false$/m);
  assert.match(brandSsoEnv, /^SOLID_EXT_AUDIT_DIFF_ENABLED=false$/m);

  const brandNoneEnv = buildEnv('brand', 'none');
  assert.match(brandNoneEnv, /^SOLID_EXT_SSO_SERVER_ENABLED=false$/m);
  assert.match(brandNoneEnv, /^SOLID_EXT_SSO_SERVER_ISSUER=$/m);
  assert.match(brandNoneEnv, /^SOLID_EXT_SSO_SERVER_ADMIN_ORIGIN=http:\/\/localhost:28000$/m);
  assert.match(brandNoneEnv, /^SOLID_EXT_SSO_SERVER_ALLOW_INSECURE_HTTP=false$/m);
  assert.match(brandNoneEnv, /^SOLID_EXT_WORKFLOW_ENABLED=false$/m);
  assert.match(brandNoneEnv, /^SOLID_EXT_WORKFLOW_UPLOAD_MODE=AUTO$/m);
  assert.match(brandNoneEnv, /^SOLID_EXT_WORKFLOW_NOTICE_ENABLED=true$/m);
  assert.match(brandNoneEnv, /^SOLID_EXT_PAY_ENABLED=false$/m);
  assert.match(brandNoneEnv, /^SOLID_EXT_PAY_ALLOW_MOCK_IN_PROD=false$/m);
  assert.match(brandNoneEnv, /^SOLID_EXT_PAY_PUBLIC_NOTIFY_BASE_URL=https:\/\/pay-notify\.example\.com$/m);
  assert.match(brandNoneEnv, /^SOLID_EXT_DOCUMENT_ENABLED=false$/m);
  assert.match(brandNoneEnv, /^SOLID_DOCUMENT_GOTENBERG_ENABLED=false$/m);
  assert.match(brandNoneEnv, /^SOLID_DOCUMENT_GOTENBERG_URL=$/m);
  assert.match(brandNoneEnv, /^SOLID_EXT_I18N_ENABLED=false$/m);
  assert.match(brandNoneEnv, /^SOLID_EXT_AI_ENABLED=false$/m);
  assert.match(brandNoneEnv, /^SOLID_EXT_AI_VECTOR_MODE=db$/m);
  assert.match(brandNoneEnv, /^SOLID_EXT_MEMBER_ENABLED=false$/m);
  assert.match(brandNoneEnv, /^SOLID_EXT_MEMBER_MOCK_LOGIN_ENABLED=false$/m);
  assert.match(brandNoneEnv, /^SOLID_EXT_MEMBER_ALLOW_MOCK_IN_PROD=false$/m);
  assert.match(brandNoneEnv, /^SOLID_EXT_MALL_ENABLED=false$/m);
  assert.match(brandNoneEnv, /^SOLID_EXT_MALL_MOCK_PAY_ENABLED=false$/m);
  assert.match(brandNoneEnv, /^SOLID_EXT_MALL_ALLOW_MOCK_IN_PROD=false$/m);
});

test('REAL-EXT-26: real workspace 4-way sso-server matrix passes full pruning and preserves core SPI, OidcUserClaims, allowZeroMenuAuth and /403 dual exit', async () => {
  const realRoot = path.resolve(import.meta.dirname, '..', '..', '..');
  if (!fs.existsSync(path.join(realRoot, 'ateng-solid-server', 'ateng-solid-ext-sso-server-api'))) {
    return;
  }

  const dirPrunedSso = makeTempDir('solid-real-sso-pruned-');
  const dirJointPruned = makeTempDir('solid-real-sso-joint-pruned-');
  const dirSsoOnly = makeTempDir('solid-real-sso-only-');
  const dirAllSso = makeTempDir('solid-real-sso-all-');

  try {
    copyRealWorkspaceWithoutHeavyDirs(realRoot, dirPrunedSso);
    copyRealWorkspaceWithoutHeavyDirs(realRoot, dirJointPruned);
    copyRealWorkspaceWithoutHeavyDirs(realRoot, dirSsoOnly);
    copyRealWorkspaceWithoutHeavyDirs(realRoot, dirAllSso);

    const e2eSsoServerFixtures = [
      'e2e/src/clients/ext-sso-server-api-client.ts',
      'e2e/src/core/ext-sso-server-rules.ts',
      'e2e/src/pages/ext-sso-server-actions.ts',
      'e2e/tests/e2e/ext-sso-server.spec.ts',
      'e2e/tests/unit/ext-sso-server-rules.spec.ts',
    ];

    const prevCwd = process.cwd();
    let resPrunedSso;
    let resJointPruned;
    let resSsoOnly;
    let resAllSso;
    try {
      process.chdir(dirPrunedSso);
      resPrunedSso = await runCli(
        commonCliArgs([
          '--extensions',
          'file,notice,openapi,auth-otp,job-local,auth-social,auth-mfa,open-platform,screen,message,task-center,audit-diff',
          '--keep-e2e',
          '--allow-prerelease',
        ]),
      );
      process.chdir(dirJointPruned);
      resJointPruned = await runCli(
        commonCliArgs([
          '--extensions',
          'file,notice,openapi,auth-otp,job-local,auth-mfa,open-platform,screen,message',
          '--allow-prerelease',
        ]),
      );
      process.chdir(dirSsoOnly);
      resSsoOnly = await runCli(
        commonCliArgs(['--extensions', 'sso-server', '--keep-e2e', '--allow-prerelease']),
      );
      process.chdir(dirAllSso);
      resAllSso = await runCli(commonCliArgs(['--extensions', 'all', '--allow-prerelease']));
    } finally {
      process.chdir(prevCwd);
    }

    // 1. 组合 1：单裁 sso-server（保留其余 12 个扩展与常驻内核 SPI/零菜单免登/403 双出口）
    assert.equal(resPrunedSso.exitCode, 0);
    assert.equal(resPrunedSso.report.guardReport.foundationIntegrityOk, true);
    assert.deepEqual(resPrunedSso.report.guardReport.residualHits, []);
    assert.deepEqual(
      [...resPrunedSso.report.stackProfile.prunedSharedAssets].sort(),
      ['document', 'vben-markdown-sanitize'],
    );

    const srvPrunedSso = path.join(dirPrunedSso, 'acme-erp-server');
    for (const slice of ['api', 'auth', 'storage']) {
      assert.equal(fs.existsSync(path.join(srvPrunedSso, `ateng-solid-ext-sso-server-${slice}`)), false);
      assert.equal(fs.existsSync(path.join(srvPrunedSso, `acme-erp-ext-sso-server-${slice}`)), false);
    }

    const rootPomPrunedSso = fs.readFileSync(path.join(srvPrunedSso, 'pom.xml'), 'utf8');
    assert.equal(rootPomPrunedSso.includes('ext-sso-server'), false);
    assert.equal(rootPomPrunedSso.includes('SSO_SERVER'), false);

    for (const pomRel of [
      'acme-erp-bootstrap/pom.xml',
      'acme-erp-cloud/acme-erp-cloud-auth/pom.xml',
      'acme-erp-cloud/acme-erp-cloud-system/pom.xml',
    ]) {
      const pomText = fs.readFileSync(path.join(srvPrunedSso, pomRel), 'utf8');
      assert.equal(pomText.includes('ext-sso-server'), false);
      assert.equal(pomText.includes('EXT:SSO_SERVER_DEP'), false);
      assert.equal(pomText.includes('ateng-boot-oauth2-server'), false);
    }

    for (const removedCloudRel of [
      'acme-erp-cloud/acme-erp-cloud-auth/src/main/java/com/acme/erp/cloud/auth/config/ExtSsoServerDubboReferenceConfiguration.java',
      'acme-erp-cloud/acme-erp-cloud-system/src/main/java/com/acme/erp/cloud/system/facade/RemoteSsoServerRuntimeDubboFacade.java',
      'acme-erp-cloud/acme-erp-cloud-gateway/src/main/java/com/acme/erp/cloud/gateway/config/SsoServerGatewayCorsOriginProvider.java',
      'acme-erp-cloud/acme-erp-cloud-auth/src/test/java/com/acme/erp/cloud/auth/CloudAuthExtSsoServerIntegrationTest.java',
      'acme-erp-cloud/acme-erp-cloud-system/src/test/java/com/acme/erp/cloud/system/RemoteSsoServerRuntimeDubboFacadeTest.java',
      'acme-erp-cloud/acme-erp-cloud-gateway/src/test/java/com/acme/erp/cloud/gateway/CloudGatewayExtSsoServerContractAndRouteTest.java',
    ]) {
      assert.equal(fs.existsSync(path.join(srvPrunedSso, removedCloudRel)), false);
    }

    for (const ymlRel of [
      'acme-erp-bootstrap/src/main/resources/application.yml',
      'acme-erp-cloud/acme-erp-cloud-auth/src/main/resources/application.yml',
      'acme-erp-cloud/acme-erp-cloud-system/src/main/resources/application.yml',
      'acme-erp-cloud/acme-erp-cloud-gateway/src/main/resources/application.yml',
      'deploy/nacos/acme-erp-cloud-auth.yaml',
      'deploy/nacos/acme-erp-cloud-system.yaml',
      'deploy/nacos/acme-erp-cloud-gateway.yaml',
    ]) {
      const ymlText = fs.readFileSync(path.join(srvPrunedSso, ymlRel), 'utf8');
      assert.equal(ymlText.includes('EXT:SSO_SERVER_CFG'), false);
      assert.equal(ymlText.includes('sso-server:'), false);
      assert.equal(ymlText.includes('/.well-known/*'), false);
      assert.equal(ymlText.includes('/oauth2/*'), false);
    }

    for (const gwTestRel of [
      'acme-erp-cloud/acme-erp-cloud-gateway/src/test/java/com/acme/erp/cloud/gateway/CloudConfigTemplatesContractTest.java',
      'acme-erp-cloud/acme-erp-cloud-gateway/src/test/java/com/acme/erp/cloud/gateway/GatewayYamlBaselineTest.java',
    ]) {
      const gwTestText = fs.readFileSync(path.join(srvPrunedSso, gwTestRel), 'utf8');
      assert.equal(gwTestText.includes('EXT:SSO_SERVER_CFG'), false);
      assert.equal(gwTestText.includes('/.well-known/*'), false);
      assert.equal(gwTestText.includes('/oauth2/*'), false);
    }

    const prunedSsoRoutes = JSON.parse(
      fs.readFileSync(path.join(srvPrunedSso, 'deploy', 'nacos', 'gateway-routes.json'), 'utf8'),
    );
    assert.equal(prunedSsoRoutes.some(r => String(r.id).includes('ext-sso-server')), false);
    assert.equal(prunedSsoRoutes.some(r => r.id === 'acme-erp-ext-audit-diff'), true);

    // 关键门禁：裁剪 sso-server 后共享内核 SPI、OIDC Claims DTO、零菜单豁免与 /403 双出口完整留存
    assert.equal(
      fs.existsSync(
        path.join(srvPrunedSso, 'acme-erp-common/src/main/java/com/acme/erp/common/spi/auth/AuthPostLogoutHook.java'),
      ),
      true,
    );
    assert.equal(
      fs.existsSync(
        path.join(
          srvPrunedSso,
          'acme-erp-system-api/src/main/java/com/acme/erp/system/api/dto/OidcUserClaimsDTO.java',
        ),
      ),
      true,
    );
    const remoteUserServicePruned = fs.readFileSync(
      path.join(
        srvPrunedSso,
        'acme-erp-system-api/src/main/java/com/acme/erp/system/api/service/RemoteUserService.java',
      ),
      'utf8',
    );
    assert.equal(remoteUserServicePruned.includes('getOidcUserClaims'), true);

    const webPrunedSso = path.join(dirPrunedSso, 'acme-erp-admin-web');
    assert.equal(fs.existsSync(path.join(webPrunedSso, 'src', 'modules', 'ext-sso-server')), false);
    assert.equal(
      fs.existsSync(path.join(webPrunedSso, 'tests', 'extensions', 'extSsoServerViews.spec.ts')),
      false,
    );
    for (const proxyRel of ['vite.config.ts', 'deploy/docker/default.conf.template']) {
      const proxyText = fs.readFileSync(path.join(webPrunedSso, proxyRel), 'utf8');
      assert.equal(proxyText.includes('EXT:SSO_SERVER_PROXY'), false);
      assert.equal(proxyText.includes('/.well-known'), false);
      assert.equal(proxyText.includes('/oauth2'), false);
    }
    assert.equal(
      fs.readFileSync(path.join(webPrunedSso, 'src', 'router', 'guards.ts'), 'utf8').includes('allowZeroMenuAuth'),
      true,
    );
    assert.equal(fs.existsSync(path.join(webPrunedSso, 'src', 'views', 'error', '403.vue')), true);

    const vbenPrunedSso = path.join(dirPrunedSso, 'acme-erp-admin-web-vben');
    assert.equal(
      fs.existsSync(path.join(vbenPrunedSso, 'apps', 'web-admin', 'src', 'modules', 'ext-sso-server')),
      false,
    );
    for (const vbenProxyRel of ['apps/web-admin/vite.config.ts', 'deploy/docker/default.conf.template']) {
      const vbenProxyText = fs.readFileSync(path.join(vbenPrunedSso, vbenProxyRel), 'utf8');
      assert.equal(vbenProxyText.includes('EXT:SSO_SERVER_PROXY'), false);
      assert.equal(vbenProxyText.includes('/.well-known'), false);
      assert.equal(vbenProxyText.includes('/oauth2'), false);
    }
    const vbenPrunedSsoCspell = JSON.parse(fs.readFileSync(path.join(vbenPrunedSso, 'cspell.json'), 'utf8'));
    for (const removedWord of ['authreq', 'jwks', 'openid', 'pkce', 'reauth', 'rememberable', 'ssocli', 'ssosec', 'userinfo']) {
      assert.equal(vbenPrunedSsoCspell.words.includes(removedWord), false);
    }
    // auth-social 保留时共享词条 oidc 必须继续留存
    assert.equal(vbenPrunedSsoCspell.words.includes('oidc'), true);
    assert.equal(
      fs.readFileSync(path.join(vbenPrunedSso, 'apps', 'web-admin', 'src', 'router', 'guard.ts'), 'utf8').includes(
        'allowZeroMenuAuth',
      ),
      true,
    );
    assert.equal(
      fs.existsSync(path.join(vbenPrunedSso, 'apps', 'web-admin', 'src', 'layouts', 'fallback-layout.vue')),
      true,
    );

    for (const envPath of [
      path.join(dirPrunedSso, 'deploy', 'compose', '.env.example'),
      path.join(srvPrunedSso, 'deploy', 'compose', '.env.example'),
    ]) {
      const envText = fs.readFileSync(envPath, 'utf8');
      assert.equal(envText.includes('EXT:SSO_SERVER_COMPOSE'), false);
      assert.equal(/^[A-Z0-9_]*EXT_SSO_SERVER_/m.test(envText), false);
    }
    for (const rel of e2eSsoServerFixtures) {
      assert.equal(fs.existsSync(path.join(dirPrunedSso, rel)), false);
    }
    assert.equal(fs.existsSync(path.join(dirPrunedSso, 'e2e', 'tests', 'e2e', 'ext-audit-diff.spec.ts')), true);

    // 2. 组合 2：联合裁剪 sso-server + audit-diff + task-center + auth-social
    assert.equal(resJointPruned.exitCode, 0);
    assert.equal(resJointPruned.report.guardReport.foundationIntegrityOk, true);
    assert.deepEqual(resJointPruned.report.guardReport.residualHits, []);
    assert.deepEqual(
      [...resJointPruned.report.stackProfile.prunedSharedAssets].sort(),
      ['document', 'vben-markdown-sanitize'],
    );

    const srvJoint = path.join(dirJointPruned, 'acme-erp-server');
    for (const prunedMod of [
      'acme-erp-ext-sso-server-api',
      'acme-erp-ext-sso-server-auth',
      'acme-erp-ext-sso-server-storage',
      'acme-erp-ext-audit-diff',
      'acme-erp-ext-task-center',
      'acme-erp-ext-auth-social-api',
      'acme-erp-ext-auth-social-auth',
      'acme-erp-ext-auth-social-storage',
    ]) {
      assert.equal(fs.existsSync(path.join(srvJoint, prunedMod)), false);
    }
    const jointRoutes = JSON.parse(
      fs.readFileSync(path.join(srvJoint, 'deploy', 'nacos', 'gateway-routes.json'), 'utf8'),
    );
    assert.equal(jointRoutes.some(r => String(r.id).includes('ext-sso-server')), false);
    assert.equal(jointRoutes.some(r => String(r.id).includes('ext-audit-diff')), false);
    assert.equal(jointRoutes.some(r => String(r.id).includes('ext-task-center')), false);
    assert.equal(jointRoutes.some(r => String(r.id).includes('ext-auth-social')), false);

    const vbenJointCspell = JSON.parse(
      fs.readFileSync(path.join(dirJointPruned, 'acme-erp-admin-web-vben', 'cspell.json'), 'utf8'),
    );
    assert.equal(vbenJointCspell.words.includes('oidc'), false);
    assert.equal(vbenJointCspell.words.includes('jwks'), false);
    assert.equal(vbenJointCspell.words.includes('auditdiff'), false);

    // 3. 组合 3：单留 sso-server（裁剪其余扩展）-> 完整保留三切片模块、Cloud 桥接、4 条路由与双端代理，且归零 realtime/sms-mail/barcode-qrcode
    assert.equal(resSsoOnly.exitCode, 0);
    assert.equal(resSsoOnly.report.guardReport.foundationIntegrityOk, true);
    assert.deepEqual(resSsoOnly.report.guardReport.residualHits, []);
    assert.deepEqual(
      [...resSsoOnly.report.stackProfile.prunedSharedAssets].sort(),
      ['barcode-qrcode', 'document', 'realtime', 'sms-mail', 'vben-markdown-sanitize'],
    );

    const srvOnlySso = path.join(dirSsoOnly, 'acme-erp-server');
    for (const slice of ['api', 'auth', 'storage']) {
      assert.equal(fs.existsSync(path.join(srvOnlySso, `acme-erp-ext-sso-server-${slice}`)), true);
    }
    for (const otherMod of [
      'acme-erp-ext-audit-diff',
      'acme-erp-ext-file',
      'acme-erp-ext-open-platform',
      'acme-erp-ext-screen',
    ]) {
      assert.equal(fs.existsSync(path.join(srvOnlySso, otherMod)), false);
    }
    for (const retainedJavaRel of [
      'acme-erp-ext-sso-server-api/src/main/java/com/acme/erp/ext/sso/server/api/properties/AcmeErpExtSsoServerProperties.java',
      'acme-erp-ext-sso-server-auth/src/main/java/com/acme/erp/ext/sso/server/auth/spi/AcmeErpSsoClientLoader.java',
      'acme-erp-ext-sso-server-auth/src/main/java/com/acme/erp/ext/sso/server/auth/spi/AcmeErpSsoConsentStore.java',
      'acme-erp-ext-sso-server-auth/src/main/java/com/acme/erp/ext/sso/server/auth/spi/AcmeErpSsoJwkSetProvider.java',
      'acme-erp-ext-sso-server-auth/src/main/java/com/acme/erp/ext/sso/server/auth/spi/AcmeErpSsoJwsSigner.java',
      'acme-erp-ext-sso-server-auth/src/main/java/com/acme/erp/ext/sso/server/auth/spi/AcmeErpSsoSubjectResolver.java',
      'acme-erp-ext-sso-server-auth/src/main/java/com/acme/erp/ext/sso/server/auth/spi/AcmeErpSsoUserClaimsProvider.java',
      'acme-erp-cloud/acme-erp-cloud-auth/src/main/java/com/acme/erp/cloud/auth/config/ExtSsoServerDubboReferenceConfiguration.java',
      'acme-erp-cloud/acme-erp-cloud-system/src/main/java/com/acme/erp/cloud/system/facade/RemoteSsoServerRuntimeDubboFacade.java',
      'acme-erp-cloud/acme-erp-cloud-gateway/src/main/java/com/acme/erp/cloud/gateway/config/SsoServerGatewayCorsOriginProvider.java',
    ]) {
      assert.equal(fs.existsSync(path.join(srvOnlySso, retainedJavaRel)), true);
    }
    const ssoSpringFactories = fs.readFileSync(
      path.join(srvOnlySso, 'acme-erp-ext-sso-server-api/src/main/resources/META-INF/spring.factories'),
      'utf8',
    );
    assert.equal(
      ssoSpringFactories.includes('com.acme.erp.ext.sso.server.api.env.ExtSsoServerEnvironmentPostProcessor'),
      true,
    );

    const onlySsoRoutes = JSON.parse(
      fs.readFileSync(path.join(srvOnlySso, 'deploy', 'nacos', 'gateway-routes.json'), 'utf8'),
    );
    for (const expectedRouteId of [
      'acme-erp-ext-sso-server-wellknown',
      'acme-erp-ext-sso-server-protocol',
      'acme-erp-ext-sso-server-auth-admin',
      'acme-erp-ext-sso-server-manage',
    ]) {
      assert.equal(onlySsoRoutes.some(r => r.id === expectedRouteId), true);
    }
    assert.equal(onlySsoRoutes.some(r => String(r.id).includes('ext-audit-diff')), false);

    const webOnlySso = path.join(dirSsoOnly, 'acme-erp-admin-web');
    assert.equal(fs.existsSync(path.join(webOnlySso, 'src', 'modules', 'ext-sso-server')), true);
    assert.equal(fs.existsSync(path.join(webOnlySso, 'tests', 'extensions', 'extSsoServerViews.spec.ts')), true);
    assert.equal(fs.readFileSync(path.join(webOnlySso, 'vite.config.ts'), 'utf8').includes('EXT:SSO_SERVER_PROXY'), true);
    assert.equal(fs.readFileSync(path.join(webOnlySso, 'vite.config.ts'), 'utf8').includes('EXT:OPENAPI_PROXY'), false);
    assert.equal(fs.readFileSync(path.join(webOnlySso, 'vite.config.ts'), 'utf8').includes('EXT:SCREEN_PROXY'), false);
    assert.equal(
      fs
        .readFileSync(path.join(webOnlySso, 'deploy', 'docker', 'default.conf.template'), 'utf8')
        .includes('EXT:SSO_SERVER_PROXY'),
      true,
    );

    const vbenOnlySso = path.join(dirSsoOnly, 'acme-erp-admin-web-vben');
    assert.equal(fs.existsSync(path.join(vbenOnlySso, 'apps', 'web-admin', 'src', 'modules', 'ext-sso-server')), true);
    assert.equal(
      fs.readFileSync(path.join(vbenOnlySso, 'apps', 'web-admin', 'vite.config.ts'), 'utf8').includes('EXT:SSO_SERVER_PROXY'),
      true,
    );
    assert.equal(
      fs
        .readFileSync(path.join(vbenOnlySso, 'deploy', 'docker', 'default.conf.template'), 'utf8')
        .includes('EXT:SSO_SERVER_PROXY'),
      true,
    );
    const vbenOnlySsoCspell = JSON.parse(fs.readFileSync(path.join(vbenOnlySso, 'cspell.json'), 'utf8'));
    assert.equal(vbenOnlySsoCspell.words.includes('oidc'), true);
    assert.equal(vbenOnlySsoCspell.words.includes('jwks'), true);
    assert.equal(vbenOnlySsoCspell.words.includes('pkce'), true);
    assert.equal(vbenOnlySsoCspell.words.includes('auditdiff'), false);

    for (const envPath of [
      path.join(dirSsoOnly, 'deploy', 'compose', '.env.example'),
      path.join(srvOnlySso, 'deploy', 'compose', '.env.example'),
    ]) {
      const envText = fs.readFileSync(envPath, 'utf8');
      assert.match(envText, /^ACME_ERP_EXT_SSO_SERVER_ENABLED=true$/m);
      assert.match(envText, /^ACME_ERP_EXT_SSO_SERVER_ISSUER=$/m);
      assert.match(envText, /^ACME_ERP_EXT_SSO_SERVER_ADMIN_ORIGIN=http:\/\/localhost:28000$/m);
      assert.match(envText, /^ACME_ERP_EXT_SSO_SERVER_ALLOW_INSECURE_HTTP=false$/m);
    }
    for (const rel of e2eSsoServerFixtures) {
      assert.equal(fs.existsSync(path.join(dirSsoOnly, rel)), true);
    }
    assert.equal(fs.existsSync(path.join(dirSsoOnly, 'e2e', 'tests', 'e2e', 'ext-audit-diff.spec.ts')), false);

    // 4. 组合 4：全保留（--extensions all）-> sso-server 与其余扩展完整共存，双红线全绿
    assert.equal(resAllSso.exitCode, 0);
    assert.equal(resAllSso.report.guardReport.foundationIntegrityOk, true);
    assert.deepEqual(resAllSso.report.guardReport.residualHits, []);
    assert.deepEqual(resAllSso.report.stackProfile.prunedSharedAssets, []);

    const srvAllSso = path.join(dirAllSso, 'acme-erp-server');
    for (const slice of ['api', 'auth', 'storage']) {
      assert.equal(fs.existsSync(path.join(srvAllSso, `acme-erp-ext-sso-server-${slice}`)), true);
    }
    assert.equal(
      fs.existsSync(path.join(dirAllSso, 'acme-erp-admin-web', 'src', 'modules', 'ext-sso-server')),
      true,
    );
    assert.equal(
      fs.existsSync(path.join(dirAllSso, 'acme-erp-admin-web-vben', 'apps', 'web-admin', 'src', 'modules', 'ext-sso-server')),
      true,
    );
    const allSsoRoutes = JSON.parse(
      fs.readFileSync(path.join(srvAllSso, 'deploy', 'nacos', 'gateway-routes.json'), 'utf8'),
    );
    for (const expectedRouteId of [
      'acme-erp-ext-sso-server-wellknown',
      'acme-erp-ext-sso-server-protocol',
      'acme-erp-ext-sso-server-auth-admin',
      'acme-erp-ext-sso-server-manage',
    ]) {
      assert.equal(allSsoRoutes.some(r => r.id === expectedRouteId), true);
    }
    for (const envPath of [
      path.join(dirAllSso, 'deploy', 'compose', '.env.example'),
      path.join(srvAllSso, 'deploy', 'compose', '.env.example'),
    ]) {
      const envText = fs.readFileSync(envPath, 'utf8');
      assert.match(envText, /^ACME_ERP_EXT_SSO_SERVER_ENABLED=true$/m);
      assert.match(envText, /^ACME_ERP_EXT_SSO_SERVER_ISSUER=$/m);
      assert.match(envText, /^ACME_ERP_EXT_SSO_SERVER_ADMIN_ORIGIN=http:\/\/localhost:28000$/m);
      assert.match(envText, /^ACME_ERP_EXT_SSO_SERVER_ALLOW_INSECURE_HTTP=false$/m);
    }
  } finally {
    fs.rmSync(dirPrunedSso, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    fs.rmSync(dirJointPruned, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    fs.rmSync(dirSsoOnly, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    fs.rmSync(dirAllSso, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  }
});

test('REAL-EXT-27: OFFICIAL_EXTENSIONS registers workflow cleanly with zero new SHARED_FOUNDATION_ASSETS and renders full/brand compose env defaults', () => {
  // 1. 严禁向 SHARED_FOUNDATION_ASSETS 新增条目（NoticeSendService Noop 与 RemoteRecipientService 为常驻共享内核接缝）
  assert.deepEqual(
    SHARED_FOUNDATION_ASSETS.map(asset => asset.id),
    ['realtime', 'sms-mail', 'barcode-qrcode', 'document', 'vben-markdown-sanitize'],
  );
  assert.deepEqual(
    resolvePrunedSharedAssets(['workflow']).map(asset => asset.id).sort(),
    ['barcode-qrcode', 'document', 'realtime', 'sms-mail', 'vben-markdown-sanitize'],
  );
  assert.deepEqual(
    resolvePrunedSharedAssets(['notice', 'auth-otp', 'pay', 'document', 'portal']).map(asset => asset.id),
    [],
  );

  // 2. workflow 声明式清单字段完整性校验
  const workflowSpec = OFFICIAL_EXTENSIONS.find(spec => spec.id === 'workflow');
  assert.ok(workflowSpec);
  assert.deepEqual(workflowSpec.requiresExtensions, []);
  assert.equal(workflowSpec.requiresServer, true);
  assert.equal(workflowSpec.skipProdFiles, false);
  assert.deepEqual(workflowSpec.anchorsExclusionMarkerIds, [
    'WORKFLOW_DEP',
    'WORKFLOW_CFG',
    'WORKFLOW_COMPOSE',
    'WORKFLOW_CHUNK',
  ]);
  assert.equal(workflowSpec.anchorsExclusionPatterns.length, 5);
  assert.deepEqual(workflowSpec.runtimeToggleConfigKeys, ['ateng.solid.ext.workflow.enabled']);
  assert.deepEqual(workflowSpec.runtimeToggleEnvVars, ['SOLID_EXT_WORKFLOW_ENABLED']);
  assert.deepEqual(workflowSpec.server.mavenModules, [
    'ateng-solid-ext-workflow-api',
    'ateng-solid-ext-workflow',
  ]);
  assert.equal(workflowSpec.server.hostDependencies.length, 4);
  assert.deepEqual(workflowSpec.server.extraPaths, [
    'ateng-solid-bootstrap/src/test/java/io/github/atengk/solid/ExtWorkflowLifecycleAndApiIntegrationTest.java',
    'ateng-solid-cloud/ateng-solid-cloud-system/src/main/java/io/github/atengk/solid/cloud/system/facade/RemoteWorkflowDubboFacade.java',
    'ateng-solid-cloud/ateng-solid-cloud-gateway/src/test/java/io/github/atengk/solid/cloud/gateway/CloudGatewayExtWorkflowContractTest.java',
    'ateng-solid-cloud/ateng-solid-cloud-gateway/src/test/java/io/github/atengk/solid/cloud/gateway/CloudGatewayExtWorkflowRouteIntegrationTest.java',
  ]);
  assert.deepEqual(workflowSpec.server.classSuffixes, [
    'ExtWorkflowProperties',
    'WorkflowServiceTaskHandler',
    'WorkflowAssigneeResolver',
    'WorkflowAssigneeResolverTest',
    'WorkflowOperatorProvider',
    'WorkflowTenantProvider',
  ]);
  assert.equal(workflowSpec.server.yamlMarkerBlocks.length, 5);
  assert.deepEqual(workflowSpec.server.gatewayRouteIds, ['solid-ext-workflow']);
  assert.deepEqual(workflowSpec.server.gatewayExcludePaths, []);
  assert.deepEqual(workflowSpec.server.securityExcludePaths, []);
  assert.deepEqual(workflowSpec.adminWeb.moduleDirs, ['src/modules/ext-workflow']);
  assert.deepEqual(workflowSpec.adminWeb.extraPaths, ['tests/extensions/extWorkflowViews.spec.ts']);
  assert.deepEqual(workflowSpec.adminWeb.jsMarkerBlocks, [
    { fileRelPath: 'vite.config.ts', markerId: 'WORKFLOW_CHUNK' },
  ]);
  assert.deepEqual(workflowSpec.adminWeb.packageDependencies, [
    '@atengk/flow-vue',
    '@atengk/form-designer-vue',
    '@logicflow/core',
    '@logicflow/extension',
  ]);
  assert.deepEqual(workflowSpec.adminWebVben.moduleDirs, ['apps/web-solid/src/modules/ext-workflow']);
  assert.deepEqual(workflowSpec.adminWebVben.extraPaths, []);
  assert.deepEqual(workflowSpec.adminWebVben.jsMarkerBlocks, []);
  assert.deepEqual(workflowSpec.adminWebVben.cspellWords, ['jscode', 'spel']);
  assert.deepEqual(workflowSpec.e2e.extraPaths, [
    'e2e/src/clients/ext-workflow-api-client.ts',
    'e2e/src/core/ext-workflow-rules.ts',
    'e2e/src/pages/ext-workflow-actions.ts',
    'e2e/tests/e2e/ext-workflow.spec.ts',
    'e2e/tests/e2e/ext-workflow-desktop.spec.ts',
    'e2e/tests/unit/ext-workflow-rules.spec.ts',
  ]);
  assert.deepEqual(workflowSpec.compose.markerIds, ['WORKFLOW_COMPOSE']);
  assert.deepEqual(workflowSpec.compose.envVars, [
    'SOLID_EXT_WORKFLOW_ENABLED',
    'SOLID_EXT_WORKFLOW_UPLOAD_MODE',
    'SOLID_EXT_WORKFLOW_NOTICE_ENABLED',
  ]);
  assert.deepEqual(workflowSpec.compose.envDefaults, {
    SOLID_EXT_WORKFLOW_UPLOAD_MODE: 'AUTO',
    SOLID_EXT_WORKFLOW_NOTICE_ENABLED: 'true',
  });

  // 3. Compose Env 五态渲染与 workflow × sso-server 正交隔离校验
  const buildEnv = (mode, extensions) => {
    const { valid, errors, config } = validateAndNormalizeInput({
      mode,
      topology: 'polyrepo',
      serverMode: 'both',
      adminWebVariant: 'both',
      extensions,
      projectSlug: 'acme-erp',
      javaPackage: mode === 'full' ? 'com.acme.erp' : '',
      brandShortName: 'Acme ERP',
      appTitle: '星辰后台',
    });
    assert.equal(valid, true, errors.join('; '));
    return renderRootDeployEnvExample(deriveIdentity(config));
  };

  const fullAllEnv = buildEnv('full', 'all');
  assert.match(fullAllEnv, /^ACME_ERP_EXT_WORKFLOW_ENABLED=true$/m);
  assert.match(fullAllEnv, /^ACME_ERP_EXT_WORKFLOW_UPLOAD_MODE=AUTO$/m);
  assert.match(fullAllEnv, /^ACME_ERP_EXT_WORKFLOW_NOTICE_ENABLED=true$/m);

  const fullWorkflowOnlyEnv = buildEnv('full', 'workflow');
  assert.match(fullWorkflowOnlyEnv, /^ACME_ERP_EXT_WORKFLOW_ENABLED=true$/m);
  assert.match(fullWorkflowOnlyEnv, /^ACME_ERP_EXT_WORKFLOW_UPLOAD_MODE=AUTO$/m);
  assert.match(fullWorkflowOnlyEnv, /^ACME_ERP_EXT_WORKFLOW_NOTICE_ENABLED=true$/m);
  assert.equal(fullWorkflowOnlyEnv.includes('EXT_SSO_SERVER'), false);

  const fullSsoOnlyEnv = buildEnv('full', 'sso-server');
  assert.equal(fullSsoOnlyEnv.includes('EXT_WORKFLOW'), false);

  const brandWorkflowEnv = buildEnv('brand', 'workflow');
  assert.match(brandWorkflowEnv, /^SOLID_EXT_WORKFLOW_ENABLED=true$/m);
  assert.match(brandWorkflowEnv, /^SOLID_EXT_WORKFLOW_UPLOAD_MODE=AUTO$/m);
  assert.match(brandWorkflowEnv, /^SOLID_EXT_WORKFLOW_NOTICE_ENABLED=true$/m);
  assert.match(brandWorkflowEnv, /^SOLID_EXT_SSO_SERVER_ENABLED=false$/m);

  const brandNoneEnv = buildEnv('brand', 'none');
  assert.match(brandNoneEnv, /^SOLID_EXT_WORKFLOW_ENABLED=false$/m);
  assert.match(brandNoneEnv, /^SOLID_EXT_WORKFLOW_UPLOAD_MODE=AUTO$/m);
  assert.match(brandNoneEnv, /^SOLID_EXT_WORKFLOW_NOTICE_ENABLED=true$/m);
  assert.match(brandNoneEnv, /^SOLID_EXT_PAY_ENABLED=false$/m);
  assert.match(brandNoneEnv, /^SOLID_EXT_PAY_ALLOW_MOCK_IN_PROD=false$/m);
  assert.match(brandNoneEnv, /^SOLID_EXT_PAY_PUBLIC_NOTIFY_BASE_URL=https:\/\/pay-notify\.example\.com$/m);
  assert.match(brandNoneEnv, /^SOLID_EXT_DOCUMENT_ENABLED=false$/m);
  assert.match(brandNoneEnv, /^SOLID_DOCUMENT_GOTENBERG_ENABLED=false$/m);
  assert.match(brandNoneEnv, /^SOLID_DOCUMENT_GOTENBERG_URL=$/m);
  assert.match(brandNoneEnv, /^SOLID_EXT_I18N_ENABLED=false$/m);
  assert.match(brandNoneEnv, /^SOLID_EXT_AI_ENABLED=false$/m);
  assert.match(brandNoneEnv, /^SOLID_EXT_AI_VECTOR_MODE=db$/m);
  assert.match(brandNoneEnv, /^SOLID_EXT_MEMBER_ENABLED=false$/m);
  assert.match(brandNoneEnv, /^SOLID_EXT_MEMBER_MOCK_LOGIN_ENABLED=false$/m);
  assert.match(brandNoneEnv, /^SOLID_EXT_MEMBER_ALLOW_MOCK_IN_PROD=false$/m);
  assert.match(brandNoneEnv, /^SOLID_EXT_MALL_ENABLED=false$/m);
  assert.match(brandNoneEnv, /^SOLID_EXT_MALL_MOCK_PAY_ENABLED=false$/m);
  assert.match(brandNoneEnv, /^SOLID_EXT_MALL_ALLOW_MOCK_IN_PROD=false$/m);
});

test('REAL-EXT-28: real workspace 4-way workflow matrix passes full pruning, strips flow/form packages and preserves NoticeSendService Noop and RemoteRecipientService', async () => {
  const realRoot = path.resolve(import.meta.dirname, '..', '..', '..');
  if (!fs.existsSync(path.join(realRoot, 'ateng-solid-server', 'ateng-solid-ext-workflow-api'))) {
    return;
  }

  const dirPrunedWorkflow = makeTempDir('solid-real-workflow-pruned-');
  const dirJointPruned = makeTempDir('solid-real-workflow-joint-pruned-');
  const dirWorkflowOnly = makeTempDir('solid-real-workflow-only-');
  const dirAllWorkflow = makeTempDir('solid-real-workflow-all-');

  try {
    copyRealWorkspaceWithoutHeavyDirs(realRoot, dirPrunedWorkflow);
    copyRealWorkspaceWithoutHeavyDirs(realRoot, dirJointPruned);
    copyRealWorkspaceWithoutHeavyDirs(realRoot, dirWorkflowOnly);
    copyRealWorkspaceWithoutHeavyDirs(realRoot, dirAllWorkflow);

    const e2eWorkflowFixtures = [
      'e2e/src/clients/ext-workflow-api-client.ts',
      'e2e/src/core/ext-workflow-rules.ts',
      'e2e/src/pages/ext-workflow-actions.ts',
      'e2e/tests/e2e/ext-workflow.spec.ts',
      'e2e/tests/unit/ext-workflow-rules.spec.ts',
    ];
    for (const dir of [dirPrunedWorkflow, dirJointPruned, dirWorkflowOnly, dirAllWorkflow]) {
      for (const rel of e2eWorkflowFixtures) {
        const abs = path.join(dir, rel);
        if (!fs.existsSync(abs)) {
          fs.mkdirSync(path.dirname(abs), { recursive: true });
          fs.writeFileSync(abs, '// workflow e2e placeholder\n', 'utf8');
        }
      }
    }

    const prevCwd = process.cwd();
    let resPrunedWorkflow;
    let resJointPruned;
    let resWorkflowOnly;
    let resAllWorkflow;
    try {
      process.chdir(dirPrunedWorkflow);
      resPrunedWorkflow = await runCli(
        commonCliArgs([
          '--extensions',
          'file,notice,openapi,auth-otp,job-local,auth-social,auth-mfa,open-platform,screen,message,task-center,audit-diff,sso-server',
          '--keep-e2e',
          '--allow-prerelease',
        ]),
      );
      process.chdir(dirJointPruned);
      resJointPruned = await runCli(commonCliArgs(['--extensions', 'none', '--allow-prerelease']));
      process.chdir(dirWorkflowOnly);
      resWorkflowOnly = await runCli(
        commonCliArgs(['--extensions', 'workflow', '--keep-e2e', '--allow-prerelease']),
      );
      process.chdir(dirAllWorkflow);
      resAllWorkflow = await runCli(commonCliArgs(['--extensions', 'all', '--allow-prerelease']));
    } finally {
      process.chdir(prevCwd);
    }

    // 1. 组合 1：单裁 workflow（保留其余 13 个扩展与 NoticeSendService Noop / RemoteRecipientService 常驻内核接缝）
    assert.equal(resPrunedWorkflow.exitCode, 0);
    assert.equal(resPrunedWorkflow.report.guardReport.foundationIntegrityOk, true);
    assert.deepEqual(resPrunedWorkflow.report.guardReport.residualHits, []);
    assert.deepEqual(
      [...resPrunedWorkflow.report.stackProfile.prunedSharedAssets].sort(),
      ['document', 'vben-markdown-sanitize'],
    );

    const srvPrunedWf = path.join(dirPrunedWorkflow, 'acme-erp-server');
    for (const suffix of ['-api', '']) {
      assert.equal(fs.existsSync(path.join(srvPrunedWf, `ateng-solid-ext-workflow${suffix}`)), false);
      assert.equal(fs.existsSync(path.join(srvPrunedWf, `acme-erp-ext-workflow${suffix}`)), false);
    }

    const rootPomPrunedWf = fs.readFileSync(path.join(srvPrunedWf, 'pom.xml'), 'utf8');
    assert.equal(rootPomPrunedWf.includes('ext-workflow'), false);
    assert.equal(rootPomPrunedWf.includes('WORKFLOW_DEP'), false);

    for (const pomRel of ['acme-erp-bootstrap/pom.xml', 'acme-erp-cloud/acme-erp-cloud-system/pom.xml']) {
      const pomText = fs.readFileSync(path.join(srvPrunedWf, pomRel), 'utf8');
      assert.equal(pomText.includes('ext-workflow'), false);
      assert.equal(pomText.includes('EXT:WORKFLOW_DEP'), false);
      assert.equal(pomText.includes('ateng-boot-workflow'), false);
    }

    for (const removedSrvRel of [
      'acme-erp-bootstrap/src/test/java/com/acme/erp/ExtWorkflowLifecycleAndApiIntegrationTest.java',
      'acme-erp-cloud/acme-erp-cloud-system/src/main/java/com/acme/erp/cloud/system/facade/RemoteWorkflowDubboFacade.java',
      'acme-erp-cloud/acme-erp-cloud-gateway/src/test/java/com/acme/erp/cloud/gateway/CloudGatewayExtWorkflowContractTest.java',
      'acme-erp-cloud/acme-erp-cloud-gateway/src/test/java/com/acme/erp/cloud/gateway/CloudGatewayExtWorkflowRouteIntegrationTest.java',
    ]) {
      assert.equal(fs.existsSync(path.join(srvPrunedWf, removedSrvRel)), false);
    }

    for (const ymlRel of [
      'acme-erp-bootstrap/src/main/resources/application.yml',
      'acme-erp-cloud/acme-erp-cloud-system/src/main/resources/application.yml',
      'acme-erp-cloud/acme-erp-cloud-gateway/src/main/resources/application.yml',
      'deploy/nacos/acme-erp-cloud-system.yaml',
      'deploy/nacos/acme-erp-cloud-gateway.yaml',
    ]) {
      const ymlText = fs.readFileSync(path.join(srvPrunedWf, ymlRel), 'utf8');
      assert.equal(ymlText.includes('EXT:WORKFLOW_CFG'), false);
      assert.equal(ymlText.includes('workflow:'), false);
      assert.equal(ymlText.includes('EXT_WORKFLOW_'), false);
    }

    const prunedWfRoutes = JSON.parse(
      fs.readFileSync(path.join(srvPrunedWf, 'deploy', 'nacos', 'gateway-routes.json'), 'utf8'),
    );
    assert.equal(prunedWfRoutes.some(r => String(r.id).includes('ext-workflow')), false);
    assert.equal(prunedWfRoutes.some(r => r.id === 'acme-erp-ext-sso-server-manage'), true);

    // 关键门禁：裁剪 workflow 后共享内核 NoticeSendService Noop 与 RemoteRecipientService 组织汇报线扩展完整留存
    for (const retainedKernelRel of [
      'acme-erp-common/src/main/java/com/acme/erp/common/spi/notice/NoticeSendService.java',
      'acme-erp-common/src/main/java/com/acme/erp/common/spi/notice/NoticeSendCommand.java',
      'acme-erp-common/src/main/java/com/acme/erp/common/spi/notice/NoopNoticeSendService.java',
      'acme-erp-common/src/main/java/com/acme/erp/common/autoconfigure/NoticeCommonAutoConfiguration.java',
    ]) {
      assert.equal(fs.existsSync(path.join(srvPrunedWf, retainedKernelRel)), true);
    }
    const recipientServicePruned = fs.readFileSync(
      path.join(
        srvPrunedWf,
        'acme-erp-system-api/src/main/java/com/acme/erp/system/api/service/RemoteRecipientService.java',
      ),
      'utf8',
    );
    assert.equal(recipientServicePruned.includes('resolveDeptLeaderUserId'), true);
    assert.equal(recipientServicePruned.includes('resolveReportingLineLeaderIds'), true);

    const webPrunedWf = path.join(dirPrunedWorkflow, 'acme-erp-admin-web');
    assert.equal(fs.existsSync(path.join(webPrunedWf, 'src', 'modules', 'ext-workflow')), false);
    assert.equal(fs.existsSync(path.join(webPrunedWf, 'tests', 'extensions', 'extWorkflowViews.spec.ts')), false);
    const vitePrunedWf = fs.readFileSync(path.join(webPrunedWf, 'vite.config.ts'), 'utf8');
    assert.equal(vitePrunedWf.includes('EXT:WORKFLOW_CHUNK'), false);
    assert.equal(vitePrunedWf.includes('@atengk/flow-vue'), false);
    assert.equal(vitePrunedWf.includes('@atengk/form-designer-vue'), false);
    assert.equal(vitePrunedWf.includes('@logicflow'), false);
    const pkgPrunedWf = JSON.parse(fs.readFileSync(path.join(webPrunedWf, 'package.json'), 'utf8'));
    for (const removedDep of [
      '@atengk/flow-vue',
      '@atengk/form-designer-vue',
      '@logicflow/core',
      '@logicflow/extension',
    ]) {
      assert.equal(Object.hasOwn(pkgPrunedWf.dependencies || {}, removedDep), false);
    }
    assert.equal(Object.hasOwn(pkgPrunedWf.dependencies || {}, '@atengk/core'), true);
    assert.equal(Object.hasOwn(pkgPrunedWf.dependencies || {}, '@atengk/element-plus'), true);

    const vbenPrunedWf = path.join(dirPrunedWorkflow, 'acme-erp-admin-web-vben');
    assert.equal(
      fs.existsSync(path.join(vbenPrunedWf, 'apps', 'web-admin', 'src', 'modules', 'ext-workflow')),
      false,
    );
    const vbenPrunedWfCspell = JSON.parse(fs.readFileSync(path.join(vbenPrunedWf, 'cspell.json'), 'utf8'));
    assert.equal(vbenPrunedWfCspell.words.includes('jscode'), false);
    assert.equal(vbenPrunedWfCspell.words.includes('spel'), false);
    const vbenArchTestPrunedWf = fs.readFileSync(
      path.join(
        vbenPrunedWf,
        'apps',
        'web-admin',
        'src',
        'extensions',
        '__tests__',
        'extension-architecture.spec.ts',
      ),
      'utf8',
    );
    assert.equal(vbenArchTestPrunedWf.includes('modules/ext-workflow'), false);

    for (const envPath of [
      path.join(dirPrunedWorkflow, 'deploy', 'compose', '.env.example'),
      path.join(srvPrunedWf, 'deploy', 'compose', '.env.example'),
    ]) {
      const envText = fs.readFileSync(envPath, 'utf8');
      assert.equal(envText.includes('EXT:WORKFLOW_COMPOSE'), false);
      assert.equal(/^[A-Z0-9_]*EXT_WORKFLOW_/m.test(envText), false);
    }
    for (const rel of e2eWorkflowFixtures) {
      assert.equal(fs.existsSync(path.join(dirPrunedWorkflow, rel)), false);
    }
    assert.equal(
      fs.existsSync(path.join(dirPrunedWorkflow, 'e2e', 'tests', 'e2e', 'ext-sso-server.spec.ts')),
      true,
    );

    // 2. 组合 2：联合裁剪全部 P0/P1/P2 扩展（--extensions none）-> 全工作流痕迹与共享底座净除，内核接缝留存
    assert.equal(resJointPruned.exitCode, 0);
    assert.equal(resJointPruned.report.guardReport.foundationIntegrityOk, true);
    assert.deepEqual(resJointPruned.report.guardReport.residualHits, []);
    assert.deepEqual(
      [...resJointPruned.report.stackProfile.prunedSharedAssets].sort(),
      ['barcode-qrcode', 'document', 'realtime', 'sms-mail', 'vben-markdown-sanitize'],
    );

    const srvJoint = path.join(dirJointPruned, 'acme-erp-server');
    for (const prunedMod of [
      'acme-erp-ext-workflow-api',
      'acme-erp-ext-workflow',
      'acme-erp-ext-sso-server-api',
      'acme-erp-ext-audit-diff',
      'acme-erp-ext-task-center',
    ]) {
      assert.equal(fs.existsSync(path.join(srvJoint, prunedMod)), false);
    }
    assert.equal(
      fs.existsSync(path.join(dirJointPruned, 'acme-erp-admin-web', 'src', 'modules', 'ext-workflow')),
      false,
    );
    assert.equal(
      fs.existsSync(
        path.join(dirJointPruned, 'acme-erp-admin-web-vben', 'apps', 'web-admin', 'src', 'modules', 'ext-workflow'),
      ),
      false,
    );
    const pkgJointWeb = JSON.parse(
      fs.readFileSync(path.join(dirJointPruned, 'acme-erp-admin-web', 'package.json'), 'utf8'),
    );
    for (const removedDep of [
      '@atengk/flow-vue',
      '@atengk/form-designer-vue',
      '@logicflow/core',
      '@logicflow/extension',
    ]) {
      assert.equal(Object.hasOwn(pkgJointWeb.dependencies || {}, removedDep), false);
    }
    const cspellJointVben = JSON.parse(
      fs.readFileSync(path.join(dirJointPruned, 'acme-erp-admin-web-vben', 'cspell.json'), 'utf8'),
    );
    assert.equal(cspellJointVben.words.includes('jscode'), false);
    assert.equal(cspellJointVben.words.includes('spel'), false);
    for (const envPath of [
      path.join(dirJointPruned, 'deploy', 'compose', '.env.example'),
      path.join(srvJoint, 'deploy', 'compose', '.env.example'),
    ]) {
      const envText = fs.readFileSync(envPath, 'utf8');
      assert.equal(envText.includes('EXT:WORKFLOW_COMPOSE'), false);
      assert.equal(/^[A-Z0-9_]*EXT_WORKFLOW_/m.test(envText), false);
    }
    assert.equal(
      fs.existsSync(
        path.join(srvJoint, 'acme-erp-common/src/main/java/com/acme/erp/common/spi/notice/NoticeSendService.java'),
      ),
      true,
    );
    assert.equal(
      fs.existsSync(
        path.join(
          srvJoint,
          'acme-erp-common/src/main/java/com/acme/erp/common/spi/notice/NoopNoticeSendService.java',
        ),
      ),
      true,
    );
    assert.equal(
      fs
        .readFileSync(
          path.join(
            srvJoint,
            'acme-erp-system-api/src/main/java/com/acme/erp/system/api/service/RemoteRecipientService.java',
          ),
          'utf8',
        )
        .includes('resolveReportingLineLeaderIds'),
      true,
    );

    // 3. 组合 3：单留 workflow（裁剪其余扩展）-> 完整保留双模块、6 个重命名类、路由、拆包围栏与依赖，归零 realtime/sms-mail/barcode-qrcode
    assert.equal(resWorkflowOnly.exitCode, 0);
    assert.equal(resWorkflowOnly.report.guardReport.foundationIntegrityOk, true);
    assert.deepEqual(resWorkflowOnly.report.guardReport.residualHits, []);
    assert.deepEqual(
      [...resWorkflowOnly.report.stackProfile.prunedSharedAssets].sort(),
      ['barcode-qrcode', 'document', 'realtime', 'sms-mail', 'vben-markdown-sanitize'],
    );

    const srvOnlyWf = path.join(dirWorkflowOnly, 'acme-erp-server');
    assert.equal(fs.existsSync(path.join(srvOnlyWf, 'acme-erp-ext-workflow-api')), true);
    assert.equal(fs.existsSync(path.join(srvOnlyWf, 'acme-erp-ext-workflow')), true);
    for (const retainedJavaRel of [
      'acme-erp-ext-workflow-api/src/main/java/com/acme/erp/ext/workflow/api/properties/AcmeErpExtWorkflowProperties.java',
      'acme-erp-ext-workflow-api/src/main/java/com/acme/erp/ext/workflow/api/spi/AcmeErpWorkflowServiceTaskHandler.java',
      'acme-erp-ext-workflow/src/main/java/com/acme/erp/ext/workflow/resolver/AcmeErpWorkflowAssigneeResolver.java',
      'acme-erp-ext-workflow/src/test/java/com/acme/erp/ext/workflow/resolver/AcmeErpWorkflowAssigneeResolverTest.java',
      'acme-erp-ext-workflow/src/main/java/com/acme/erp/ext/workflow/spi/AcmeErpWorkflowOperatorProvider.java',
      'acme-erp-ext-workflow/src/main/java/com/acme/erp/ext/workflow/spi/AcmeErpWorkflowTenantProvider.java',
      'acme-erp-cloud/acme-erp-cloud-system/src/main/java/com/acme/erp/cloud/system/facade/RemoteWorkflowDubboFacade.java',
    ]) {
      assert.equal(fs.existsSync(path.join(srvOnlyWf, retainedJavaRel)), true);
    }
    const wfSpringFactories = fs.readFileSync(
      path.join(srvOnlyWf, 'acme-erp-ext-workflow-api/src/main/resources/META-INF/spring.factories'),
      'utf8',
    );
    assert.equal(
      wfSpringFactories.includes('com.acme.erp.ext.workflow.api.env.ExtWorkflowEnvironmentPostProcessor'),
      true,
    );
    const wfAutoConfigImports = fs.readFileSync(
      path.join(
        srvOnlyWf,
        'acme-erp-ext-workflow/src/main/resources/META-INF/spring/org.springframework.boot.autoconfigure.AutoConfiguration.imports',
      ),
      'utf8',
    );
    assert.equal(
      wfAutoConfigImports.includes('com.acme.erp.ext.workflow.autoconfigure.ExtWorkflowAutoConfiguration'),
      true,
    );

    const onlyWfRoutes = JSON.parse(
      fs.readFileSync(path.join(srvOnlyWf, 'deploy', 'nacos', 'gateway-routes.json'), 'utf8'),
    );
    assert.equal(onlyWfRoutes.some(r => r.id === 'acme-erp-ext-workflow'), true);
    assert.equal(onlyWfRoutes.some(r => String(r.id).includes('ext-sso-server')), false);

    const webOnlyWf = path.join(dirWorkflowOnly, 'acme-erp-admin-web');
    assert.equal(fs.existsSync(path.join(webOnlyWf, 'src', 'modules', 'ext-workflow')), true);
    assert.equal(fs.readFileSync(path.join(webOnlyWf, 'vite.config.ts'), 'utf8').includes('EXT:WORKFLOW_CHUNK'), true);
    const pkgOnlyWf = JSON.parse(fs.readFileSync(path.join(webOnlyWf, 'package.json'), 'utf8'));
    for (const retainedDep of [
      '@atengk/flow-vue',
      '@atengk/form-designer-vue',
      '@logicflow/core',
      '@logicflow/extension',
    ]) {
      assert.equal(Object.hasOwn(pkgOnlyWf.dependencies || {}, retainedDep), true);
    }

    const vbenOnlyWf = path.join(dirWorkflowOnly, 'acme-erp-admin-web-vben');
    assert.equal(
      fs.existsSync(path.join(vbenOnlyWf, 'apps', 'web-admin', 'src', 'modules', 'ext-workflow')),
      true,
    );
    const cspellOnlyWf = JSON.parse(fs.readFileSync(path.join(vbenOnlyWf, 'cspell.json'), 'utf8'));
    assert.equal(cspellOnlyWf.words.includes('jscode'), true);
    assert.equal(cspellOnlyWf.words.includes('spel'), true);

    for (const envPath of [
      path.join(dirWorkflowOnly, 'deploy', 'compose', '.env.example'),
      path.join(srvOnlyWf, 'deploy', 'compose', '.env.example'),
    ]) {
      const envText = fs.readFileSync(envPath, 'utf8');
      assert.match(envText, /^ACME_ERP_EXT_WORKFLOW_ENABLED=true$/m);
      assert.match(envText, /^ACME_ERP_EXT_WORKFLOW_UPLOAD_MODE=AUTO$/m);
      assert.match(envText, /^ACME_ERP_EXT_WORKFLOW_NOTICE_ENABLED=true$/m);
    }
    for (const rel of e2eWorkflowFixtures) {
      assert.equal(fs.existsSync(path.join(dirWorkflowOnly, rel)), true);
    }
    assert.equal(
      fs.existsSync(path.join(dirWorkflowOnly, 'e2e', 'tests', 'e2e', 'ext-sso-server.spec.ts')),
      false,
    );

    // 4. 组合 4：全保留（--extensions all）-> workflow 与其余扩展完整共存，双红线全绿
    assert.equal(resAllWorkflow.exitCode, 0);
    assert.equal(resAllWorkflow.report.guardReport.foundationIntegrityOk, true);
    assert.deepEqual(resAllWorkflow.report.guardReport.residualHits, []);
    assert.deepEqual(resAllWorkflow.report.stackProfile.prunedSharedAssets, []);

    const srvAllWf = path.join(dirAllWorkflow, 'acme-erp-server');
    assert.equal(fs.existsSync(path.join(srvAllWf, 'acme-erp-ext-workflow-api')), true);
    assert.equal(fs.existsSync(path.join(srvAllWf, 'acme-erp-ext-workflow')), true);
    assert.equal(
      fs.existsSync(path.join(dirAllWorkflow, 'acme-erp-admin-web', 'src', 'modules', 'ext-workflow')),
      true,
    );
    assert.equal(
      fs.existsSync(
        path.join(dirAllWorkflow, 'acme-erp-admin-web-vben', 'apps', 'web-admin', 'src', 'modules', 'ext-workflow'),
      ),
      true,
    );
    const allWfRoutes = JSON.parse(
      fs.readFileSync(path.join(srvAllWf, 'deploy', 'nacos', 'gateway-routes.json'), 'utf8'),
    );
    assert.equal(allWfRoutes.some(r => r.id === 'acme-erp-ext-workflow'), true);
    for (const envPath of [
      path.join(dirAllWorkflow, 'deploy', 'compose', '.env.example'),
      path.join(srvAllWf, 'deploy', 'compose', '.env.example'),
    ]) {
      const envText = fs.readFileSync(envPath, 'utf8');
      assert.match(envText, /^ACME_ERP_EXT_WORKFLOW_ENABLED=true$/m);
      assert.match(envText, /^ACME_ERP_EXT_WORKFLOW_UPLOAD_MODE=AUTO$/m);
      assert.match(envText, /^ACME_ERP_EXT_WORKFLOW_NOTICE_ENABLED=true$/m);
    }
  } finally {
    fs.rmSync(dirPrunedWorkflow, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    fs.rmSync(dirJointPruned, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    fs.rmSync(dirWorkflowOnly, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    fs.rmSync(dirAllWorkflow, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  }
});

test('REAL-EXT-29: SHARED_FOUNDATION_ASSETS upgrades barcode-qrcode refcount, OFFICIAL_EXTENSIONS registers pay, and pruneFrontendExtensionAssets honors shared npm deps', () => {
  // 1. 共享前端资产 barcode-qrcode 引用计数声明校验
  assert.deepEqual(
    SHARED_FOUNDATION_ASSETS.map(asset => asset.id),
    ['realtime', 'sms-mail', 'barcode-qrcode', 'document', 'vben-markdown-sanitize'],
  );
  const barcodeAsset = SHARED_FOUNDATION_ASSETS.find(asset => asset.id === 'barcode-qrcode');
  assert.ok(barcodeAsset);
  assert.deepEqual(barcodeAsset.owners, ['auth-mfa', 'pay']);
  assert.deepEqual(barcodeAsset.anchorsExclusionMarkerIds, ['BARCODE_QRCODE_SHARED_DEP']);
  assert.equal(barcodeAsset.anchorsExclusionPatterns.length, 1);
  assert.deepEqual(barcodeAsset.hostDependencies, []);
  assert.deepEqual(barcodeAsset.yamlMarkerBlocks, []);
  assert.deepEqual(barcodeAsset.javaMarkerBlocks, []);
  assert.deepEqual(barcodeAsset.adminWebPackageDependencies, ['@atengk/barcode-vue']);
  assert.deepEqual(barcodeAsset.adminWebVbenPackageDependencies, []);

  // auth-mfa × pay 四态引用计数归零真值表
  assert.deepEqual(resolvePrunedSharedAssets(['notice', 'auth-otp', 'auth-mfa', 'pay', 'document', 'portal']), []);
  assert.deepEqual(resolvePrunedSharedAssets(['notice', 'auth-otp', 'auth-mfa', 'document', 'portal']), []);
  assert.deepEqual(resolvePrunedSharedAssets(['notice', 'auth-otp', 'pay', 'document', 'portal']), []);
  assert.deepEqual(
    resolvePrunedSharedAssets(['notice', 'auth-otp', 'document', 'portal']).map(a => a.id),
    ['barcode-qrcode'],
  );

  // 2. pruneFrontendExtensionAssets 共享前端依赖引用计数单元回归
  const mfaSpec = OFFICIAL_EXTENSIONS.find(spec => spec.id === 'auth-mfa');
  const paySpec = OFFICIAL_EXTENSIONS.find(spec => spec.id === 'pay');
  assert.ok(mfaSpec);
  assert.ok(paySpec);

  const tmpWebDir = makeTempDir('solid-shared-frontend-dep-');
  try {
    writeFile(
      path.join(tmpWebDir, 'package.json'),
      JSON.stringify(
        {
          name: 'ateng-solid-admin-web',
          dependencies: {
            '@atengk/barcode-vue': 'file:.yalc/@atengk/barcode-vue',
            '@atengk/core': '^1.0.0',
            '@atengk/element-plus': '^1.0.0',
          },
        },
        null,
        2,
      ) + '\n',
    );
    writeFile(path.join(tmpWebDir, 'src/modules/ext-auth-mfa/index.ts'), 'export default {};\n');
    writeFile(path.join(tmpWebDir, 'tests/extensions/extAuthMfaViews.spec.ts'), 'export {};\n');
    writeFile(path.join(tmpWebDir, 'src/modules/ext-pay/index.ts'), 'export default {};\n');
    writeFile(path.join(tmpWebDir, 'tests/extensions/extPayViews.spec.ts'), 'export {};\n');

    // 单裁 auth-mfa 但保留 pay：prunedSharedAssets 不含 barcode-qrcode，严禁误删 @atengk/barcode-vue
    const opsKeepBarcode = new OpRecorder(tmpWebDir, false);
    pruneFrontendExtensionAssets(tmpWebDir, [mfaSpec], 'adminWeb', opsKeepBarcode, []);
    assert.equal(fs.existsSync(path.join(tmpWebDir, 'src/modules/ext-auth-mfa')), false);
    assert.equal(fs.existsSync(path.join(tmpWebDir, 'tests/extensions/extAuthMfaViews.spec.ts')), false);
    assert.equal(fs.existsSync(path.join(tmpWebDir, 'src/modules/ext-pay/index.ts')), true);
    const pkgAfterMfaPruned = JSON.parse(fs.readFileSync(path.join(tmpWebDir, 'package.json'), 'utf8'));
    assert.equal(Object.hasOwn(pkgAfterMfaPruned.dependencies || {}, '@atengk/barcode-vue'), true);

    // 继续裁剪 pay 使 barcode-qrcode 归零：此时精准移除 @atengk/barcode-vue 并保留底座包
    const opsZeroBarcode = new OpRecorder(tmpWebDir, false);
    pruneFrontendExtensionAssets(tmpWebDir, [paySpec], 'adminWeb', opsZeroBarcode, [barcodeAsset]);
    assert.equal(fs.existsSync(path.join(tmpWebDir, 'src/modules/ext-pay')), false);
    assert.equal(fs.existsSync(path.join(tmpWebDir, 'tests/extensions/extPayViews.spec.ts')), false);
    const pkgAfterZero = JSON.parse(fs.readFileSync(path.join(tmpWebDir, 'package.json'), 'utf8'));
    assert.equal(Object.hasOwn(pkgAfterZero.dependencies || {}, '@atengk/barcode-vue'), false);
    assert.equal(pkgAfterZero.dependencies['@atengk/core'], '^1.0.0');
    assert.equal(pkgAfterZero.dependencies['@atengk/element-plus'], '^1.0.0');
  } finally {
    fs.rmSync(tmpWebDir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  }

  // 3. pay 声明式清单字段完整性校验
  assert.deepEqual(paySpec.requiresExtensions, []);
  assert.equal(paySpec.requiresServer, true);
  assert.equal(paySpec.skipProdFiles, false);
  assert.deepEqual(paySpec.anchorsExclusionMarkerIds, ['PAY_DEP', 'PAY_CFG', 'PAY_COMPOSE']);
  assert.equal(paySpec.anchorsExclusionPatterns.length, 4);
  assert.deepEqual(paySpec.runtimeToggleConfigKeys, ['ateng.solid.ext.pay.enabled']);
  assert.deepEqual(paySpec.runtimeToggleEnvVars, ['SOLID_EXT_PAY_ENABLED']);
  assert.deepEqual(paySpec.server.mavenModules, ['ateng-solid-ext-pay']);
  assert.equal(paySpec.server.hostDependencies.length, 2);
  assert.deepEqual(paySpec.server.extraPaths, [
    'ateng-solid-bootstrap/src/test/java/io/github/atengk/solid/ExtPayMerchantLifecycleAndApiIntegrationTest.java',
    'ateng-solid-bootstrap/src/test/java/io/github/atengk/solid/ExtPayTradeAndNotifyIntegrationTest.java',
    'ateng-solid-bootstrap/src/test/java/io/github/atengk/solid/ExtPayReconcileIntegrationTest.java',
    'ateng-solid-cloud/ateng-solid-cloud-system/src/test/java/io/github/atengk/solid/cloud/system/CloudSystemExtPayDualModeIntegrationTest.java',
    'ateng-solid-cloud/ateng-solid-cloud-gateway/src/test/java/io/github/atengk/solid/cloud/gateway/CloudGatewayExtPayContractTest.java',
    'ateng-solid-cloud/ateng-solid-cloud-gateway/src/test/java/io/github/atengk/solid/cloud/gateway/CloudGatewayExtPayRouteIntegrationTest.java',
  ]);
  assert.deepEqual(paySpec.server.classSuffixes, ['ExtPayProperties']);
  assert.equal(paySpec.server.yamlMarkerBlocks.length, 5);
  assert.equal(paySpec.server.javaMarkerBlocks.length, 2);
  assert.deepEqual(paySpec.server.gatewayRouteIds, ['solid-ext-pay-notify', 'solid-ext-pay-admin']);
  assert.deepEqual(paySpec.server.gatewayExcludePaths, ['/public/ext/pay/notify/**']);
  assert.deepEqual(paySpec.server.securityExcludePaths, []);
  assert.deepEqual(paySpec.adminWeb.moduleDirs, ['src/modules/ext-pay']);
  assert.deepEqual(paySpec.adminWeb.extraPaths, ['tests/extensions/extPayViews.spec.ts']);
  assert.deepEqual(paySpec.adminWeb.jsMarkerBlocks, []);
  assert.deepEqual(paySpec.adminWeb.packageDependencies, []);
  assert.deepEqual(paySpec.adminWebVben.moduleDirs, ['apps/web-solid/src/modules/ext-pay']);
  assert.deepEqual(paySpec.adminWebVben.extraPaths, []);
  assert.deepEqual(paySpec.adminWebVben.jsMarkerBlocks, []);
  assert.deepEqual(paySpec.adminWebVben.cspellWords, [
    'alipay',
    'extpay',
    'jsapi',
    'mchid',
    'notifytoken',
    'wechatpay',
  ]);
  assert.deepEqual(paySpec.e2e.extraPaths, [
    'e2e/src/clients/ext-pay-api-client.ts',
    'e2e/src/core/ext-pay-rules.ts',
    'e2e/src/pages/ext-pay-actions.ts',
    'e2e/tests/e2e/ext-pay.spec.ts',
    'e2e/tests/unit/ext-pay-rules.spec.ts',
  ]);
  assert.deepEqual(paySpec.compose.markerIds, ['PAY_COMPOSE']);
  assert.deepEqual(paySpec.compose.envVars, [
    'SOLID_EXT_PAY_ENABLED',
    'SOLID_EXT_PAY_ALLOW_MOCK_IN_PROD',
    'SOLID_EXT_PAY_PUBLIC_NOTIFY_BASE_URL',
  ]);
  assert.deepEqual(paySpec.compose.envDefaults, {
    SOLID_EXT_PAY_ALLOW_MOCK_IN_PROD: 'false',
    SOLID_EXT_PAY_PUBLIC_NOTIFY_BASE_URL: 'https://pay-notify.example.com',
  });

  // 4. Compose Env 五态渲染与 pay × workflow 正交隔离校验
  const buildEnv = (mode, extensions) => {
    const { valid, errors, config } = validateAndNormalizeInput({
      mode,
      topology: 'polyrepo',
      serverMode: 'both',
      adminWebVariant: 'both',
      extensions,
      projectSlug: 'acme-erp',
      javaPackage: mode === 'full' ? 'com.acme.erp' : '',
      brandShortName: 'Acme ERP',
      appTitle: '星辰后台',
    });
    assert.equal(valid, true, errors.join('; '));
    return renderRootDeployEnvExample(deriveIdentity(config));
  };

  const fullAllEnv = buildEnv('full', 'all');
  assert.match(fullAllEnv, /^ACME_ERP_EXT_PAY_ENABLED=true$/m);
  assert.match(fullAllEnv, /^ACME_ERP_EXT_PAY_ALLOW_MOCK_IN_PROD=false$/m);
  assert.match(fullAllEnv, /^ACME_ERP_EXT_PAY_PUBLIC_NOTIFY_BASE_URL=https:\/\/pay-notify\.example\.com$/m);

  const fullPayOnlyEnv = buildEnv('full', 'pay');
  assert.match(fullPayOnlyEnv, /^ACME_ERP_EXT_PAY_ENABLED=true$/m);
  assert.match(fullPayOnlyEnv, /^ACME_ERP_EXT_PAY_ALLOW_MOCK_IN_PROD=false$/m);
  assert.match(fullPayOnlyEnv, /^ACME_ERP_EXT_PAY_PUBLIC_NOTIFY_BASE_URL=https:\/\/pay-notify\.example\.com$/m);
  assert.equal(fullPayOnlyEnv.includes('EXT_WORKFLOW'), false);
  assert.equal(fullPayOnlyEnv.includes('EXT_AUTH_MFA'), false);

  const fullWorkflowOnlyEnv = buildEnv('full', 'workflow');
  assert.equal(fullWorkflowOnlyEnv.includes('EXT_PAY'), false);

  const brandPayEnv = buildEnv('brand', 'pay');
  assert.match(brandPayEnv, /^SOLID_EXT_PAY_ENABLED=true$/m);
  assert.match(brandPayEnv, /^SOLID_EXT_PAY_ALLOW_MOCK_IN_PROD=false$/m);
  assert.match(brandPayEnv, /^SOLID_EXT_PAY_PUBLIC_NOTIFY_BASE_URL=https:\/\/pay-notify\.example\.com$/m);
  assert.match(brandPayEnv, /^SOLID_EXT_WORKFLOW_ENABLED=false$/m);
  assert.match(brandPayEnv, /^SOLID_EXT_AUTH_MFA_ENABLED=false$/m);

  const brandNoneEnv = buildEnv('brand', 'none');
  assert.match(brandNoneEnv, /^SOLID_EXT_PAY_ENABLED=false$/m);
  assert.match(brandNoneEnv, /^SOLID_EXT_PAY_ALLOW_MOCK_IN_PROD=false$/m);
  assert.match(brandNoneEnv, /^SOLID_EXT_PAY_PUBLIC_NOTIFY_BASE_URL=https:\/\/pay-notify\.example\.com$/m);
  assert.match(brandNoneEnv, /^SOLID_EXT_DOCUMENT_ENABLED=false$/m);
  assert.match(brandNoneEnv, /^SOLID_DOCUMENT_GOTENBERG_ENABLED=false$/m);
  assert.match(brandNoneEnv, /^SOLID_DOCUMENT_GOTENBERG_URL=$/m);
  assert.match(brandNoneEnv, /^SOLID_EXT_I18N_ENABLED=false$/m);
  assert.match(brandNoneEnv, /^SOLID_EXT_AI_ENABLED=false$/m);
  assert.match(brandNoneEnv, /^SOLID_EXT_AI_VECTOR_MODE=db$/m);
  assert.match(brandNoneEnv, /^SOLID_EXT_MEMBER_ENABLED=false$/m);
  assert.match(brandNoneEnv, /^SOLID_EXT_MEMBER_MOCK_LOGIN_ENABLED=false$/m);
  assert.match(brandNoneEnv, /^SOLID_EXT_MEMBER_ALLOW_MOCK_IN_PROD=false$/m);
  assert.match(brandNoneEnv, /^SOLID_EXT_MALL_ENABLED=false$/m);
  assert.match(brandNoneEnv, /^SOLID_EXT_MALL_MOCK_PAY_ENABLED=false$/m);
  assert.match(brandNoneEnv, /^SOLID_EXT_MALL_ALLOW_MOCK_IN_PROD=false$/m);
});

test('REAL-EXT-30: real workspace 5-way cross-pruning matrix verifies auth-mfa×pay barcode-vue refcount, sso-server×pay gateway isolation, none pruning, pay-only and brand mode', async () => {
  const realRoot = path.resolve(import.meta.dirname, '..', '..', '..');
  if (!fs.existsSync(path.join(realRoot, 'ateng-solid-server', 'ateng-solid-ext-pay'))) {
    return;
  }

  const dirPruneMfaKeepPay = makeTempDir('solid-real-pay-keep-no-mfa-');
  const dirPruneSsoKeepPay = makeTempDir('solid-real-pay-keep-no-sso-');
  const dirZeroBarcodeAndAll = makeTempDir('solid-real-pay-zero-none-');
  const dirPayOnly = makeTempDir('solid-real-pay-only-');
  const dirBrandPay = makeTempDir('solid-real-pay-brand-');

  try {
    copyRealWorkspaceWithoutHeavyDirs(realRoot, dirPruneMfaKeepPay);
    copyRealWorkspaceWithoutHeavyDirs(realRoot, dirPruneSsoKeepPay);
    copyRealWorkspaceWithoutHeavyDirs(realRoot, dirZeroBarcodeAndAll);
    copyRealWorkspaceWithoutHeavyDirs(realRoot, dirPayOnly);
    copyRealWorkspaceWithoutHeavyDirs(realRoot, dirBrandPay);

    const e2ePayFixtures = [
      'e2e/src/clients/ext-pay-api-client.ts',
      'e2e/src/core/ext-pay-rules.ts',
      'e2e/src/pages/ext-pay-actions.ts',
      'e2e/tests/e2e/ext-pay.spec.ts',
      'e2e/tests/unit/ext-pay-rules.spec.ts',
    ];
    for (const dir of [dirPruneMfaKeepPay, dirPruneSsoKeepPay, dirZeroBarcodeAndAll, dirPayOnly, dirBrandPay]) {
      for (const rel of e2ePayFixtures) {
        const abs = path.join(dir, rel);
        if (!fs.existsSync(abs)) {
          fs.mkdirSync(path.dirname(abs), { recursive: true });
          fs.writeFileSync(abs, '// pay e2e placeholder\n', 'utf8');
        }
      }
    }

    const prevCwd = process.cwd();
    let resPruneMfaKeepPay;
    let resPruneSsoKeepPay;
    let resZeroBarcodeAndAll;
    let resPayOnly;
    let resBrandPay;
    try {
      process.chdir(dirPruneMfaKeepPay);
      resPruneMfaKeepPay = await runCli(
        commonCliArgs([
          '--extensions',
          'file,notice,openapi,auth-otp,job-local,auth-social,open-platform,screen,message,task-center,audit-diff,sso-server,workflow,pay',
          '--keep-e2e',
          '--allow-prerelease',
        ]),
      );
      process.chdir(dirPruneSsoKeepPay);
      resPruneSsoKeepPay = await runCli(
        commonCliArgs([
          '--extensions',
          'file,notice,openapi,auth-otp,job-local,auth-social,auth-mfa,open-platform,screen,message,task-center,audit-diff,workflow,pay',
          '--keep-e2e',
          '--allow-prerelease',
        ]),
      );
      process.chdir(dirZeroBarcodeAndAll);
      resZeroBarcodeAndAll = await runCli(
        commonCliArgs(['--extensions', 'none', '--keep-e2e', '--allow-prerelease']),
      );
      process.chdir(dirPayOnly);
      resPayOnly = await runCli(
        commonCliArgs(['--extensions', 'pay', '--keep-e2e', '--allow-prerelease']),
      );
      process.chdir(dirBrandPay);
      resBrandPay = await runCli([
        '--mode',
        'brand',
        '--slug',
        'acme-erp',
        '--brand',
        'Acme ERP',
        '--title',
        '星辰后台',
        '--server-mode',
        'both',
        '--admin-web',
        'both',
        '--extensions',
        'pay',
        '--allow-prerelease',
        '--force',
        '--no-verify',
        '--json',
      ]);
    } finally {
      process.chdir(prevCwd);
    }

    // 1. 组合 1：单裁 auth-mfa 保留 pay -> barcode-qrcode 引用计数非零，@atengk/barcode-vue 严禁误删
    assert.equal(resPruneMfaKeepPay.exitCode, 0);
    assert.equal(resPruneMfaKeepPay.report.guardReport.foundationIntegrityOk, true);
    assert.deepEqual(resPruneMfaKeepPay.report.guardReport.residualHits, []);
    assert.deepEqual(
      [...resPruneMfaKeepPay.report.stackProfile.prunedSharedAssets].sort(),
      ['document', 'vben-markdown-sanitize'],
    );

    const srvNoMfaKeepPay = path.join(dirPruneMfaKeepPay, 'acme-erp-server');
    for (const mfaMod of [
      'ateng-solid-ext-auth-mfa-api',
      'ateng-solid-ext-auth-mfa-auth',
      'ateng-solid-ext-auth-mfa-storage',
      'acme-erp-ext-auth-mfa-api',
      'acme-erp-ext-auth-mfa-auth',
      'acme-erp-ext-auth-mfa-storage',
    ]) {
      assert.equal(fs.existsSync(path.join(srvNoMfaKeepPay, mfaMod)), false);
    }
    assert.equal(fs.existsSync(path.join(srvNoMfaKeepPay, 'acme-erp-ext-pay')), true);
    assert.equal(
      fs.existsSync(
        path.join(
          srvNoMfaKeepPay,
          'acme-erp-ext-pay/src/main/java/com/acme/erp/ext/pay/properties/AcmeErpExtPayProperties.java',
        ),
      ),
      true,
    );

    const webNoMfaKeepPay = path.join(dirPruneMfaKeepPay, 'acme-erp-admin-web');
    assert.equal(fs.existsSync(path.join(webNoMfaKeepPay, 'src', 'modules', 'ext-auth-mfa')), false);
    assert.equal(fs.existsSync(path.join(webNoMfaKeepPay, 'tests', 'extensions', 'extAuthMfaViews.spec.ts')), false);
    assert.equal(fs.existsSync(path.join(webNoMfaKeepPay, 'src', 'modules', 'ext-pay')), true);
    assert.equal(fs.existsSync(path.join(webNoMfaKeepPay, 'tests', 'extensions', 'extPayViews.spec.ts')), true);
    const pkgNoMfaKeepPay = JSON.parse(fs.readFileSync(path.join(webNoMfaKeepPay, 'package.json'), 'utf8'));
    assert.equal(Object.hasOwn(pkgNoMfaKeepPay.dependencies || {}, '@atengk/barcode-vue'), true);

    const vbenNoMfaKeepPay = path.join(dirPruneMfaKeepPay, 'acme-erp-admin-web-vben');
    assert.equal(
      fs.existsSync(path.join(vbenNoMfaKeepPay, 'apps', 'web-admin', 'src', 'modules', 'ext-auth-mfa')),
      false,
    );
    assert.equal(
      fs.existsSync(path.join(vbenNoMfaKeepPay, 'apps', 'web-admin', 'src', 'modules', 'ext-pay')),
      true,
    );
    const cspellNoMfaKeepPay = JSON.parse(fs.readFileSync(path.join(vbenNoMfaKeepPay, 'cspell.json'), 'utf8'));
    assert.equal(cspellNoMfaKeepPay.words.includes('otpauth'), false);
    assert.equal(cspellNoMfaKeepPay.words.includes('totp'), false);
    for (const payWord of ['alipay', 'extpay', 'jsapi', 'mchid', 'notifytoken', 'wechatpay']) {
      assert.equal(cspellNoMfaKeepPay.words.includes(payWord), true);
    }

    for (const envPath of [
      path.join(dirPruneMfaKeepPay, 'deploy', 'compose', '.env.example'),
      path.join(srvNoMfaKeepPay, 'deploy', 'compose', '.env.example'),
    ]) {
      const envText = fs.readFileSync(envPath, 'utf8');
      assert.equal(envText.includes('EXT:AUTH_MFA_COMPOSE'), false);
      assert.equal(/^[A-Z0-9_]*EXT_AUTH_MFA_/m.test(envText), false);
      assert.match(envText, /^ACME_ERP_EXT_PAY_ENABLED=true$/m);
      assert.match(envText, /^ACME_ERP_EXT_PAY_ALLOW_MOCK_IN_PROD=false$/m);
    }

    // 2. 组合 2：单裁 sso-server 保留 pay -> gateway crypto/sign 父键与 pay 路由/排除项完整存活，GatewayYamlBaselineTest 不因下标错位失败
    assert.equal(resPruneSsoKeepPay.exitCode, 0);
    assert.equal(resPruneSsoKeepPay.report.guardReport.foundationIntegrityOk, true);
    assert.deepEqual(resPruneSsoKeepPay.report.guardReport.residualHits, []);
    assert.deepEqual(
      [...resPruneSsoKeepPay.report.stackProfile.prunedSharedAssets].sort(),
      ['document', 'vben-markdown-sanitize'],
    );

    const srvNoSsoKeepPay = path.join(dirPruneSsoKeepPay, 'acme-erp-server');
    for (const slice of ['api', 'auth', 'storage']) {
      assert.equal(fs.existsSync(path.join(srvNoSsoKeepPay, `acme-erp-ext-sso-server-${slice}`)), false);
    }
    assert.equal(fs.existsSync(path.join(srvNoSsoKeepPay, 'acme-erp-ext-pay')), true);

    for (const gwYmlRel of [
      'acme-erp-cloud/acme-erp-cloud-gateway/src/main/resources/application.yml',
      'deploy/nacos/acme-erp-cloud-gateway.yaml',
    ]) {
      const gwYml = fs.readFileSync(path.join(srvNoSsoKeepPay, gwYmlRel), 'utf8');
      assert.equal(gwYml.includes('EXT:SSO_SERVER_CFG'), false);
      assert.equal(gwYml.includes('/.well-known/*'), false);
      assert.equal(gwYml.includes('/oauth2/*'), false);
      assert.equal(gwYml.includes('EXT:PAY_CFG'), true);
      assert.match(gwYml, /^\s*crypto:\s*$/m);
      assert.match(gwYml, /^\s*sign:\s*$/m);
      assert.equal(gwYml.includes('/public/ext/pay/notify/**'), true);
      assert.equal(gwYml.includes('id: acme-erp-ext-pay-notify'), true);
      assert.equal(gwYml.includes('id: acme-erp-ext-pay-admin'), true);
    }

    const noSsoRoutes = JSON.parse(
      fs.readFileSync(path.join(srvNoSsoKeepPay, 'deploy', 'nacos', 'gateway-routes.json'), 'utf8'),
    );
    assert.equal(noSsoRoutes.some(r => String(r.id).includes('ext-sso-server')), false);
    assert.equal(noSsoRoutes.some(r => r.id === 'acme-erp-ext-pay-notify'), true);
    assert.equal(noSsoRoutes.some(r => r.id === 'acme-erp-ext-pay-admin'), true);

    const gwBaselineNoSso = fs.readFileSync(
      path.join(
        srvNoSsoKeepPay,
        'acme-erp-cloud/acme-erp-cloud-gateway/src/test/java/com/acme/erp/cloud/gateway/GatewayYamlBaselineTest.java',
      ),
      'utf8',
    );
    assert.equal(gwBaselineNoSso.includes('EXT:SSO_SERVER_CFG'), false);
    assert.equal(gwBaselineNoSso.includes('/.well-known/*'), false);
    assert.equal(gwBaselineNoSso.includes('/oauth2/*'), false);
    assert.equal(gwBaselineNoSso.includes('EXT:PAY_CFG'), true);
    assert.equal(gwBaselineNoSso.includes('/public/ext/pay/notify/**'), true);

    for (const sysYmlRel of [
      'acme-erp-bootstrap/src/main/resources/application.yml',
      'acme-erp-cloud/acme-erp-cloud-system/src/main/resources/application.yml',
      'deploy/nacos/acme-erp-cloud-system.yaml',
    ]) {
      const sysYml = fs.readFileSync(path.join(srvNoSsoKeepPay, sysYmlRel), 'utf8');
      assert.equal(sysYml.includes('EXT:PAY_CFG'), true);
      assert.equal(sysYml.includes('/public/ext/pay/notify/**'), true);
    }

    // 3. 组合 3：联裁 auth-mfa × pay 归零 + 全裁全部 P0/P1/P2 扩展（--extensions none）
    assert.equal(resZeroBarcodeAndAll.exitCode, 0);
    assert.equal(resZeroBarcodeAndAll.report.guardReport.foundationIntegrityOk, true);
    assert.deepEqual(resZeroBarcodeAndAll.report.guardReport.residualHits, []);
    assert.deepEqual(
      [...resZeroBarcodeAndAll.report.stackProfile.prunedSharedAssets].sort(),
      ['barcode-qrcode', 'document', 'realtime', 'sms-mail', 'vben-markdown-sanitize'],
    );

    const srvZeroAll = path.join(dirZeroBarcodeAndAll, 'acme-erp-server');
    assert.equal(fs.existsSync(path.join(srvZeroAll, 'ateng-solid-ext-pay')), false);
    assert.equal(fs.existsSync(path.join(srvZeroAll, 'acme-erp-ext-pay')), false);

    for (const pomRel of ['pom.xml', 'acme-erp-bootstrap/pom.xml', 'acme-erp-cloud/acme-erp-cloud-system/pom.xml']) {
      const pomText = fs.readFileSync(path.join(srvZeroAll, pomRel), 'utf8');
      assert.equal(pomText.includes('ext-pay'), false);
      assert.equal(pomText.includes('EXT:PAY_DEP'), false);
      assert.equal(pomText.includes('ateng-boot-pay'), false);
    }

    for (const removedPayTestRel of [
      'acme-erp-bootstrap/src/test/java/com/acme/erp/ExtPayMerchantLifecycleAndApiIntegrationTest.java',
      'acme-erp-bootstrap/src/test/java/com/acme/erp/ExtPayTradeAndNotifyIntegrationTest.java',
      'acme-erp-bootstrap/src/test/java/com/acme/erp/ExtPayReconcileIntegrationTest.java',
      'acme-erp-cloud/acme-erp-cloud-system/src/test/java/com/acme/erp/cloud/system/CloudSystemExtPayDualModeIntegrationTest.java',
      'acme-erp-cloud/acme-erp-cloud-gateway/src/test/java/com/acme/erp/cloud/gateway/CloudGatewayExtPayContractTest.java',
      'acme-erp-cloud/acme-erp-cloud-gateway/src/test/java/com/acme/erp/cloud/gateway/CloudGatewayExtPayRouteIntegrationTest.java',
    ]) {
      assert.equal(fs.existsSync(path.join(srvZeroAll, removedPayTestRel)), false);
    }

    for (const payYmlRel of [
      'acme-erp-bootstrap/src/main/resources/application.yml',
      'acme-erp-cloud/acme-erp-cloud-system/src/main/resources/application.yml',
      'acme-erp-cloud/acme-erp-cloud-gateway/src/main/resources/application.yml',
      'deploy/nacos/acme-erp-cloud-system.yaml',
      'deploy/nacos/acme-erp-cloud-gateway.yaml',
    ]) {
      const ymlText = fs.readFileSync(path.join(srvZeroAll, payYmlRel), 'utf8');
      assert.equal(ymlText.includes('EXT:PAY_CFG'), false);
      assert.equal(ymlText.includes('/public/ext/pay/notify/**'), false);
      assert.equal(ymlText.includes('ext-pay'), false);
      assert.equal(ymlText.includes('EXT_PAY_'), false);
    }

    for (const gwJavaRel of [
      'acme-erp-cloud/acme-erp-cloud-gateway/src/test/java/com/acme/erp/cloud/gateway/CloudConfigTemplatesContractTest.java',
      'acme-erp-cloud/acme-erp-cloud-gateway/src/test/java/com/acme/erp/cloud/gateway/GatewayYamlBaselineTest.java',
    ]) {
      const javaText = fs.readFileSync(path.join(srvZeroAll, gwJavaRel), 'utf8');
      assert.equal(javaText.includes('EXT:PAY_CFG'), false);
      assert.equal(javaText.includes('/public/ext/pay/notify/**'), false);
    }

    const zeroAllRoutes = JSON.parse(
      fs.readFileSync(path.join(srvZeroAll, 'deploy', 'nacos', 'gateway-routes.json'), 'utf8'),
    );
    assert.equal(zeroAllRoutes.some(r => String(r.id).includes('ext-pay')), false);

    // 关键门禁：全裁后 common 常驻纯 Java PayGatewayService / NoopPayGatewayService / PayCommonAutoConfiguration 完整留存
    for (const retainedKernelRel of [
      'acme-erp-common/src/main/java/com/acme/erp/common/spi/pay/PayGatewayService.java',
      'acme-erp-common/src/main/java/com/acme/erp/common/spi/pay/NoopPayGatewayService.java',
      'acme-erp-common/src/main/java/com/acme/erp/common/autoconfigure/PayCommonAutoConfiguration.java',
    ]) {
      assert.equal(fs.existsSync(path.join(srvZeroAll, retainedKernelRel)), true);
    }

    const webZeroAll = path.join(dirZeroBarcodeAndAll, 'acme-erp-admin-web');
    assert.equal(fs.existsSync(path.join(webZeroAll, 'src', 'modules', 'ext-pay')), false);
    assert.equal(fs.existsSync(path.join(webZeroAll, 'tests', 'extensions', 'extPayViews.spec.ts')), false);
    const pkgZeroAll = JSON.parse(fs.readFileSync(path.join(webZeroAll, 'package.json'), 'utf8'));
    assert.equal(Object.hasOwn(pkgZeroAll.dependencies || {}, '@atengk/barcode-vue'), false);
    assert.equal(Object.hasOwn(pkgZeroAll.dependencies || {}, '@atengk/core'), true);
    assert.equal(Object.hasOwn(pkgZeroAll.dependencies || {}, '@atengk/element-plus'), true);

    const vbenZeroAll = path.join(dirZeroBarcodeAndAll, 'acme-erp-admin-web-vben');
    assert.equal(fs.existsSync(path.join(vbenZeroAll, 'apps', 'web-admin', 'src', 'modules', 'ext-pay')), false);
    const cspellZeroAll = JSON.parse(fs.readFileSync(path.join(vbenZeroAll, 'cspell.json'), 'utf8'));
    for (const removedPayWord of ['alipay', 'extpay', 'jsapi', 'mchid', 'notifytoken', 'wechatpay']) {
      assert.equal(cspellZeroAll.words.includes(removedPayWord), false);
    }

    for (const rel of e2ePayFixtures) {
      assert.equal(fs.existsSync(path.join(dirZeroBarcodeAndAll, rel)), false);
    }
    for (const envPath of [
      path.join(dirZeroBarcodeAndAll, 'deploy', 'compose', '.env.example'),
      path.join(srvZeroAll, 'deploy', 'compose', '.env.example'),
    ]) {
      const envText = fs.readFileSync(envPath, 'utf8');
      assert.equal(envText.includes('EXT:PAY_COMPOSE'), false);
      assert.equal(/^[A-Z0-9_]*EXT_PAY_/m.test(envText), false);
    }

    // 4. 组合 4：单留 pay（裁剪其余 14 个扩展）-> pay 模块、@atengk/barcode-vue、路由与 E2E 保留，归零 realtime/sms-mail
    assert.equal(resPayOnly.exitCode, 0);
    assert.equal(resPayOnly.report.guardReport.foundationIntegrityOk, true);
    assert.deepEqual(resPayOnly.report.guardReport.residualHits, []);
    assert.deepEqual(
      [...resPayOnly.report.stackProfile.prunedSharedAssets].sort(),
      ['document', 'realtime', 'sms-mail', 'vben-markdown-sanitize'],
    );

    const srvOnlyPay = path.join(dirPayOnly, 'acme-erp-server');
    assert.equal(fs.existsSync(path.join(srvOnlyPay, 'acme-erp-ext-pay')), true);
    assert.equal(fs.existsSync(path.join(srvOnlyPay, 'acme-erp-ext-auth-mfa-api')), false);
    assert.equal(fs.existsSync(path.join(srvOnlyPay, 'acme-erp-ext-workflow')), false);
    assert.equal(
      fs.existsSync(
        path.join(
          srvOnlyPay,
          'acme-erp-ext-pay/src/main/java/com/acme/erp/ext/pay/properties/AcmeErpExtPayProperties.java',
        ),
      ),
      true,
    );
    const paySpringFactories = fs.readFileSync(
      path.join(srvOnlyPay, 'acme-erp-ext-pay/src/main/resources/META-INF/spring.factories'),
      'utf8',
    );
    assert.equal(paySpringFactories.includes('com.acme.erp.ext.pay.env.ExtPayEnvironmentPostProcessor'), true);
    const payAutoConfigImports = fs.readFileSync(
      path.join(
        srvOnlyPay,
        'acme-erp-ext-pay/src/main/resources/META-INF/spring/org.springframework.boot.autoconfigure.AutoConfiguration.imports',
      ),
      'utf8',
    );
    assert.equal(payAutoConfigImports.includes('com.acme.erp.ext.pay.autoconfigure.ExtPayAutoConfiguration'), true);

    const onlyPayRoutes = JSON.parse(
      fs.readFileSync(path.join(srvOnlyPay, 'deploy', 'nacos', 'gateway-routes.json'), 'utf8'),
    );
    assert.equal(onlyPayRoutes.some(r => r.id === 'acme-erp-ext-pay-notify'), true);
    assert.equal(onlyPayRoutes.some(r => r.id === 'acme-erp-ext-pay-admin'), true);
    assert.equal(onlyPayRoutes.some(r => String(r.id).includes('ext-auth-mfa')), false);
    assert.equal(onlyPayRoutes.some(r => String(r.id).includes('ext-workflow')), false);

    const webOnlyPay = path.join(dirPayOnly, 'acme-erp-admin-web');
    assert.equal(fs.existsSync(path.join(webOnlyPay, 'src', 'modules', 'ext-pay')), true);
    assert.equal(fs.existsSync(path.join(webOnlyPay, 'tests', 'extensions', 'extPayViews.spec.ts')), true);
    const pkgOnlyPay = JSON.parse(fs.readFileSync(path.join(webOnlyPay, 'package.json'), 'utf8'));
    assert.equal(Object.hasOwn(pkgOnlyPay.dependencies || {}, '@atengk/barcode-vue'), true);

    const vbenOnlyPay = path.join(dirPayOnly, 'acme-erp-admin-web-vben');
    assert.equal(fs.existsSync(path.join(vbenOnlyPay, 'apps', 'web-admin', 'src', 'modules', 'ext-pay')), true);
    const cspellOnlyPay = JSON.parse(fs.readFileSync(path.join(vbenOnlyPay, 'cspell.json'), 'utf8'));
    for (const payWord of ['alipay', 'extpay', 'jsapi', 'mchid', 'notifytoken', 'wechatpay']) {
      assert.equal(cspellOnlyPay.words.includes(payWord), true);
    }

    for (const rel of e2ePayFixtures) {
      assert.equal(fs.existsSync(path.join(dirPayOnly, rel)), true);
    }
    for (const envPath of [
      path.join(dirPayOnly, 'deploy', 'compose', '.env.example'),
      path.join(srvOnlyPay, 'deploy', 'compose', '.env.example'),
    ]) {
      const envText = fs.readFileSync(envPath, 'utf8');
      assert.match(envText, /^ACME_ERP_EXT_PAY_ENABLED=true$/m);
      assert.match(envText, /^ACME_ERP_EXT_PAY_ALLOW_MOCK_IN_PROD=false$/m);
      assert.match(envText, /^ACME_ERP_EXT_PAY_PUBLIC_NOTIFY_BASE_URL=https:\/\/pay-notify\.example\.com$/m);
    }

    // 5. 组合 5：--mode brand --extensions pay 仅开启 pay 且锁死 allow-mock-in-prod=false
    assert.equal(resBrandPay.exitCode, 0);
    assert.equal(resBrandPay.report.guardReport.foundationIntegrityOk, true);
    assert.deepEqual(resBrandPay.report.guardReport.residualHits, []);

    const brandPaySrv = path.join(dirBrandPay, 'ateng-solid-server');
    assert.equal(fs.existsSync(path.join(brandPaySrv, 'ateng-solid-ext-pay')), true);
    assert.equal(fs.existsSync(path.join(dirBrandPay, 'ateng-solid-admin-web', 'src', 'modules', 'ext-pay')), true);
    assert.equal(
      fs.existsSync(path.join(dirBrandPay, 'ateng-solid-admin-web-vben', 'apps', 'web-solid', 'src', 'modules', 'ext-pay')),
      true,
    );

    for (const payYmlRel of [
      'ateng-solid-bootstrap/src/main/resources/application.yml',
      'ateng-solid-cloud/ateng-solid-cloud-system/src/main/resources/application.yml',
      'deploy/nacos/ateng-solid-cloud-system.yaml',
    ]) {
      const ymlText = fs.readFileSync(path.join(brandPaySrv, payYmlRel), 'utf8');
      assert.match(
        ymlText,
        /pay:\s*\r?\n\s*enabled:\s*\$\{SOLID_EXT_PAY_ENABLED:true\}\s*\r?\n\s*allow-mock-in-prod:\s*\$\{SOLID_EXT_PAY_ALLOW_MOCK_IN_PROD:false\}/,
      );
      assert.match(ymlText, /workflow:\s*\r?\n\s*enabled:\s*\$\{SOLID_EXT_WORKFLOW_ENABLED:false\}/);
    }

    for (const envPath of [
      path.join(dirBrandPay, 'deploy', 'compose', '.env.example'),
      path.join(brandPaySrv, 'deploy', 'compose', '.env.example'),
    ]) {
      const envText = fs.readFileSync(envPath, 'utf8');
      assert.match(envText, /^SOLID_EXT_PAY_ENABLED=true$/m);
      assert.match(envText, /^SOLID_EXT_PAY_ALLOW_MOCK_IN_PROD=false$/m);
      assert.match(envText, /^SOLID_EXT_PAY_PUBLIC_NOTIFY_BASE_URL=https:\/\/pay-notify\.example\.com$/m);
      assert.match(envText, /^SOLID_EXT_WORKFLOW_ENABLED=false$/m);
      assert.match(envText, /^SOLID_EXT_AUTH_MFA_ENABLED=false$/m);
    }
  } finally {
    fs.rmSync(dirPruneMfaKeepPay, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    fs.rmSync(dirPruneSsoKeepPay, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    fs.rmSync(dirZeroBarcodeAndAll, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    fs.rmSync(dirPayOnly, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    fs.rmSync(dirBrandPay, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  }
});

test('REAL-EXT-31: SHARED_FOUNDATION_ASSETS promotes document refcount, OFFICIAL_EXTENSIONS registers document, removePackageScripts cleans predev/prebuild and Compose renders hardened gotenberg profile', () => {
  // 1. 共享后端基础设施资产 document（owners: ['ai', 'document']）引用计数声明校验
  assert.deepEqual(
    SHARED_FOUNDATION_ASSETS.map(asset => asset.id),
    ['realtime', 'sms-mail', 'barcode-qrcode', 'document', 'vben-markdown-sanitize'],
  );
  const documentAsset = SHARED_FOUNDATION_ASSETS.find(asset => asset.id === 'document');
  assert.ok(documentAsset);
  assert.deepEqual(documentAsset.owners, ['ai', 'document']);
  assert.deepEqual(documentAsset.anchorsExclusionMarkerIds, ['DOCUMENT_SHARED_DEP', 'DOCUMENT_SHARED_CFG']);
  assert.equal(documentAsset.anchorsExclusionPatterns.length, 2);
  assert.equal(documentAsset.hostDependencies.length, 2);
  assert.equal(documentAsset.yamlMarkerBlocks.length, 6);
  assert.deepEqual(documentAsset.javaMarkerBlocks, []);
  assert.deepEqual(documentAsset.adminWebPackageDependencies, []);
  assert.deepEqual(documentAsset.adminWebVbenPackageDependencies, []);

  // ai × document 四态引用计数归零真值表（单裁保留、双裁净除）
  const officialAllIds = OFFICIAL_EXTENSIONS.map(spec => spec.id);
  assert.deepEqual(resolvePrunedSharedAssets(['notice', 'auth-otp', 'auth-mfa', 'ai', 'document']), []);
  assert.deepEqual(resolvePrunedSharedAssets(['notice', 'auth-otp', 'auth-mfa', 'ai']), []);
  assert.deepEqual(resolvePrunedSharedAssets(['notice', 'auth-otp', 'auth-mfa', 'document', 'portal']), []);
  assert.deepEqual(
    resolvePrunedSharedAssets(['notice', 'auth-otp', 'auth-mfa']).map(a => a.id),
    ['document', 'vben-markdown-sanitize'],
  );
  assert.deepEqual(
    resolvePrunedSharedAssets(['notice', 'auth-otp', 'auth-mfa'], SHARED_FOUNDATION_ASSETS, {
      allExtensionIds: officialAllIds,
    }).map(a => a.id),
    ['document', 'vben-markdown-sanitize'],
  );

  // 2. document 官方扩展清单完整性校验
  const docSpec = OFFICIAL_EXTENSIONS.find(spec => spec.id === 'document');
  assert.ok(docSpec);
  assert.deepEqual(docSpec.requiresExtensions, []);
  assert.equal(docSpec.requiresServer, true);
  assert.equal(docSpec.skipProdFiles, false);
  assert.deepEqual(docSpec.anchorsExclusionMarkerIds, [
    'DOCUMENT_DEP',
    'DOCUMENT_CFG',
    'DOCUMENT_COMPOSE',
    'DOCUMENT_CHUNK',
    'DOCUMENT_NGINX',
  ]);
  assert.equal(docSpec.anchorsExclusionPatterns.length, 4);
  assert.deepEqual(docSpec.runtimeToggleConfigKeys, ['ateng.solid.ext.document.enabled']);
  assert.deepEqual(docSpec.runtimeToggleEnvVars, ['SOLID_EXT_DOCUMENT_ENABLED']);
  assert.deepEqual(docSpec.server.mavenModules, ['ateng-solid-ext-document']);
  assert.equal(docSpec.server.hostDependencies.length, 2);
  assert.deepEqual(docSpec.server.extraPaths, [
    'ateng-solid-bootstrap/src/test/java/io/github/atengk/solid/ExtDocumentTemplateAndSealIntegrationTest.java',
    'ateng-solid-bootstrap/src/test/java/io/github/atengk/solid/ExtDocumentRenderGovernAndCleanupIntegrationTest.java',
    'ateng-solid-cloud/ateng-solid-cloud-system/src/test/java/io/github/atengk/solid/cloud/system/CloudSystemExtDocumentDualModeIntegrationTest.java',
    'ateng-solid-cloud/ateng-solid-cloud-gateway/src/test/java/io/github/atengk/solid/cloud/gateway/CloudGatewayExtDocumentContractTest.java',
    'ateng-solid-cloud/ateng-solid-cloud-gateway/src/test/java/io/github/atengk/solid/cloud/gateway/CloudGatewayExtDocumentRouteIntegrationTest.java',
  ]);
  assert.deepEqual(docSpec.server.classSuffixes, ['ExtDocumentProperties']);
  assert.equal(docSpec.server.yamlMarkerBlocks.length, 8);
  assert.equal(docSpec.server.javaMarkerBlocks.length, 1);
  assert.deepEqual(docSpec.server.gatewayRouteIds, ['solid-ext-document']);
  assert.deepEqual(docSpec.server.gatewayExcludePaths, []);
  assert.deepEqual(docSpec.server.securityExcludePaths, []);
  assert.deepEqual(docSpec.adminWeb.moduleDirs, ['src/modules/ext-document']);
  assert.deepEqual(docSpec.adminWeb.extraPaths, ['tests/extensions/extDocumentViews.spec.ts', 'public/file-viewer']);
  assert.deepEqual(docSpec.adminWeb.jsMarkerBlocks, [{ fileRelPath: 'vite.config.ts', markerId: 'DOCUMENT_CHUNK' }]);
  assert.deepEqual(docSpec.adminWeb.nginxMarkerBlocks, [
    { fileRelPath: 'deploy/docker/default.conf.template', markerId: 'DOCUMENT_NGINX' },
  ]);
  assert.deepEqual(docSpec.adminWeb.packageDependencies, ['@atengk/file-viewer-vue', '@atengk/print-vue']);
  assert.deepEqual(docSpec.adminWeb.packageScripts, ['predev', 'prebuild']);
  assert.deepEqual(docSpec.adminWebVben.moduleDirs, ['apps/web-solid/src/modules/ext-document']);
  assert.deepEqual(docSpec.adminWebVben.extraPaths, []);
  assert.deepEqual(docSpec.adminWebVben.jsMarkerBlocks, []);
  assert.deepEqual(docSpec.adminWebVben.nginxMarkerBlocks, []);
  assert.deepEqual(docSpec.adminWebVben.cspellWords, ['acroform', 'extdoc', 'gotenberg']);
  assert.deepEqual(docSpec.adminWebVben.packageDependencies, []);
  assert.deepEqual(docSpec.adminWebVben.packageScripts, []);
  assert.deepEqual(docSpec.e2e.extraPaths, [
    'e2e/src/mocks/gotenberg-mock-server.ts',
    'e2e/src/clients/ext-document-api-client.ts',
    'e2e/src/core/ext-document-rules.ts',
    'e2e/src/pages/ext-document-actions.ts',
    'e2e/tests/e2e/ext-document.spec.ts',
    'e2e/tests/e2e/ext-document-desktop.spec.ts',
    'e2e/tests/unit/ext-document-rules.spec.ts',
  ]);
  assert.deepEqual(docSpec.compose.markerIds, ['DOCUMENT_COMPOSE']);
  assert.deepEqual(docSpec.compose.envVars, [
    'SOLID_EXT_DOCUMENT_ENABLED',
    'SOLID_DOCUMENT_GOTENBERG_ENABLED',
    'SOLID_DOCUMENT_GOTENBERG_URL',
  ]);
  assert.deepEqual(docSpec.compose.envDefaults, {
    SOLID_DOCUMENT_GOTENBERG_ENABLED: 'false',
    SOLID_DOCUMENT_GOTENBERG_URL: '',
  });

  // 3. removePackageScripts 与 pruneFrontendExtensionAssets 精准净除 predev/prebuild 及文档包依赖
  const rawPkg =
    JSON.stringify(
      {
        name: 'ateng-solid-admin-web',
        scripts: {
          predev: 'node node_modules/@atengk/file-viewer-vue/scripts/sync-assets.mjs',
          dev: 'vite',
          prebuild: 'node node_modules/@atengk/file-viewer-vue/scripts/sync-assets.mjs',
          build: 'vite build',
        },
        dependencies: {
          '@atengk/core': '^1.0.0',
          '@atengk/file-viewer-vue': 'file:.yalc/@atengk/file-viewer-vue',
          '@atengk/print-vue': 'file:.yalc/@atengk/print-vue',
        },
      },
      null,
      2,
    ) + '\n';
  assert.equal(removePackageScripts(rawPkg, ['nonexistent']), rawPkg);
  const scriptsRemoved = JSON.parse(removePackageScripts(rawPkg, ['predev', 'prebuild']));
  assert.equal(Object.hasOwn(scriptsRemoved.scripts, 'predev'), false);
  assert.equal(Object.hasOwn(scriptsRemoved.scripts, 'prebuild'), false);
  assert.equal(scriptsRemoved.scripts.dev, 'vite');
  assert.equal(scriptsRemoved.scripts.build, 'vite build');

  const tmpWebDir = makeTempDir('solid-document-frontend-prune-');
  try {
    writeFile(path.join(tmpWebDir, 'package.json'), rawPkg);
    writeFile(path.join(tmpWebDir, 'src/modules/ext-document/index.ts'), 'export default {};\n');
    writeFile(path.join(tmpWebDir, 'tests/extensions/extDocumentViews.spec.ts'), 'export {};\n');
    writeFile(path.join(tmpWebDir, 'public/file-viewer/viewer.js'), 'export {};\n');
    writeFile(
      path.join(tmpWebDir, 'vite.config.ts'),
      [
        'export default {',
        '  // === EXT:DOCUMENT_CHUNK:START ===',
        "  chunk: '@atengk/file-viewer-vue',",
        '  // === EXT:DOCUMENT_CHUNK:END ===',
        '};',
        '',
      ].join('\n'),
    );
    writeFile(
      path.join(tmpWebDir, 'deploy/docker/default.conf.template'),
      [
        'server {',
        '  # === EXT:DOCUMENT_NGINX:START ===',
        '  location ^~ /file-viewer/ { try_files $uri =404; }',
        '  # === EXT:DOCUMENT_NGINX:END ===',
        '  location / { try_files $uri /index.html; }',
        '}',
        '',
      ].join('\n'),
    );

    const ops = new OpRecorder(tmpWebDir, false);
    pruneFrontendExtensionAssets(tmpWebDir, [docSpec], 'adminWeb', ops, []);
    assert.equal(fs.existsSync(path.join(tmpWebDir, 'src/modules/ext-document')), false);
    assert.equal(fs.existsSync(path.join(tmpWebDir, 'tests/extensions/extDocumentViews.spec.ts')), false);
    assert.equal(fs.existsSync(path.join(tmpWebDir, 'public/file-viewer')), false);
    assert.equal(fs.readFileSync(path.join(tmpWebDir, 'vite.config.ts'), 'utf8').includes('EXT:DOCUMENT_CHUNK'), false);
    assert.equal(
      fs.readFileSync(path.join(tmpWebDir, 'deploy/docker/default.conf.template'), 'utf8').includes('EXT:DOCUMENT_NGINX'),
      false,
    );
    const prunedPkg = JSON.parse(fs.readFileSync(path.join(tmpWebDir, 'package.json'), 'utf8'));
    assert.equal(Object.hasOwn(prunedPkg.dependencies || {}, '@atengk/file-viewer-vue'), false);
    assert.equal(Object.hasOwn(prunedPkg.dependencies || {}, '@atengk/print-vue'), false);
    assert.equal(prunedPkg.dependencies['@atengk/core'], '^1.0.0');
    assert.equal(Object.hasOwn(prunedPkg.scripts || {}, 'predev'), false);
    assert.equal(Object.hasOwn(prunedPkg.scripts || {}, 'prebuild'), false);
    assert.equal(prunedPkg.scripts.dev, 'vite');
    assert.equal(prunedPkg.scripts.build, 'vite build');
  } finally {
    fs.rmSync(tmpWebDir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  }

  // 4. Compose YAML / Cloud YAML / Env 多态渲染校验（加固 Gotenberg 且严禁宿主机端口映射）
  const derive = (mode, extensions) => {
    const { valid, errors, config } = validateAndNormalizeInput({
      mode,
      topology: 'polyrepo',
      serverMode: 'both',
      adminWebVariant: 'both',
      extensions,
      projectSlug: 'acme-erp',
      javaPackage: mode === 'full' ? 'com.acme.erp' : '',
      brandShortName: 'Acme ERP',
      appTitle: '星辰后台',
    });
    assert.equal(valid, true, errors.join('; '));
    return deriveIdentity(config);
  };
  const assertHardenedGotenbergBlock = (composeText, expectedContainerName) => {
    const blockMatch = composeText.match(/# === EXT:DOCUMENT_COMPOSE:START ===[\s\S]*?# === EXT:DOCUMENT_COMPOSE:END ===/);
    assert.ok(blockMatch, '缺少 EXT:DOCUMENT_COMPOSE 围栏块');
    const block = blockMatch[0];
    assert.equal(block.includes('gotenberg/gotenberg:8'), true);
    assert.equal(block.includes(`container_name: ${expectedContainerName}`), true);
    assert.equal(block.includes('profiles: ["document-convert"]'), true);
    assert.equal(block.includes('--chromium-disable-routes=true'), true);
    assert.equal(/\bports:/.test(block), false);
  };

  for (const [mode, ext, expectedContainer] of [
    ['full', 'all', 'acme-erp-gotenberg'],
    ['full', 'document', 'acme-erp-gotenberg'],
    ['brand', 'document', 'ateng-solid-gotenberg'],
    ['brand', 'none', 'ateng-solid-gotenberg'],
  ]) {
    const id = derive(mode, ext);
    assertHardenedGotenbergBlock(renderRootComposeYaml(id), expectedContainer);
    assertHardenedGotenbergBlock(renderRootComposeCloudYaml(id), expectedContainer);
  }
  for (const ext of ['pay', 'none']) {
    const id = derive('full', ext);
    assert.equal(renderRootComposeYaml(id).includes('EXT:DOCUMENT_COMPOSE'), false);
    assert.equal(renderRootComposeYaml(id).includes('gotenberg'), false);
    assert.equal(renderRootComposeCloudYaml(id).includes('EXT:DOCUMENT_COMPOSE'), false);
    assert.equal(renderRootComposeCloudYaml(id).includes('gotenberg'), false);
  }

  const fullAllEnv = renderRootDeployEnvExample(derive('full', 'all'));
  assert.match(fullAllEnv, /^ACME_ERP_EXT_DOCUMENT_ENABLED=true$/m);
  assert.match(fullAllEnv, /^ACME_ERP_DOCUMENT_GOTENBERG_ENABLED=false$/m);
  assert.match(fullAllEnv, /^ACME_ERP_DOCUMENT_GOTENBERG_URL=$/m);
  assert.match(fullAllEnv, /^ACME_ERP_EXT_I18N_ENABLED=true$/m);
  assert.match(fullAllEnv, /^ACME_ERP_EXT_AI_ENABLED=true$/m);
  assert.match(fullAllEnv, /^ACME_ERP_EXT_AI_VECTOR_MODE=db$/m);
  assert.match(fullAllEnv, /^ACME_ERP_EXT_MEMBER_ENABLED=true$/m);
  assert.match(fullAllEnv, /^ACME_ERP_EXT_MEMBER_MOCK_LOGIN_ENABLED=false$/m);
  assert.match(fullAllEnv, /^ACME_ERP_EXT_MEMBER_ALLOW_MOCK_IN_PROD=false$/m);
  assert.match(fullAllEnv, /^ACME_ERP_EXT_MALL_ENABLED=true$/m);
  assert.match(fullAllEnv, /^ACME_ERP_EXT_MALL_MOCK_PAY_ENABLED=false$/m);
  assert.match(fullAllEnv, /^ACME_ERP_EXT_MALL_ALLOW_MOCK_IN_PROD=false$/m);

  const fullDocOnlyEnv = renderRootDeployEnvExample(derive('full', 'document'));
  assert.match(fullDocOnlyEnv, /^ACME_ERP_EXT_DOCUMENT_ENABLED=true$/m);
  assert.match(fullDocOnlyEnv, /^ACME_ERP_DOCUMENT_GOTENBERG_ENABLED=false$/m);
  assert.match(fullDocOnlyEnv, /^ACME_ERP_DOCUMENT_GOTENBERG_URL=$/m);
  assert.equal(fullDocOnlyEnv.includes('EXT_PAY'), false);
  assert.equal(fullDocOnlyEnv.includes('EXT_I18N'), false);
  assert.equal(fullDocOnlyEnv.includes('EXT_AI'), false);
  assert.equal(fullDocOnlyEnv.includes('EXT_MEMBER'), false);
  assert.equal(fullDocOnlyEnv.includes('EXT_MALL'), false);

  const fullPayOnlyEnv = renderRootDeployEnvExample(derive('full', 'pay'));
  assert.equal(fullPayOnlyEnv.includes('EXT_DOCUMENT'), false);
  assert.equal(fullPayOnlyEnv.includes('GOTENBERG'), false);

  const fullNoneEnv = renderRootDeployEnvExample(derive('full', 'none'));
  assert.equal(fullNoneEnv.includes('EXT_DOCUMENT'), false);
  assert.equal(fullNoneEnv.includes('GOTENBERG'), false);
  assert.equal(fullNoneEnv.includes('EXT_I18N'), false);
  assert.equal(fullNoneEnv.includes('EXT_AI'), false);
  assert.equal(fullNoneEnv.includes('EXT_MEMBER'), false);
  assert.equal(fullNoneEnv.includes('EXT_MALL'), false);

  const brandDocEnv = renderRootDeployEnvExample(derive('brand', 'document'));
  assert.match(brandDocEnv, /^SOLID_EXT_DOCUMENT_ENABLED=true$/m);
  assert.match(brandDocEnv, /^SOLID_DOCUMENT_GOTENBERG_ENABLED=false$/m);
  assert.match(brandDocEnv, /^SOLID_DOCUMENT_GOTENBERG_URL=$/m);
  assert.match(brandDocEnv, /^SOLID_EXT_PAY_ENABLED=false$/m);

  const brandNoneEnv = renderRootDeployEnvExample(derive('brand', 'none'));
  assert.match(brandNoneEnv, /^SOLID_EXT_DOCUMENT_ENABLED=false$/m);
  assert.match(brandNoneEnv, /^SOLID_DOCUMENT_GOTENBERG_ENABLED=false$/m);
  assert.match(brandNoneEnv, /^SOLID_DOCUMENT_GOTENBERG_URL=$/m);
  assert.match(brandNoneEnv, /^SOLID_EXT_I18N_ENABLED=false$/m);
  assert.match(brandNoneEnv, /^SOLID_EXT_AI_ENABLED=false$/m);
  assert.match(brandNoneEnv, /^SOLID_EXT_AI_VECTOR_MODE=db$/m);
  assert.match(brandNoneEnv, /^SOLID_EXT_MEMBER_ENABLED=false$/m);
  assert.match(brandNoneEnv, /^SOLID_EXT_MEMBER_MOCK_LOGIN_ENABLED=false$/m);
  assert.match(brandNoneEnv, /^SOLID_EXT_MEMBER_ALLOW_MOCK_IN_PROD=false$/m);
  assert.match(brandNoneEnv, /^SOLID_EXT_MALL_ENABLED=false$/m);
  assert.match(brandNoneEnv, /^SOLID_EXT_MALL_MOCK_PAY_ENABLED=false$/m);
  assert.match(brandNoneEnv, /^SOLID_EXT_MALL_ALLOW_MOCK_IN_PROD=false$/m);
});

test('REAL-EXT-32: real workspace 4-way document matrix verifies full pruning, none pruning, document-only retention and brand mode', async () => {
  const realRoot = path.resolve(import.meta.dirname, '..', '..', '..');
  if (!fs.existsSync(path.join(realRoot, 'ateng-solid-server', 'ateng-solid-ext-document'))) {
    return;
  }

  const dirPruneDoc = makeTempDir('solid-real-doc-pruned-');
  const dirNone = makeTempDir('solid-real-doc-none-');
  const dirDocOnly = makeTempDir('solid-real-doc-only-');
  const dirBrandDoc = makeTempDir('solid-real-doc-brand-');

  try {
    copyRealWorkspaceWithoutHeavyDirs(realRoot, dirPruneDoc);
    copyRealWorkspaceWithoutHeavyDirs(realRoot, dirNone);
    copyRealWorkspaceWithoutHeavyDirs(realRoot, dirDocOnly);
    copyRealWorkspaceWithoutHeavyDirs(realRoot, dirBrandDoc);

    const e2eDocFixtures = [
      'e2e/src/mocks/gotenberg-mock-server.ts',
      'e2e/src/clients/ext-document-api-client.ts',
      'e2e/src/core/ext-document-rules.ts',
      'e2e/src/pages/ext-document-actions.ts',
      'e2e/tests/e2e/ext-document.spec.ts',
      'e2e/tests/unit/ext-document-rules.spec.ts',
    ];
    for (const dir of [dirPruneDoc, dirNone, dirDocOnly, dirBrandDoc]) {
      for (const rel of e2eDocFixtures) {
        const abs = path.join(dir, rel);
        if (!fs.existsSync(abs)) {
          fs.mkdirSync(path.dirname(abs), { recursive: true });
          fs.writeFileSync(abs, '// document e2e placeholder\n', 'utf8');
        }
      }
      const viewerAsset = path.join(dir, 'ateng-solid-admin-web', 'public', 'file-viewer', 'placeholder.js');
      if (!fs.existsSync(viewerAsset)) {
        fs.mkdirSync(path.dirname(viewerAsset), { recursive: true });
        fs.writeFileSync(viewerAsset, '// file-viewer placeholder\n', 'utf8');
      }
    }

    const prevCwd = process.cwd();
    let resPruneDoc;
    let resNone;
    let resDocOnly;
    let resBrandDoc;
    try {
      process.chdir(dirPruneDoc);
      resPruneDoc = await runCli(
        commonCliArgs([
          '--extensions',
          'file,notice,openapi,auth-otp,job-local,auth-social,auth-mfa,open-platform,screen,message,task-center,audit-diff,sso-server,workflow,pay,i18n',
          '--keep-e2e',
          '--allow-prerelease',
        ]),
      );
      process.chdir(dirNone);
      resNone = await runCli(
        commonCliArgs(['--extensions', 'none', '--keep-e2e', '--allow-prerelease']),
      );
      process.chdir(dirDocOnly);
      resDocOnly = await runCli(
        commonCliArgs(['--extensions', 'document', '--keep-e2e', '--allow-prerelease']),
      );
      process.chdir(dirBrandDoc);
      resBrandDoc = await runCli([
        '--mode',
        'brand',
        '--slug',
        'acme-erp',
        '--brand',
        'Acme ERP',
        '--title',
        '星辰后台',
        '--server-mode',
        'both',
        '--admin-web',
        'both',
        '--extensions',
        'document',
        '--allow-prerelease',
        '--force',
        '--no-verify',
        '--json',
      ]);
    } finally {
      process.chdir(prevCwd);
    }

    // 1. 组合 1：单裁 document（保留其余 15 个扩展）-> 因 ai 尚未落地，共享 ateng-boot-document 亦归零净除
    assert.equal(resPruneDoc.exitCode, 0);
    assert.equal(resPruneDoc.report.guardReport.foundationIntegrityOk, true);
    assert.deepEqual(resPruneDoc.report.guardReport.residualHits, []);
    assert.deepEqual(
      [...resPruneDoc.report.stackProfile.prunedSharedAssets].sort(),
      ['document', 'vben-markdown-sanitize'],
    );

    const srvPruneDoc = path.join(dirPruneDoc, 'acme-erp-server');
    assert.equal(fs.existsSync(path.join(srvPruneDoc, 'ateng-solid-ext-document')), false);
    assert.equal(fs.existsSync(path.join(srvPruneDoc, 'acme-erp-ext-document')), false);

    for (const removedDocTestRel of [
      'acme-erp-bootstrap/src/test/java/com/acme/erp/ExtDocumentTemplateAndSealIntegrationTest.java',
      'acme-erp-bootstrap/src/test/java/com/acme/erp/ExtDocumentRenderGovernAndCleanupIntegrationTest.java',
      'acme-erp-cloud/acme-erp-cloud-system/src/test/java/com/acme/erp/cloud/system/CloudSystemExtDocumentDualModeIntegrationTest.java',
      'acme-erp-cloud/acme-erp-cloud-gateway/src/test/java/com/acme/erp/cloud/gateway/CloudGatewayExtDocumentContractTest.java',
      'acme-erp-cloud/acme-erp-cloud-gateway/src/test/java/com/acme/erp/cloud/gateway/CloudGatewayExtDocumentRouteIntegrationTest.java',
    ]) {
      assert.equal(fs.existsSync(path.join(srvPruneDoc, removedDocTestRel)), false);
    }

    for (const pomRel of ['pom.xml', 'acme-erp-bootstrap/pom.xml', 'acme-erp-cloud/acme-erp-cloud-system/pom.xml']) {
      const pomText = fs.readFileSync(path.join(srvPruneDoc, pomRel), 'utf8');
      assert.equal(pomText.includes('ext-document'), false);
      assert.equal(pomText.includes('EXT:DOCUMENT_DEP'), false);
      assert.equal(pomText.includes('EXT:DOCUMENT_SHARED_DEP'), false);
      assert.equal(pomText.includes('ateng-boot-document'), false);
    }

    for (const docYmlRel of [
      'acme-erp-bootstrap/src/main/resources/application.yml',
      'acme-erp-bootstrap/src/main/resources/application-local.example.yml',
      'acme-erp-cloud/acme-erp-cloud-system/src/main/resources/application.yml',
      'acme-erp-cloud/acme-erp-cloud-system/src/main/resources/application-local.example.yml',
      'acme-erp-cloud/acme-erp-cloud-gateway/src/main/resources/application.yml',
      'acme-erp-cloud/application-cloud-local.example.yml',
      'deploy/nacos/acme-erp-cloud-system.yaml',
      'deploy/nacos/acme-erp-cloud-gateway.yaml',
    ]) {
      const ymlText = fs.readFileSync(path.join(srvPruneDoc, docYmlRel), 'utf8');
      assert.equal(ymlText.includes('EXT:DOCUMENT_CFG'), false);
      assert.equal(ymlText.includes('EXT:DOCUMENT_SHARED_CFG'), false);
      assert.equal(ymlText.includes('DOCUMENT_GOTENBERG'), false);
    }

    const gwContractPruneDoc = fs.readFileSync(
      path.join(
        srvPruneDoc,
        'acme-erp-cloud/acme-erp-cloud-gateway/src/test/java/com/acme/erp/cloud/gateway/CloudConfigTemplatesContractTest.java',
      ),
      'utf8',
    );
    assert.equal(gwContractPruneDoc.includes('EXT:DOCUMENT_CFG'), false);
    assert.equal(gwContractPruneDoc.includes('ext.document.'), false);

    const pruneDocRoutes = JSON.parse(
      fs.readFileSync(path.join(srvPruneDoc, 'deploy', 'nacos', 'gateway-routes.json'), 'utf8'),
    );
    assert.equal(pruneDocRoutes.some(r => String(r.id).includes('ext-document')), false);

    for (const retainedKernelRel of [
      'acme-erp-common/src/main/java/com/acme/erp/common/spi/document/SolidDocumentService.java',
      'acme-erp-common/src/main/java/com/acme/erp/common/spi/document/NoopSolidDocumentService.java',
      'acme-erp-common/src/main/java/com/acme/erp/common/autoconfigure/DocumentCommonAutoConfiguration.java',
    ]) {
      assert.equal(fs.existsSync(path.join(srvPruneDoc, retainedKernelRel)), true);
    }

    const webPruneDoc = path.join(dirPruneDoc, 'acme-erp-admin-web');
    assert.equal(fs.existsSync(path.join(webPruneDoc, 'src', 'modules', 'ext-document')), false);
    assert.equal(fs.existsSync(path.join(webPruneDoc, 'tests', 'extensions', 'extDocumentViews.spec.ts')), false);
    assert.equal(fs.existsSync(path.join(webPruneDoc, 'public', 'file-viewer')), false);
    const pkgPruneDoc = JSON.parse(fs.readFileSync(path.join(webPruneDoc, 'package.json'), 'utf8'));
    assert.equal(Object.hasOwn(pkgPruneDoc.dependencies || {}, '@atengk/file-viewer-vue'), false);
    assert.equal(Object.hasOwn(pkgPruneDoc.dependencies || {}, '@atengk/print-vue'), false);
    assert.equal(Object.hasOwn(pkgPruneDoc.scripts || {}, 'predev'), false);
    assert.equal(Object.hasOwn(pkgPruneDoc.scripts || {}, 'prebuild'), false);
    assert.equal(fs.readFileSync(path.join(webPruneDoc, 'vite.config.ts'), 'utf8').includes('EXT:DOCUMENT_CHUNK'), false);
    assert.equal(
      fs
        .readFileSync(path.join(webPruneDoc, 'deploy', 'docker', 'default.conf.template'), 'utf8')
        .includes('EXT:DOCUMENT_NGINX'),
      false,
    );

    const vbenPruneDoc = path.join(dirPruneDoc, 'acme-erp-admin-web-vben');
    assert.equal(fs.existsSync(path.join(vbenPruneDoc, 'apps', 'web-admin', 'src', 'modules', 'ext-document')), false);
    const cspellPruneDoc = JSON.parse(fs.readFileSync(path.join(vbenPruneDoc, 'cspell.json'), 'utf8'));
    for (const removedWord of ['acroform', 'extdoc', 'gotenberg']) {
      assert.equal(cspellPruneDoc.words.includes(removedWord), false);
    }

    for (const composeRel of [
      path.join('deploy', 'compose', '.env.example'),
      path.join('deploy', 'compose', 'compose.yaml'),
      path.join('deploy', 'compose', 'compose.cloud.yaml'),
      path.join('acme-erp-server', 'deploy', 'compose', '.env.example'),
      path.join('acme-erp-server', 'deploy', 'compose', 'compose.yaml'),
      path.join('acme-erp-server', 'deploy', 'compose', 'compose.cloud.yaml'),
    ]) {
      const composeText = fs.readFileSync(path.join(dirPruneDoc, composeRel), 'utf8');
      assert.equal(composeText.includes('EXT:DOCUMENT_COMPOSE'), false);
      assert.equal(/gotenberg/i.test(composeText), false);
    }
    for (const rel of e2eDocFixtures) {
      assert.equal(fs.existsSync(path.join(dirPruneDoc, rel)), false);
    }

    // 2. 组合 2：全裁（--extensions none）-> 四项共享资产全部归零净除
    assert.equal(resNone.exitCode, 0);
    assert.equal(resNone.report.guardReport.foundationIntegrityOk, true);
    assert.deepEqual(resNone.report.guardReport.residualHits, []);
    assert.deepEqual(
      [...resNone.report.stackProfile.prunedSharedAssets].sort(),
      ['barcode-qrcode', 'document', 'realtime', 'sms-mail', 'vben-markdown-sanitize'],
    );

    // 3. 组合 3：单留 document -> 完整保留模块、共享依赖、双端资产、加固 gotenberg 与 E2E Mock，并归零其余三项共享资产
    assert.equal(resDocOnly.exitCode, 0);
    assert.equal(resDocOnly.report.guardReport.foundationIntegrityOk, true);
    assert.deepEqual(resDocOnly.report.guardReport.residualHits, []);
    assert.deepEqual(
      [...resDocOnly.report.stackProfile.prunedSharedAssets].sort(),
      ['barcode-qrcode', 'realtime', 'sms-mail', 'vben-markdown-sanitize'],
    );

    const srvDocOnly = path.join(dirDocOnly, 'acme-erp-server');
    assert.equal(fs.existsSync(path.join(srvDocOnly, 'acme-erp-ext-document')), true);
    assert.equal(
      fs.existsSync(
        path.join(
          srvDocOnly,
          'acme-erp-ext-document/src/main/java/com/acme/erp/ext/document/properties/AcmeErpExtDocumentProperties.java',
        ),
      ),
      true,
    );
    const bootPomDocOnly = fs.readFileSync(path.join(srvDocOnly, 'acme-erp-bootstrap', 'pom.xml'), 'utf8');
    assert.equal(bootPomDocOnly.includes('ateng-boot-document'), true);
    assert.equal(bootPomDocOnly.includes('EXT:DOCUMENT_SHARED_DEP'), true);
    assert.equal(bootPomDocOnly.includes('EXT:DOCUMENT_DEP'), true);

    const docOnlyRoutes = JSON.parse(
      fs.readFileSync(path.join(srvDocOnly, 'deploy', 'nacos', 'gateway-routes.json'), 'utf8'),
    );
    assert.equal(docOnlyRoutes.some(r => r.id === 'acme-erp-ext-document'), true);

    const webDocOnly = path.join(dirDocOnly, 'acme-erp-admin-web');
    assert.equal(fs.existsSync(path.join(webDocOnly, 'src', 'modules', 'ext-document')), true);
    assert.equal(fs.existsSync(path.join(webDocOnly, 'tests', 'extensions', 'extDocumentViews.spec.ts')), true);
    const pkgDocOnly = JSON.parse(fs.readFileSync(path.join(webDocOnly, 'package.json'), 'utf8'));
    assert.equal(Object.hasOwn(pkgDocOnly.dependencies || {}, '@atengk/file-viewer-vue'), true);
    assert.equal(Object.hasOwn(pkgDocOnly.dependencies || {}, '@atengk/print-vue'), true);
    assert.equal(Object.hasOwn(pkgDocOnly.scripts || {}, 'predev'), true);
    assert.equal(Object.hasOwn(pkgDocOnly.scripts || {}, 'prebuild'), true);
    assert.equal(fs.readFileSync(path.join(webDocOnly, 'vite.config.ts'), 'utf8').includes('EXT:DOCUMENT_CHUNK'), true);
    assert.equal(
      fs
        .readFileSync(path.join(webDocOnly, 'deploy', 'docker', 'default.conf.template'), 'utf8')
        .includes('EXT:DOCUMENT_NGINX'),
      true,
    );

    const vbenDocOnly = path.join(dirDocOnly, 'acme-erp-admin-web-vben');
    assert.equal(fs.existsSync(path.join(vbenDocOnly, 'apps', 'web-admin', 'src', 'modules', 'ext-document')), true);
    const cspellDocOnly = JSON.parse(fs.readFileSync(path.join(vbenDocOnly, 'cspell.json'), 'utf8'));
    for (const keptWord of ['acroform', 'extdoc', 'gotenberg']) {
      assert.equal(cspellDocOnly.words.includes(keptWord), true);
    }

    for (const composeRel of [
      path.join('deploy', 'compose', 'compose.yaml'),
      path.join('deploy', 'compose', 'compose.cloud.yaml'),
      path.join('acme-erp-server', 'deploy', 'compose', 'compose.yaml'),
      path.join('acme-erp-server', 'deploy', 'compose', 'compose.cloud.yaml'),
    ]) {
      const composeText = fs.readFileSync(path.join(dirDocOnly, composeRel), 'utf8');
      const blockMatch = composeText.match(
        /# === EXT:DOCUMENT_COMPOSE:START ===[\s\S]*?# === EXT:DOCUMENT_COMPOSE:END ===/,
      );
      assert.ok(blockMatch, `${composeRel} 应保留 EXT:DOCUMENT_COMPOSE 围栏`);
      assert.equal(blockMatch[0].includes('gotenberg/gotenberg:8'), true);
      assert.equal(blockMatch[0].includes('profiles: ["document-convert"]'), true);
      assert.equal(blockMatch[0].includes('--chromium-disable-routes=true'), true);
      assert.equal(/\bports:/.test(blockMatch[0]), false);
    }
    for (const rel of e2eDocFixtures) {
      assert.equal(fs.existsSync(path.join(dirDocOnly, rel)), true);
    }

    // 4. 组合 4：--mode brand --extensions document -> 保留全部源码，仅启用 document 且锁死 gotenberg.enabled=false
    assert.equal(resBrandDoc.exitCode, 0);
    assert.equal(resBrandDoc.report.guardReport.foundationIntegrityOk, true);
    assert.deepEqual(resBrandDoc.report.guardReport.residualHits, []);

    const brandDocSrv = path.join(dirBrandDoc, 'ateng-solid-server');
    assert.equal(fs.existsSync(path.join(brandDocSrv, 'ateng-solid-ext-document')), true);
    for (const docYmlRel of [
      'ateng-solid-bootstrap/src/main/resources/application.yml',
      'ateng-solid-cloud/ateng-solid-cloud-system/src/main/resources/application.yml',
      'deploy/nacos/ateng-solid-cloud-system.yaml',
    ]) {
      const ymlText = fs.readFileSync(path.join(brandDocSrv, docYmlRel), 'utf8');
      assert.match(ymlText, /document:\s*\r?\n\s*enabled:\s*\$\{SOLID_EXT_DOCUMENT_ENABLED:true\}/);
      assert.match(ymlText, /gotenberg:\s*\r?\n\s*enabled:\s*\$\{SOLID_DOCUMENT_GOTENBERG_ENABLED:false\}/);
      assert.match(ymlText, /pay:\s*\r?\n\s*enabled:\s*\$\{SOLID_EXT_PAY_ENABLED:false\}/);
    }
    for (const envPath of [
      path.join(dirBrandDoc, 'deploy', 'compose', '.env.example'),
      path.join(brandDocSrv, 'deploy', 'compose', '.env.example'),
    ]) {
      const envText = fs.readFileSync(envPath, 'utf8');
      assert.match(envText, /^SOLID_EXT_DOCUMENT_ENABLED=true$/m);
      assert.match(envText, /^SOLID_DOCUMENT_GOTENBERG_ENABLED=false$/m);
      assert.match(envText, /^SOLID_DOCUMENT_GOTENBERG_URL=$/m);
      assert.match(envText, /^SOLID_EXT_PAY_ENABLED=false$/m);
    }
  } finally {
    fs.rmSync(dirPruneDoc, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    fs.rmSync(dirNone, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    fs.rmSync(dirDocOnly, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    fs.rmSync(dirBrandDoc, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  }
});

test('REAL-EXT-33: OFFICIAL_EXTENSIONS registers i18n with zero new SHARED_FOUNDATION_ASSETS and Compose renders EXT:I18N_COMPOSE across server, system and auth only', () => {
  // 1. 严禁向 SHARED_FOUNDATION_ASSETS 新增条目（ateng-boot-i18n 为 ext-i18n 专属底座，SolidI18nTranslator 为常驻内核 SPI）
  assert.deepEqual(
    SHARED_FOUNDATION_ASSETS.map(asset => asset.id),
    ['realtime', 'sms-mail', 'barcode-qrcode', 'document', 'vben-markdown-sanitize'],
  );

  // 2. i18n 声明式清单完整性校验
  const i18nSpec = OFFICIAL_EXTENSIONS.find(spec => spec.id === 'i18n');
  assert.ok(i18nSpec);
  assert.deepEqual(i18nSpec.requiresExtensions, []);
  assert.equal(i18nSpec.requiresServer, true);
  assert.equal(i18nSpec.skipProdFiles, false);
  assert.deepEqual(i18nSpec.anchorsExclusionMarkerIds, ['I18N_DEP', 'I18N_CFG', 'I18N_COMPOSE']);
  assert.equal(i18nSpec.anchorsExclusionPatterns.length, 4);
  assert.deepEqual(i18nSpec.runtimeToggleConfigKeys, ['ateng.solid.ext.i18n.enabled']);
  assert.deepEqual(i18nSpec.runtimeToggleEnvVars, ['SOLID_EXT_I18N_ENABLED']);
  assert.deepEqual(i18nSpec.server.mavenModules, ['ateng-solid-ext-i18n-runtime', 'ateng-solid-ext-i18n']);
  assert.equal(i18nSpec.server.hostDependencies.length, 8);
  assert.equal(
    i18nSpec.server.hostDependencies.filter(d => d.artifactId === 'ateng-boot-i18n').length,
    3,
  );
  assert.deepEqual(i18nSpec.server.extraPaths, [
    'ateng-solid-bootstrap/src/test/java/io/github/atengk/solid/ExtI18nLifecycleAndPublicProtocolIntegrationTest.java',
    'ateng-solid-bootstrap/src/test/java/io/github/atengk/solid/ExtI18nMessageGovernanceAndTransferIntegrationTest.java',
    'ateng-solid-cloud/ateng-solid-cloud-auth/src/test/java/io/github/atengk/solid/cloud/auth/CloudAuthExtI18nIntegrationTest.java',
    'ateng-solid-cloud/ateng-solid-cloud-gateway/src/test/java/io/github/atengk/solid/cloud/gateway/CloudGatewayExtI18nContractTest.java',
    'ateng-solid-cloud/ateng-solid-cloud-gateway/src/test/java/io/github/atengk/solid/cloud/gateway/CloudGatewayExtI18nRouteIntegrationTest.java',
  ]);
  assert.deepEqual(i18nSpec.server.classSuffixes, ['ExtI18nProperties', 'I18nExtensionDescriptor']);
  assert.equal(i18nSpec.server.yamlMarkerBlocks.length, 5);
  assert.equal(i18nSpec.server.javaMarkerBlocks.length, 1);
  assert.deepEqual(i18nSpec.server.gatewayRouteIds, ['solid-ext-i18n-public', 'solid-ext-i18n']);
  assert.deepEqual(i18nSpec.server.gatewayExcludePaths, ['/public/ext/i18n/**']);
  assert.deepEqual(i18nSpec.server.securityExcludePaths, []);
  assert.deepEqual(i18nSpec.adminWeb.moduleDirs, ['src/modules/ext-i18n']);
  assert.deepEqual(i18nSpec.adminWeb.extraPaths, ['tests/extensions/extI18nViews.spec.ts']);
  assert.deepEqual(i18nSpec.adminWeb.jsMarkerBlocks, []);
  assert.deepEqual(i18nSpec.adminWeb.nginxMarkerBlocks, []);
  assert.deepEqual(i18nSpec.adminWeb.packageDependencies, []);
  assert.deepEqual(i18nSpec.adminWeb.packageScripts, []);
  assert.deepEqual(i18nSpec.adminWebVben.moduleDirs, ['apps/web-solid/src/modules/ext-i18n']);
  assert.deepEqual(i18nSpec.adminWebVben.extraPaths, []);
  assert.deepEqual(i18nSpec.adminWebVben.jsMarkerBlocks, []);
  assert.deepEqual(i18nSpec.adminWebVben.nginxMarkerBlocks, []);
  assert.deepEqual(i18nSpec.adminWebVben.cspellWords, []);
  assert.deepEqual(i18nSpec.adminWebVben.packageDependencies, []);
  assert.deepEqual(i18nSpec.adminWebVben.packageScripts, []);
  assert.deepEqual(i18nSpec.e2e.extraPaths, [
    'e2e/src/clients/ext-i18n-api-client.ts',
    'e2e/src/core/ext-i18n-rules.ts',
    'e2e/src/pages/ext-i18n-actions.ts',
    'e2e/tests/e2e/ext-i18n.spec.ts',
    'e2e/tests/unit/ext-i18n-rules.spec.ts',
  ]);
  assert.deepEqual(i18nSpec.compose.markerIds, ['I18N_COMPOSE']);
  assert.deepEqual(i18nSpec.compose.envVars, ['SOLID_EXT_I18N_ENABLED']);
  assert.deepEqual(i18nSpec.compose.envDefaults, {});

  // 3. Compose YAML / Cloud YAML / Env 多态渲染校验（仅透传 server、system、auth，严禁入 gateway）
  const derive = (mode, extensions) => {
    const { valid, errors, config } = validateAndNormalizeInput({
      mode,
      topology: 'polyrepo',
      serverMode: 'both',
      adminWebVariant: 'both',
      extensions,
      projectSlug: 'acme-erp',
      javaPackage: mode === 'full' ? 'com.acme.erp' : '',
      brandShortName: 'Acme ERP',
      appTitle: '星辰后台',
    });
    assert.equal(valid, true, errors.join('; '));
    return deriveIdentity(config);
  };

  for (const [mode, ext, expectedPrefix] of [
    ['full', 'all', 'ACME_ERP'],
    ['full', 'i18n', 'ACME_ERP'],
    ['brand', 'i18n', 'SOLID'],
    ['brand', 'none', 'SOLID'],
  ]) {
    const id = derive(mode, ext);
    const monoYaml = renderRootComposeYaml(id);
    const cloudYaml = renderRootComposeCloudYaml(id);
    assert.equal((monoYaml.match(/# === EXT:I18N_COMPOSE:START ===/g) || []).length, 1);
    assert.equal(
      monoYaml.includes(`${expectedPrefix}_EXT_I18N_ENABLED: \${${expectedPrefix}_EXT_I18N_ENABLED:-false}`),
      true,
    );
    assert.equal((cloudYaml.match(/# === EXT:I18N_COMPOSE:START ===/g) || []).length, 2);
    assert.equal(
      (
        cloudYaml.match(
          new RegExp(`${expectedPrefix}_EXT_I18N_ENABLED: \\$\\{${expectedPrefix}_EXT_I18N_ENABLED:-false\\}`, 'g'),
        ) || []
      ).length,
      2,
    );
    const gatewaySection = cloudYaml.match(/\n  gateway:[\s\S]*?\n  admin-web:/);
    assert.ok(gatewaySection, '缺少 gateway 服务片段');
    assert.equal(gatewaySection[0].includes('EXT:I18N_COMPOSE'), false);
    assert.equal(gatewaySection[0].includes('EXT_I18N_ENABLED'), false);
  }

  for (const ext of ['document', 'none']) {
    const id = derive('full', ext);
    const monoYaml = renderRootComposeYaml(id);
    const cloudYaml = renderRootComposeCloudYaml(id);
    assert.equal(monoYaml.includes('EXT:I18N_COMPOSE'), false);
    assert.equal(monoYaml.includes('EXT_I18N_ENABLED'), false);
    assert.equal(cloudYaml.includes('EXT:I18N_COMPOSE'), false);
    assert.equal(cloudYaml.includes('EXT_I18N_ENABLED'), false);
  }

  const fullAllEnv = renderRootDeployEnvExample(derive('full', 'all'));
  assert.match(fullAllEnv, /^ACME_ERP_EXT_I18N_ENABLED=true$/m);
  assert.match(fullAllEnv, /^ACME_ERP_EXT_AI_ENABLED=true$/m);
  assert.match(fullAllEnv, /^ACME_ERP_EXT_AI_VECTOR_MODE=db$/m);
  assert.match(fullAllEnv, /^ACME_ERP_EXT_MEMBER_ENABLED=true$/m);
  assert.match(fullAllEnv, /^ACME_ERP_EXT_MEMBER_MOCK_LOGIN_ENABLED=false$/m);
  assert.match(fullAllEnv, /^ACME_ERP_EXT_MEMBER_ALLOW_MOCK_IN_PROD=false$/m);
  assert.match(fullAllEnv, /^ACME_ERP_EXT_MALL_ENABLED=true$/m);
  assert.match(fullAllEnv, /^ACME_ERP_EXT_MALL_MOCK_PAY_ENABLED=false$/m);
  assert.match(fullAllEnv, /^ACME_ERP_EXT_MALL_ALLOW_MOCK_IN_PROD=false$/m);

  const fullI18nOnlyEnv = renderRootDeployEnvExample(derive('full', 'i18n'));
  assert.match(fullI18nOnlyEnv, /^ACME_ERP_EXT_I18N_ENABLED=true$/m);
  assert.equal(fullI18nOnlyEnv.includes('EXT_DOCUMENT'), false);
  assert.equal(fullI18nOnlyEnv.includes('EXT_AI'), false);
  assert.equal(fullI18nOnlyEnv.includes('EXT_MEMBER'), false);
  assert.equal(fullI18nOnlyEnv.includes('EXT_MALL'), false);

  const fullDocOnlyEnv = renderRootDeployEnvExample(derive('full', 'document'));
  assert.equal(fullDocOnlyEnv.includes('EXT_I18N'), false);
  assert.equal(fullDocOnlyEnv.includes('EXT_AI'), false);
  assert.equal(fullDocOnlyEnv.includes('EXT_MEMBER'), false);
  assert.equal(fullDocOnlyEnv.includes('EXT_MALL'), false);

  const fullNoneEnv = renderRootDeployEnvExample(derive('full', 'none'));
  assert.equal(fullNoneEnv.includes('EXT_I18N'), false);
  assert.equal(fullNoneEnv.includes('EXT_AI'), false);
  assert.equal(fullNoneEnv.includes('EXT_MEMBER'), false);
  assert.equal(fullNoneEnv.includes('EXT_MALL'), false);

  const brandI18nEnv = renderRootDeployEnvExample(derive('brand', 'i18n'));
  assert.match(brandI18nEnv, /^SOLID_EXT_I18N_ENABLED=true$/m);
  assert.match(brandI18nEnv, /^SOLID_EXT_DOCUMENT_ENABLED=false$/m);

  const brandNoneEnv = renderRootDeployEnvExample(derive('brand', 'none'));
  assert.match(brandNoneEnv, /^SOLID_EXT_I18N_ENABLED=false$/m);
  assert.match(brandNoneEnv, /^SOLID_EXT_AI_ENABLED=false$/m);
  assert.match(brandNoneEnv, /^SOLID_EXT_AI_VECTOR_MODE=db$/m);
  assert.match(brandNoneEnv, /^SOLID_EXT_MEMBER_ENABLED=false$/m);
  assert.match(brandNoneEnv, /^SOLID_EXT_MEMBER_MOCK_LOGIN_ENABLED=false$/m);
  assert.match(brandNoneEnv, /^SOLID_EXT_MEMBER_ALLOW_MOCK_IN_PROD=false$/m);
  assert.match(brandNoneEnv, /^SOLID_EXT_MALL_ENABLED=false$/m);
  assert.match(brandNoneEnv, /^SOLID_EXT_MALL_MOCK_PAY_ENABLED=false$/m);
  assert.match(brandNoneEnv, /^SOLID_EXT_MALL_ALLOW_MOCK_IN_PROD=false$/m);
});

test('REAL-EXT-34: real workspace 4-way i18n matrix verifies full pruning, none pruning, i18n-only retention, brand mode and retained 7th slot / locale bridge', async () => {
  const realRoot = path.resolve(import.meta.dirname, '..', '..', '..');
  if (!fs.existsSync(path.join(realRoot, 'ateng-solid-server', 'ateng-solid-ext-i18n'))) {
    return;
  }

  const dirPruneI18n = makeTempDir('solid-real-i18n-pruned-');
  const dirNone = makeTempDir('solid-real-i18n-none-');
  const dirI18nOnly = makeTempDir('solid-real-i18n-only-');
  const dirBrandI18n = makeTempDir('solid-real-i18n-brand-');

  try {
    copyRealWorkspaceWithoutHeavyDirs(realRoot, dirPruneI18n);
    copyRealWorkspaceWithoutHeavyDirs(realRoot, dirNone);
    copyRealWorkspaceWithoutHeavyDirs(realRoot, dirI18nOnly);
    copyRealWorkspaceWithoutHeavyDirs(realRoot, dirBrandI18n);

    const e2eI18nFixtures = [
      'e2e/src/clients/ext-i18n-api-client.ts',
      'e2e/src/core/ext-i18n-rules.ts',
      'e2e/src/pages/ext-i18n-actions.ts',
      'e2e/tests/e2e/ext-i18n.spec.ts',
      'e2e/tests/unit/ext-i18n-rules.spec.ts',
    ];
    for (const dir of [dirPruneI18n, dirNone, dirI18nOnly, dirBrandI18n]) {
      for (const rel of e2eI18nFixtures) {
        const abs = path.join(dir, rel);
        if (!fs.existsSync(abs)) {
          fs.mkdirSync(path.dirname(abs), { recursive: true });
          fs.writeFileSync(abs, '// i18n e2e placeholder\n', 'utf8');
        }
      }
    }

    const prevCwd = process.cwd();
    let resPruneI18n;
    let resNone;
    let resI18nOnly;
    let resBrandI18n;
    try {
      process.chdir(dirPruneI18n);
      resPruneI18n = await runCli(
        commonCliArgs([
          '--extensions',
          'file,notice,openapi,auth-otp,job-local,auth-social,auth-mfa,open-platform,screen,message,task-center,audit-diff,sso-server,workflow,pay,document',
          '--keep-e2e',
          '--allow-prerelease',
        ]),
      );
      process.chdir(dirNone);
      resNone = await runCli(commonCliArgs(['--extensions', 'none', '--keep-e2e', '--allow-prerelease']));
      process.chdir(dirI18nOnly);
      resI18nOnly = await runCli(commonCliArgs(['--extensions', 'i18n', '--keep-e2e', '--allow-prerelease']));
      process.chdir(dirBrandI18n);
      resBrandI18n = await runCli([
        '--mode',
        'brand',
        '--slug',
        'acme-erp',
        '--brand',
        'Acme ERP',
        '--title',
        '星辰后台',
        '--server-mode',
        'both',
        '--admin-web',
        'both',
        '--extensions',
        'i18n',
        '--allow-prerelease',
        '--force',
        '--no-verify',
        '--json',
      ]);
    } finally {
      process.chdir(prevCwd);
    }

    // 1. 组合 1：--mode full 单独裁出 i18n（保留其余 16 个扩展）
    assert.equal(resPruneI18n.exitCode, 0);
    assert.equal(resPruneI18n.report.guardReport.foundationIntegrityOk, true);
    assert.deepEqual(resPruneI18n.report.guardReport.residualHits, []);
    assert.deepEqual(resPruneI18n.report.stackProfile.prunedSharedAssets, ['vben-markdown-sanitize']);

    const srvPruneI18n = path.join(dirPruneI18n, 'acme-erp-server');
    for (const removedMod of [
      'ateng-solid-ext-i18n-runtime',
      'ateng-solid-ext-i18n',
      'acme-erp-ext-i18n-runtime',
      'acme-erp-ext-i18n',
    ]) {
      assert.equal(fs.existsSync(path.join(srvPruneI18n, removedMod)), false);
    }

    for (const removedI18nTestRel of [
      'acme-erp-bootstrap/src/test/java/com/acme/erp/ExtI18nLifecycleAndPublicProtocolIntegrationTest.java',
      'acme-erp-bootstrap/src/test/java/com/acme/erp/ExtI18nMessageGovernanceAndTransferIntegrationTest.java',
      'acme-erp-cloud/acme-erp-cloud-auth/src/test/java/com/acme/erp/cloud/auth/CloudAuthExtI18nIntegrationTest.java',
      'acme-erp-cloud/acme-erp-cloud-gateway/src/test/java/com/acme/erp/cloud/gateway/CloudGatewayExtI18nContractTest.java',
      'acme-erp-cloud/acme-erp-cloud-gateway/src/test/java/com/acme/erp/cloud/gateway/CloudGatewayExtI18nRouteIntegrationTest.java',
    ]) {
      assert.equal(fs.existsSync(path.join(srvPruneI18n, removedI18nTestRel)), false);
    }

    for (const pomRel of [
      'pom.xml',
      'acme-erp-bootstrap/pom.xml',
      'acme-erp-cloud/acme-erp-cloud-auth/pom.xml',
      'acme-erp-cloud/acme-erp-cloud-system/pom.xml',
    ]) {
      const pomText = fs.readFileSync(path.join(srvPruneI18n, pomRel), 'utf8');
      assert.equal(pomText.includes('ext-i18n'), false);
      assert.equal(pomText.includes('EXT:I18N_DEP'), false);
      assert.equal(pomText.includes('ateng-boot-i18n'), false);
    }

    for (const i18nYmlRel of [
      'acme-erp-bootstrap/src/main/resources/application.yml',
      'acme-erp-cloud/acme-erp-cloud-auth/src/main/resources/application.yml',
      'acme-erp-cloud/acme-erp-cloud-system/src/main/resources/application.yml',
      'acme-erp-cloud/acme-erp-cloud-gateway/src/main/resources/application.yml',
      'deploy/nacos/acme-erp-cloud-gateway.yaml',
    ]) {
      const ymlText = fs.readFileSync(path.join(srvPruneI18n, i18nYmlRel), 'utf8');
      assert.equal(ymlText.includes('EXT:I18N_CFG'), false);
      assert.equal(ymlText.includes('/public/ext/i18n/**'), false);
    }

    for (const gwJavaRel of [
      'acme-erp-cloud/acme-erp-cloud-gateway/src/test/java/com/acme/erp/cloud/gateway/CloudConfigTemplatesContractTest.java',
      'acme-erp-cloud/acme-erp-cloud-gateway/src/test/java/com/acme/erp/cloud/gateway/GatewayYamlBaselineTest.java',
    ]) {
      const javaText = fs.readFileSync(path.join(srvPruneI18n, gwJavaRel), 'utf8');
      assert.equal(javaText.includes('EXT:I18N_CFG'), false);
      assert.equal(javaText.includes('/public/ext/i18n/**'), false);
    }

    const pruneI18nRoutes = JSON.parse(
      fs.readFileSync(path.join(srvPruneI18n, 'deploy', 'nacos', 'gateway-routes.json'), 'utf8'),
    );
    assert.equal(pruneI18nRoutes.some(r => String(r.id).includes('ext-i18n')), false);

    // 常驻内核 SPI 必须完整保留且包名迁移正确
    for (const retainedKernelRel of [
      'acme-erp-common/src/main/java/com/acme/erp/common/spi/i18n/SolidI18nTranslator.java',
      'acme-erp-common/src/main/java/com/acme/erp/common/spi/i18n/NoopSolidI18nTranslator.java',
      'acme-erp-common/src/main/java/com/acme/erp/common/autoconfigure/I18nCommonAutoConfiguration.java',
    ]) {
      assert.equal(fs.existsSync(path.join(srvPruneI18n, retainedKernelRel)), true);
    }

    // 自研端：删除 ext-i18n 模块与单测，保留内核薄桥 locale.ts、LOCALE_STORAGE_KEY 与第 7 壳位
    const webPruneI18n = path.join(dirPruneI18n, 'acme-erp-admin-web');
    assert.equal(fs.existsSync(path.join(webPruneI18n, 'src', 'modules', 'ext-i18n')), false);
    assert.equal(fs.existsSync(path.join(webPruneI18n, 'tests', 'extensions', 'extI18nViews.spec.ts')), false);
    const webLocaleText = fs.readFileSync(path.join(webPruneI18n, 'src', 'utils', 'locale.ts'), 'utf8');
    assert.equal(webLocaleText.includes('modules/ext-i18n'), false);
    const webBrandText = fs.readFileSync(path.join(webPruneI18n, 'src', 'config', 'brand.ts'), 'utf8');
    assert.equal(webBrandText.includes("export const LOCALE_STORAGE_KEY = brandStorageKey('locale');"), true);
    const webSlotTypesText = fs.readFileSync(path.join(webPruneI18n, 'src', 'extensions', 'types.ts'), 'utf8');
    assert.equal(webSlotTypesText.includes("'login-header-right'"), true);
    assert.equal(webSlotTypesText.includes('modules/ext-i18n'), false);
    const webLoginText = fs.readFileSync(path.join(webPruneI18n, 'src', 'views', 'login', 'index.vue'), 'utf8');
    assert.equal(webLoginText.includes('login-header-right'), true);
    assert.equal(webLoginText.includes('modules/ext-i18n'), false);

    // VBen 端：删除 ext-i18n 模块，保留第 7 壳位、认证布局挂载与动态覆盖钩子且无静态引用
    const vbenPruneI18n = path.join(dirPruneI18n, 'acme-erp-admin-web-vben');
    assert.equal(fs.existsSync(path.join(vbenPruneI18n, 'apps', 'web-admin', 'src', 'modules', 'ext-i18n')), false);
    const vbenSlotTypesText = fs.readFileSync(
      path.join(vbenPruneI18n, 'apps', 'web-admin', 'src', 'extensions', 'types.ts'),
      'utf8',
    );
    assert.equal(vbenSlotTypesText.includes("'login-header-right'"), true);
    const vbenAuthLayoutText = fs.readFileSync(
      path.join(vbenPruneI18n, 'apps', 'web-admin', 'src', 'layouts', 'auth.vue'),
      'utf8',
    );
    assert.equal(vbenAuthLayoutText.includes('login-header-right'), true);
    assert.equal(vbenAuthLayoutText.includes('modules/ext-i18n'), false);
    const vbenOverlayText = fs.readFileSync(
      path.join(vbenPruneI18n, 'apps', 'web-admin', 'src', 'locales', 'extension-locales.ts'),
      'utf8',
    );
    assert.equal(vbenOverlayText.includes('registerDynamicMessageOverlay'), true);
    assert.equal(vbenOverlayText.includes('modules/ext-i18n'), false);

    for (const composeRel of [
      path.join('deploy', 'compose', '.env.example'),
      path.join('deploy', 'compose', 'compose.yaml'),
      path.join('deploy', 'compose', 'compose.cloud.yaml'),
      path.join('acme-erp-server', 'deploy', 'compose', '.env.example'),
      path.join('acme-erp-server', 'deploy', 'compose', 'compose.yaml'),
      path.join('acme-erp-server', 'deploy', 'compose', 'compose.cloud.yaml'),
    ]) {
      const composeText = fs.readFileSync(path.join(dirPruneI18n, composeRel), 'utf8');
      assert.equal(composeText.includes('EXT:I18N_COMPOSE'), false);
      assert.equal(composeText.includes('EXT_I18N'), false);
    }
    for (const rel of e2eI18nFixtures) {
      assert.equal(fs.existsSync(path.join(dirPruneI18n, rel)), false);
    }

    // 2. 组合 2：全裁（--extensions none）-> 四项共享资产归零且双端/网关 i18n 全净除，常驻薄桥与第 7 壳位健在
    assert.equal(resNone.exitCode, 0);
    assert.equal(resNone.report.guardReport.foundationIntegrityOk, true);
    assert.deepEqual(resNone.report.guardReport.residualHits, []);
    assert.deepEqual(
      [...resNone.report.stackProfile.prunedSharedAssets].sort(),
      ['barcode-qrcode', 'document', 'realtime', 'sms-mail', 'vben-markdown-sanitize'],
    );
    const srvNone = path.join(dirNone, 'acme-erp-server');
    assert.equal(fs.existsSync(path.join(srvNone, 'acme-erp-ext-i18n-runtime')), false);
    assert.equal(fs.existsSync(path.join(srvNone, 'acme-erp-ext-i18n')), false);
    assert.equal(
      fs
        .readFileSync(
          path.join(srvNone, 'acme-erp-cloud/acme-erp-cloud-gateway/src/main/resources/application.yml'),
          'utf8',
        )
        .includes('/public/ext/i18n/**'),
      false,
    );
    assert.equal(fs.existsSync(path.join(dirNone, 'acme-erp-admin-web', 'src', 'modules', 'ext-i18n')), false);
    assert.equal(
      fs
        .readFileSync(path.join(dirNone, 'acme-erp-admin-web', 'src', 'config', 'brand.ts'), 'utf8')
        .includes('LOCALE_STORAGE_KEY'),
      true,
    );
    assert.equal(
      fs.existsSync(path.join(dirNone, 'acme-erp-admin-web-vben', 'apps', 'web-admin', 'src', 'modules', 'ext-i18n')),
      false,
    );

    // 3. 组合 3：单留 i18n -> 完整保留双后端模块、类名/包名迁移、双网关路由、双端模块与 Compose 围栏
    assert.equal(resI18nOnly.exitCode, 0);
    assert.equal(resI18nOnly.report.guardReport.foundationIntegrityOk, true);
    assert.deepEqual(resI18nOnly.report.guardReport.residualHits, []);
    assert.deepEqual(
      [...resI18nOnly.report.stackProfile.prunedSharedAssets].sort(),
      ['barcode-qrcode', 'document', 'realtime', 'sms-mail', 'vben-markdown-sanitize'],
    );

    const srvI18nOnly = path.join(dirI18nOnly, 'acme-erp-server');
    assert.equal(fs.existsSync(path.join(srvI18nOnly, 'acme-erp-ext-i18n-runtime')), true);
    assert.equal(fs.existsSync(path.join(srvI18nOnly, 'acme-erp-ext-i18n')), true);
    assert.equal(fs.existsSync(path.join(srvI18nOnly, 'acme-erp-ext-document')), false);
    assert.equal(
      fs.existsSync(
        path.join(
          srvI18nOnly,
          'acme-erp-ext-i18n-runtime/src/main/java/com/acme/erp/ext/i18n/runtime/properties/AcmeErpExtI18nProperties.java',
        ),
      ),
      true,
    );
    assert.equal(
      fs.existsSync(
        path.join(
          srvI18nOnly,
          'acme-erp-ext-i18n-runtime/src/main/java/com/acme/erp/ext/i18n/runtime/descriptor/AcmeErpI18nExtensionDescriptor.java',
        ),
      ),
      true,
    );

    const i18nRuntimeFactories = fs.readFileSync(
      path.join(srvI18nOnly, 'acme-erp-ext-i18n-runtime/src/main/resources/META-INF/spring.factories'),
      'utf8',
    );
    assert.equal(
      i18nRuntimeFactories.includes('com.acme.erp.ext.i18n.runtime.env.ExtI18nEnvironmentPostProcessor'),
      true,
    );
    const i18nRuntimeAutoConfig = fs.readFileSync(
      path.join(
        srvI18nOnly,
        'acme-erp-ext-i18n-runtime/src/main/resources/META-INF/spring/org.springframework.boot.autoconfigure.AutoConfiguration.imports',
      ),
      'utf8',
    );
    assert.equal(
      i18nRuntimeAutoConfig.includes(
        'com.acme.erp.ext.i18n.runtime.autoconfigure.ExtI18nRuntimePreAutoConfiguration',
      ),
      true,
    );
    assert.equal(
      i18nRuntimeAutoConfig.includes('com.acme.erp.ext.i18n.runtime.autoconfigure.ExtI18nRuntimeAutoConfiguration'),
      true,
    );
    const i18nAutoConfig = fs.readFileSync(
      path.join(
        srvI18nOnly,
        'acme-erp-ext-i18n/src/main/resources/META-INF/spring/org.springframework.boot.autoconfigure.AutoConfiguration.imports',
      ),
      'utf8',
    );
    assert.equal(i18nAutoConfig.includes('com.acme.erp.ext.i18n.autoconfigure.ExtI18nAutoConfiguration'), true);

    for (const pomRel of [
      'acme-erp-bootstrap/pom.xml',
      'acme-erp-cloud/acme-erp-cloud-auth/pom.xml',
      'acme-erp-cloud/acme-erp-cloud-system/pom.xml',
    ]) {
      const pomText = fs.readFileSync(path.join(srvI18nOnly, pomRel), 'utf8');
      assert.equal(pomText.includes('acme-erp-ext-i18n-runtime'), true);
      assert.equal(pomText.includes('EXT:I18N_DEP'), true);
    }
    assert.equal(
      fs.readFileSync(path.join(srvI18nOnly, 'acme-erp-ext-i18n-runtime', 'pom.xml'), 'utf8').includes('ateng-boot-i18n'),
      true,
    );

    const i18nOnlyRoutes = JSON.parse(
      fs.readFileSync(path.join(srvI18nOnly, 'deploy', 'nacos', 'gateway-routes.json'), 'utf8'),
    );
    assert.equal(i18nOnlyRoutes.some(r => r.id === 'acme-erp-ext-i18n-public'), true);
    assert.equal(i18nOnlyRoutes.some(r => r.id === 'acme-erp-ext-i18n'), true);
    assert.equal(i18nOnlyRoutes.some(r => String(r.id).includes('ext-document')), false);

    const webI18nOnly = path.join(dirI18nOnly, 'acme-erp-admin-web');
    assert.equal(fs.existsSync(path.join(webI18nOnly, 'src', 'modules', 'ext-i18n')), true);
    assert.equal(fs.existsSync(path.join(webI18nOnly, 'tests', 'extensions', 'extI18nViews.spec.ts')), true);
    assert.equal(
      fs
        .readFileSync(path.join(webI18nOnly, 'src', 'config', 'brand.ts'), 'utf8')
        .includes("export const LOCALE_STORAGE_KEY = brandStorageKey('locale');"),
      true,
    );

    const vbenI18nOnly = path.join(dirI18nOnly, 'acme-erp-admin-web-vben');
    assert.equal(fs.existsSync(path.join(vbenI18nOnly, 'apps', 'web-admin', 'src', 'modules', 'ext-i18n')), true);
    const vbenRuntimeText = fs.readFileSync(
      path.join(
        vbenI18nOnly,
        'apps',
        'web-admin',
        'src',
        'modules',
        'ext-i18n',
        'composables',
        'use-i18n-runtime.ts',
      ),
      'utf8',
    );
    assert.equal(vbenRuntimeText.includes("'acme-erp-vben-i18n-bundle:'"), true);
    assert.equal(vbenRuntimeText.includes("'acme-erp-vben-i18n-user-locale'"), true);
    assert.equal(vbenRuntimeText.includes('solid-vben-'), false);

    for (const envPath of [
      path.join(dirI18nOnly, 'deploy', 'compose', '.env.example'),
      path.join(srvI18nOnly, 'deploy', 'compose', '.env.example'),
    ]) {
      const envText = fs.readFileSync(envPath, 'utf8');
      assert.match(envText, /^ACME_ERP_EXT_I18N_ENABLED=true$/m);
      assert.equal(envText.includes('EXT_DOCUMENT'), false);
    }

    for (const monoComposeRel of [
      path.join('deploy', 'compose', 'compose.yaml'),
      path.join('acme-erp-server', 'deploy', 'compose', 'compose.yaml'),
    ]) {
      const text = fs.readFileSync(path.join(dirI18nOnly, monoComposeRel), 'utf8');
      assert.equal((text.match(/# === EXT:I18N_COMPOSE:START ===/g) || []).length, 1);
      assert.equal(text.includes('ACME_ERP_EXT_I18N_ENABLED: ${ACME_ERP_EXT_I18N_ENABLED:-false}'), true);
    }
    for (const cloudComposeRel of [
      path.join('deploy', 'compose', 'compose.cloud.yaml'),
      path.join('acme-erp-server', 'deploy', 'compose', 'compose.cloud.yaml'),
    ]) {
      const text = fs.readFileSync(path.join(dirI18nOnly, cloudComposeRel), 'utf8');
      assert.equal((text.match(/# === EXT:I18N_COMPOSE:START ===/g) || []).length, 2);
      assert.equal(
        (text.match(/ACME_ERP_EXT_I18N_ENABLED: \$\{ACME_ERP_EXT_I18N_ENABLED:-false\}/g) || []).length,
        2,
      );
      const gwBlock = text.match(/\n  gateway:[\s\S]*?\n(?:  admin-web:|volumes:)/);
      assert.ok(gwBlock, `${cloudComposeRel} 应包含 gateway 服务片段`);
      assert.equal(gwBlock[0].includes('EXT:I18N_COMPOSE'), false);
      assert.equal(gwBlock[0].includes('EXT_I18N_ENABLED'), false);
    }
    for (const rel of e2eI18nFixtures) {
      assert.equal(fs.existsSync(path.join(dirI18nOnly, rel)), true);
    }

    // 4. 组合 4：--mode brand --extensions i18n -> 保留全部源码，仅启用 i18n，保持其余扩展默认关闭
    assert.equal(resBrandI18n.exitCode, 0);
    assert.equal(resBrandI18n.report.guardReport.foundationIntegrityOk, true);
    assert.deepEqual(resBrandI18n.report.guardReport.residualHits, []);

    const brandI18nSrv = path.join(dirBrandI18n, 'ateng-solid-server');
    assert.equal(fs.existsSync(path.join(brandI18nSrv, 'ateng-solid-ext-i18n-runtime')), true);
    assert.equal(fs.existsSync(path.join(brandI18nSrv, 'ateng-solid-ext-i18n')), true);
    for (const i18nYmlRel of [
      'ateng-solid-bootstrap/src/main/resources/application.yml',
      'ateng-solid-cloud/ateng-solid-cloud-auth/src/main/resources/application.yml',
      'ateng-solid-cloud/ateng-solid-cloud-system/src/main/resources/application.yml',
    ]) {
      const ymlText = fs.readFileSync(path.join(brandI18nSrv, i18nYmlRel), 'utf8');
      assert.match(ymlText, /i18n:\s*\r?\n\s*enabled:\s*\$\{SOLID_EXT_I18N_ENABLED:true\}/);
      if (!i18nYmlRel.includes('cloud-auth')) {
        assert.match(ymlText, /document:\s*\r?\n\s*enabled:\s*\$\{SOLID_EXT_DOCUMENT_ENABLED:false\}/);
      }
    }
    for (const envPath of [
      path.join(dirBrandI18n, 'deploy', 'compose', '.env.example'),
      path.join(brandI18nSrv, 'deploy', 'compose', '.env.example'),
    ]) {
      const envText = fs.readFileSync(envPath, 'utf8');
      assert.match(envText, /^SOLID_EXT_I18N_ENABLED=true$/m);
      assert.match(envText, /^SOLID_EXT_DOCUMENT_ENABLED=false$/m);
    }
    for (const composeRel of [
      path.join('deploy', 'compose', 'compose.yaml'),
      path.join('deploy', 'compose', 'compose.cloud.yaml'),
      path.join('ateng-solid-server', 'deploy', 'compose', 'compose.yaml'),
      path.join('ateng-solid-server', 'deploy', 'compose', 'compose.cloud.yaml'),
    ]) {
      const composeText = fs.readFileSync(path.join(dirBrandI18n, composeRel), 'utf8');
      assert.equal(composeText.includes('EXT:I18N_COMPOSE'), true);
      assert.equal(composeText.includes('SOLID_EXT_I18N_ENABLED: ${SOLID_EXT_I18N_ENABLED:-false}'), true);
    }
  } finally {
    fs.rmSync(dirPruneI18n, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    fs.rmSync(dirNone, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    fs.rmSync(dirI18nOnly, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    fs.rmSync(dirBrandI18n, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  }
});

test('REAL-EXT-35: OFFICIAL_EXTENSIONS registers ai with shared document refcount, removePnpmCatalogDependencies cleans VBen catalog and Compose renders EXT:AI_COMPOSE across server and system only', () => {
  // 1. 校验 SHARED_FOUNDATION_ASSETS（含 document 与 vben-markdown-sanitize 共享底座引用计数）
  assert.deepEqual(
    SHARED_FOUNDATION_ASSETS.map(asset => asset.id),
    ['realtime', 'sms-mail', 'barcode-qrcode', 'document', 'vben-markdown-sanitize'],
  );
  const documentAsset = SHARED_FOUNDATION_ASSETS.find(asset => asset.id === 'document');
  assert.ok(documentAsset);
  assert.deepEqual(documentAsset.owners, ['ai', 'document']);

  // 2. ai × document 四态引用计数归零真值表
  const officialAllIds = OFFICIAL_EXTENSIONS.map(spec => spec.id);
  assert.equal(officialAllIds.includes('ai'), true);
  assert.equal(officialAllIds.includes('document'), true);
  assert.deepEqual(
    resolvePrunedSharedAssets(['notice', 'auth-otp', 'auth-mfa', 'ai', 'document'], SHARED_FOUNDATION_ASSETS, {
      allExtensionIds: officialAllIds,
    }),
    [],
  );
  assert.deepEqual(
    resolvePrunedSharedAssets(['notice', 'auth-otp', 'auth-mfa', 'ai'], SHARED_FOUNDATION_ASSETS, {
      allExtensionIds: officialAllIds,
    }),
    [],
  );
  assert.deepEqual(
    resolvePrunedSharedAssets(['notice', 'auth-otp', 'auth-mfa', 'document'], SHARED_FOUNDATION_ASSETS, {
      allExtensionIds: officialAllIds,
    }).map(a => a.id),
    ['vben-markdown-sanitize'],
  );
  assert.deepEqual(
    resolvePrunedSharedAssets(['notice', 'auth-otp', 'auth-mfa'], SHARED_FOUNDATION_ASSETS, {
      allExtensionIds: officialAllIds,
    }).map(a => a.id),
    ['document', 'vben-markdown-sanitize'],
  );

  // 3. ai 官方扩展声明式清单完整性校验
  const aiSpec = OFFICIAL_EXTENSIONS.find(spec => spec.id === 'ai');
  assert.ok(aiSpec);
  assert.deepEqual(aiSpec.requiresExtensions, []);
  assert.equal(aiSpec.requiresServer, true);
  assert.equal(aiSpec.skipProdFiles, false);
  assert.deepEqual(aiSpec.anchorsExclusionPaths, []);
  assert.deepEqual(aiSpec.anchorsExclusionMarkerIds, ['AI_DEP', 'AI_CFG', 'AI_COMPOSE', 'AI_PROXY', 'AI_CHUNK']);
  assert.equal(aiSpec.anchorsExclusionPatterns.length, 5);
  assert.deepEqual(aiSpec.runtimeToggleConfigKeys, ['ateng.solid.ext.ai.enabled']);
  assert.deepEqual(aiSpec.runtimeToggleEnvVars, ['SOLID_EXT_AI_ENABLED']);
  assert.deepEqual(aiSpec.server.mavenModules, ['ateng-solid-ext-ai']);
  assert.deepEqual(aiSpec.server.hostDependencies, [
    {
      pomRelPath: 'ateng-solid-bootstrap/pom.xml',
      artifactId: 'ateng-solid-ext-ai',
      markerId: 'AI_DEP',
    },
    {
      pomRelPath: 'ateng-solid-cloud/ateng-solid-cloud-system/pom.xml',
      artifactId: 'ateng-solid-ext-ai',
      markerId: 'AI_DEP',
    },
  ]);
  assert.deepEqual(aiSpec.server.extraPaths, [
    'ateng-solid-bootstrap/src/test/java/io/github/atengk/solid/ExtAiModelAndPromptIntegrationTest.java',
    'ateng-solid-bootstrap/src/test/java/io/github/atengk/solid/ExtAiKnowledgeBaseIntegrationTest.java',
    'ateng-solid-bootstrap/src/test/java/io/github/atengk/solid/ExtAiAssistantChatQuotaAuditIntegrationTest.java',
    'ateng-solid-cloud/ateng-solid-cloud-system/src/test/java/io/github/atengk/solid/cloud/system/CloudSystemExtAiDualModeIntegrationTest.java',
    'ateng-solid-cloud/ateng-solid-cloud-gateway/src/test/java/io/github/atengk/solid/cloud/gateway/CloudGatewayExtAiContractTest.java',
    'ateng-solid-cloud/ateng-solid-cloud-gateway/src/test/java/io/github/atengk/solid/cloud/gateway/CloudGatewayExtAiRouteIntegrationTest.java',
  ]);
  assert.deepEqual(aiSpec.server.classSuffixes, ['ExtAiProperties']);
  assert.equal(aiSpec.server.yamlMarkerBlocks.length, 8);
  assert.equal(aiSpec.server.javaMarkerBlocks.length, 1);
  assert.deepEqual(aiSpec.server.gatewayRouteIds, ['solid-ext-ai-stream', 'solid-ext-ai']);
  assert.deepEqual(aiSpec.server.gatewayExcludePaths, []);
  assert.deepEqual(aiSpec.server.securityExcludePaths, []);
  assert.deepEqual(aiSpec.adminWeb.moduleDirs, ['src/modules/ext-ai']);
  assert.deepEqual(aiSpec.adminWeb.extraPaths, ['tests/extensions/extAiViews.spec.ts']);
  assert.deepEqual(aiSpec.adminWeb.jsMarkerBlocks, [
    { fileRelPath: 'vite.config.ts', markerId: 'AI_PROXY' },
    { fileRelPath: 'vite.config.ts', markerId: 'AI_CHUNK' },
  ]);
  assert.deepEqual(aiSpec.adminWeb.nginxMarkerBlocks, [
    { fileRelPath: 'deploy/docker/default.conf.template', markerId: 'AI_PROXY' },
  ]);
  assert.deepEqual(aiSpec.adminWeb.packageDependencies, ['@atengk/ai-chat-vue']);
  assert.deepEqual(aiSpec.adminWeb.packageScripts, []);
  assert.deepEqual(aiSpec.adminWebVben.moduleDirs, ['apps/web-solid/src/modules/ext-ai']);
  assert.deepEqual(aiSpec.adminWebVben.extraPaths, []);
  assert.deepEqual(aiSpec.adminWebVben.jsMarkerBlocks, [
    { fileRelPath: 'apps/web-solid/vite.config.ts', markerId: 'AI_PROXY' },
  ]);
  assert.deepEqual(aiSpec.adminWebVben.nginxMarkerBlocks, [
    { fileRelPath: 'deploy/docker/default.conf.template', markerId: 'AI_PROXY' },
  ]);
  assert.deepEqual(aiSpec.adminWebVben.cspellWords, [
    'dashscope',
    'extai',
    'linkify',
    'milvus',
    'ollama',
    'rerank',
    'vllm',
  ]);
  assert.deepEqual(aiSpec.adminWebVben.packageDependencies, []);
  assert.deepEqual(aiSpec.adminWebVben.packageScripts, []);
  assert.deepEqual(aiSpec.e2e.extraPaths, [
    'e2e/src/mocks/openai-mock-server.ts',
    'e2e/src/clients/ext-ai-api-client.ts',
    'e2e/src/core/ext-ai-rules.ts',
    'e2e/src/pages/ext-ai-actions.ts',
    'e2e/tests/e2e/ext-ai.spec.ts',
    'e2e/tests/unit/ext-ai-rules.spec.ts',
  ]);
  assert.deepEqual(aiSpec.compose.markerIds, ['AI_COMPOSE']);
  assert.deepEqual(aiSpec.compose.envVars, ['SOLID_EXT_AI_ENABLED', 'SOLID_EXT_AI_VECTOR_MODE']);
  assert.deepEqual(aiSpec.compose.envDefaults, {
    SOLID_EXT_AI_VECTOR_MODE: 'db',
  });

  // 4. removePnpmCatalogDependencies 仅清理顶层 catalog: 区块，不误伤 overrides: 或其他条目
  const rawWsYaml = [
    'overrides:',
    "  'markdown-it': ^15.1.0",
    '  vue: catalog:',
    'catalog:',
    "  '@vue/shared': ^3.5.44",
    '  dompurify: ^3.5.1',
    '  markdown-it: ^15.1.0',
    '  pinia: ^4.0.2',
    'catalogs:',
    '  dev:',
    '    dompurify: ^3.5.1',
    '',
  ].join('\n');
  assert.equal(removePnpmCatalogDependencies(rawWsYaml, ['nonexistent']), rawWsYaml);
  const prunedWsYaml = removePnpmCatalogDependencies(rawWsYaml, ['markdown-it', 'dompurify']);
  assert.equal(prunedWsYaml.includes('\n  dompurify: ^3.5.1\n'), false);
  assert.equal(prunedWsYaml.includes('\n  markdown-it: ^15.1.0\n'), false);
  assert.equal(prunedWsYaml.includes("  'markdown-it': ^15.1.0"), true);
  assert.equal(prunedWsYaml.includes('    dompurify: ^3.5.1'), true);
  assert.equal(prunedWsYaml.includes("  '@vue/shared': ^3.5.44"), true);
  assert.equal(prunedWsYaml.includes('  pinia: ^4.0.2'), true);

  // 5. pruneFrontendExtensionAssets 双端沙箱验证（含 VBen apps/web-solid/package.json 与 pnpm-workspace.yaml）
  const tmpWebDir = makeTempDir('solid-ai-admin-web-prune-');
  const tmpVbenDir = makeTempDir('solid-ai-vben-prune-');
  try {
    writeFile(
      path.join(tmpWebDir, 'package.json'),
      JSON.stringify(
        {
          name: 'ateng-solid-admin-web',
          dependencies: {
            '@atengk/core': '^1.0.0',
            '@atengk/ai-chat-vue': 'file:.yalc/@atengk/ai-chat-vue',
          },
        },
        null,
        2,
      ) + '\n',
    );
    writeFile(path.join(tmpWebDir, 'src/modules/ext-ai/index.ts'), 'export default {};\n');
    writeFile(path.join(tmpWebDir, 'tests/extensions/extAiViews.spec.ts'), 'export {};\n');
    writeFile(
      path.join(tmpWebDir, 'vite.config.ts'),
      [
        'export default {',
        '  // === EXT:AI_PROXY:START ===',
        "  '/admin/ext/ai/chat/stream': {},",
        '  // === EXT:AI_PROXY:END ===',
        '  // === EXT:AI_CHUNK:START ===',
        "  chunk: '@atengk/ai-chat-vue',",
        '  // === EXT:AI_CHUNK:END ===',
        '};',
        '',
      ].join('\n'),
    );
    writeFile(
      path.join(tmpWebDir, 'deploy/docker/default.conf.template'),
      [
        'server {',
        '  # === EXT:AI_PROXY:START ===',
        '  location = /admin/ext/ai/chat/stream { proxy_pass ${API_UPSTREAM}; }',
        '  # === EXT:AI_PROXY:END ===',
        '  location / { try_files $uri /index.html; }',
        '}',
        '',
      ].join('\n'),
    );
    const webOps = new OpRecorder(tmpWebDir, false);
    pruneFrontendExtensionAssets(tmpWebDir, [aiSpec], 'adminWeb', webOps, []);
    assert.equal(fs.existsSync(path.join(tmpWebDir, 'src/modules/ext-ai')), false);
    assert.equal(fs.existsSync(path.join(tmpWebDir, 'tests/extensions/extAiViews.spec.ts')), false);
    const webVite = fs.readFileSync(path.join(tmpWebDir, 'vite.config.ts'), 'utf8');
    assert.equal(webVite.includes('EXT:AI_PROXY'), false);
    assert.equal(webVite.includes('EXT:AI_CHUNK'), false);
    assert.equal(
      fs.readFileSync(path.join(tmpWebDir, 'deploy/docker/default.conf.template'), 'utf8').includes('EXT:AI_PROXY'),
      false,
    );
    const webPkg = JSON.parse(fs.readFileSync(path.join(tmpWebDir, 'package.json'), 'utf8'));
    assert.equal(Object.hasOwn(webPkg.dependencies || {}, '@atengk/ai-chat-vue'), false);
    assert.equal(webPkg.dependencies['@atengk/core'], '^1.0.0');

    writeFile(path.join(tmpVbenDir, 'package.json'), JSON.stringify({ name: 'vben-root', dependencies: {} }, null, 2) + '\n');
    writeFile(
      path.join(tmpVbenDir, 'apps/web-solid/package.json'),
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
      ) + '\n',
    );
    writeFile(path.join(tmpVbenDir, 'pnpm-workspace.yaml'), rawWsYaml);
    writeFile(path.join(tmpVbenDir, 'apps/web-solid/src/modules/ext-ai/index.ts'), 'export default {};\n');
    writeFile(
      path.join(tmpVbenDir, 'apps/web-solid/vite.config.ts'),
      [
        'export default {',
        '  // === EXT:AI_PROXY:START ===',
        "  '/admin/ext/ai/chat/stream': {},",
        '  // === EXT:AI_PROXY:END ===',
        '};',
        '',
      ].join('\n'),
    );
    writeFile(
      path.join(tmpVbenDir, 'deploy/docker/default.conf.template'),
      [
        'server {',
        '  # === EXT:AI_PROXY:START ===',
        '  location = /admin/ext/ai/chat/stream { proxy_pass ${API_UPSTREAM}; }',
        '  # === EXT:AI_PROXY:END ===',
        '  location / { try_files $uri /index.html; }',
        '}',
        '',
      ].join('\n'),
    );
    const vbenMarkdownAsset = SHARED_FOUNDATION_ASSETS.find(asset => asset.id === 'vben-markdown-sanitize');
    assert.ok(vbenMarkdownAsset);
    const vbenOpsKeepShared = new OpRecorder(tmpVbenDir, false);
    pruneFrontendExtensionAssets(tmpVbenDir, [aiSpec], 'adminWebVben', vbenOpsKeepShared, []);
    assert.equal(fs.existsSync(path.join(tmpVbenDir, 'apps/web-solid/src/modules/ext-ai')), false);
    assert.equal(
      fs.readFileSync(path.join(tmpVbenDir, 'apps/web-solid/vite.config.ts'), 'utf8').includes('EXT:AI_PROXY'),
      false,
    );
    assert.equal(
      fs.readFileSync(path.join(tmpVbenDir, 'deploy/docker/default.conf.template'), 'utf8').includes('EXT:AI_PROXY'),
      false,
    );
    // 共享资产未归零时保留 markdown-it / dompurify，供 portal 扩展继续复用
    const vbenPkgKeepShared = JSON.parse(fs.readFileSync(path.join(tmpVbenDir, 'apps/web-solid/package.json'), 'utf8'));
    assert.equal(Object.hasOwn(vbenPkgKeepShared.dependencies || {}, 'dompurify'), true);
    assert.equal(Object.hasOwn(vbenPkgKeepShared.dependencies || {}, 'markdown-it'), true);

    // 共享资产引用归零时同步清理依赖与顶层 catalog
    const vbenOpsPruneShared = new OpRecorder(tmpVbenDir, false);
    pruneFrontendExtensionAssets(tmpVbenDir, [aiSpec], 'adminWebVben', vbenOpsPruneShared, [vbenMarkdownAsset]);
    const vbenPkg = JSON.parse(fs.readFileSync(path.join(tmpVbenDir, 'apps/web-solid/package.json'), 'utf8'));
    assert.equal(Object.hasOwn(vbenPkg.dependencies || {}, 'dompurify'), false);
    assert.equal(Object.hasOwn(vbenPkg.dependencies || {}, 'markdown-it'), false);
    assert.equal(vbenPkg.dependencies.vue, 'catalog:');
    const vbenWsYaml = fs.readFileSync(path.join(tmpVbenDir, 'pnpm-workspace.yaml'), 'utf8');
    assert.equal(vbenWsYaml.includes('\n  dompurify: ^3.5.1\n'), false);
    assert.equal(vbenWsYaml.includes('\n  markdown-it: ^15.1.0\n'), false);
    assert.equal(vbenWsYaml.includes('  pinia: ^4.0.2'), true);
  } finally {
    fs.rmSync(tmpWebDir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    fs.rmSync(tmpVbenDir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  }

  // 6. Compose YAML / Cloud YAML / Env 多态渲染校验（仅透传 server 与 system，零 Milvus 容器）
  const derive = (mode, extensions) => {
    const { valid, errors, config } = validateAndNormalizeInput({
      mode,
      topology: 'polyrepo',
      serverMode: 'both',
      adminWebVariant: 'both',
      extensions,
      projectSlug: 'acme-erp',
      javaPackage: mode === 'full' ? 'com.acme.erp' : '',
      brandShortName: 'Acme ERP',
      appTitle: '星辰后台',
    });
    assert.equal(valid, true, errors.join('; '));
    return deriveIdentity(config);
  };

  for (const [mode, ext, expectedPrefix] of [
    ['full', 'all', 'ACME_ERP'],
    ['full', 'ai', 'ACME_ERP'],
    ['brand', 'ai', 'SOLID'],
    ['brand', 'none', 'SOLID'],
  ]) {
    const id = derive(mode, ext);
    const monoYaml = renderRootComposeYaml(id);
    const cloudYaml = renderRootComposeCloudYaml(id);
    assert.equal((monoYaml.match(/# === EXT:AI_COMPOSE:START ===/g) || []).length, 1);
    assert.equal(
      monoYaml.includes(`${expectedPrefix}_EXT_AI_ENABLED: \${${expectedPrefix}_EXT_AI_ENABLED:-false}`),
      true,
    );
    assert.equal(
      monoYaml.includes(`${expectedPrefix}_EXT_AI_VECTOR_MODE: \${${expectedPrefix}_EXT_AI_VECTOR_MODE:-db}`),
      true,
    );
    assert.equal(/milvus/i.test(monoYaml), false);

    assert.equal((cloudYaml.match(/# === EXT:AI_COMPOSE:START ===/g) || []).length, 1);
    assert.equal(/milvus/i.test(cloudYaml), false);
    const systemSection = cloudYaml.match(/\n  system:[\s\S]*?\n  auth:/);
    const authSection = cloudYaml.match(/\n  auth:[\s\S]*?\n  gateway:/);
    const gatewaySection = cloudYaml.match(/\n  gateway:[\s\S]*?\n  admin-web:/);
    assert.ok(systemSection && authSection && gatewaySection, '缺少 Cloud 服务片段');
    assert.equal(systemSection[0].includes('EXT:AI_COMPOSE'), true);
    assert.equal(
      systemSection[0].includes(`${expectedPrefix}_EXT_AI_ENABLED: \${${expectedPrefix}_EXT_AI_ENABLED:-false}`),
      true,
    );
    assert.equal(
      systemSection[0].includes(`${expectedPrefix}_EXT_AI_VECTOR_MODE: \${${expectedPrefix}_EXT_AI_VECTOR_MODE:-db}`),
      true,
    );
    assert.equal(authSection[0].includes('EXT:AI_COMPOSE'), false);
    assert.equal(authSection[0].includes('EXT_AI_'), false);
    assert.equal(gatewaySection[0].includes('EXT:AI_COMPOSE'), false);
    assert.equal(gatewaySection[0].includes('EXT_AI_'), false);
  }

  for (const ext of ['document', 'none']) {
    const id = derive('full', ext);
    const monoYaml = renderRootComposeYaml(id);
    const cloudYaml = renderRootComposeCloudYaml(id);
    assert.equal(monoYaml.includes('EXT:AI_COMPOSE'), false);
    assert.equal(monoYaml.includes('EXT_AI_'), false);
    assert.equal(cloudYaml.includes('EXT:AI_COMPOSE'), false);
    assert.equal(cloudYaml.includes('EXT_AI_'), false);
  }

  const fullAllEnv = renderRootDeployEnvExample(derive('full', 'all'));
  assert.match(fullAllEnv, /^ACME_ERP_EXT_AI_ENABLED=true$/m);
  assert.match(fullAllEnv, /^ACME_ERP_EXT_AI_VECTOR_MODE=db$/m);
  assert.match(fullAllEnv, /^ACME_ERP_EXT_MEMBER_ENABLED=true$/m);
  assert.match(fullAllEnv, /^ACME_ERP_EXT_MEMBER_MOCK_LOGIN_ENABLED=false$/m);
  assert.match(fullAllEnv, /^ACME_ERP_EXT_MEMBER_ALLOW_MOCK_IN_PROD=false$/m);
  assert.match(fullAllEnv, /^ACME_ERP_EXT_MALL_ENABLED=true$/m);
  assert.match(fullAllEnv, /^ACME_ERP_EXT_MALL_MOCK_PAY_ENABLED=false$/m);
  assert.match(fullAllEnv, /^ACME_ERP_EXT_MALL_ALLOW_MOCK_IN_PROD=false$/m);

  const fullAiOnlyEnv = renderRootDeployEnvExample(derive('full', 'ai'));
  assert.match(fullAiOnlyEnv, /^ACME_ERP_EXT_AI_ENABLED=true$/m);
  assert.match(fullAiOnlyEnv, /^ACME_ERP_EXT_AI_VECTOR_MODE=db$/m);
  assert.equal(fullAiOnlyEnv.includes('EXT_DOCUMENT'), false);

  const fullDocOnlyEnv = renderRootDeployEnvExample(derive('full', 'document'));
  assert.equal(fullDocOnlyEnv.includes('EXT_AI'), false);

  const fullNoneEnv = renderRootDeployEnvExample(derive('full', 'none'));
  assert.equal(fullNoneEnv.includes('EXT_AI'), false);

  const brandAiEnv = renderRootDeployEnvExample(derive('brand', 'ai'));
  assert.match(brandAiEnv, /^SOLID_EXT_AI_ENABLED=true$/m);
  assert.match(brandAiEnv, /^SOLID_EXT_AI_VECTOR_MODE=db$/m);
  assert.match(brandAiEnv, /^SOLID_EXT_DOCUMENT_ENABLED=false$/m);

  const brandNoneEnv = renderRootDeployEnvExample(derive('brand', 'none'));
  assert.match(brandNoneEnv, /^SOLID_EXT_AI_ENABLED=false$/m);
  assert.match(brandNoneEnv, /^SOLID_EXT_AI_VECTOR_MODE=db$/m);
  assert.match(brandNoneEnv, /^SOLID_EXT_MEMBER_ENABLED=false$/m);
  assert.match(brandNoneEnv, /^SOLID_EXT_MEMBER_MOCK_LOGIN_ENABLED=false$/m);
  assert.match(brandNoneEnv, /^SOLID_EXT_MEMBER_ALLOW_MOCK_IN_PROD=false$/m);
  assert.match(brandNoneEnv, /^SOLID_EXT_MALL_ENABLED=false$/m);
  assert.match(brandNoneEnv, /^SOLID_EXT_MALL_MOCK_PAY_ENABLED=false$/m);
  assert.match(brandNoneEnv, /^SOLID_EXT_MALL_ALLOW_MOCK_IN_PROD=false$/m);
});

test('REAL-EXT-36: real workspace 4-way ai × document cross-pruning matrix verifies shared document refcount, VBen catalog cleanup, Compose fencing and brand mode', async () => {
  const realRoot = path.resolve(import.meta.dirname, '..', '..', '..');
  if (!fs.existsSync(path.join(realRoot, 'ateng-solid-server', 'ateng-solid-ext-ai'))) {
    return;
  }

  const dirAiOnly = makeTempDir('solid-real-ai-only-');
  const dirPruneAiKeepDoc = makeTempDir('solid-real-ai-pruned-keep-doc-');
  const dirNone = makeTempDir('solid-real-ai-none-');
  const dirBrandAi = makeTempDir('solid-real-ai-brand-');

  try {
    copyRealWorkspaceWithoutHeavyDirs(realRoot, dirAiOnly);
    copyRealWorkspaceWithoutHeavyDirs(realRoot, dirPruneAiKeepDoc);
    copyRealWorkspaceWithoutHeavyDirs(realRoot, dirNone);
    copyRealWorkspaceWithoutHeavyDirs(realRoot, dirBrandAi);

    const e2eAiFixtures = [
      'e2e/src/mocks/openai-mock-server.ts',
      'e2e/src/clients/ext-ai-api-client.ts',
      'e2e/src/core/ext-ai-rules.ts',
      'e2e/src/pages/ext-ai-actions.ts',
      'e2e/tests/e2e/ext-ai.spec.ts',
      'e2e/tests/unit/ext-ai-rules.spec.ts',
    ];
    for (const dir of [dirAiOnly, dirPruneAiKeepDoc, dirNone, dirBrandAi]) {
      for (const rel of e2eAiFixtures) {
        const abs = path.join(dir, rel);
        if (!fs.existsSync(abs)) {
          fs.mkdirSync(path.dirname(abs), { recursive: true });
          fs.writeFileSync(abs, '// ai e2e placeholder\n', 'utf8');
        }
      }
      const viewerAsset = path.join(dir, 'ateng-solid-admin-web', 'public', 'file-viewer', 'placeholder.js');
      if (!fs.existsSync(viewerAsset)) {
        fs.mkdirSync(path.dirname(viewerAsset), { recursive: true });
        fs.writeFileSync(viewerAsset, '// file-viewer placeholder\n', 'utf8');
      }
    }

    const prevCwd = process.cwd();
    let resAiOnly;
    let resPruneAiKeepDoc;
    let resNone;
    let resBrandAi;
    try {
      process.chdir(dirAiOnly);
      resAiOnly = await runCli(commonCliArgs(['--extensions', 'ai', '--keep-e2e', '--allow-prerelease']));
      process.chdir(dirPruneAiKeepDoc);
      resPruneAiKeepDoc = await runCli(
        commonCliArgs([
          '--extensions',
          'file,notice,openapi,auth-otp,job-local,auth-social,auth-mfa,open-platform,screen,message,task-center,audit-diff,sso-server,workflow,pay,document,i18n',
          '--keep-e2e',
          '--allow-prerelease',
        ]),
      );
      process.chdir(dirNone);
      resNone = await runCli(commonCliArgs(['--extensions', 'none', '--keep-e2e', '--allow-prerelease']));
      process.chdir(dirBrandAi);
      resBrandAi = await runCli([
        '--mode',
        'brand',
        '--slug',
        'acme-erp',
        '--brand',
        'Acme ERP',
        '--title',
        '星辰后台',
        '--server-mode',
        'both',
        '--admin-web',
        'both',
        '--extensions',
        'ai',
        '--allow-prerelease',
        '--force',
        '--no-verify',
        '--json',
      ]);
    } finally {
      process.chdir(prevCwd);
    }

    const aiTestRels = [
      'acme-erp-bootstrap/src/test/java/com/acme/erp/ExtAiModelAndPromptIntegrationTest.java',
      'acme-erp-bootstrap/src/test/java/com/acme/erp/ExtAiKnowledgeBaseIntegrationTest.java',
      'acme-erp-bootstrap/src/test/java/com/acme/erp/ExtAiAssistantChatQuotaAuditIntegrationTest.java',
      'acme-erp-cloud/acme-erp-cloud-system/src/test/java/com/acme/erp/cloud/system/CloudSystemExtAiDualModeIntegrationTest.java',
      'acme-erp-cloud/acme-erp-cloud-gateway/src/test/java/com/acme/erp/cloud/gateway/CloudGatewayExtAiContractTest.java',
      'acme-erp-cloud/acme-erp-cloud-gateway/src/test/java/com/acme/erp/cloud/gateway/CloudGatewayExtAiRouteIntegrationTest.java',
    ];
    const aiYamlRels = [
      'acme-erp-bootstrap/src/main/resources/application.yml',
      'acme-erp-bootstrap/src/main/resources/application-local.example.yml',
      'acme-erp-cloud/acme-erp-cloud-system/src/main/resources/application.yml',
      'acme-erp-cloud/acme-erp-cloud-system/src/main/resources/application-local.example.yml',
      'acme-erp-cloud/acme-erp-cloud-gateway/src/main/resources/application.yml',
      'acme-erp-cloud/application-cloud-local.example.yml',
      'deploy/nacos/acme-erp-cloud-system.yaml',
      'deploy/nacos/acme-erp-cloud-gateway.yaml',
    ];
    const sharedDocYamlRels = [
      'acme-erp-bootstrap/src/main/resources/application.yml',
      'acme-erp-bootstrap/src/main/resources/application-local.example.yml',
      'acme-erp-cloud/acme-erp-cloud-system/src/main/resources/application.yml',
      'acme-erp-cloud/acme-erp-cloud-system/src/main/resources/application-local.example.yml',
      'acme-erp-cloud/application-cloud-local.example.yml',
      'deploy/nacos/acme-erp-cloud-system.yaml',
    ];
    const aiCspellWords = ['dashscope', 'dompurify', 'extai', 'linkify', 'milvus', 'ollama', 'rerank', 'vllm'];

    // 1. 组合 1：裁 document 留 ai -> 共享 ateng-boot-document 与 DOCUMENT_SHARED_* 必须保留
    assert.equal(resAiOnly.exitCode, 0);
    assert.equal(resAiOnly.report.guardReport.foundationIntegrityOk, true);
    assert.deepEqual(resAiOnly.report.guardReport.residualHits, []);
    assert.deepEqual(
      [...resAiOnly.report.stackProfile.prunedSharedAssets].sort(),
      ['barcode-qrcode', 'realtime', 'sms-mail'],
    );

    const srvAiOnly = path.join(dirAiOnly, 'acme-erp-server');
    assert.equal(fs.existsSync(path.join(srvAiOnly, 'acme-erp-ext-ai')), true);
    assert.equal(fs.existsSync(path.join(srvAiOnly, 'acme-erp-ext-document')), false);
    assert.equal(
      fs.existsSync(
        path.join(
          srvAiOnly,
          'acme-erp-ext-ai/src/main/java/com/acme/erp/ext/ai/properties/AcmeErpExtAiProperties.java',
        ),
      ),
      true,
    );
    assert.equal(
      fs
        .readFileSync(
          path.join(
            srvAiOnly,
            'acme-erp-ext-ai/src/main/resources/META-INF/spring/org.springframework.boot.autoconfigure.AutoConfiguration.imports',
          ),
          'utf8',
        )
        .includes('com.acme.erp.ext.ai.autoconfigure.ExtAiAutoConfiguration'),
      true,
    );
    assert.equal(
      fs
        .readFileSync(path.join(srvAiOnly, 'acme-erp-ext-ai/src/main/resources/META-INF/spring.factories'), 'utf8')
        .includes('com.acme.erp.ext.ai.env.ExtAiEnvironmentPostProcessor'),
      true,
    );
    for (const pomRel of ['acme-erp-bootstrap/pom.xml', 'acme-erp-cloud/acme-erp-cloud-system/pom.xml']) {
      const pomText = fs.readFileSync(path.join(srvAiOnly, pomRel), 'utf8');
      assert.equal(pomText.includes('ateng-boot-document'), true);
      assert.equal(pomText.includes('EXT:DOCUMENT_SHARED_DEP'), true);
      assert.equal(pomText.includes('EXT:AI_DEP'), true);
      assert.equal(pomText.includes('EXT:DOCUMENT_DEP'), false);
    }
    for (const ymlRel of sharedDocYamlRels) {
      const ymlText = fs.readFileSync(path.join(srvAiOnly, ymlRel), 'utf8');
      assert.equal(ymlText.includes('EXT:DOCUMENT_SHARED_CFG'), true);
      assert.equal(ymlText.includes('EXT:DOCUMENT_CFG'), false);
    }
    const aiOnlyRoutes = JSON.parse(
      fs.readFileSync(path.join(srvAiOnly, 'deploy', 'nacos', 'gateway-routes.json'), 'utf8'),
    );
    assert.equal(aiOnlyRoutes.some(r => r.id === 'acme-erp-ext-ai-stream'), true);
    assert.equal(aiOnlyRoutes.some(r => r.id === 'acme-erp-ext-ai'), true);
    assert.equal(aiOnlyRoutes.some(r => String(r.id).includes('ext-document')), false);

    for (const spiRel of [
      'acme-erp-common/src/main/java/com/acme/erp/common/spi/ai/SolidAiService.java',
      'acme-erp-common/src/main/java/com/acme/erp/common/spi/ai/NoopSolidAiService.java',
      'acme-erp-common/src/main/java/com/acme/erp/common/autoconfigure/AiCommonAutoConfiguration.java',
    ]) {
      assert.equal(fs.existsSync(path.join(srvAiOnly, spiRel)), true);
    }

    const webAiOnly = path.join(dirAiOnly, 'acme-erp-admin-web');
    assert.equal(fs.existsSync(path.join(webAiOnly, 'src', 'modules', 'ext-ai')), true);
    assert.equal(fs.existsSync(path.join(webAiOnly, 'tests', 'extensions', 'extAiViews.spec.ts')), true);
    const webPkgAiOnly = JSON.parse(fs.readFileSync(path.join(webAiOnly, 'package.json'), 'utf8'));
    assert.equal(Object.hasOwn(webPkgAiOnly.dependencies || {}, '@atengk/ai-chat-vue'), true);
    const webViteAiOnly = fs.readFileSync(path.join(webAiOnly, 'vite.config.ts'), 'utf8');
    assert.equal(webViteAiOnly.includes('EXT:AI_PROXY'), true);
    assert.equal(webViteAiOnly.includes('EXT:AI_CHUNK'), true);
    assert.equal(
      fs.readFileSync(path.join(webAiOnly, 'deploy', 'docker', 'default.conf.template'), 'utf8').includes('EXT:AI_PROXY'),
      true,
    );

    const vbenAiOnly = path.join(dirAiOnly, 'acme-erp-admin-web-vben');
    assert.equal(fs.existsSync(path.join(vbenAiOnly, 'apps', 'web-admin', 'src', 'modules', 'ext-ai')), true);
    const vbenPkgAiOnly = JSON.parse(
      fs.readFileSync(path.join(vbenAiOnly, 'apps', 'web-admin', 'package.json'), 'utf8'),
    );
    assert.equal(Object.hasOwn(vbenPkgAiOnly.dependencies || {}, 'markdown-it'), true);
    assert.equal(Object.hasOwn(vbenPkgAiOnly.dependencies || {}, 'dompurify'), true);
    const vbenWsAiOnly = fs.readFileSync(path.join(vbenAiOnly, 'pnpm-workspace.yaml'), 'utf8');
    assert.match(vbenWsAiOnly, /^  markdown-it:/m);
    assert.match(vbenWsAiOnly, /^  dompurify:/m);
    const vbenCspellAiOnly = JSON.parse(fs.readFileSync(path.join(vbenAiOnly, 'cspell.json'), 'utf8'));
    for (const word of aiCspellWords) {
      assert.equal(vbenCspellAiOnly.words.includes(word), true);
    }

    for (const envPath of [
      path.join(dirAiOnly, 'deploy', 'compose', '.env.example'),
      path.join(srvAiOnly, 'deploy', 'compose', '.env.example'),
    ]) {
      const envText = fs.readFileSync(envPath, 'utf8');
      assert.match(envText, /^ACME_ERP_EXT_AI_ENABLED=true$/m);
      assert.match(envText, /^ACME_ERP_EXT_AI_VECTOR_MODE=db$/m);
      assert.equal(envText.includes('EXT_DOCUMENT'), false);
    }
    for (const monoComposeRel of [
      path.join('deploy', 'compose', 'compose.yaml'),
      path.join('acme-erp-server', 'deploy', 'compose', 'compose.yaml'),
    ]) {
      const text = fs.readFileSync(path.join(dirAiOnly, monoComposeRel), 'utf8');
      assert.equal((text.match(/# === EXT:AI_COMPOSE:START ===/g) || []).length, 1);
      assert.equal(text.includes('ACME_ERP_EXT_AI_ENABLED: ${ACME_ERP_EXT_AI_ENABLED:-false}'), true);
      assert.equal(text.includes('ACME_ERP_EXT_AI_VECTOR_MODE: ${ACME_ERP_EXT_AI_VECTOR_MODE:-db}'), true);
      assert.equal(text.includes('EXT:DOCUMENT_COMPOSE'), false);
      assert.equal(/milvus/i.test(text), false);
      assert.equal(/gotenberg/i.test(text), false);
    }
    for (const cloudComposeRel of [
      path.join('deploy', 'compose', 'compose.cloud.yaml'),
      path.join('acme-erp-server', 'deploy', 'compose', 'compose.cloud.yaml'),
    ]) {
      const text = fs.readFileSync(path.join(dirAiOnly, cloudComposeRel), 'utf8');
      assert.equal((text.match(/# === EXT:AI_COMPOSE:START ===/g) || []).length, 1);
      const sysBlock = text.match(/\n  system:[\s\S]*?\n  auth:/);
      const authBlock = text.match(/\n  auth:[\s\S]*?\n  gateway:/);
      const gwBlock = text.match(/\n  gateway:[\s\S]*?\n(?:  admin-web:|volumes:)/);
      assert.ok(sysBlock && authBlock && gwBlock, `${cloudComposeRel} 缺少 Cloud 服务片段`);
      assert.equal(sysBlock[0].includes('EXT:AI_COMPOSE'), true);
      assert.equal(authBlock[0].includes('EXT:AI_COMPOSE'), false);
      assert.equal(gwBlock[0].includes('EXT:AI_COMPOSE'), false);
      assert.equal(text.includes('EXT:DOCUMENT_COMPOSE'), false);
      assert.equal(/milvus/i.test(text), false);
      assert.equal(/gotenberg/i.test(text), false);
    }
    for (const rel of e2eAiFixtures) {
      assert.equal(fs.existsSync(path.join(dirAiOnly, rel)), true);
    }

    // 2. 组合 2：裁 ai 留 document -> 净除全部 AI 资产、保留共享 document 基础设施与常驻 AI SPI
    assert.equal(resPruneAiKeepDoc.exitCode, 0);
    assert.equal(resPruneAiKeepDoc.report.guardReport.foundationIntegrityOk, true);
    assert.deepEqual(resPruneAiKeepDoc.report.guardReport.residualHits, []);
    assert.deepEqual(resPruneAiKeepDoc.report.stackProfile.prunedSharedAssets, ['vben-markdown-sanitize']);

    const srvPruneAi = path.join(dirPruneAiKeepDoc, 'acme-erp-server');
    assert.equal(fs.existsSync(path.join(srvPruneAi, 'ateng-solid-ext-ai')), false);
    assert.equal(fs.existsSync(path.join(srvPruneAi, 'acme-erp-ext-ai')), false);
    assert.equal(fs.existsSync(path.join(srvPruneAi, 'acme-erp-ext-document')), true);
    for (const testRel of aiTestRels) {
      assert.equal(fs.existsSync(path.join(srvPruneAi, testRel)), false);
    }
    for (const pomRel of ['pom.xml', 'acme-erp-bootstrap/pom.xml', 'acme-erp-cloud/acme-erp-cloud-system/pom.xml']) {
      const pomText = fs.readFileSync(path.join(srvPruneAi, pomRel), 'utf8');
      assert.equal(pomText.includes('ext-ai'), false);
      assert.equal(pomText.includes('EXT:AI_DEP'), false);
      if (pomRel !== 'pom.xml') {
        assert.equal(pomText.includes('ateng-boot-document'), true);
        assert.equal(pomText.includes('EXT:DOCUMENT_SHARED_DEP'), true);
      }
    }
    for (const ymlRel of aiYamlRels) {
      const ymlText = fs.readFileSync(path.join(srvPruneAi, ymlRel), 'utf8');
      assert.equal(ymlText.includes('EXT:AI_CFG'), false);
      if (sharedDocYamlRels.includes(ymlRel)) {
        assert.equal(ymlText.includes('EXT:DOCUMENT_SHARED_CFG'), true);
      }
    }
    assert.equal(
      fs
        .readFileSync(
          path.join(
            srvPruneAi,
            'acme-erp-cloud/acme-erp-cloud-gateway/src/test/java/com/acme/erp/cloud/gateway/CloudConfigTemplatesContractTest.java',
          ),
          'utf8',
        )
        .includes('EXT:AI_CFG'),
      false,
    );
    const pruneAiRoutes = JSON.parse(
      fs.readFileSync(path.join(srvPruneAi, 'deploy', 'nacos', 'gateway-routes.json'), 'utf8'),
    );
    assert.equal(pruneAiRoutes.some(r => String(r.id).includes('ext-ai')), false);
    assert.equal(pruneAiRoutes.some(r => r.id === 'acme-erp-ext-document'), true);
    assert.equal(
      fs.existsSync(path.join(srvPruneAi, 'acme-erp-common/src/main/java/com/acme/erp/common/spi/ai/SolidAiService.java')),
      true,
    );

    const webPruneAi = path.join(dirPruneAiKeepDoc, 'acme-erp-admin-web');
    assert.equal(fs.existsSync(path.join(webPruneAi, 'src', 'modules', 'ext-ai')), false);
    assert.equal(fs.existsSync(path.join(webPruneAi, 'tests', 'extensions', 'extAiViews.spec.ts')), false);
    const webPkgPruneAi = JSON.parse(fs.readFileSync(path.join(webPruneAi, 'package.json'), 'utf8'));
    assert.equal(Object.hasOwn(webPkgPruneAi.dependencies || {}, '@atengk/ai-chat-vue'), false);
    const webVitePruneAi = fs.readFileSync(path.join(webPruneAi, 'vite.config.ts'), 'utf8');
    assert.equal(webVitePruneAi.includes('EXT:AI_PROXY'), false);
    assert.equal(webVitePruneAi.includes('EXT:AI_CHUNK'), false);
    assert.equal(
      fs.readFileSync(path.join(webPruneAi, 'deploy', 'docker', 'default.conf.template'), 'utf8').includes('EXT:AI_PROXY'),
      false,
    );

    const vbenPruneAi = path.join(dirPruneAiKeepDoc, 'acme-erp-admin-web-vben');
    assert.equal(fs.existsSync(path.join(vbenPruneAi, 'apps', 'web-admin', 'src', 'modules', 'ext-ai')), false);
    assert.equal(
      fs.readFileSync(path.join(vbenPruneAi, 'apps', 'web-admin', 'vite.config.ts'), 'utf8').includes('EXT:AI_PROXY'),
      false,
    );
    assert.equal(
      fs.readFileSync(path.join(vbenPruneAi, 'deploy', 'docker', 'default.conf.template'), 'utf8').includes('EXT:AI_PROXY'),
      false,
    );
    const vbenPkgPruneAi = JSON.parse(
      fs.readFileSync(path.join(vbenPruneAi, 'apps', 'web-admin', 'package.json'), 'utf8'),
    );
    assert.equal(Object.hasOwn(vbenPkgPruneAi.dependencies || {}, 'markdown-it'), false);
    assert.equal(Object.hasOwn(vbenPkgPruneAi.dependencies || {}, 'dompurify'), false);
    const vbenWsPruneAi = fs.readFileSync(path.join(vbenPruneAi, 'pnpm-workspace.yaml'), 'utf8');
    assert.equal(/^  markdown-it:/m.test(vbenWsPruneAi), false);
    assert.equal(/^  dompurify:/m.test(vbenWsPruneAi), false);
    const vbenCspellPruneAi = JSON.parse(fs.readFileSync(path.join(vbenPruneAi, 'cspell.json'), 'utf8'));
    for (const word of aiCspellWords) {
      assert.equal(vbenCspellPruneAi.words.includes(word), false);
    }

    for (const composeRel of [
      path.join('deploy', 'compose', '.env.example'),
      path.join('deploy', 'compose', 'compose.yaml'),
      path.join('deploy', 'compose', 'compose.cloud.yaml'),
      path.join('acme-erp-server', 'deploy', 'compose', '.env.example'),
      path.join('acme-erp-server', 'deploy', 'compose', 'compose.yaml'),
      path.join('acme-erp-server', 'deploy', 'compose', 'compose.cloud.yaml'),
    ]) {
      const composeText = fs.readFileSync(path.join(dirPruneAiKeepDoc, composeRel), 'utf8');
      assert.equal(composeText.includes('EXT:AI_COMPOSE'), false);
      assert.equal(composeText.includes('EXT_AI_'), false);
    }
    for (const rel of e2eAiFixtures) {
      assert.equal(fs.existsSync(path.join(dirPruneAiKeepDoc, rel)), false);
    }

    // 3. 组合 3：双裁 ai 与 document（--extensions none）-> 共享 document 引用计数归零净除
    assert.equal(resNone.exitCode, 0);
    assert.equal(resNone.report.guardReport.foundationIntegrityOk, true);
    assert.deepEqual(resNone.report.guardReport.residualHits, []);
    assert.deepEqual(
      [...resNone.report.stackProfile.prunedSharedAssets].sort(),
      ['barcode-qrcode', 'document', 'realtime', 'sms-mail', 'vben-markdown-sanitize'],
    );
    const srvNone = path.join(dirNone, 'acme-erp-server');
    assert.equal(fs.existsSync(path.join(srvNone, 'acme-erp-ext-ai')), false);
    assert.equal(fs.existsSync(path.join(srvNone, 'acme-erp-ext-document')), false);
    for (const pomRel of ['acme-erp-bootstrap/pom.xml', 'acme-erp-cloud/acme-erp-cloud-system/pom.xml']) {
      const pomText = fs.readFileSync(path.join(srvNone, pomRel), 'utf8');
      assert.equal(pomText.includes('ateng-boot-document'), false);
      assert.equal(pomText.includes('EXT:DOCUMENT_SHARED_DEP'), false);
    }
    for (const ymlRel of sharedDocYamlRels) {
      assert.equal(fs.readFileSync(path.join(srvNone, ymlRel), 'utf8').includes('EXT:DOCUMENT_SHARED_CFG'), false);
    }
    for (const composeRel of [
      path.join('deploy', 'compose', '.env.example'),
      path.join('deploy', 'compose', 'compose.yaml'),
      path.join('deploy', 'compose', 'compose.cloud.yaml'),
      path.join('acme-erp-server', 'deploy', 'compose', '.env.example'),
      path.join('acme-erp-server', 'deploy', 'compose', 'compose.yaml'),
      path.join('acme-erp-server', 'deploy', 'compose', 'compose.cloud.yaml'),
    ]) {
      const composeText = fs.readFileSync(path.join(dirNone, composeRel), 'utf8');
      assert.equal(composeText.includes('EXT:AI_COMPOSE'), false);
      assert.equal(composeText.includes('EXT:DOCUMENT_COMPOSE'), false);
    }
    for (const spiRel of [
      'acme-erp-common/src/main/java/com/acme/erp/common/spi/ai/SolidAiService.java',
      'acme-erp-common/src/main/java/com/acme/erp/common/spi/ai/NoopSolidAiService.java',
      'acme-erp-common/src/main/java/com/acme/erp/common/autoconfigure/AiCommonAutoConfiguration.java',
    ]) {
      assert.equal(fs.existsSync(path.join(srvNone, spiRel)), true);
    }
    const vbenNoneWs = fs.readFileSync(path.join(dirNone, 'acme-erp-admin-web-vben', 'pnpm-workspace.yaml'), 'utf8');
    assert.equal(/^  markdown-it:/m.test(vbenNoneWs), false);
    assert.equal(/^  dompurify:/m.test(vbenNoneWs), false);

    // 4. 组合 4：--mode brand --extensions ai -> 保留全部源码，仅启用 ai 且维持 vector-store.mode=db 与 document 关闭
    assert.equal(resBrandAi.exitCode, 0);
    assert.equal(resBrandAi.report.guardReport.foundationIntegrityOk, true);
    assert.deepEqual(resBrandAi.report.guardReport.residualHits, []);

    const brandAiSrv = path.join(dirBrandAi, 'ateng-solid-server');
    assert.equal(fs.existsSync(path.join(brandAiSrv, 'ateng-solid-ext-ai')), true);
    assert.equal(fs.existsSync(path.join(brandAiSrv, 'ateng-solid-ext-document')), true);
    for (const aiYmlRel of [
      'ateng-solid-bootstrap/src/main/resources/application.yml',
      'ateng-solid-cloud/ateng-solid-cloud-system/src/main/resources/application.yml',
      'deploy/nacos/ateng-solid-cloud-system.yaml',
    ]) {
      const ymlText = fs.readFileSync(path.join(brandAiSrv, aiYmlRel), 'utf8');
      assert.match(ymlText, /ai:\s*\r?\n\s*enabled:\s*\$\{SOLID_EXT_AI_ENABLED:true\}/);
      assert.match(ymlText, /vector-store:\s*\r?\n\s*mode:\s*\$\{SOLID_EXT_AI_VECTOR_MODE:db\}/);
      assert.match(ymlText, /document:\s*\r?\n\s*enabled:\s*\$\{SOLID_EXT_DOCUMENT_ENABLED:false\}/);
    }
    for (const envPath of [
      path.join(dirBrandAi, 'deploy', 'compose', '.env.example'),
      path.join(brandAiSrv, 'deploy', 'compose', '.env.example'),
    ]) {
      const envText = fs.readFileSync(envPath, 'utf8');
      assert.match(envText, /^SOLID_EXT_AI_ENABLED=true$/m);
      assert.match(envText, /^SOLID_EXT_AI_VECTOR_MODE=db$/m);
      assert.match(envText, /^SOLID_EXT_DOCUMENT_ENABLED=false$/m);
    }
    for (const composeRel of [
      path.join('deploy', 'compose', 'compose.yaml'),
      path.join('deploy', 'compose', 'compose.cloud.yaml'),
      path.join('ateng-solid-server', 'deploy', 'compose', 'compose.yaml'),
      path.join('ateng-solid-server', 'deploy', 'compose', 'compose.cloud.yaml'),
    ]) {
      const composeText = fs.readFileSync(path.join(dirBrandAi, composeRel), 'utf8');
      assert.equal(composeText.includes('EXT:AI_COMPOSE'), true);
      assert.equal(composeText.includes('SOLID_EXT_AI_ENABLED: ${SOLID_EXT_AI_ENABLED:-false}'), true);
      assert.equal(composeText.includes('SOLID_EXT_AI_VECTOR_MODE: ${SOLID_EXT_AI_VECTOR_MODE:-db}'), true);
      if (composeRel.endsWith('compose.cloud.yaml')) {
        const authBlock = composeText.match(/\n  auth:[\s\S]*?\n  gateway:/);
        const gwBlock = composeText.match(/\n  gateway:[\s\S]*?\n(?:  admin-web:|volumes:)/);
        assert.ok(authBlock && gwBlock);
        assert.equal(authBlock[0].includes('EXT:AI_COMPOSE'), false);
        assert.equal(gwBlock[0].includes('EXT:AI_COMPOSE'), false);
      }
    }
  } finally {
    fs.rmSync(dirAiOnly, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    fs.rmSync(dirPruneAiKeepDoc, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    fs.rmSync(dirNone, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    fs.rmSync(dirBrandAi, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  }
});

test('REAL-EXT-37: SHARED_FOUNDATION_ASSETS upgrades sms-mail to 3-way refcount, registers member manifest, and renders EXT:MEMBER_COMPOSE across server, system and auth only', () => {
  // 1. 校验 SHARED_FOUNDATION_ASSETS（含三方 owners 的 sms-mail 资产与第 5 项 vben-markdown-sanitize）
  assert.deepEqual(
    SHARED_FOUNDATION_ASSETS.map(asset => asset.id),
    ['realtime', 'sms-mail', 'barcode-qrcode', 'document', 'vben-markdown-sanitize'],
  );
  const smsMailAsset = SHARED_FOUNDATION_ASSETS.find(asset => asset.id === 'sms-mail');
  assert.ok(smsMailAsset);
  assert.deepEqual(smsMailAsset.owners, ['auth-otp', 'message', 'member']);

  // 2. auth-otp × message × member 三方 8 态引用计数归零真值表
  const officialAllIds = OFFICIAL_EXTENSIONS.map(spec => spec.id);
  assert.equal(officialAllIds.includes('auth-otp'), true);
  assert.equal(officialAllIds.includes('message'), true);
  assert.equal(officialAllIds.includes('member'), true);
  const baseKeep = ['notice', 'auth-mfa', 'document', 'ai'];
  for (const combo of [
    ['auth-otp', 'message', 'member'],
    ['auth-otp', 'message'],
    ['auth-otp', 'member'],
    ['message', 'member'],
    ['auth-otp'],
    ['message'],
    ['member'],
  ]) {
    assert.deepEqual(
      resolvePrunedSharedAssets([...baseKeep, ...combo], SHARED_FOUNDATION_ASSETS, {
        allExtensionIds: officialAllIds,
      }),
      [],
      `保留 ${combo.join(',')} 时严禁裁剪 sms-mail 共享底座`,
    );
  }
  assert.deepEqual(
    resolvePrunedSharedAssets(baseKeep, SHARED_FOUNDATION_ASSETS, {
      allExtensionIds: officialAllIds,
    }).map(a => a.id),
    ['sms-mail'],
  );

  // 3. member 官方扩展声明式清单完整性校验
  const memberSpec = OFFICIAL_EXTENSIONS.find(spec => spec.id === 'member');
  assert.ok(memberSpec);
  assert.deepEqual(memberSpec.requiresExtensions, []);
  assert.equal(memberSpec.requiresServer, true);
  assert.equal(memberSpec.skipProdFiles, false);
  assert.deepEqual(memberSpec.anchorsExclusionPaths, []);
  assert.deepEqual(memberSpec.anchorsExclusionMarkerIds, ['MEMBER_DEP', 'MEMBER_CFG', 'MEMBER_COMPOSE']);
  assert.equal(memberSpec.anchorsExclusionPatterns.length, 4);
  assert.deepEqual(memberSpec.runtimeToggleConfigKeys, ['ateng.solid.ext.member.enabled']);
  assert.deepEqual(memberSpec.runtimeToggleEnvVars, ['SOLID_EXT_MEMBER_ENABLED']);
  assert.deepEqual(memberSpec.server.mavenModules, [
    'ateng-solid-ext-member-api',
    'ateng-solid-ext-member-auth',
    'ateng-solid-ext-member-storage',
  ]);
  assert.deepEqual(memberSpec.server.hostDependencies, [
    {
      pomRelPath: 'ateng-solid-bootstrap/pom.xml',
      artifactId: 'ateng-solid-ext-member-api',
      markerId: 'MEMBER_DEP',
    },
    {
      pomRelPath: 'ateng-solid-bootstrap/pom.xml',
      artifactId: 'ateng-solid-ext-member-auth',
      markerId: 'MEMBER_DEP',
    },
    {
      pomRelPath: 'ateng-solid-bootstrap/pom.xml',
      artifactId: 'ateng-solid-ext-member-storage',
      markerId: 'MEMBER_DEP',
    },
    {
      pomRelPath: 'ateng-solid-cloud/ateng-solid-cloud-auth/pom.xml',
      artifactId: 'ateng-solid-ext-member-auth',
      markerId: 'MEMBER_DEP',
    },
    {
      pomRelPath: 'ateng-solid-cloud/ateng-solid-cloud-system/pom.xml',
      artifactId: 'ateng-solid-ext-member-storage',
      markerId: 'MEMBER_DEP',
    },
  ]);
  assert.deepEqual(memberSpec.server.extraPaths, [
    'ateng-solid-cloud/ateng-solid-cloud-auth/src/main/java/io/github/atengk/solid/cloud/auth/config/ExtMemberDubboReferenceConfiguration.java',
    'ateng-solid-cloud/ateng-solid-cloud-system/src/main/java/io/github/atengk/solid/cloud/system/facade/RemoteMemberAuthDubboFacade.java',
    'ateng-solid-cloud/ateng-solid-cloud-system/src/main/java/io/github/atengk/solid/cloud/system/facade/RemoteMemberDubboFacade.java',
    'ateng-solid-bootstrap/src/test/java/io/github/atengk/solid/ExtMemberMonolithIntegrationTest.java',
    'ateng-solid-cloud/ateng-solid-cloud-auth/src/test/java/io/github/atengk/solid/cloud/auth/CloudAuthExtMemberIntegrationTest.java',
    'ateng-solid-cloud/ateng-solid-cloud-system/src/test/java/io/github/atengk/solid/cloud/system/RemoteMemberDubboFacadesTest.java',
    'ateng-solid-cloud/ateng-solid-cloud-gateway/src/test/java/io/github/atengk/solid/cloud/gateway/CloudGatewayExtMemberContractTest.java',
    'ateng-solid-cloud/ateng-solid-cloud-gateway/src/test/java/io/github/atengk/solid/cloud/gateway/CloudGatewayExtMemberRouteIntegrationTest.java',
  ]);
  assert.deepEqual(memberSpec.server.classSuffixes, ['ExtMemberProperties']);
  assert.equal(memberSpec.server.yamlMarkerBlocks.length, 11);
  assert.equal(memberSpec.server.javaMarkerBlocks.length, 3);
  assert.deepEqual(memberSpec.server.gatewayRouteIds, [
    'solid-ext-member-app-auth',
    'solid-ext-member-app',
    'solid-ext-member-admin',
  ]);
  assert.deepEqual(memberSpec.server.gatewayExcludePaths, [
    '/app/auth/boot-config',
    '/app/auth/tenants',
    '/app/auth/wx-mp/login',
    '/app/auth/wx-app/login',
    '/app/auth/apple/login',
    '/app/auth/sms/send',
    '/app/auth/sms/login',
    '/app/auth/mock/login',
    '/app/auth/app-version/check',
  ]);
  assert.deepEqual(memberSpec.server.securityExcludePaths, [
    '/app/auth/boot-config',
    '/app/auth/tenants',
    '/app/auth/wx-mp/login',
    '/app/auth/wx-app/login',
    '/app/auth/apple/login',
    '/app/auth/sms/send',
    '/app/auth/sms/login',
    '/app/auth/mock/login',
    '/app/auth/app-version/check',
    '/app/auth/logout',
  ]);
  assert.deepEqual(memberSpec.adminWeb.moduleDirs, ['src/modules/ext-member']);
  assert.deepEqual(memberSpec.adminWeb.extraPaths, ['tests/extensions/extMemberViews.spec.ts']);
  assert.deepEqual(memberSpec.adminWebVben.moduleDirs, ['apps/web-solid/src/modules/ext-member']);
  assert.deepEqual(memberSpec.adminWebVben.extraPaths, []);
  assert.deepEqual(memberSpec.adminWebVben.cspellWords, []);
  assert.deepEqual(memberSpec.e2e.extraPaths, MEMBER_E2E_EXTRA_PATHS);
  const realRootForMember = path.resolve(import.meta.dirname, '..', '..', '..');
  for (const rel of MEMBER_E2E_EXTRA_PATHS) {
    assert.equal(fs.existsSync(path.join(realRootForMember, rel)), true, `真实工作区缺少 member e2e 文件: ${rel}`);
  }
  assert.deepEqual(memberSpec.compose.markerIds, ['MEMBER_COMPOSE']);
  assert.deepEqual(memberSpec.compose.envVars, [
    'SOLID_EXT_MEMBER_ENABLED',
    'SOLID_EXT_MEMBER_MOCK_LOGIN_ENABLED',
    'SOLID_EXT_MEMBER_ALLOW_MOCK_IN_PROD',
  ]);
  assert.deepEqual(memberSpec.compose.envDefaults, {
    SOLID_EXT_MEMBER_MOCK_LOGIN_ENABLED: 'false',
    SOLID_EXT_MEMBER_ALLOW_MOCK_IN_PROD: 'false',
  });

  // 4. Compose YAML / Cloud YAML / Env 多态渲染校验（仅透传 server、system 与 auth，严禁入 gateway）
  const derive = (mode, extensions) => {
    const { valid, errors, config } = validateAndNormalizeInput({
      mode,
      topology: 'polyrepo',
      serverMode: 'both',
      adminWebVariant: 'both',
      extensions,
      projectSlug: 'acme-erp',
      javaPackage: mode === 'full' ? 'com.acme.erp' : '',
      brandShortName: 'Acme ERP',
      appTitle: '星辰后台',
    });
    assert.equal(valid, true, errors.join('; '));
    return deriveIdentity(config);
  };

  for (const [mode, ext, expectedPrefix] of [
    ['full', 'all', 'ACME_ERP'],
    ['full', 'member', 'ACME_ERP'],
    ['brand', 'member', 'SOLID'],
    ['brand', 'none', 'SOLID'],
  ]) {
    const id = derive(mode, ext);
    const monoYaml = renderRootComposeYaml(id);
    const cloudYaml = renderRootComposeCloudYaml(id);
    assert.equal((monoYaml.match(/# === EXT:MEMBER_COMPOSE:START ===/g) || []).length, 1);
    assert.equal(
      monoYaml.includes(`${expectedPrefix}_EXT_MEMBER_ENABLED: \${${expectedPrefix}_EXT_MEMBER_ENABLED:-false}`),
      true,
    );
    assert.equal(
      monoYaml.includes(
        `${expectedPrefix}_EXT_MEMBER_MOCK_LOGIN_ENABLED: \${${expectedPrefix}_EXT_MEMBER_MOCK_LOGIN_ENABLED:-false}`,
      ),
      true,
    );
    assert.equal(
      monoYaml.includes(
        `${expectedPrefix}_EXT_MEMBER_ALLOW_MOCK_IN_PROD: \${${expectedPrefix}_EXT_MEMBER_ALLOW_MOCK_IN_PROD:-false}`,
      ),
      true,
    );

    assert.equal((cloudYaml.match(/# === EXT:MEMBER_COMPOSE:START ===/g) || []).length, 2);
    const systemSection = cloudYaml.match(/\n  system:[\s\S]*?\n  auth:/);
    const authSection = cloudYaml.match(/\n  auth:[\s\S]*?\n  gateway:/);
    const gatewaySection = cloudYaml.match(/\n  gateway:[\s\S]*?\n  admin-web:/);
    assert.ok(systemSection && authSection && gatewaySection, '缺少 Cloud 服务片段');
    assert.equal(systemSection[0].includes('EXT:MEMBER_COMPOSE'), true);
    assert.equal(authSection[0].includes('EXT:MEMBER_COMPOSE'), true);
    assert.equal(gatewaySection[0].includes('EXT:MEMBER_COMPOSE'), false);
    assert.equal(gatewaySection[0].includes('EXT_MEMBER_'), false);
  }

  for (const ext of ['auth-otp', 'message', 'none']) {
    const id = derive('full', ext);
    const monoYaml = renderRootComposeYaml(id);
    const cloudYaml = renderRootComposeCloudYaml(id);
    assert.equal(monoYaml.includes('EXT:MEMBER_COMPOSE'), false);
    assert.equal(monoYaml.includes('EXT_MEMBER_'), false);
    assert.equal(cloudYaml.includes('EXT:MEMBER_COMPOSE'), false);
    assert.equal(cloudYaml.includes('EXT_MEMBER_'), false);
  }

  const fullAllEnv = renderRootDeployEnvExample(derive('full', 'all'));
  assert.match(fullAllEnv, /^ACME_ERP_EXT_MEMBER_ENABLED=true$/m);
  assert.match(fullAllEnv, /^ACME_ERP_EXT_MEMBER_MOCK_LOGIN_ENABLED=false$/m);
  assert.match(fullAllEnv, /^ACME_ERP_EXT_MEMBER_ALLOW_MOCK_IN_PROD=false$/m);
  assert.match(fullAllEnv, /^ACME_ERP_EXT_MALL_ENABLED=true$/m);
  assert.match(fullAllEnv, /^ACME_ERP_EXT_MALL_MOCK_PAY_ENABLED=false$/m);
  assert.match(fullAllEnv, /^ACME_ERP_EXT_MALL_ALLOW_MOCK_IN_PROD=false$/m);

  const fullMemberOnlyEnv = renderRootDeployEnvExample(derive('full', 'member'));
  assert.match(fullMemberOnlyEnv, /^ACME_ERP_EXT_MEMBER_ENABLED=true$/m);
  assert.match(fullMemberOnlyEnv, /^ACME_ERP_EXT_MEMBER_MOCK_LOGIN_ENABLED=false$/m);
  assert.match(fullMemberOnlyEnv, /^ACME_ERP_EXT_MEMBER_ALLOW_MOCK_IN_PROD=false$/m);
  assert.equal(fullMemberOnlyEnv.includes('EXT_AUTH_OTP'), false);
  assert.equal(fullMemberOnlyEnv.includes('EXT_MESSAGE'), false);
  assert.equal(fullMemberOnlyEnv.includes('EXT_MALL'), false);

  const brandMemberEnv = renderRootDeployEnvExample(derive('brand', 'member'));
  assert.match(brandMemberEnv, /^SOLID_EXT_MEMBER_ENABLED=true$/m);
  assert.match(brandMemberEnv, /^SOLID_EXT_MEMBER_MOCK_LOGIN_ENABLED=false$/m);
  assert.match(brandMemberEnv, /^SOLID_EXT_MEMBER_ALLOW_MOCK_IN_PROD=false$/m);

  const brandNoneEnv = renderRootDeployEnvExample(derive('brand', 'none'));
  assert.match(brandNoneEnv, /^SOLID_EXT_MEMBER_ENABLED=false$/m);
  assert.match(brandNoneEnv, /^SOLID_EXT_MEMBER_MOCK_LOGIN_ENABLED=false$/m);
  assert.match(brandNoneEnv, /^SOLID_EXT_MEMBER_ALLOW_MOCK_IN_PROD=false$/m);
  assert.match(brandNoneEnv, /^SOLID_EXT_MALL_ENABLED=false$/m);
  assert.match(brandNoneEnv, /^SOLID_EXT_MALL_MOCK_PAY_ENABLED=false$/m);
  assert.match(brandNoneEnv, /^SOLID_EXT_MALL_ALLOW_MOCK_IN_PROD=false$/m);
});

test('REAL-EXT-38: real workspace 4-way auth-otp × message × member cross-pruning matrix verifies sms-mail 3-way refcount, clean member removal and brand mode', async () => {
  const realRoot = path.resolve(import.meta.dirname, '..', '..', '..');
  if (!fs.existsSync(path.join(realRoot, 'ateng-solid-server', 'ateng-solid-ext-member-api'))) {
    return;
  }

  const dirMemberOnly = makeTempDir('solid-real-member-only-');
  const dirPruneMember = makeTempDir('solid-real-member-pruned-');
  const dirNone = makeTempDir('solid-real-member-none-');
  const dirBrandMember = makeTempDir('solid-real-member-brand-');

  try {
    copyRealWorkspaceWithoutHeavyDirs(realRoot, dirMemberOnly);
    copyRealWorkspaceWithoutHeavyDirs(realRoot, dirPruneMember);
    copyRealWorkspaceWithoutHeavyDirs(realRoot, dirNone);
    copyRealWorkspaceWithoutHeavyDirs(realRoot, dirBrandMember);

    const prevCwd = process.cwd();
    let resMemberOnly;
    let resPruneMember;
    let resNone;
    let resBrandMember;
    try {
      process.chdir(dirMemberOnly);
      resMemberOnly = await runCli(commonCliArgs(['--extensions', 'member', '--keep-e2e', '--allow-prerelease']));
      process.chdir(dirPruneMember);
      resPruneMember = await runCli(
        commonCliArgs([
          '--extensions',
          'file,notice,openapi,auth-otp,job-local,auth-social,auth-mfa,open-platform,screen,message,task-center,audit-diff,sso-server,workflow,pay,document,i18n,ai',
          '--keep-e2e',
          '--allow-prerelease',
        ]),
      );
      process.chdir(dirNone);
      resNone = await runCli(commonCliArgs(['--extensions', 'none', '--keep-e2e', '--allow-prerelease']));
      process.chdir(dirBrandMember);
      resBrandMember = await runCli([
        '--mode',
        'brand',
        '--slug',
        'acme-erp',
        '--brand',
        'Acme ERP',
        '--title',
        '星辰后台',
        '--server-mode',
        'both',
        '--admin-web',
        'both',
        '--extensions',
        'member',
        '--allow-prerelease',
        '--force',
        '--no-verify',
        '--json',
      ]);
    } finally {
      process.chdir(prevCwd);
    }

    const memberExtraPaths = [
      'acme-erp-cloud/acme-erp-cloud-auth/src/main/java/com/acme/erp/cloud/auth/config/ExtMemberDubboReferenceConfiguration.java',
      'acme-erp-cloud/acme-erp-cloud-system/src/main/java/com/acme/erp/cloud/system/facade/RemoteMemberAuthDubboFacade.java',
      'acme-erp-cloud/acme-erp-cloud-system/src/main/java/com/acme/erp/cloud/system/facade/RemoteMemberDubboFacade.java',
      'acme-erp-bootstrap/src/test/java/com/acme/erp/ExtMemberMonolithIntegrationTest.java',
      'acme-erp-cloud/acme-erp-cloud-auth/src/test/java/com/acme/erp/cloud/auth/CloudAuthExtMemberIntegrationTest.java',
      'acme-erp-cloud/acme-erp-cloud-system/src/test/java/com/acme/erp/cloud/system/RemoteMemberDubboFacadesTest.java',
      'acme-erp-cloud/acme-erp-cloud-gateway/src/test/java/com/acme/erp/cloud/gateway/CloudGatewayExtMemberContractTest.java',
      'acme-erp-cloud/acme-erp-cloud-gateway/src/test/java/com/acme/erp/cloud/gateway/CloudGatewayExtMemberRouteIntegrationTest.java',
    ];
    const memberYamlRels = [
      'acme-erp-bootstrap/src/main/resources/application.yml',
      'acme-erp-bootstrap/src/main/resources/application-local.example.yml',
      'acme-erp-cloud/acme-erp-cloud-auth/src/main/resources/application.yml',
      'acme-erp-cloud/acme-erp-cloud-auth/src/main/resources/application-local.example.yml',
      'acme-erp-cloud/acme-erp-cloud-system/src/main/resources/application.yml',
      'acme-erp-cloud/acme-erp-cloud-system/src/main/resources/application-local.example.yml',
      'acme-erp-cloud/acme-erp-cloud-gateway/src/main/resources/application.yml',
      'acme-erp-cloud/application-cloud-local.example.yml',
      'deploy/nacos/acme-erp-cloud-auth.yaml',
      'deploy/nacos/acme-erp-cloud-system.yaml',
      'deploy/nacos/acme-erp-cloud-gateway.yaml',
    ];
    const sharedSmsYamlRels = [
      'acme-erp-bootstrap/src/main/resources/application.yml',
      'acme-erp-bootstrap/src/main/resources/application-local.example.yml',
      'acme-erp-cloud/acme-erp-cloud-auth/src/main/resources/application.yml',
      'acme-erp-cloud/acme-erp-cloud-auth/src/main/resources/application-local.example.yml',
      'acme-erp-cloud/acme-erp-cloud-system/src/main/resources/application.yml',
      'acme-erp-cloud/acme-erp-cloud-system/src/main/resources/application-local.example.yml',
      'acme-erp-cloud/application-cloud-local.example.yml',
      'deploy/nacos/acme-erp-cloud-auth.yaml',
      'deploy/nacos/acme-erp-cloud-system.yaml',
    ];

    // 1. 组合 1：单留 member（裁剪 auth-otp、message 等其余扩展）-> sms-mail 引用计数未归零必须保留
    assert.equal(resMemberOnly.exitCode, 0);
    assert.equal(resMemberOnly.report.guardReport.foundationIntegrityOk, true);
    assert.deepEqual(resMemberOnly.report.guardReport.residualHits, []);
    assert.deepEqual(
      [...resMemberOnly.report.stackProfile.prunedSharedAssets].sort(),
      ['barcode-qrcode', 'document', 'realtime', 'vben-markdown-sanitize'],
    );

    const srvMemberOnly = path.join(dirMemberOnly, 'acme-erp-server');
    for (const modName of ['acme-erp-ext-member-api', 'acme-erp-ext-member-auth', 'acme-erp-ext-member-storage']) {
      assert.equal(fs.existsSync(path.join(srvMemberOnly, modName)), true);
    }
    assert.equal(fs.existsSync(path.join(srvMemberOnly, 'acme-erp-ext-auth-otp')), false);
    assert.equal(fs.existsSync(path.join(srvMemberOnly, 'acme-erp-ext-message')), false);
    assert.equal(
      fs.existsSync(
        path.join(
          srvMemberOnly,
          'acme-erp-ext-member-api/src/main/java/com/acme/erp/ext/member/api/properties/AcmeErpExtMemberProperties.java',
        ),
      ),
      true,
    );
    assert.equal(
      fs
        .readFileSync(
          path.join(srvMemberOnly, 'acme-erp-ext-member-api/src/main/resources/META-INF/spring.factories'),
          'utf8',
        )
        .includes('com.acme.erp.ext.member.api.env.ExtMemberEnvironmentPostProcessor'),
      true,
    );
    for (const pomRel of [
      'acme-erp-bootstrap/pom.xml',
      'acme-erp-cloud/acme-erp-cloud-auth/pom.xml',
      'acme-erp-cloud/acme-erp-cloud-system/pom.xml',
    ]) {
      const pomText = fs.readFileSync(path.join(srvMemberOnly, pomRel), 'utf8');
      assert.equal(pomText.includes('ateng-boot-sms'), true);
      assert.equal(pomText.includes('ateng-boot-mail'), true);
      assert.equal(pomText.includes('EXT:SMS_MAIL_SHARED_DEP'), true);
      assert.equal(pomText.includes('EXT:MEMBER_DEP'), true);
    }
    for (const ymlRel of sharedSmsYamlRels) {
      const ymlText = fs.readFileSync(path.join(srvMemberOnly, ymlRel), 'utf8');
      assert.equal(ymlText.includes('EXT:SMS_MAIL_SHARED_CFG'), true);
    }
    const memberOnlyRoutes = JSON.parse(
      fs.readFileSync(path.join(srvMemberOnly, 'deploy', 'nacos', 'gateway-routes.json'), 'utf8'),
    );
    for (const rid of ['acme-erp-ext-member-app-auth', 'acme-erp-ext-member-app', 'acme-erp-ext-member-admin']) {
      assert.equal(memberOnlyRoutes.some(r => r.id === rid), true);
    }
    assert.equal(
      fs.existsSync(path.join(dirMemberOnly, 'acme-erp-admin-web', 'src', 'modules', 'ext-member')),
      true,
    );
    assert.equal(
      fs.existsSync(path.join(dirMemberOnly, 'acme-erp-admin-web', 'tests', 'extensions', 'extMemberViews.spec.ts')),
      true,
    );
    assert.equal(
      fs.existsSync(
        path.join(dirMemberOnly, 'acme-erp-admin-web-vben', 'apps', 'web-admin', 'src', 'modules', 'ext-member'),
      ),
      true,
    );
    for (const envPath of [
      path.join(dirMemberOnly, 'deploy', 'compose', '.env.example'),
      path.join(srvMemberOnly, 'deploy', 'compose', '.env.example'),
    ]) {
      const envText = fs.readFileSync(envPath, 'utf8');
      assert.match(envText, /^ACME_ERP_EXT_MEMBER_ENABLED=true$/m);
      assert.match(envText, /^ACME_ERP_EXT_MEMBER_MOCK_LOGIN_ENABLED=false$/m);
      assert.match(envText, /^ACME_ERP_EXT_MEMBER_ALLOW_MOCK_IN_PROD=false$/m);
    }
    for (const cloudComposeRel of [
      path.join('deploy', 'compose', 'compose.cloud.yaml'),
      path.join('acme-erp-server', 'deploy', 'compose', 'compose.cloud.yaml'),
    ]) {
      const text = fs.readFileSync(path.join(dirMemberOnly, cloudComposeRel), 'utf8');
      assert.equal((text.match(/# === EXT:MEMBER_COMPOSE:START ===/g) || []).length, 2);
      const sysBlock = text.match(/\n  system:[\s\S]*?\n  auth:/);
      const authBlock = text.match(/\n  auth:[\s\S]*?\n  gateway:/);
      const gwBlock = text.match(/\n  gateway:[\s\S]*?\n(?:  admin-web:|volumes:)/);
      assert.ok(sysBlock && authBlock && gwBlock);
      assert.equal(sysBlock[0].includes('EXT:MEMBER_COMPOSE'), true);
      assert.equal(authBlock[0].includes('EXT:MEMBER_COMPOSE'), true);
      assert.equal(gwBlock[0].includes('EXT:MEMBER_COMPOSE'), false);
    }
    for (const rel of MEMBER_E2E_EXTRA_PATHS) {
      assert.equal(fs.existsSync(path.join(dirMemberOnly, rel)), true, `保留 member 时应保留 ${rel}`);
    }

    // 2. 组合 2：单裁 member（保留 auth-otp 与 message 等其余扩展）-> 全链路净除 member 且保留 sms-mail
    assert.equal(resPruneMember.exitCode, 0);
    assert.equal(resPruneMember.report.guardReport.foundationIntegrityOk, true);
    assert.deepEqual(resPruneMember.report.guardReport.residualHits, []);
    assert.deepEqual(resPruneMember.report.stackProfile.prunedSharedAssets, []);

    const srvPruneMember = path.join(dirPruneMember, 'acme-erp-server');
    for (const modName of [
      'ateng-solid-ext-member-api',
      'ateng-solid-ext-member-auth',
      'ateng-solid-ext-member-storage',
      'acme-erp-ext-member-api',
      'acme-erp-ext-member-auth',
      'acme-erp-ext-member-storage',
    ]) {
      assert.equal(fs.existsSync(path.join(srvPruneMember, modName)), false);
    }
    for (const rel of memberExtraPaths) {
      assert.equal(fs.existsSync(path.join(srvPruneMember, rel)), false);
    }
    for (const pomRel of [
      'pom.xml',
      'acme-erp-bootstrap/pom.xml',
      'acme-erp-cloud/acme-erp-cloud-auth/pom.xml',
      'acme-erp-cloud/acme-erp-cloud-system/pom.xml',
    ]) {
      const pomText = fs.readFileSync(path.join(srvPruneMember, pomRel), 'utf8');
      assert.equal(pomText.includes('ext-member'), false);
      assert.equal(pomText.includes('EXT:MEMBER_DEP'), false);
      if (pomRel !== 'pom.xml') {
        assert.equal(pomText.includes('ateng-boot-sms'), true);
        assert.equal(pomText.includes('EXT:SMS_MAIL_SHARED_DEP'), true);
      }
    }
    for (const ymlRel of memberYamlRels) {
      const ymlText = fs.readFileSync(path.join(srvPruneMember, ymlRel), 'utf8');
      assert.equal(ymlText.includes('EXT:MEMBER_CFG'), false);
    }
    for (const gwTestRel of [
      'acme-erp-cloud/acme-erp-cloud-gateway/src/test/java/com/acme/erp/cloud/gateway/CloudConfigTemplatesContractTest.java',
      'acme-erp-cloud/acme-erp-cloud-gateway/src/test/java/com/acme/erp/cloud/gateway/GatewayYamlBaselineTest.java',
    ]) {
      const javaText = fs.readFileSync(path.join(srvPruneMember, gwTestRel), 'utf8');
      assert.equal(javaText.includes('EXT:MEMBER_CFG'), false);
      assert.equal(javaText.includes('/app/auth/boot-config'), false);
      assert.equal(javaText.includes('/app/auth/mock/login'), false);
      assert.equal(/,([ \t]*\r?\n[ \t]*\))/.test(javaText), false, `${gwTestRel} 不得残留非法尾逗号`);
    }
    for (const secRel of [
      'acme-erp-security/src/main/java/com/acme/erp/security/AcmeErpSecurityWebMvcConfigurer.java',
      'acme-erp-security/src/test/java/com/acme/erp/security/AcmeErpSecuritySpiTest.java',
    ]) {
      const secText = fs.readFileSync(path.join(srvPruneMember, secRel), 'utf8');
      assert.equal(secText.includes('"/app/**"'), true);
      assert.equal(secText.includes('/app/auth/boot-config'), false);
      assert.equal(secText.includes('/app/auth/logout'), false);
    }
    const pruneMemberRoutes = JSON.parse(
      fs.readFileSync(path.join(srvPruneMember, 'deploy', 'nacos', 'gateway-routes.json'), 'utf8'),
    );
    assert.equal(pruneMemberRoutes.some(r => String(r.id).includes('ext-member')), false);
    assert.equal(
      fs.existsSync(path.join(dirPruneMember, 'acme-erp-admin-web', 'src', 'modules', 'ext-member')),
      false,
    );
    assert.equal(
      fs.existsSync(path.join(dirPruneMember, 'acme-erp-admin-web', 'tests', 'extensions', 'extMemberViews.spec.ts')),
      false,
    );
    assert.equal(
      fs.existsSync(
        path.join(dirPruneMember, 'acme-erp-admin-web-vben', 'apps', 'web-admin', 'src', 'modules', 'ext-member'),
      ),
      false,
    );
    for (const composeRel of [
      path.join('deploy', 'compose', '.env.example'),
      path.join('deploy', 'compose', 'compose.yaml'),
      path.join('deploy', 'compose', 'compose.cloud.yaml'),
      path.join('acme-erp-server', 'deploy', 'compose', '.env.example'),
      path.join('acme-erp-server', 'deploy', 'compose', 'compose.yaml'),
      path.join('acme-erp-server', 'deploy', 'compose', 'compose.cloud.yaml'),
    ]) {
      const text = fs.readFileSync(path.join(dirPruneMember, composeRel), 'utf8');
      assert.equal(text.includes('EXT:MEMBER_COMPOSE'), false);
      assert.equal(text.includes('EXT_MEMBER_'), false);
    }
    for (const rel of MEMBER_E2E_EXTRA_PATHS) {
      assert.equal(fs.existsSync(path.join(dirPruneMember, rel)), false, `裁剪 member 时应删除 ${rel}`);
    }

    // 3. 组合 3：三者全裁（--extensions none）-> sms-mail 引用计数归零彻底净除
    assert.equal(resNone.exitCode, 0);
    assert.equal(resNone.report.guardReport.foundationIntegrityOk, true);
    assert.deepEqual(resNone.report.guardReport.residualHits, []);
    assert.deepEqual(
      [...resNone.report.stackProfile.prunedSharedAssets].sort(),
      ['barcode-qrcode', 'document', 'realtime', 'sms-mail', 'vben-markdown-sanitize'],
    );
    const srvNone = path.join(dirNone, 'acme-erp-server');
    for (const pomRel of [
      'acme-erp-bootstrap/pom.xml',
      'acme-erp-cloud/acme-erp-cloud-auth/pom.xml',
      'acme-erp-cloud/acme-erp-cloud-system/pom.xml',
    ]) {
      const pomText = fs.readFileSync(path.join(srvNone, pomRel), 'utf8');
      assert.equal(pomText.includes('ateng-boot-sms'), false);
      assert.equal(pomText.includes('ateng-boot-mail'), false);
      assert.equal(pomText.includes('EXT:SMS_MAIL_SHARED_DEP'), false);
      assert.equal(pomText.includes('EXT:MEMBER_DEP'), false);
    }
    for (const ymlRel of sharedSmsYamlRels) {
      const ymlText = fs.readFileSync(path.join(srvNone, ymlRel), 'utf8');
      assert.equal(ymlText.includes('EXT:SMS_MAIL_SHARED_CFG'), false);
      assert.equal(ymlText.includes('EXT:MEMBER_CFG'), false);
    }
    for (const rel of MEMBER_E2E_EXTRA_PATHS) {
      assert.equal(fs.existsSync(path.join(dirNone, rel)), false, `全裁时应删除 ${rel}`);
    }

    // 4. 组合 4：--mode brand --extensions member -> 保留全量文件，仅默认开启 enabled，mock 双锁死 false
    assert.equal(resBrandMember.exitCode, 0);
    assert.equal(resBrandMember.report.guardReport.foundationIntegrityOk, true);
    assert.deepEqual(resBrandMember.report.guardReport.residualHits, []);

    const brandSrv = path.join(dirBrandMember, 'ateng-solid-server');
    for (const modName of [
      'ateng-solid-ext-member-api',
      'ateng-solid-ext-member-auth',
      'ateng-solid-ext-member-storage',
    ]) {
      assert.equal(fs.existsSync(path.join(brandSrv, modName)), true);
    }
    for (const ymlRel of [
      'ateng-solid-bootstrap/src/main/resources/application.yml',
      'ateng-solid-cloud/ateng-solid-cloud-auth/src/main/resources/application.yml',
      'ateng-solid-cloud/ateng-solid-cloud-system/src/main/resources/application.yml',
    ]) {
      const ymlText = fs.readFileSync(path.join(brandSrv, ymlRel), 'utf8');
      assert.match(ymlText, /member:\s*\r?\n\s*enabled:\s*\$\{SOLID_EXT_MEMBER_ENABLED:true\}/);
    }
    for (const envPath of [
      path.join(dirBrandMember, 'deploy', 'compose', '.env.example'),
      path.join(brandSrv, 'deploy', 'compose', '.env.example'),
    ]) {
      const envText = fs.readFileSync(envPath, 'utf8');
      assert.match(envText, /^SOLID_EXT_MEMBER_ENABLED=true$/m);
      assert.match(envText, /^SOLID_EXT_MEMBER_MOCK_LOGIN_ENABLED=false$/m);
      assert.match(envText, /^SOLID_EXT_MEMBER_ALLOW_MOCK_IN_PROD=false$/m);
    }
    for (const composeRel of [
      path.join('deploy', 'compose', 'compose.yaml'),
      path.join('deploy', 'compose', 'compose.cloud.yaml'),
      path.join('ateng-solid-server', 'deploy', 'compose', 'compose.yaml'),
      path.join('ateng-solid-server', 'deploy', 'compose', 'compose.cloud.yaml'),
    ]) {
      const composeText = fs.readFileSync(path.join(dirBrandMember, composeRel), 'utf8');
      assert.equal(composeText.includes('EXT:MEMBER_COMPOSE'), true);
      if (composeRel.endsWith('compose.cloud.yaml')) {
        const gwBlock = composeText.match(/\n  gateway:[\s\S]*?\n(?:  admin-web:|volumes:)/);
        assert.ok(gwBlock);
        assert.equal(gwBlock[0].includes('EXT:MEMBER_COMPOSE'), false);
      }
    }
  } finally {
    fs.rmSync(dirMemberOnly, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    fs.rmSync(dirPruneMember, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    fs.rmSync(dirNone, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    fs.rmSync(dirBrandMember, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  }
});

test('REAL-EXT-39: OFFICIAL_EXTENSIONS registers mall with requiresExtensions member, keeps mock pay locked false, and renders EXT:MALL_COMPOSE across server and system only', () => {
  const mallSpec = OFFICIAL_EXTENSIONS.find(spec => spec.id === 'mall');
  assert.ok(mallSpec);
  assert.deepEqual(mallSpec.requiresExtensions, ['member']);
  assert.equal(mallSpec.requiresServer, true);
  assert.equal(mallSpec.skipProdFiles, false);
  assert.deepEqual(mallSpec.anchorsExclusionPaths, []);
  assert.deepEqual(mallSpec.anchorsExclusionMarkerIds, ['MALL_DEP', 'MALL_CFG', 'MALL_COMPOSE']);
  assert.equal(mallSpec.anchorsExclusionPatterns.length, 2);
  assert.deepEqual(mallSpec.runtimeToggleConfigKeys, ['ateng.solid.ext.mall.enabled']);
  assert.deepEqual(mallSpec.runtimeToggleEnvVars, ['SOLID_EXT_MALL_ENABLED']);
  assert.deepEqual(mallSpec.server.mavenModules, ['ateng-solid-ext-mall']);
  assert.deepEqual(mallSpec.server.hostDependencies, [
    {
      pomRelPath: 'ateng-solid-bootstrap/pom.xml',
      artifactId: 'ateng-solid-ext-mall',
      markerId: 'MALL_DEP',
    },
    {
      pomRelPath: 'ateng-solid-cloud/ateng-solid-cloud-system/pom.xml',
      artifactId: 'ateng-solid-ext-mall',
      markerId: 'MALL_DEP',
    },
  ]);
  assert.deepEqual(mallSpec.server.extraPaths, [
    'ateng-solid-cloud/ateng-solid-cloud-gateway/src/test/java/io/github/atengk/solid/cloud/gateway/CloudGatewayExtMallContractAndRouteTest.java',
  ]);
  assert.deepEqual(mallSpec.server.classSuffixes, ['ExtMallProperties']);
  assert.equal(mallSpec.server.yamlMarkerBlocks.length, 8);
  assert.equal(mallSpec.server.javaMarkerBlocks.length, 1);
  assert.deepEqual(mallSpec.server.gatewayRouteIds, [
    'solid-ext-mall-public',
    'solid-ext-mall-app',
    'solid-ext-mall-admin',
  ]);
  assert.deepEqual(mallSpec.server.gatewayExcludePaths, ['/app/mall/public/**']);
  assert.deepEqual(mallSpec.server.securityExcludePaths, []);
  assert.deepEqual(mallSpec.adminWeb.moduleDirs, ['src/modules/ext-mall']);
  assert.deepEqual(mallSpec.adminWeb.extraPaths, ['tests/extensions/extMallViews.spec.ts']);
  assert.deepEqual(mallSpec.adminWebVben.moduleDirs, ['apps/web-solid/src/modules/ext-mall']);
  assert.deepEqual(mallSpec.adminWebVben.extraPaths, []);
  assert.deepEqual(mallSpec.adminWebVben.cspellWords, ['skus']);
  assert.deepEqual(mallSpec.mp.moduleDirs, ['src/pages/category', 'src/pages/cart', 'src/pages-mall']);
  assert.equal(mallSpec.mp.extraPaths.length, 10);
  assert.equal(mallSpec.mp.jsMarkerBlocks.length, 7);
  assert.equal(mallSpec.mp.htmlMarkerBlocks.length, 2);
  assert.deepEqual(mallSpec.app.moduleDirs, ['lib/features/mall', 'test/features/mall']);
  assert.deepEqual(mallSpec.app.extraPaths, ['test/live/live_mall_smoke_test.dart']);
  assert.equal(mallSpec.app.dartMarkerBlocks.length, 4);
  assert.equal(mallSpec.app.yamlMarkerBlocks.length, 1);
  assert.deepEqual(mallSpec.e2e.extraPaths, MALL_E2E_EXTRA_PATHS);
  const realRootForMall = path.resolve(import.meta.dirname, '..', '..', '..');
  for (const rel of MALL_E2E_EXTRA_PATHS) {
    assert.equal(fs.existsSync(path.join(realRootForMall, rel)), true, `真实工作区缺少 mall e2e 文件: ${rel}`);
  }
  assert.deepEqual(mallSpec.compose.markerIds, ['MALL_COMPOSE']);
  assert.deepEqual(mallSpec.compose.envVars, [
    'SOLID_EXT_MALL_ENABLED',
    'SOLID_EXT_MALL_MOCK_PAY_ENABLED',
    'SOLID_EXT_MALL_ALLOW_MOCK_IN_PROD',
  ]);
  assert.deepEqual(mallSpec.compose.envDefaults, {
    SOLID_EXT_MALL_MOCK_PAY_ENABLED: 'false',
    SOLID_EXT_MALL_ALLOW_MOCK_IN_PROD: 'false',
  });

  // 强依赖校验：仅选 mall 必须报错提示 member，同时选 member,mall 放行
  const missingDep = parseExtensionSelection('mall');
  assert.equal(missingDep.valid, false);
  assert.equal(
    missingDep.errors.some(msg => msg.includes('mall') && msg.includes('member')),
    true,
  );
  const inputCheck = validateAndNormalizeInput({
    mode: 'full',
    topology: 'polyrepo',
    serverMode: 'both',
    adminWebVariant: 'both',
    extensions: 'mall',
    projectSlug: 'acme-erp',
    javaPackage: 'com.acme.erp',
    brandShortName: 'Acme ERP',
    appTitle: '星辰后台',
  });
  assert.equal(inputCheck.valid, false);
  assert.equal(
    inputCheck.errors.some(msg => msg.includes('member')),
    true,
  );
  assert.equal(parseExtensionSelection('member,mall').valid, true);

  // Compose 渲染校验：仅透传至 server 与 system，严禁透传至 auth / gateway
  const derive = (mode, extensions) => {
    const { valid, errors, config } = validateAndNormalizeInput({
      mode,
      topology: 'polyrepo',
      serverMode: 'both',
      adminWebVariant: 'both',
      extensions,
      projectSlug: 'acme-erp',
      javaPackage: mode === 'full' ? 'com.acme.erp' : '',
      brandShortName: 'Acme ERP',
      appTitle: '星辰后台',
    });
    assert.equal(valid, true, errors.join('; '));
    return deriveIdentity(config);
  };

  for (const [mode, ext, expectedPrefix] of [
    ['full', 'all', 'ACME_ERP'],
    ['full', 'member,mall', 'ACME_ERP'],
    ['brand', 'member,mall', 'SOLID'],
    ['brand', 'none', 'SOLID'],
  ]) {
    const id = derive(mode, ext);
    const monoYaml = renderRootComposeYaml(id);
    const cloudYaml = renderRootComposeCloudYaml(id);
    assert.equal((monoYaml.match(/# === EXT:MALL_COMPOSE:START ===/g) || []).length, 1);
    assert.equal(
      monoYaml.includes(`${expectedPrefix}_EXT_MALL_ENABLED: \${${expectedPrefix}_EXT_MALL_ENABLED:-false}`),
      true,
    );
    assert.equal(
      monoYaml.includes(`${expectedPrefix}_EXT_MALL_MOCK_PAY_ENABLED: \${${expectedPrefix}_EXT_MALL_MOCK_PAY_ENABLED:-false}`),
      true,
    );
    assert.equal(
      monoYaml.includes(`${expectedPrefix}_EXT_MALL_ALLOW_MOCK_IN_PROD: \${${expectedPrefix}_EXT_MALL_ALLOW_MOCK_IN_PROD:-false}`),
      true,
    );

    assert.equal((cloudYaml.match(/# === EXT:MALL_COMPOSE:START ===/g) || []).length, 1);
    const systemSection = cloudYaml.match(/\n  system:[\s\S]*?\n  auth:/);
    const authSection = cloudYaml.match(/\n  auth:[\s\S]*?\n  gateway:/);
    const gatewaySection = cloudYaml.match(/\n  gateway:[\s\S]*?\n  admin-web:/);
    assert.ok(systemSection && authSection && gatewaySection, '缺少 Cloud 服务片段');
    assert.equal(systemSection[0].includes('EXT:MALL_COMPOSE'), true);
    assert.equal(authSection[0].includes('EXT:MALL_COMPOSE'), false);
    assert.equal(authSection[0].includes('EXT_MALL_'), false);
    assert.equal(gatewaySection[0].includes('EXT:MALL_COMPOSE'), false);
    assert.equal(gatewaySection[0].includes('EXT_MALL_'), false);
  }

  for (const ext of ['member', 'none']) {
    const id = derive('full', ext);
    assert.equal(renderRootComposeYaml(id).includes('EXT:MALL_COMPOSE'), false);
    assert.equal(renderRootComposeYaml(id).includes('EXT_MALL_'), false);
    assert.equal(renderRootComposeCloudYaml(id).includes('EXT:MALL_COMPOSE'), false);
    assert.equal(renderRootComposeCloudYaml(id).includes('EXT_MALL_'), false);
  }

  const fullAllEnv = renderRootDeployEnvExample(derive('full', 'all'));
  assert.match(fullAllEnv, /^ACME_ERP_EXT_MALL_ENABLED=true$/m);
  assert.match(fullAllEnv, /^ACME_ERP_EXT_MALL_MOCK_PAY_ENABLED=false$/m);
  assert.match(fullAllEnv, /^ACME_ERP_EXT_MALL_ALLOW_MOCK_IN_PROD=false$/m);

  const fullMemberMallEnv = renderRootDeployEnvExample(derive('full', 'member,mall'));
  assert.match(fullMemberMallEnv, /^ACME_ERP_EXT_MALL_ENABLED=true$/m);
  assert.match(fullMemberMallEnv, /^ACME_ERP_EXT_MALL_MOCK_PAY_ENABLED=false$/m);
  assert.match(fullMemberMallEnv, /^ACME_ERP_EXT_MALL_ALLOW_MOCK_IN_PROD=false$/m);

  const fullMemberEnv = renderRootDeployEnvExample(derive('full', 'member'));
  assert.equal(fullMemberEnv.includes('EXT_MALL'), false);

  const brandMemberMallEnv = renderRootDeployEnvExample(derive('brand', 'member,mall'));
  assert.match(brandMemberMallEnv, /^SOLID_EXT_MALL_ENABLED=true$/m);
  assert.match(brandMemberMallEnv, /^SOLID_EXT_MALL_MOCK_PAY_ENABLED=false$/m);
  assert.match(brandMemberMallEnv, /^SOLID_EXT_MALL_ALLOW_MOCK_IN_PROD=false$/m);

  const brandNoneEnv = renderRootDeployEnvExample(derive('brand', 'none'));
  assert.match(brandNoneEnv, /^SOLID_EXT_MALL_ENABLED=false$/m);
  assert.match(brandNoneEnv, /^SOLID_EXT_MALL_MOCK_PAY_ENABLED=false$/m);
  assert.match(brandNoneEnv, /^SOLID_EXT_MALL_ALLOW_MOCK_IN_PROD=false$/m);
});

test('REAL-EXT-40: real workspace 5-way member × mall cross-pruning matrix verifies dependency enforcement, mall-only removal preserving member/wechat/sms, full removal and brand mode', async () => {
  const realRoot = path.resolve(import.meta.dirname, '..', '..', '..');
  if (!fs.existsSync(path.join(realRoot, 'ateng-solid-server', 'ateng-solid-ext-mall'))) {
    return;
  }

  const dirMissingDep = makeTempDir('solid-real-mall-missing-dep-');
  const dirKeepBoth = makeTempDir('solid-real-mall-both-');
  const dirPruneMall = makeTempDir('solid-real-mall-pruned-');
  const dirNone = makeTempDir('solid-real-mall-none-');
  const dirBrandBoth = makeTempDir('solid-real-mall-brand-');

  try {
    copyRealWorkspaceWithoutHeavyDirs(realRoot, dirMissingDep);
    copyRealWorkspaceWithoutHeavyDirs(realRoot, dirKeepBoth);
    copyRealWorkspaceWithoutHeavyDirs(realRoot, dirPruneMall);
    copyRealWorkspaceWithoutHeavyDirs(realRoot, dirNone);
    copyRealWorkspaceWithoutHeavyDirs(realRoot, dirBrandBoth);

    const prevCwd = process.cwd();
    let resMissingDep;
    let resKeepBoth;
    let resPruneMall;
    let resNone;
    let resBrandBoth;
    try {
      process.chdir(dirMissingDep);
      resMissingDep = await runCli(commonCliArgs(['--extensions', 'mall', '--keep-e2e', '--allow-prerelease']));
      process.chdir(dirKeepBoth);
      resKeepBoth = await runCli(commonCliArgs(['--extensions', 'member,mall', '--keep-e2e', '--allow-prerelease']));
      process.chdir(dirPruneMall);
      resPruneMall = await runCli(commonCliArgs(['--extensions', 'member', '--keep-e2e', '--allow-prerelease']));
      process.chdir(dirNone);
      resNone = await runCli(commonCliArgs(['--extensions', 'none', '--keep-e2e', '--allow-prerelease']));
      process.chdir(dirBrandBoth);
      resBrandBoth = await runCli([
        '--mode',
        'brand',
        '--slug',
        'acme-erp',
        '--brand',
        'Acme ERP',
        '--title',
        '星辰后台',
        '--server-mode',
        'both',
        '--admin-web',
        'both',
        '--extensions',
        'member,mall',
        '--allow-prerelease',
        '--force',
        '--no-verify',
        '--json',
      ]);
    } finally {
      process.chdir(prevCwd);
    }

    const mallYamlRels = [
      'acme-erp-bootstrap/src/main/resources/application.yml',
      'acme-erp-bootstrap/src/main/resources/application-local.example.yml',
      'acme-erp-cloud/acme-erp-cloud-system/src/main/resources/application.yml',
      'acme-erp-cloud/acme-erp-cloud-system/src/main/resources/application-local.example.yml',
      'acme-erp-cloud/acme-erp-cloud-gateway/src/main/resources/application.yml',
      'acme-erp-cloud/application-cloud-local.example.yml',
      'deploy/nacos/acme-erp-cloud-system.yaml',
      'deploy/nacos/acme-erp-cloud-gateway.yaml',
    ];
    const mallGatewayTestRel =
      'acme-erp-cloud/acme-erp-cloud-gateway/src/test/java/com/acme/erp/cloud/gateway/CloudGatewayExtMallContractAndRouteTest.java';

    // 1. 缺前置依赖 member -> 非零退出并报错
    assert.notEqual(resMissingDep.exitCode, 0);
    assert.equal(JSON.stringify(resMissingDep).includes('member'), true);

    // 2. 同时保留 member,mall
    assert.equal(resKeepBoth.exitCode, 0);
    assert.equal(resKeepBoth.report.guardReport.foundationIntegrityOk, true);
    assert.deepEqual(resKeepBoth.report.guardReport.residualHits, []);
    const srvBoth = path.join(dirKeepBoth, 'acme-erp-server');
    assert.equal(fs.existsSync(path.join(srvBoth, 'acme-erp-ext-mall')), true);
    assert.equal(
      fs.existsSync(
        path.join(
          srvBoth,
          'acme-erp-ext-mall/src/main/java/com/acme/erp/ext/mall/properties/AcmeErpExtMallProperties.java',
        ),
      ),
      true,
    );
    for (const pomRel of ['acme-erp-bootstrap/pom.xml', 'acme-erp-cloud/acme-erp-cloud-system/pom.xml']) {
      assert.equal(fs.readFileSync(path.join(srvBoth, pomRel), 'utf8').includes('EXT:MALL_DEP'), true);
    }
    for (const ymlRel of mallYamlRels) {
      assert.equal(fs.readFileSync(path.join(srvBoth, ymlRel), 'utf8').includes('EXT:MALL_CFG'), true);
    }
    const bothRoutes = JSON.parse(
      fs.readFileSync(path.join(srvBoth, 'deploy', 'nacos', 'gateway-routes.json'), 'utf8'),
    );
    for (const rid of ['acme-erp-ext-mall-public', 'acme-erp-ext-mall-app', 'acme-erp-ext-mall-admin']) {
      assert.equal(bothRoutes.some(r => r.id === rid), true);
    }
    assert.equal(fs.existsSync(path.join(dirKeepBoth, 'acme-erp-admin-web', 'src', 'modules', 'ext-mall')), true);
    assert.equal(
      fs.existsSync(path.join(dirKeepBoth, 'acme-erp-admin-web', 'tests', 'extensions', 'extMallViews.spec.ts')),
      true,
    );
    assert.equal(
      fs.existsSync(path.join(dirKeepBoth, 'acme-erp-admin-web-vben', 'apps', 'web-admin', 'src', 'modules', 'ext-mall')),
      true,
    );
    const keepCspell = JSON.parse(
      fs.readFileSync(path.join(dirKeepBoth, 'acme-erp-admin-web-vben', 'cspell.json'), 'utf8'),
    );
    assert.equal(keepCspell.words.includes('skus'), true);
    for (const envPath of [
      path.join(dirKeepBoth, 'deploy', 'compose', '.env.example'),
      path.join(srvBoth, 'deploy', 'compose', '.env.example'),
    ]) {
      const envText = fs.readFileSync(envPath, 'utf8');
      assert.match(envText, /^ACME_ERP_EXT_MALL_ENABLED=true$/m);
      assert.match(envText, /^ACME_ERP_EXT_MALL_MOCK_PAY_ENABLED=false$/m);
      assert.match(envText, /^ACME_ERP_EXT_MALL_ALLOW_MOCK_IN_PROD=false$/m);
    }
    for (const cloudRel of [
      path.join('deploy', 'compose', 'compose.cloud.yaml'),
      path.join('acme-erp-server', 'deploy', 'compose', 'compose.cloud.yaml'),
    ]) {
      const text = fs.readFileSync(path.join(dirKeepBoth, cloudRel), 'utf8');
      assert.equal((text.match(/# === EXT:MALL_COMPOSE:START ===/g) || []).length, 1);
      const sysBlock = text.match(/\n  system:[\s\S]*?\n  auth:/);
      const authBlock = text.match(/\n  auth:[\s\S]*?\n  gateway:/);
      const gwBlock = text.match(/\n  gateway:[\s\S]*?\n(?:  admin-web:|volumes:)/);
      assert.ok(sysBlock && authBlock && gwBlock);
      assert.equal(sysBlock[0].includes('EXT:MALL_COMPOSE'), true);
      assert.equal(authBlock[0].includes('EXT:MALL_COMPOSE'), false);
      assert.equal(gwBlock[0].includes('EXT:MALL_COMPOSE'), false);
    }
    for (const rel of [...MEMBER_E2E_EXTRA_PATHS, ...MALL_E2E_EXTRA_PATHS]) {
      assert.equal(fs.existsSync(path.join(dirKeepBoth, rel)), true, `保留 member,mall 时应保留 ${rel}`);
    }

    // 3. 单裁 mall 保留 member：商城全链路零残留，会员/微信/短信底座完好无损
    assert.equal(resPruneMall.exitCode, 0);
    assert.equal(resPruneMall.report.guardReport.foundationIntegrityOk, true);
    assert.deepEqual(resPruneMall.report.guardReport.residualHits, []);
    const srvPruneMall = path.join(dirPruneMall, 'acme-erp-server');
    assert.equal(fs.existsSync(path.join(srvPruneMall, 'ateng-solid-ext-mall')), false);
    assert.equal(fs.existsSync(path.join(srvPruneMall, 'acme-erp-ext-mall')), false);
    assert.equal(fs.existsSync(path.join(srvPruneMall, mallGatewayTestRel)), false);
    for (const pomRel of ['pom.xml', 'acme-erp-bootstrap/pom.xml', 'acme-erp-cloud/acme-erp-cloud-system/pom.xml']) {
      const pomText = fs.readFileSync(path.join(srvPruneMall, pomRel), 'utf8');
      assert.equal(pomText.includes('ext-mall'), false);
      assert.equal(pomText.includes('EXT:MALL_DEP'), false);
      if (pomRel !== 'pom.xml') {
        assert.equal(pomText.includes('EXT:MEMBER_DEP'), true);
        assert.equal(pomText.includes('ateng-boot-sms'), true);
        assert.equal(pomText.includes('ateng-boot-mail'), true);
        assert.equal(pomText.includes('EXT:SMS_MAIL_SHARED_DEP'), true);
      }
    }
    for (const ymlRel of mallYamlRels) {
      const ymlText = fs.readFileSync(path.join(srvPruneMall, ymlRel), 'utf8');
      assert.equal(ymlText.includes('EXT:MALL_CFG'), false);
      if (ymlRel.includes('gateway')) {
        assert.equal(ymlText.includes('/app/mall/public/**'), false);
      }
    }
    for (const gwTestRel of [
      'acme-erp-cloud/acme-erp-cloud-gateway/src/test/java/com/acme/erp/cloud/gateway/CloudConfigTemplatesContractTest.java',
      'acme-erp-cloud/acme-erp-cloud-gateway/src/test/java/com/acme/erp/cloud/gateway/GatewayYamlBaselineTest.java',
    ]) {
      const javaText = fs.readFileSync(path.join(srvPruneMall, gwTestRel), 'utf8');
      assert.equal(javaText.includes('EXT:MALL_CFG'), false);
      assert.equal(javaText.includes('/app/mall/public/**'), false);
      assert.equal(/,([ \t]*\r?\n[ \t]*\))/.test(javaText), false, `${gwTestRel} 不得残留非法尾逗号`);
    }
    const pruneMallRoutes = JSON.parse(
      fs.readFileSync(path.join(srvPruneMall, 'deploy', 'nacos', 'gateway-routes.json'), 'utf8'),
    );
    assert.equal(pruneMallRoutes.some(r => String(r.id).includes('ext-mall')), false);
    assert.equal(pruneMallRoutes.some(r => String(r.id).includes('ext-member')), true);
    for (const modName of ['acme-erp-ext-member-api', 'acme-erp-ext-member-auth', 'acme-erp-ext-member-storage']) {
      assert.equal(fs.existsSync(path.join(srvPruneMall, modName)), true);
    }
    assert.equal(
      fs.readFileSync(path.join(srvPruneMall, 'acme-erp-ext-member-storage', 'pom.xml'), 'utf8').includes('ateng-boot-wechat-mp'),
      true,
    );
    assert.equal(fs.existsSync(path.join(dirPruneMall, 'acme-erp-admin-web', 'src', 'modules', 'ext-mall')), false);
    assert.equal(
      fs.existsSync(path.join(dirPruneMall, 'acme-erp-admin-web', 'tests', 'extensions', 'extMallViews.spec.ts')),
      false,
    );
    assert.equal(
      fs.existsSync(path.join(dirPruneMall, 'acme-erp-admin-web-vben', 'apps', 'web-admin', 'src', 'modules', 'ext-mall')),
      false,
    );
    const prunedCspell = JSON.parse(
      fs.readFileSync(path.join(dirPruneMall, 'acme-erp-admin-web-vben', 'cspell.json'), 'utf8'),
    );
    assert.equal(prunedCspell.words.includes('skus'), false);
    assert.equal(prunedCspell.words.includes('webp'), true);
    for (const composeRel of [
      path.join('deploy', 'compose', '.env.example'),
      path.join('deploy', 'compose', 'compose.yaml'),
      path.join('deploy', 'compose', 'compose.cloud.yaml'),
      path.join('acme-erp-server', 'deploy', 'compose', '.env.example'),
      path.join('acme-erp-server', 'deploy', 'compose', 'compose.yaml'),
      path.join('acme-erp-server', 'deploy', 'compose', 'compose.cloud.yaml'),
    ]) {
      const text = fs.readFileSync(path.join(dirPruneMall, composeRel), 'utf8');
      assert.equal(text.includes('EXT:MALL_COMPOSE'), false);
      assert.equal(text.includes('EXT_MALL_'), false);
    }
    for (const rel of MEMBER_E2E_EXTRA_PATHS) {
      assert.equal(fs.existsSync(path.join(dirPruneMall, rel)), true, `单裁 mall 时应保留 member 测试文件 ${rel}`);
    }
    for (const rel of MALL_E2E_EXTRA_PATHS) {
      assert.equal(fs.existsSync(path.join(dirPruneMall, rel)), false, `单裁 mall 时应删除 ${rel}`);
    }

    // 4. 全裁 member + mall（--extensions none）
    assert.equal(resNone.exitCode, 0);
    assert.equal(resNone.report.guardReport.foundationIntegrityOk, true);
    assert.deepEqual(resNone.report.guardReport.residualHits, []);
    assert.deepEqual(
      [...resNone.report.stackProfile.prunedSharedAssets].sort(),
      ['barcode-qrcode', 'document', 'realtime', 'sms-mail', 'vben-markdown-sanitize'],
    );
    const srvNone = path.join(dirNone, 'acme-erp-server');
    assert.equal(fs.existsSync(path.join(srvNone, 'acme-erp-ext-mall')), false);
    assert.equal(fs.existsSync(path.join(srvNone, 'acme-erp-ext-member-api')), false);
    for (const rel of [...MEMBER_E2E_EXTRA_PATHS, ...MALL_E2E_EXTRA_PATHS]) {
      assert.equal(fs.existsSync(path.join(dirNone, rel)), false, `全裁时应删除 ${rel}`);
    }

    // 5. --mode brand --extensions member,mall
    assert.equal(resBrandBoth.exitCode, 0);
    assert.equal(resBrandBoth.report.guardReport.foundationIntegrityOk, true);
    assert.deepEqual(resBrandBoth.report.guardReport.residualHits, []);
    const brandSrv = path.join(dirBrandBoth, 'ateng-solid-server');
    assert.equal(fs.existsSync(path.join(brandSrv, 'ateng-solid-ext-mall')), true);
    for (const ymlRel of [
      'ateng-solid-bootstrap/src/main/resources/application.yml',
      'ateng-solid-cloud/ateng-solid-cloud-system/src/main/resources/application.yml',
    ]) {
      const ymlText = fs.readFileSync(path.join(brandSrv, ymlRel), 'utf8');
      assert.match(ymlText, /mall:\s*\r?\n\s*enabled:\s*\$\{SOLID_EXT_MALL_ENABLED:true\}/);
    }
    for (const envPath of [
      path.join(dirBrandBoth, 'deploy', 'compose', '.env.example'),
      path.join(brandSrv, 'deploy', 'compose', '.env.example'),
    ]) {
      const envText = fs.readFileSync(envPath, 'utf8');
      assert.match(envText, /^SOLID_EXT_MALL_ENABLED=true$/m);
      assert.match(envText, /^SOLID_EXT_MALL_MOCK_PAY_ENABLED=false$/m);
      assert.match(envText, /^SOLID_EXT_MALL_ALLOW_MOCK_IN_PROD=false$/m);
    }
    for (const cloudRel of [
      path.join('deploy', 'compose', 'compose.cloud.yaml'),
      path.join('ateng-solid-server', 'deploy', 'compose', 'compose.cloud.yaml'),
    ]) {
      const text = fs.readFileSync(path.join(dirBrandBoth, cloudRel), 'utf8');
      const sysBlock = text.match(/\n  system:[\s\S]*?\n  auth:/);
      const authBlock = text.match(/\n  auth:[\s\S]*?\n  gateway:/);
      const gwBlock = text.match(/\n  gateway:[\s\S]*?\n(?:  admin-web:|volumes:)/);
      assert.ok(sysBlock && authBlock && gwBlock);
      assert.equal(sysBlock[0].includes('EXT:MALL_COMPOSE'), true);
      assert.equal(authBlock[0].includes('EXT:MALL_COMPOSE'), false);
      assert.equal(gwBlock[0].includes('EXT:MALL_COMPOSE'), false);
    }
  } finally {
    fs.rmSync(dirMissingDep, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    fs.rmSync(dirKeepBoth, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    fs.rmSync(dirPruneMall, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    fs.rmSync(dirNone, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    fs.rmSync(dirBrandBoth, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  }
});

const MEMBER_E2E_EXTRA_PATHS = [
  'e2e/src/mocks/wechat-mp-mock-server.ts',
  'e2e/src/mocks/native-app-social-mock-server.ts',
  'e2e/src/clients/ext-member-api-client.ts',
  'e2e/src/core/ext-member-rules.ts',
  'e2e/src/pages/ext-member-actions.ts',
  'e2e/tests/e2e/ext-member.spec.ts',
  'e2e/tests/e2e/ext-member-app.spec.ts',
  'e2e/tests/unit/ext-member-rules.spec.ts',
  'e2e/tests/unit/wechat-mp-mock-server.spec.ts',
  'e2e/tests/unit/native-app-social-mock-server.spec.ts',
];

const MALL_E2E_EXTRA_PATHS = [
  'e2e/src/clients/ext-mall-api-client.ts',
  'e2e/src/core/ext-mall-rules.ts',
  'e2e/src/pages/ext-mall-actions.ts',
  'e2e/tests/e2e/ext-mall.spec.ts',
  'e2e/tests/e2e/ext-mall-app.spec.ts',
  'e2e/tests/unit/ext-mall-rules.spec.ts',
];

function resolveBashForTest() {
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

function copyRealSingleRepoWithoutHeavyDirs(srcDir, dstDir) {
  copyRealWorkspaceWithoutHeavyDirs(srcDir, dstDir);
}

/**
 * 探测本机是否可用 Flutter SDK（设置 SOLID_SKIP_FLUTTER_VERIFY=1 时强制跳过真实 Flutter 执行）。
 *
 * @returns {string|null} 可用时返回命令名 `'flutter'`，否则返回 `null`
 */
function resolveFlutterForTest() {
  if (process.env.SOLID_SKIP_FLUTTER_VERIFY === '1') {
    return null;
  }
  try {
    execFileSync('flutter', ['--version'], {
      stdio: 'pipe',
      shell: process.platform === 'win32',
    });
    return 'flutter';
  } catch {
    return null;
  }
}

/**
 * 探测本机是否可用 Rust Cargo 工具链（设置 SOLID_SKIP_RUST_VERIFY=1 时强制跳过真实 Rust 校验）。
 *
 * @returns {string|null} 可用时返回命令名 `'cargo'`，否则返回 `null`
 */
function resolveCargoForTest() {
  if (process.env.SOLID_SKIP_RUST_VERIFY === '1') {
    return null;
  }
  try {
    execFileSync('cargo', ['--version'], {
      stdio: 'pipe',
      shell: process.platform === 'win32',
    });
    return 'cargo';
  } catch {
    return null;
  }
}

/**
 * 判断当前宿主是否具备 Rust MSVC 链接条件（非 Windows 默认就绪；Windows 探测 cl.exe 或 VS C++ Build Tools）。
 *
 * @returns {boolean} 是否可直接执行 cargo check / cargo test
 */
function hasWindowsMsvcLinkerForTest() {
  if (process.platform !== 'win32') {
    return true;
  }
  try {
    execFileSync('where.exe', ['cl.exe'], { stdio: 'pipe' });
    return true;
  } catch {
    // 回退使用 vswhere 探测已安装的 Visual Studio C++ Build Tools
  }
  const programFilesX86 = process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)';
  const vswherePath = path.join(programFilesX86, 'Microsoft Visual Studio', 'Installer', 'vswhere.exe');
  if (fs.existsSync(vswherePath)) {
    try {
      const installPath = execFileSync(
        vswherePath,
        [
          '-latest',
          '-products',
          '*',
          '-requires',
          'Microsoft.VisualStudio.Component.VC.Tools.x86.x64',
          '-property',
          'installationPath',
        ],
        { encoding: 'utf8', stdio: 'pipe' },
      ).trim();
      if (installPath) {
        return true;
      }
    } catch {
      // 探测异常按缺 MSVC 链接器处理
    }
  }
  return false;
}

/**
 * 对脱壳裁剪后的桌面端真实副本执行自适应前端五步 + Rust 离线校验：
 * - 若真实桌面仓已安装 node_modules，以只读软链接复用并实跑 typecheck / lint / test / build / check:ext-prune；
 * - 若检测到 cargo 且未设 SOLID_SKIP_RUST_VERIFY=1，始终实跑 cargo fmt --check；
 * - 在 Linux/macOS 或具 MSVC 链接器的 Windows 宿主全量实跑 cargo check / cargo test；
 *   在缺少 MSVC 链接器的 Windows 宿主输出清晰降级原因并放行，不阻断测试套件。
 *
 * @param {string} targetDir 脱壳裁剪后的临时桌面仓根目录
 * @param {string} realDesktopRoot 真实工作区中的 ateng-solid-desktop 目录
 */
function runAdaptiveDesktopVerifyForTest(targetDir, realDesktopRoot) {
  const realNodeModules = path.join(realDesktopRoot, 'node_modules');
  const tmpNodeModules = path.join(targetDir, 'node_modules');
  let linkedNodeModules = false;

  try {
    if (fs.existsSync(realNodeModules)) {
      fs.symlinkSync(realNodeModules, tmpNodeModules, process.platform === 'win32' ? 'junction' : 'dir');
      linkedNodeModules = true;
      for (const script of ['typecheck', 'lint', 'test', 'build', 'check:ext-prune']) {
        execFileSync('pnpm', ['--config.verify-deps-before-run=false', 'run', script], {
          cwd: targetDir,
          stdio: 'pipe',
          shell: process.platform === 'win32',
        });
      }
    }
  } finally {
    if (linkedNodeModules) {
      try {
        fs.unlinkSync(tmpNodeModules);
      } catch {
        // 忽略解绑异常
      }
    }
  }

  const cargoBin = resolveCargoForTest();
  if (!cargoBin) {
    return;
  }

  execFileSync(cargoBin, ['fmt', '--manifest-path', 'src-tauri/Cargo.toml', '--all', '--', '--check'], {
    cwd: targetDir,
    stdio: 'pipe',
    shell: process.platform === 'win32',
  });

  if (!hasWindowsMsvcLinkerForTest()) {
    process.stderr.write(
      '[REAL-EXT-49] Windows 宿主缺少 MSVC 链接器 (cl.exe / Visual Studio C++ Build Tools)，已降级仅执行 cargo fmt --check 并跳过 cargo check/test（可设 SOLID_SKIP_RUST_VERIFY=1 全跳 Rust 校验）\n',
    );
    return;
  }

  try {
    execFileSync(cargoBin, ['check', '--manifest-path', 'src-tauri/Cargo.toml', '--all-targets'], {
      cwd: targetDir,
      stdio: 'pipe',
      shell: process.platform === 'win32',
    });
    execFileSync(cargoBin, ['test', '--manifest-path', 'src-tauri/Cargo.toml'], {
      cwd: targetDir,
      stdio: 'pipe',
      shell: process.platform === 'win32',
    });
  } catch (err) {
    const rawOutput = [
      err?.message || '',
      err?.stderr ? String(err.stderr) : '',
      err?.stdout ? String(err.stdout) : '',
    ].join('\n');
    if (process.platform === 'win32' && /link\.exe|msvc|linker .* not found|LNK\d{4}/i.test(rawOutput)) {
      process.stderr.write(
        '[REAL-EXT-49] Windows 宿主运行期检测到缺少 MSVC 链接器 (link.exe)，已降级仅保留 cargo fmt --check 校验结果（可设 SOLID_SKIP_RUST_VERIFY=1 全跳 Rust 校验）\n',
      );
      return;
    }
    throw err;
  }
}

/**
 * 对脱壳后的对外企业官网门户真实副本执行离线四合一门禁校验：
 * - 设置 SOLID_SKIP_PORTAL_VERIFY=1 时跳过以加速快速回归；
 * - 当真实门户仓已安装 node_modules 时，以只读软链接挂入临时脱壳目录并实跑
 *   typecheck / lint / test / build 四合一门禁，同时校验生产 SSR 入口语法与构建产物。
 *
 * @param {string} targetDir 脱壳后的临时门户仓根目录
 * @param {string} realPortalWebRoot 真实工作区中的 ateng-solid-portal-web 目录
 */
function runAdaptivePortalWebVerifyForTest(targetDir, realPortalWebRoot) {
  if (process.env.SOLID_SKIP_PORTAL_VERIFY === '1') {
    return;
  }
  const realNodeModules = path.join(realPortalWebRoot, 'node_modules');
  if (!fs.existsSync(realNodeModules)) {
    return;
  }
  const tmpNodeModules = path.join(targetDir, 'node_modules');
  let linkedNodeModules = false;

  try {
    fs.symlinkSync(realNodeModules, tmpNodeModules, process.platform === 'win32' ? 'junction' : 'dir');
    linkedNodeModules = true;
    for (const script of ['typecheck', 'lint', 'test', 'build']) {
      execFileSync('pnpm', ['--config.verify-deps-before-run=false', 'run', script], {
        cwd: targetDir,
        stdio: 'pipe',
        shell: process.platform === 'win32',
      });
    }
    const serverEntryPath = path.join(targetDir, 'build', 'server-entry.mjs');
    assert.equal(fs.existsSync(serverEntryPath), true, 'portal-web build 应产出 build/server-entry.mjs');
    execFileSync(process.execPath, ['--check', serverEntryPath], { stdio: 'pipe' });
  } finally {
    if (linkedNodeModules) {
      try {
        fs.unlinkSync(tmpNodeModules);
      } catch {
        // 忽略解绑异常
      }
    }
  }
}

function listDartFilesRecursive(rootDir) {
  const result = [];
  if (!fs.existsSync(rootDir)) {
    return result;
  }
  const stack = [rootDir];
  while (stack.length > 0) {
    const cur = stack.pop();
    for (const entry of fs.readdirSync(cur, { withFileTypes: true })) {
      const abs = path.join(cur, entry.name);
      if (entry.isDirectory()) {
        stack.push(abs);
      } else if (entry.isFile() && entry.name.endsWith('.dart')) {
        result.push(abs);
      }
    }
  }
  return result;
}

test('REAL-EXT-41: real workspace v1.3 full matrix covers mp retention, legacy v1.2 auto-pruning, monorepo CI and brand mode with zero AppID leak', async () => {
  const realRoot = path.resolve(import.meta.dirname, '..', '..', '..');
  if (!fs.existsSync(path.join(realRoot, 'ateng-solid-mp'))) {
    return;
  }

  const bashBin = resolveBashForTest();
  const dirFullMp = makeTempDir('solid-real-v13-full-mp-');
  const dirLegacyCore = makeTempDir('solid-real-v13-legacy-v12-');
  const dirMonoMp = makeTempDir('solid-real-v13-mono-mp-');
  const dirBrandMp = makeTempDir('solid-real-v13-brand-mp-');
  const legacyManifestPath = path.join(os.tmpdir(), `solid-legacy-v12-${Date.now()}.json`);

  try {
    copyRealWorkspaceWithoutHeavyDirs(realRoot, dirFullMp);
    copyRealWorkspaceWithoutHeavyDirs(realRoot, dirLegacyCore);
    copyRealWorkspaceWithoutHeavyDirs(realRoot, dirMonoMp);
    copyRealWorkspaceWithoutHeavyDirs(realRoot, dirBrandMp);

    fs.writeFileSync(
      legacyManifestPath,
      JSON.stringify({
        schemaVersion: '1.2',
        mode: 'full',
        topology: 'polyrepo',
        serverMode: 'monolith',
        adminWebVariant: 'admin-web',
        extensions: 'none',
        projectSlug: 'acme-core',
        javaPackage: 'com.acme.core',
        brandShortName: 'Acme Core',
        appTitle: 'Acme 内核后台',
      }),
      'utf8',
    );

    const prevCwd = process.cwd();
    let resFullMp;
    let resLegacyCore;
    let resMonoMp;
    let resBrandMp;
    try {
      process.chdir(dirFullMp);
      resFullMp = await runCli([
        '--mode',
        'full',
        '--topology',
        'polyrepo',
        '--server-mode',
        'monolith',
        '--admin-web',
        'admin-web',
        '--mp',
        'mp',
        '--extensions',
        'member,mall',
        '--keep-e2e',
        '--slug',
        'acme-shop',
        '--package',
        'com.acme.shop',
        '--brand',
        'Acme Shop',
        '--title',
        'Acme 后台',
        '--primary-color',
        '#0f766e',
        '--mp-appid',
        'wx0123456789abcdef',
        '--allow-prerelease',
        '--force',
        '--no-verify',
        '--json',
      ]);

      process.chdir(dirLegacyCore);
      resLegacyCore = await runCli([
        '--config',
        legacyManifestPath,
        '--keep-e2e',
        '--allow-prerelease',
        '--force',
        '--no-verify',
        '--json',
      ]);

      process.chdir(dirMonoMp);
      resMonoMp = await runCli([
        '--mode',
        'full',
        '--topology',
        'monorepo',
        '--server-mode',
        'monolith',
        '--admin-web',
        'admin-web',
        '--mp',
        'mp',
        '--extensions',
        'member,mall',
        '--slug',
        'acme-mono',
        '--package',
        'com.acme.mono',
        '--brand',
        'Acme Mono',
        '--title',
        'Acme 单仓后台',
        '--allow-prerelease',
        '--force',
        '--no-verify',
        '--json',
      ]);

      process.chdir(dirBrandMp);
      resBrandMp = await runCli([
        '--mode',
        'brand',
        '--topology',
        'polyrepo',
        '--server-mode',
        'monolith',
        '--admin-web',
        'admin-web',
        '--mp',
        'mp',
        '--extensions',
        'member,mall',
        '--slug',
        'acme-brand',
        '--brand',
        'Acme Brand',
        '--title',
        'Acme 换标后台',
        '--primary-color',
        '#0f766e',
        '--mp-appid',
        'wxabcdef0123456789',
        '--allow-prerelease',
        '--force',
        '--no-verify',
        '--json',
      ]);
    } finally {
      process.chdir(prevCwd);
    }

    // 1. 全端含 mp + member,mall + --keep-e2e + --mp-appid
    assert.equal(resFullMp.exitCode, 0);
    assert.equal(resFullMp.report.ok, true);
    assert.equal(resFullMp.report.schemaVersion, '1.6');
    assert.equal(resFullMp.report.stackProfile.mpVariant, 'mp');
    assert.equal(resFullMp.report.derivedIdentity.mpRepoName, 'acme-shop-mp');
    assert.equal(resFullMp.report.derivedIdentity.mpAppTitle, 'Acme Shop 商城');
    assert.equal(resFullMp.report.guardReport.foundationIntegrityOk, true);
    assert.deepEqual(resFullMp.report.guardReport.residualHits, []);
    assert.equal(JSON.stringify(resFullMp.report).includes('wx0123456789abcdef'), false);

    const mpFullDir = path.join(dirFullMp, 'acme-shop-mp');
    assert.equal(fs.existsSync(mpFullDir), true);
    assert.equal(fs.existsSync(path.join(mpFullDir, 'scripts', 'customize')), false);
    assert.equal(fs.existsSync(path.join(mpFullDir, 'LICENSE')), true);
    assert.equal(fs.existsSync(path.join(mpFullDir, 'NOTICE')), true);
    for (const rel of [
      '.env.example',
      '.env.development',
      '.env.production',
      'manifest.config.ts',
      'src/config/brand.ts',
    ]) {
      assert.equal(
        fs.readFileSync(path.join(mpFullDir, rel), 'utf8').includes('wx0123456789abcdef'),
        false,
        `${rel} 不得写入 wxAppId`,
      );
    }
    assert.match(fs.readFileSync(path.join(mpFullDir, '.env.local'), 'utf8'), /^VITE_WX_APPID=wx0123456789abcdef$/m);

    const brandTsFull = fs.readFileSync(path.join(mpFullDir, 'src', 'config', 'brand.ts'), 'utf8');
    assert.equal(brandTsFull.includes("shortName: 'Acme Shop'"), true);
    assert.equal(brandTsFull.includes("appTitle: 'Acme Shop 商城'"), true);
    assert.equal(brandTsFull.includes("storagePrefix: 'acme-shop-mp'"), true);
    assert.equal(brandTsFull.includes("markMode: 'monogram'"), true);
    assert.equal(brandTsFull.includes("primary: '#0F766E'"), true);

    const mainScssFull = fs.readFileSync(path.join(mpFullDir, 'src', 'styles', 'main.scss'), 'utf8');
    assert.equal(mainScssFull.includes('--solid-mp-primary: #0f766e;'), true);
    assert.equal(mainScssFull.includes('--solid-mp-bg-canvas:'), true);
    for (const favRel of ['public/favicon.svg', 'src/static/favicon.svg']) {
      const svg = fs.readFileSync(path.join(mpFullDir, favRel), 'utf8');
      assert.equal(svg.includes('<rect'), false);
      assert.equal(svg.includes('#0f766e'), true);
    }

    const fullRuntimeSh = path.join(dirFullMp, 'scripts', 'acme-shop.sh');
    const fullRuntimeShText = fs.readFileSync(fullRuntimeSh, 'utf8');
    assert.equal(fullRuntimeShText.includes('MP_DIR'), true);
    assert.equal(fullRuntimeShText.includes('28002'), true);
    execFileSync(bashBin, ['-n', path.basename(fullRuntimeSh)], { cwd: path.dirname(fullRuntimeSh), stdio: 'pipe' });
    for (const rel of [...MEMBER_E2E_EXTRA_PATHS, ...MALL_E2E_EXTRA_PATHS]) {
      assert.equal(fs.existsSync(path.join(dirFullMp, rel)), true, `保留 member,mall 时应保留 ${rel}`);
    }

    // 2. 旧版 v1.2 清单隐式兼容收敛 + 全裁回纯内核 + --keep-e2e
    assert.equal(resLegacyCore.exitCode, 0);
    assert.equal(resLegacyCore.report.stackProfile.mpVariant, 'none');
    assert.equal(
      resLegacyCore.report.warnings.some(w => w.startsWith('MP_AUTO_PRUNED_WITHOUT_MEMBER')),
      true,
    );
    assert.equal(resLegacyCore.report.guardReport.foundationIntegrityOk, true);
    assert.deepEqual(resLegacyCore.report.guardReport.residualHits, []);
    assert.equal(fs.existsSync(path.join(dirLegacyCore, 'ateng-solid-mp')), false);
    const coreRuntimeSh = path.join(dirLegacyCore, 'scripts', 'acme-core.sh');
    const coreRuntimeShText = fs.readFileSync(coreRuntimeSh, 'utf8');
    assert.equal(coreRuntimeShText.includes('MP_DIR'), false);
    assert.equal(coreRuntimeShText.includes('28002'), false);
    execFileSync(bashBin, ['-n', path.basename(coreRuntimeSh)], { cwd: path.dirname(coreRuntimeSh), stdio: 'pipe' });
    for (const rel of [...MEMBER_E2E_EXTRA_PATHS, ...MALL_E2E_EXTRA_PATHS]) {
      assert.equal(fs.existsSync(path.join(dirLegacyCore, rel)), false, `全裁回纯内核时应删除 ${rel}`);
    }

    // 3. Monorepo 聚合含 mp
    assert.equal(resMonoMp.exitCode, 0);
    assert.equal(resMonoMp.report.guardReport.foundationIntegrityOk, true);
    assert.deepEqual(resMonoMp.report.guardReport.residualHits, []);
    const monoMpDir = path.join(dirMonoMp, 'acme-mono-mp');
    assert.equal(fs.existsSync(monoMpDir), true);
    assert.equal(fs.existsSync(path.join(monoMpDir, '.git')), false);
    assert.equal(fs.existsSync(path.join(monoMpDir, '.github')), false);
    assert.equal(fs.existsSync(path.join(monoMpDir, '.githooks')), false);
    assert.equal(fs.readFileSync(path.join(dirMonoMp, '.gitignore'), 'utf8').includes('/ateng-solid-mp/'), false);
    const monoCi = fs.readFileSync(path.join(dirMonoMp, '.github', 'workflows', 'ci.yml'), 'utf8');
    assert.equal(monoCi.includes('mp_changed'), true);
    assert.equal(monoCi.includes('acme-mono-mp/**'), true);
    assert.equal(monoCi.includes('mp-ci'), true);
    assert.equal(monoCi.includes('pnpm run check:size'), true);

    // 4. brand 轻度换标保留 mp + --mp-appid
    assert.equal(resBrandMp.exitCode, 0);
    assert.equal(resBrandMp.report.guardReport.foundationIntegrityOk, true);
    assert.deepEqual(resBrandMp.report.guardReport.residualHits, []);
    const brandMpDir = path.join(dirBrandMp, 'ateng-solid-mp');
    assert.equal(fs.existsSync(brandMpDir), true);
    const brandPkg = JSON.parse(fs.readFileSync(path.join(brandMpDir, 'package.json'), 'utf8'));
    assert.equal(brandPkg.name, 'ateng-solid-mp');
    const brandTs = fs.readFileSync(path.join(brandMpDir, 'src', 'config', 'brand.ts'), 'utf8');
    assert.equal(brandTs.includes("storagePrefix: 'solid-mp'"), true);
    assert.equal(brandTs.includes("appTitle: 'Acme Brand 商城'"), true);
    assert.equal(brandTs.includes("primary: '#0F766E'"), true);
    assert.match(fs.readFileSync(path.join(brandMpDir, '.env.local'), 'utf8'), /^VITE_WX_APPID=wxabcdef0123456789$/m);
    for (const rel of ['.env.example', '.env.development', '.env.production']) {
      assert.equal(fs.readFileSync(path.join(brandMpDir, rel), 'utf8').includes('wxabcdef0123456789'), false);
    }
  } finally {
    fs.rmSync(legacyManifestPath, { force: true });
    fs.rmSync(dirFullMp, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    fs.rmSync(dirLegacyCore, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    fs.rmSync(dirMonoMp, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    fs.rmSync(dirBrandMp, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  }
});

test('REAL-EXT-42: real single-mp standalone repo rejects --extensions none, prunes mall cleanly and passes typecheck/test/build', async () => {
  const realMpRoot = path.resolve(import.meta.dirname, '..', '..', '..', 'ateng-solid-mp');
  if (!fs.existsSync(realMpRoot)) {
    return;
  }

  const tmpMpBad = makeTempDir('solid-real-single-mp-bad-');
  const tmpMpPruned = makeTempDir('solid-real-single-mp-member-');
  const tmpNodeModules = path.join(tmpMpPruned, 'node_modules');
  const realNodeModules = path.join(realMpRoot, 'node_modules');
  let linkedNodeModules = false;

  try {
    copyRealSingleRepoWithoutHeavyDirs(realMpRoot, tmpMpBad);
    copyRealSingleRepoWithoutHeavyDirs(realMpRoot, tmpMpPruned);

    // 1. 禁止 --extensions none
    const badRes = await runCli([
      '--cwd',
      tmpMpBad,
      '--mode',
      'full',
      '--topology',
      'single',
      '--extensions',
      'none',
      '--slug',
      'nova-member',
      '--brand',
      'Nova',
      '--force',
      '--no-verify',
      '--json',
    ]);
    assert.equal(badRes.exitCode, 1);
    assert.equal(badRes.report.errors.some(err => err.includes('member')), true);

    // 2. --extensions member 单裁商城保留纯会员壳 + --mp-appid
    const okRes = await runCli([
      '--cwd',
      tmpMpPruned,
      '--mode',
      'full',
      '--topology',
      'single',
      '--extensions',
      'member',
      '--slug',
      'nova-member',
      '--brand',
      'Nova',
      '--mp-appid',
      'wx1122334455667788',
      '--force',
      '--no-verify',
      '--json',
    ]);
    assert.equal(okRes.exitCode, 0);
    assert.equal(okRes.report.ok, true);
    assert.equal(okRes.report.schemaVersion, '1.6');
    assert.equal(okRes.report.derivedIdentity.mpAppTitle, 'Nova');
    assert.equal(okRes.report.derivedIdentity.mpRepoName, 'nova-member-mp');
    assert.equal(okRes.report.guardReport.foundationIntegrityOk, true);
    assert.deepEqual(okRes.report.guardReport.residualHits, []);
    assert.equal(JSON.stringify(okRes.report).includes('wx1122334455667788'), false);

    for (const removedRel of [
      'src/pages/category',
      'src/pages/cart',
      'src/pages-mall',
      'src/api/mall.ts',
      'src/stores/cart.ts',
      'src/utils/sku.ts',
      '__tests__/cart.spec.ts',
      '__tests__/sku-selector.spec.ts',
      '__tests__/checkout-and-pay.spec.ts',
      '__tests__/fulfillment-and-after-sale.spec.ts',
      'src/pages.json',
      'src/manifest.json',
      'src/types/uni-pages.d.ts',
    ]) {
      assert.equal(fs.existsSync(path.join(tmpMpPruned, removedRel)), false, `单裁商城后应移除 ${removedRel}`);
    }
    for (const keptRel of [
      '__tests__/brand.spec.ts',
      '__tests__/tabbar.spec.ts',
      '__tests__/auth.spec.ts',
      '__tests__/tenant.spec.ts',
    ]) {
      assert.equal(fs.existsSync(path.join(tmpMpPruned, keptRel)), true, `单裁商城后应保留 ${keptRel}`);
    }
    for (const fencedRel of [
      'vite.config.ts',
      'pages.config.ts',
      'scripts/ensure-base-files.mjs',
      'src/tabbar/config.ts',
      'src/App.vue',
      'src/pages/home/index.vue',
      'src/pages/mine/index.vue',
    ]) {
      assert.equal(
        /EXT:MALL:(?:START|END)/.test(fs.readFileSync(path.join(tmpMpPruned, fencedRel), 'utf8')),
        false,
        `${fencedRel} 不得残留 EXT:MALL 围栏`,
      );
    }
    assert.match(fs.readFileSync(path.join(tmpMpPruned, '.env.local'), 'utf8'), /^VITE_WX_APPID=wx1122334455667788$/m);
    for (const envRel of ['.env.example', '.env.development', '.env.production']) {
      assert.equal(fs.readFileSync(path.join(tmpMpPruned, envRel), 'utf8').includes('wx1122334455667788'), false);
    }

    // 3. 若真实仓已安装依赖，复用只读 node_modules 实际验证 typecheck / test / build（含 check:size）
    if (fs.existsSync(realNodeModules)) {
      fs.symlinkSync(realNodeModules, tmpNodeModules, process.platform === 'win32' ? 'junction' : 'dir');
      linkedNodeModules = true;
      for (const script of ['typecheck', 'test', 'build']) {
        execFileSync('pnpm', ['--config.verify-deps-before-run=false', 'run', script], {
          cwd: tmpMpPruned,
          stdio: 'pipe',
          shell: process.platform === 'win32',
        });
      }
    }
  } finally {
    if (linkedNodeModules) {
      try {
        fs.unlinkSync(tmpNodeModules);
      } catch {
        // 忽略解绑异常
      }
    }
    fs.rmSync(tmpMpBad, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    fs.rmSync(tmpMpPruned, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  }
});

test('REAL-EXT-43: real workspace v1.4 full matrix covers dry-run e2e delete list, polyrepo app retention, legacy v1.3 auto-pruning, monorepo app-ci and brand mode', async () => {
  const realRoot = path.resolve(import.meta.dirname, '..', '..', '..');
  if (!fs.existsSync(path.join(realRoot, 'ateng-solid-app'))) {
    return;
  }

  const bashBin = resolveBashForTest();
  const dirDryRun = makeTempDir('solid-real-v14-dry-');
  const dirFullApp = makeTempDir('solid-real-v14-full-app-');
  const dirLegacyCore = makeTempDir('solid-real-v14-legacy-v13-');
  const dirMonoApp = makeTempDir('solid-real-v14-mono-app-');
  const dirBrandApp = makeTempDir('solid-real-v14-brand-app-');
  const legacyManifestPath = path.join(os.tmpdir(), `solid-legacy-v13-${Date.now()}.json`);
  const nativeAppE2ePaths = [
    'e2e/src/mocks/native-app-social-mock-server.ts',
    'e2e/tests/unit/native-app-social-mock-server.spec.ts',
    'e2e/tests/e2e/ext-member-app.spec.ts',
    'e2e/tests/e2e/ext-mall-app.spec.ts',
  ];

  try {
    copyRealWorkspaceWithoutHeavyDirs(realRoot, dirDryRun);
    copyRealWorkspaceWithoutHeavyDirs(realRoot, dirFullApp);
    copyRealWorkspaceWithoutHeavyDirs(realRoot, dirLegacyCore);
    copyRealWorkspaceWithoutHeavyDirs(realRoot, dirMonoApp);
    copyRealWorkspaceWithoutHeavyDirs(realRoot, dirBrandApp);

    fs.writeFileSync(
      legacyManifestPath,
      JSON.stringify({
        schemaVersion: '1.3',
        mode: 'full',
        topology: 'polyrepo',
        serverMode: 'monolith',
        adminWebVariant: 'admin-web',
        extensions: 'none',
        projectSlug: 'acme-core',
        javaPackage: 'com.acme.core',
        brandShortName: 'Acme Core',
        appTitle: 'Acme 内核后台',
      }),
      'utf8',
    );

    const prevCwd = process.cwd();
    let resDryRun;
    let resFullApp;
    let resLegacyCore;
    let resMonoApp;
    let resBrandApp;
    try {
      // 1. --dry-run --json 核验原生 App e2e 扩展删除清册
      process.chdir(dirDryRun);
      resDryRun = await runCli([
        '--dry-run',
        '--mode',
        'full',
        '--topology',
        'polyrepo',
        '--server-mode',
        'monolith',
        '--admin-web',
        'admin-web',
        '--mp',
        'none',
        '--app',
        'none',
        '--extensions',
        'none',
        '--keep-e2e',
        '--slug',
        'acme-dry',
        '--package',
        'com.acme.dry',
        '--brand',
        'Acme Dry',
        '--title',
        'Acme Dry 后台',
        '--allow-prerelease',
        '--force',
        '--no-verify',
        '--json',
      ]);

      // 2. 全端 polyrepo 含 --app app + member,mall + --keep-e2e + --primary-color
      process.chdir(dirFullApp);
      resFullApp = await runCli([
        '--mode',
        'full',
        '--topology',
        'polyrepo',
        '--server-mode',
        'monolith',
        '--admin-web',
        'admin-web',
        '--mp',
        'none',
        '--app',
        'app',
        '--extensions',
        'member,mall',
        '--keep-e2e',
        '--slug',
        'acme-nova',
        '--package',
        'com.acme.nova',
        '--brand',
        'Acme Nova',
        '--title',
        'Acme 后台',
        '--primary-color',
        '#0f766e',
        '--allow-prerelease',
        '--force',
        '--no-verify',
        '--json',
      ]);

      // 3. 旧 v1.3 清单排除 member 隐式收敛 app/mp + --keep-e2e
      process.chdir(dirLegacyCore);
      resLegacyCore = await runCli([
        '--config',
        legacyManifestPath,
        '--keep-e2e',
        '--allow-prerelease',
        '--force',
        '--no-verify',
        '--json',
      ]);

      // 4. Monorepo 聚合含 --app app + member,mall（断言 app-ci 且不含 macos-latest）
      process.chdir(dirMonoApp);
      resMonoApp = await runCli([
        '--mode',
        'full',
        '--topology',
        'monorepo',
        '--server-mode',
        'monolith',
        '--admin-web',
        'admin-web',
        '--mp',
        'none',
        '--app',
        'app',
        '--extensions',
        'member,mall',
        '--slug',
        'acme-mono',
        '--package',
        'com.acme.mono',
        '--brand',
        'Acme Mono',
        '--title',
        'Acme 单仓后台',
        '--allow-prerelease',
        '--force',
        '--no-verify',
        '--json',
      ]);

      // 5. brand 轻度换标保留 --app app
      process.chdir(dirBrandApp);
      resBrandApp = await runCli([
        '--mode',
        'brand',
        '--topology',
        'polyrepo',
        '--server-mode',
        'monolith',
        '--admin-web',
        'admin-web',
        '--mp',
        'none',
        '--app',
        'app',
        '--extensions',
        'member,mall',
        '--slug',
        'acme-brand',
        '--brand',
        'Acme Brand',
        '--title',
        'Acme 换标后台',
        '--primary-color',
        '#0f766e',
        '--allow-prerelease',
        '--force',
        '--no-verify',
        '--json',
      ]);
    } finally {
      process.chdir(prevCwd);
    }

    // 断言 1：dry-run 删除清册完整覆盖全部 member/mall E2E 资产且不改磁盘
    assert.equal(resDryRun.exitCode, 0);
    assert.equal(resDryRun.report.ok, true);
    assert.equal(resDryRun.report.dryRun, true);
    assert.equal(resDryRun.report.schemaVersion, '1.6');
    const dryFileDeletes = new Set(resDryRun.report.plannedOps.fileDeletes);
    for (const rel of [...MEMBER_E2E_EXTRA_PATHS, ...MALL_E2E_EXTRA_PATHS]) {
      assert.equal(dryFileDeletes.has(rel), true, `dry-run 删除清册应包含 ${rel}`);
      assert.equal(fs.existsSync(path.join(dirDryRun, rel)), true, `dry-run 不得真实删除 ${rel}`);
    }
    for (const rel of nativeAppE2ePaths) {
      assert.equal(dryFileDeletes.has(rel), true, `dry-run 应精准计划删除原生 App E2E 资产 ${rel}`);
    }

    // 断言 2：全端 polyrepo 保留原生 App
    assert.equal(resFullApp.exitCode, 0);
    assert.equal(resFullApp.report.ok, true);
    assert.equal(resFullApp.report.schemaVersion, '1.6');
    assert.equal(resFullApp.report.stackProfile.appVariant, 'app');
    assert.equal(resFullApp.report.derivedIdentity.appRepoName, 'acme-nova-app');
    assert.equal(resFullApp.report.derivedIdentity.appDartPackage, 'acme_nova_app');
    assert.equal(resFullApp.report.derivedIdentity.appDisplayName, 'Acme Nova 商城');
    assert.equal(resFullApp.report.derivedIdentity.appId, 'com.acme.nova.app');
    assert.equal(resFullApp.report.derivedIdentity.appAndroidId, 'com.acme.nova.app');
    assert.equal(resFullApp.report.derivedIdentity.appIosBundleId, 'com.acme.nova.app');
    assert.equal(resFullApp.report.derivedIdentity.appUrlScheme, 'acmenova');
    assert.equal(resFullApp.report.guardReport.foundationIntegrityOk, true);
    assert.deepEqual(resFullApp.report.guardReport.residualHits, []);

    const appFullDir = path.join(dirFullApp, 'acme-nova-app');
    assert.equal(fs.existsSync(appFullDir), true);
    assert.equal(fs.existsSync(path.join(appFullDir, 'scripts', 'customize')), false);
    assert.equal(fs.existsSync(path.join(appFullDir, 'LICENSE')), true);
    assert.equal(fs.existsSync(path.join(appFullDir, 'NOTICE')), false);
    assert.equal(fs.existsSync(path.join(appFullDir, 'pubspec.lock')), false);

    const fullPubspec = fs.readFileSync(path.join(appFullDir, 'pubspec.yaml'), 'utf8');
    assert.match(fullPubspec, /^name:\s*acme_nova_app\s*$/m);
    assert.equal(fullPubspec.includes('tobias:'), true);
    assert.equal(fullPubspec.includes('share_plus:'), true);

    const fullGradle = fs.readFileSync(path.join(appFullDir, 'android', 'app', 'build.gradle.kts'), 'utf8');
    assert.equal(fullGradle.includes('namespace = "com.acme.nova.app"'), true);
    assert.equal(fullGradle.includes('applicationId = "com.acme.nova.app"'), true);

    const movedMainActivity = path.join(
      appFullDir,
      'android',
      'app',
      'src',
      'main',
      'kotlin',
      'com',
      'acme',
      'nova',
      'app',
      'MainActivity.kt',
    );
    const oldMainActivityDir = path.join(
      appFullDir,
      'android',
      'app',
      'src',
      'main',
      'kotlin',
      'io',
      'github',
      'atengk',
    );
    assert.equal(fs.existsSync(movedMainActivity), true, 'Android MainActivity.kt 应物理迁包至 com/acme/nova/app');
    assert.equal(fs.existsSync(oldMainActivityDir), false, '迁移后应清理旧 io/github/atengk 空目录树');
    assert.match(fs.readFileSync(movedMainActivity, 'utf8'), /^package com\.acme\.nova\.app\s*$/m);

    const fullManifest = fs.readFileSync(
      path.join(appFullDir, 'android', 'app', 'src', 'main', 'AndroidManifest.xml'),
      'utf8',
    );
    assert.equal(fullManifest.includes('android:label="Acme Nova 商城"'), true);
    assert.equal(fullManifest.includes('<data android:scheme="acmenova" />'), true);

    const fullPbx = fs.readFileSync(path.join(appFullDir, 'ios', 'Runner.xcodeproj', 'project.pbxproj'), 'utf8');
    assert.equal((fullPbx.match(/PRODUCT_BUNDLE_IDENTIFIER = com\.acme\.nova\.app;/g) || []).length, 3);
    assert.equal(
      (fullPbx.match(/PRODUCT_BUNDLE_IDENTIFIER = com\.acme\.nova\.app\.RunnerTests;/g) || []).length,
      3,
    );
    assert.equal(fullPbx.includes('io.github.atengk.solid.app'), false);

    const fullPlist = fs.readFileSync(path.join(appFullDir, 'ios', 'Runner', 'Info.plist'), 'utf8');
    assert.match(fullPlist, /<key>CFBundleDisplayName<\/key>\s*<string>Acme Nova 商城<\/string>/);
    assert.match(fullPlist, /<key>CFBundleName<\/key>\s*<string>acme_nova_app<\/string>/);
    assert.match(fullPlist, /<key>CFBundleURLName<\/key>\s*<string>com\.acme\.nova\.app<\/string>/);
    assert.match(fullPlist, /<key>CFBundleURLSchemes<\/key>\s*<array>\s*<string>acmenova<\/string>/);

    const entitlementsPath = path.join(appFullDir, 'ios', 'Runner', 'Runner.entitlements');
    if (fs.existsSync(entitlementsPath)) {
      assert.equal(fs.readFileSync(entitlementsPath, 'utf8').includes('applinks:example.com'), true);
    }

    const brandDartFull = fs.readFileSync(path.join(appFullDir, 'lib', 'core', 'config', 'brand_config.dart'), 'utf8');
    assert.equal(brandDartFull.includes("shortName: 'Acme Nova'"), true);
    assert.equal(brandDartFull.includes("appTitle: 'Acme Nova 商城'"), true);
    assert.equal(brandDartFull.includes("storagePrefix: 'acme_nova_app'"), true);
    assert.equal(brandDartFull.includes("urlScheme: 'acmenova'"), true);
    assert.equal(brandDartFull.includes("defaultPackageName: 'com.acme.nova.app'"), true);
    assert.equal(brandDartFull.includes('markMode: BrandMarkMode.monogram'), true);
    assert.equal(brandDartFull.includes('primaryColorLight: Color(0xFF0F766E)'), true);

    for (const arbRel of ['lib/l10n/app_zh.arb', 'lib/l10n/app_en.arb']) {
      assert.equal(fs.readFileSync(path.join(appFullDir, arbRel), 'utf8').includes('"appTitle": "Acme Nova 商城"'), true);
    }
    for (const l10nDartRel of ['lib/l10n/app_localizations_zh.dart', 'lib/l10n/app_localizations_en.dart']) {
      assert.equal(
        fs.readFileSync(path.join(appFullDir, l10nDartRel), 'utf8').includes("String get appTitle => 'Acme Nova 商城';"),
        true,
      );
    }
    assert.equal(
      fs.readFileSync(path.join(appFullDir, 'lib', 'l10n', 'app_localizations.dart'), 'utf8').includes("/// **'Acme Nova 商城'**"),
      true,
    );

    const fullRuntimeSh = path.join(dirFullApp, 'scripts', 'acme-nova.sh');
    assert.equal(fs.readFileSync(fullRuntimeSh, 'utf8').includes('APP_DIR'), true);
    execFileSync(bashBin, ['-n', path.basename(fullRuntimeSh)], { cwd: path.dirname(fullRuntimeSh), stdio: 'pipe' });
    for (const rel of [...MEMBER_E2E_EXTRA_PATHS, ...MALL_E2E_EXTRA_PATHS]) {
      assert.equal(fs.existsSync(path.join(dirFullApp, rel)), true, `保留 member,mall 时应保留 ${rel}`);
    }

    // 断言 3：旧 v1.3 清单排除 member 隐式收敛 app/mp 并清理全部 member/mall E2E 资产
    assert.equal(resLegacyCore.exitCode, 0);
    assert.equal(resLegacyCore.report.stackProfile.appVariant, 'none');
    assert.equal(resLegacyCore.report.stackProfile.mpVariant, 'none');
    assert.equal(
      resLegacyCore.report.warnings.some(w => w.startsWith('APP_AUTO_PRUNED_WITHOUT_MEMBER')),
      true,
    );
    assert.equal(
      resLegacyCore.report.warnings.some(w => w.startsWith('MP_AUTO_PRUNED_WITHOUT_MEMBER')),
      true,
    );
    assert.equal(resLegacyCore.report.guardReport.foundationIntegrityOk, true);
    assert.deepEqual(resLegacyCore.report.guardReport.residualHits, []);
    assert.equal(fs.existsSync(path.join(dirLegacyCore, 'ateng-solid-app')), false);
    const coreRuntimeSh = path.join(dirLegacyCore, 'scripts', 'acme-core.sh');
    assert.equal(fs.readFileSync(coreRuntimeSh, 'utf8').includes('APP_DIR'), false);
    execFileSync(bashBin, ['-n', path.basename(coreRuntimeSh)], { cwd: path.dirname(coreRuntimeSh), stdio: 'pipe' });
    for (const rel of [...MEMBER_E2E_EXTRA_PATHS, ...MALL_E2E_EXTRA_PATHS]) {
      assert.equal(fs.existsSync(path.join(dirLegacyCore, rel)), false, `全裁回纯内核时应删除 ${rel}`);
    }

    // 断言 4：Monorepo 聚合含 app + app-ci 且严禁 macos-latest
    assert.equal(resMonoApp.exitCode, 0);
    assert.equal(resMonoApp.report.guardReport.foundationIntegrityOk, true);
    assert.deepEqual(resMonoApp.report.guardReport.residualHits, []);
    const monoAppDir = path.join(dirMonoApp, 'acme-mono-app');
    assert.equal(fs.existsSync(monoAppDir), true);
    assert.equal(fs.existsSync(path.join(monoAppDir, '.git')), false);
    assert.equal(fs.existsSync(path.join(monoAppDir, '.github')), false);
    assert.equal(fs.existsSync(path.join(monoAppDir, '.githooks')), false);
    const monoGitignore = fs.readFileSync(path.join(dirMonoApp, '.gitignore'), 'utf8');
    assert.equal(monoGitignore.includes('/ateng-solid-app/'), false);
    assert.equal(monoGitignore.includes('.dart_tool/'), true);
    const monoCi = fs.readFileSync(path.join(dirMonoApp, '.github', 'workflows', 'ci.yml'), 'utf8');
    assert.equal(monoCi.includes('app_changed'), true);
    assert.equal(monoCi.includes('acme-mono-app/**'), true);
    assert.equal(monoCi.includes('app-ci'), true);
    assert.equal(monoCi.includes('subosito/flutter-action'), true);
    assert.equal(monoCi.includes('check-mall-prune.sh'), true);
    assert.equal(monoCi.includes('macos-latest'), false, 'Monorepo 默认 CI 模板不得硬塞高成本 macos-latest');

    // 断言 5：brand 轻度换标保留原生 App 原厂工程标识与 pubspec.lock
    assert.equal(resBrandApp.exitCode, 0);
    assert.equal(resBrandApp.report.guardReport.foundationIntegrityOk, true);
    assert.deepEqual(resBrandApp.report.guardReport.residualHits, []);
    const brandAppDir = path.join(dirBrandApp, 'ateng-solid-app');
    assert.equal(fs.existsSync(brandAppDir), true);
    assert.equal(fs.existsSync(path.join(brandAppDir, 'pubspec.lock')), true);
    assert.match(fs.readFileSync(path.join(brandAppDir, 'pubspec.yaml'), 'utf8'), /^name:\s*ateng_solid_app\s*$/m);
    const brandDart = fs.readFileSync(path.join(brandAppDir, 'lib', 'core', 'config', 'brand_config.dart'), 'utf8');
    assert.equal(brandDart.includes("shortName: 'Acme Brand'"), true);
    assert.equal(brandDart.includes("appTitle: 'Acme Brand 商城'"), true);
    assert.equal(brandDart.includes("storagePrefix: 'solid_app'"), true);
    assert.equal(brandDart.includes("urlScheme: 'atengsolid'"), true);
    assert.equal(brandDart.includes("defaultPackageName: 'io.github.atengk.solid.app'"), true);
    assert.equal(brandDart.includes('primaryColorLight: Color(0xFF0F766E)'), true);
    assert.equal(brandDart.includes('markMode: BrandMarkMode.monogram'), true);
  } finally {
    fs.rmSync(legacyManifestPath, { force: true });
    fs.rmSync(dirDryRun, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    fs.rmSync(dirFullApp, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    fs.rmSync(dirLegacyCore, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    fs.rmSync(dirMonoApp, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    fs.rmSync(dirBrandApp, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  }
});

test('REAL-EXT-44: real single-app standalone repo supports --logo custom assets, independent Android/iOS IDs, mall pruning and adaptive Flutter verify', async () => {
  const realAppRoot = path.resolve(import.meta.dirname, '..', '..', '..', 'ateng-solid-app');
  if (!fs.existsSync(realAppRoot)) {
    return;
  }

  const tmpAppFullLogo = makeTempDir('solid-real-single-app-logo-');
  const tmpAppPruned = makeTempDir('solid-real-single-app-member-');
  const tmpLogoPng = path.join(os.tmpdir(), `solid-logo-1x1-${Date.now()}.png`);
  // 合法最小 1x1 透明 PNG
  const tinyPngBase64 =
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=';

  try {
    fs.writeFileSync(tmpLogoPng, Buffer.from(tinyPngBase64, 'base64'));
    copyRealSingleRepoWithoutHeavyDirs(realAppRoot, tmpAppFullLogo);
    copyRealSingleRepoWithoutHeavyDirs(realAppRoot, tmpAppPruned);

    // 预置模拟本地忽略配置，核验脱壳不得覆写或误报
    const localDefinesContent = '{"API_BASE_URL":"https://placeholder.example.com"}\n';
    const localKeyPropsContent = 'storePassword=PLACEHOLDER_STORE_PASS\nkeyAlias=placeholder\n';
    writeFile(path.join(tmpAppFullLogo, 'config', 'dart_defines.local.json'), localDefinesContent);
    writeFile(path.join(tmpAppFullLogo, 'android', 'key.properties'), localKeyPropsContent);

    // 1. single-app 全量保留 + --logo + 双端独立 ID 覆写 + 本地凭据保护
    const logoRes = await runCli([
      '--cwd',
      tmpAppFullLogo,
      '--mode',
      'full',
      '--topology',
      'single',
      '--extensions',
      'member,mall',
      '--slug',
      'nova-shop',
      '--brand',
      'Nova',
      '--primary-color',
      '#0f766e',
      '--app-android-id',
      'com.nova_corp.shop_app',
      '--app-ios-bundle-id',
      'com.nova-corp.shop-app',
      '--app-scheme',
      'novashop',
      '--logo',
      tmpLogoPng,
      '--force',
      '--no-verify',
      '--json',
    ]);
    assert.equal(logoRes.exitCode, 0);
    assert.equal(logoRes.report.ok, true);
    assert.equal(logoRes.report.schemaVersion, '1.6');
    assert.equal(logoRes.report.guardReport.foundationIntegrityOk, true);
    assert.deepEqual(logoRes.report.guardReport.residualHits, []);
    assert.equal(fs.existsSync(path.join(tmpAppFullLogo, 'assets', 'brand', 'logo.png')), true);
    assert.equal(fs.existsSync(path.join(tmpAppFullLogo, 'scripts', 'customize')), false);
    assert.equal(fs.existsSync(path.join(tmpAppFullLogo, 'LICENSE')), true);
    assert.equal(fs.existsSync(path.join(tmpAppFullLogo, 'NOTICE')), false);

    const logoBrandDart = fs.readFileSync(
      path.join(tmpAppFullLogo, 'lib', 'core', 'config', 'brand_config.dart'),
      'utf8',
    );
    assert.equal(logoBrandDart.includes('markMode: BrandMarkMode.custom'), true);
    assert.equal(logoBrandDart.includes("customLogoAsset: 'assets/brand/logo.png'"), true);
    assert.equal(logoBrandDart.includes("defaultPackageName: 'com.nova_corp.shop_app'"), true);
    assert.equal(logoBrandDart.includes("urlScheme: 'novashop'"), true);

    const logoGradle = fs.readFileSync(path.join(tmpAppFullLogo, 'android', 'app', 'build.gradle.kts'), 'utf8');
    assert.equal(logoGradle.includes('namespace = "com.nova_corp.shop_app"'), true);
    assert.equal(logoGradle.includes('applicationId = "com.nova_corp.shop_app"'), true);
    assert.equal(
      fs.existsSync(
        path.join(
          tmpAppFullLogo,
          'android',
          'app',
          'src',
          'main',
          'kotlin',
          'com',
          'nova_corp',
          'shop_app',
          'MainActivity.kt',
        ),
      ),
      true,
    );
    assert.equal(
      fs.existsSync(
        path.join(tmpAppFullLogo, 'android', 'app', 'src', 'main', 'kotlin', 'io', 'github', 'atengk'),
      ),
      false,
    );

    const logoPbx = fs.readFileSync(
      path.join(tmpAppFullLogo, 'ios', 'Runner.xcodeproj', 'project.pbxproj'),
      'utf8',
    );
    assert.equal((logoPbx.match(/PRODUCT_BUNDLE_IDENTIFIER = com\.nova-corp\.shop-app;/g) || []).length, 3);
    assert.equal(
      (logoPbx.match(/PRODUCT_BUNDLE_IDENTIFIER = com\.nova-corp\.shop-app\.RunnerTests;/g) || []).length,
      3,
    );
    assert.equal(logoPbx.includes('io.github.atengk.solid.app'), false);

    const logoPlist = fs.readFileSync(path.join(tmpAppFullLogo, 'ios', 'Runner', 'Info.plist'), 'utf8');
    assert.match(logoPlist, /<key>CFBundleDisplayName<\/key>\s*<string>Nova 商城<\/string>/);
    assert.match(logoPlist, /<key>CFBundleName<\/key>\s*<string>nova_shop_app<\/string>/);

    const logoDeployDoc = fs.readFileSync(path.join(tmpAppFullLogo, 'docs', 'deployment.md'), 'utf8');
    assert.equal(logoDeployDoc.includes('nova-shop-app'), true);
    assert.equal(logoDeployDoc.includes('ateng-solid'), false);
    assert.equal(logoDeployDoc.includes('scripts/nova-shop.sh'), true);
    assert.match(logoPlist, /<key>CFBundleURLName<\/key>\s*<string>com\.nova-corp\.shop-app<\/string>/);
    assert.match(logoPlist, /<key>CFBundleURLSchemes<\/key>\s*<array>\s*<string>novashop<\/string>/);
    const logoEntitlements = path.join(tmpAppFullLogo, 'ios', 'Runner', 'Runner.entitlements');
    if (fs.existsSync(logoEntitlements)) {
      assert.equal(fs.readFileSync(logoEntitlements, 'utf8').includes('applinks:example.com'), true);
    }

    assert.equal(
      fs.readFileSync(path.join(tmpAppFullLogo, 'config', 'dart_defines.local.json'), 'utf8'),
      localDefinesContent,
    );
    assert.equal(
      fs.readFileSync(path.join(tmpAppFullLogo, 'android', 'key.properties'), 'utf8'),
      localKeyPropsContent,
    );
    assert.equal(
      logoRes.report.warnings.some(w => w.includes('dart_defines.local.json')),
      true,
    );
    assert.equal(
      logoRes.report.warnings.some(w => w.includes('key.properties')),
      true,
    );

    // 2. single-app --extensions member 单裁商城 + 无 --logo 降级 monogram
    const prunedRes = await runCli([
      '--cwd',
      tmpAppPruned,
      '--mode',
      'full',
      '--topology',
      'single',
      '--extensions',
      'member',
      '--slug',
      'nova-member',
      '--brand',
      'Nova',
      '--app-id',
      'com.nova.member.app',
      '--force',
      '--no-verify',
      '--json',
    ]);
    assert.equal(prunedRes.exitCode, 0);
    assert.equal(prunedRes.report.ok, true);
    assert.equal(prunedRes.report.derivedIdentity.appDisplayName, 'Nova');
    assert.equal(prunedRes.report.guardReport.foundationIntegrityOk, true);
    assert.deepEqual(prunedRes.report.guardReport.residualHits, []);

    for (const removedRel of [
      'lib/features/mall',
      'test/features/mall',
      'test/live/live_mall_smoke_test.dart',
      'pubspec.lock',
    ]) {
      assert.equal(fs.existsSync(path.join(tmpAppPruned, removedRel)), false, `单裁商城后应移除 ${removedRel}`);
    }

    const prunedPubspec = fs.readFileSync(path.join(tmpAppPruned, 'pubspec.yaml'), 'utf8');
    assert.match(prunedPubspec, /^name:\s*nova_member_app\s*$/m);
    assert.equal(/tobias|share_plus|EXT:MALL/.test(prunedPubspec), false);

    for (const fencedRel of [
      'lib/app/mall_wiring.dart',
      'lib/app/router/app_routes.dart',
      'lib/app/router/app_router.dart',
      'lib/features/member/providers/legal_docs_provider.dart',
    ]) {
      const text = fs.readFileSync(path.join(tmpAppPruned, fencedRel), 'utf8');
      assert.equal(/EXT:MALL:(?:START|END)/.test(text), false, `${fencedRel} 不得残留 EXT:MALL 围栏`);
      assert.equal(text.includes('features/mall/'), false, `${fencedRel} 不得残留商城导入`);
    }

    for (const subDir of ['lib', 'test']) {
      for (const dartFile of listDartFilesRecursive(path.join(tmpAppPruned, subDir))) {
        assert.equal(
          fs.readFileSync(dartFile, 'utf8').includes('package:ateng_solid_app/'),
          false,
          `${dartFile} 不得残留 package:ateng_solid_app/ 导入`,
        );
      }
    }

    const prunedBrandDart = fs.readFileSync(
      path.join(tmpAppPruned, 'lib', 'core', 'config', 'brand_config.dart'),
      'utf8',
    );
    assert.equal(prunedBrandDart.includes('markMode: BrandMarkMode.monogram'), true);
    assert.equal(prunedBrandDart.includes("customLogoAsset: ''"), true);

    // 3. 环境自适应真实 Flutter 验证（纯 Node CI 无 Flutter 或显式跳过环境变量时自动放行）
    const flutterBin = resolveFlutterForTest();
    if (flutterBin) {
      for (const args of [
        ['pub', 'get'],
        ['analyze', '--fatal-infos'],
        ['test', '--exclude-tags', 'live-backend'],
      ]) {
        execFileSync(flutterBin, args, {
          cwd: tmpAppPruned,
          stdio: 'pipe',
          shell: process.platform === 'win32',
        });
      }
    }
  } finally {
    fs.rmSync(tmpLogoPng, { force: true });
    fs.rmSync(tmpAppFullLogo, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    fs.rmSync(tmpAppPruned, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  }
});

test('REAL-EXT-45: enforces three-domain App ID validation, dual-platform overrides, pubspec path: ../ prerelease block and copy filter hygiene', async () => {
  const realAppRoot = path.resolve(import.meta.dirname, '..', '..', '..', 'ateng-solid-app');
  if (!fs.existsSync(realAppRoot)) {
    return;
  }

  const tmpAppGuard = makeTempDir('solid-real-app-guard-');
  const tmpFilterSrc = makeTempDir('solid-copy-filter-src-');
  const tmpFilterDst = makeTempDir('solid-copy-filter-dst-');

  try {
    copyRealSingleRepoWithoutHeavyDirs(realAppRoot, tmpAppGuard);

    const baseArgs = extra => [
      '--cwd',
      tmpAppGuard,
      '--mode',
      'full',
      '--topology',
      'single',
      '--slug',
      'acme-guard',
      '--brand',
      'Acme',
      '--force',
      '--no-verify',
      '--dry-run',
      '--json',
      ...extra,
    ];

    // 1. single-app 禁止 --extensions none
    const noMemberRes = await runCli(baseArgs(['--extensions', 'none', '--app-id', 'com.acme.demo']));
    assert.equal(noMemberRes.exitCode, 1);
    assert.equal(noMemberRes.report.errors.some(err => err.includes('member')), true);

    // 2. single-app 无 javaPackage 必填 --app-id 或双端 ID
    const missingIdRes = await runCli(baseArgs(['--extensions', 'member']));
    assert.equal(missingIdRes.exitCode, 1);

    // 3. 拦截 com.example.*
    const exampleRes = await runCli(baseArgs(['--extensions', 'member', '--app-id', 'com.example.demo']));
    assert.equal(exampleRes.exitCode, 1);

    // 4. 统一 --app-id 拦截连字符 '-'
    const unifiedDashRes = await runCli(baseArgs(['--extensions', 'member', '--app-id', 'com.acme.my-app']));
    assert.equal(unifiedDashRes.exitCode, 1);

    // 5. Android ID 拦截连字符 '-'
    const androidDashRes = await runCli(
      baseArgs([
        '--extensions',
        'member',
        '--app-android-id',
        'com.acme.my-app',
        '--app-ios-bundle-id',
        'com.acme.myapp',
      ]),
    );
    assert.equal(androidDashRes.exitCode, 1);

    // 6. iOS Bundle ID 拦截下划线 '_'
    const iosUnderscoreRes = await runCli(
      baseArgs([
        '--extensions',
        'member',
        '--app-android-id',
        'com.acme.my_app',
        '--app-ios-bundle-id',
        'com.acme.my_app',
      ]),
    );
    assert.equal(iosUnderscoreRes.exitCode, 1);

    // 7. Dart 保留关键字拦截
    const dartKeywordRes = await runCli(
      baseArgs(['--extensions', 'member', '--app-id', 'com.acme.demo', '--app-dart-package', 'class']),
    );
    assert.equal(dartKeywordRes.exitCode, 1);

    // 8. Kotlin 保留关键字拦截
    const kotlinKeywordRes = await runCli(
      baseArgs(['--extensions', 'member', '--app-id', 'com.acme.object.app']),
    );
    assert.equal(kotlinKeywordRes.exitCode, 1);

    // 9. URL Scheme 拦截 atengsolid 原厂词
    const schemeRes = await runCli(
      baseArgs(['--extensions', 'member', '--app-id', 'com.acme.demo', '--app-scheme', 'atengsolid2']),
    );
    assert.equal(schemeRes.exitCode, 1);

    // 10. 工作区显式 appVariant: 'app' + 开启后端且排除 member 硬拦截
    const wsMissingMember = validateAndNormalizeInput(
      {
        mode: 'full',
        topology: 'polyrepo',
        serverMode: 'monolith',
        adminWebVariant: 'admin-web',
        appVariant: 'app',
        extensions: 'none',
        projectSlug: 'acme-err',
        javaPackage: 'com.acme.err',
        brandShortName: 'Acme Err',
        appTitle: 'Acme Err 后台',
      },
      {
        contextMode: 'workspace',
        hasServer: true,
        hasAdminWeb: true,
        hasMp: true,
        hasApp: true,
        extensionsManifest: OFFICIAL_EXTENSIONS,
      },
    );
    assert.equal(wsMissingMember.valid, false);
    assert.equal(wsMissingMember.errors.some(err => err.includes('member')), true);

    // 11. 双端独立覆写放行（不传统一 --app-id）
    const dualOverrideRes = await runCli(
      baseArgs([
        '--extensions',
        'member',
        '--app-android-id',
        'com.acme.my_app',
        '--app-ios-bundle-id',
        'com.acme.my-app',
      ]),
    );
    assert.equal(dualOverrideRes.exitCode, 0);
    assert.equal(dualOverrideRes.report.ok, true);
    assert.equal(dualOverrideRes.report.derivedIdentity.appAndroidId, 'com.acme.my_app');
    assert.equal(dualOverrideRes.report.derivedIdentity.appIosBundleId, 'com.acme.my-app');

    // 12. pubspec.yaml 注入未注释 path: ../ 未锁版依赖拦截与 --allow-prerelease 放行
    const pubspecPath = path.join(tmpAppGuard, 'pubspec.yaml');
    const origPubspec = fs.readFileSync(pubspecPath, 'utf8');
    fs.writeFileSync(
      pubspecPath,
      origPubspec.replace(/^dependencies:\r?\n/m, 'dependencies:\n  local_demo_pkg:\n    path: ../local_demo_pkg\n'),
      'utf8',
    );
    const blockedRes = await runCli(baseArgs(['--extensions', 'member', '--app-id', 'com.acme.demo']));
    assert.equal(blockedRes.exitCode, 3);
    assert.equal(blockedRes.report.guardReport.prereleaseBlocked, true);
    assert.equal(
      blockedRes.report.guardReport.prereleaseHits.some(hit => hit.reason.includes('path: ../')),
      true,
    );
    const allowedRes = await runCli(
      baseArgs(['--extensions', 'member', '--app-id', 'com.acme.demo', '--allow-prerelease']),
    );
    assert.equal(allowedRes.exitCode, 0);
    assert.equal(
      allowedRes.report.warnings.some(w => w.startsWith('PRERELEASE_FOUNDATION_ALLOWED')),
      true,
    );

    // 13. copyRealWorkspaceWithoutHeavyDirs 跳过 Flutter/原生构建缓存、本地忽略凭据与 *.iml
    writeFile(path.join(tmpFilterSrc, 'pubspec.yaml'), 'name: sample_app\n');
    for (const skipDir of ['.dart_tool', 'build', 'coverage', '.gradle', 'Pods', 'ephemeral']) {
      writeFile(path.join(tmpFilterSrc, skipDir, 'artifact.tmp'), 'skip');
    }
    for (const skipFile of [
      'config/dart_defines.local.json',
      'android/key.properties',
      'android/local.properties',
      'sample_app.iml',
    ]) {
      writeFile(path.join(tmpFilterSrc, skipFile), 'secret-placeholder');
    }
    copyRealWorkspaceWithoutHeavyDirs(tmpFilterSrc, tmpFilterDst);
    assert.equal(fs.existsSync(path.join(tmpFilterDst, 'pubspec.yaml')), true);
    for (const skipDir of ['.dart_tool', 'build', 'coverage', '.gradle', 'Pods', 'ephemeral']) {
      assert.equal(fs.existsSync(path.join(tmpFilterDst, skipDir)), false, `拷贝应跳过目录 ${skipDir}`);
    }
    for (const skipFile of [
      'config/dart_defines.local.json',
      'android/key.properties',
      'android/local.properties',
      'sample_app.iml',
    ]) {
      assert.equal(fs.existsSync(path.join(tmpFilterDst, skipFile)), false, `拷贝应跳过文件 ${skipFile}`);
    }
  } finally {
    fs.rmSync(tmpAppGuard, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    fs.rmSync(tmpFilterSrc, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    fs.rmSync(tmpFilterDst, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  }
});

test('REAL-EXT-46: OFFICIAL_EXTENSIONS registers desktop and workspace (22 total, zero new shared assets) and renders EXT:DESKTOP_COMPOSE / EXT:WORKSPACE_COMPOSE fences symmetrically', () => {
  // 1. 全量清册已含 24 项扩展（含第 23 项 portal、第 24 项 job）与 5 项共享底座资产
  assert.equal(OFFICIAL_EXTENSIONS.length, 24);
  assert.deepEqual(
    SHARED_FOUNDATION_ASSETS.map(asset => asset.id),
    ['realtime', 'sms-mail', 'barcode-qrcode', 'document', 'vben-markdown-sanitize'],
  );

  // 2. desktop 扩展声明完整性校验
  const desktopSpec = OFFICIAL_EXTENSIONS.find(spec => spec.id === 'desktop');
  assert.ok(desktopSpec);
  assert.deepEqual(desktopSpec.requiresExtensions, []);
  assert.equal(desktopSpec.requiresServer, true);
  assert.equal(desktopSpec.skipProdFiles, false);
  assert.deepEqual(desktopSpec.anchorsExclusionPaths, []);
  assert.deepEqual(desktopSpec.anchorsExclusionMarkerIds, ['DESKTOP_DEP', 'DESKTOP_CFG', 'DESKTOP_COMPOSE']);
  assert.equal(desktopSpec.anchorsExclusionPatterns.length, 2);
  assert.deepEqual(desktopSpec.runtimeToggleConfigKeys, ['ateng.solid.ext.desktop.enabled']);
  assert.deepEqual(desktopSpec.runtimeToggleEnvVars, ['SOLID_EXT_DESKTOP_ENABLED']);
  assert.deepEqual(desktopSpec.server.mavenModules, ['ateng-solid-ext-desktop']);
  assert.deepEqual(desktopSpec.server.hostDependencies, [
    {
      pomRelPath: 'ateng-solid-bootstrap/pom.xml',
      artifactId: 'ateng-solid-ext-desktop',
      markerId: 'DESKTOP_DEP',
    },
    {
      pomRelPath: 'ateng-solid-cloud/ateng-solid-cloud-system/pom.xml',
      artifactId: 'ateng-solid-ext-desktop',
      markerId: 'DESKTOP_DEP',
    },
  ]);
  assert.equal(desktopSpec.server.extraPaths.length, 4);
  assert.deepEqual(desktopSpec.server.classSuffixes, ['ExtDesktopProperties']);
  assert.equal(desktopSpec.server.yamlMarkerBlocks.length, 8);
  assert.equal(desktopSpec.server.javaMarkerBlocks.length, 2);
  assert.deepEqual(desktopSpec.server.gatewayRouteIds, ['solid-ext-desktop-public', 'solid-ext-desktop']);
  assert.deepEqual(desktopSpec.server.gatewayExcludePaths, ['/public/ext/desktop/**']);
  assert.deepEqual(desktopSpec.server.securityExcludePaths, []);
  assert.deepEqual(desktopSpec.adminWeb.moduleDirs, ['src/modules/ext-desktop']);
  assert.deepEqual(desktopSpec.adminWeb.extraPaths, ['tests/extensions/extDesktopViews.spec.ts']);
  assert.deepEqual(desktopSpec.adminWebVben.moduleDirs, ['apps/web-solid/src/modules/ext-desktop']);
  assert.deepEqual(desktopSpec.adminWebVben.extraPaths, []);
  assert.deepEqual(desktopSpec.adminWebVben.cspellWords, ['tauri']);
  assert.deepEqual(desktopSpec.compose.markerIds, ['DESKTOP_COMPOSE']);
  assert.deepEqual(desktopSpec.compose.envVars, [
    'SOLID_EXT_DESKTOP_ENABLED',
    'SOLID_EXT_DESKTOP_ALLOW_HTTP_DOWNLOAD_URL',
    'SOLID_EXT_DESKTOP_PUBLIC_GW_REPLENISH',
    'SOLID_EXT_DESKTOP_PUBLIC_GW_BURST',
  ]);
  assert.deepEqual(desktopSpec.compose.envDefaults, {
    SOLID_EXT_DESKTOP_ALLOW_HTTP_DOWNLOAD_URL: 'false',
    SOLID_EXT_DESKTOP_PUBLIC_GW_REPLENISH: '30',
    SOLID_EXT_DESKTOP_PUBLIC_GW_BURST: '60',
  });

  // 3. workspace 扩展声明完整性校验（零管理端页面）
  const workspaceSpec = OFFICIAL_EXTENSIONS.find(spec => spec.id === 'workspace');
  assert.ok(workspaceSpec);
  assert.deepEqual(workspaceSpec.requiresExtensions, []);
  assert.equal(workspaceSpec.requiresServer, true);
  assert.equal(workspaceSpec.skipProdFiles, false);
  assert.deepEqual(workspaceSpec.anchorsExclusionPaths, []);
  assert.deepEqual(workspaceSpec.anchorsExclusionMarkerIds, ['WORKSPACE_DEP', 'WORKSPACE_CFG', 'WORKSPACE_COMPOSE']);
  assert.equal(workspaceSpec.anchorsExclusionPatterns.length, 2);
  assert.deepEqual(workspaceSpec.runtimeToggleConfigKeys, ['ateng.solid.ext.workspace.enabled']);
  assert.deepEqual(workspaceSpec.runtimeToggleEnvVars, ['SOLID_EXT_WORKSPACE_ENABLED']);
  assert.deepEqual(workspaceSpec.server.mavenModules, ['ateng-solid-ext-workspace']);
  assert.deepEqual(workspaceSpec.server.hostDependencies, [
    {
      pomRelPath: 'ateng-solid-bootstrap/pom.xml',
      artifactId: 'ateng-solid-ext-workspace',
      markerId: 'WORKSPACE_DEP',
    },
    {
      pomRelPath: 'ateng-solid-cloud/ateng-solid-cloud-system/pom.xml',
      artifactId: 'ateng-solid-ext-workspace',
      markerId: 'WORKSPACE_DEP',
    },
  ]);
  assert.equal(workspaceSpec.server.extraPaths.length, 4);
  assert.deepEqual(workspaceSpec.server.classSuffixes, ['ExtWorkspaceProperties']);
  assert.equal(workspaceSpec.server.yamlMarkerBlocks.length, 8);
  assert.equal(workspaceSpec.server.javaMarkerBlocks.length, 1);
  assert.deepEqual(workspaceSpec.server.gatewayRouteIds, ['solid-ext-workspace']);
  assert.deepEqual(workspaceSpec.server.gatewayExcludePaths, []);
  assert.deepEqual(workspaceSpec.server.securityExcludePaths, []);
  assert.deepEqual(workspaceSpec.adminWeb.moduleDirs, []);
  assert.deepEqual(workspaceSpec.adminWeb.extraPaths, []);
  assert.deepEqual(workspaceSpec.adminWebVben.moduleDirs, []);
  assert.deepEqual(workspaceSpec.adminWebVben.extraPaths, []);
  assert.deepEqual(workspaceSpec.adminWebVben.cspellWords, []);
  assert.deepEqual(workspaceSpec.compose.markerIds, ['WORKSPACE_COMPOSE']);
  assert.deepEqual(workspaceSpec.compose.envVars, ['SOLID_EXT_WORKSPACE_ENABLED']);
  assert.deepEqual(workspaceSpec.compose.envDefaults, {});

  // 4. 两者零跨扩展强依赖，任意单选/合选均放行
  assert.equal(parseExtensionSelection('desktop').valid, true);
  assert.equal(parseExtensionSelection('workspace').valid, true);
  assert.equal(parseExtensionSelection('desktop,workspace').valid, true);

  // 5. Compose 与 .env.example 动态模板渲染校验
  const derive = (mode, extensions) => {
    const { valid, errors, config } = validateAndNormalizeInput({
      mode,
      topology: 'polyrepo',
      serverMode: 'both',
      adminWebVariant: 'both',
      extensions,
      projectSlug: 'acme-erp',
      javaPackage: mode === 'full' ? 'com.acme.erp' : '',
      brandShortName: 'Acme ERP',
      appTitle: '星辰后台',
    });
    assert.equal(valid, true, errors.join('; '));
    return deriveIdentity(config);
  };

  for (const [mode, ext, expectedPrefix] of [
    ['full', 'all', 'ACME_ERP'],
    ['full', 'desktop,workspace', 'ACME_ERP'],
    ['brand', 'desktop,workspace', 'SOLID'],
    ['brand', 'none', 'SOLID'],
  ]) {
    const id = derive(mode, ext);
    const monoYaml = renderRootComposeYaml(id);
    const cloudYaml = renderRootComposeCloudYaml(id);

    assert.equal((monoYaml.match(/# === EXT:DESKTOP_COMPOSE:START ===/g) || []).length, 1);
    assert.equal((monoYaml.match(/# === EXT:WORKSPACE_COMPOSE:START ===/g) || []).length, 1);
    assert.equal(
      monoYaml.includes(`${expectedPrefix}_EXT_DESKTOP_ENABLED: \${${expectedPrefix}_EXT_DESKTOP_ENABLED:-false}`),
      true,
    );
    assert.equal(
      monoYaml.includes(
        `${expectedPrefix}_EXT_DESKTOP_ALLOW_HTTP_DOWNLOAD_URL: \${${expectedPrefix}_EXT_DESKTOP_ALLOW_HTTP_DOWNLOAD_URL:-false}`,
      ),
      true,
    );
    assert.equal(
      monoYaml.includes(`${expectedPrefix}_EXT_WORKSPACE_ENABLED: \${${expectedPrefix}_EXT_WORKSPACE_ENABLED:-false}`),
      true,
    );

    // Cloud 编排：system 含双围栏，auth 零透传，gateway 仅含 desktop 公开通道限流围栏
    assert.equal((cloudYaml.match(/# === EXT:DESKTOP_COMPOSE:START ===/g) || []).length, 2);
    assert.equal((cloudYaml.match(/# === EXT:WORKSPACE_COMPOSE:START ===/g) || []).length, 1);
    const systemSection = cloudYaml.match(/\n  system:[\s\S]*?\n  auth:/);
    const authSection = cloudYaml.match(/\n  auth:[\s\S]*?\n  gateway:/);
    const gatewaySection = cloudYaml.match(/\n  gateway:[\s\S]*?\n  admin-web:/);
    assert.ok(systemSection && authSection && gatewaySection, '缺少 Cloud 服务片段');
    assert.equal(systemSection[0].includes('EXT:DESKTOP_COMPOSE'), true);
    assert.equal(systemSection[0].includes('EXT:WORKSPACE_COMPOSE'), true);
    assert.equal(authSection[0].includes('EXT:DESKTOP_COMPOSE'), false);
    assert.equal(authSection[0].includes('EXT:WORKSPACE_COMPOSE'), false);
    assert.equal(gatewaySection[0].includes('EXT:DESKTOP_COMPOSE'), true);
    assert.equal(
      gatewaySection[0].includes(
        `${expectedPrefix}_EXT_DESKTOP_PUBLIC_GW_REPLENISH: \${${expectedPrefix}_EXT_DESKTOP_PUBLIC_GW_REPLENISH:-30}`,
      ),
      true,
    );
    assert.equal(
      gatewaySection[0].includes(
        `${expectedPrefix}_EXT_DESKTOP_PUBLIC_GW_BURST: \${${expectedPrefix}_EXT_DESKTOP_PUBLIC_GW_BURST:-60}`,
      ),
      true,
    );
    assert.equal(gatewaySection[0].includes('EXT:WORKSPACE_COMPOSE'), false);
  }

  // full 模式下未选项彻底不输出对应围栏与变量
  const onlyDesktopId = derive('full', 'desktop');
  assert.equal(renderRootComposeYaml(onlyDesktopId).includes('EXT:DESKTOP_COMPOSE'), true);
  assert.equal(renderRootComposeYaml(onlyDesktopId).includes('EXT:WORKSPACE_COMPOSE'), false);
  assert.equal(renderRootComposeCloudYaml(onlyDesktopId).includes('EXT:WORKSPACE_COMPOSE'), false);
  const onlyDesktopEnv = renderRootDeployEnvExample(onlyDesktopId);
  assert.match(onlyDesktopEnv, /^ACME_ERP_EXT_DESKTOP_ENABLED=true$/m);
  assert.match(onlyDesktopEnv, /^ACME_ERP_EXT_DESKTOP_ALLOW_HTTP_DOWNLOAD_URL=false$/m);
  assert.match(onlyDesktopEnv, /^ACME_ERP_EXT_DESKTOP_PUBLIC_GW_REPLENISH=30$/m);
  assert.match(onlyDesktopEnv, /^ACME_ERP_EXT_DESKTOP_PUBLIC_GW_BURST=60$/m);
  assert.equal(onlyDesktopEnv.includes('EXT_WORKSPACE'), false);

  const onlyWorkspaceId = derive('full', 'workspace');
  assert.equal(renderRootComposeYaml(onlyWorkspaceId).includes('EXT:DESKTOP_COMPOSE'), false);
  assert.equal(renderRootComposeYaml(onlyWorkspaceId).includes('EXT:WORKSPACE_COMPOSE'), true);
  assert.equal(renderRootComposeCloudYaml(onlyWorkspaceId).includes('EXT:DESKTOP_COMPOSE'), false);
  const onlyWorkspaceEnv = renderRootDeployEnvExample(onlyWorkspaceId);
  assert.match(onlyWorkspaceEnv, /^ACME_ERP_EXT_WORKSPACE_ENABLED=true$/m);
  assert.equal(onlyWorkspaceEnv.includes('EXT_DESKTOP'), false);

  const brandNoneEnv = renderRootDeployEnvExample(derive('brand', 'none'));
  assert.match(brandNoneEnv, /^SOLID_EXT_DESKTOP_ENABLED=false$/m);
  assert.match(brandNoneEnv, /^SOLID_EXT_DESKTOP_ALLOW_HTTP_DOWNLOAD_URL=false$/m);
  assert.match(brandNoneEnv, /^SOLID_EXT_DESKTOP_PUBLIC_GW_REPLENISH=30$/m);
  assert.match(brandNoneEnv, /^SOLID_EXT_DESKTOP_PUBLIC_GW_BURST=60$/m);
  assert.match(brandNoneEnv, /^SOLID_EXT_WORKSPACE_ENABLED=false$/m);
});

test('REAL-EXT-47: real workspace 5-way desktop × workspace cross-pruning matrix passes zero-residue, cspell, gateway, Compose and brand guards', async () => {
  const realRoot = path.resolve(import.meta.dirname, '..', '..', '..');
  if (
    !fs.existsSync(path.join(realRoot, 'ateng-solid-server', 'ateng-solid-ext-desktop')) ||
    !fs.existsSync(path.join(realRoot, 'ateng-solid-server', 'ateng-solid-ext-workspace'))
  ) {
    return;
  }

  const dirKeepBoth = makeTempDir('solid-real-deskws-both-');
  const dirOnlyDesktop = makeTempDir('solid-real-deskws-desktop-');
  const dirOnlyWorkspace = makeTempDir('solid-real-deskws-workspace-');
  const dirNone = makeTempDir('solid-real-deskws-none-');
  const dirBrandBoth = makeTempDir('solid-real-deskws-brand-');

  try {
    copyRealWorkspaceWithoutHeavyDirs(realRoot, dirKeepBoth);
    copyRealWorkspaceWithoutHeavyDirs(realRoot, dirOnlyDesktop);
    copyRealWorkspaceWithoutHeavyDirs(realRoot, dirOnlyWorkspace);
    copyRealWorkspaceWithoutHeavyDirs(realRoot, dirNone);
    copyRealWorkspaceWithoutHeavyDirs(realRoot, dirBrandBoth);

    const prevCwd = process.cwd();
    let resKeepBoth;
    let resOnlyDesktop;
    let resOnlyWorkspace;
    let resNone;
    let resBrandBoth;
    try {
      process.chdir(dirKeepBoth);
      resKeepBoth = await runCli(commonCliArgs(['--extensions', 'desktop,workspace', '--allow-prerelease']));
      process.chdir(dirOnlyDesktop);
      resOnlyDesktop = await runCli(commonCliArgs(['--extensions', 'desktop', '--allow-prerelease']));
      process.chdir(dirOnlyWorkspace);
      resOnlyWorkspace = await runCli(commonCliArgs(['--extensions', 'workspace', '--allow-prerelease']));
      process.chdir(dirNone);
      resNone = await runCli(commonCliArgs(['--extensions', 'none', '--allow-prerelease']));
      process.chdir(dirBrandBoth);
      resBrandBoth = await runCli([
        '--mode',
        'brand',
        '--slug',
        'acme-erp',
        '--brand',
        'Acme ERP',
        '--title',
        '星辰后台',
        '--server-mode',
        'both',
        '--admin-web',
        'both',
        '--extensions',
        'desktop,workspace',
        '--allow-prerelease',
        '--force',
        '--no-verify',
        '--json',
      ]);
    } finally {
      process.chdir(prevCwd);
    }

    const sharedYamlRels = [
      'acme-erp-bootstrap/src/main/resources/application.yml',
      'acme-erp-bootstrap/src/main/resources/application-local.example.yml',
      'acme-erp-cloud/acme-erp-cloud-system/src/main/resources/application.yml',
      'acme-erp-cloud/acme-erp-cloud-system/src/main/resources/application-local.example.yml',
      'acme-erp-cloud/acme-erp-cloud-gateway/src/main/resources/application.yml',
      'acme-erp-cloud/application-cloud-local.example.yml',
      'deploy/nacos/acme-erp-cloud-system.yaml',
      'deploy/nacos/acme-erp-cloud-gateway.yaml',
    ];
    const desktopExtraTestRels = [
      'acme-erp-bootstrap/src/test/java/com/acme/erp/ExtDesktopLifecycleAndApiIntegrationTest.java',
      'acme-erp-cloud/acme-erp-cloud-system/src/test/java/com/acme/erp/cloud/system/CloudSystemExtDesktopEnabledIntegrationTest.java',
      'acme-erp-cloud/acme-erp-cloud-gateway/src/test/java/com/acme/erp/cloud/gateway/CloudGatewayExtDesktopContractTest.java',
      'acme-erp-cloud/acme-erp-cloud-gateway/src/test/java/com/acme/erp/cloud/gateway/CloudGatewayExtDesktopRouteIntegrationTest.java',
    ];
    const workspaceExtraTestRels = [
      'acme-erp-bootstrap/src/test/java/com/acme/erp/ExtWorkspaceLifecycleAndApiIntegrationTest.java',
      'acme-erp-cloud/acme-erp-cloud-system/src/test/java/com/acme/erp/cloud/system/CloudSystemExtWorkspaceEnabledIntegrationTest.java',
      'acme-erp-cloud/acme-erp-cloud-gateway/src/test/java/com/acme/erp/cloud/gateway/CloudGatewayExtWorkspaceContractTest.java',
      'acme-erp-cloud/acme-erp-cloud-gateway/src/test/java/com/acme/erp/cloud/gateway/CloudGatewayExtWorkspaceRouteIntegrationTest.java',
    ];

    // 1. 同时保留 desktop,workspace
    assert.equal(resKeepBoth.exitCode, 0);
    assert.equal(resKeepBoth.report.guardReport.foundationIntegrityOk, true);
    assert.deepEqual(resKeepBoth.report.guardReport.residualHits, []);
    const srvBoth = path.join(dirKeepBoth, 'acme-erp-server');
    assert.equal(fs.existsSync(path.join(srvBoth, 'acme-erp-ext-desktop')), true);
    assert.equal(fs.existsSync(path.join(srvBoth, 'acme-erp-ext-workspace')), true);
    assert.equal(
      fs.existsSync(
        path.join(
          srvBoth,
          'acme-erp-ext-desktop/src/main/java/com/acme/erp/ext/desktop/properties/AcmeErpExtDesktopProperties.java',
        ),
      ),
      true,
    );
    assert.equal(
      fs.existsSync(
        path.join(
          srvBoth,
          'acme-erp-ext-workspace/src/main/java/com/acme/erp/ext/workspace/properties/AcmeErpExtWorkspaceProperties.java',
        ),
      ),
      true,
    );
    for (const rel of [...desktopExtraTestRels, ...workspaceExtraTestRels]) {
      assert.equal(fs.existsSync(path.join(srvBoth, rel)), true, `保留 desktop,workspace 时应保留 ${rel}`);
    }
    const bothRoutes = JSON.parse(
      fs.readFileSync(path.join(srvBoth, 'deploy', 'nacos', 'gateway-routes.json'), 'utf8'),
    );
    for (const rid of ['acme-erp-ext-desktop-public', 'acme-erp-ext-desktop', 'acme-erp-ext-workspace']) {
      assert.equal(bothRoutes.some(r => r.id === rid), true);
    }
    assert.equal(fs.existsSync(path.join(dirKeepBoth, 'acme-erp-admin-web', 'src', 'modules', 'ext-desktop')), true);
    assert.equal(
      fs.existsSync(path.join(dirKeepBoth, 'acme-erp-admin-web', 'tests', 'extensions', 'extDesktopViews.spec.ts')),
      true,
    );
    assert.equal(
      fs.existsSync(
        path.join(dirKeepBoth, 'acme-erp-admin-web-vben', 'apps', 'web-admin', 'src', 'modules', 'ext-desktop'),
      ),
      true,
    );
    const keepBothCspell = JSON.parse(
      fs.readFileSync(path.join(dirKeepBoth, 'acme-erp-admin-web-vben', 'cspell.json'), 'utf8'),
    );
    assert.equal(keepBothCspell.words.includes('tauri'), true);
    for (const envPath of [
      path.join(dirKeepBoth, 'deploy', 'compose', '.env.example'),
      path.join(srvBoth, 'deploy', 'compose', '.env.example'),
    ]) {
      const envText = fs.readFileSync(envPath, 'utf8');
      assert.match(envText, /^ACME_ERP_EXT_DESKTOP_ENABLED=true$/m);
      assert.match(envText, /^ACME_ERP_EXT_DESKTOP_ALLOW_HTTP_DOWNLOAD_URL=false$/m);
      assert.match(envText, /^ACME_ERP_EXT_DESKTOP_PUBLIC_GW_REPLENISH=30$/m);
      assert.match(envText, /^ACME_ERP_EXT_DESKTOP_PUBLIC_GW_BURST=60$/m);
      assert.match(envText, /^ACME_ERP_EXT_WORKSPACE_ENABLED=true$/m);
    }

    // 2. 仅保留 desktop（单裁 workspace 零残留，desktop 完好无损）
    assert.equal(resOnlyDesktop.exitCode, 0);
    assert.equal(resOnlyDesktop.report.guardReport.foundationIntegrityOk, true);
    assert.deepEqual(resOnlyDesktop.report.guardReport.residualHits, []);
    const srvOnlyDesk = path.join(dirOnlyDesktop, 'acme-erp-server');
    assert.equal(fs.existsSync(path.join(srvOnlyDesk, 'acme-erp-ext-desktop')), true);
    assert.equal(fs.existsSync(path.join(srvOnlyDesk, 'acme-erp-ext-workspace')), false);
    assert.equal(fs.existsSync(path.join(srvOnlyDesk, 'ateng-solid-ext-workspace')), false);
    for (const rel of workspaceExtraTestRels) {
      assert.equal(fs.existsSync(path.join(srvOnlyDesk, rel)), false, `单裁 workspace 后应删除 ${rel}`);
    }
    for (const pomRel of ['pom.xml', 'acme-erp-bootstrap/pom.xml', 'acme-erp-cloud/acme-erp-cloud-system/pom.xml']) {
      const pomText = fs.readFileSync(path.join(srvOnlyDesk, pomRel), 'utf8');
      assert.equal(pomText.includes('ext-workspace'), false);
      assert.equal(pomText.includes('EXT:WORKSPACE_DEP'), false);
      assert.equal(pomText.includes('ext-desktop'), true);
    }
    for (const ymlRel of sharedYamlRels) {
      const ymlText = fs.readFileSync(path.join(srvOnlyDesk, ymlRel), 'utf8');
      assert.equal(ymlText.includes('EXT:WORKSPACE_CFG'), false);
      assert.equal(ymlText.includes('EXT:DESKTOP_CFG'), true);
    }
    const onlyDeskRoutes = JSON.parse(
      fs.readFileSync(path.join(srvOnlyDesk, 'deploy', 'nacos', 'gateway-routes.json'), 'utf8'),
    );
    assert.equal(onlyDeskRoutes.some(r => String(r.id).includes('ext-workspace')), false);
    assert.equal(onlyDeskRoutes.some(r => r.id === 'acme-erp-ext-desktop-public'), true);
    assert.equal(onlyDeskRoutes.some(r => r.id === 'acme-erp-ext-desktop'), true);
    for (const composeRel of [
      path.join('deploy', 'compose', '.env.example'),
      path.join('deploy', 'compose', 'compose.yaml'),
      path.join('deploy', 'compose', 'compose.cloud.yaml'),
      path.join('acme-erp-server', 'deploy', 'compose', '.env.example'),
      path.join('acme-erp-server', 'deploy', 'compose', 'compose.yaml'),
      path.join('acme-erp-server', 'deploy', 'compose', 'compose.cloud.yaml'),
    ]) {
      const text = fs.readFileSync(path.join(dirOnlyDesktop, composeRel), 'utf8');
      assert.equal(text.includes('EXT:WORKSPACE_COMPOSE'), false);
      assert.equal(text.includes('EXT_WORKSPACE_'), false);
      assert.equal(text.includes('EXT:DESKTOP_COMPOSE'), true);
    }

    // 3. 仅保留 workspace（单裁 desktop 零残留含双轨前端与 VBen cspell 'tauri'，workspace 完好无损）
    assert.equal(resOnlyWorkspace.exitCode, 0);
    assert.equal(resOnlyWorkspace.report.guardReport.foundationIntegrityOk, true);
    assert.deepEqual(resOnlyWorkspace.report.guardReport.residualHits, []);
    const srvOnlyWs = path.join(dirOnlyWorkspace, 'acme-erp-server');
    assert.equal(fs.existsSync(path.join(srvOnlyWs, 'acme-erp-ext-desktop')), false);
    assert.equal(fs.existsSync(path.join(srvOnlyWs, 'ateng-solid-ext-desktop')), false);
    assert.equal(fs.existsSync(path.join(srvOnlyWs, 'acme-erp-ext-workspace')), true);
    for (const rel of desktopExtraTestRels) {
      assert.equal(fs.existsSync(path.join(srvOnlyWs, rel)), false, `单裁 desktop 后应删除 ${rel}`);
    }
    for (const pomRel of ['pom.xml', 'acme-erp-bootstrap/pom.xml', 'acme-erp-cloud/acme-erp-cloud-system/pom.xml']) {
      const pomText = fs.readFileSync(path.join(srvOnlyWs, pomRel), 'utf8');
      assert.equal(pomText.includes('ext-desktop'), false);
      assert.equal(pomText.includes('EXT:DESKTOP_DEP'), false);
      assert.equal(pomText.includes('ext-workspace'), true);
    }
    for (const ymlRel of sharedYamlRels) {
      const ymlText = fs.readFileSync(path.join(srvOnlyWs, ymlRel), 'utf8');
      assert.equal(ymlText.includes('EXT:DESKTOP_CFG'), false);
      assert.equal(ymlText.includes('EXT:WORKSPACE_CFG'), true);
      if (ymlRel.includes('gateway')) {
        assert.equal(ymlText.includes('/public/ext/desktop/**'), false);
      }
    }
    for (const gwTestRel of [
      'acme-erp-cloud/acme-erp-cloud-gateway/src/test/java/com/acme/erp/cloud/gateway/CloudConfigTemplatesContractTest.java',
      'acme-erp-cloud/acme-erp-cloud-gateway/src/test/java/com/acme/erp/cloud/gateway/GatewayYamlBaselineTest.java',
    ]) {
      const javaText = fs.readFileSync(path.join(srvOnlyWs, gwTestRel), 'utf8');
      assert.equal(javaText.includes('EXT:DESKTOP_CFG'), false);
      assert.equal(javaText.includes('/public/ext/desktop/**'), false);
      assert.equal(/,([ \t]*\r?\n[ \t]*\))/.test(javaText), false, `${gwTestRel} 不得残留非法尾逗号`);
    }
    const onlyWsRoutes = JSON.parse(
      fs.readFileSync(path.join(srvOnlyWs, 'deploy', 'nacos', 'gateway-routes.json'), 'utf8'),
    );
    assert.equal(onlyWsRoutes.some(r => String(r.id).includes('ext-desktop')), false);
    assert.equal(onlyWsRoutes.some(r => r.id === 'acme-erp-ext-workspace'), true);
    assert.equal(fs.existsSync(path.join(dirOnlyWorkspace, 'acme-erp-admin-web', 'src', 'modules', 'ext-desktop')), false);
    assert.equal(
      fs.existsSync(path.join(dirOnlyWorkspace, 'acme-erp-admin-web', 'tests', 'extensions', 'extDesktopViews.spec.ts')),
      false,
    );
    assert.equal(
      fs.existsSync(
        path.join(dirOnlyWorkspace, 'acme-erp-admin-web-vben', 'apps', 'web-admin', 'src', 'modules', 'ext-desktop'),
      ),
      false,
    );
    const onlyWsCspell = JSON.parse(
      fs.readFileSync(path.join(dirOnlyWorkspace, 'acme-erp-admin-web-vben', 'cspell.json'), 'utf8'),
    );
    assert.equal(onlyWsCspell.words.includes('tauri'), false);
    for (const composeRel of [
      path.join('deploy', 'compose', '.env.example'),
      path.join('deploy', 'compose', 'compose.yaml'),
      path.join('deploy', 'compose', 'compose.cloud.yaml'),
      path.join('acme-erp-server', 'deploy', 'compose', '.env.example'),
      path.join('acme-erp-server', 'deploy', 'compose', 'compose.yaml'),
      path.join('acme-erp-server', 'deploy', 'compose', 'compose.cloud.yaml'),
    ]) {
      const text = fs.readFileSync(path.join(dirOnlyWorkspace, composeRel), 'utf8');
      assert.equal(text.includes('EXT:DESKTOP_COMPOSE'), false);
      assert.equal(text.includes('EXT_DESKTOP_'), false);
      assert.equal(text.includes('EXT:WORKSPACE_COMPOSE'), true);
    }

    // 4. 全裁回纯内核（--extensions none）
    assert.equal(resNone.exitCode, 0);
    assert.equal(resNone.report.guardReport.foundationIntegrityOk, true);
    assert.deepEqual(resNone.report.guardReport.residualHits, []);
    const srvNone = path.join(dirNone, 'acme-erp-server');
    assert.equal(fs.existsSync(path.join(srvNone, 'acme-erp-ext-desktop')), false);
    assert.equal(fs.existsSync(path.join(srvNone, 'acme-erp-ext-workspace')), false);
    // common 中立全局检索 SPI 契约保留完整
    assert.equal(
      fs.existsSync(
        path.join(
          srvNone,
          'acme-erp-common/src/main/java/com/acme/erp/common/spi/search/SolidGlobalSearchCategories.java',
        ),
      ),
      true,
    );
    for (const composeRel of [
      path.join('deploy', 'compose', '.env.example'),
      path.join('deploy', 'compose', 'compose.yaml'),
      path.join('deploy', 'compose', 'compose.cloud.yaml'),
      path.join('acme-erp-server', 'deploy', 'compose', '.env.example'),
      path.join('acme-erp-server', 'deploy', 'compose', 'compose.yaml'),
      path.join('acme-erp-server', 'deploy', 'compose', 'compose.cloud.yaml'),
    ]) {
      const text = fs.readFileSync(path.join(dirNone, composeRel), 'utf8');
      assert.equal(text.includes('EXT:DESKTOP_COMPOSE'), false);
      assert.equal(text.includes('EXT:WORKSPACE_COMPOSE'), false);
      assert.equal(text.includes('EXT_DESKTOP_'), false);
      assert.equal(text.includes('EXT_WORKSPACE_'), false);
    }

    // 5. --mode brand --extensions desktop,workspace
    assert.equal(resBrandBoth.exitCode, 0);
    assert.equal(resBrandBoth.report.guardReport.foundationIntegrityOk, true);
    assert.deepEqual(resBrandBoth.report.guardReport.residualHits, []);
    const brandSrv = path.join(dirBrandBoth, 'ateng-solid-server');
    assert.equal(fs.existsSync(path.join(brandSrv, 'ateng-solid-ext-desktop')), true);
    assert.equal(fs.existsSync(path.join(brandSrv, 'ateng-solid-ext-workspace')), true);
    for (const ymlRel of [
      'ateng-solid-bootstrap/src/main/resources/application.yml',
      'ateng-solid-cloud/ateng-solid-cloud-system/src/main/resources/application.yml',
    ]) {
      const ymlText = fs.readFileSync(path.join(brandSrv, ymlRel), 'utf8');
      assert.match(ymlText, /desktop:\s*\r?\n\s*enabled:\s*\$\{SOLID_EXT_DESKTOP_ENABLED:true\}/);
      assert.match(ymlText, /workspace:\s*\r?\n\s*enabled:\s*\$\{SOLID_EXT_WORKSPACE_ENABLED:true\}/);
    }
    for (const envPath of [
      path.join(dirBrandBoth, 'deploy', 'compose', '.env.example'),
      path.join(brandSrv, 'deploy', 'compose', '.env.example'),
    ]) {
      const envText = fs.readFileSync(envPath, 'utf8');
      assert.match(envText, /^SOLID_EXT_DESKTOP_ENABLED=true$/m);
      assert.match(envText, /^SOLID_EXT_DESKTOP_ALLOW_HTTP_DOWNLOAD_URL=false$/m);
      assert.match(envText, /^SOLID_EXT_DESKTOP_PUBLIC_GW_REPLENISH=30$/m);
      assert.match(envText, /^SOLID_EXT_DESKTOP_PUBLIC_GW_BURST=60$/m);
      assert.match(envText, /^SOLID_EXT_WORKSPACE_ENABLED=true$/m);
    }
  } finally {
    fs.rmSync(dirKeepBoth, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    fs.rmSync(dirOnlyDesktop, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    fs.rmSync(dirOnlyWorkspace, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    fs.rmSync(dirNone, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    fs.rmSync(dirBrandBoth, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  }
});

test('REAL-EXT-48: real workspace v1.5 5-state desktop matrix covers dry-run e2e list, polyrepo retention, legacy v1.4 convergence, monorepo desktop-ci and brand mode', async () => {
  const realRoot = path.resolve(import.meta.dirname, '..', '..', '..');
  if (!fs.existsSync(path.join(realRoot, 'ateng-solid-desktop'))) {
    return;
  }

  const bashBin = resolveBashForTest();
  const dirDryRun = makeTempDir('solid-real-v15-dry-');
  const dirFullDesktop = makeTempDir('solid-real-v15-full-desktop-');
  const dirLegacyV14 = makeTempDir('solid-real-v15-legacy-v14-');
  const dirMonoDesktop = makeTempDir('solid-real-v15-mono-desktop-');
  const dirBrandDesktop = makeTempDir('solid-real-v15-brand-desktop-');
  const legacyManifestPath = path.join(os.tmpdir(), `solid-legacy-v14-${Date.now()}.json`);
  const desktopRelatedE2ePaths = [
    'e2e/tests/e2e/ext-desktop.spec.ts',
    'e2e/tests/e2e/desktop-core-session.spec.ts',
    'e2e/tests/e2e/desktop-collab.spec.ts',
    'e2e/tests/e2e/ext-workspace.spec.ts',
    'e2e/tests/e2e/ext-file-desktop.spec.ts',
    'e2e/tests/e2e/ext-document-desktop.spec.ts',
    'e2e/tests/e2e/ext-notice-desktop.spec.ts',
    'e2e/tests/e2e/ext-workflow-desktop.spec.ts',
  ];

  try {
    copyRealWorkspaceWithoutHeavyDirs(realRoot, dirDryRun);
    copyRealWorkspaceWithoutHeavyDirs(realRoot, dirFullDesktop);
    copyRealWorkspaceWithoutHeavyDirs(realRoot, dirLegacyV14);
    copyRealWorkspaceWithoutHeavyDirs(realRoot, dirMonoDesktop);
    copyRealWorkspaceWithoutHeavyDirs(realRoot, dirBrandDesktop);

    // 上游仓库未强制提交 Cargo.lock，在临时副本前置落盘占位锁文件以确定性验证 dry-run/full/brand 三态锁文件策略
    for (const copyRoot of [dirDryRun, dirFullDesktop, dirMonoDesktop, dirBrandDesktop]) {
      const lockPath = path.join(copyRoot, 'ateng-solid-desktop', 'src-tauri', 'Cargo.lock');
      if (!fs.existsSync(lockPath)) {
        fs.writeFileSync(lockPath, '# fixture lockfile for REAL-EXT-48\nversion = 4\n', 'utf8');
      }
    }

    fs.writeFileSync(
      legacyManifestPath,
      JSON.stringify({
        schemaVersion: '1.4',
        mode: 'full',
        topology: 'polyrepo',
        serverMode: 'monolith',
        adminWebVariant: 'admin-web',
        extensions: 'none',
        projectSlug: 'acme-legacy',
        javaPackage: 'com.acme.legacy',
        brandShortName: 'Acme Legacy',
        appTitle: 'Acme 旧清单后台',
      }),
      'utf8',
    );

    const prevCwd = process.cwd();
    let resDryRun;
    let resFullDesktop;
    let resLegacyV14;
    let resMonoDesktop;
    let resBrandDesktop;
    try {
      // 1. --dry-run --json 核验 schemaVersion 1.5、扩展 E2E 清理清册与零磁盘写入
      process.chdir(dirDryRun);
      resDryRun = await runCli([
        '--dry-run',
        '--mode',
        'full',
        '--topology',
        'polyrepo',
        '--server-mode',
        'monolith',
        '--admin-web',
        'admin-web',
        '--mp',
        'none',
        '--app',
        'none',
        '--desktop',
        'desktop',
        '--extensions',
        'none',
        '--keep-e2e',
        '--slug',
        'acme-dry',
        '--package',
        'com.acme.dry',
        '--brand',
        'Acme Dry',
        '--title',
        'Acme Dry 后台',
        '--allow-prerelease',
        '--force',
        '--no-verify',
        '--json',
      ]);

      // 2. Polyrepo 全端保留 --desktop desktop + --primary-color + 部分桌面扩展 + --keep-e2e
      process.chdir(dirFullDesktop);
      resFullDesktop = await runCli([
        '--mode',
        'full',
        '--topology',
        'polyrepo',
        '--server-mode',
        'monolith',
        '--admin-web',
        'admin-web',
        '--mp',
        'none',
        '--app',
        'none',
        '--desktop',
        'desktop',
        '--extensions',
        'desktop,workspace,file',
        '--keep-e2e',
        '--slug',
        'acme-desk',
        '--package',
        'com.acme.desk',
        '--brand',
        'Acme Desk',
        '--title',
        'Acme 后台',
        '--primary-color',
        '#0f766e',
        '--allow-prerelease',
        '--force',
        '--no-verify',
        '--json',
      ]);

      // 3. 消费旧版 v1.4 清单（未显式传 desktopVariant）自动收敛裁净桌面仓并输出兼容性告警
      process.chdir(dirLegacyV14);
      resLegacyV14 = await runCli([
        '--config',
        legacyManifestPath,
        '--keep-e2e',
        '--allow-prerelease',
        '--force',
        '--no-verify',
        '--json',
      ]);

      // 4. Monorepo 聚合保留 --desktop desktop（生成轻量 ubuntu-24.04 desktop-ci 与精准 .gitignore）
      process.chdir(dirMonoDesktop);
      resMonoDesktop = await runCli([
        '--mode',
        'full',
        '--topology',
        'monorepo',
        '--server-mode',
        'monolith',
        '--admin-web',
        'admin-web',
        '--mp',
        'none',
        '--app',
        'none',
        '--desktop',
        'desktop',
        '--extensions',
        'desktop,workspace',
        '--slug',
        'acme-mono',
        '--package',
        'com.acme.mono',
        '--brand',
        'Acme Mono',
        '--title',
        'Acme 单仓后台',
        '--allow-prerelease',
        '--force',
        '--no-verify',
        '--json',
      ]);

      // 5. brand 轻度换标保留 --desktop desktop（换展示名与主色，保留四域原标识与双锁文件）
      process.chdir(dirBrandDesktop);
      resBrandDesktop = await runCli([
        '--mode',
        'brand',
        '--topology',
        'polyrepo',
        '--server-mode',
        'monolith',
        '--admin-web',
        'admin-web',
        '--mp',
        'none',
        '--app',
        'none',
        '--desktop',
        'desktop',
        '--extensions',
        'desktop,workspace',
        '--slug',
        'acme-brand',
        '--brand',
        'Acme Brand',
        '--title',
        'Acme 换标后台',
        '--primary-color',
        '#0f766e',
        '--allow-prerelease',
        '--force',
        '--no-verify',
        '--json',
      ]);
    } finally {
      process.chdir(prevCwd);
    }

    // 断言 1：dry-run 报告 schemaVersion 1.5、完整列出桌面相关 E2E 删除清册且零磁盘写入
    assert.equal(resDryRun.exitCode, 0);
    assert.equal(resDryRun.report.ok, true);
    assert.equal(resDryRun.report.dryRun, true);
    assert.equal(resDryRun.report.schemaVersion, '1.6');
    assert.equal(resDryRun.report.stackProfile.desktopVariant, 'desktop');
    const dryFileDeletes = new Set(resDryRun.report.plannedOps.fileDeletes);
    for (const rel of desktopRelatedE2ePaths) {
      assert.equal(dryFileDeletes.has(rel), true, `dry-run 删除清册应包含桌面相关 E2E 资产 ${rel}`);
      assert.equal(fs.existsSync(path.join(dirDryRun, rel)), true, `dry-run 不得真实删除 ${rel}`);
    }
    assert.equal(fs.existsSync(path.join(dirDryRun, 'ateng-solid-desktop', 'src-tauri', 'Cargo.lock')), true);

    // 断言 2：Polyrepo 保留桌面端与四域同步、主色围栏换色、Cargo.lock 清理、Updater 公钥清洗及零残留
    assert.equal(resFullDesktop.exitCode, 0);
    assert.equal(resFullDesktop.report.ok, true);
    assert.equal(resFullDesktop.report.schemaVersion, '1.6');
    assert.equal(resFullDesktop.report.stackProfile.desktopVariant, 'desktop');
    assert.equal(resFullDesktop.report.derivedIdentity.desktopRepoName, 'acme-desk-desktop');
    assert.equal(resFullDesktop.report.derivedIdentity.desktopProductName, 'Acme Desk 桌面端');
    assert.equal(resFullDesktop.report.derivedIdentity.desktopIdentifier, 'com.acme.desk.desktop');
    assert.equal(resFullDesktop.report.derivedIdentity.desktopRustLib, 'acme_desk_desktop_lib');
    assert.equal(resFullDesktop.report.derivedIdentity.desktopUrlScheme, 'acme-desk-desktop');
    assert.equal(resFullDesktop.report.derivedIdentity.desktopStoragePrefix, 'acme-desk-desktop');
    assert.equal(resFullDesktop.report.guardReport.foundationIntegrityOk, true);
    assert.deepEqual(resFullDesktop.report.guardReport.residualHits, []);

    const fullDeskDir = path.join(dirFullDesktop, 'acme-desk-desktop');
    assert.equal(fs.existsSync(fullDeskDir), true);
    assert.equal(fs.existsSync(path.join(dirFullDesktop, 'ateng-solid-desktop')), false);
    assert.equal(fs.existsSync(path.join(fullDeskDir, 'scripts', 'customize')), false);
    assert.equal(fs.existsSync(path.join(fullDeskDir, 'LICENSE')), true);
    assert.equal(fs.existsSync(path.join(fullDeskDir, 'src-tauri', 'Cargo.lock')), false);
    assert.equal(fs.existsSync(path.join(fullDeskDir, 'test', 'modules', 'all-extensions-integration.test.tsx')), false);

    const fullTauriConf = JSON.parse(
      fs.readFileSync(path.join(fullDeskDir, 'src-tauri', 'tauri.conf.json'), 'utf8'),
    );
    assert.equal(fullTauriConf.productName, 'Acme Desk 桌面端');
    assert.equal(fullTauriConf.identifier, 'com.acme.desk.desktop');
    assert.equal(fullTauriConf.mainBinaryName, 'acme-desk-desktop');
    assert.equal(fullTauriConf.build.devUrl, 'http://localhost:28003');
    assert.equal(fullTauriConf.build.frontendDist, '../dist');
    assert.ok(String(fullTauriConf.app?.security?.csp || '').includes("default-src 'self'"));
    assert.deepEqual(fullTauriConf.plugins?.['deep-link']?.desktop?.schemes, ['acme-desk-desktop']);
    assert.equal(fullTauriConf.plugins?.updater?.pubkey, '');

    const fullCargo = fs.readFileSync(path.join(fullDeskDir, 'src-tauri', 'Cargo.toml'), 'utf8');
    assert.match(fullCargo, /^name\s*=\s*"acme-desk-desktop"$/m);
    assert.match(fullCargo, /^name\s*=\s*"acme_desk_desktop_lib"$/m);
    const fullMainRs = fs.readFileSync(path.join(fullDeskDir, 'src-tauri', 'src', 'main.rs'), 'utf8');
    assert.equal(fullMainRs.includes('acme_desk_desktop_lib::run()'), true);
    const fullBrandRs = fs.readFileSync(path.join(fullDeskDir, 'src-tauri', 'src', 'core', 'brand.rs'), 'utf8');
    assert.equal(fullBrandRs.includes('APP_SHORT_NAME: &str = "Acme Desk";'), true);
    assert.equal(fullBrandRs.includes('APP_DISPLAY_NAME: &str = "Acme Desk 桌面端";'), true);
    assert.equal(fullBrandRs.includes('APP_IDENTIFIER: &str = "com.acme.desk.desktop";'), true);
    assert.equal(fullBrandRs.includes('URL_SCHEME: &str = "acme-desk-desktop";'), true);
    assert.equal(fullBrandRs.includes('EVENT_STATE_CHANGED: &str = "solid://state-changed";'), true);

    const fullBrandTs = fs.readFileSync(path.join(fullDeskDir, 'src', 'core', 'config', 'brand.ts'), 'utf8');
    assert.equal(fullBrandTs.includes("shortName: 'Acme Desk'"), true);
    assert.equal(fullBrandTs.includes("appTitle: import.meta.env.VITE_APP_TITLE || 'Acme Desk 桌面端'"), true);
    assert.equal(fullBrandTs.includes("identifier: 'com.acme.desk.desktop'"), true);
    assert.equal(fullBrandTs.includes("storagePrefix: 'acme-desk-desktop'"), true);
    assert.equal(fullBrandTs.includes("urlScheme: 'acme-desk-desktop'"), true);
    assert.equal(fullBrandTs.includes("markMode: 'monogram'"), true);
    assert.equal(fullBrandTs.includes("primaryColorLight: '#0F766E'"), true);

    const fullTokensCss = fs.readFileSync(path.join(fullDeskDir, 'src', 'styles', 'tokens.css'), 'utf8');
    assert.equal(fullTokensCss.includes('--solid-desktop-primary-light: #0f766e;'), true);
    assert.equal(fullTokensCss.includes('--solid-desktop-brand: var(--solid-desktop-primary);'), true);

    const fullRuntimeSh = path.join(dirFullDesktop, 'scripts', 'acme-desk.sh');
    const fullRuntimeShText = fs.readFileSync(fullRuntimeSh, 'utf8');
    assert.equal(fullRuntimeShText.includes('DESKTOP_DIR'), true);
    assert.equal(fullRuntimeShText.includes('28003'), true);
    assert.equal(fullRuntimeShText.includes('desktop_start()'), true);
    execFileSync(bashBin, ['-n', path.basename(fullRuntimeSh)], { cwd: path.dirname(fullRuntimeSh), stdio: 'pipe' });

    for (const keptE2e of [
      'e2e/tests/e2e/ext-desktop.spec.ts',
      'e2e/tests/e2e/ext-workspace.spec.ts',
      'e2e/tests/e2e/ext-file-desktop.spec.ts',
    ]) {
      assert.equal(fs.existsSync(path.join(dirFullDesktop, keptE2e)), true, `保留扩展时应保留 ${keptE2e}`);
    }
    for (const removedE2e of [
      'e2e/tests/e2e/ext-document-desktop.spec.ts',
      'e2e/tests/e2e/ext-notice-desktop.spec.ts',
      'e2e/tests/e2e/ext-workflow-desktop.spec.ts',
    ]) {
      assert.equal(fs.existsSync(path.join(dirFullDesktop, removedE2e)), false, `未选扩展时应清理 ${removedE2e}`);
    }

    // 断言 3：旧版 v1.4 清单隐式收敛桌面端并输出 DESKTOP_PRUNED_FOR_LEGACY_SCHEMA，既有端不受损
    assert.equal(resLegacyV14.exitCode, 0);
    assert.equal(resLegacyV14.report.stackProfile.desktopVariant, 'none');
    assert.equal(
      resLegacyV14.report.warnings.some(w => w.startsWith('DESKTOP_PRUNED_FOR_LEGACY_SCHEMA')),
      true,
    );
    assert.equal(resLegacyV14.report.guardReport.foundationIntegrityOk, true);
    assert.deepEqual(resLegacyV14.report.guardReport.residualHits, []);
    assert.equal(fs.existsSync(path.join(dirLegacyV14, 'ateng-solid-desktop')), false);
    assert.equal(fs.existsSync(path.join(dirLegacyV14, 'acme-legacy-desktop')), false);
    assert.equal(fs.existsSync(path.join(dirLegacyV14, 'acme-legacy-server')), true);
    assert.equal(fs.existsSync(path.join(dirLegacyV14, 'acme-legacy-admin-web')), true);
    const legacyRuntimeSh = path.join(dirLegacyV14, 'scripts', 'acme-legacy.sh');
    assert.equal(fs.readFileSync(legacyRuntimeSh, 'utf8').includes('DESKTOP_DIR'), false);
    execFileSync(bashBin, ['-n', path.basename(legacyRuntimeSh)], {
      cwd: path.dirname(legacyRuntimeSh),
      stdio: 'pipe',
    });

    // 断言 4：Monorepo 聚合含桌面端、生成轻量 ubuntu-24.04 desktop-ci 与精准 .gitignore
    assert.equal(resMonoDesktop.exitCode, 0);
    assert.equal(resMonoDesktop.report.guardReport.foundationIntegrityOk, true);
    assert.deepEqual(resMonoDesktop.report.guardReport.residualHits, []);
    const monoDeskDir = path.join(dirMonoDesktop, 'acme-mono-desktop');
    assert.equal(fs.existsSync(monoDeskDir), true);
    assert.equal(fs.existsSync(path.join(monoDeskDir, '.git')), false);
    assert.equal(fs.existsSync(path.join(monoDeskDir, '.github')), false);
    assert.equal(fs.existsSync(path.join(monoDeskDir, '.githooks')), false);
    const monoGitignore = fs.readFileSync(path.join(dirMonoDesktop, '.gitignore'), 'utf8');
    assert.equal(monoGitignore.includes('/ateng-solid-desktop/'), false);
    assert.equal(monoGitignore.includes('src-tauri/target/'), true);
    assert.equal(monoGitignore.includes('src-tauri/gen/'), true);
    assert.equal(monoGitignore.includes('tauri.local.conf.json'), true);
    const monoCi = fs.readFileSync(path.join(dirMonoDesktop, '.github', 'workflows', 'ci.yml'), 'utf8');
    assert.equal(monoCi.includes('desktop_changed'), true);
    assert.equal(monoCi.includes('acme-mono-desktop/**'), true);
    assert.equal(monoCi.includes('desktop-ci:'), true);
    assert.equal(monoCi.includes('runs-on: ubuntu-24.04'), true);
    assert.equal(monoCi.includes('pnpm check:ext-prune'), true);
    assert.equal(monoCi.includes('macos-latest'), false, 'Monorepo 默认 CI 模板不得硬塞高成本 macos-latest');
    assert.equal(monoCi.includes('windows-latest'), false, 'Monorepo 默认 CI 模板不得硬塞高成本 windows-latest');

    // 断言 5：brand 轻度换标保留原厂四域标识与双锁文件，仅换展示名与双态主色
    assert.equal(resBrandDesktop.exitCode, 0);
    assert.equal(resBrandDesktop.report.guardReport.foundationIntegrityOk, true);
    assert.deepEqual(resBrandDesktop.report.guardReport.residualHits, []);
    const brandDeskDir = path.join(dirBrandDesktop, 'ateng-solid-desktop');
    assert.equal(fs.existsSync(brandDeskDir), true);
    assert.equal(fs.existsSync(path.join(brandDeskDir, 'src-tauri', 'Cargo.lock')), true);
    assert.equal(fs.existsSync(path.join(brandDeskDir, 'pnpm-lock.yaml')), true);
    const brandTauriConf = JSON.parse(
      fs.readFileSync(path.join(brandDeskDir, 'src-tauri', 'tauri.conf.json'), 'utf8'),
    );
    assert.equal(brandTauriConf.productName, 'Acme Brand 桌面端');
    assert.equal(brandTauriConf.identifier, 'io.github.atengk.solid.desktop');
    assert.equal(brandTauriConf.mainBinaryName, 'ateng-solid-desktop');
    assert.deepEqual(brandTauriConf.plugins?.['deep-link']?.desktop?.schemes, ['solid-desktop']);
    const brandTs = fs.readFileSync(path.join(brandDeskDir, 'src', 'core', 'config', 'brand.ts'), 'utf8');
    assert.equal(brandTs.includes("shortName: 'Acme Brand'"), true);
    assert.equal(brandTs.includes("appTitle: import.meta.env.VITE_APP_TITLE || 'Acme Brand 桌面端'"), true);
    assert.equal(brandTs.includes("identifier: 'io.github.atengk.solid.desktop'"), true);
    assert.equal(brandTs.includes("storagePrefix: 'solid-desktop'"), true);
    assert.equal(brandTs.includes("urlScheme: 'solid-desktop'"), true);
    assert.equal(brandTs.includes("primaryColorLight: '#0F766E'"), true);
    assert.equal(brandTs.includes("markMode: 'monogram'"), true);
    const brandTokensCss = fs.readFileSync(path.join(brandDeskDir, 'src', 'styles', 'tokens.css'), 'utf8');
    assert.equal(brandTokensCss.includes('--solid-desktop-primary-light: #0f766e;'), true);
  } finally {
    fs.rmSync(legacyManifestPath, { force: true });
    fs.rmSync(dirDryRun, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    fs.rmSync(dirFullDesktop, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    fs.rmSync(dirLegacyV14, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    fs.rmSync(dirMonoDesktop, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    fs.rmSync(dirBrandDesktop, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  }
});

test('REAL-EXT-49: real single-desktop standalone repo supports --logo custom assets, partial/pure-kernel extension pruning and adaptive frontend/Rust verify', async () => {
  const realDesktopRoot = path.resolve(import.meta.dirname, '..', '..', '..', 'ateng-solid-desktop');
  if (!fs.existsSync(realDesktopRoot)) {
    return;
  }

  const tmpDesktopLogo = makeTempDir('solid-real-single-desktop-logo-');
  const tmpDesktopFile = makeTempDir('solid-real-single-desktop-file-');
  const tmpDesktopKernel = makeTempDir('solid-real-single-desktop-kernel-');
  const tmpLogoPng = path.join(os.tmpdir(), `solid-desktop-logo-1x1-${Date.now()}.png`);
  // 合法最小 1x1 透明 PNG
  const tinyPngBase64 =
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=';
  const sampleUpdaterPubkey = Buffer.from(
    'untrusted comment: minisign public key: AABBCCDD11223344\nRWQf6LRCGA9i53mlYecO4IzT51TGPpvW\n',
  ).toString('base64');

  const allDesktopExtMeta = [
    { id: 'desktop', fence: 'DESKTOP', snake: 'desktop' },
    { id: 'workspace', fence: 'WORKSPACE', snake: 'workspace' },
    { id: 'notice', fence: 'NOTICE', snake: 'notice' },
    { id: 'workflow', fence: 'WORKFLOW', snake: 'workflow' },
    { id: 'file', fence: 'FILE', snake: 'file' },
    { id: 'document', fence: 'DOCUMENT', snake: 'document' },
    { id: 'task-center', fence: 'TASK_CENTER', snake: 'task_center' },
  ];
  const fenceCarrierRels = [
    'src/app/extension-wiring.ts',
    'src/bridge/index.ts',
    'src-tauri/Cargo.toml',
    'src-tauri/src/modules/mod.rs',
    'src-tauri/src/lib.rs',
  ];

  try {
    fs.writeFileSync(tmpLogoPng, Buffer.from(tinyPngBase64, 'base64'));
    copyRealSingleRepoWithoutHeavyDirs(realDesktopRoot, tmpDesktopLogo);
    copyRealSingleRepoWithoutHeavyDirs(realDesktopRoot, tmpDesktopFile);
    copyRealSingleRepoWithoutHeavyDirs(realDesktopRoot, tmpDesktopKernel);

    // 预置模拟本地忽略配置，核验脱壳严禁触碰或触发残留误报
    const localEnvContent = 'VITE_PROXY_TARGET=http://127.0.0.1:28999\n';
    const localTauriConfContent = '{"productName":"LocalDevOverride"}\n';
    writeFile(path.join(tmpDesktopLogo, '.env.local'), localEnvContent);
    writeFile(path.join(tmpDesktopLogo, 'src-tauri', 'tauri.local.conf.json'), localTauriConfContent);

    // 1. single-desktop 全量保留 7 扩展 + --logo + --desktop-updater-pubkey + 本地凭据保护
    const logoRes = await runCli([
      '--cwd',
      tmpDesktopLogo,
      '--mode',
      'full',
      '--topology',
      'single',
      '--extensions',
      'all',
      '--slug',
      'nova-desk',
      '--brand',
      'Nova',
      '--primary-color',
      '#0f766e',
      '--desktop-id',
      'com.nova.desk.app',
      '--desktop-scheme',
      'nova-desk',
      '--desktop-updater-pubkey',
      sampleUpdaterPubkey,
      '--logo',
      tmpLogoPng,
      '--force',
      '--no-verify',
      '--json',
    ]);
    assert.equal(logoRes.exitCode, 0);
    assert.equal(logoRes.report.ok, true);
    assert.equal(logoRes.report.schemaVersion, '1.6');
    assert.equal(logoRes.report.stackProfile.desktopVariant, 'desktop');
    assert.equal(logoRes.report.stackProfile.serverMode, 'none');
    assert.equal(logoRes.report.stackProfile.adminWebVariant, 'none');
    assert.equal(logoRes.report.stackProfile.mpVariant, 'none');
    assert.equal(logoRes.report.stackProfile.appVariant, 'none');
    assert.equal(logoRes.report.guardReport.foundationIntegrityOk, true);
    assert.deepEqual(logoRes.report.guardReport.residualHits, []);

    assert.equal(fs.existsSync(path.join(tmpDesktopLogo, 'src', 'assets', 'brand', 'logo.png')), true);
    assert.equal(fs.existsSync(path.join(tmpDesktopLogo, 'src-tauri', 'icons', 'source-logo.png')), true);
    assert.equal(fs.existsSync(path.join(tmpDesktopLogo, 'scripts', 'customize')), false);
    assert.equal(fs.existsSync(path.join(tmpDesktopLogo, 'LICENSE')), true);
    assert.equal(fs.existsSync(path.join(tmpDesktopLogo, 'src-tauri', 'Cargo.lock')), false);
    // 全量保留 7 扩展时未变更 npm 依赖，应原样保留 pnpm-lock.yaml
    assert.equal(fs.existsSync(path.join(tmpDesktopLogo, 'pnpm-lock.yaml')), true);
    assert.equal(
      fs.existsSync(path.join(tmpDesktopLogo, 'test', 'modules', 'all-extensions-integration.test.tsx')),
      true,
    );

    const logoBrandTs = fs.readFileSync(path.join(tmpDesktopLogo, 'src', 'core', 'config', 'brand.ts'), 'utf8');
    assert.equal(logoBrandTs.includes("import customBrandLogo from '@/assets/brand/logo.png';"), true);
    assert.equal(logoBrandTs.includes("markMode: 'custom'"), true);
    assert.equal(logoBrandTs.includes('customLogoSrc: customBrandLogo'), true);
    assert.equal(logoBrandTs.includes("identifier: 'com.nova.desk.app'"), true);
    assert.equal(logoBrandTs.includes("urlScheme: 'nova-desk'"), true);

    const logoTauriConf = JSON.parse(
      fs.readFileSync(path.join(tmpDesktopLogo, 'src-tauri', 'tauri.conf.json'), 'utf8'),
    );
    assert.equal(logoTauriConf.plugins?.updater?.pubkey, sampleUpdaterPubkey);
    assert.equal(fs.readFileSync(path.join(tmpDesktopLogo, '.env.local'), 'utf8'), localEnvContent);
    assert.equal(
      fs.readFileSync(path.join(tmpDesktopLogo, 'src-tauri', 'tauri.local.conf.json'), 'utf8'),
      localTauriConfContent,
    );
    assert.equal(
      logoRes.report.warnings.some(w => w.includes('.env.local')),
      true,
    );
    assert.equal(
      logoRes.report.warnings.some(w => w.includes('tauri.local.conf.json')),
      true,
    );
    assert.equal(
      logoRes.report.nextSteps.some(s => s.includes('pnpm tauri icon src-tauri/icons/source-logo.png')),
      true,
    );

    // 2. single-desktop 单留单项扩展（--extensions file）+ 无 --logo 降级 monogram
    const fileOnlyRes = await runCli([
      '--cwd',
      tmpDesktopFile,
      '--mode',
      'full',
      '--topology',
      'single',
      '--extensions',
      'file',
      '--slug',
      'nova-file',
      '--brand',
      'Nova File',
      '--desktop-id',
      'com.nova.file.desktop',
      '--force',
      '--no-verify',
      '--json',
    ]);
    assert.equal(fileOnlyRes.exitCode, 0);
    assert.equal(fileOnlyRes.report.ok, true);
    assert.equal(fileOnlyRes.report.guardReport.foundationIntegrityOk, true);
    assert.deepEqual(fileOnlyRes.report.guardReport.residualHits, []);

    const fileBrandTs = fs.readFileSync(path.join(tmpDesktopFile, 'src', 'core', 'config', 'brand.ts'), 'utf8');
    assert.equal(fileBrandTs.includes("markMode: 'monogram'"), true);
    assert.equal(fileBrandTs.includes("customLogoSrc: ''"), true);
    assert.equal(fs.existsSync(path.join(tmpDesktopFile, 'src-tauri', 'Cargo.lock')), false);
    // 裁掉 workspace 与 document 导致独占 npm 依赖变化，应清理过期 pnpm-lock.yaml 并引导重装
    assert.equal(fs.existsSync(path.join(tmpDesktopFile, 'pnpm-lock.yaml')), false);
    assert.equal(
      fileOnlyRes.report.nextSteps.some(s => s.includes('pnpm install')),
      true,
    );
    assert.equal(
      fs.existsSync(path.join(tmpDesktopFile, 'test', 'modules', 'all-extensions-integration.test.tsx')),
      false,
    );

    for (const keptRel of [
      'src/modules/ext-file',
      'src/bridge/ext-file.ts',
      'src-tauri/src/modules/ext_file.rs',
      'src-tauri/capabilities/ext-file.json',
      'test/modules/ext-file.test.tsx',
    ]) {
      assert.equal(fs.existsSync(path.join(tmpDesktopFile, keptRel)), true, `单留 file 时应保留 ${keptRel}`);
    }
    for (const ext of allDesktopExtMeta.filter(e => e.id !== 'file')) {
      for (const removedRel of [
        `src/modules/ext-${ext.id}`,
        `src/bridge/ext-${ext.id}.ts`,
        `src-tauri/src/modules/ext_${ext.snake}.rs`,
        `src-tauri/capabilities/ext-${ext.id}.json`,
        `test/modules/ext-${ext.id}.test.tsx`,
      ]) {
        assert.equal(fs.existsSync(path.join(tmpDesktopFile, removedRel)), false, `单留 file 时应净除 ${removedRel}`);
      }
    }
    const fileOnlyPkg = JSON.parse(fs.readFileSync(path.join(tmpDesktopFile, 'package.json'), 'utf8'));
    for (const prunedDep of [
      '@atlaskit/pragmatic-drag-and-drop',
      '@tiptap/extension-link',
      '@tiptap/extension-task-item',
      '@tiptap/extension-task-list',
      '@tiptap/react',
      '@tiptap/starter-kit',
      'pdfjs-dist',
    ]) {
      assert.equal(fileOnlyPkg.dependencies?.[prunedDep], undefined, `单留 file 时应移除独占依赖 ${prunedDep}`);
    }
    for (const carrierRel of fenceCarrierRels) {
      const content = fs.readFileSync(path.join(tmpDesktopFile, carrierRel), 'utf8');
      assert.equal(content.includes('EXT:FILE:START'), true, `${carrierRel} 应保留 EXT:FILE 围栏`);
      for (const ext of allDesktopExtMeta.filter(e => e.id !== 'file')) {
        assert.equal(
          content.includes(`EXT:${ext.fence}:`),
          false,
          `${carrierRel} 不得残留已裁剪围栏 EXT:${ext.fence}`,
        );
      }
    }
    // 16 项纯进程内 solid:// 事件边界保持完整
    assert.equal(
      fs.readFileSync(path.join(tmpDesktopFile, 'src', 'bridge', 'events.ts'), 'utf8').includes('solid://state-changed'),
      true,
    );
    assert.equal(
      fs
        .readFileSync(path.join(tmpDesktopFile, 'src-tauri', 'src', 'core', 'brand.rs'), 'utf8')
        .includes('solid://state-changed'),
      true,
    );

    // 3. single-desktop 纯内核零扩展态（--extensions none）
    const kernelRes = await runCli([
      '--cwd',
      tmpDesktopKernel,
      '--mode',
      'full',
      '--topology',
      'single',
      '--extensions',
      'none',
      '--slug',
      'nova-core',
      '--brand',
      'Nova Core',
      '--desktop-id',
      'com.nova.core.desktop',
      '--force',
      '--no-verify',
      '--json',
    ]);
    assert.equal(kernelRes.exitCode, 0);
    assert.equal(kernelRes.report.ok, true);
    assert.equal(kernelRes.report.guardReport.foundationIntegrityOk, true);
    assert.deepEqual(kernelRes.report.guardReport.residualHits, []);
    assert.equal(
      fs.existsSync(path.join(tmpDesktopKernel, 'test', 'modules', 'all-extensions-integration.test.tsx')),
      false,
    );
    for (const ext of allDesktopExtMeta) {
      for (const removedRel of [
        `src/modules/ext-${ext.id}`,
        `src/bridge/ext-${ext.id}.ts`,
        `src-tauri/src/modules/ext_${ext.snake}.rs`,
        `src-tauri/capabilities/ext-${ext.id}.json`,
        `test/modules/ext-${ext.id}.test.tsx`,
      ]) {
        assert.equal(fs.existsSync(path.join(tmpDesktopKernel, removedRel)), false, `纯内核态应净除 ${removedRel}`);
      }
    }
    for (const carrierRel of fenceCarrierRels) {
      const content = fs.readFileSync(path.join(tmpDesktopKernel, carrierRel), 'utf8');
      assert.equal(/EXT:[A-Z_]+:(?:START|END)/.test(content), false, `纯内核态 ${carrierRel} 不得残留任何 EXT 围栏`);
    }
    assert.equal(
      fs.readFileSync(path.join(tmpDesktopKernel, 'AGENTS.md'), 'utf8').includes('纯内核常驻态'),
      true,
    );

    // 4. 对单留扩展态与纯内核态真实副本执行前端五步（含自适应 check:ext-prune）与自适应 Rust 校验
    runAdaptiveDesktopVerifyForTest(tmpDesktopFile, realDesktopRoot);
    runAdaptiveDesktopVerifyForTest(tmpDesktopKernel, realDesktopRoot);
  } finally {
    fs.rmSync(tmpLogoPng, { force: true });
    fs.rmSync(tmpDesktopLogo, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    fs.rmSync(tmpDesktopFile, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    fs.rmSync(tmpDesktopKernel, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  }
});

test('REAL-EXT-50: enforces four-domain Desktop ID validation, Cargo.toml local path prerelease block and desktop copy filter hygiene', async () => {
  const realDesktopRoot = path.resolve(import.meta.dirname, '..', '..', '..', 'ateng-solid-desktop');
  if (!fs.existsSync(realDesktopRoot)) {
    return;
  }

  const tmpDesktopGuard = makeTempDir('solid-real-desktop-guard-');
  const tmpFilterSrc = makeTempDir('solid-desktop-copy-filter-src-');
  const tmpFilterDst = makeTempDir('solid-desktop-copy-filter-dst-');

  try {
    copyRealSingleRepoWithoutHeavyDirs(realDesktopRoot, tmpDesktopGuard);

    const baseArgs = extra => [
      '--cwd',
      tmpDesktopGuard,
      '--mode',
      'full',
      '--topology',
      'single',
      '--extensions',
      'none',
      '--slug',
      'acme-desk',
      '--brand',
      'Acme Desk',
      '--force',
      '--no-verify',
      '--dry-run',
      '--json',
      ...extra,
    ];

    // 1. single-desktop 无 javaPackage 必填 --desktop-id
    const missingIdRes = await runCli(baseArgs([]));
    assert.equal(missingIdRes.exitCode, 1);
    assert.equal(missingIdRes.report.errors.some(err => err.includes('--desktop-id')), true);

    // 2. 拦截保留命名空间（com.example.* / com.tauri.* / io.github.atengk.*）与含下划线的 desktopIdentifier
    for (const badId of [
      'com.example.desk',
      'com.tauri.desk',
      'io.github.atengk.solid.desk',
      'com.acme.my_desk',
    ]) {
      const res = await runCli(baseArgs(['--desktop-id', badId]));
      assert.equal(res.exitCode, 1, `应拦截非法 desktopIdentifier: ${badId}`);
    }

    // 3. 拦截含连字符或 Rust 保留关键字的 desktopRustLib
    for (const badLib of ['acme-desk-lib', 'match', 'async']) {
      const res = await runCli(baseArgs(['--desktop-id', 'com.acme.desk', '--desktop-rust-lib', badLib]));
      assert.equal(res.exitCode, 1, `应拦截非法 desktopRustLib: ${badLib}`);
    }

    // 4. 拦截含原厂标识、连续连字符、标准 Web 协议或 23 项高危黑名单的 desktopUrlScheme
    for (const badScheme of [
      'ateng-solid-desk',
      'solid-desktop',
      'atengsolid',
      'javascript',
      'file',
      'http',
      'acme--desk',
    ]) {
      const res = await runCli(baseArgs(['--desktop-id', 'com.acme.desk', '--desktop-scheme', badScheme]));
      assert.equal(res.exitCode, 1, `应拦截非法 desktopUrlScheme: ${badScheme}`);
    }

    // 5. 拦截非法文件名字符展示名与私钥文本注入 Updater 公钥字段
    const badTitleRes = await runCli(baseArgs(['--desktop-id', 'com.acme.desk', '--desktop-title', 'Acme:Desk*']));
    assert.equal(badTitleRes.exitCode, 1);

    const fakePrivateKey = `${['-----BEGIN ', 'PRIVATE KEY-----'].join('')}\nMOCK\n${['-----END ', 'PRIVATE KEY-----'].join('')}`;
    const privateKeyRes = await runCli(
      baseArgs(['--desktop-id', 'com.acme.desk', '--desktop-updater-pubkey', fakePrivateKey]),
    );
    assert.equal(privateKeyRes.exitCode, 1);

    // 6. 合法四域独立覆写（允许单连字符 identifier 与 scheme、snake_case Rust 库名）正常放行
    const validOverrideRes = await runCli(
      baseArgs([
        '--desktop-id',
        'com.acme-corp.desk-app',
        '--desktop-rust-lib',
        'acme_desk_core_lib',
        '--desktop-scheme',
        'acme-desk',
      ]),
    );
    assert.equal(validOverrideRes.exitCode, 0);
    assert.equal(validOverrideRes.report.ok, true);
    assert.equal(validOverrideRes.report.derivedIdentity.desktopIdentifier, 'com.acme-corp.desk-app');
    assert.equal(validOverrideRes.report.derivedIdentity.desktopRustLib, 'acme_desk_core_lib');
    assert.equal(validOverrideRes.report.derivedIdentity.desktopUrlScheme, 'acme-desk');

    // 7. src-tauri/Cargo.toml 注入未注释 path = "../" 触发退出码 3 拦截，传 --allow-prerelease 放行
    const cargoPath = path.join(tmpDesktopGuard, 'src-tauri', 'Cargo.toml');
    const origCargo = fs.readFileSync(cargoPath, 'utf8');
    fs.writeFileSync(
      cargoPath,
      origCargo.replace(/^\[dependencies\]\r?\n/m, '[dependencies]\nlocal_demo_crate = { path = "../local-crate" }\n'),
      'utf8',
    );
    const blockedRes = await runCli(baseArgs(['--desktop-id', 'com.acme.desk']));
    assert.equal(blockedRes.exitCode, 3);
    assert.equal(blockedRes.report.guardReport.prereleaseBlocked, true);
    assert.equal(
      blockedRes.report.guardReport.prereleaseHits.some(hit => hit.reason.includes('path = "../"')),
      true,
    );

    const allowedRes = await runCli(baseArgs(['--desktop-id', 'com.acme.desk', '--allow-prerelease']));
    assert.equal(allowedRes.exitCode, 0);
    assert.equal(
      allowedRes.report.warnings.some(w => w.startsWith('PRERELEASE_FOUNDATION_ALLOWED')),
      true,
    );

    // 8. 验证 copyRealWorkspaceWithoutHeavyDirs 精准跳过桌面生成物 src-tauri/gen 与本地私密配置/密钥，不误伤普通 src/gen
    writeFile(path.join(tmpFilterSrc, 'src-tauri', 'Cargo.toml'), '[package]\nname = "sample"\n');
    writeFile(path.join(tmpFilterSrc, 'src-tauri', 'tauri.conf.json'), '{}\n');
    writeFile(path.join(tmpFilterSrc, 'src', 'gen', 'keep.ts'), 'export const keep = true;\n');
    writeFile(path.join(tmpFilterSrc, 'src-tauri', 'gen', 'schemas', 'desktop-schema.json'), '{}\n');
    writeFile(path.join(tmpFilterSrc, 'src-tauri', 'tauri.local.conf.json'), '{"productName":"local"}\n');
    for (const secretFile of ['src-tauri/signing.key', 'certs/dev.pem', 'certs/apple.p12', 'certs/win.pfx']) {
      writeFile(path.join(tmpFilterSrc, secretFile), 'placeholder-secret\n');
    }

    copyRealWorkspaceWithoutHeavyDirs(tmpFilterSrc, tmpFilterDst);
    assert.equal(fs.existsSync(path.join(tmpFilterDst, 'src-tauri', 'Cargo.toml')), true);
    assert.equal(fs.existsSync(path.join(tmpFilterDst, 'src-tauri', 'tauri.conf.json')), true);
    assert.equal(fs.existsSync(path.join(tmpFilterDst, 'src', 'gen', 'keep.ts')), true);
    assert.equal(fs.existsSync(path.join(tmpFilterDst, 'src-tauri', 'gen')), false);
    assert.equal(fs.existsSync(path.join(tmpFilterDst, 'src-tauri', 'tauri.local.conf.json')), false);
    for (const secretFile of ['src-tauri/signing.key', 'certs/dev.pem', 'certs/apple.p12', 'certs/win.pfx']) {
      assert.equal(fs.existsSync(path.join(tmpFilterDst, secretFile)), false, `拷贝应跳过私密文件 ${secretFile}`);
    }
  } finally {
    fs.rmSync(tmpDesktopGuard, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    fs.rmSync(tmpFilterSrc, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    fs.rmSync(tmpFilterDst, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  }
});

test('REAL-EXT-51: registers 23rd extension portal and 5th shared asset vben-markdown-sanitize with 4-way ai × portal cross-pruning matrix on real workspace', async () => {
  // 1. 声明完整性校验：24 项官方扩展 + 5 项共享底座资产
  assert.equal(OFFICIAL_EXTENSIONS.length, 24);
  assert.deepEqual(
    SHARED_FOUNDATION_ASSETS.map(asset => asset.id),
    ['realtime', 'sms-mail', 'barcode-qrcode', 'document', 'vben-markdown-sanitize'],
  );

  const vbenMarkdownAsset = SHARED_FOUNDATION_ASSETS.find(asset => asset.id === 'vben-markdown-sanitize');
  assert.ok(vbenMarkdownAsset);
  assert.deepEqual(vbenMarkdownAsset.owners, ['ai', 'portal']);
  assert.deepEqual(vbenMarkdownAsset.adminWebVbenPackageDependencies, ['markdown-it', 'dompurify']);
  assert.deepEqual(vbenMarkdownAsset.adminWebVbenCspellWords, ['dompurify']);

  const portalSpec = OFFICIAL_EXTENSIONS.find(spec => spec.id === 'portal');
  assert.ok(portalSpec);
  assert.deepEqual(portalSpec.requiresExtensions, []);
  assert.equal(portalSpec.requiresServer, true);
  assert.equal(portalSpec.skipProdFiles, false);
  assert.deepEqual(portalSpec.anchorsExclusionMarkerIds, ['PORTAL_DEP', 'PORTAL_CFG', 'PORTAL_COMPOSE']);
  assert.equal(portalSpec.anchorsExclusionPatterns.length, 1);
  assert.deepEqual(portalSpec.runtimeToggleConfigKeys, ['ateng.solid.ext.portal.enabled']);
  assert.deepEqual(portalSpec.runtimeToggleEnvVars, ['SOLID_EXT_PORTAL_ENABLED']);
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
  assert.deepEqual(portalSpec.adminWebVben.packageDependencies, []);
  assert.deepEqual(portalSpec.adminWebVben.cspellWords, []);
  assert.equal(portalSpec.e2e.extraPaths.length, 7);
  assert.deepEqual(portalSpec.compose.markerIds, ['PORTAL_COMPOSE']);
  assert.equal(portalSpec.compose.envVars.length, 10);

  // 2. ai × portal 四态引用计数真值表
  const officialAllIds = OFFICIAL_EXTENSIONS.map(spec => spec.id);
  const baseKeep = ['notice', 'auth-otp', 'auth-mfa', 'document'];
  assert.deepEqual(
    resolvePrunedSharedAssets([...baseKeep, 'ai', 'portal'], SHARED_FOUNDATION_ASSETS, {
      allExtensionIds: officialAllIds,
    }),
    [],
  );
  assert.deepEqual(
    resolvePrunedSharedAssets([...baseKeep, 'ai'], SHARED_FOUNDATION_ASSETS, {
      allExtensionIds: officialAllIds,
    }),
    [],
  );
  assert.deepEqual(
    resolvePrunedSharedAssets([...baseKeep, 'portal'], SHARED_FOUNDATION_ASSETS, {
      allExtensionIds: officialAllIds,
    }),
    [],
  );
  assert.deepEqual(
    resolvePrunedSharedAssets(baseKeep, SHARED_FOUNDATION_ASSETS, {
      allExtensionIds: officialAllIds,
    }).map(a => a.id),
    ['vben-markdown-sanitize'],
  );

  // 3. 真实工作区副本四态交叉裁剪（ai+portal / 单留 portal 裁 ai / 单留 ai 裁 portal / 双裁归零）
  const realRoot = path.resolve(import.meta.dirname, '..', '..', '..');
  if (
    !fs.existsSync(path.join(realRoot, 'ateng-solid-server', 'ateng-solid-ext-portal')) ||
    !fs.existsSync(path.join(realRoot, 'ateng-solid-admin-web-vben'))
  ) {
    return;
  }

  const dirBoth = makeTempDir('solid-real-portal-both-');
  const dirPortalOnly = makeTempDir('solid-real-portal-only-');
  const dirAiOnly = makeTempDir('solid-real-portal-ai-only-');
  const dirNeither = makeTempDir('solid-real-portal-neither-');

  try {
    copyRealWorkspaceWithoutHeavyDirs(realRoot, dirBoth);
    copyRealWorkspaceWithoutHeavyDirs(realRoot, dirPortalOnly);
    copyRealWorkspaceWithoutHeavyDirs(realRoot, dirAiOnly);
    copyRealWorkspaceWithoutHeavyDirs(realRoot, dirNeither);

    const prevCwd = process.cwd();
    let resBoth;
    let resPortalOnly;
    let resAiOnly;
    let resNeither;
    try {
      process.chdir(dirBoth);
      resBoth = await runCli(
        commonCliArgs(['--portal-web', 'portal', '--extensions', 'ai,portal', '--keep-e2e', '--allow-prerelease']),
      );
      process.chdir(dirPortalOnly);
      resPortalOnly = await runCli(
        commonCliArgs(['--portal-web', 'portal', '--extensions', 'portal', '--keep-e2e', '--allow-prerelease']),
      );
      process.chdir(dirAiOnly);
      resAiOnly = await runCli(
        commonCliArgs(['--portal-web', 'none', '--extensions', 'ai', '--keep-e2e', '--allow-prerelease']),
      );
      process.chdir(dirNeither);
      resNeither = await runCli(
        commonCliArgs(['--portal-web', 'none', '--extensions', 'none', '--keep-e2e', '--allow-prerelease']),
      );
    } finally {
      process.chdir(prevCwd);
    }

    // 3a. ai + portal 双留：双端模块、共享依赖与全部路由均保留
    assert.equal(resBoth.exitCode, 0);
    assert.equal(resBoth.report.ok, true);
    assert.equal(resBoth.report.guardReport.foundationIntegrityOk, true);
    assert.deepEqual(resBoth.report.guardReport.residualHits, []);
    assert.equal(resBoth.report.stackProfile.prunedSharedAssets.includes('vben-markdown-sanitize'), false);
    const vbenBothPkg = JSON.parse(
      fs.readFileSync(path.join(dirBoth, 'acme-erp-admin-web-vben', 'apps', 'web-admin', 'package.json'), 'utf8'),
    );
    assert.equal(Object.hasOwn(vbenBothPkg.dependencies || {}, 'markdown-it'), true);
    assert.equal(Object.hasOwn(vbenBothPkg.dependencies || {}, 'dompurify'), true);
    assert.equal(
      fs.existsSync(
        path.join(
          dirBoth,
          'acme-erp-server',
          'acme-erp-ext-portal/src/main/java/com/acme/erp/ext/portal/properties/AcmeErpExtPortalProperties.java',
        ),
      ),
      true,
    );

    // 3b. 单裁 ai 保留 portal：vben-markdown-sanitize 必须保留（markdown-it/dompurify/catalog/cspell 完好），ext-ai 净除
    assert.equal(resPortalOnly.exitCode, 0);
    assert.equal(resPortalOnly.report.ok, true);
    assert.equal(resPortalOnly.report.guardReport.foundationIntegrityOk, true);
    assert.deepEqual(resPortalOnly.report.guardReport.residualHits, []);
    assert.deepEqual(
      [...resPortalOnly.report.stackProfile.prunedSharedAssets].sort(),
      ['barcode-qrcode', 'document', 'realtime', 'sms-mail'],
    );
    const srvPortalOnly = path.join(dirPortalOnly, 'acme-erp-server');
    assert.equal(fs.existsSync(path.join(srvPortalOnly, 'acme-erp-ext-portal')), true);
    assert.equal(fs.existsSync(path.join(srvPortalOnly, 'acme-erp-ext-ai')), false);
    const portalOnlyRoutes = JSON.parse(
      fs.readFileSync(path.join(srvPortalOnly, 'deploy', 'nacos', 'gateway-routes.json'), 'utf8'),
    );
    assert.equal(portalOnlyRoutes.some(r => r.id === 'acme-erp-ext-portal-public-write'), true);
    assert.equal(portalOnlyRoutes.some(r => r.id === 'acme-erp-ext-portal-public-read'), true);
    assert.equal(portalOnlyRoutes.some(r => r.id === 'acme-erp-ext-portal-admin'), true);

    const webPortalOnly = path.join(dirPortalOnly, 'acme-erp-admin-web');
    assert.equal(fs.existsSync(path.join(webPortalOnly, 'src', 'modules', 'ext-portal')), true);
    assert.equal(fs.existsSync(path.join(webPortalOnly, 'tests', 'extensions', 'extPortalViews.spec.ts')), true);
    const webPortalOnlyPkg = JSON.parse(fs.readFileSync(path.join(webPortalOnly, 'package.json'), 'utf8'));
    assert.equal(Object.hasOwn(webPortalOnlyPkg.dependencies || {}, '@atengk/editor-vue'), true);

    const vbenPortalOnly = path.join(dirPortalOnly, 'acme-erp-admin-web-vben');
    assert.equal(fs.existsSync(path.join(vbenPortalOnly, 'apps', 'web-admin', 'src', 'modules', 'ext-portal')), true);
    assert.equal(fs.existsSync(path.join(vbenPortalOnly, 'apps', 'web-admin', 'src', 'modules', 'ext-ai')), false);
    const vbenPortalOnlyPkg = JSON.parse(
      fs.readFileSync(path.join(vbenPortalOnly, 'apps', 'web-admin', 'package.json'), 'utf8'),
    );
    assert.equal(Object.hasOwn(vbenPortalOnlyPkg.dependencies || {}, 'markdown-it'), true);
    assert.equal(Object.hasOwn(vbenPortalOnlyPkg.dependencies || {}, 'dompurify'), true);
    const vbenPortalOnlyWs = fs.readFileSync(path.join(vbenPortalOnly, 'pnpm-workspace.yaml'), 'utf8');
    assert.match(vbenPortalOnlyWs, /^  markdown-it:/m);
    assert.match(vbenPortalOnlyWs, /^  dompurify:/m);
    const vbenPortalOnlyCspell = JSON.parse(fs.readFileSync(path.join(vbenPortalOnly, 'cspell.json'), 'utf8'));
    assert.equal(vbenPortalOnlyCspell.words.includes('dompurify'), true);
    assert.equal(vbenPortalOnlyCspell.words.includes('dashscope'), false);

    // 3c. 单裁 portal 保留 ai：保留共享 markdown-it/dompurify/dompurify 词条，净除 ext-portal、@atengk/editor-vue 与 EXT:PORTAL_CFG 围栏
    assert.equal(resAiOnly.exitCode, 0);
    assert.equal(resAiOnly.report.ok, true);
    assert.equal(resAiOnly.report.guardReport.foundationIntegrityOk, true);
    assert.deepEqual(resAiOnly.report.guardReport.residualHits, []);
    assert.equal(resAiOnly.report.stackProfile.prunedSharedAssets.includes('vben-markdown-sanitize'), false);

    const srvAiOnly = path.join(dirAiOnly, 'acme-erp-server');
    assert.equal(fs.existsSync(path.join(srvAiOnly, 'acme-erp-ext-portal')), false);
    assert.equal(fs.existsSync(path.join(srvAiOnly, 'acme-erp-ext-ai')), true);
    for (const pomRel of ['pom.xml', 'acme-erp-bootstrap/pom.xml', 'acme-erp-cloud/acme-erp-cloud-system/pom.xml']) {
      const pomText = fs.readFileSync(path.join(srvAiOnly, pomRel), 'utf8');
      assert.equal(pomText.includes('ext-portal'), false);
      assert.equal(pomText.includes('EXT:PORTAL_DEP'), false);
    }
    const aiOnlyRoutes = JSON.parse(
      fs.readFileSync(path.join(srvAiOnly, 'deploy', 'nacos', 'gateway-routes.json'), 'utf8'),
    );
    assert.equal(aiOnlyRoutes.some(r => String(r.id).includes('ext-portal')), false);

    const webAiOnly = path.join(dirAiOnly, 'acme-erp-admin-web');
    assert.equal(fs.existsSync(path.join(webAiOnly, 'src', 'modules', 'ext-portal')), false);
    assert.equal(fs.existsSync(path.join(webAiOnly, 'tests', 'extensions', 'extPortalViews.spec.ts')), false);
    const webAiOnlyPkg = JSON.parse(fs.readFileSync(path.join(webAiOnly, 'package.json'), 'utf8'));
    assert.equal(Object.hasOwn(webAiOnlyPkg.dependencies || {}, '@atengk/editor-vue'), false);
    const webAiOnlyArchTest = fs.readFileSync(
      path.join(webAiOnly, 'tests', 'extensions', 'extensionArchitecture.spec.ts'),
      'utf8',
    );
    assert.equal(webAiOnlyArchTest.includes('EXT:PORTAL_CFG'), false);
    assert.equal(webAiOnlyArchTest.includes('ext-portal'), false);
    assert.equal(webAiOnlyArchTest.includes('@atengk/editor-vue'), false);

    const vbenAiOnly = path.join(dirAiOnly, 'acme-erp-admin-web-vben');
    assert.equal(fs.existsSync(path.join(vbenAiOnly, 'apps', 'web-admin', 'src', 'modules', 'ext-portal')), false);
    const vbenAiOnlyPkg = JSON.parse(
      fs.readFileSync(path.join(vbenAiOnly, 'apps', 'web-admin', 'package.json'), 'utf8'),
    );
    assert.equal(Object.hasOwn(vbenAiOnlyPkg.dependencies || {}, 'markdown-it'), true);
    assert.equal(Object.hasOwn(vbenAiOnlyPkg.dependencies || {}, 'dompurify'), true);
    const vbenAiOnlyCspell = JSON.parse(fs.readFileSync(path.join(vbenAiOnly, 'cspell.json'), 'utf8'));
    assert.equal(vbenAiOnlyCspell.words.includes('dompurify'), true);

    // 3d. 双裁 ai 与 portal（--extensions none）：引用计数归零，净除全部共享依赖、catalog 与 dompurify 词条
    assert.equal(resNeither.exitCode, 0);
    assert.equal(resNeither.report.ok, true);
    assert.equal(resNeither.report.guardReport.foundationIntegrityOk, true);
    assert.deepEqual(resNeither.report.guardReport.residualHits, []);
    assert.deepEqual(
      [...resNeither.report.stackProfile.prunedSharedAssets].sort(),
      ['barcode-qrcode', 'document', 'realtime', 'sms-mail', 'vben-markdown-sanitize'],
    );
    const vbenNeither = path.join(dirNeither, 'acme-erp-admin-web-vben');
    const vbenNeitherPkg = JSON.parse(
      fs.readFileSync(path.join(vbenNeither, 'apps', 'web-admin', 'package.json'), 'utf8'),
    );
    assert.equal(Object.hasOwn(vbenNeitherPkg.dependencies || {}, 'markdown-it'), false);
    assert.equal(Object.hasOwn(vbenNeitherPkg.dependencies || {}, 'dompurify'), false);
    const vbenNeitherWs = fs.readFileSync(path.join(vbenNeither, 'pnpm-workspace.yaml'), 'utf8');
    assert.equal(/^  markdown-it:/m.test(vbenNeitherWs), false);
    assert.equal(/^  dompurify:/m.test(vbenNeitherWs), false);
    const vbenNeitherCspell = JSON.parse(fs.readFileSync(path.join(vbenNeither, 'cspell.json'), 'utf8'));
    assert.equal(vbenNeitherCspell.words.includes('dompurify'), false);
    for (const rel of portalSpec.e2e.extraPaths) {
      assert.equal(fs.existsSync(path.join(dirNeither, rel)), false, `双裁时应清理门户 E2E 资产 ${rel}`);
    }
  } finally {
    fs.rmSync(dirBoth, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    fs.rmSync(dirPortalOnly, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    fs.rmSync(dirAiOnly, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    fs.rmSync(dirNeither, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  }
});

test('REAL-EXT-52: real workspace v1.6 multi-profile portal matrix covers dry-run, polyrepo, server+portal profileless compose, dual legacy convergence, monorepo CI, brand dual states and selective E2E pruning', async () => {
  const realRoot = path.resolve(import.meta.dirname, '..', '..', '..');
  if (!fs.existsSync(path.join(realRoot, 'ateng-solid-portal-web'))) {
    return;
  }

  const bashBin = resolveBashForTest();
  const dirDryRun = makeTempDir('solid-real-v16-dry-');
  const dirFullPoly = makeTempDir('solid-real-v16-poly-');
  const dirSrvPortalOnly = makeTempDir('solid-real-v16-srv-portal-');
  const dirLegacyV15 = makeTempDir('solid-real-v16-legacy-v15-');
  const dirAutoNoPortal = makeTempDir('solid-real-v16-auto-no-portal-');
  const dirMonoPortal = makeTempDir('solid-real-v16-mono-');
  const dirBrandKeep = makeTempDir('solid-real-v16-brand-keep-');
  const dirBrandPrune = makeTempDir('solid-real-v16-brand-prune-');
  const dirE2eBackendPortal = makeTempDir('solid-real-v16-e2e-backend-portal-');
  const legacyV15ManifestPath = path.join(os.tmpdir(), `solid-legacy-v15-${Date.now()}.json`);

  const allDirs = [
    dirDryRun,
    dirFullPoly,
    dirSrvPortalOnly,
    dirLegacyV15,
    dirAutoNoPortal,
    dirMonoPortal,
    dirBrandKeep,
    dirBrandPrune,
    dirE2eBackendPortal,
  ];

  try {
    for (const d of allDirs) {
      copyRealWorkspaceWithoutHeavyDirs(realRoot, d);
    }

    fs.writeFileSync(
      legacyV15ManifestPath,
      JSON.stringify({
        schemaVersion: '1.5',
        mode: 'full',
        topology: 'polyrepo',
        serverMode: 'monolith',
        adminWebVariant: 'admin-web',
        desktopVariant: 'none',
        extensions: 'all',
        projectSlug: 'acme-v15',
        javaPackage: 'com.acme.v15',
        brandShortName: 'Acme V15',
        appTitle: 'Acme V15 后台',
      }),
      'utf8',
    );

    const prevCwd = process.cwd();
    let resDryRun;
    let resFullPoly;
    let resSrvPortalOnly;
    let resLegacyV15;
    let resAutoNoPortal;
    let resMonoPortal;
    let resBrandKeep;
    let resBrandPrune;
    let resE2eBackendPortal;

    try {
      // 1. --dry-run --json（v1.6 演练零落盘）
      process.chdir(dirDryRun);
      resDryRun = await runCli([
        '--dry-run',
        '--mode',
        'full',
        '--topology',
        'polyrepo',
        '--server-mode',
        'monolith',
        '--admin-web',
        'admin-web',
        '--mp',
        'none',
        '--app',
        'none',
        '--desktop',
        'none',
        '--portal-web',
        'portal',
        '--extensions',
        'portal',
        '--keep-e2e',
        '--slug',
        'acme-dry-portal',
        '--package',
        'com.acme.dryportal',
        '--brand',
        'Acme Dry',
        '--title',
        'Acme 控制台',
        '--portal-title',
        'Acme 企业官网',
        '--allow-prerelease',
        '--force',
        '--no-verify',
        '--json',
      ]);

      // 2. Polyrepo 全量保留双后端 + 双管理端 + 门户
      process.chdir(dirFullPoly);
      resFullPoly = await runCli([
        '--mode',
        'full',
        '--topology',
        'polyrepo',
        '--server-mode',
        'both',
        '--admin-web',
        'both',
        '--mp',
        'none',
        '--app',
        'none',
        '--desktop',
        'none',
        '--portal-web',
        'portal',
        '--extensions',
        'all',
        '--slug',
        'acme-site',
        '--package',
        'com.acme.site',
        '--brand',
        'Acme Site',
        '--title',
        'Acme 控制台',
        '--portal-title',
        'Acme 集团官网',
        '--primary-color',
        '#0f766e',
        '--allow-prerelease',
        '--force',
        '--no-verify',
        '--json',
      ]);

      // 3. 纯后端 + 门户独留（adminWebVariant=none）：根 Compose 留存且自动移除 profiles: ["portal"] 与守卫
      process.chdir(dirSrvPortalOnly);
      resSrvPortalOnly = await runCli([
        '--mode',
        'full',
        '--topology',
        'polyrepo',
        '--server-mode',
        'monolith',
        '--admin-web',
        'none',
        '--mp',
        'none',
        '--app',
        'none',
        '--desktop',
        'none',
        '--portal-web',
        'portal',
        '--extensions',
        'portal',
        '--slug',
        'acme-only-portal',
        '--package',
        'com.acme.onlyportal',
        '--brand',
        'Acme Portal',
        '--title',
        'Acme 平台',
        '--portal-title',
        'Acme 独立官网',
        '--allow-prerelease',
        '--force',
        '--no-verify',
        '--json',
      ]);

      // 4a. 历史 v1.5 清单（未显式传 portalWebVariant，即便 extensions=all）自动收敛移除门户仓
      process.chdir(dirLegacyV15);
      resLegacyV15 = await runCli([
        '--config',
        legacyV15ManifestPath,
        '--allow-prerelease',
        '--force',
        '--no-verify',
        '--json',
      ]);

      // 4b. 无版本 CLI + --extensions none（不传 --portal-web）自动收敛移除门户仓
      process.chdir(dirAutoNoPortal);
      resAutoNoPortal = await runCli([
        '--mode',
        'full',
        '--topology',
        'polyrepo',
        '--server-mode',
        'monolith',
        '--admin-web',
        'admin-web',
        '--mp',
        'none',
        '--app',
        'none',
        '--desktop',
        'none',
        '--extensions',
        'none',
        '--slug',
        'acme-no-portal',
        '--package',
        'com.acme.noportal',
        '--brand',
        'Acme Core',
        '--title',
        'Acme 核心后台',
        '--allow-prerelease',
        '--force',
        '--no-verify',
        '--json',
      ]);

      // 5. Monorepo 聚合保留门户：生成 portal-web-ci 与 .gitignore .react-router/
      process.chdir(dirMonoPortal);
      resMonoPortal = await runCli([
        '--mode',
        'full',
        '--topology',
        'monorepo',
        '--server-mode',
        'monolith',
        '--admin-web',
        'admin-web',
        '--mp',
        'none',
        '--app',
        'none',
        '--desktop',
        'none',
        '--portal-web',
        'portal',
        '--extensions',
        'portal',
        '--slug',
        'acme-mono-site',
        '--package',
        'com.acme.monosite',
        '--brand',
        'Acme Mono',
        '--title',
        'Acme 单仓后台',
        '--portal-title',
        'Acme 单仓官网',
        '--allow-prerelease',
        '--force',
        '--no-verify',
        '--json',
      ]);

      // 6a. brand 轻度换标保留门户
      process.chdir(dirBrandKeep);
      resBrandKeep = await runCli([
        '--mode',
        'brand',
        '--topology',
        'polyrepo',
        '--server-mode',
        'both',
        '--admin-web',
        'both',
        '--mp',
        'none',
        '--app',
        'none',
        '--desktop',
        'none',
        '--portal-web',
        'portal',
        '--extensions',
        'portal',
        '--slug',
        'acme-brand-keep',
        '--brand',
        'Acme Brand',
        '--title',
        'Acme 换标后台',
        '--portal-title',
        'Acme 换标官网',
        '--portal-origin',
        'https://brand.acme.com/',
        '--primary-color',
        '#0f766e',
        '--allow-prerelease',
        '--force',
        '--no-verify',
        '--json',
      ]);

      // 6b. brand 轻度换标单裁门户（server=both + admin-web=both + portal-web=none）触发 Compose 重写净除 portal-web
      process.chdir(dirBrandPrune);
      resBrandPrune = await runCli([
        '--mode',
        'brand',
        '--topology',
        'polyrepo',
        '--server-mode',
        'both',
        '--admin-web',
        'both',
        '--mp',
        'none',
        '--app',
        'none',
        '--desktop',
        'none',
        '--portal-web',
        'none',
        '--slug',
        'acme-brand-prune',
        '--brand',
        'Acme Prune',
        '--title',
        'Acme 无门户后台',
        '--allow-prerelease',
        '--force',
        '--no-verify',
        '--json',
      ]);

      // 7. --keep-e2e 且保留后端 portal 扩展但裁剪 portal-web：保留 ext-portal.spec.ts，精准删 portal-{core,collab}.spec.ts
      process.chdir(dirE2eBackendPortal);
      resE2eBackendPortal = await runCli([
        '--mode',
        'full',
        '--topology',
        'polyrepo',
        '--server-mode',
        'monolith',
        '--admin-web',
        'admin-web',
        '--mp',
        'none',
        '--app',
        'none',
        '--desktop',
        'none',
        '--portal-web',
        'none',
        '--extensions',
        'portal',
        '--keep-e2e',
        '--slug',
        'acme-cms-only',
        '--package',
        'com.acme.cmsonly',
        '--brand',
        'Acme CMS',
        '--title',
        'Acme CMS 后台',
        '--allow-prerelease',
        '--force',
        '--no-verify',
        '--json',
      ]);
    } finally {
      process.chdir(prevCwd);
    }

    // 断言 1：dry-run 报告 v1.6 且零落盘
    assert.equal(resDryRun.exitCode, 0);
    assert.equal(resDryRun.report.ok, true);
    assert.equal(resDryRun.report.dryRun, true);
    assert.equal(resDryRun.report.schemaVersion, '1.6');
    assert.equal(resDryRun.report.stackProfile.portalWebVariant, 'portal');
    assert.equal(resDryRun.report.derivedIdentity.portalWebRepoName, 'acme-dry-portal-portal-web');
    assert.equal(resDryRun.report.derivedIdentity.portalPublicOrigin, '');
    assert.equal(fs.existsSync(path.join(dirDryRun, 'ateng-solid-portal-web')), true);
    assert.equal(fs.existsSync(path.join(dirDryRun, 'acme-dry-portal-portal-web')), false);

    // 断言 2：Polyrepo 全量保留门户（带 Profile 与守卫、双态主色与零残留）
    assert.equal(resFullPoly.exitCode, 0);
    assert.equal(resFullPoly.report.ok, true);
    assert.equal(resFullPoly.report.schemaVersion, '1.6');
    assert.equal(resFullPoly.report.guardReport.foundationIntegrityOk, true);
    assert.deepEqual(resFullPoly.report.guardReport.residualHits, []);
    const polyPortalDir = path.join(dirFullPoly, 'acme-site-portal-web');
    assert.equal(fs.existsSync(polyPortalDir), true);
    assert.equal(fs.existsSync(path.join(dirFullPoly, 'ateng-solid-portal-web')), false);
    assert.equal(fs.existsSync(path.join(polyPortalDir, 'pnpm-lock.yaml')), true);
    assert.equal(fs.existsSync(path.join(polyPortalDir, 'scripts', 'customize')), false);
    assert.equal(fs.existsSync(path.join(polyPortalDir, 'docs', 'adr')), false);
    assert.equal(fs.existsSync(path.join(polyPortalDir, 'AGENTS.md')), true);
    const polyTokens = fs.readFileSync(path.join(polyPortalDir, 'app', 'styles', 'tokens.css'), 'utf8');
    assert.equal(polyTokens.includes('--solid-portal-primary-light: #0f766e;'), true);
    const polyMonoCompose = fs.readFileSync(path.join(dirFullPoly, 'deploy', 'compose', 'compose.yaml'), 'utf8');
    const polyCloudCompose = fs.readFileSync(path.join(dirFullPoly, 'deploy', 'compose', 'compose.cloud.yaml'), 'utf8');
    assert.equal(polyMonoCompose.includes('  portal-web:'), true);
    assert.equal(polyMonoCompose.includes('profiles: ["portal"]'), true);
    assert.equal(polyCloudCompose.includes('  portal-web:'), true);
    assert.equal(polyCloudCompose.includes('profiles: ["portal"]'), true);
    const polyDeploySh = path.join(dirFullPoly, 'deploy', 'compose', 'deploy.sh');
    assert.equal(fs.readFileSync(polyDeploySh, 'utf8').includes('enforce_portal_profile_guard'), true);
    execFileSync(bashBin, ['-n', path.basename(polyDeploySh)], { cwd: path.dirname(polyDeploySh), stdio: 'pipe' });
    const polyRuntimeSh = path.join(dirFullPoly, 'scripts', 'acme-site.sh');
    const polyRuntimeText = fs.readFileSync(polyRuntimeSh, 'utf8');
    assert.equal(polyRuntimeText.includes('PORTAL_WEB_DIR='), true);
    assert.equal(polyRuntimeText.includes('is_http_healthz_ok'), true);
    execFileSync(bashBin, ['-n', path.basename(polyRuntimeSh)], { cwd: path.dirname(polyRuntimeSh), stdio: 'pipe' });

    // 断言 3：纯后端 + 门户独留（无管理端）-> 根 Compose 留存且自动去 Profile 与守卫
    assert.equal(resSrvPortalOnly.exitCode, 0);
    assert.equal(resSrvPortalOnly.report.ok, true);
    assert.equal(resSrvPortalOnly.report.guardReport.foundationIntegrityOk, true);
    assert.deepEqual(resSrvPortalOnly.report.guardReport.residualHits, []);
    assert.equal(fs.existsSync(path.join(dirSrvPortalOnly, 'ateng-solid-admin-web')), false);
    assert.equal(fs.existsSync(path.join(dirSrvPortalOnly, 'ateng-solid-admin-web-vben')), false);
    const onlyPortalCompose = fs.readFileSync(path.join(dirSrvPortalOnly, 'deploy', 'compose', 'compose.yaml'), 'utf8');
    assert.equal(onlyPortalCompose.includes('  portal-web:'), true);
    assert.equal(onlyPortalCompose.includes('profiles: ["portal"]'), false);
    const onlyPortalDeploySh = path.join(dirSrvPortalOnly, 'deploy', 'compose', 'deploy.sh');
    const onlyPortalDeployText = fs.readFileSync(onlyPortalDeploySh, 'utf8');
    assert.equal(onlyPortalDeployText.includes('portal-web'), true);
    assert.equal(onlyPortalDeployText.includes('enforce_portal_profile_guard'), false);
    execFileSync(bashBin, ['-n', path.basename(onlyPortalDeploySh)], {
      cwd: path.dirname(onlyPortalDeploySh),
      stdio: 'pipe',
    });
    const onlyPortalRuntimeSh = path.join(dirSrvPortalOnly, 'scripts', 'acme-only-portal.sh');
    execFileSync(bashBin, ['-n', path.basename(onlyPortalRuntimeSh)], {
      cwd: path.dirname(onlyPortalRuntimeSh),
      stdio: 'pipe',
    });
    assert.equal(
      fs.readFileSync(path.join(dirSrvPortalOnly, '.gitignore'), 'utf8').includes('/acme-only-portal-portal-web/'),
      true,
    );

    // 断言 4：v1.5 历史清单与无版本 --extensions none 双重隐式收敛
    assert.equal(resLegacyV15.exitCode, 0);
    assert.equal(resLegacyV15.report.stackProfile.portalWebVariant, 'none');
    assert.equal(
      resLegacyV15.report.warnings.some(w => w.startsWith('PORTAL_WEB_PRUNED_FOR_LEGACY_SCHEMA')),
      true,
    );
    assert.equal(resLegacyV15.report.guardReport.foundationIntegrityOk, true);
    assert.deepEqual(resLegacyV15.report.guardReport.residualHits, []);
    assert.equal(fs.existsSync(path.join(dirLegacyV15, 'ateng-solid-portal-web')), false);
    assert.equal(fs.existsSync(path.join(dirLegacyV15, 'acme-v15-portal-web')), false);

    assert.equal(resAutoNoPortal.exitCode, 0);
    assert.equal(resAutoNoPortal.report.stackProfile.portalWebVariant, 'none');
    assert.equal(
      resAutoNoPortal.report.warnings.some(w => w.startsWith('PORTAL_WEB_AUTO_PRUNED_WITHOUT_PORTAL')),
      true,
    );
    assert.equal(resAutoNoPortal.report.guardReport.foundationIntegrityOk, true);
    assert.deepEqual(resAutoNoPortal.report.guardReport.residualHits, []);
    assert.equal(fs.existsSync(path.join(dirAutoNoPortal, 'ateng-solid-portal-web')), false);
    assert.equal(fs.existsSync(path.join(dirAutoNoPortal, 'acme-no-portal-portal-web')), false);

    // 断言 5：Monorepo 生成 portal-web-ci 与 .gitignore 门户构建忽略项
    assert.equal(resMonoPortal.exitCode, 0);
    assert.equal(resMonoPortal.report.guardReport.foundationIntegrityOk, true);
    assert.deepEqual(resMonoPortal.report.guardReport.residualHits, []);
    const monoPortalDir = path.join(dirMonoPortal, 'acme-mono-site-portal-web');
    assert.equal(fs.existsSync(monoPortalDir), true);
    assert.equal(fs.existsSync(path.join(monoPortalDir, '.git')), false);
    assert.equal(fs.existsSync(path.join(monoPortalDir, '.github')), false);
    assert.equal(fs.existsSync(path.join(monoPortalDir, '.githooks')), false);
    const monoCi = fs.readFileSync(path.join(dirMonoPortal, '.github', 'workflows', 'ci.yml'), 'utf8');
    assert.equal(monoCi.includes('portal_web_changed:'), true);
    assert.equal(monoCi.includes('portal-web-ci:'), true);
    assert.equal(monoCi.includes('acme-mono-site-portal-web/**'), true);
    assert.equal(monoCi.includes('node --check build/server-entry.mjs'), true);
    const monoGi = fs.readFileSync(path.join(dirMonoPortal, '.gitignore'), 'utf8');
    assert.equal(monoGi.includes('.react-router/'), true);
    assert.equal(monoGi.includes('build/'), true);
    assert.equal(monoGi.includes('/ateng-solid-portal-web/'), false);

    // 断言 6：brand 保留门户 vs 单裁门户同步重写编排
    assert.equal(resBrandKeep.exitCode, 0);
    assert.equal(resBrandKeep.report.guardReport.foundationIntegrityOk, true);
    assert.deepEqual(resBrandKeep.report.guardReport.residualHits, []);
    const brandKeepPortalDir = path.join(dirBrandKeep, 'ateng-solid-portal-web');
    assert.equal(fs.existsSync(brandKeepPortalDir), true);
    const brandKeepBrandTs = fs.readFileSync(path.join(brandKeepPortalDir, 'app', 'config', 'brand.ts'), 'utf8');
    assert.equal(brandKeepBrandTs.includes("shortName: 'Acme Brand'"), true);
    assert.equal(brandKeepBrandTs.includes("storagePrefix: 'solid-portal'"), true);
    assert.equal(brandKeepBrandTs.includes("markMode: 'monogram'"), true);
    const brandKeepEnv = fs.readFileSync(path.join(brandKeepPortalDir, '.env.example'), 'utf8');
    assert.equal(brandKeepEnv.includes('VITE_APP_TITLE=Acme 换标官网'), true);
    assert.equal(brandKeepEnv.includes('PORTAL_PUBLIC_ORIGIN=https://brand.acme.com'), true);
    assert.equal(
      fs
        .readFileSync(path.join(dirBrandKeep, 'deploy', 'compose', '.env.example'), 'utf8')
        .includes('PORTAL_PUBLIC_ORIGIN=https://brand.acme.com'),
      true,
    );

    assert.equal(resBrandPrune.exitCode, 0);
    assert.equal(resBrandPrune.report.guardReport.foundationIntegrityOk, true);
    assert.deepEqual(resBrandPrune.report.guardReport.residualHits, []);
    assert.equal(fs.existsSync(path.join(dirBrandPrune, 'ateng-solid-portal-web')), false);
    const brandPruneMono = fs.readFileSync(path.join(dirBrandPrune, 'deploy', 'compose', 'compose.yaml'), 'utf8');
    const brandPruneCloud = fs.readFileSync(path.join(dirBrandPrune, 'deploy', 'compose', 'compose.cloud.yaml'), 'utf8');
    assert.equal(brandPruneMono.includes('portal-web'), false);
    assert.equal(brandPruneCloud.includes('portal-web'), false);
    const brandPruneDeploySh = path.join(dirBrandPrune, 'deploy', 'compose', 'deploy.sh');
    assert.equal(fs.readFileSync(brandPruneDeploySh, 'utf8').includes('enforce_portal_profile_guard'), false);
    execFileSync(bashBin, ['-n', path.basename(brandPruneDeploySh)], {
      cwd: path.dirname(brandPruneDeploySh),
      stdio: 'pipe',
    });

    // 断言 7：--keep-e2e 仅留后端 portal 扩展且裁门户前端 -> 保留 ext-portal.spec.ts，精准删 portal-{core,collab}.spec.ts
    assert.equal(resE2eBackendPortal.exitCode, 0);
    assert.equal(resE2eBackendPortal.report.guardReport.foundationIntegrityOk, true);
    assert.deepEqual(resE2eBackendPortal.report.guardReport.residualHits, []);
    assert.equal(fs.existsSync(path.join(dirE2eBackendPortal, 'ateng-solid-portal-web')), false);
    assert.equal(fs.existsSync(path.join(dirE2eBackendPortal, 'e2e', 'tests', 'e2e', 'ext-portal.spec.ts')), true);
    assert.equal(fs.existsSync(path.join(dirE2eBackendPortal, 'e2e', 'tests', 'e2e', 'portal-core.spec.ts')), false);
    assert.equal(fs.existsSync(path.join(dirE2eBackendPortal, 'e2e', 'tests', 'e2e', 'portal-collab.spec.ts')), false);
  } finally {
    fs.rmSync(legacyV15ManifestPath, { force: true });
    for (const d of allDirs) {
      fs.rmSync(d, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    }
  }
});

test('REAL-EXT-53: real single-portal-web standalone repo passes orthogonal detection, custom assets, env protection, double redlines and offline 4-in-1 verify', async () => {
  const realPortalWebRoot = path.resolve(import.meta.dirname, '..', '..', '..', 'ateng-solid-portal-web');
  if (!fs.existsSync(realPortalWebRoot)) {
    return;
  }

  const tmpPortalFull = makeTempDir('solid-real-single-portal-full-');
  const tmpPortalBrand = makeTempDir('solid-real-single-portal-brand-');
  const tmpLogoPng = path.join(os.tmpdir(), `solid-portal-logo-1x1-${Date.now()}.png`);
  const tmpFavPng = path.join(os.tmpdir(), `solid-portal-fav-1x1-${Date.now()}.png`);
  const tinyPngBase64 =
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=';

  try {
    fs.writeFileSync(tmpLogoPng, Buffer.from(tinyPngBase64, 'base64'));
    fs.writeFileSync(tmpFavPng, Buffer.from(tinyPngBase64, 'base64'));
    copyRealSingleRepoWithoutHeavyDirs(realPortalWebRoot, tmpPortalFull);
    copyRealSingleRepoWithoutHeavyDirs(realPortalWebRoot, tmpPortalBrand);

    // 预置分环境本地忽略配置，校验脱壳严禁修改且不触发残留误报
    const localEnvContent = 'API_UPSTREAM=http://127.0.0.1:29888\n';
    const localProdEnvContent = 'PORTAL_PUBLIC_ORIGIN=https://local-prod.internal\n';
    writeFile(path.join(tmpPortalFull, '.env.local'), localEnvContent);
    writeFile(path.join(tmpPortalFull, '.env.production.local'), localProdEnvContent);

    // 1. full 模式：自定义 Logo/Favicon（非 .svg 清理旧 .svg）、不传 --portal-origin 显式置空、保留 pnpm-lock.yaml
    const fullRes = await runCli([
      '--cwd',
      tmpPortalFull,
      '--mode',
      'full',
      '--topology',
      'single',
      '--slug',
      'helios-site',
      '--brand',
      'Helios Portal',
      '--portal-title',
      '旭日企业官网',
      '--primary-color',
      '#0f766e',
      '--logo',
      tmpLogoPng,
      '--favicon',
      tmpFavPng,
      '--force',
      '--no-verify',
      '--json',
    ]);
    assert.equal(fullRes.exitCode, 0);
    assert.equal(fullRes.report.ok, true);
    assert.equal(fullRes.report.schemaVersion, '1.6');
    assert.equal(fullRes.report.stackProfile.portalWebVariant, 'portal');
    assert.equal(fullRes.report.stackProfile.serverMode, 'none');
    assert.equal(fullRes.report.stackProfile.adminWebVariant, 'none');
    assert.equal(fullRes.report.stackProfile.mpVariant, 'none');
    assert.equal(fullRes.report.stackProfile.appVariant, 'none');
    assert.equal(fullRes.report.stackProfile.desktopVariant, 'none');
    assert.equal(fullRes.report.derivedIdentity.portalWebRepoName, 'helios-site-portal-web');
    assert.equal(fullRes.report.derivedIdentity.portalPublicOrigin, '');
    assert.equal(fullRes.report.guardReport.foundationIntegrityOk, true);
    assert.deepEqual(fullRes.report.guardReport.residualHits, []);

    assert.equal(fs.existsSync(path.join(tmpPortalFull, 'pnpm-lock.yaml')), true);
    assert.equal(fs.existsSync(path.join(tmpPortalFull, 'scripts', 'customize')), false);
    assert.equal(fs.existsSync(path.join(tmpPortalFull, 'LICENSE')), true);
    assert.equal(fs.existsSync(path.join(tmpPortalFull, 'public', 'brand-logo.png')), true);
    assert.equal(fs.existsSync(path.join(tmpPortalFull, 'public', 'favicon.png')), true);
    assert.equal(fs.existsSync(path.join(tmpPortalFull, 'public', 'favicon.svg')), false);
    assert.equal(fs.readFileSync(path.join(tmpPortalFull, '.env.local'), 'utf8'), localEnvContent);
    assert.equal(fs.readFileSync(path.join(tmpPortalFull, '.env.production.local'), 'utf8'), localProdEnvContent);
    assert.equal(
      fullRes.report.warnings.some(w => w.includes('.env.local')),
      true,
    );
    assert.equal(
      fullRes.report.warnings.some(w => w.includes('.env.production.local')),
      true,
    );

    const fullBrandTs = fs.readFileSync(path.join(tmpPortalFull, 'app', 'config', 'brand.ts'), 'utf8');
    assert.equal(fullBrandTs.includes("shortName: 'Helios Portal'"), true);
    assert.equal(fullBrandTs.includes("storagePrefix: 'helios-site-portal'"), true);
    assert.equal(fullBrandTs.includes("markMode: 'custom'"), true);
    assert.equal(fullBrandTs.includes("customLogoSrc: '/brand-logo.png'"), true);
    assert.equal(fullBrandTs.includes("faviconSrc: '/favicon.png'"), true);
    assert.equal(fullBrandTs.includes("primaryColorLight: '#0F766E'"), true);
    const fullTokensCss = fs.readFileSync(path.join(tmpPortalFull, 'app', 'styles', 'tokens.css'), 'utf8');
    assert.equal(fullTokensCss.includes('--solid-portal-primary-light: #0f766e;'), true);
    const fullEnvExample = fs.readFileSync(path.join(tmpPortalFull, '.env.example'), 'utf8');
    assert.equal(fullEnvExample.includes('VITE_APP_TITLE=旭日企业官网'), true);
    assert.match(fullEnvExample, /^PORTAL_PUBLIC_ORIGIN=$/m);
    assert.equal(
      JSON.parse(fs.readFileSync(path.join(tmpPortalFull, 'package.json'), 'utf8')).name,
      'helios-site-portal-web',
    );

    // 2. brand 模式：显式传 --portal-origin，保留原厂仓名与 storagePrefix，未传 --favicon 重绘透明暗黑 SVG
    const brandRes = await runCli([
      '--cwd',
      tmpPortalBrand,
      '--mode',
      'brand',
      '--topology',
      'single',
      '--slug',
      'helios-brand',
      '--brand',
      'Helios Brand',
      '--portal-title',
      '旭日品牌官网',
      '--portal-origin',
      'https://portal.helios.com/',
      '--force',
      '--no-verify',
      '--json',
    ]);
    assert.equal(brandRes.exitCode, 0);
    assert.equal(brandRes.report.ok, true);
    assert.equal(brandRes.report.guardReport.foundationIntegrityOk, true);
    assert.deepEqual(brandRes.report.guardReport.residualHits, []);
    assert.equal(
      JSON.parse(fs.readFileSync(path.join(tmpPortalBrand, 'package.json'), 'utf8')).name,
      'ateng-solid-portal-web',
    );
    const brandBrandTs = fs.readFileSync(path.join(tmpPortalBrand, 'app', 'config', 'brand.ts'), 'utf8');
    assert.equal(brandBrandTs.includes("storagePrefix: 'solid-portal'"), true);
    assert.equal(brandBrandTs.includes("markMode: 'monogram'"), true);
    assert.equal(brandBrandTs.includes("faviconSrc: '/favicon.svg'"), true);
    const brandEnv = fs.readFileSync(path.join(tmpPortalBrand, '.env.example'), 'utf8');
    assert.equal(brandEnv.includes('PORTAL_PUBLIC_ORIGIN=https://portal.helios.com'), true);
    const brandFavSvg = fs.readFileSync(path.join(tmpPortalBrand, 'public', 'favicon.svg'), 'utf8');
    assert.equal(brandFavSvg.includes('<rect'), false);
    assert.equal(brandFavSvg.includes('prefers-color-scheme: dark'), true);

    // 3. 对真实脱壳后的独立门户副本默认实跑离线四合一门禁（支持 SOLID_SKIP_PORTAL_VERIFY=1 按需跳过）
    runAdaptivePortalWebVerifyForTest(tmpPortalFull, realPortalWebRoot);
    if (process.env.SOLID_SKIP_PORTAL_VERIFY !== '1' && fs.existsSync(path.join(realPortalWebRoot, 'node_modules'))) {
      assert.equal(fs.existsSync(path.join(tmpPortalFull, 'build', 'client', 'favicon.png')), true);
      assert.equal(fs.existsSync(path.join(tmpPortalFull, 'build', 'client', 'brand-logo.png')), true);
    }
  } finally {
    fs.rmSync(tmpLogoPng, { force: true });
    fs.rmSync(tmpFavPng, { force: true });
    fs.rmSync(tmpPortalFull, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    fs.rmSync(tmpPortalBrand, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  }
});

test('REAL-EXT-54: enforces v1.6 negative validation, portal prerelease block, solid-portal residual precision and portal copy filter hygiene', async () => {
  const realPortalWebRoot = path.resolve(import.meta.dirname, '..', '..', '..', 'ateng-solid-portal-web');
  if (!fs.existsSync(realPortalWebRoot)) {
    return;
  }

  const tmpPortalGuard = makeTempDir('solid-real-portal-guard-');
  const tmpResidualDir = makeTempDir('solid-portal-residual-scan-');
  const tmpFilterSrc = makeTempDir('solid-portal-copy-filter-src-');
  const tmpFilterDst = makeTempDir('solid-portal-copy-filter-dst-');

  try {
    copyRealSingleRepoWithoutHeavyDirs(realPortalWebRoot, tmpPortalGuard);

    // 1. 六端全 none 被强校验拦截
    const sixNone = validateAndNormalizeInput(
      {
        mode: 'full',
        topology: 'polyrepo',
        serverMode: 'none',
        adminWebVariant: 'none',
        mpVariant: 'none',
        appVariant: 'none',
        desktopVariant: 'none',
        portalWebVariant: 'none',
        projectSlug: 'acme-err',
        brandShortName: 'Acme Err',
        appTitle: 'Acme Err',
      },
      { contextMode: 'workspace', hasPortalWeb: true },
    );
    assert.equal(sixNone.valid, false);
    assert.equal(sixNone.errors.some(err => err.includes('六端不能同时为 none')), true);

    // 2. 既有 6 类单仓误传 portalWebVariant=portal 全部被拦截
    for (const singleCtx of [
      'single-server',
      'single-admin-web',
      'single-admin-web-vben',
      'single-mp',
      'single-app',
      'single-desktop',
    ]) {
      const badSingle = validateAndNormalizeInput(
        {
          mode: 'full',
          topology: 'single',
          portalWebVariant: 'portal',
          projectSlug: 'acme-err',
          javaPackage: 'com.acme.err',
          brandShortName: 'Acme Err',
          appTitle: 'Acme Err',
          overrides: {
            appId: 'com.acme.err',
            desktopIdentifier: 'com.acme.err.desk',
          },
        },
        { contextMode: singleCtx },
      );
      assert.equal(badSingle.valid, false, `${singleCtx} 应拦截 portalWebVariant=portal`);
    }

    // 3. 显式保留门户且开启后端但缺少 portal 扩展被强校验拦截
    const missingPortalExt = validateAndNormalizeInput(
      {
        mode: 'full',
        topology: 'polyrepo',
        serverMode: 'monolith',
        adminWebVariant: 'none',
        mpVariant: 'none',
        appVariant: 'none',
        desktopVariant: 'none',
        portalWebVariant: 'portal',
        extensions: 'none',
        projectSlug: 'acme-portal',
        javaPackage: 'com.acme.portal',
        brandShortName: 'Acme Portal',
        appTitle: 'Acme Portal',
      },
      { contextMode: 'workspace', hasServer: true, hasPortalWeb: true, extensionsManifest: OFFICIAL_EXTENSIONS },
    );
    assert.equal(missingPortalExt.valid, false);
    assert.equal(missingPortalExt.errors.some(err => err.includes('extensions 必须包含 portal')), true);

    // 4. 非法 --portal-origin 被拦截（路径、查询串、片段、非法协议）
    const basePortalArgs = extra => [
      '--cwd',
      tmpPortalGuard,
      '--mode',
      'full',
      '--topology',
      'single',
      '--slug',
      'acme-site',
      '--brand',
      'Acme Site',
      '--portal-title',
      'Acme 官网',
      '--force',
      '--no-verify',
      '--dry-run',
      '--json',
      ...extra,
    ];
    for (const badOrigin of [
      'https://portal.acme.com/subpath',
      'https://portal.acme.com?foo=1',
      'https://portal.acme.com#section',
      'ftp://portal.acme.com',
      'not-a-url',
    ]) {
      const badOriginRes = await runCli(basePortalArgs(['--portal-origin', badOrigin]));
      assert.equal(badOriginRes.exitCode, 1, `应拦截非法 --portal-origin: ${badOrigin}`);
    }

    // 5. 门户 package.json 注入 file:.yalc/ 触发退出码 3 阻断，追加 --allow-prerelease 放行
    const portalPkgPath = path.join(tmpPortalGuard, 'package.json');
    const portalPkg = JSON.parse(fs.readFileSync(portalPkgPath, 'utf8'));
    portalPkg.dependencies['@acme/local-preview'] = 'file:.yalc/@acme/local-preview';
    fs.writeFileSync(portalPkgPath, `${JSON.stringify(portalPkg, null, 2)}\n`, 'utf8');

    const blockedRes = await runCli(basePortalArgs([]));
    assert.equal(blockedRes.exitCode, 3);
    assert.equal(blockedRes.report.guardReport.prereleaseBlocked, true);
    assert.equal(
      blockedRes.report.guardReport.prereleaseHits.some(hit => hit.file.endsWith('package.json')),
      true,
    );

    const allowedRes = await runCli(basePortalArgs(['--allow-prerelease']));
    assert.equal(allowedRes.exitCode, 0);
    assert.equal(
      allowedRes.report.warnings.some(w => w.startsWith('PRERELEASE_FOUNDATION_ALLOWED')),
      true,
    );

    // 6. scanResiduals 精准拦截独立 solid-portal / ateng-solid-portal-web，同时放行 --solid-portal-* 与 .solid-portal-*
    writeFile(
      path.join(tmpResidualDir, 'app', 'styles', 'tokens.css'),
      ':root { --solid-portal-primary-light: #0f766e; }\n.solid-portal-surface { color: var(--solid-portal-primary-light); }\n',
    );
    writeFile(
      path.join(tmpResidualDir, 'app', 'config', 'leak.ts'),
      "export const BAD_PREFIX = 'solid-portal';\nexport const BAD_REPO = 'ateng-solid-portal-web';\n",
    );
    const idForScan = deriveIdentity(
      validateAndNormalizeInput(
        {
          mode: 'full',
          topology: 'single',
          portalWebVariant: 'portal',
          projectSlug: 'acme-site',
          brandShortName: 'Acme Site',
          overrides: { portalSiteTitle: 'Acme 官网' },
        },
        { contextMode: 'single-portal-web', hasPortalWeb: true },
      ).config,
    );
    const scanHits = scanResiduals([tmpResidualDir], idForScan);
    assert.equal(
      scanHits.some(h => h.file.endsWith('tokens.css')),
      false,
      'CSS 变量 --solid-portal-* 与 .solid-portal-* 不得触发残留误报',
    );
    assert.equal(
      scanHits.some(h => h.file.endsWith('leak.ts') && h.match === 'solid-portal'),
      true,
      '独立 solid-portal 标识应被精准拦截',
    );
    assert.equal(
      scanHits.some(h => h.file.endsWith('leak.ts') && h.match === 'ateng-solid-portal-web'),
      true,
      '原厂仓名 ateng-solid-portal-web 应被精准拦截',
    );

    // 7. 拷贝过滤器自测：精准跳过 .react-router / build / .env*.local，完整保留源码与环境模板
    writeFile(path.join(tmpFilterSrc, 'app', 'root.tsx'), 'export default function Root() { return null; }\n');
    writeFile(path.join(tmpFilterSrc, 'public', 'favicon.svg'), '<svg/>\n');
    writeFile(path.join(tmpFilterSrc, 'pnpm-lock.yaml'), "lockfileVersion: '9.0'\n");
    writeFile(path.join(tmpFilterSrc, '.env.example'), 'VITE_APP_TITLE=Ateng Solid\n');
    writeFile(path.join(tmpFilterSrc, '.env.development'), 'VITE_APP_TITLE=Ateng Solid\n');
    writeFile(path.join(tmpFilterSrc, '.env.production'), 'VITE_APP_TITLE=Ateng Solid\n');
    writeFile(path.join(tmpFilterSrc, '.env.local'), 'API_UPSTREAM=http://127.0.0.1:29999\n');
    writeFile(path.join(tmpFilterSrc, '.env.development.local'), 'PORT=28999\n');
    writeFile(path.join(tmpFilterSrc, '.env.production.local'), 'PORTAL_PUBLIC_ORIGIN=https://secret.local\n');
    writeFile(path.join(tmpFilterSrc, '.react-router', 'types', '+routes.ts'), 'export {};\n');
    writeFile(path.join(tmpFilterSrc, 'build', 'server-entry.mjs'), 'export {};\n');

    copyRealSingleRepoWithoutHeavyDirs(tmpFilterSrc, tmpFilterDst);
    assert.equal(fs.existsSync(path.join(tmpFilterDst, 'app', 'root.tsx')), true);
    assert.equal(fs.existsSync(path.join(tmpFilterDst, 'public', 'favicon.svg')), true);
    assert.equal(fs.existsSync(path.join(tmpFilterDst, 'pnpm-lock.yaml')), true);
    assert.equal(fs.existsSync(path.join(tmpFilterDst, '.env.example')), true);
    assert.equal(fs.existsSync(path.join(tmpFilterDst, '.env.development')), true);
    assert.equal(fs.existsSync(path.join(tmpFilterDst, '.env.production')), true);
    assert.equal(fs.existsSync(path.join(tmpFilterDst, '.env.local')), false);
    assert.equal(fs.existsSync(path.join(tmpFilterDst, '.env.development.local')), false);
    assert.equal(fs.existsSync(path.join(tmpFilterDst, '.env.production.local')), false);
    assert.equal(fs.existsSync(path.join(tmpFilterDst, '.react-router')), false);
    assert.equal(fs.existsSync(path.join(tmpFilterDst, 'build')), false);
  } finally {
    fs.rmSync(tmpPortalGuard, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    fs.rmSync(tmpResidualDir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    fs.rmSync(tmpFilterSrc, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    fs.rmSync(tmpFilterDst, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  }
});
