/**
 * 根工作区脱壳、Polyrepo/Monorepo 拓扑收敛与 AI 双态切换调度器（零第三方依赖）。
 *
 * @author Ateng
 * @since 2026-11-29
 */

import fs from 'node:fs';
import path from 'node:path';
import {
  safeReplaceWithProtection,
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

  if (id.topology === 'monorepo') {
    ops.writeText(wsPath, renderMonorepoWorkspaceSh(id));
    return;
  }

  let content = ops.readText(wsPath);
  const serverUrl = id.gitBaseUrl
    ? `${id.gitBaseUrl}/${id.serverRepoName}.git`
    : `<YOUR_GIT_BASE_URL>/${id.serverRepoName}.git`;
  const webUrl = id.gitBaseUrl
    ? `${id.gitBaseUrl}/${id.adminWebRepoName}.git`
    : `<YOUR_GIT_BASE_URL>/${id.adminWebRepoName}.git`;

  content = content
    .replace(/"ateng-solid-server\|[^"]*"/, `"${id.serverRepoName}|${serverUrl}"`)
    .replace(/"ateng-solid-admin-web\|[^"]*"/, `"${id.adminWebRepoName}|${webUrl}"`)
    .replace(/foundation-first-gate\.md/g, 'extension-guide.md')
    .replace(/ateng-solid \(root\)/g, `${id.projectSlug} (root)`)
    .replace(/=== ateng-solid Workspace Status ===/g, `=== ${id.projectSlug} Workspace Status ===`)
    .replace(/"ateng-solid"/g, `"${id.projectSlug}"`)
    .replace(/\bateng-solid\b/g, id.projectSlug);

  if (willSelfClean) {
    content = content
      .replace(/\r?\n\s*# === CUSTOMIZE_TOOLS_START ===[\s\S]*?# === CUSTOMIZE_TOOLS_END ===/g, '')
      .replace(/^#   (?:customize|sync-tools|check-tools)\b.*\n/gm, '')
      .replace(/^  (?:customize|sync-tools|check-tools)\b.*\n/gm, '')
      .replace(/^\s*sync_tools\s*\n/gm, '');
  }

  ops.writeText(wsPath, content);
}

/**
 * 执行根工作区脱壳及拓扑收敛，并处理 Git 远端与自清理。
 *
 * @param {object} context 运行上下文
 * @param {object} id 派生标识对象
 * @param {import('../fs-ops.mjs').OpRecorder} ops 操作记录器
 * @param {string[]} warnings 警告输出数组
 */
export function customizeRootAndTopology(context, id, ops, warnings) {
  const { rootDir, serverDir, adminWebDir } = context;
  const isFull = id.mode === 'full';
  const replaceAuthor = Boolean(id.options.replaceAuthor);
  const willSelfClean = isFull && !id.options.keepCustomizer;

  if (context.mode !== 'workspace') {
    return;
  }

  const serverRelFinal = isFull ? id.serverRepoName : 'ateng-solid-server';
  const webRelFinal = isFull ? id.adminWebRepoName : 'ateng-solid-admin-web';

  if (isFull) {
    const solidShPath = path.join(rootDir, 'scripts', 'solid.sh');
    if (fs.existsSync(solidShPath)) {
      const shReplacements = [
        [/ateng-solid-server/g, id.serverRepoName],
        [/ateng-solid-admin-web/g, id.adminWebRepoName],
        [/solid\.sh/g, `${id.artifactPrefix}.sh`],
        [/\bSOLID_([A-Z0-9_]+)\b/g, `${id.envPrefix}_$1`],
        [/\bateng-solid\b/g, id.projectSlug],
      ];
      const nextSolidSh = safeReplaceWithProtection(ops.readText(solidShPath), shReplacements, { replaceAuthor });
      ops.writeText(solidShPath, nextSolidSh);
      if (id.artifactPrefix !== 'solid') {
        ops.renameFile(solidShPath, path.join(rootDir, 'scripts', `${id.artifactPrefix}.sh`));
      }
    }

    updateRootWorkspaceScript(rootDir, id, ops, willSelfClean);

    const gitignorePath = path.join(rootDir, '.gitignore');
    if (fs.existsSync(gitignorePath)) {
      let gi = ops.readText(gitignorePath);
      if (id.topology === 'monorepo') {
        gi = gi
          .replace(/^#.*子工程目录.*\r?\n/m, '')
          .replace(/^\/ateng-solid-(?:server|admin-web|app|desktop|mp|portal-web)\/\r?\n/gm, '');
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
        for (const extra of monoExtras) {
          if (extra && !gi.includes(extra)) {
            gi = `${gi.trimEnd()}\n${extra}\n`;
          }
        }
      } else {
        gi = gi
          .replace(/^\/ateng-solid-server\/$/m, `/${id.serverRepoName}/`)
          .replace(/^\/ateng-solid-admin-web\/$/m, `/${id.adminWebRepoName}/`)
          .replace(/^\/ateng-solid-(?:app|desktop|mp|portal-web)\/\r?\n/gm, '');
      }
      ops.writeText(gitignorePath, gi);
    }

    const targetOwner = id.gitOrg || 'YOUR_ORG';
    const rootReplacements = [
      [/https:\/\/github\.com\/atengk\/ateng-solid-server/g, id.gitBaseUrl ? `${id.gitBaseUrl}/${id.serverRepoName}` : `https://example.com/${id.serverRepoName}`],
      [/https:\/\/github\.com\/atengk\/ateng-solid-admin-web/g, id.gitBaseUrl ? `${id.gitBaseUrl}/${id.adminWebRepoName}` : `https://example.com/${id.adminWebRepoName}`],
      [/https:\/\/github\.com\/atengk\/ateng-solid/g, id.gitBaseUrl ? `${id.gitBaseUrl}/${id.projectSlug}` : `https://example.com/${id.projectSlug}`],
      [/atengk\/ateng-solid-server/g, `${targetOwner}/${id.serverRepoName}`],
      [/atengk\/ateng-solid-admin-web/g, `${targetOwner}/${id.adminWebRepoName}`],
      [/atengk\/ateng-solid/g, `${targetOwner}/${id.projectSlug}`],
      [/ateng-solid-server/g, id.serverRepoName],
      [/ateng-solid-admin-web/g, id.adminWebRepoName],
      [/io\.github\.atengk\.solid/g, id.javaPackage],
      [/ateng\.solid/g, id.configPrefix],
      [/\bSOLID_([A-Z0-9_]+)\b/g, `${id.envPrefix}_$1`],
      [/\bateng-solid\b/g, id.projectSlug],
    ];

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
      if (id.topology === 'monorepo') {
        ops.writeText(path.join(ghDir, 'workflows', 'ci.yml'), renderMonorepoCiYaml(id));
      } else if (willSelfClean) {
        const ciPath = path.join(ghDir, 'workflows', 'ci.yml');
        if (fs.existsSync(ciPath)) {
          const ciText = ops.readText(ciPath).replace(/\r?\n\s*# === CUSTOMIZE_CI_START ===[\s\S]*?# === CUSTOMIZE_CI_END ===/g, '');
          ops.writeText(ciPath, ciText);
        }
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
    adaptSolidAdminUxSkill(rootDir, id, ops);

    if (id.topology === 'monorepo') {
      for (const subDir of [serverDir, adminWebDir]) {
        if (!subDir || !fs.existsSync(subDir)) continue;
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

    if (serverDir && fs.existsSync(serverDir)) {
      ops.renameDir(serverDir, path.join(rootDir, serverRelFinal));
    }
    if (adminWebDir && fs.existsSync(adminWebDir)) {
      ops.renameDir(adminWebDir, path.join(rootDir, webRelFinal));
    }
  }
}
