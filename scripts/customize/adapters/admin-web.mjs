/**
 * 管理后台前端工程（admin-web）脱壳与品牌配置适配器（零第三方依赖）。
 *
 * @author Ateng
 * @since 2026-11-29
 */

import fs from 'node:fs';
import path from 'node:path';
import { buildExtensionRouteReplacements, pruneFrontendExtensionAssets } from '../extensions-manifest.mjs';
import {
  safeReplaceWithProtection,
  walkFiles,
} from '../fs-ops.mjs';
import {
  renderAdminWebAgentsMd,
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

function renderMonogramFaviconSvg(monogramChar, primaryColor) {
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

function renderBrandTs(id, customLogoUrl, storagePrefix) {
  const markMode = customLogoUrl ? 'custom' : 'monogram';
  const authorLine = id.options.replaceAuthor ? id.authorName : 'Ateng';
  return `/**
 * 管理后台实例品牌与浏览器存储命名空间单一真源（零 Vue/DOM 依赖，可供 Vite 构建阶段直接复用）。
 *
 * @author ${authorLine}
 * @since 2026-11-29
 */

import { version as rawPackageVersion } from '../../package.json';

function resolveBrandVersion(rawVersion: string): string {
  const trimmed = rawVersion.trim();
  if (!trimmed) {
    return 'v1.1.0';
  }
  return trimmed.startsWith('v') ? trimmed : \`v\${trimmed}\`;
}

/**
 * 品牌图形主标渲染模式。
 */
export type BrandMarkMode = 'default' | 'monogram' | 'custom';

/**
 * 实例品牌静态配置结构（构建/部署期生效）。
 */
export interface BrandConfig {
  /** 侧栏、登录面板及组合标展示的短品牌名称 */
  shortName: string;
  /** 浏览器标题与工作台提示使用的应用全称 */
  appTitle: string;
  /** HTML meta description 摘要文案 */
  metaDescription: string;
  /** 登录页左侧品牌面板主标语 */
  slogan: string;
  /** 登录页左侧品牌面板副标语 */
  subSlogan: string;
  /** 登录页底部版权/产品控制台文案 */
  footerBrandText: string;
  /** 页脚展示的应用版本号 */
  version: string;
  /** 图形主标渲染模式：default（默认三阶几何）/ monogram（首字母徽标）/ custom（自定义图标） */
  markMode: BrandMarkMode;
  /** 自定义图形 URL（markMode 为 custom 时生效） */
  customLogoUrl: string;
  /** 是否在登录页左侧展示原厂结构线稿水印 */
  showLoginWatermark: boolean;
  /** localStorage / sessionStorage 键统一命名空间前缀 */
  storagePrefix: string;
}

/**
 * 全站实例品牌单一真源。
 */
export const BRAND_CONFIG: Readonly<BrandConfig> = {
  shortName: ${JSON.stringify(id.brandShortName)},
  appTitle: ${JSON.stringify(id.appTitle)},
  metaDescription: ${JSON.stringify(id.metaDescription)},
  slogan: ${JSON.stringify(id.slogan)},
  subSlogan: ${JSON.stringify(id.subSlogan)},
  footerBrandText: ${JSON.stringify(id.footerText)},
  version: resolveBrandVersion(rawPackageVersion),
  markMode: ${JSON.stringify(markMode)},
  customLogoUrl: ${JSON.stringify(customLogoUrl)},
  showLoginWatermark: false,
  storagePrefix: ${JSON.stringify(storagePrefix)},
};

/**
 * 基于统一存储前缀生成浏览器本地/会话存储键。
 *
 * @param suffix 业务存储键后缀
 * @returns 带实例命名空间前缀的完整键名
 */
export function brandStorageKey(suffix: string): string {
  return \`\${BRAND_CONFIG.storagePrefix}-\${suffix}\`;
}

/**
 * 从品牌短名提取用于首字母几何徽标的单字符标识。
 *
 * @param shortName 品牌短名
 * @returns 大写字母/数字或首个非空字符，空值兜底 'A'
 */
export function resolveBrandMonogram(shortName: string): string {
  const trimmed = shortName.trim();
  if (!trimmed) {
    return 'A';
  }
  const first = Array.from(trimmed)[0] ?? 'A';
  return /^[a-z]$/i.test(first) ? first.toUpperCase() : first;
}

/** 主题模式本地持久化键 */
export const THEME_MODE_STORAGE_KEY = brandStorageKey('theme-mode');

/** 侧边栏折叠状态本地持久化键 */
export const SIDEBAR_COLLAPSED_STORAGE_KEY = brandStorageKey('sidebar-collapsed');

/** 多标签页显隐偏好本地持久化键 */
export const SHOW_TABS_STORAGE_KEY = brandStorageKey('show-tabs');

/** 多租户模式启用状态本地持久化键 */
export const TENANT_ENABLED_STORAGE_KEY = brandStorageKey('tenant-enabled');

/** 密码修改提醒关闭标记会话存储前缀 */
export const PASSWORD_REMINDER_DISMISS_PREFIX = \`\${brandStorageKey('pwd-reminder-dismissed')}:\`;

/** 侧边栏折叠分组列表本地持久化键 */
export const SIDEBAR_COLLAPSED_GROUPS_STORAGE_KEY = brandStorageKey('sidebar-collapsed-groups');

/** 管理端当前工作租户本地持久化键 */
export const TENANT_ID_STORAGE_KEY = brandStorageKey('tenant-id');

/** 登录页“记住登录账号”本地持久化键 */
export const LOGIN_REMEMBER_STORAGE_KEY = brandStorageKey('login-remember');

/** 管理端当前界面语言偏好本地持久化键 */
export const LOCALE_STORAGE_KEY = brandStorageKey('locale');
`;
}

function updateTokensPrimaryColors(tokensContent, id) {
  if (!id.palette) return tokensContent;
  const p = id.palette;
  let content = tokensContent;

  content = content.replace(
    /\/\* === BRAND_PRIMARY_TOKENS_START === \*\/[\s\S]*?\/\* === BRAND_PRIMARY_TOKENS_END === \*\//,
    `/* === BRAND_PRIMARY_TOKENS_START === */
  /* 品牌主色（Light：${p.light.primary}） */
  --solid-primary: ${p.light.primary};
  --solid-primary-hover: ${p.light.hover};
  --solid-primary-soft: ${p.light.soft};
  --solid-primary-border: ${p.light.border};
  /* === BRAND_PRIMARY_TOKENS_END === */`,
  );

  content = content.replace(
    /\/\* === BRAND_EL_PRIMARY_LIGHT_START === \*\/[\s\S]*?\/\* === BRAND_EL_PRIMARY_LIGHT_END === \*\//,
    `/* === BRAND_EL_PRIMARY_LIGHT_START === */
  /* Light 态 Element Plus 1~9 级主色阶 */
  --el-color-primary-light-3: ${p.light.light3};
  --el-color-primary-light-5: ${p.light.light5};
  --el-color-primary-light-7: ${p.light.light7};
  --el-color-primary-light-8: ${p.light.light8};
  /* === BRAND_EL_PRIMARY_LIGHT_END === */`,
  );

  content = content.replace(
    /\/\* === BRAND_PRIMARY_DARK_TOKENS_START === \*\/[\s\S]*?\/\* === BRAND_PRIMARY_DARK_TOKENS_END === \*\//,
    `/* === BRAND_PRIMARY_DARK_TOKENS_START === */
  /* Dark 主色：${p.dark.primary} */
  --solid-primary: ${p.dark.primary};
  --solid-primary-hover: ${p.dark.hover};
  --solid-primary-soft: ${p.dark.soft};
  --solid-primary-border: ${p.dark.border};
  /* === BRAND_PRIMARY_DARK_TOKENS_END === */`,
  );

  content = content.replace(
    /\/\* === BRAND_EL_PRIMARY_DARK_START === \*\/[\s\S]*?\/\* === BRAND_EL_PRIMARY_DARK_END === \*\//,
    `/* === BRAND_EL_PRIMARY_DARK_START === */
  /* Dark 态 Element Plus 1~9 级主色阶 */
  --el-color-primary-light-3: ${p.dark.light3};
  --el-color-primary-light-5: ${p.dark.light5};
  --el-color-primary-light-7: ${p.dark.light7};
  --el-color-primary-light-8: ${p.dark.light8};
  /* === BRAND_EL_PRIMARY_DARK_END === */`,
  );

  content = content.replace(/--solid-brand-panel-dot:\s*#[0-9a-fA-F]{6};/g, `--solid-brand-panel-dot: ${p.dark.primary};`);
  return content;
}

function renderAdminWebReadme(id) {
  return `# ${id.adminWebRepoName}

**${id.appTitle}** PC 管理后台前端工程（Vue 3.5 + Vite 6 + TypeScript Strict + \`ateng-ui\` + TailwindCSS v4 无 Preflight）。

## 品牌配置单源

- 实例品牌与浏览器存储命名空间集中配置于 [\`src/config/brand.ts\`](./src/config/brand.ts)。
- 品牌主色与明暗双态语义令牌集中定义于 [\`src/styles/tokens.css\`](./src/styles/tokens.css)。

## 本地开发与四合一验证

\`\`\`bash
cp .env.example .env.local
pnpm install
pnpm dev

# 四合一质量门禁
pnpm typecheck && pnpm lint && pnpm test && pnpm build
\`\`\`

## 规范入口

- [\`AGENTS.md\`](./AGENTS.md) · [\`CONTEXT.md\`](./CONTEXT.md) · [\`llms.txt\`](./llms.txt)
`;
}

function renderAdminWebLlms(id) {
  return `# ${id.adminWebRepoName}

> ${id.appTitle}管理后台前端工程（Vue 3.5 + Vite 6 + TypeScript Strict + \`@atengk/*\` + TailwindCSS v4 无 Preflight）。

## 核心开发约束

- **版本基线真源**：以 [\`package.json\`](./package.json) 为准。
- **实例品牌单源**：[\`src/config/brand.ts\`](./src/config/brand.ts) 统一管理短名、标题、标语、页脚、Logo 模式与 \`${id.storagePrefix}-\` 存储前缀。
- **协议与样式红线**：雪花主外键与 \`tenantId\` 一律声明为 \`string\`；TailwindCSS 禁 Preflight；严禁硬编码 Hex 色值。
- **四合一门禁**：\`pnpm typecheck && pnpm lint && pnpm test && pnpm build\`。

## 文档索引

- [前端工程规范 AGENTS.md](./AGENTS.md)
- [前端领域词汇表 CONTEXT.md](./CONTEXT.md)
- [样式与 ateng-ui 守则](./docs/agents/styling-and-ateng-ui.md)
- [跨端通信与数据契约](./docs/agents/contracts.md)
- [编码规范、架构拆解与注释准则](./docs/agents/coding-standards.md)
- [二开扩展与底座复用指南](./docs/agents/extension-guide.md)
`;
}

/**
 * 执行 admin-web 端脱壳与品牌改造。
 *
 * @param {string} adminWebDir 前端工程目录
 * @param {object} id 派生标识对象
 * @param {import('../fs-ops.mjs').OpRecorder} ops 操作记录器
 * @param {string[]} warnings 警告输出数组
 */
export function customizeAdminWeb(adminWebDir, id, ops, warnings) {
  if (!adminWebDir || !fs.existsSync(adminWebDir)) {
    return;
  }

  const isFull = id.mode === 'full';
  const replaceAuthor = Boolean(id.options.replaceAuthor);
  const storagePrefix = isFull ? id.storagePrefix : 'solid';

  // 0. full 模式下优先删除未选扩展目录、附带文件及归零共享前端依赖
  const prunedSharedAssets = Array.isArray(id.prunedSharedAssets) ? id.prunedSharedAssets : [];
  if (
    isFull &&
    ((Array.isArray(id.prunedExtensionSpecs) && id.prunedExtensionSpecs.length > 0) || prunedSharedAssets.length > 0)
  ) {
    pruneFrontendExtensionAssets(adminWebDir, id.prunedExtensionSpecs || [], 'adminWeb', ops, prunedSharedAssets);
  }

  // 1. 自定义 Logo 与 Favicon 资产处理
  let customLogoUrl = '';
  if (id.logoPath) {
    const ext = path.extname(id.logoPath).toLowerCase();
    const logoName = `brand-logo${ext}`;
    ops.copyBinary(id.logoPath, path.join(adminWebDir, 'public', logoName));
    customLogoUrl = `/${logoName}`;
  }

  let faviconHref = '/favicon.svg';
  let faviconType = 'image/svg+xml';
  if (id.faviconPath) {
    const ext = path.extname(id.faviconPath).toLowerCase();
    const favName = `favicon${ext}`;
    ops.copyBinary(id.faviconPath, path.join(adminWebDir, 'public', favName));
    faviconHref = `/${favName}`;
    if (ext === '.png') faviconType = 'image/png';
    else if (ext === '.webp') faviconType = 'image/webp';
    else if (ext === '.ico') faviconType = 'image/x-icon';
    if (ext !== '.svg') {
      ops.deleteFile(path.join(adminWebDir, 'public', 'favicon.svg'));
    }
  } else {
    ops.writeText(
      path.join(adminWebDir, 'public', 'favicon.svg'),
      renderMonogramFaviconSvg(id.monogramChar, id.primaryColor),
    );
  }

  // 2. 更新品牌单一真源 src/config/brand.ts
  const brandTsPath = path.join(adminWebDir, 'src', 'config', 'brand.ts');
  if (fs.existsSync(brandTsPath)) {
    ops.writeText(brandTsPath, renderBrandTs(id, customLogoUrl, storagePrefix));
  }

  // 3. 更新 tokens.css 主色
  const tokensPath = path.join(adminWebDir, 'src', 'styles', 'tokens.css');
  if (fs.existsSync(tokensPath)) {
    const nextTokens = updateTokensPrimaryColors(ops.readText(tokensPath), id);
    ops.writeText(tokensPath, nextTokens);
  }

  // 4. 更新 index.html（与 Vite 插件同源兜底，保证静态检查零残留）
  const indexHtmlPath = path.join(adminWebDir, 'index.html');
  if (fs.existsSync(indexHtmlPath)) {
    let html = ops.readText(indexHtmlPath);
    html = html
      .replace(/<title>[\s\S]*?<\/title>/, `<title>${escapeXml(id.appTitle)}</title>`)
      .replace(
        /<meta\s+name="description"\s+content="[^"]*"\s*\/>/,
        `<meta\n      name="description"\n      content="${escapeXml(id.metaDescription)}"\n    />`,
      )
      .replace(
        /<link\s+rel="icon"[^>]*\/>/,
        `<link rel="icon" type="${faviconType}" href="${faviconHref}" />`,
      )
      .replace(
        /localStorage\.getItem\((['"])[^'"]+\1\)/,
        `localStorage.getItem('${storagePrefix}-theme-mode')`,
      );
    ops.writeText(indexHtmlPath, html);
  }

  // 5. 更新环境变量（保留 .env.local 不触碰）
  for (const envName of ['.env.example', '.env.development', '.env.production']) {
    const envPath = path.join(adminWebDir, envName);
    if (fs.existsSync(envPath)) {
      const updated = ops.readText(envPath).replace(/^VITE_APP_TITLE=.*$/m, `VITE_APP_TITLE=${id.appTitle}`);
      ops.writeText(envPath, updated);
    }
  }
  if (fs.existsSync(path.join(adminWebDir, '.env.local'))) {
    warnings.push('已保留本地未跟踪配置 admin-web/.env.local（未修改其中的本地覆盖值）');
  }

  // 6. 更新 package.json
  const pkgPath = path.join(adminWebDir, 'package.json');
  if (fs.existsSync(pkgPath)) {
    const pkg = JSON.parse(ops.readText(pkgPath));
    if (isFull) {
      pkg.name = id.adminWebRepoName;
    }
    pkg.description = `${id.appTitle} Web 前端工程 (Vue 3.5 + Vite 6 + ateng-ui + TailwindCSS v4 无 Preflight)`;
    ops.writeText(pkgPath, `${JSON.stringify(pkg, null, 2)}\n`);
  }

  // 7. 替换前端源码与单测中的品牌/密码字面量（保留 --solid-* / .solid-* / 底座 @atengk/*）
  const testReplacements = [
    [/Ateng@2026/g, id.initPassword],
  ];
  const extRouteReplacements = isFull
    ? buildExtensionRouteReplacements(id.selectedExtensionSpecs || [], id.projectSlug)
    : [];
  if (isFull) {
    testReplacements.push(
      [/ateng-solid-admin-web/g, id.adminWebRepoName],
      [/ateng-solid-desktop/g, id.desktopRepoName || `${id.projectSlug}-desktop`],
      [/ateng-solid-server/g, id.serverRepoName],
      [/(?<![-a-zA-Z0-9_])solid-desktop(?![a-zA-Z0-9_])/g, id.desktopUrlScheme || `${id.projectSlug}-desktop`],
      ...extRouteReplacements,
      [/\bateng-solid-screen\b/g, `${id.projectSlug}-screen`],
      [/\bAteng Solid\b/g, id.brandShortName],
      [/\bateng-solid\b/g, id.brandShortName],
      [/\bSOLID_([A-Z0-9_]+)\b/g, `${id.envPrefix}_$1`],
      [/'solid:(table|split):/g, `'${id.storagePrefix}:$1:`],
    );
  }
  for (const subDir of ['src', 'tests']) {
    const targetDir = path.join(adminWebDir, subDir);
    if (!fs.existsSync(targetDir)) continue;
    for (const file of walkFiles(targetDir)) {
      if (!ops.isAlive(file)) continue;
      if (path.resolve(file) === path.resolve(brandTsPath)) continue;
      const content = ops.readText(file);
      const next = safeReplaceWithProtection(content, testReplacements, { replaceAuthor });
      ops.writeText(file, next);
    }
  }

  if (!isFull) {
    return;
  }

  // 8. full 模式：仓库元信息与双态 AI 文档切换
  const targetRepoCoord = id.gitOrg ? `${id.gitOrg}/${id.adminWebRepoName}` : `YOUR_ORG/${id.adminWebRepoName}`;
  const targetOwner = id.gitOrg || 'YOUR_ORG';
  const commonReplacements = [
    [/https:\/\/github\.com\/atengk\/ateng-solid-admin-web/g, id.gitBaseUrl ? `${id.gitBaseUrl}/${id.adminWebRepoName}` : `https://example.com/${id.adminWebRepoName}`],
    [/https:\/\/github\.com\/atengk\/ateng-solid/g, id.gitBaseUrl ? `${id.gitBaseUrl}/${id.projectSlug}` : `https://example.com/${id.projectSlug}`],
    [/ghcr\.io\/atengk\/ateng-solid-admin-web/g, `ghcr.io/${id.imageOwner}/${id.adminWebRepoName}`],
    [/registry\.cn-chengdu\.aliyuncs\.com\/atengk\/ateng-solid-admin-web/g, `registry.cn-chengdu.aliyuncs.com/${id.acrNamespace}/${id.adminWebRepoName}`],
    [/atengk\/ateng-solid-admin-web/g, targetRepoCoord],
    [/atengk\/ateng-solid/g, id.gitOrg ? `${id.gitOrg}/${id.projectSlug}` : `YOUR_ORG/${id.projectSlug}`],
    [/io\.github\.atengk\.solid/g, id.javaPackage],
    [/ateng\.solid/g, id.configPrefix],
    [/\bSOLID_([A-Z0-9_]+)\b/g, `${id.envPrefix}_$1`],
    [/ateng-solid-admin-web/g, id.adminWebRepoName],
    [/ateng-solid-desktop/g, id.desktopRepoName || `${id.projectSlug}-desktop`],
    [/ateng-solid-server/g, id.serverRepoName],
    [/(?<![-a-zA-Z0-9_])solid-desktop(?![a-zA-Z0-9_])/g, id.desktopUrlScheme || `${id.projectSlug}-desktop`],
    ...extRouteReplacements,
    [/\bAteng Solid\b/g, id.brandShortName],
    [/\bateng-solid\b/g, id.projectSlug],
    [/solid-theme-mode/g, `${id.storagePrefix}-theme-mode`],
  ];

  // deploy/docker 与 deploy/compose（保护通用基础 Nginx 镜像）
  const deployDir = path.join(adminWebDir, 'deploy');
  if (ops.isAlive(deployDir)) {
    for (const file of walkFiles(deployDir)) {
      if (!ops.isAlive(file)) continue;
      ops.writeText(file, safeReplaceWithProtection(ops.readText(file), commonReplacements, { replaceAuthor }));
    }
  }

  // .cliff.toml / SECURITY.md / CONTRIBUTING.md
  const cliffPath = path.join(adminWebDir, '.cliff.toml');
  if (fs.existsSync(cliffPath)) {
    let cliff = ops.readText(cliffPath);
    cliff = cliff
      .replace(/^owner\s*=\s*"atengk"/m, `owner = "${targetOwner}"`)
      .replace(/^repo\s*=\s*"ateng-solid-admin-web"/m, `repo = "${id.adminWebRepoName}"`);
    cliff = safeReplaceWithProtection(cliff, commonReplacements, { replaceAuthor });
    ops.writeText(cliffPath, cliff);
  }

  for (const metaDoc of ['SECURITY.md', 'CONTRIBUTING.md']) {
    const metaPath = path.join(adminWebDir, metaDoc);
    if (fs.existsSync(metaPath)) {
      ops.writeText(metaPath, safeReplaceWithProtection(ops.readText(metaPath), commonReplacements, { replaceAuthor }));
    }
  }

  // .github（仅 polyrepo / single 保留子仓独立 .github；monorepo 由 root 适配器清理）
  const ghDir = path.join(adminWebDir, '.github');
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

  // 清理或归档原厂研发过程 docs/adr & docs/specs
  for (const subDocs of ['adr', 'specs']) {
    const dir = path.join(adminWebDir, 'docs', subDocs);
    if (!fs.existsSync(dir)) continue;
    if (id.options.keepUpstreamDocs) {
      ops.renameDir(dir, path.join(adminWebDir, 'docs', 'upstream-reference', subDocs));
    } else {
      ops.deleteDir(dir);
    }
  }

  // AI 治理文档切换
  const agentsDir = path.join(adminWebDir, 'docs', 'agents');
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
      const styleGuide = path.join(agentsDir, 'styling-and-ateng-ui.md');
      if (fs.existsSync(styleGuide)) {
        const next = safeReplaceWithProtection(ops.readText(styleGuide), commonReplacements, { replaceAuthor });
        ops.writeText(styleGuide, next);
      }
    }
  }

  ops.writeText(path.join(adminWebDir, 'AGENTS.md'), renderAdminWebAgentsMd(id));
  ops.writeText(path.join(adminWebDir, 'README.md'), renderAdminWebReadme(id));
  ops.writeText(path.join(adminWebDir, 'llms.txt'), renderAdminWebLlms(id));

  const contextPath = path.join(adminWebDir, 'CONTEXT.md');
  if (fs.existsSync(contextPath)) {
    const nextCtx = safeReplaceWithProtection(ops.readText(contextPath), commonReplacements, { replaceAuthor });
    ops.writeText(contextPath, nextCtx);
  }
}
