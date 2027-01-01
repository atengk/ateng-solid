/**
 * 企业对外官网与多租户 CMS 内容门户端（ateng-solid-portal-web / React 19 + React Router v8 SSR）白标脱壳适配器（零第三方依赖）。
 *
 * 主流程概览：
 * 1. 步骤 1（full & brand 共用）：更新静态兜底品牌单源 `app/config/brand.ts`、双态主色令牌围栏 `app/styles/tokens.css`
 *    （刻意保留 `--solid-portal-*` 变量前缀）、Logo 与 Favicon 槽位（`public/`），并同步 `.env.{example,development,production}`
 *    （`full` 模式未传 `--portal-origin` 时显式置空 `PORTAL_PUBLIC_ORIGIN=`，严格保护 `.env.local` 与 `.env.*.local` 不触碰）。
 * 2. 步骤 2（仅 full 模式）：改写 `package.json`（完整保留 `pnpm-lock.yaml` 保障下游离线构建即刻通过）、Docker 与子仓 Compose、
 *    双 GitHub 工作流（Monorepo 除外）、`eslint.config.mjs`、`.cliff.toml`、`scripts/`、`SECURITY.md`/`CONTRIBUTING.md` 及源码残留。
 * 3. 步骤 3（仅 full 模式）：切换下游二开态 AI 上下文与治理文档（`AGENTS.md`/`README.md`/`CONTEXT.md`/`llms.txt`、`docs/agents/`），
 *    清理或归档原厂 `docs/{adr,specs}` 并保留改写子仓 `docs/deployment.md`。
 *
 * @author Ateng
 * @since 2027-01-01
 */

import fs from 'node:fs';
import path from 'node:path';
import { safeReplaceWithProtection, walkFiles } from '../fs-ops.mjs';
import {
  renderExtensionGuideMd,
  renderIssueTrackerMd,
  renderPortalWebAgentsMd,
} from '../templates/downstream-docs.mjs';

// ==================== 常量与转义辅助 ====================

const LOGO_CANDIDATE_EXTS = ['.svg', '.png', '.webp'];

function escapeXml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function escapeSingleQuoted(str) {
  return String(str)
    .replace(/\\/g, '\\\\')
    .replace(/'/g, "\\'")
    .replace(/\r?\n/g, ' ');
}

function normalizeHexUpper(hex, fallback) {
  const clean = String(hex || '').trim();
  if (/^#[0-9a-fA-F]{6}$/.test(clean)) {
    return clean.toUpperCase();
  }
  return fallback;
}

/**
 * 生成透明背景且适配暗黑模式的单字母几何 Favicon SVG（零 `<rect>`，与全端视觉一致）。
 *
 * @param {string} monogramChar 品牌首字母
 * @param {string} primaryColor Light 主色
 * @param {string} darkPrimaryColor Dark 适配主色
 * @returns {string} SVG 字符串
 */
function renderTransparentFaviconSvg(monogramChar, primaryColor, darkPrimaryColor) {
  const safeChar = escapeXml(monogramChar);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32" fill="none">
  <style>
    .brand-fav-ring {
      stroke: ${primaryColor};
    }
    .brand-fav-letter {
      fill: ${primaryColor};
    }
    @media (prefers-color-scheme: dark) {
      .brand-fav-ring {
        stroke: ${darkPrimaryColor};
      }
      .brand-fav-letter {
        fill: ${darkPrimaryColor};
      }
    }
  </style>
  <path
    class="brand-fav-ring"
    d="M8.5 3.5H23.5A5 5 0 0 1 28.5 8.5V23.5A5 5 0 0 1 23.5 28.5H8.5A5 5 0 0 1 3.5 23.5V8.5A5 5 0 0 1 8.5 3.5Z"
    stroke-width="2.4"
  />
  <text
    class="brand-fav-letter"
    x="16"
    y="16.5"
    text-anchor="middle"
    dominant-baseline="central"
    font-family="system-ui, -apple-system, sans-serif"
    font-size="16"
    font-weight="700"
  >${safeChar}</text>
</svg>
`;
}

// ==================== 下游文档渲染 ====================

function renderPortalWebReadme(id) {
  return `# ${id.portalWebRepoName}

**${id.portalSiteTitle}** 对外企业官网与多租户 CMS 内容门户端（React 19 + React Router v8 SSR + Express 5 + \`@base-ui/react\` + Tailwind CSS v4）。

> 纯公开匿名访问边界，经受控同源代理回源后端 \`/portal/**\`；运行态多租户站点品牌由 \`/portal/bootstrap\` 动态下发，后端不可用或站点维护时回落至静态兜底品牌单源 [\`app/config/brand.ts\`](./app/config/brand.ts)。

## 品牌与静态兜底配置单源

- **静态兜底品牌**：[\`app/config/brand.ts\`](./app/config/brand.ts)（\`shortName\`、\`siteTitle\`、\`storagePrefix: '${id.portalStoragePrefix}'\`、Logo/Favicon 槽位与主色基线）。
- **双态主题令牌**：[\`app/styles/tokens.css\`](./app/styles/tokens.css)（变量前缀固定 \`--solid-portal-*\`）。
- **本地开发覆写**：复制 [\`.env.example\`](./.env.example) 为 \`.env.local\`（已忽略，严禁入库）；默认 SSR 端口 \`28004\`，容器内端口 \`8080\`。

## 本地开发与四合一质量门禁

\`\`\`bash
cp .env.example .env.local
pnpm install

# 启动本地 SSR 开发服务（默认端口 28004）
pnpm dev

# 推送前执行一次四合一质量门禁
pnpm typecheck && pnpm lint && pnpm test && pnpm build
\`\`\`

## 规范入口

- [\`AGENTS.md\`](./AGENTS.md) · [\`CONTEXT.md\`](./CONTEXT.md) · [\`llms.txt\`](./llms.txt)
`;
}

function renderPortalWebLlms(id) {
  return `# ${id.portalWebRepoName}

> ${id.portalSiteTitle} 对外企业官网与多租户 CMS 内容门户端（React 19 + React Router v8 SSR + Express 5 + \`@base-ui/react\` + Tailwind CSS v4）。

## 核心约束

- **基线版本真源**：以 [\`package.json\`](./package.json) 为准；无后端扩展依赖增删，保持 \`pnpm-lock.yaml\` 冻结可复现。
- **生态与安全五禁令**：严禁引入 \`@atengk/*\`、\`radix-ui\`/\`@radix-ui/*\`、\`dangerouslySetInnerHTML\`、客户端导入 \`*.server\`/\`server/**\`，以及全量 \`motion.*\`/\`framer-motion\`。
- **零反射 SEO 基线**：Canonical 与 Sitemap 仅采信站点主域名或显式配置的 \`PORTAL_PUBLIC_ORIGIN\`，严禁反射入站 \`Host\`/\`X-Forwarded-Host\`。
- **静态兜底品牌单源**：[\`app/config/brand.ts\`](./app/config/brand.ts)（存储前缀 \`${id.portalStoragePrefix}\`）与 [\`app/styles/tokens.css\`](./app/styles/tokens.css)（\`--solid-portal-*\`）。
- **四合一门禁**：\`pnpm typecheck && pnpm lint && pnpm test && pnpm build\`。

## 文档索引

- [门户端工程规范 AGENTS.md](./AGENTS.md)
- [领域上下文词汇表 CONTEXT.md](./CONTEXT.md)
- [跨端通信与数据契约](./docs/agents/contracts.md)
- [编码规范、架构拆解与注释准则](./docs/agents/coding-standards.md)
- [二开扩展与底座复用指南](./docs/agents/extension-guide.md)
`;
}

// ==================== 结构化文件改写器 ====================

/**
 * 改写 `app/config/brand.ts` 静态兜底品牌配置单源（保持单引号格式）。
 */
function updateBrandConfigTs(brandPath, id, { storagePrefix, markMode, customLogoSrc, faviconSrc, replaceAuthor }, ops) {
  if (!ops.isAlive(brandPath)) return;
  let content = ops.readText(brandPath);

  content = content
    .replace(/(\bshortName:\s*)'[^']*'/, `$1'${escapeSingleQuoted(id.brandShortName)}'`)
    .replace(
      /(\bsiteTitle:\s*import\.meta\.env\.VITE_APP_TITLE\s*\|\|\s*)'[^']*'/,
      `$1'${escapeSingleQuoted(id.portalSiteTitle)}'`,
    )
    .replace(/(\bmetaDescription:\s*)'[^']*'/, `$1'${escapeSingleQuoted(id.metaDescription)}'`)
    .replace(/(\bfooterText:\s*)'[^']*'/, `$1'${escapeSingleQuoted(id.footerText)}'`)
    .replace(/(\bstoragePrefix:\s*)'[^']*'/, `$1'${escapeSingleQuoted(storagePrefix)}'`)
    .replace(/(\bmarkMode:\s*)'[^']*'/, `$1'${markMode}'`)
    .replace(/(\bcustomLogoSrc:\s*)'[^']*'/, `$1'${escapeSingleQuoted(customLogoSrc)}'`)
    .replace(/(\bfaviconSrc:\s*)'[^']*'/, `$1'${escapeSingleQuoted(faviconSrc)}'`);

  if (id.palette) {
    const lightHex = normalizeHexUpper(id.palette.light?.primary, '#1D4ED8');
    const darkHex = normalizeHexUpper(id.palette.dark?.primary, '#3B82F6');
    content = content
      .replace(/(\bprimaryColorLight:\s*)'#[0-9a-fA-F]{6}'/, `$1'${lightHex}'`)
      .replace(/(\bprimaryColorDark:\s*)'#[0-9a-fA-F]{6}'/, `$1'${darkHex}'`);
  }

  if (replaceAuthor) {
    content = content.replace(/@author\s+Ateng\b/g, `@author ${id.authorName}`);
  }

  ops.writeText(brandPath, content);
}

/**
 * 经 `BRAND_PRIMARY_TOKENS_START/END` 围栏更新 `app/styles/tokens.css` 8 项双态主色令牌（严格保留 `--solid-portal-*` 前缀）。
 */
function updateTokensPrimaryColors(tokensContent, id) {
  if (!id.palette) {
    return tokensContent;
  }
  const p = id.palette;
  return tokensContent.replace(
    /\/\* === BRAND_PRIMARY_TOKENS_START === \*\/[\s\S]*?\/\* === BRAND_PRIMARY_TOKENS_END === \*\//,
    `/* === BRAND_PRIMARY_TOKENS_START === */
  /* 原始双态主色常量（保留给 light-dark()、运行态 HSL 覆写与脱壳单点换色） */
  --solid-portal-primary-light: ${p.light.primary};
  --solid-portal-primary-dark: ${p.dark.primary};
  --solid-portal-primary-hover-light: ${p.light.hover};
  --solid-portal-primary-hover-dark: ${p.dark.hover};
  --solid-portal-primary-soft-light: ${p.light.soft};
  --solid-portal-primary-soft-dark: ${p.dark.soft};
  --solid-portal-primary-border-light: ${p.light.border};
  --solid-portal-primary-border-dark: ${p.dark.border};
  /* === BRAND_PRIMARY_TOKENS_END === */`,
  );
}

/**
 * 更新门户环境模板文件（`.env.example` / `.env.development` / `.env.production`）。
 */
function updatePortalEnvFile(content, envName, id, isFull, replaceAuthor) {
  let next = content;

  if (/^VITE_APP_TITLE=.*$/m.test(next)) {
    next = next.replace(/^VITE_APP_TITLE=.*$/m, `VITE_APP_TITLE=${id.portalSiteTitle}`);
  } else {
    next = `${next.trimEnd()}\nVITE_APP_TITLE=${id.portalSiteTitle}\n`;
  }

  const originLineRe = /^#?[ \t]*PORTAL_PUBLIC_ORIGIN=.*$/m;
  if (id.portalPublicOrigin) {
    if (originLineRe.test(next)) {
      next = next.replace(originLineRe, `PORTAL_PUBLIC_ORIGIN=${id.portalPublicOrigin}`);
    } else {
      next = `${next.trimEnd()}\nPORTAL_PUBLIC_ORIGIN=${id.portalPublicOrigin}\n`;
    }
  } else if (isFull) {
    if (originLineRe.test(next)) {
      next = next.replace(originLineRe, 'PORTAL_PUBLIC_ORIGIN=');
    } else if (envName === '.env.example') {
      next = `${next.trimEnd()}\nPORTAL_PUBLIC_ORIGIN=\n`;
    }
  }

  if (isFull) {
    next = safeReplaceWithProtection(
      next,
      [
        [/ateng-solid-portal-web/g, id.portalWebRepoName],
        [/\bAteng Solid\b/g, id.brandShortName],
        [/\bateng-solid\b/g, id.projectSlug],
      ],
      { replaceAuthor },
    );
  }
  return next;
}

// ==================== 对外适配器主入口 ====================

/**
 * 执行对外企业官网与多租户 CMS 内容门户端（ateng-solid-portal-web）白标脱壳与品牌配置改造。
 *
 * @param {string} portalWebDir 门户前端工程根目录
 * @param {object} id 派生标识对象
 * @param {import('../fs-ops.mjs').OpRecorder} ops 操作记录器
 * @param {string[]} [warnings] 警告输出数组
 */
export function customizePortalWeb(portalWebDir, id, ops, warnings = []) {
  if (!portalWebDir || !fs.existsSync(portalWebDir)) {
    return;
  }

  const isFull = id.mode === 'full';
  const replaceAuthor = Boolean(id.options.replaceAuthor);
  const storagePrefix = isFull ? id.portalStoragePrefix : 'solid-portal';
  const publicDir = path.join(portalWebDir, 'public');

  // 1. 静态兜底品牌单源、双态主色围栏、Logo/Favicon 槽位与环境模板（full & brand 共用）
  let markMode = 'monogram';
  let customLogoSrc = '';
  if (id.logoPath) {
    const ext = path.extname(id.logoPath).toLowerCase();
    const logoName = `brand-logo${ext}`;
    ops.copyBinary(id.logoPath, path.join(publicDir, logoName));
    for (const staleExt of LOGO_CANDIDATE_EXTS) {
      if (staleExt !== ext) {
        ops.deleteFile(path.join(publicDir, `brand-logo${staleExt}`));
      }
    }
    markMode = 'custom';
    customLogoSrc = `/${logoName}`;
  }

  let faviconSrc = '/favicon.svg';
  if (id.faviconPath) {
    const ext = path.extname(id.faviconPath).toLowerCase();
    const favName = `favicon${ext}`;
    ops.copyBinary(id.faviconPath, path.join(publicDir, favName));
    faviconSrc = `/${favName}`;
    if (ext !== '.svg') {
      ops.deleteFile(path.join(publicDir, 'favicon.svg'));
    }
  } else if (fs.existsSync(publicDir)) {
    ops.writeText(
      path.join(publicDir, 'favicon.svg'),
      renderTransparentFaviconSvg(id.monogramChar, id.primaryColor, id.darkPrimaryColor),
    );
  }

  updateBrandConfigTs(
    path.join(portalWebDir, 'app', 'config', 'brand.ts'),
    id,
    { storagePrefix, markMode, customLogoSrc, faviconSrc, replaceAuthor },
    ops,
  );

  const tokensPath = path.join(portalWebDir, 'app', 'styles', 'tokens.css');
  if (ops.isAlive(tokensPath)) {
    ops.writeText(tokensPath, updateTokensPrimaryColors(ops.readText(tokensPath), id));
  }

  for (const envName of ['.env.example', '.env.development', '.env.production']) {
    const envPath = path.join(portalWebDir, envName);
    if (ops.isAlive(envPath)) {
      ops.writeText(envPath, updatePortalEnvFile(ops.readText(envPath), envName, id, isFull, replaceAuthor));
    }
  }
  for (const localEnvName of ['.env.local', '.env.development.local', '.env.production.local']) {
    const localEnvPath = path.join(portalWebDir, localEnvName);
    if (fs.existsSync(localEnvPath)) {
      warnings.push(`已保留门户本地私有配置 ${ops.rel(localEnvPath)}（未修改本地覆盖值）`);
    }
  }

  const composeEnvPath = path.join(portalWebDir, 'deploy', 'compose', '.env.example');
  if (!isFull) {
    if (id.portalPublicOrigin && ops.isAlive(composeEnvPath)) {
      const nextComposeEnv = ops
        .readText(composeEnvPath)
        .replace(/^#?[ \t]*PORTAL_PUBLIC_ORIGIN=.*$/m, `PORTAL_PUBLIC_ORIGIN=${id.portalPublicOrigin}`);
      ops.writeText(composeEnvPath, nextComposeEnv);
    }
    return;
  }

  // 2. full 模式：工程坐标、容器、双工作流与源码元信息改写（完整保留 pnpm-lock.yaml）
  const targetOwner = id.gitOrg || 'YOUR_ORG';
  const targetRepoUrl = id.gitBaseUrl
    ? `${id.gitBaseUrl}/${id.portalWebRepoName}`
    : `https://example.com/${id.portalWebRepoName}`;
  const targetRepoGit = `${targetRepoUrl}.git`;
  const rootRepoUrl = id.gitBaseUrl
    ? `${id.gitBaseUrl}/${id.projectSlug}`
    : `https://example.com/${id.projectSlug}`;

  const commonReplacements = [
    [/https:\/\/github\.com\/atengk\/ateng-solid-portal-web/g, targetRepoUrl],
    [/https:\/\/github\.com\/atengk\/ateng-solid/g, rootRepoUrl],
    [/ghcr\.io\/atengk\/ateng-solid-portal-web/g, `ghcr.io/${id.imageOwner}/${id.portalWebRepoName}`],
    [
      /registry\.cn-chengdu\.aliyuncs\.com\/atengk\/ateng-solid-portal-web/g,
      `registry.cn-chengdu.aliyuncs.com/${id.acrNamespace}/${id.portalWebRepoName}`,
    ],
    [/atengk\/ateng-solid-portal-web/g, `${targetOwner}/${id.portalWebRepoName}`],
    [/atengk\/ateng-solid/g, `${targetOwner}/${id.projectSlug}`],
    [/ateng-solid-portal-web/g, id.portalWebRepoName],
    [/ateng-solid-desktop/g, id.desktopRepoName],
    [/ateng-solid-server/g, id.serverRepoName],
    [/\/data\/ateng-solid\b/g, `/data/${id.projectSlug}`],
    [/\bAteng Solid\b/g, id.brandShortName],
    [/ateng\.solid/g, id.configPrefix],
    [/\bSOLID_([A-Z0-9_]+)\b/g, `${id.envPrefix}_$1`],
    [/(?<![-.a-zA-Z0-9_])solid[-_]portal(?![a-zA-Z0-9_])/g, id.portalStoragePrefix],
    [/\bateng-solid\b/g, id.projectSlug],
  ];

  const pkgPath = path.join(portalWebDir, 'package.json');
  if (ops.isAlive(pkgPath)) {
    const pkg = JSON.parse(ops.readText(pkgPath));
    pkg.name = id.portalWebRepoName;
    pkg.description = `${id.portalSiteTitle} 企业官网与多租户 CMS 内容门户端（React 19 + React Router v8 SSR）`;
    pkg.repository = {
      type: 'git',
      url: targetRepoGit,
    };
    ops.writeText(pkgPath, `${JSON.stringify(pkg, null, 2)}\n`);
  }

  const dockerfilePath = path.join(portalWebDir, 'deploy', 'docker', 'Dockerfile');
  if (ops.isAlive(dockerfilePath)) {
    let df = ops.readText(dockerfilePath);
    df = df.replace(
      /org\.opencontainers\.image\.description="[^"]*"/,
      `org.opencontainers.image.description="${id.portalSiteTitle} 企业对外官网与多租户 CMS 内容门户端 (React 19 + React Router v8 SSR)"`,
    );
    df = safeReplaceWithProtection(df, commonReplacements, { replaceAuthor });
    ops.writeText(dockerfilePath, df);
  }

  const composeYamlPath = path.join(portalWebDir, 'deploy', 'compose', 'compose.yaml');
  if (ops.isAlive(composeYamlPath)) {
    ops.writeText(
      composeYamlPath,
      safeReplaceWithProtection(ops.readText(composeYamlPath), commonReplacements, { replaceAuthor }),
    );
  }

  if (ops.isAlive(composeEnvPath)) {
    let composeEnv = safeReplaceWithProtection(ops.readText(composeEnvPath), commonReplacements, { replaceAuthor });
    const originVal = id.portalPublicOrigin || '';
    composeEnv = composeEnv.replace(/^#?[ \t]*PORTAL_PUBLIC_ORIGIN=.*$/m, `PORTAL_PUBLIC_ORIGIN=${originVal}`);
    ops.writeText(composeEnvPath, composeEnv);
  }

  const ghDir = path.join(portalWebDir, '.github');
  if (id.topology !== 'monorepo' && ops.isAlive(ghDir)) {
    for (const file of walkFiles(ghDir)) {
      if (!ops.isAlive(file)) continue;
      let next = safeReplaceWithProtection(ops.readText(file), commonReplacements, { replaceAuthor });
      if (path.basename(file) === 'CODEOWNERS') {
        next = next.replace(/@atengk\b/g, `@${id.gitOrg || 'maintainers'}`);
      }
      ops.writeText(file, next);
    }
  }

  const cliffPath = path.join(portalWebDir, '.cliff.toml');
  if (ops.isAlive(cliffPath)) {
    let cliff = ops.readText(cliffPath);
    cliff = cliff
      .replace(/^owner\s*=\s*"atengk"/m, `owner = "${targetOwner}"`)
      .replace(/^repo\s*=\s*"ateng-solid-portal-web"/m, `repo = "${id.portalWebRepoName}"`);
    cliff = safeReplaceWithProtection(cliff, commonReplacements, { replaceAuthor });
    ops.writeText(cliffPath, cliff);
  }

  for (const singleRel of [
    'eslint.config.mjs',
    'SECURITY.md',
    'CONTRIBUTING.md',
    path.join('scripts', 'release.sh'),
    path.join('scripts', 'commit.sh'),
    path.join('scripts', 'build-server.mjs'),
  ]) {
    const absPath = path.join(portalWebDir, singleRel);
    if (ops.isAlive(absPath)) {
      ops.writeText(absPath, safeReplaceWithProtection(ops.readText(absPath), commonReplacements, { replaceAuthor }));
    }
  }

  const brandTsAbs = path.resolve(portalWebDir, 'app', 'config', 'brand.ts');
  const tokensCssAbs = path.resolve(portalWebDir, 'app', 'styles', 'tokens.css');
  for (const srcSub of ['app', 'server', 'test']) {
    const subDir = path.join(portalWebDir, srcSub);
    if (!ops.isAlive(subDir)) continue;
    for (const file of walkFiles(subDir)) {
      if (!ops.isAlive(file)) continue;
      const absFile = path.resolve(file);
      if (absFile === brandTsAbs || absFile === tokensCssAbs) continue;
      ops.writeText(file, safeReplaceWithProtection(ops.readText(file), commonReplacements, { replaceAuthor }));
    }
  }

  // 3. full 模式：下游 AI 上下文与治理文档双态切换（保留改写 docs/deployment.md，清理或归档上游 docs/{adr,specs}）
  for (const subDocs of ['adr', 'specs']) {
    const dir = path.join(portalWebDir, 'docs', subDocs);
    if (!fs.existsSync(dir)) continue;
    if (id.options.keepUpstreamDocs) {
      ops.renameDir(dir, path.join(portalWebDir, 'docs', 'upstream-reference', subDocs));
    } else {
      ops.deleteDir(dir);
    }
  }

  const deploymentDocPath = path.join(portalWebDir, 'docs', 'deployment.md');
  if (ops.isAlive(deploymentDocPath)) {
    ops.writeText(
      deploymentDocPath,
      safeReplaceWithProtection(ops.readText(deploymentDocPath), commonReplacements, { replaceAuthor }),
    );
  }

  const agentsDir = path.join(portalWebDir, 'docs', 'agents');
  if (fs.existsSync(agentsDir)) {
    ops.deleteFile(path.join(agentsDir, 'foundation-first-gate.md'));
    if (id.topology !== 'monorepo') {
      ops.writeText(path.join(agentsDir, 'extension-guide.md'), renderExtensionGuideMd(id), { isNew: true });
      ops.writeText(path.join(agentsDir, 'issue-tracker.md'), renderIssueTrackerMd(id));
      for (const file of walkFiles(agentsDir)) {
        if (!ops.isAlive(file)) continue;
        const base = path.basename(file);
        if (base === 'extension-guide.md' || base === 'issue-tracker.md') continue;
        let next = safeReplaceWithProtection(ops.readText(file), commonReplacements, { replaceAuthor });
        next = next.replace(/foundation-first-gate\.md/g, 'extension-guide.md');
        ops.writeText(file, next);
      }
    }
  }

  ops.writeText(path.join(portalWebDir, 'AGENTS.md'), renderPortalWebAgentsMd(id));
  ops.writeText(path.join(portalWebDir, 'README.md'), renderPortalWebReadme(id));
  ops.writeText(path.join(portalWebDir, 'llms.txt'), renderPortalWebLlms(id));

  const contextPath = path.join(portalWebDir, 'CONTEXT.md');
  if (ops.isAlive(contextPath)) {
    ops.writeText(contextPath, safeReplaceWithProtection(ops.readText(contextPath), commonReplacements, { replaceAuthor }));
  }
}
