/**
 * 移动端小程序与 H5 消费端工程（ateng-solid-mp）脱壳、单裁商城与品牌配置适配器（零第三方依赖）。
 *
 * 严格保护 LICENSE / NOTICE 法律声明与 --solid-mp-* CSS 变量前缀，
 * 并将微信 AppID（mpAppId）仅写入受 .gitignore 忽略的本地 .env.local。
 *
 * @author Ateng
 * @since 2026-12-25
 */

import fs from 'node:fs';
import path from 'node:path';
import { pruneFrontendExtensionAssets } from '../extensions-manifest.mjs';
import { safeReplaceWithProtection, walkFiles } from '../fs-ops.mjs';
import {
  renderExtensionGuideMd,
  renderIssueTrackerMd,
  renderMpAgentsMd,
} from '../templates/downstream-docs.mjs';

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

/**
 * 渲染无 `<rect>` 的首字母几何徽标 SVG（自带暗色系统配色媒体查询）。
 */
function renderMonogramFaviconSvg(monogramChar, lightPrimary, darkPrimary) {
  const safeChar = escapeXml(monogramChar);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32" fill="none">
  <style>
    .brand-fav-bg {
      fill: ${lightPrimary};
    }
    @media (prefers-color-scheme: dark) {
      .brand-fav-bg {
        fill: ${darkPrimary};
      }
    }
  </style>
  <path class="brand-fav-bg" d="M7 0H25A7 7 0 0 1 32 7V25A7 7 0 0 1 25 32H7A7 7 0 0 1 0 25V7A7 7 0 0 1 7 0Z" />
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

function renderMpReadme(id) {
  const scopeNote = id.keepMallInMp
    ? '游客浏览、无感门店归属、会员认证与精简示范商城交易闭环'
    : '游客浏览、无感门店归属与纯会员认证/个人中心门户（已裁剪商城扩展）';
  return `# ${id.mpRepoName}

**${id.mpAppTitle}** 移动端小程序与 H5 消费端工程（UniApp Vue 3 + TypeScript Strict + \`@wot-ui/ui\` v2 + UnoCSS + Pinia，支持微信小程序与 H5）。

> 承载${scopeNote}。本仓运行于非 DOM 小程序生态，严禁引入 \`@atengk/*\` 或 \`APP-PLUS\` 条件编译。

## 品牌与本地配置

- 实例品牌、存储键前缀（\`${id.mpStoragePrefix}-\`）与主色令牌单一真源：[\`src/config/brand.ts\`](./src/config/brand.ts)。
- 微信 AppID 与本机代理配置仅写入被 \`.gitignore\` 忽略的 \`.env.local\`（参考 [\`.env.example\`](./.env.example)），严禁提交真实 AppID 或凭据至版本库。

## 本地开发与五步质量门禁

\`\`\`bash
cp .env.example .env.local
pnpm install
pnpm dev:h5

# 推送前五步质量门禁（含主包体积守卫 < 1.8MB）
pnpm typecheck && pnpm lint && pnpm test && pnpm build:h5 && pnpm build:mp-weixin && pnpm check:size
\`\`\`

## 规范入口

- [\`AGENTS.md\`](./AGENTS.md) · [\`CONTEXT.md\`](./CONTEXT.md) · [\`llms.txt\`](./llms.txt)
`;
}

function renderMpLlms(id) {
  const mallTip = id.keepMallInMp
    ? '已保留精简示范商城扩展（分类、购物车、商品、下单与售后分包）。'
    : '已单裁商城扩展，保留纯会员壳形态（首页与个人中心双栏底栏）。';
  return `# ${id.mpRepoName}

> ${id.mpAppTitle} 移动端小程序与 H5 消费端工程（UniApp Vue 3 + TypeScript Strict + \`@wot-ui/ui\` v2 + UnoCSS）。

## 核心约束

- **版本真源**：以 [\`package.json\`](./package.json) 为准。
- **生态隔离**：严禁引入 \`@atengk/*\`、\`APP-PLUS\` 或 \`v-html\`；条件编译仅收敛在 [\`src/utils/platform.ts\`](./src/utils/platform.ts)。
- **品牌单一真源**：[\`src/config/brand.ts\`](./src/config/brand.ts)（存储前缀 \`${id.mpStoragePrefix}-\`）。
- **扩展形态**：${mallTip}
- **五步质量门禁**：\`pnpm typecheck && pnpm lint && pnpm test && pnpm build:h5 && pnpm build:mp-weixin && pnpm check:size\`。

## 文档索引

- [小程序工程规范 AGENTS.md](./AGENTS.md)
- [领域上下文词汇表 CONTEXT.md](./CONTEXT.md)
- [跨端通信与数据契约](./docs/agents/contracts.md)
- [编码规范、架构拆解与注释准则](./docs/agents/coding-standards.md)
- [二开扩展与底座复用指南](./docs/agents/extension-guide.md)
`;
}

function renderMpContextMd(id) {
  const scopeDesc = id.keepMallInMp
    ? '承载游客浏览、无感门店归属、会员认证与精简示范商城交易闭环。'
    : '承载游客浏览、无感门店归属与纯会员认证/个人中心体验（商城扩展已裁剪）。';
  const mallGlossary = id.keepMallInMp
    ? `
**直购结算 (Direct Buy)**:
从商品详情页跳过购物车、直接携带指定规格与数量发起的结算下单路径，不影响购物车内已有商品。
_Avoid_: 快捷支付、免密下单

**购物车结算 (Cart Checkout)**:
基于购物车中当前已勾选且有效商品发起的结算下单路径，成单时同步移除对应已结算商品。
_Avoid_: 合并下单、批量采购单

**结构化详情块 (Detail Block)**:
由纯文字段落与图片引用组成的有序商品详情内容，拒绝嵌合网页富文本以确保移动端原生排版与内容安全。
_Avoid_: HTML 富文本、网页正文

**整单售后 (Whole-Order After-Sale)**:
以整笔订单为粒度的退款或退货退款申请（涵盖仅退款与退货退款两类），同一订单在同一时刻至多存在一条处理中售后单。
_Avoid_: 部分退款、换货工单
`
    : '';
  return `# ${id.mpRepoName} 领域上下文词汇表

\`${id.mpRepoName}\` 是面向外部消费者的移动端小程序与 H5 消费端上下文，${scopeDesc}

## Language

**会员 (Member)**:
面向外部消费端的租户内独立消费者档案，与内部管理端操作员账号彻底物理隔离。
_Avoid_: 用户、客户、后台账号

**游客态 (Guest Mode)**:
尚未建立会员登录态的浏览身份，允许访问公开页面，触及受保护操作时引导登录并原路返回。
_Avoid_: 未认证态、匿名账号

**启动引导配置 (Boot Config)**:
应用进入或切换门店时拉取的公开能力清单，决定当前生效门店与可用登录方式。
_Avoid_: 初始化参数、全局字典

**门店上下文 (Store Context)**:
消费端面向最终用户展示的商家或门店归属标识；消费端全程隐藏管理后台式的租户编码输入框。
_Avoid_: 租户编码输入框、跨租户观察态

**独立小程序态 (Standalone Mode)**:
归属单一门店的专属终端应用模式，打开即锁定对应门店，不支持跨门店切换。
_Avoid_: 私有应用、专属通道

**平台聚合态 (Platform-Aggregated Mode)**:
平台方统一发布的聚合入口应用模式，允许在门店清单开放时无感切换不同启用门店，但各门店会员档案完全隔离。
_Avoid_: 全局会员池、共享会员

**单活会话切店清态 (Single-Active Store Session)**:
消费端同一时刻仅维护当前门店的一份登录态；主动切换或扫码进入其他门店时退出并清空上一门店本地登录态。
_Avoid_: 多租户并发令牌槽位、静默跨店续期
${mallGlossary}`;
}

function updateBrandTs(brandTsPath, id, customLogoUrl, storagePrefix, ops) {
  if (!ops.isAlive(brandTsPath)) return;
  const markMode = customLogoUrl ? 'custom' : 'monogram';
  const lightPrimary = (id.palette?.light?.primary || '#1d4ed8').toUpperCase();
  const lightHover = (id.palette?.light?.hover || '#1e40af').toUpperCase();
  const lightSoft = (id.palette?.light?.soft || '#eff6ff').toUpperCase();

  let content = ops.readText(brandTsPath);
  content = content
    .replace(/shortName:\s*'[^']*'/, `shortName: '${escapeSingleQuoted(id.brandShortName)}'`)
    .replace(/appTitle:\s*'[^']*'/, `appTitle: '${escapeSingleQuoted(id.mpAppTitle)}'`)
    .replace(/storagePrefix:\s*'[^']*'/, `storagePrefix: '${escapeSingleQuoted(storagePrefix)}'`)
    .replace(/markMode:\s*'[^']*'/, `markMode: '${markMode}'`)
    .replace(/customLogoUrl:\s*'[^']*'/, `customLogoUrl: '${escapeSingleQuoted(customLogoUrl)}'`);

  if (id.palette) {
    content = content
      .replace(/primary:\s*'#[0-9a-fA-F]{6}'/, `primary: '${lightPrimary}'`)
      .replace(/primaryHover:\s*'#[0-9a-fA-F]{6}'/, `primaryHover: '${lightHover}'`)
      .replace(/primarySoft:\s*'#[0-9a-fA-F]{6}'/, `primarySoft: '${lightSoft}'`);
  }
  ops.writeText(brandTsPath, content);
}

function upsertEnvLocalAppId(envLocalPath, appId, ops) {
  if (!appId) return;
  if (ops.isAlive(envLocalPath)) {
    const raw = ops.readText(envLocalPath);
    if (/^VITE_WX_APPID=/m.test(raw)) {
      const next = raw.replace(/^VITE_WX_APPID=.*$/m, `VITE_WX_APPID=${appId}`);
      ops.writeText(envLocalPath, next);
    } else {
      const sep = raw.endsWith('\n') || raw.length === 0 ? '' : '\n';
      ops.writeText(envLocalPath, `${raw}${sep}VITE_WX_APPID=${appId}\n`);
    }
    return;
  }
  ops.writeText(
    envLocalPath,
    `# 本地私有环境变量覆写（已被 .gitignore 忽略，严禁提交至版本库）\nVITE_WX_APPID=${appId}\n`,
    { isNew: true },
  );
}

/**
 * 执行移动端小程序工程（ateng-solid-mp）的脱壳、单裁商城与品牌配置改造。
 *
 * @param {string} mpDir 小程序工程根目录
 * @param {object} id 派生标识对象
 * @param {import('../fs-ops.mjs').OpRecorder} ops 操作记录器
 * @param {string[]} warnings 警告输出数组
 */
export function customizeMp(mpDir, id, ops, warnings = []) {
  if (!mpDir || !fs.existsSync(mpDir)) {
    return;
  }

  const isFull = id.mode === 'full';
  const replaceAuthor = Boolean(id.options.replaceAuthor);
  const storagePrefix = isFull ? id.mpStoragePrefix : 'solid-mp';
  const lightPrimaryLower = (id.palette?.light?.primary || '#1d4ed8').toLowerCase();
  const lightHoverLower = (id.palette?.light?.hover || '#1e40af').toLowerCase();
  const lightSoftLower = (id.palette?.light?.soft || '#eff6ff').toLowerCase();
  const lightPrimaryUpper = lightPrimaryLower.toUpperCase();
  const darkPrimaryLower = (id.palette?.dark?.primary || '#60a5fa').toLowerCase();

  // 0. full 模式下优先执行商城等扩展裁剪，并无条件清理可再生 UniApp 自动生成缓存（防残留旧品牌/旧路由）
  const prunedSharedAssets = Array.isArray(id.prunedSharedAssets) ? id.prunedSharedAssets : [];
  if (
    isFull &&
    ((Array.isArray(id.prunedExtensionSpecs) && id.prunedExtensionSpecs.length > 0) || prunedSharedAssets.length > 0)
  ) {
    pruneFrontendExtensionAssets(mpDir, id.prunedExtensionSpecs || [], 'mp', ops, prunedSharedAssets);
  }
  if (isFull) {
    for (const cacheRel of ['src/pages.json', 'src/manifest.json', 'src/types/uni-pages.d.ts']) {
      ops.deleteFile(path.join(mpDir, cacheRel));
    }
  }

  // 1. Logo 与双 favicon 资产处理
  let customLogoUrl = '';
  if (id.logoPath) {
    const ext = path.extname(id.logoPath).toLowerCase();
    const logoName = `brand-logo${ext}`;
    ops.copyBinary(id.logoPath, path.join(mpDir, 'src', 'static', logoName));
    customLogoUrl = `/static/${logoName}`;
  }

  let faviconHref = '/favicon.svg';
  let faviconType = 'image/svg+xml';
  if (id.faviconPath) {
    const ext = path.extname(id.faviconPath).toLowerCase();
    const favName = `favicon${ext}`;
    ops.copyBinary(id.faviconPath, path.join(mpDir, 'public', favName));
    ops.copyBinary(id.faviconPath, path.join(mpDir, 'src', 'static', favName));
    faviconHref = `/${favName}`;
    if (ext === '.png') faviconType = 'image/png';
    else if (ext === '.webp') faviconType = 'image/webp';
    else if (ext === '.ico') faviconType = 'image/x-icon';
    if (ext !== '.svg') {
      ops.deleteFile(path.join(mpDir, 'public', 'favicon.svg'));
      ops.deleteFile(path.join(mpDir, 'src', 'static', 'favicon.svg'));
    }
  } else {
    const svgText = renderMonogramFaviconSvg(id.monogramChar, lightPrimaryLower, darkPrimaryLower);
    ops.writeText(path.join(mpDir, 'public', 'favicon.svg'), svgText);
    ops.writeText(path.join(mpDir, 'src', 'static', 'favicon.svg'), svgText);
  }

  const indexHtmlPath = path.join(mpDir, 'index.html');
  if (ops.isAlive(indexHtmlPath)) {
    const html = ops
      .readText(indexHtmlPath)
      .replace(/<link\s+rel="icon"[^>]*\/>/, `<link rel="icon" type="${faviconType}" href="${faviconHref}" />`);
    ops.writeText(indexHtmlPath, html);
  }

  // 2. 品牌真源、样式令牌与 UniApp/Vite 配置重写
  updateBrandTs(path.join(mpDir, 'src', 'config', 'brand.ts'), id, customLogoUrl, storagePrefix, ops);

  const mainScssPath = path.join(mpDir, 'src', 'styles', 'main.scss');
  if (id.palette && ops.isAlive(mainScssPath)) {
    const nextScss = ops
      .readText(mainScssPath)
      .replace(/--solid-mp-primary:\s*#[0-9a-fA-F]{6};/, `--solid-mp-primary: ${lightPrimaryLower};`)
      .replace(/--solid-mp-primary-hover:\s*#[0-9a-fA-F]{6};/, `--solid-mp-primary-hover: ${lightHoverLower};`)
      .replace(/--solid-mp-primary-soft:\s*#[0-9a-fA-F]{6};/, `--solid-mp-primary-soft: ${lightSoftLower};`);
    ops.writeText(mainScssPath, nextScss);
  }

  const pagesConfigPath = path.join(mpDir, 'pages.config.ts');
  if (ops.isAlive(pagesConfigPath)) {
    let text = ops
      .readText(pagesConfigPath)
      .replace(/navigationBarTitleText:\s*'Ateng Solid'/, `navigationBarTitleText: '${escapeSingleQuoted(id.brandShortName)}'`);
    if (id.palette) {
      text = text.replace(/selectedColor:\s*'#[0-9a-fA-F]{6}'/, `selectedColor: '${lightPrimaryUpper}'`);
    }
    ops.writeText(pagesConfigPath, text);
  }

  const unoConfigPath = path.join(mpDir, 'uno.config.ts');
  if (id.palette && ops.isAlive(unoConfigPath)) {
    const text = ops
      .readText(unoConfigPath)
      .replace(
        /primary:\s*'var\(--wot-color-theme,\s*#[0-9a-fA-F]{6}\)'/,
        `primary: 'var(--wot-color-theme, ${lightPrimaryUpper})'`,
      );
    ops.writeText(unoConfigPath, text);
  }

  const manifestConfigPath = path.join(mpDir, 'manifest.config.ts');
  if (ops.isAlive(manifestConfigPath)) {
    let text = ops
      .readText(manifestConfigPath)
      .replaceAll("'Ateng Solid 精品商城'", `'${escapeSingleQuoted(id.mpAppTitle)}'`);
    if (isFull) {
      text = text.replaceAll(
        "'ateng-solid 官方 C 端移动端小程序与 H5 消费端'",
        `'${escapeSingleQuoted(id.brandShortName)} C 端移动端小程序与 H5 消费端'`,
      );
    }
    ops.writeText(manifestConfigPath, text);
  }

  const viteConfigPath = path.join(mpDir, 'vite.config.ts');
  if (ops.isAlive(viteConfigPath)) {
    const text = ops
      .readText(viteConfigPath)
      .replaceAll("'Ateng Solid 精品商城'", `'${escapeSingleQuoted(id.mpAppTitle)}'`);
    ops.writeText(viteConfigPath, text);
  }

  const ensureBasePath = path.join(mpDir, 'scripts', 'ensure-base-files.mjs');
  if (ops.isAlive(ensureBasePath)) {
    const text = ops
      .readText(ensureBasePath)
      .replace(/navigationBarTitleText:\s*'Ateng Solid'/, `navigationBarTitleText: '${escapeSingleQuoted(id.brandShortName)}'`);
    ops.writeText(ensureBasePath, text);
  }

  // 受跟踪 .env* 严禁写入真实 mpAppId，仅更新标题与注释
  for (const envName of ['.env.example', '.env.development', '.env.production']) {
    const envPath = path.join(mpDir, envName);
    if (!ops.isAlive(envPath)) continue;
    let nextEnv = ops.readText(envPath).replace(/^VITE_APP_TITLE=.*$/m, `VITE_APP_TITLE=${id.mpAppTitle}`);
    if (isFull && envName === '.env.example') {
      nextEnv = nextEnv.replace(/ateng-solid-mp/g, id.mpRepoName);
    }
    ops.writeText(envPath, nextEnv);
  }

  // --mp-appid 仅落盘至被 .gitignore 忽略的 .env.local
  const envLocalPath = path.join(mpDir, '.env.local');
  if (id.mpAppId) {
    upsertEnvLocalAppId(envLocalPath, id.mpAppId, ops);
  } else if (fs.existsSync(envLocalPath)) {
    warnings.push('已保留本地未跟踪配置 mp/.env.local（未修改其中的本地覆盖值）');
  }

  const pkgPath = path.join(mpDir, 'package.json');
  if (ops.isAlive(pkgPath)) {
    const pkg = JSON.parse(ops.readText(pkgPath));
    if (isFull) {
      pkg.name = id.mpRepoName;
    }
    pkg.description = `${id.mpAppTitle} 移动端小程序与 H5 消费端 (UniApp Vue 3 + TypeScript Strict + Wot UI v2 + UnoCSS)`;
    ops.writeText(pkgPath, `${JSON.stringify(pkg, null, 2)}\n`);
  }

  const brandSpecPath = path.join(mpDir, '__tests__', 'brand.spec.ts');
  if (ops.isAlive(brandSpecPath)) {
    const nextSpec = ops
      .readText(brandSpecPath)
      .replace(
        /expect\(resolveBrandMonogram\('Ateng Solid'\)\)\.toBe\('A'\)/,
        `expect(resolveBrandMonogram('${escapeSingleQuoted(id.brandShortName)}')).toBe('${escapeSingleQuoted(id.monogramChar)}')`,
      );
    ops.writeText(brandSpecPath, nextSpec);
  }

  if (replaceAuthor) {
    for (const subDir of ['src', '__tests__', 'scripts', '.githooks']) {
      const targetDir = path.join(mpDir, subDir);
      if (!fs.existsSync(targetDir)) continue;
      for (const file of walkFiles(targetDir)) {
        if (!ops.isAlive(file)) continue;
        const ext = path.extname(file).toLowerCase();
        if (!['.ts', '.js', '.mjs', '.vue', '.scss', '.css'].includes(ext) && subDir !== '.githooks') {
          continue;
        }
        const raw = ops.readText(file);
        const next = raw.replace(/@author\s+Ateng\b/g, `@author ${id.authorName}`);
        ops.writeText(file, next);
      }
    }
  }

  if (!isFull) {
    return;
  }

  // 3. full 模式：仓库治理、CI 与下游文档切换（保留 LICENSE 与 NOTICE）
  const targetOwner = id.gitOrg || 'YOUR_ORG';
  const targetRepoCoord = id.gitOrg ? `${id.gitOrg}/${id.mpRepoName}` : `YOUR_ORG/${id.mpRepoName}`;
  const commonReplacements = [
    [
      /https:\/\/github\.com\/atengk\/ateng-solid-mp/g,
      id.gitBaseUrl ? `${id.gitBaseUrl}/${id.mpRepoName}` : `https://example.com/${id.mpRepoName}`,
    ],
    [
      /https:\/\/github\.com\/atengk\/ateng-solid/g,
      id.gitBaseUrl ? `${id.gitBaseUrl}/${id.projectSlug}` : `https://example.com/${id.projectSlug}`,
    ],
    [/atengk\/ateng-solid-mp/g, targetRepoCoord],
    [/atengk\/ateng-solid/g, id.gitOrg ? `${id.gitOrg}/${id.projectSlug}` : `YOUR_ORG/${id.projectSlug}`],
    [/io\.github\.atengk\.solid/g, id.javaPackage || `com.example.${id.configPrefix}`],
    [/ateng\.solid/g, id.configPrefix],
    [/\bSOLID_([A-Z0-9_]+)\b/g, `${id.envPrefix}_$1`],
    [/ateng-solid-admin-web-vben/g, id.adminWebVbenRepoName || `${id.projectSlug}-admin-web-vben`],
    [/ateng-solid-admin-web/g, id.adminWebRepoName || `${id.projectSlug}-admin-web`],
    [/ateng-solid-server/g, id.serverRepoName || `${id.projectSlug}-server`],
    [/ateng-solid-bootstrap/g, `${id.projectSlug}-bootstrap`],
    [/ateng-solid-cloud/g, `${id.projectSlug}-cloud`],
    [/ateng-solid-mp/g, id.mpRepoName],
    [/Ateng Solid 精品商城/g, id.mpAppTitle],
    [/\bAteng Solid\b/g, id.brandShortName],
    [/\bateng-solid\b/g, id.projectSlug],
  ];

  const cliffPath = path.join(mpDir, '.cliff.toml');
  if (ops.isAlive(cliffPath)) {
    let cliff = ops.readText(cliffPath);
    cliff = cliff
      .replace(/^owner\s*=\s*"atengk"/m, `owner = "${targetOwner}"`)
      .replace(/^repo\s*=\s*"ateng-solid-mp"/m, `repo = "${id.mpRepoName}"`);
    cliff = safeReplaceWithProtection(cliff, commonReplacements, { replaceAuthor });
    ops.writeText(cliffPath, cliff);
  }

  for (const metaDoc of ['SECURITY.md', 'CONTRIBUTING.md', path.join('docs', 'deployment.md')]) {
    const metaPath = path.join(mpDir, metaDoc);
    if (ops.isAlive(metaPath)) {
      ops.writeText(metaPath, safeReplaceWithProtection(ops.readText(metaPath), commonReplacements, { replaceAuthor }));
    }
  }

  // .github（仅 polyrepo / single 保留子仓独立 .github；monorepo 由 root 适配器清理）
  const ghDir = path.join(mpDir, '.github');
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

  // 归档或清理原厂过程文档与原厂截图目录
  for (const subDocs of ['adr', 'specs', 'assets']) {
    const dir = path.join(mpDir, 'docs', subDocs);
    if (!fs.existsSync(dir)) continue;
    if (id.options.keepUpstreamDocs && subDocs !== 'assets') {
      ops.renameDir(dir, path.join(mpDir, 'docs', 'upstream-reference', subDocs));
    } else {
      ops.deleteDir(dir);
    }
  }
  if (!id.options.keepUpstreamDocs) {
    ops.writeText(
      path.join(mpDir, 'docs', 'adr', 'README.md'),
      `# ${id.mpRepoName} 架构决策记录索引\n\n本目录记录本仓库演进过程中的关键技术决策。\n`,
      { isNew: true },
    );
    ops.writeText(
      path.join(mpDir, 'docs', 'specs', 'README.md'),
      `# ${id.mpRepoName} 技术规格索引\n\n本目录按需沉淀移动端页面与模块实现级设计细则。\n`,
      { isNew: true },
    );
  }

  // AI 治理文档切换
  const agentsDir = path.join(mpDir, 'docs', 'agents');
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

  ops.writeText(path.join(mpDir, 'AGENTS.md'), renderMpAgentsMd(id));
  ops.writeText(path.join(mpDir, 'README.md'), renderMpReadme(id));
  ops.writeText(path.join(mpDir, 'CONTEXT.md'), renderMpContextMd(id));
  ops.writeText(path.join(mpDir, 'llms.txt'), renderMpLlms(id));
}
