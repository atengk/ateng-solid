/**
 * VBen 生态版管理后台前端工程（admin-web-vben）脱壳与品牌配置适配器（零第三方依赖）。
 *
 * 严格保护 `packages/*`、`internal/*`、`scripts/vsh/` 与 `NOTICE` 只读不变，
 * 仅改造业务应用（`apps/web-solid` -> `apps/web-admin`）、仓库配置、锁文件 importer、部署与 AI 文档。
 *
 * @author Ateng
 * @since 2026-12-02
 */

import fs from 'node:fs';
import path from 'node:path';
import {
  buildExtensionRouteReplacements,
  escapeRegExp,
  pruneFrontendExtensionAssets,
  removeCspellWords,
} from '../extensions-manifest.mjs';
import {
  safeReplaceWithProtection,
  walkFiles,
} from '../fs-ops.mjs';
import {
  renderAdminWebVbenAgentsMd,
  renderExtensionGuideMd,
  renderIssueTrackerMd,
} from '../templates/downstream-docs.mjs';

function escapeXml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function toSingleQuotedTs(str) {
  const escaped = String(str).replace(/\\/g, '\\\\').replace(/'/g, "\\'");
  return `'${escaped}'`;
}

/**
 * 生成透明背景且适配暗黑模式的单字母几何 Favicon SVG（严禁使用 `<rect>`）。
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

function renderMonogramLogoSvg(monogramChar, primaryColor) {
  const safeChar = escapeXml(monogramChar);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32" fill="none">
  <rect width="32" height="32" rx="7" fill="${primaryColor}" />
  <text
    x="16"
    y="16.5"
    text-anchor="middle"
    dominant-baseline="central"
    font-family="system-ui, -apple-system, sans-serif"
    font-size="17"
    font-weight="700"
    fill="#ffffff"
  >${safeChar}</text>
</svg>
`;
}

function renderVbenReadme(id) {
  return `# ${id.adminWebVbenRepoName}

**${id.appTitle}** PC 管理后台前端工程（Vue Vben Admin v5 + \`antdv-next\` + \`VxeTable\` + TypeScript Strict，应用位于 [\`${id.vbenAppDir}\`](./${id.vbenAppDir})）。

## 品牌配置单源

- 实例品牌与默认偏好集中配置于 [\`${id.vbenAppDir}/src/preferences.ts\`](./${id.vbenAppDir}/src/preferences.ts)。
- 应用标题与持久化命名空间（\`${id.vbenNamespace}\`）配置于 [\`${id.vbenAppDir}/.env\`](./${id.vbenAppDir}/.env)。

## 本地开发与四合一验证

\`\`\`bash
cp ${id.vbenAppDir}/.env.example ${id.vbenAppDir}/.env.local
pnpm install
pnpm dev

# 四合一质量门禁
pnpm typecheck && pnpm lint && pnpm test && pnpm build
\`\`\`

## 规范入口

- [\`AGENTS.md\`](./AGENTS.md) · [\`CONTEXT.md\`](./CONTEXT.md) · [\`llms.txt\`](./llms.txt)
`;
}

function renderVbenLlms(id) {
  return `# ${id.adminWebVbenRepoName}

> ${id.appTitle}管理后台前端工程（Vue Vben Admin v5 + \`antdv-next\` + \`VxeTable\`，应用目录 \`${id.vbenAppDir}\`）。

## 核心开发约束

- **基线版本真源**：以 [\`package.json\`](./package.json) 与 [\`${id.vbenAppDir}/package.json\`](./${id.vbenAppDir}/package.json) 为准。
- **框架基座只读保护**：\`packages/*\` 与 \`internal/*\` 保持原样，业务逻辑统一落在 \`${id.vbenAppDir}/src/\`。
- **实例品牌单源**：[\`${id.vbenAppDir}/src/preferences.ts\`](./${id.vbenAppDir}/src/preferences.ts) 与 \`VITE_APP_NAMESPACE=${id.vbenNamespace}\` 统一控制品牌与本地存储隔离。
- **协议与校验红线**：雪花主外键与 \`tenantId\` 一律声明为 \`string\`；四合一门禁 \`pnpm typecheck && pnpm lint && pnpm test && pnpm build\`。

## 文档索引

- [前端工程规范 AGENTS.md](./AGENTS.md)
- [前端领域词汇表 CONTEXT.md](./CONTEXT.md)
- [VBen 与 antdv-next 实施守则](./docs/agents/vben-and-antdv-next.md)
- [跨端通信与数据契约](./docs/agents/contracts.md)
- [编码规范、架构拆解与注释准则](./docs/agents/coding-standards.md)
- [二开扩展与底座复用指南](./docs/agents/extension-guide.md)
`;
}

function updateVbenEnvFile(text, id, isFull) {
  let next = text
    .replace(/^VITE_APP_TITLE=.*$/m, `VITE_APP_TITLE=${id.appTitle}`)
    .replace(/^VITE_APP_NAMESPACE=.*$/m, `VITE_APP_NAMESPACE=${id.vbenNamespace}`);

  if (isFull) {
    next = next
      .replace(/^VITE_APP_STORE_SECURE_KEY=.*$/m, `VITE_APP_STORE_SECURE_KEY=${id.vbenStoreSecureKey}`)
      .replace(/ateng-solid-admin-web-vben/g, id.adminWebVbenRepoName)
      .replace(/ateng-solid-server/g, id.serverRepoName)
      .replace(/\bateng-solid\b/g, id.projectSlug);
  }
  return next;
}

/**
 * 执行 VBen 生态版 admin-web-vben 端脱壳与品牌配置改造。
 *
 * @param {string} vbenDir VBen 前端工程根目录
 * @param {object} id 派生标识对象
 * @param {import('../fs-ops.mjs').OpRecorder} ops 操作记录器
 * @param {string[]} warnings 警告输出数组
 */
export function customizeAdminWebVben(vbenDir, id, ops, warnings) {
  if (!vbenDir || !fs.existsSync(vbenDir) || !id.keepAdminWebVben) {
    return;
  }

  const isFull = id.mode === 'full';
  const replaceAuthor = Boolean(id.options.replaceAuthor);
  const oldAppRel = 'apps/web-solid';
  const oldAppDir = path.join(vbenDir, oldAppRel);
  const publicDir = path.join(oldAppDir, 'public');

  // 0. full 模式下优先删除未选扩展目录、归零共享前端依赖并精确清理 VBen cspell 词表
  const prunedExtensionSpecs = Array.isArray(id.prunedExtensionSpecs) ? id.prunedExtensionSpecs : [];
  const prunedSharedAssets = Array.isArray(id.prunedSharedAssets) ? id.prunedSharedAssets : [];
  if (isFull && (prunedExtensionSpecs.length > 0 || prunedSharedAssets.length > 0)) {
    pruneFrontendExtensionAssets(vbenDir, prunedExtensionSpecs, 'adminWebVben', ops, prunedSharedAssets);
    const prunedSharedIdSet = new Set(prunedSharedAssets.map(asset => asset.id));
    const keptSharedAssets = (id.allSharedFoundationAssets || []).filter(asset => !prunedSharedIdSet.has(asset.id));
    const keptCspellWords = new Set([
      ...(id.selectedExtensionSpecs || []).flatMap(spec =>
        (spec.adminWebVben?.cspellWords || []).map(word => String(word).toLowerCase()),
      ),
      ...keptSharedAssets.flatMap(asset =>
        (asset.adminWebVbenCspellWords || []).map(word => String(word).toLowerCase()),
      ),
    ]);
    const wordsToRemove = Array.from(
      new Set([
        ...prunedExtensionSpecs.flatMap(spec => spec.adminWebVben?.cspellWords || []),
        ...prunedSharedAssets.flatMap(asset => asset.adminWebVbenCspellWords || []),
      ]),
    ).filter(word => !keptCspellWords.has(String(word).toLowerCase()));
    const cspellPath = path.join(vbenDir, 'cspell.json');
    if (wordsToRemove.length > 0 && ops.isAlive(cspellPath)) {
      ops.writeText(cspellPath, removeCspellWords(ops.readText(cspellPath), wordsToRemove));
    }
  }

  // 1. 自定义 Logo 与透明 Favicon 资产处理
  let customLogoSource = '/logo.svg';
  if (id.logoPath) {
    const ext = path.extname(id.logoPath).toLowerCase();
    const logoName = `brand-logo${ext}`;
    ops.copyBinary(id.logoPath, path.join(publicDir, logoName));
    customLogoSource = `/${logoName}`;
  } else if (fs.existsSync(publicDir)) {
    ops.writeText(path.join(publicDir, 'logo.svg'), renderMonogramLogoSvg(id.monogramChar, id.primaryColor));
  }

  let faviconHref = '/favicon.svg';
  let faviconType = 'image/svg+xml';
  if (id.faviconPath) {
    const ext = path.extname(id.faviconPath).toLowerCase();
    const favName = `favicon${ext}`;
    ops.copyBinary(id.faviconPath, path.join(publicDir, favName));
    faviconHref = `/${favName}`;
    if (ext === '.png') faviconType = 'image/png';
    else if (ext === '.webp') faviconType = 'image/webp';
    else if (ext === '.ico') faviconType = 'image/x-icon';
    if (ext !== '.svg') {
      ops.deleteFile(path.join(publicDir, 'favicon.svg'));
    }
  } else if (fs.existsSync(publicDir)) {
    ops.writeText(
      path.join(publicDir, 'favicon.svg'),
      renderTransparentFaviconSvg(id.monogramChar, id.primaryColor, id.darkPrimaryColor),
    );
  }

  // 2. 更新 apps/web-solid/index.html
  const indexHtmlPath = path.join(oldAppDir, 'index.html');
  if (fs.existsSync(indexHtmlPath)) {
    let html = ops.readText(indexHtmlPath);
    html = html
      .replace(
        /<meta\s+name="description"\s+content="[^"]*"\s*\/>/,
        `<meta\n      name="description"\n      content="${escapeXml(id.metaDescription)}"\n    />`,
      )
      .replace(
        /<meta\s+name="keywords"\s+content="[^"]*"\s*\/>/,
        `<meta\n      name="keywords"\n      content="${escapeXml(`${id.brandShortName},Vue Vben Admin,antdv-next,Vue3,Vite`)}"\n    />`,
      )
      .replace(/<link\s+rel="icon"[^>]*\/>/, `<link rel="icon" type="${faviconType}" href="${faviconHref}" />`);
    if (replaceAuthor) {
      html = html.replace(/<meta\s+name="author"\s+content="[^"]*"\s*\/>/, `<meta name="author" content="${escapeXml(id.authorName)}" />`);
    }
    ops.writeText(indexHtmlPath, html);
  }

  // 3. 更新 apps/web-solid/.env*（保留 .env.local 不触碰）
  for (const envName of ['.env', '.env.example', '.env.development', '.env.production']) {
    const envPath = path.join(oldAppDir, envName);
    if (fs.existsSync(envPath)) {
      ops.writeText(envPath, updateVbenEnvFile(ops.readText(envPath), id, isFull));
    }
  }
  for (const localEnv of [path.join(vbenDir, '.env.local'), path.join(oldAppDir, '.env.local')]) {
    if (fs.existsSync(localEnv)) {
      warnings.push(`已保留本地未跟踪配置 ${ops.rel(localEnv)}（未修改本地覆盖值）`);
    }
  }

  // 4. 更新 apps/web-solid/src/preferences.ts 与布局品牌名
  const prefPath = path.join(oldAppDir, 'src', 'preferences.ts');
  if (fs.existsSync(prefPath)) {
    const targetSiteLink = id.gitBaseUrl ? `${id.gitBaseUrl}/${id.projectSlug}` : '';
    let pref = ops.readText(prefPath);
    pref = pref
      .replace(/companyName:\s*'[^']*'/m, `companyName: ${toSingleQuotedTs(id.brandShortName)}`)
      .replace(/companySiteLink:\s*'[^']*'/m, `companySiteLink: ${toSingleQuotedTs(targetSiteLink)}`)
      .replace(/source:\s*'[^']*'/m, `source: '${customLogoSource}'`)
      .replace(/colorPrimary:\s*'#[0-9a-fA-F]{6}'/m, `colorPrimary: '${id.primaryColor.toLowerCase()}'`);
    ops.writeText(prefPath, pref);
  }

  // 5. 若显式覆写了标语，更新 zh-CN/authentication.json 并同步 brand-and-layout.spec.ts
  const zhAuthLocalePath = path.join(oldAppDir, 'src', 'locales', 'langs', 'zh-CN', 'authentication.json');
  let origPageTitle = '稳固底座 · 精密治理';
  let origPageDesc = '企业级统一认证、多租户与系统运维工作台';
  let nextPageTitle = origPageTitle;
  let nextPageDesc = origPageDesc;
  if (fs.existsSync(zhAuthLocalePath)) {
    const zhAuthJson = JSON.parse(ops.readText(zhAuthLocalePath));
    origPageTitle = zhAuthJson.pageTitle || origPageTitle;
    origPageDesc = zhAuthJson.pageDesc || origPageDesc;
    if (id.slogan && id.slogan !== '稳固内核 · 精密治理') {
      zhAuthJson.pageTitle = id.slogan;
      nextPageTitle = id.slogan;
    }
    if (id.subSlogan && !id.subSlogan.includes('统一认证、多租户隔离与系统运维工作台')) {
      zhAuthJson.pageDesc = id.subSlogan;
      nextPageDesc = id.subSlogan;
    }
    ops.writeText(zhAuthLocalePath, `${JSON.stringify(zhAuthJson, null, 2)}\n`);
  }

  // 6. 替换 apps/web-solid/vite.config.ts 与 src/**（含布局与 Vitest 单测）
  const viteConfigPath = path.join(oldAppDir, 'vite.config.ts');
  if (fs.existsSync(viteConfigPath)) {
    const targetRepoUrl =
      isFull || id.gitBaseUrl
        ? id.gitBaseUrl
          ? `${id.gitBaseUrl}/${id.adminWebVbenRepoName}`
          : `https://example.com/${id.adminWebVbenRepoName}`
        : 'https://github.com/atengk/ateng-solid-admin-web-vben';
    const singleLineEntry = `        '${id.brandShortName} Repo': '${targetRepoUrl}',`;
    const formattedPrintInfoEntry =
      singleLineEntry.length <= 80
        ? singleLineEntry
        : `        '${id.brandShortName} Repo':\n          '${targetRepoUrl}',`;
    let vc = ops.readText(viteConfigPath).replace(
      /^ {8}'ateng-solid Repo':\r?\n\s*'https:\/\/github\.com\/atengk\/ateng-solid-admin-web-vben',$/m,
      formattedPrintInfoEntry,
    );
    vc = vc.replace(/'ateng-solid Repo'/g, `'${id.brandShortName} Repo'`);
    if (isFull || id.gitBaseUrl) {
      vc = vc.replace(/https:\/\/github\.com\/atengk\/ateng-solid-admin-web-vben/g, targetRepoUrl);
    }
    ops.writeText(viteConfigPath, vc);
  }

  const srcDir = path.join(oldAppDir, 'src');
  const extRouteReplacements = isFull ? buildExtensionRouteReplacements(id.selectedExtensionSpecs || [], id.projectSlug) : [];
  if (fs.existsSync(srcDir)) {
    for (const file of walkFiles(srcDir)) {
      if (!ops.isAlive(file)) continue;
      const posix = path.resolve(file).replaceAll('\\', '/');
      let text = ops.readText(file);

      // 密码强度测试中保证 4 类字符断言永不退化
      if (posix.endsWith('/mask-and-password.spec.ts')) {
        text = text.replace(/Ateng@2026/g, isFull ? id.testPassword : 'DemoPass@2026');
      } else {
        text = text.replace(/Ateng@2026/g, id.initPassword);
      }

      if (posix.endsWith('/brand-and-layout.spec.ts')) {
        text = text
          .replace(/VITE_APP_TITLE=Ateng Solid 管理后台/g, `VITE_APP_TITLE=${id.appTitle}`)
          .replace(new RegExp(escapeRegExp(origPageTitle), 'g'), nextPageTitle)
          .replace(new RegExp(escapeRegExp(origPageDesc), 'g'), nextPageDesc);
        if (id.faviconPath) {
          text = text
            .replace(
              "import { readFileSync } from 'node:fs';",
              "import { existsSync, readFileSync } from 'node:fs';",
            )
            .replace(
              /const faviconSvg = readFileSync\([\s\S]*?expect\(faviconSvg\)\.toContain\('#1d4ed8'\);/,
              `expect(existsSync(resolve(webSolidRoot, 'public${faviconHref}'))).toBe(true);`,
            );
        } else {
          text = text.replace(/#1d4ed8/g, id.primaryColor.toLowerCase());
        }
      }

      const srcReplacements = [
        [/\bAteng Solid\b/g, id.brandShortName],
      ];
      if (isFull) {
        srcReplacements.push(
          [/solid-vben-/g, `${id.vbenNamespace}-`],
          [/apps\/web-solid/g, id.vbenAppDir],
          [/\bweb-solid\b/g, 'web-admin'],
          [/ateng-solid-admin-web-vben/g, id.adminWebVbenRepoName],
          [/ateng-solid-admin-web/g, id.adminWebRepoName],
          [/ateng-solid-desktop/g, id.desktopRepoName || `${id.projectSlug}-desktop`],
          [/ateng-solid-server/g, id.serverRepoName],
          [/(?<![-a-zA-Z0-9_])solid-desktop(?![a-zA-Z0-9_])/g, id.desktopUrlScheme || `${id.projectSlug}-desktop`],
          [/\bSOLID_([A-Z0-9_]+)\b/g, `${id.envPrefix}_$1`],
          ...extRouteReplacements,
          [/\bateng-solid\b/g, id.projectSlug],
        );
      } else {
        srcReplacements.push([/solid-vben-/g, `${id.vbenNamespace}-`]);
      }

      text = safeReplaceWithProtection(text, srcReplacements, { replaceAuthor });
      ops.writeText(file, text);
    }
  }

  if (!isFull) {
    return;
  }

  // 7. full 模式：重写包清单、vitest.config.ts、pnpm-lock.yaml importer 键并重命名 apps/web-solid -> apps/web-admin
  const targetRepoUrl = id.gitBaseUrl
    ? `${id.gitBaseUrl}/${id.adminWebVbenRepoName}`
    : `https://example.com/${id.adminWebVbenRepoName}`;
  const targetRepoGit = id.gitBaseUrl
    ? `${id.gitBaseUrl}/${id.adminWebVbenRepoName}.git`
    : `https://example.com/${id.adminWebVbenRepoName}.git`;
  const targetRepoCoord = id.gitOrg ? `${id.gitOrg}/${id.adminWebVbenRepoName}` : `YOUR_ORG/${id.adminWebVbenRepoName}`;
  const targetOwner = id.gitOrg || 'YOUR_ORG';

  const appPkgPath = path.join(oldAppDir, 'package.json');
  if (fs.existsSync(appPkgPath)) {
    const appPkg = JSON.parse(ops.readText(appPkgPath));
    appPkg.name = id.vbenAppPkgName;
    appPkg.homepage = targetRepoUrl;
    appPkg.bugs = `${targetRepoUrl}/issues`;
    appPkg.repository = {
      type: 'git',
      url: targetRepoGit,
      directory: id.vbenAppDir,
    };
    if (replaceAuthor && appPkg.author) {
      appPkg.author = {
        name: id.authorName,
        url: id.gitBaseUrl || 'https://example.com',
      };
    }
    ops.writeText(appPkgPath, `${JSON.stringify(appPkg, null, 2)}\n`);
  }

  const rootPkgPath = path.join(vbenDir, 'package.json');
  if (fs.existsSync(rootPkgPath)) {
    let rootPkgText = ops.readText(rootPkgPath).replaceAll('@ateng-solid/web-solid', id.vbenAppPkgName);
    const rootPkg = JSON.parse(rootPkgText);
    rootPkg.name = id.adminWebVbenRepoName;
    rootPkg.description = `${id.appTitle} Web 前端工程 (Vue Vben Admin v5 + antdv-next + VxeTable)`;
    if (Array.isArray(rootPkg.keywords)) {
      rootPkg.keywords = rootPkg.keywords.map(k => (k === 'ateng-solid' ? id.projectSlug : k));
    }
    rootPkg.homepage = targetRepoUrl;
    rootPkg.bugs = `${targetRepoUrl}/issues`;
    rootPkg.repository = {
      type: 'git',
      url: targetRepoGit,
    };
    if (replaceAuthor && rootPkg.author) {
      rootPkg.author = {
        name: id.authorName,
        url: id.gitBaseUrl || 'https://example.com',
      };
    }
    ops.writeText(rootPkgPath, `${JSON.stringify(rootPkg, null, 2)}\n`);
  }

  const vitestCfgPath = path.join(vbenDir, 'vitest.config.ts');
  if (fs.existsSync(vitestCfgPath)) {
    ops.writeText(
      vitestCfgPath,
      ops.readText(vitestCfgPath).replace(/apps\/web-solid\/src/g, `${id.vbenAppDir}/src`),
    );
  }

  // 同步更新 pnpm-lock.yaml 中唯一业务应用 importer 键，保障离线 pnpm install --frozen-lockfile
  const lockPath = path.join(vbenDir, 'pnpm-lock.yaml');
  if (fs.existsSync(lockPath)) {
    const lockText = ops.readText(lockPath).replace(/^ {2}apps\/web-solid:$/m, `  ${id.vbenAppDir}:`);
    ops.writeText(lockPath, lockText);
  }

  // 目录重命名（必须在读写完 apps/web-solid 内所有文件之后执行）
  const newAppDir = path.join(vbenDir, id.vbenAppDir);
  if (fs.existsSync(oldAppDir) && path.resolve(oldAppDir) !== path.resolve(newAppDir)) {
    ops.renameDir(oldAppDir, newAppDir);
  }

  // 8. 通用元信息、部署编排与工作流切换
  const deployServiceTarget = id.keepBothFrontends ? 'admin-web-vben' : 'admin-web';
  const commonReplacements = [
    [/https:\/\/github\.com\/atengk\/ateng-solid-admin-web-vben/g, targetRepoUrl],
    [
      /https:\/\/github\.com\/atengk\/ateng-solid/g,
      id.gitBaseUrl ? `${id.gitBaseUrl}/${id.projectSlug}` : `https://example.com/${id.projectSlug}`,
    ],
    [/ghcr\.io\/atengk\/ateng-solid-admin-web-vben/g, `ghcr.io/${id.imageOwner}/${id.adminWebVbenRepoName}`],
    [
      /registry\.cn-chengdu\.aliyuncs\.com\/atengk\/ateng-solid-admin-web-vben/g,
      `registry.cn-chengdu.aliyuncs.com/${id.acrNamespace}/${id.adminWebVbenRepoName}`,
    ],
    [/atengk\/ateng-solid-admin-web-vben/g, targetRepoCoord],
    [/atengk\/ateng-solid/g, id.gitOrg ? `${id.gitOrg}/${id.projectSlug}` : `YOUR_ORG/${id.projectSlug}`],
    [/@ateng-solid\/web-solid/g, id.vbenAppPkgName],
    [/apps\/web-solid/g, id.vbenAppDir],
    [/solid-vben/g, id.vbenNamespace],
    [/io\.github\.atengk\.solid/g, id.javaPackage],
    [/ateng\.solid/g, id.configPrefix],
    [/\bSOLID_([A-Z0-9_]+)\b/g, `${id.envPrefix}_$1`],
    [/ateng-solid-admin-web-vben/g, id.adminWebVbenRepoName],
    [/ateng-solid-admin-web/g, id.adminWebRepoName],
    [/ateng-solid-desktop/g, id.desktopRepoName || `${id.projectSlug}-desktop`],
    [/ateng-solid-server/g, id.serverRepoName],
    [/(?<![-a-zA-Z0-9_])solid-desktop(?![a-zA-Z0-9_])/g, id.desktopUrlScheme || `${id.projectSlug}-desktop`],
    ...extRouteReplacements,
    [/\bAteng Solid\b/g, id.brandShortName],
    [/\bateng-solid\b/g, id.projectSlug],
  ];

  const deployDir = path.join(vbenDir, 'deploy');
  if (ops.isAlive(deployDir)) {
    for (const file of walkFiles(deployDir)) {
      if (!ops.isAlive(file)) continue;
      ops.writeText(file, safeReplaceWithProtection(ops.readText(file), commonReplacements, { replaceAuthor }));
    }
  }

  const cliffPath = path.join(vbenDir, '.cliff.toml');
  if (fs.existsSync(cliffPath)) {
    let cliff = ops.readText(cliffPath);
    cliff = cliff
      .replace(/^owner\s*=\s*"atengk"/m, `owner = "${targetOwner}"`)
      .replace(/^repo\s*=\s*"ateng-solid-admin-web-vben"/m, `repo = "${id.adminWebVbenRepoName}"`);
    cliff = safeReplaceWithProtection(cliff, commonReplacements, { replaceAuthor });
    ops.writeText(cliffPath, cliff);
  }

  for (const metaDoc of ['SECURITY.md', 'CONTRIBUTING.md']) {
    const metaPath = path.join(vbenDir, metaDoc);
    if (fs.existsSync(metaPath)) {
      ops.writeText(metaPath, safeReplaceWithProtection(ops.readText(metaPath), commonReplacements, { replaceAuthor }));
    }
  }

  const ghDir = path.join(vbenDir, '.github');
  if (id.topology !== 'monorepo' && ops.isAlive(ghDir)) {
    for (const file of walkFiles(ghDir)) {
      if (!ops.isAlive(file)) continue;
      let next = safeReplaceWithProtection(ops.readText(file), commonReplacements, { replaceAuthor });
      if (path.basename(file) === 'CODEOWNERS') {
        next = next.replace(/@atengk\b/g, `@${id.gitOrg || 'maintainers'}`);
      }
      if (path.basename(file) === 'release.yml') {
        next = next.replace(/DEPLOY_TARGET:\s*admin-web-vben/g, `DEPLOY_TARGET: ${deployServiceTarget}`);
      }
      ops.writeText(file, next);
    }
  }

  // 9. 清理或归档原厂研发文档与切换 AI 治理文档
  for (const subDocs of ['adr', 'specs', 'assets']) {
    const dir = path.join(vbenDir, 'docs', subDocs);
    if (!fs.existsSync(dir)) continue;
    if (id.options.keepUpstreamDocs && subDocs !== 'assets') {
      ops.renameDir(dir, path.join(vbenDir, 'docs', 'upstream-reference', subDocs));
    } else {
      ops.deleteDir(dir);
    }
  }

  const agentsDir = path.join(vbenDir, 'docs', 'agents');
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
    } else {
      const vbenGuide = path.join(agentsDir, 'vben-and-antdv-next.md');
      if (fs.existsSync(vbenGuide)) {
        ops.writeText(vbenGuide, safeReplaceWithProtection(ops.readText(vbenGuide), commonReplacements, { replaceAuthor }));
      }
    }
  }

  ops.writeText(path.join(vbenDir, 'AGENTS.md'), renderAdminWebVbenAgentsMd(id));
  ops.writeText(path.join(vbenDir, 'README.md'), renderVbenReadme(id));
  ops.writeText(path.join(vbenDir, 'llms.txt'), renderVbenLlms(id));

  const contextPath = path.join(vbenDir, 'CONTEXT.md');
  if (fs.existsSync(contextPath)) {
    ops.writeText(contextPath, safeReplaceWithProtection(ops.readText(contextPath), commonReplacements, { replaceAuthor }));
  }
}
