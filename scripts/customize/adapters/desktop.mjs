/**
 * 跨平台桌面效率工作台工程（ateng-solid-desktop / Tauri v2 Rust + React 19）脱壳、7 扩展物理裁剪与品牌配置适配器（零第三方依赖）。
 *
 * 主流程概览：
 * 1. 步骤 0（full 扩展裁剪与双锁文件策略）：按 `extensions-manifest.mjs` 物理剥离未选桌面扩展资产与独占 npm 依赖；
 *    未全量留存 7 项扩展时移除 `all-extensions-integration.test.tsx`；full 清理过期 `Cargo.lock`，仅在依赖真实变更时清理 `pnpm-lock.yaml`。
 * 2. 步骤 1（Tauri 宿主与 Rust 四域改写）：结构化更新 `tauri.conf.json`（保护 `devUrl`/`frontendDist`/`csp`）、
 *    `Cargo.toml`、`main.rs`、`brand.rs`（保留 16 项 `solid://` 进程内事件前缀）与 Rust 环境变量前缀。
 * 3. 步骤 2（前端品牌单源、双态主色与单源 Logo/图标槽位）：以单引号形态重写 `src/core/config/brand.ts` 保持与 Vite/剪裁守卫脚本兼容，
 *    通过围栏更新 `tokens.css` 双态主色，拷贝单源 Logo 与原生图标源图，同步 `vite.config.ts`/`package.json`/`.env*`，并保护本地私有文件与 `LICENSE`。
 * 4. 步骤 3（full 仓库治理、CI 与下游 AI 文档切换）：切换下游 `AGENTS.md`/`README.md`/`CONTEXT.md`/`llms.txt` 与治理文档，支持 `--keep-upstream-docs`。
 *
 * @author Ateng
 * @since 2026-12-30
 */

import fs from 'node:fs';
import path from 'node:path';
import { escapeRegExp, pruneFrontendExtensionAssets } from '../extensions-manifest.mjs';
import { safeReplaceWithProtection, walkFiles } from '../fs-ops.mjs';
import {
  renderDesktopAgentsMd,
  renderExtensionGuideMd,
  renderIssueTrackerMd,
} from '../templates/downstream-docs.mjs';

// ==================== 常量与转义辅助 ====================

const DESKTOP_EXTENSION_IDS = [
  'desktop',
  'workspace',
  'notice',
  'workflow',
  'file',
  'document',
  'task-center',
];

function escapeSingleQuoted(str) {
  return String(str)
    .replace(/\\/g, '\\\\')
    .replace(/'/g, "\\'")
    .replace(/\r?\n/g, ' ');
}

function escapeDoubleQuoted(str) {
  return String(str)
    .replace(/\\/g, '\\\\')
    .replace(/"/g, '\\"')
    .replace(/\r?\n/g, ' ');
}

function normalizeHexUpper(hex, fallback) {
  const clean = String(hex || '').trim();
  if (/^#[0-9a-fA-F]{6}$/.test(clean)) {
    return clean.toUpperCase();
  }
  return fallback;
}

// ==================== 下游文档渲染 ====================

function renderDesktopReadme(id, retainedDesktopExtIds) {
  const extDesc =
    retainedDesktopExtIds.length === 0
      ? '纯内核常驻态（3 项常驻入口：聚焦 / 剪贴板历史 / 设置，已裁剪全部可选桌面扩展）'
      : `纯内核常驻底盘 + 已装配 ${retainedDesktopExtIds.length} 项零耦合桌面扩展（${retainedDesktopExtIds.map(e => `\`ext-${e}\``).join('、')}）`;

  return `# ${id.desktopRepoName}

**${id.desktopProductName}** 跨平台企业员工桌面效率工作台（Tauri v2 Rust 原生壳 + React 19 + \`@base-ui/react\` + Tailwind CSS v4）。

> 承载${extDesc}。本仓直连后端 \`/admin/**\` 与 \`/public/**\` 契约（Rust 托管网关，凭据零入 WebView），严禁引入 \`@atengk/*\` 或 \`radix-ui\`。

## 四域标识与品牌单一真源

- **仓库与主二进制名**：\`${id.desktopRepoName}\`
- **Tauri Bundle Identifier**：\`${id.desktopIdentifier}\`
- **Rust Library 名称**：\`${id.desktopRustLib}\`
- **自定义深度链接协议**：\`${id.desktopUrlScheme}://\`
- **本地存储与导出前缀**：\`${id.desktopStoragePrefix}\`
- **品牌单一真源**：前端 [\`src/core/config/brand.ts\`](./src/core/config/brand.ts) + Rust [\`src-tauri/src/core/brand.rs\`](./src-tauri/src/core/brand.rs) + 主色令牌 [\`src/styles/tokens.css\`](./src/styles/tokens.css)。

## 本地开发与八步离线门禁

\`\`\`bash
cp .env.example .env.local
pnpm install

# 1. 纯浏览器预览（默认端口 28003，自动代理 /admin -> 后端）
pnpm dev

# 2. 原生桌面窗口调试（需安装 Rust 工具链，Windows 需 MSVC C++ Build Tools）
pnpm tauri dev

# 3. 推送前八步全量离线门禁
pnpm typecheck && pnpm lint && pnpm test && pnpm build && pnpm check:ext-prune
cargo fmt --manifest-path src-tauri/Cargo.toml --all -- --check
cargo clippy --manifest-path src-tauri/Cargo.toml --all-targets -- -D warnings
cargo test --manifest-path src-tauri/Cargo.toml
\`\`\`

> 本地私有覆写请写入被 \`.gitignore\` 忽略的 \`.env.local\` 与 \`src-tauri/tauri.local.conf.json\`；若更新了品牌源图标，执行 \`pnpm tauri icon <source-logo>\` 重新生成多分辨率原生图标。

## 规范入口

- [\`AGENTS.md\`](./AGENTS.md) · [\`CONTEXT.md\`](./CONTEXT.md) · [\`llms.txt\`](./llms.txt)
`;
}

function renderDesktopLlms(id, retainedDesktopExtIds) {
  const extSummary =
    retainedDesktopExtIds.length === 0
      ? '纯内核零扩展常驻态（聚焦 / 剪贴板历史 / 设置）。'
      : `已保留 ${retainedDesktopExtIds.length} 项桌面扩展（${retainedDesktopExtIds.map(e => `\`ext-${e}\``).join('、')}），任意扩展间零横向耦合。`;

  return `# ${id.desktopRepoName}

> ${id.desktopProductName} 跨平台企业员工桌面效率工作台（Tauri v2 Rust + React 19 + \`@base-ui/react\` + Tailwind CSS v4）。

## 核心约束

- **版本真源**：以 [\`package.json\`](./package.json) 与 [\`src-tauri/Cargo.toml\`](./src-tauri/Cargo.toml) 为准（保持与 [\`src-tauri/tauri.conf.json\`](./src-tauri/tauri.conf.json) 三处同步）。
- **四域标识**：二进制 \`${id.desktopRepoName}\` · Identifier \`${id.desktopIdentifier}\` · Rust Lib \`${id.desktopRustLib}\` · Scheme \`${id.desktopUrlScheme}://\` · 存储前缀 \`${id.desktopStoragePrefix}\`。
- **生态隔离**：严禁引入 \`@atengk/*\`、\`radix-ui\`、\`tauri-plugin-sql\`、\`tauri-plugin-stronghold\`、\`printers\`、\`tauri-driver\`；业务层严禁绕过 \`src/bridge/\` 裸调 Tauri API。
- **扩展形态**：${extSummary}
- **八步离线门禁**：\`pnpm typecheck && pnpm lint && pnpm test && pnpm build && pnpm check:ext-prune && cargo fmt --manifest-path src-tauri/Cargo.toml --all -- --check && cargo clippy --manifest-path src-tauri/Cargo.toml --all-targets -- -D warnings && cargo test --manifest-path src-tauri/Cargo.toml\`。

## 文档索引

- [桌面端工程规范 AGENTS.md](./AGENTS.md)
- [领域上下文词汇表 CONTEXT.md](./CONTEXT.md)
- [跨端通信与数据契约](./docs/agents/contracts.md)
- [编码规范、架构拆解与注释准则](./docs/agents/coding-standards.md)
- [二开扩展与底座复用指南](./docs/agents/extension-guide.md)
`;
}

function renderDesktopContextMd(id) {
  return `# ${id.desktopRepoName}

**${id.desktopProductName}** 是面向企业内部员工的跨平台桌面效率工作台，在操作系统原生交互场景下承接多环境连接、高频效率工具与按需装配的企业协同能力。

## Language

**连接配置（Connection Profile）**:
一组命名的服务端连接上下文（环境名称、接口基址、可选配套 Web 后台地址与默认租户编码），用于区分开发、预发与生产等部署环境。
_Avoid_: 环境开关、租户切换器

**桌面终端身份（Desktop Device Identity）**:
本机持久化生成的唯一终端标识与系统环境摘要，用于在服务端隔离桌面独立长会话并与终端信任台账关联。
_Avoid_: 机器码、浏览器会话

**离线隔离库（Scoped Local Vault）**:
按服务端环境、归属租户与员工身份三维隔离的本机持久化工作区，保证切换环境或账号时零串数据并支持远程一键销毁。
_Avoid_: 本地缓存、全局数据库

**离线受控工作态（Offline Workspace Mode）**:
已持有有效本地会话但服务端暂不可达时，依托上次身份快照继续使用纯本地能力的受限运行形态，待联网后自动核验会话。
_Avoid_: 游客模式、未登录态

**纯内核常驻态（Pure-Kernel Mode）**:
后端未开启或物理裁剪全部可选桌面扩展时，工作台自动收敛为聚焦、剪贴板历史与设置三项常驻入口的纯净可运行形态。
_Avoid_: 精简版、空扩展报错态

**本机快捷锁屏（Quick PIN Lock）**:
员工自主开启的 6 位数字离线防窥锁，仅保护本机桌面界面访问，与远端账号密码及多因素认证相互独立。
_Avoid_: 账号登录密码、二次认证 MFA

**本地剪贴板历史（Local Clipboard History）**:
仅保存在当前离线隔离库内的文本、代码与图片复制记录，支持置顶与隐私暂停，严禁自动同步至云端。
_Avoid_: 云剪贴板、团队片段库

**脱敏诊断包（Redacted Diagnostic Bundle）**:
一键打包本机运行日志与环境摘要、并自动剔除令牌与口令等敏感字段的离线排障压缩包。
_Avoid_: 原始运行日志、崩溃转储

**本机原生直打（Native Spooler Printing）**:
不依赖外部第三方打印工具、直接调用操作系统打印管线并结合模板版式预设与前置打印额度审计出纸的文档打印方式。
_Avoid_: 网页打印、第三方打印插件

**桌面站内路由分发（Desktop BizUrl Dispatch）**:
将通知、审批与全局检索产出的站内安全路径按当前激活扩展自动定位至桌面对应视图、未启用时安全外跳配套 Web 后台的统一跳转机制。
_Avoid_: 任意外链跳转、跨扩展硬编码路由
`;
}

// ==================== 结构化文件改写器 ====================

/**
 * 精准改写 `src-tauri/Cargo.toml` 中 `[package]` 与 `[lib]` 段，避免误改依赖表中的同名字段。
 */
function updateCargoToml(cargoContent, id, isFull, replaceAuthor) {
  const repoUrl = id.gitBaseUrl
    ? `${id.gitBaseUrl}/${id.desktopRepoName}`
    : `https://example.com/${id.desktopRepoName}`;
  const lines = cargoContent.replace(/\r\n/g, '\n').split('\n');
  let section = '';
  for (let i = 0; i < lines.length; i += 1) {
    const trimmed = lines[i].trim();
    if (trimmed.startsWith('[') && trimmed.endsWith(']')) {
      section = trimmed;
      continue;
    }
    if (section === '[package]') {
      if (isFull && /^name\s*=\s*"[^"]*"/.test(trimmed)) {
        lines[i] = `name = "${escapeDoubleQuoted(id.desktopRepoName)}"`;
      } else if (/^description\s*=\s*"[^"]*"/.test(trimmed)) {
        lines[i] = `description = "${escapeDoubleQuoted(`${id.desktopProductName} 跨平台企业员工桌面效率工作台原生内核`)}"`;
      } else if (replaceAuthor && /^authors\s*=\s*\[[^\]]*\]/.test(trimmed)) {
        lines[i] = `authors = ["${escapeDoubleQuoted(id.authorName)}"]`;
      } else if (isFull && /^repository\s*=\s*"[^"]*"/.test(trimmed)) {
        lines[i] = `repository = "${escapeDoubleQuoted(repoUrl)}"`;
      }
    } else if (section === '[lib]') {
      if (isFull && /^name\s*=\s*"[^"]*"/.test(trimmed)) {
        lines[i] = `name = "${escapeDoubleQuoted(id.desktopRustLib)}"`;
      }
    }
  }
  return lines.join('\n');
}

/**
 * 精准改写 `src-tauri/src/core/brand.rs` 的 8 项品牌与工程标识常量，完整保留全部 `solid://` 进程内事件常量。
 */
function updateBrandRs(brandRsContent, id, isFull, storagePrefix, identifier, urlScheme, replaceAuthor) {
  const uaProduct = isFull ? `${id.classPrefix}Desktop` : 'AtengSolidDesktop';
  let content = brandRsContent
    .replace(
      /(pub const APP_SHORT_NAME:\s*&str\s*=\s*)"[^"]*";/,
      `$1"${escapeDoubleQuoted(id.brandShortName)}";`,
    )
    .replace(
      /(pub const APP_DISPLAY_NAME:\s*&str\s*=\s*)"[^"]*";/,
      `$1"${escapeDoubleQuoted(id.desktopProductName)}";`,
    )
    .replace(
      /(pub const APP_STORAGE_PREFIX:\s*&str\s*=\s*)"[^"]*";/,
      `$1"${escapeDoubleQuoted(storagePrefix)}";`,
    )
    .replace(
      /(pub const APP_USER_AGENT_PRODUCT:\s*&str\s*=\s*)"[^"]*";/,
      `$1"${escapeDoubleQuoted(uaProduct)}";`,
    )
    .replace(
      /(pub const APP_IDENTIFIER:\s*&str\s*=\s*)"[^"]*";/,
      `$1"${escapeDoubleQuoted(identifier)}";`,
    )
    .replace(
      /(pub const PREFERENCES_STORE_FILE:\s*&str\s*=\s*)"[^"]*";/,
      `$1"${escapeDoubleQuoted(`${storagePrefix}-preferences.json`)}";`,
    )
    .replace(
      /(pub const URL_SCHEME:\s*&str\s*=\s*)"[^"]*";/,
      `$1"${escapeDoubleQuoted(urlScheme)}";`,
    )
    .replace(
      /(pub const TRAY_ICON_ID:\s*&str\s*=\s*)"[^"]*";/,
      `$1"${escapeDoubleQuoted(`${storagePrefix}-tray`)}";`,
    );

  if (replaceAuthor) {
    content = content.replace(/@author\s+Ateng\b/g, `@author ${id.authorName}`);
  }
  return content;
}

/**
 * 改写 `src/core/config/brand.ts`：
 * - 字符串字面量统一使用单引号，保持与 `vite.config.ts#extractBrandHtmlDefaults` 和 `scripts/check-ext-prune.mjs` 的正则完全兼容；
 * - 传入 `--logo` 时通过静态 ES import 注入 `customLogoSrc` 并切换 `markMode: 'custom'`，未传时自动切 `markMode: 'monogram'`。
 */
function updateBrandConfigTs(brandPath, id, customLogoImport, storagePrefix, identifier, urlScheme, ops, replaceAuthor) {
  if (!ops.isAlive(brandPath)) return;
  let content = ops.readText(brandPath);

  // 1. 幂等移除既有自定义 Logo import，按需在文件头注释后注入静态 ES import
  content = content.replace(/^import customBrandLogo from ['"][^'"]+['"];\r?\n?/m, '');
  if (customLogoImport) {
    const importLine = `import customBrandLogo from '${escapeSingleQuoted(customLogoImport)}';\n\n`;
    const docBlockEnd = content.match(/^\/\*\*[\s\S]*?\*\/\r?\n+/);
    if (docBlockEnd) {
      content = `${docBlockEnd[0]}${importLine}${content.slice(docBlockEnd[0].length)}`;
    } else {
      content = `${importLine}${content}`;
    }
  }

  const markMode = customLogoImport ? 'custom' : 'monogram';
  const customLogoExpr = customLogoImport ? 'customBrandLogo' : "''";

  content = content
    .replace(/(\bshortName:\s*)'[^']*'/, `$1'${escapeSingleQuoted(id.brandShortName)}'`)
    .replace(
      /(\bappTitle:\s*(?:import\.meta\.env\.VITE_APP_TITLE\s*\|\|\s*)?)'[^']*'/,
      `$1'${escapeSingleQuoted(id.desktopProductName)}'`,
    )
    .replace(/(\bidentifier:\s*)'[^']*'/, `$1'${escapeSingleQuoted(identifier)}'`)
    .replace(/(\bstoragePrefix:\s*)'[^']*'/, `$1'${escapeSingleQuoted(storagePrefix)}'`)
    .replace(/(\burlScheme:\s*)'[^']*'/, `$1'${escapeSingleQuoted(urlScheme)}'`)
    .replace(/(\bmarkMode:\s*)'[^']*'/, `$1'${markMode}'`)
    .replace(/(\bcustomLogoSrc:\s*)(?:'[^']*'|[a-zA-Z_$][a-zA-Z0-9_$]*)/, `$1${customLogoExpr}`);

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
 * 改写 `src/styles/tokens.css` 双态主色围栏及顶部产品注释（保持 `--solid-desktop-*` CSS 变量前缀不变）。
 */
function updateTokensPrimaryColors(tokensContent, id) {
  let content = tokensContent.replace(/\bAteng Solid Desktop\b/g, id.desktopProductName);
  if (!id.palette) {
    return content;
  }
  const p = id.palette;
  content = content.replace(
    /\/\* === BRAND_PRIMARY_TOKENS_START === \*\/[\s\S]*?\/\* === BRAND_PRIMARY_TOKENS_END === \*\//,
    `/* === BRAND_PRIMARY_TOKENS_START === */
  /* 原始双态色板常量（保留给 light-dark() 与脱壳换色单点覆写） */
  --solid-desktop-primary-light: ${p.light.primary};
  --solid-desktop-primary-dark: ${p.dark.primary};
  --solid-desktop-primary-hover-light: ${p.light.hover};
  --solid-desktop-primary-hover-dark: ${p.dark.hover};
  --solid-desktop-primary-soft-light: ${p.light.soft};
  --solid-desktop-primary-soft-dark: ${p.dark.soft};
  /* === BRAND_PRIMARY_TOKENS_END === */`,
  );
  return content;
}

/**
 * 保持长环境变量名替换后的 Rust `COMPILE_TIME_UPDATER_PUBKEY` 常量行符合 `rustfmt` 100 列折行规则。
 */
function formatUpdaterPubkeyConstForRustfmt(rustContent) {
  return rustContent.replace(
    /^const COMPILE_TIME_UPDATER_PUBKEY: Option<&str> = option_env!\("([^"]+)"\);$/gm,
    (fullLine, envKey) => {
      if (fullLine.length <= 100) {
        return fullLine;
      }
      return `const COMPILE_TIME_UPDATER_PUBKEY: Option<&str> =\n    option_env!("${envKey}");`;
    },
  );
}

// ==================== 对外适配器主入口 ====================

/**
 * 执行跨平台桌面工作台工程（ateng-solid-desktop）的脱壳、扩展物理裁剪与品牌配置改造。
 *
 * @param {string} desktopDir 桌面工程根目录
 * @param {object} id 派生标识对象
 * @param {import('../fs-ops.mjs').OpRecorder} ops 操作记录器
 * @param {string[]} [warnings] 警告输出数组
 * @returns {{ pnpmLockRemoved: boolean, sourceLogoRelPath: string }} 供主调度生成后续指引的元信息
 */
export function customizeDesktop(desktopDir, id, ops, warnings = []) {
  const result = {
    pnpmLockRemoved: false,
    sourceLogoRelPath: '',
  };
  if (!desktopDir || !fs.existsSync(desktopDir)) {
    return result;
  }

  const isFull = id.mode === 'full';
  const replaceAuthor = Boolean(id.options.replaceAuthor);
  const storagePrefix = isFull ? id.desktopStoragePrefix : 'solid-desktop';
  const identifier = isFull ? id.desktopIdentifier : 'io.github.atengk.solid.desktop';
  const urlScheme = isFull ? id.desktopUrlScheme : 'solid-desktop';
  const selectedSet = new Set(id.selectedExtensions || []);
  const retainedDesktopExtIds = isFull
    ? DESKTOP_EXTENSION_IDS.filter(extId => selectedSet.has(extId))
    : [...DESKTOP_EXTENSION_IDS];

  // 0. full 模式：按扩展清册物理剥离未选桌面扩展资产、条件清理全扩展总集成测试并落地双锁文件策略
  const pkgPath = path.join(desktopDir, 'package.json');
  const pkgBeforePrune = ops.isAlive(pkgPath) ? ops.readText(pkgPath) : '';
  const prunedSharedAssets = Array.isArray(id.prunedSharedAssets) ? id.prunedSharedAssets : [];
  if (
    isFull &&
    ((Array.isArray(id.prunedExtensionSpecs) && id.prunedExtensionSpecs.length > 0) || prunedSharedAssets.length > 0)
  ) {
    pruneFrontendExtensionAssets(desktopDir, id.prunedExtensionSpecs || [], 'desktop', ops, prunedSharedAssets);
  }
  if (isFull && retainedDesktopExtIds.length < DESKTOP_EXTENSION_IDS.length) {
    // 任一桌面扩展被裁剪时删除全扩展总集成测试，防止 tsconfig.json 出现死引用报错
    ops.deleteFile(path.join(desktopDir, 'test', 'modules', 'all-extensions-integration.test.tsx'));
  }

  // 双锁文件策略：full 模式清理过期 Cargo.lock；仅在依赖真实因裁剪变更时清理 pnpm-lock.yaml；brand 模式双锁保留
  if (isFull) {
    ops.deleteFile(path.join(desktopDir, 'src-tauri', 'Cargo.lock'));
    const pkgAfterPrune = ops.isAlive(pkgPath) ? ops.readText(pkgPath) : '';
    const depsChanged = pkgBeforePrune !== pkgAfterPrune;
    const pnpmLockPath = path.join(desktopDir, 'pnpm-lock.yaml');
    if (depsChanged && ops.isAlive(pnpmLockPath)) {
      ops.deleteFile(pnpmLockPath);
      result.pnpmLockRemoved = true;
    }
  }

  // 1. Tauri 宿主配置与 Rust 四域联动改写（严格保护 devUrl、frontendDist 与 csp）
  const tauriConfPath = path.join(desktopDir, 'src-tauri', 'tauri.conf.json');
  if (ops.isAlive(tauriConfPath)) {
    const conf = JSON.parse(ops.readText(tauriConfPath));
    conf.productName = id.desktopProductName;
    if (isFull) {
      conf.identifier = id.desktopIdentifier;
      conf.mainBinaryName = id.desktopRepoName;
    }
    if (Array.isArray(conf.app?.windows)) {
      for (const win of conf.app.windows) {
        if (!win || typeof win !== 'object') continue;
        if (win.label === 'main') {
          win.title = id.desktopProductName;
        } else if (win.label === 'spotlight') {
          win.title = `${id.brandShortName} Spotlight`;
        } else if (win.label === 'tray-popover') {
          win.title = `${id.brandShortName} Tray`;
        }
      }
    }
    if (isFull && conf.plugins?.['deep-link']?.desktop) {
      conf.plugins['deep-link'].desktop.schemes = [id.desktopUrlScheme];
    }
    if (conf.plugins && typeof conf.plugins === 'object') {
      if (id.desktopUpdaterPubkey) {
        conf.plugins.updater = { ...(conf.plugins.updater || {}), pubkey: id.desktopUpdaterPubkey };
      } else if (isFull && conf.plugins.updater && typeof conf.plugins.updater === 'object') {
        // full 模式未显式传入公钥时强制清洗为 ""，防止残留上游公钥引发误验签
        conf.plugins.updater.pubkey = '';
      }
    }
    ops.writeText(tauriConfPath, `${JSON.stringify(conf, null, 2)}\n`);
  }

  const cargoTomlPath = path.join(desktopDir, 'src-tauri', 'Cargo.toml');
  if (ops.isAlive(cargoTomlPath)) {
    ops.writeText(cargoTomlPath, updateCargoToml(ops.readText(cargoTomlPath), id, isFull, replaceAuthor));
  }

  const mainRsPath = path.join(desktopDir, 'src-tauri', 'src', 'main.rs');
  if (ops.isAlive(mainRsPath)) {
    let nextMain = ops.readText(mainRsPath).replace(/\bAteng Solid Desktop\b/g, id.desktopProductName);
    if (isFull) {
      nextMain = nextMain.replaceAll('ateng_solid_desktop_lib', id.desktopRustLib);
    }
    if (replaceAuthor) {
      nextMain = nextMain.replace(/@author\s+Ateng\b/g, `@author ${id.authorName}`);
    }
    ops.writeText(mainRsPath, nextMain);
  }

  const brandRsPath = path.join(desktopDir, 'src-tauri', 'src', 'core', 'brand.rs');
  if (ops.isAlive(brandRsPath)) {
    ops.writeText(
      brandRsPath,
      updateBrandRs(ops.readText(brandRsPath), id, isFull, storagePrefix, identifier, urlScheme, replaceAuthor),
    );
  }

  const extClassSuffixes = Array.isArray(id.extensionClassSuffixes) ? id.extensionClassSuffixes : [];
  const extClassPattern =
    extClassSuffixes.length > 0
      ? new RegExp(`\\bSolid(${extClassSuffixes.map(s => escapeRegExp(s)).join('|')})\\b`, 'g')
      : null;

  const rustSrcDir = path.join(desktopDir, 'src-tauri', 'src');
  if (fs.existsSync(rustSrcDir)) {
    const absMainRs = path.resolve(mainRsPath);
    const absBrandRs = path.resolve(brandRsPath);
    const rustLibBase = id.desktopRustLib.replace(/_lib$/, '');
    const rustReplacements = [];
    if (isFull) {
      rustReplacements.push(
        [/\bSOLID_([A-Z0-9_]+)\b/g, `${id.envPrefix}_$1`],
        [/solid-desktop:\/\//g, `${id.desktopUrlScheme}://`],
        [/ateng_solid_desktop_lib\b/g, id.desktopRustLib],
        [/ateng_solid_desktop\b/g, rustLibBase],
        [/ateng-solid-desktop/g, id.desktopRepoName],
        [/\bAteng Solid Desktop\b/g, id.desktopProductName],
        [/\bAteng Solid\b/g, id.brandShortName],
        [/\bAtengSolidDesktop\b/g, `${id.classPrefix}Desktop`],
        ...(extClassPattern ? [[extClassPattern, `${id.classPrefix}$1`]] : []),
      );
    }
    if (id.initPassword !== 'Ateng@2026') {
      rustReplacements.push([/Ateng@2026/g, id.initPassword]);
    }
    for (const file of walkFiles(rustSrcDir)) {
      if (!ops.isAlive(file) || path.extname(file).toLowerCase() !== '.rs') continue;
      const absFile = path.resolve(file);
      if (absFile === absMainRs || absFile === absBrandRs) continue;
      let next = ops.readText(file);
      if (rustReplacements.length > 0) {
        next = safeReplaceWithProtection(next, rustReplacements, { replaceAuthor });
      }
      if (isFull) {
        next = formatUpdaterPubkeyConstForRustfmt(next);
        // 剥离全部扩展围栏后（如 modules/mod.rs 纯内核态）收敛末尾多余空行，确保 cargo fmt --check 恒通过
        next = next.replace(/\n{2,}$/, '\n');
      }
      if (replaceAuthor) {
        next = next.replace(/@author\s+Ateng\b/g, `@author ${id.authorName}`);
      }
      ops.writeText(file, next);
    }
  }

  // 2. 前端品牌单源、双态主色围栏、单源 Logo/图标槽位及工程配置同步
  let customLogoImport = '';
  if (id.logoPath) {
    const ext = path.extname(id.logoPath).toLowerCase();
    const logoFileName = `logo${ext}`;
    ops.copyBinary(id.logoPath, path.join(desktopDir, 'src', 'assets', 'brand', logoFileName));
    customLogoImport = `@/assets/brand/${logoFileName}`;

    // 同步预置一份原生图标源图，引导下游按需执行 `pnpm tauri icon`（遵循零位图缩放依赖红线）
    const sourceIconName = `source-logo${ext}`;
    ops.copyBinary(id.logoPath, path.join(desktopDir, 'src-tauri', 'icons', sourceIconName));
    result.sourceLogoRelPath = `src-tauri/icons/${sourceIconName}`;
  }

  const brandTsPath = path.join(desktopDir, 'src', 'core', 'config', 'brand.ts');
  updateBrandConfigTs(brandTsPath, id, customLogoImport, storagePrefix, identifier, urlScheme, ops, replaceAuthor);

  const tokensCssPath = path.join(desktopDir, 'src', 'styles', 'tokens.css');
  if (ops.isAlive(tokensCssPath)) {
    ops.writeText(tokensCssPath, updateTokensPrimaryColors(ops.readText(tokensCssPath), id));
  }

  const viteConfigPath = path.join(desktopDir, 'vite.config.ts');
  if (ops.isAlive(viteConfigPath)) {
    let nextVite = ops
      .readText(viteConfigPath)
      .replace(
        /readString\('shortName',\s*'[^']*'\)/,
        `readString('shortName', '${escapeSingleQuoted(id.brandShortName)}')`,
      )
      .replace(
        /readString\('appTitle',\s*'[^']*'\)/,
        `readString('appTitle', '${escapeSingleQuoted(id.desktopProductName)}')`,
      )
      .replace(
        /readString\('storagePrefix',\s*'[^']*'\)/,
        `readString('storagePrefix', '${escapeSingleQuoted(storagePrefix)}')`,
      );
    if (isFull) {
      nextVite = nextVite.replace(
        /name:\s*'solid-desktop-brand-html-sync'/,
        `name: '${escapeSingleQuoted(storagePrefix)}-brand-html-sync'`,
      );
    }
    if (replaceAuthor) {
      nextVite = nextVite.replace(/@author\s+Ateng\b/g, `@author ${id.authorName}`);
    }
    ops.writeText(viteConfigPath, nextVite);
  }

  if (ops.isAlive(pkgPath)) {
    const pkg = JSON.parse(ops.readText(pkgPath));
    if (isFull) {
      pkg.name = id.desktopRepoName;
      if (pkg.repository && typeof pkg.repository === 'object') {
        pkg.repository.url = id.gitBaseUrl
          ? `${id.gitBaseUrl}/${id.desktopRepoName}.git`
          : `https://example.com/${id.desktopRepoName}.git`;
      }
    }
    pkg.description = `${id.desktopProductName} 跨平台企业员工桌面效率工作台（Tauri v2 + React 19）`;
    ops.writeText(pkgPath, `${JSON.stringify(pkg, null, 2)}\n`);
  }

  for (const envName of ['.env.example', '.env.development', '.env.production']) {
    const envPath = path.join(desktopDir, envName);
    if (!ops.isAlive(envPath)) continue;
    let nextEnv = ops
      .readText(envPath)
      .replace(/^VITE_APP_TITLE=.*$/m, `VITE_APP_TITLE=${id.desktopProductName}`);
    if (isFull) {
      nextEnv = nextEnv
        .replaceAll('ateng-solid-desktop', id.desktopRepoName)
        .replace(/\bAteng Solid Desktop\b/g, id.desktopProductName)
        .replace(/\bAteng Solid\b/g, id.brandShortName)
        .replace(/\bateng-solid\b/g, id.projectSlug);
    }
    ops.writeText(envPath, nextEnv);
  }

  // 本地忽略配置保护提示（严禁触碰 .env.local、tauri.local.conf.json 与私密证书）
  for (const localRel of ['.env.local', 'src-tauri/tauri.local.conf.json']) {
    if (fs.existsSync(path.join(desktopDir, localRel))) {
      warnings.push(`已保留本地未跟踪配置 desktop/${localRel}（未修改其中的本地代理或签名覆写值）`);
    }
  }

  // 适配壳冒烟测试：脱壳后 BRAND_CONFIG.markMode 已切换为 monogram/custom，默认三阶图形用例显式传 mode="default"
  const shellSmokeTestPath = path.join(desktopDir, 'test', 'core', 'shell-smoke.test.tsx');
  if (ops.isAlive(shellSmokeTestPath)) {
    const smokeText = ops.readText(shellSmokeTestPath);
    const nextSmoke = smokeText.replace(
      /(render\(<SolidBrandMark)(\s*\/>\);[\s\S]{0,120}brand-mark-default)/,
      '$1 mode="default"$2',
    );
    ops.writeText(shellSmokeTestPath, nextSmoke);
  }

  // 批量同步前端源码与单测中的环境变量前缀/事件常量名/深链注释与可选作者署名（保留 --solid-desktop-* 与 solid://）
  const frontReplacements = [];
  if (id.initPassword !== 'Ateng@2026') {
    frontReplacements.push([/Ateng@2026/g, id.initPassword]);
  }
  if (isFull) {
    frontReplacements.push(
      [/\bSOLID_([A-Z0-9_]+)\b/g, `${id.envPrefix}_$1`],
      [/solid-desktop:\/\//g, `${id.desktopUrlScheme}://`],
      [/ateng-solid-desktop/g, id.desktopRepoName],
      [/\bAteng Solid Desktop\b/g, id.desktopProductName],
      [/\bAteng Solid\b/g, id.brandShortName],
      [/\bateng-solid\b/g, id.projectSlug],
      ...(extClassPattern ? [[extClassPattern, `${id.classPrefix}$1`]] : []),
    );
  }
  const absBrandTs = path.resolve(brandTsPath);
  const absTokensCss = path.resolve(tokensCssPath);
  for (const subDir of ['src', 'test']) {
    const targetDir = path.join(desktopDir, subDir);
    if (!fs.existsSync(targetDir)) continue;
    for (const file of walkFiles(targetDir)) {
      if (!ops.isAlive(file)) continue;
      const absFile = path.resolve(file);
      if (absFile === absBrandTs || absFile === absTokensCss) continue;
      const ext = path.extname(file).toLowerCase();
      if (!['.ts', '.tsx', '.js', '.jsx', '.mjs', '.css'].includes(ext)) continue;
      let next = ops.readText(file);
      if (frontReplacements.length > 0) {
        next = safeReplaceWithProtection(next, frontReplacements, { replaceAuthor });
      }
      if (replaceAuthor) {
        next = next.replace(/@author\s+Ateng\b/g, `@author ${id.authorName}`);
      }
      ops.writeText(file, next);
    }
  }

  if (!isFull) {
    return result;
  }

  // 3. full 模式：仓库治理配置、CI 工作流与下游 AI 文档切换（严格保护 LICENSE）
  const targetOwner = id.gitOrg || 'YOUR_ORG';
  const targetRepoCoord = id.gitOrg ? `${id.gitOrg}/${id.desktopRepoName}` : `YOUR_ORG/${id.desktopRepoName}`;
  const rustLibBase = id.desktopRustLib.replace(/_lib$/, '');
  const commonReplacements = [
    [
      /https:\/\/github\.com\/atengk\/ateng-solid-desktop/g,
      id.gitBaseUrl ? `${id.gitBaseUrl}/${id.desktopRepoName}` : `https://example.com/${id.desktopRepoName}`,
    ],
    [
      /https:\/\/github\.com\/atengk\/ateng-solid/g,
      id.gitBaseUrl ? `${id.gitBaseUrl}/${id.projectSlug}` : `https://example.com/${id.projectSlug}`,
    ],
    [/atengk\/ateng-solid-desktop/g, targetRepoCoord],
    [/atengk\/ateng-solid/g, id.gitOrg ? `${id.gitOrg}/${id.projectSlug}` : `YOUR_ORG/${id.projectSlug}`],
    [/io\.github\.atengk\.solid\.desktop/g, id.desktopIdentifier],
    [/io\.github\.atengk\.solid/g, id.javaPackage || `com.example.${id.configPrefix}`],
    [/ateng\.solid/g, id.configPrefix],
    [/\bSOLID_([A-Z0-9_]+)\b/g, `${id.envPrefix}_$1`],
    [/ateng-solid-admin-web-vben/g, id.adminWebVbenRepoName || `${id.projectSlug}-admin-web-vben`],
    [/ateng-solid-admin-web/g, id.adminWebRepoName || `${id.projectSlug}-admin-web`],
    [/ateng-solid-server/g, id.serverRepoName || `${id.projectSlug}-server`],
    [/ateng-solid-mp/g, id.mpRepoName || `${id.projectSlug}-mp`],
    [/ateng-solid-app/g, id.appRepoName || `${id.projectSlug}-app`],
    [/ateng-solid-desktop/g, id.desktopRepoName],
    [/scripts\/solid\.sh/g, `scripts/${id.artifactPrefix}.sh`],
    [/ateng_solid_desktop_lib\b/g, id.desktopRustLib],
    [/ateng_solid_desktop\b/g, rustLibBase],
    [/solid-desktop:\/\//g, `${id.desktopUrlScheme}://`],
    [/(?<![-a-zA-Z0-9_])solid[-_]desktop(?![a-zA-Z0-9_])/g, id.desktopStoragePrefix],
    [/\bAteng Solid Desktop\b/g, id.desktopProductName],
    [/\bAteng Solid\b/g, id.brandShortName],
    [/\bAtengSolidDesktop\b/g, `${id.classPrefix}Desktop`],
    [/\bateng-solid\b/g, id.projectSlug],
  ];

  const cliffPath = path.join(desktopDir, '.cliff.toml');
  if (ops.isAlive(cliffPath)) {
    let cliff = ops.readText(cliffPath);
    cliff = cliff
      .replace(/^owner\s*=\s*"atengk"/m, `owner = "${targetOwner}"`)
      .replace(/^repo\s*=\s*"ateng-solid-desktop"/m, `repo = "${id.desktopRepoName}"`);
    cliff = safeReplaceWithProtection(cliff, commonReplacements, { replaceAuthor });
    ops.writeText(cliffPath, cliff);
  }

  for (const metaRel of [
    'SECURITY.md',
    'CONTRIBUTING.md',
    'eslint.config.mjs',
    path.join('docs', 'deployment.md'),
    path.join('scripts', 'release.sh'),
    path.join('scripts', 'commit.sh'),
    path.join('scripts', 'check-ext-prune.mjs'),
    path.join('src', 'modules', 'README.md'),
  ]) {
    const metaPath = path.join(desktopDir, metaRel);
    if (ops.isAlive(metaPath)) {
      let next = safeReplaceWithProtection(ops.readText(metaPath), commonReplacements, { replaceAuthor });
      if (replaceAuthor) {
        next = next.replace(/@author\s+Ateng\b/g, `@author ${id.authorName}`);
      }
      ops.writeText(metaPath, next);
    }
  }

  const ghDir = path.join(desktopDir, '.github');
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

  // 归档或清理原厂研发过程 docs/adr & docs/specs
  for (const subDocs of ['adr', 'specs']) {
    const dir = path.join(desktopDir, 'docs', subDocs);
    if (!fs.existsSync(dir)) continue;
    if (id.options.keepUpstreamDocs) {
      ops.renameDir(dir, path.join(desktopDir, 'docs', 'upstream-reference', subDocs));
    } else {
      ops.deleteDir(dir);
    }
  }
  if (!id.options.keepUpstreamDocs) {
    ops.writeText(
      path.join(desktopDir, 'docs', 'adr', 'README.md'),
      `# ${id.desktopRepoName} 架构决策记录索引\n\n本目录记录桌面工作台演进过程中的关键技术决策。\n`,
      { isNew: true },
    );
    ops.writeText(
      path.join(desktopDir, 'docs', 'specs', 'README.md'),
      `# ${id.desktopRepoName} 技术规格索引\n\n本目录按需沉淀桌面窗口、原生命令与扩展切片设计细则。\n`,
      { isNew: true },
    );
  }

  // 下游 AI 治理文档切换
  const agentsDir = path.join(desktopDir, 'docs', 'agents');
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

  ops.writeText(path.join(desktopDir, 'AGENTS.md'), renderDesktopAgentsMd(id));
  ops.writeText(path.join(desktopDir, 'README.md'), renderDesktopReadme(id, retainedDesktopExtIds));
  ops.writeText(path.join(desktopDir, 'CONTEXT.md'), renderDesktopContextMd(id));
  ops.writeText(path.join(desktopDir, 'llms.txt'), renderDesktopLlms(id, retainedDesktopExtIds));

  return result;
}
