/**
 * 根工作区脱壳、架构形态裁剪、Polyrepo/Monorepo 拓扑收敛与 AI 双态切换调度器（零第三方依赖）。
 *
 * @author Ateng
 * @since 2026-11-29
 */

import fs from 'node:fs';
import path from 'node:path';
import { applyExtensionRuntimeTogglesToEnv } from '../extensions-manifest.mjs';
import {
  safeReplaceWithProtection,
  toPosix,
  walkFiles,
} from '../fs-ops.mjs';
import {
  renderExtensionGuideMd,
  renderIssueTrackerMd,
  renderMonorepoCiYaml,
  renderMonorepoWorkspaceSh,
  renderRootAgentsMd,
  renderRootContextMapMd,
  renderRootLlmsTxt,
  renderRootReadmeMd,
} from '../templates/downstream-docs.mjs';
import {
  renderRootComposeCloudYaml,
  renderRootComposeYaml,
  renderRootDeployEnvExample,
  renderRootDeploySh,
  renderWorkspaceRuntimeSh,
} from '../templates/runtime-and-deploy.mjs';

function adaptSolidAdminUxSkill(rootDir, id, ops) {
  const skillFile = path.join(rootDir, '.agents', 'skills', 'solid-admin-ux', 'SKILL.md');
  const checklistFile = path.join(rootDir, '.agents', 'skills', 'solid-admin-ux', 'references', 'ux-and-copy-checklist.md');
  const replaceAuthor = Boolean(id.options.replaceAuthor);

  if (fs.existsSync(skillFile)) {
    let text = ops.readText(skillFile);
    text = safeReplaceWithProtection(
      text,
      [
        [/ateng-solid-admin-web/g, id.adminWebRepoName],
        [/\bateng-solid\b/g, id.brandShortName],
        [/docs\/specs\/prd\/design-system\.md/g, `${id.adminWebRepoName}/src/styles/tokens.css 与 src/config/brand.ts`],
        [/design-system\.md/g, `${id.adminWebRepoName}/src/styles/tokens.css`],
      ],
      { replaceAuthor },
    );
    ops.writeText(skillFile, text);
  }

  if (fs.existsSync(checklistFile)) {
    const text = safeReplaceWithProtection(
      ops.readText(checklistFile),
      [
        [/ateng-solid-admin-web/g, id.adminWebRepoName],
        [/\bateng-solid\b/g, id.brandShortName],
      ],
      { replaceAuthor },
    );
    ops.writeText(checklistFile, text);
  }
}

function updateRootWorkspaceScript(rootDir, id, ops, willSelfClean) {
  const wsPath = path.join(rootDir, 'scripts', 'workspace.sh');
  if (!fs.existsSync(wsPath)) return;

  const isFull = id.mode === 'full';
  if (isFull && id.topology === 'monorepo') {
    ops.writeText(wsPath, renderMonorepoWorkspaceSh(id));
    return;
  }

  let content = ops.readText(wsPath);
  const urlFor = (repoName, upstreamUrl) => {
    if (id.gitBaseUrl) return `${id.gitBaseUrl}/${repoName}.git`;
    return isFull ? `<YOUR_GIT_BASE_URL>/${repoName}.git` : upstreamUrl;
  };

  const repoEntries = [];
  if (id.keepServer) {
    repoEntries.push(`  "${id.serverRepoName}|${urlFor(id.serverRepoName, 'https://github.com/atengk/ateng-solid-server.git')}"`);
  }
  if (id.keepAdminWeb) {
    repoEntries.push(`  "${id.adminWebRepoName}|${urlFor(id.adminWebRepoName, 'https://github.com/atengk/ateng-solid-admin-web.git')}"`);
  }
  if (id.keepAdminWebVben) {
    repoEntries.push(
      `  "${id.adminWebVbenRepoName}|${urlFor(id.adminWebVbenRepoName, 'https://github.com/atengk/ateng-solid-admin-web-vben.git')}"`,
    );
  }
  if (id.keepMp) {
    repoEntries.push(
      `  "${id.mpRepoName}|${urlFor(id.mpRepoName, 'https://github.com/atengk/ateng-solid-mp.git')}"`,
    );
  }
  if (id.keepApp) {
    repoEntries.push(
      `  "${id.appRepoName}|${urlFor(id.appRepoName, 'https://github.com/atengk/ateng-solid-app.git')}"`,
    );
  }
  if (id.keepDesktop) {
    repoEntries.push(
      `  "${id.desktopRepoName}|${urlFor(id.desktopRepoName, 'https://github.com/atengk/ateng-solid-desktop.git')}"`,
    );
  }
  if (id.keepPortalWeb) {
    repoEntries.push(
      `  "${id.portalWebRepoName}|${urlFor(id.portalWebRepoName, 'https://github.com/atengk/ateng-solid-portal-web.git')}"`,
    );
  }
  content = content.replace(/REPOS=\(\r?\n[\s\S]*?\r?\n\)/m, `REPOS=(\n${repoEntries.join('\n')}\n)`);

  if (!willSelfClean) {
    const adapterCases = [];
    if (id.keepServer) {
      adapterCases.push(`    ${id.serverRepoName}) printf '%s\\n' "scripts/customize/adapters/server.mjs" ;;`);
    }
    if (id.keepAdminWeb) {
      adapterCases.push(`    ${id.adminWebRepoName}) printf '%s\\n' "scripts/customize/adapters/admin-web.mjs" ;;`);
    }
    if (id.keepAdminWebVben) {
      adapterCases.push(`    ${id.adminWebVbenRepoName}) printf '%s\\n' "scripts/customize/adapters/admin-web-vben.mjs" ;;`);
    }
    if (id.keepMp) {
      adapterCases.push(`    ${id.mpRepoName}) printf '%s\\n' "scripts/customize/adapters/mp.mjs" ;;`);
    }
    if (id.keepApp) {
      adapterCases.push(`    ${id.appRepoName}) printf '%s\\n' "scripts/customize/adapters/app.mjs" ;;`);
    }
    if (id.keepDesktop) {
      adapterCases.push(`    ${id.desktopRepoName}) printf '%s\\n' "scripts/customize/adapters/desktop.mjs" ;;`);
    }
    if (id.keepPortalWeb) {
      adapterCases.push(`    ${id.portalWebRepoName}) printf '%s\\n' "scripts/customize/adapters/portal-web.mjs" ;;`);
    }
    adapterCases.push(`    *) printf '%s\\n' "" ;;`);
    content = content.replace(
      /get_repo_adapter_file\(\)\s*\{\r?\n\s*case "\$1" in[\s\S]*?\r?\n\s*esac\r?\n\}/m,
      `get_repo_adapter_file() {\n  case "$1" in\n${adapterCases.join('\n')}\n  esac\n}`,
    );
  } else {
    content = content
      .replace(/\r?\n\s*# === CUSTOMIZE_TOOLS_START ===[\s\S]*?# === CUSTOMIZE_TOOLS_END ===/g, '')
      .replace(/^#   (?:customize|sync-tools|check-tools)\b.*\n/gm, '')
      .replace(/^  (?:customize|sync-tools|check-tools)\b.*\n/gm, '')
      .replace(/^\s*sync_tools\s*\n/gm, '');
  }

  // 裁剪可选端时同步移除 check_toolchain 中对应可选段，杜绝未保留端工具链提示残留
  if (!id.keepApp) {
    content = content.replace(
      /\r?\n[ \t]*# ateng-solid-app[^\r\n]*\r?\n[ \t]*if \[\[ -d "\$ROOT_DIR\/ateng-solid-app" \]\]; then[\s\S]*?\r?\n  fi\r?\n/,
      '\n',
    );
  }
  if (!id.keepDesktop) {
    content = content.replace(
      /\r?\n[ \t]*# ateng-solid-desktop[^\r\n]*\r?\n[ \t]*if \[\[ -d "\$ROOT_DIR\/ateng-solid-desktop" \]\]; then[\s\S]*?\r?\n  fi\r?\n/,
      '\n',
    );
  }

  if (isFull) {
    content = content
      .replace(/ateng-solid-portal-web/g, id.portalWebRepoName)
      .replace(/ateng-solid-desktop/g, id.desktopRepoName)
      .replace(/ateng-solid-app/g, id.appRepoName)
      .replace(/foundation-first-gate\.md/g, 'extension-guide.md')
      .replace(/ateng-solid \(root\)/g, `${id.projectSlug} (root)`)
      .replace(/=== ateng-solid Workspace Status ===/g, `=== ${id.projectSlug} Workspace Status ===`)
      .replace(/"ateng-solid"/g, `"${id.projectSlug}"`)
      .replace(/\bateng-solid\b/g, id.projectSlug);
  }

  ops.writeText(wsPath, content);
}

function updateRootGitignore(rootDir, id, ops) {
  const gitignorePath = path.join(rootDir, '.gitignore');
  if (!fs.existsSync(gitignorePath)) return;

  const isFull = id.mode === 'full';
  let gi = ops.readText(gitignorePath);

  if (isFull && id.topology === 'monorepo') {
    gi = gi
      .replace(/^#.*子工程目录.*\r?\n/m, '')
      .replace(/^\/ateng-solid-(?:server|admin-web|admin-web-vben|app|desktop|mp|portal-web)\/\r?\n/gm, '');
    const monoExtras = [
      '',
      '# 构建产物与依赖缓存 (Monorepo)',
      'target/',
      'node_modules/',
      'dist/',
      '.yalc/',
      'application-local.yml',
      '.env.local',
    ];
    if (id.keepApp) {
      monoExtras.push(
        '.dart_tool/',
        'build/',
        'Pods/',
        'dart_defines.local.json',
        'key.properties',
        'local.properties',
        '*.iml',
      );
    }
    if (id.keepDesktop) {
      monoExtras.push(
        'src-tauri/target/',
        'src-tauri/gen/',
        'tauri.local.conf.json',
      );
    }
    if (id.keepPortalWeb) {
      monoExtras.push('.react-router/', 'build/');
    }
    for (const extra of monoExtras) {
      if (extra && !gi.includes(extra)) {
        gi = `${gi.trimEnd()}\n${extra}\n`;
      }
    }
  } else {
    if (!id.keepServer) gi = gi.replace(/^\/ateng-solid-server\/\r?\n/gm, '');
    if (!id.keepAdminWeb) gi = gi.replace(/^\/ateng-solid-admin-web\/\r?\n/gm, '');
    if (!id.keepAdminWebVben) gi = gi.replace(/^\/ateng-solid-admin-web-vben\/\r?\n/gm, '');
    if (!id.keepMp) gi = gi.replace(/^\/ateng-solid-mp\/\r?\n/gm, '');
    if (!id.keepApp) gi = gi.replace(/^\/ateng-solid-app\/\r?\n/gm, '');
    if (!id.keepDesktop) gi = gi.replace(/^\/ateng-solid-desktop\/\r?\n/gm, '');
    if (!id.keepPortalWeb) gi = gi.replace(/^\/ateng-solid-portal-web\/\r?\n/gm, '');
    if (isFull) {
      gi = gi
        .replace(/^\/ateng-solid-server\/$/m, `/${id.serverRepoName}/`)
        .replace(/^\/ateng-solid-admin-web\/$/m, `/${id.adminWebRepoName}/`)
        .replace(/^\/ateng-solid-admin-web-vben\/$/m, `/${id.adminWebVbenRepoName}/`)
        .replace(/^\/ateng-solid-mp\/$/m, `/${id.mpRepoName}/`)
        .replace(/^\/ateng-solid-app\/$/m, `/${id.appRepoName}/`)
        .replace(/^\/ateng-solid-desktop\/$/m, `/${id.desktopRepoName}/`)
        .replace(/^\/ateng-solid-portal-web\/$/m, `/${id.portalWebRepoName}/`);
    }
  }

  if (isFull && !id.keepE2e) {
    gi = gi
      .replace(/^#.*E2E.*\r?\n/gm, '')
      .replace(/^e2e\/.*\r?\n/gm, '');
  }

  ops.writeText(gitignorePath, gi);
}

function updateRootDeployCompose(rootDir, id, ops) {
  const deployDir = path.join(rootDir, 'deploy');
  const composeDir = path.join(deployDir, 'compose');
  if (!fs.existsSync(composeDir)) return;

  const hasAnyDeployableWeb = id.keepAdminWeb || id.keepAdminWebVben || id.keepPortalWeb;
  if (!id.keepServer || !hasAnyDeployableWeb) {
    ops.deleteDir(composeDir);
    if (fs.existsSync(deployDir)) {
      const rest = fs.readdirSync(deployDir).filter(name => name !== 'compose');
      if (rest.length === 0) {
        ops.deleteDir(deployDir);
      }
    }
    return;
  }

  if (!id.keepCloud) {
    ops.deleteFile(path.join(composeDir, 'compose.cloud.yaml'));
  }
  if (!id.keepMonolith) {
    ops.deleteFile(path.join(composeDir, 'compose.yaml'));
  }

  const isPruned = id.serverMode !== 'both' || id.adminWebVariant !== 'both' || id.portalWebVariant !== 'portal';
  if (id.mode === 'full' || isPruned) {
    if (id.keepMonolith) {
      ops.writeText(path.join(composeDir, 'compose.yaml'), renderRootComposeYaml(id));
    }
    if (id.keepCloud) {
      ops.writeText(path.join(composeDir, 'compose.cloud.yaml'), renderRootComposeCloudYaml(id));
    }
    ops.writeText(path.join(composeDir, '.env.example'), renderRootDeployEnvExample(id));
    ops.deleteFile(path.join(composeDir, 'update.sh'));
    ops.writeText(path.join(composeDir, 'deploy.sh'), renderRootDeploySh(id));
  } else {
    const envExamplePath = path.join(composeDir, '.env.example');
    if (fs.existsSync(envExamplePath)) {
      let nextEnv = ops.readText(envExamplePath);
      if (id.extensionsExplicit && (id.allExtensionSpecs || []).length > 0) {
        nextEnv = applyExtensionRuntimeTogglesToEnv(
          nextEnv,
          id.allExtensionSpecs,
          new Set(id.selectedExtensions || []),
        );
      }
      if (id.portalPublicOrigin) {
        nextEnv = nextEnv.replace(
          /^#?[ \t]*PORTAL_PUBLIC_ORIGIN=.*$/m,
          `PORTAL_PUBLIC_ORIGIN=${id.portalPublicOrigin}`,
        );
      }
      nextEnv = safeReplaceWithProtection(
        nextEnv,
        [[/\bAteng Solid\b/g, id.brandShortName]],
        { replaceAuthor: Boolean(id.options.replaceAuthor) },
      );
      ops.writeText(envExamplePath, nextEnv);
    }
  }
}

function stripE2eFromCiYml(ciText) {
  return ciText
    .replace(/\r?\n[ \t]*verify-e2e-static:[\s\S]*?(?=\r?\n[ \t]*lint-workflows:)/g, '')
    .replace(/,\s*verify-e2e-static/g, '')
    .replace(/\s*"\$\{\{\s*needs\.verify-e2e-static\.result\s*\}\}"/g, '')
    .replace(/^.*needs\.verify-e2e-static\.result.*\r?\n/gm, '');
}

function adaptRootE2eSuite(rootDir, id, ops, rootReplacements) {
  const e2eDir = path.join(rootDir, 'e2e');
  if (!fs.existsSync(e2eDir)) {
    return;
  }
  const ignoreDirs = new Set(['node_modules', 'test-results', 'playwright-report', 'blob-report', '.git']);
  const replaceAuthor = Boolean(id.options.replaceAuthor);

  if (id.mode !== 'full') {
    if (id.initPassword !== 'Ateng@2026') {
      for (const file of walkFiles(e2eDir, ignoreDirs)) {
        const posix = toPosix(file);
        const base = path.basename(posix);
        if (base === 'pnpm-lock.yaml' || base === '.env.local' || base.endsWith('.png') || base.endsWith('.jpg')) {
          continue;
        }
        ops.writeText(
          file,
          safeReplaceWithProtection(ops.readText(file), [[/Ateng@2026/g, id.initPassword]], { replaceAuthor }),
        );
      }
    }
    return;
  }
  if (!id.keepE2e) {
    ops.deleteDir(e2eDir);
    return;
  }

  if (!id.keepCloud) {
    for (const cloudRel of [
      'tests/e2e/cloud-parity.spec.ts',
      'tests/e2e/cloud-tenant-parity.spec.ts',
      'src/clients/cloud-probe-client.ts',
      'src/core/cloud-parity-rules.ts',
      'tests/unit/cloud-parity-rules.spec.ts',
    ]) {
      ops.deleteFile(path.join(e2eDir, cloudRel));
    }
  }

  for (const spec of id.prunedExtensionSpecs || []) {
    for (const e2eRel of spec.e2e?.extraPaths || []) {
      const normalizedRel = e2eRel.replaceAll('\\', '/').replace(/^\/+/, '');
      const absTarget = normalizedRel.startsWith('e2e/')
        ? path.join(rootDir, normalizedRel)
        : path.join(e2eDir, normalizedRel);
      if (!ops.isAlive(absTarget)) continue;
      if (fs.existsSync(absTarget) && fs.statSync(absTarget).isDirectory()) {
        ops.deleteDir(absTarget);
      } else {
        ops.deleteFile(absTarget);
      }
    }
  }

  // 保留后端 portal 扩展但裁剪门户前端时，精准剔除依赖 28004 的前端门户套件（保留 ext-portal.spec.ts）
  if (!id.keepPortalWeb) {
    for (const portalFrontendSpec of ['tests/e2e/portal-core.spec.ts', 'tests/e2e/portal-collab.spec.ts']) {
      ops.deleteFile(path.join(e2eDir, portalFrontendSpec));
    }
  }

  const snake = id.projectSlug.replaceAll('-', '_');
  const finalBootModule = id.keepMonolith ? id.moduleNames.bootstrap : id.moduleNames.coreTests;
  const configPrefixParts = id.configPrefix.split('.').filter(Boolean);
  const configPathLiteral = configPrefixParts.map(seg => `'${seg}'`).join(', ');
  const yamlPrefixLines = configPrefixParts.map((seg, idx) => `'${'  '.repeat(idx)}${seg}:',`).join('\n');
  const initIndent = '  '.repeat(configPrefixParts.length);
  const e2eReplacements = [
    ...rootReplacements,
    [/\['ateng',\s*'solid',\s*'init'/g, `[${configPathLiteral}, 'init'`],
    [
      /'ateng:',\r?\n\s*' {2}solid:',\r?\n\s*' {4}init:',\r?\n\s*' {6}super-admin-username: superadmin',\r?\n\s*' {6}super-admin-password: YamlPassword@1',/g,
      `${yamlPrefixLines}\n        '${initIndent}init:',\n        '${initIndent}  super-admin-username: superadmin',\n        '${initIndent}  super-admin-password: YamlPassword@1',`,
    ],
    [
      /\bSolid(Application|Constants|TenantProperties|AuthProperties|SystemProperties|DataPermissionHandler|UserRolePermissionLoader|OperateLogStorageProvider|SecurityAutoConfiguration|SecurityWebMvcConfigurer|CloudGatewayApplication|CloudAuthApplication|CloudSystemApplication)\b/g,
      `${id.classPrefix}$1`,
    ],
    [/ateng-solid-bootstrap/g, finalBootModule],
    [/ateng-solid-cloud/g, id.moduleNames.cloud],
    [/solid-vben/g, id.vbenNamespace],
    [/\bsolid-auth-social-pending-bind\b/g, `${id.storagePrefix}-auth-social-pending-bind`],
    [/\bAteng Solid\b/g, id.brandShortName],
    [/Ateng@2026/g, id.initPassword],
    [/\bsolid\.sh\b/g, `${id.artifactPrefix}.sh`],
    [/\bsolid_test\b/g, `${snake}_test`],
    [/ateng_solid/g, id.dbName],
    ...(id.redisKeyPrefix !== 'solid:' ? [[/(?<![a-zA-Z0-9_-])solid:(?!\/\/)/g, id.redisKeyPrefix]] : []),
  ];

  for (const file of walkFiles(e2eDir, ignoreDirs)) {
    if (!ops.isAlive(file)) continue;
    const posix = toPosix(file);
    const base = path.basename(posix);
    if (base === 'pnpm-lock.yaml' || base === '.env.local' || base.endsWith('.png') || base.endsWith('.jpg')) {
      continue;
    }
    ops.writeText(file, safeReplaceWithProtection(ops.readText(file), e2eReplacements, { replaceAuthor }));
  }
}

/**
 * 构建根工作区二开态 scripts/README.md（仅保留当前架构与拓扑下生效的脚本说明，严禁包含原厂标识）。
 *
 * @param {object} id 派生标识对象
 * @param {boolean} willSelfClean 是否在脱壳后自清理定制工具
 * @returns {string} Markdown 正文
 */
function renderRootScriptsReadmeMd(id, willSelfClean) {
  const runtimeScript = `${id.artifactPrefix}.sh`;
  const isMono = id.topology === 'monorepo';
  const hasAnyWeb = id.keepAdminWeb || id.keepAdminWebVben || id.keepMp || id.keepPortalWeb;
  const targets = [
    id.keepServer && hasAnyWeb ? 'all' : '',
    id.keepServer ? 'server' : '',
    id.keepAdminWeb ? 'admin-web' : '',
    id.keepAdminWebVben && (id.keepBothFrontends || !id.keepAdminWeb) ? 'admin-web-vben' : '',
    id.keepMp ? 'mp' : '',
    id.keepApp ? 'app' : '',
    id.keepDesktop ? 'desktop' : '',
    id.keepPortalWeb ? 'portal-web' : '',
  ]
    .filter(Boolean)
    .join(' / ');

  const runtimeSubcmds = id.keepE2e
    ? '`start` / `stop` / `restart` / `status` / `logs` / `build` / `check` / `test` / `help`'
    : '`start` / `stop` / `restart` / `status` / `logs` / `build` / `check` / `help`';

  const wsSubcmds = isMono
    ? '`init` / `status` / `sync-rules` / `check-rules` / `help`'
    : willSelfClean
      ? '`status` / `init` / `sync` / `sync-rules` / `check-rules` / `checkout` / `help`'
      : '`status` / `init` / `sync` / `sync-rules` / `check-rules` / `sync-tools` / `check-tools` / `customize` / `checkout` / `help`';

  const rows = [
    `| [\`workspace.sh\`](./workspace.sh) | 工作区治理与规范检查 | ${wsSubcmds} |`,
    `| [\`${runtimeScript}\`](./${runtimeScript}) | 本地运行时与构建编排（目标: ${targets || 'all'}） | ${runtimeSubcmds} |`,
    '| [`commit.sh`](./commit.sh) | Conventional Commits 规范化提交助手 | `-t` / `-s` / `-m` / `-l` / `-c` / `-p` / `-r` / `-y` |',
    '| [`release.sh`](./release.sh) | SemVer 语义化发版防呆脚本 | `[版本号]` / `-y` / `--dry-run` |',
  ];
  if (!willSelfClean) {
    rows.push('| [`customize.sh`](./customize.sh) | 白标定制引擎入口 | `--config` / `--dry-run` / `--json` / `-i` |');
  }

  const modeNote =
    id.serverMode === 'both'
      ? '支持 `--mode monolith`（单体）与 `--mode cloud`（微服务三壳）双态切换'
      : id.serverMode === 'cloud'
        ? '运行后端微服务三壳形态'
        : id.serverMode === 'monolith'
          ? '运行后端单体形态'
          : '仅保留管理端前端工程';

  const e2eExample = id.keepE2e
    ? `\n# 运行全栈 E2E 结合测试（详见 ../e2e/README.md）\nbash scripts/${runtimeScript} test all --smoke\n`
    : '';

  return `# scripts · ${id.appTitle} 工作区脚本手册

> 一句话定位：位于 \`${id.projectSlug}\` 工作区的 POSIX Bash 脚本集合，提供工程治理、本地全栈启停编排（${modeNote}）、规范化提交与 SemVer 发版能力。

## 脚本全景矩阵

| 脚本 | 核心职责 | 主要子命令 / 选项 |
| :--- | :--- | :--- |
${rows.join('\n')}

## 常用操作命令

\`\`\`bash
# 1. 工作区初始化与状态检查
bash scripts/workspace.sh init
bash scripts/workspace.sh status

# 2. 本地环境巡检、构建与启停编排（${id.envPrefix}_* 环境变量控制配置前缀）
bash scripts/${runtimeScript} check
bash scripts/${runtimeScript} start
bash scripts/${runtimeScript} status
bash scripts/${runtimeScript} logs -f
bash scripts/${runtimeScript} stop
${e2eExample}
# 3. 规范化提交与语义化发版
git add <file-path>
bash scripts/commit.sh -t feat -s core -m "实现业务功能" -y
bash scripts/release.sh v1.0.0 --dry-run
\`\`\`
`;
}

/**
 * 执行根工作区脱壳、架构形态物理裁剪及拓扑收敛。
 *
 * @param {object} context 运行上下文
 * @param {object} id 派生标识对象
 * @param {import('../fs-ops.mjs').OpRecorder} ops 操作记录器
 * @param {string[]} warnings 警告输出数组
 */
export function customizeRootAndTopology(context, id, ops, _warnings) {
  const { rootDir, serverDir, adminWebDir, adminWebVbenDir, mpDir, appDir, desktopDir, portalWebDir } = context;
  const isFull = id.mode === 'full';
  const replaceAuthor = Boolean(id.options.replaceAuthor);
  const willSelfClean = isFull && !id.options.keepCustomizer;
  const isPruned =
    id.serverMode !== 'both' ||
    id.adminWebVariant !== 'both' ||
    id.mpVariant !== 'mp' ||
    id.appVariant !== 'app' ||
    id.desktopVariant !== 'desktop' ||
    id.portalWebVariant !== 'portal';

  if (context.mode !== 'workspace') {
    return;
  }

  // 1. 先物理删除被裁剪端目录与专用 Skill（必须先于目录重命名，防止单 VBen 收敛为 <slug>-admin-web 时发生路径碰撞）
  if (!id.keepServer && serverDir && fs.existsSync(serverDir)) {
    ops.deleteDir(serverDir);
  }
  if (!id.keepAdminWeb) {
    if (adminWebDir && fs.existsSync(adminWebDir)) {
      ops.deleteDir(adminWebDir);
    }
    ops.deleteDir(path.join(rootDir, '.agents', 'skills', 'solid-admin-ux'));
  }
  if (!id.keepAdminWebVben && adminWebVbenDir && fs.existsSync(adminWebVbenDir)) {
    ops.deleteDir(adminWebVbenDir);
  }
  if (!id.keepMp && mpDir && fs.existsSync(mpDir)) {
    ops.deleteDir(mpDir);
  }
  if (!id.keepApp && appDir && fs.existsSync(appDir)) {
    ops.deleteDir(appDir);
  }
  if (!id.keepDesktop && desktopDir && fs.existsSync(desktopDir)) {
    ops.deleteDir(desktopDir);
  }
  if (!id.keepPortalWeb && portalWebDir && fs.existsSync(portalWebDir)) {
    ops.deleteDir(portalWebDir);
  }

  // 2. 更新根 deploy/compose 与 scripts/solid.sh（brand 裁剪与 full 均生效）
  updateRootDeployCompose(rootDir, id, ops);

  const solidShPath = path.join(rootDir, 'scripts', 'solid.sh');
  if (fs.existsSync(solidShPath)) {
    if (isPruned || (isFull && !id.keepE2e)) {
      ops.writeText(solidShPath, renderWorkspaceRuntimeSh(id));
    } else if (isFull) {
      const shReplacements = [
        [/ateng-solid-admin-web-vben/g, id.adminWebVbenRepoName],
        [/ateng-solid-admin-web/g, id.adminWebRepoName],
        [/ateng-solid-mp/g, id.mpRepoName],
        [/ateng-solid-app/g, id.appRepoName],
        [/ateng-solid-desktop/g, id.desktopRepoName],
        [/ateng-solid-portal-web/g, id.portalWebRepoName],
        [/ateng-solid-server/g, id.serverRepoName],
        [/@ateng-solid\/web-solid/g, id.vbenAppPkgName],
        [/apps\/web-solid/g, id.vbenAppDir],
        [/ateng-solid-cloud/g, id.moduleNames.cloud],
        [/ateng\.solid/g, id.configPrefix],
        [/solid\.sh/g, `${id.artifactPrefix}.sh`],
        [/(?<![-a-zA-Z0-9_])solid-desktop(?![a-zA-Z0-9_])/g, id.desktopUrlScheme],
        [/(?<![-.a-zA-Z0-9_])solid[-_]portal(?![a-zA-Z0-9_])/g, id.portalStoragePrefix],
        [/\bSOLID_([A-Z0-9_]+)\b/g, `${id.envPrefix}_$1`],
        [/\bateng-solid\b/g, id.projectSlug],
      ];
      ops.writeText(solidShPath, safeReplaceWithProtection(ops.readText(solidShPath), shReplacements, { replaceAuthor }));
    }
    if (isFull && id.artifactPrefix !== 'solid') {
      ops.renameFile(solidShPath, path.join(rootDir, 'scripts', `${id.artifactPrefix}.sh`));
    }
  }

  // 3. 更新 workspace.sh 与 .gitignore（brand 裁剪或 full 均执行收敛）
  if (isFull || isPruned) {
    updateRootWorkspaceScript(rootDir, id, ops, willSelfClean);
    updateRootGitignore(rootDir, id, ops);
  }

  if (!isFull) {
    adaptRootE2eSuite(rootDir, id, ops, []);
    return;
  }

  // 4. full 模式：全量替换与重写根工作区元信息、e2e、CI 与 AI 文档
  const targetOwner = id.gitOrg || 'YOUR_ORG';
  const rootReplacements = [
    [/https:\/\/github\.com\/atengk\/ateng-solid-server/g, id.gitBaseUrl ? `${id.gitBaseUrl}/${id.serverRepoName}` : `https://example.com/${id.serverRepoName}`],
    [/https:\/\/github\.com\/atengk\/ateng-solid-admin-web-vben/g, id.gitBaseUrl ? `${id.gitBaseUrl}/${id.adminWebVbenRepoName}` : `https://example.com/${id.adminWebVbenRepoName}`],
    [/https:\/\/github\.com\/atengk\/ateng-solid-admin-web/g, id.gitBaseUrl ? `${id.gitBaseUrl}/${id.adminWebRepoName}` : `https://example.com/${id.adminWebRepoName}`],
    [/https:\/\/github\.com\/atengk\/ateng-solid-mp/g, id.gitBaseUrl ? `${id.gitBaseUrl}/${id.mpRepoName}` : `https://example.com/${id.mpRepoName}`],
    [/https:\/\/github\.com\/atengk\/ateng-solid-app/g, id.gitBaseUrl ? `${id.gitBaseUrl}/${id.appRepoName}` : `https://example.com/${id.appRepoName}`],
    [/https:\/\/github\.com\/atengk\/ateng-solid-desktop/g, id.gitBaseUrl ? `${id.gitBaseUrl}/${id.desktopRepoName}` : `https://example.com/${id.desktopRepoName}`],
    [/https:\/\/github\.com\/atengk\/ateng-solid-portal-web/g, id.gitBaseUrl ? `${id.gitBaseUrl}/${id.portalWebRepoName}` : `https://example.com/${id.portalWebRepoName}`],
    [/https:\/\/github\.com\/atengk\/ateng-solid/g, id.gitBaseUrl ? `${id.gitBaseUrl}/${id.projectSlug}` : `https://example.com/${id.projectSlug}`],
    [/atengk\/ateng-solid-server/g, `${targetOwner}/${id.serverRepoName}`],
    [/atengk\/ateng-solid-admin-web-vben/g, `${targetOwner}/${id.adminWebVbenRepoName}`],
    [/atengk\/ateng-solid-admin-web/g, `${targetOwner}/${id.adminWebRepoName}`],
    [/atengk\/ateng-solid-mp/g, `${targetOwner}/${id.mpRepoName}`],
    [/atengk\/ateng-solid-app/g, `${targetOwner}/${id.appRepoName}`],
    [/atengk\/ateng-solid-desktop/g, `${targetOwner}/${id.desktopRepoName}`],
    [/atengk\/ateng-solid-portal-web/g, `${targetOwner}/${id.portalWebRepoName}`],
    [/atengk\/ateng-solid/g, `${targetOwner}/${id.projectSlug}`],
    [/ateng-solid-server/g, id.serverRepoName],
    [/ateng-solid-admin-web-vben/g, id.adminWebVbenRepoName],
    [/ateng-solid-admin-web/g, id.adminWebRepoName],
    [/ateng-solid-mp/g, id.mpRepoName],
    [/ateng-solid-app/g, id.appRepoName],
    [/ateng-solid-desktop/g, id.desktopRepoName],
    [/ateng-solid-portal-web/g, id.portalWebRepoName],
    [/ateng_solid_app/g, id.appDartPackage],
    [/ateng_solid_desktop_lib\b/g, id.desktopRustLib],
    [/ateng_solid_desktop\b/g, id.desktopRustLib.replace(/_lib$/, '')],
    [/atengsolid/g, id.appUrlScheme],
    [/\bAtengSolidDesktop\b/g, `${id.classPrefix}Desktop`],
    [/\bsolid_app\b/g, id.appStoragePrefix],
    [/(?<![-a-zA-Z0-9_])solid[-_]desktop(?![a-zA-Z0-9_])/g, id.desktopUrlScheme],
    [/(?<![-.a-zA-Z0-9_])solid[-_]portal(?![a-zA-Z0-9_])/g, id.portalStoragePrefix],
    [/io\.github\.atengk\.solid/g, id.javaPackage],
    [/ateng\.solid/g, id.configPrefix],
    [/foundation-first-gate\.md/g, 'extension-guide.md'],
    [/\bSOLID_([A-Z0-9_]+)\b/g, `${id.envPrefix}_$1`],
    [/\bateng-solid\b/g, id.projectSlug],
  ];

  adaptRootE2eSuite(rootDir, id, ops, rootReplacements);

  const cliffPath = path.join(rootDir, '.cliff.toml');
  if (fs.existsSync(cliffPath)) {
    let cliff = ops.readText(cliffPath);
    cliff = cliff
      .replace(/^owner\s*=\s*"atengk"/m, `owner = "${targetOwner}"`)
      .replace(/^repo\s*=\s*"ateng-solid"/m, `repo = "${id.projectSlug}"`);
    cliff = safeReplaceWithProtection(cliff, rootReplacements, { replaceAuthor });
    ops.writeText(cliffPath, cliff);
  }

  for (const metaDoc of ['SECURITY.md', 'CONTRIBUTING.md']) {
    const metaPath = path.join(rootDir, metaDoc);
    if (fs.existsSync(metaPath)) {
      ops.writeText(metaPath, safeReplaceWithProtection(ops.readText(metaPath), rootReplacements, { replaceAuthor }));
    }
  }

  const ghDir = path.join(rootDir, '.github');
  if (fs.existsSync(ghDir)) {
    for (const file of walkFiles(ghDir)) {
      let next = safeReplaceWithProtection(ops.readText(file), rootReplacements, { replaceAuthor });
      if (path.basename(file) === 'CODEOWNERS') {
        next = next.replace(/@atengk\b/g, `@${id.gitOrg || 'maintainers'}`);
      }
      ops.writeText(file, next);
    }
    const ciPath = path.join(ghDir, 'workflows', 'ci.yml');
    if (id.topology === 'monorepo') {
      ops.writeText(ciPath, renderMonorepoCiYaml(id));
    } else if (fs.existsSync(ciPath)) {
      let ciText = ops.readText(ciPath);
      if (willSelfClean) {
        ciText = ciText.replace(/\r?\n\s*# === CUSTOMIZE_CI_START ===[\s\S]*?# === CUSTOMIZE_CI_END ===/g, '');
      }
      if (!id.keepE2e) {
        ciText = stripE2eFromCiYml(ciText);
      }
      ops.writeText(ciPath, ciText);
    }
  }

  for (const subDir of ['adr', 'specs', 'prototypes']) {
    const absSub = path.join(rootDir, 'docs', subDir);
    if (!fs.existsSync(absSub)) continue;
    if (id.options.keepUpstreamDocs) {
      ops.renameDir(absSub, path.join(rootDir, 'docs', 'upstream-reference', subDir));
    } else {
      ops.deleteDir(absSub);
    }
  }
  const brandAssetsDir = path.join(rootDir, 'docs', 'assets', 'brand');
  if (fs.existsSync(brandAssetsDir)) {
    ops.deleteDir(brandAssetsDir);
  }

  const rootAgentsDir = path.join(rootDir, 'docs', 'agents');
  if (fs.existsSync(rootAgentsDir)) {
    ops.deleteFile(path.join(rootAgentsDir, 'foundation-first-gate.md'));
    ops.writeText(path.join(rootAgentsDir, 'extension-guide.md'), renderExtensionGuideMd(id), { isNew: true });
    ops.writeText(path.join(rootAgentsDir, 'issue-tracker.md'), renderIssueTrackerMd(id));
    for (const file of walkFiles(rootAgentsDir)) {
      if (!ops.isAlive(file)) continue;
      const base = path.basename(file);
      if (base === 'extension-guide.md' || base === 'issue-tracker.md') continue;
      let next = safeReplaceWithProtection(ops.readText(file), rootReplacements, { replaceAuthor });
      next = next.replace(/foundation-first-gate\.md/g, 'extension-guide.md');
      ops.writeText(file, next);
    }
  }

  ops.writeText(path.join(rootDir, 'AGENTS.md'), renderRootAgentsMd(id));
  ops.writeText(path.join(rootDir, 'README.md'), renderRootReadmeMd(id));
  ops.writeText(path.join(rootDir, 'CONTEXT-MAP.md'), renderRootContextMapMd(id));
  ops.writeText(path.join(rootDir, 'llms.txt'), renderRootLlmsTxt(id));
  const rootScriptsReadmePath = path.join(rootDir, 'scripts', 'README.md');
  if (fs.existsSync(rootScriptsReadmePath)) {
    ops.writeText(rootScriptsReadmePath, renderRootScriptsReadmeMd(id, willSelfClean));
  }
  if (id.keepAdminWeb) {
    adaptSolidAdminUxSkill(rootDir, id, ops);
  }

  // 5. Monorepo 模式下清理所有保留子仓的独立 Git/Workflows/Hooks 与重复公共规约
  if (id.topology === 'monorepo') {
    const retainedSubDirs = [
      id.keepServer ? serverDir : null,
      id.keepAdminWeb ? adminWebDir : null,
      id.keepAdminWebVben ? adminWebVbenDir : null,
      id.keepMp ? mpDir : null,
      id.keepApp ? appDir : null,
      id.keepDesktop ? desktopDir : null,
      id.keepPortalWeb ? portalWebDir : null,
    ].filter(Boolean);

    for (const subDir of retainedSubDirs) {
      if (!fs.existsSync(subDir)) continue;
      ops.deleteDir(path.join(subDir, '.git'));
      ops.deleteDir(path.join(subDir, '.github'));
      ops.deleteDir(path.join(subDir, '.githooks'));
      for (const dupRule of [
        'contracts.md',
        'coding-standards.md',
        'documentation-specification.md',
        'domain.md',
        'issue-tracker.md',
        'triage-labels.md',
        'foundation-first-gate.md',
      ]) {
        ops.deleteFile(path.join(subDir, 'docs', 'agents', dupRule));
      }
    }
  }

  // 6. 重命名全部保留子仓目录
  if (id.keepServer && serverDir && fs.existsSync(serverDir)) {
    ops.renameDir(serverDir, path.join(rootDir, id.serverRepoName));
  }
  if (id.keepAdminWeb && adminWebDir && fs.existsSync(adminWebDir)) {
    ops.renameDir(adminWebDir, path.join(rootDir, id.adminWebRepoName));
  }
  if (id.keepAdminWebVben && adminWebVbenDir && fs.existsSync(adminWebVbenDir)) {
    ops.renameDir(adminWebVbenDir, path.join(rootDir, id.adminWebVbenRepoName));
  }
  if (id.keepMp && mpDir && fs.existsSync(mpDir)) {
    ops.renameDir(mpDir, path.join(rootDir, id.mpRepoName));
  }
  if (id.keepApp && appDir && fs.existsSync(appDir)) {
    ops.renameDir(appDir, path.join(rootDir, id.appRepoName));
  }
  if (id.keepDesktop && desktopDir && fs.existsSync(desktopDir)) {
    ops.renameDir(desktopDir, path.join(rootDir, id.desktopRepoName));
  }
  if (id.keepPortalWeb && portalWebDir && fs.existsSync(portalWebDir)) {
    ops.renameDir(portalWebDir, path.join(rootDir, id.portalWebRepoName));
  }
}
