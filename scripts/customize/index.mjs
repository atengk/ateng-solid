#!/usr/bin/env node
/**
 * 脚手架脱壳定制统一引擎入口（支持 CLI 参数、JSON 清单、交互向导、架构形态裁剪与双红线自检）。
 *
 * @author Ateng
 * @since 2026-11-29
 */

import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline/promises';
import { fileURLToPath } from 'node:url';
import { deriveIdentity } from './derive.mjs';
import {
  OFFICIAL_EXTENSIONS,
  SHARED_FOUNDATION_ASSETS,
  normalizeExtensionsManifest,
} from './extensions-manifest.mjs';
import { applyGitAction, cleanupCustomizerTools, OpRecorder, toPosix } from './fs-ops.mjs';
import {
  captureFoundationSnapshot,
  checkGitClean,
  checkPrereleaseFoundation,
  scanResiduals,
  verifyFoundationIntegrity,
} from './guards.mjs';
import { generateExampleConfig, SCHEMA_VERSION, validateAndNormalizeInput } from './schema.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

function detectWorkspaceContext(cwd) {
  const abs = path.resolve(cwd);
  // 1. 优先判定根工作区（含 scripts/workspace.sh 或任一标准端目录）
  const srvSub = path.join(abs, 'ateng-solid-server');
  const webSub = path.join(abs, 'ateng-solid-admin-web');
  const vbenSub = path.join(abs, 'ateng-solid-admin-web-vben');
  const mpSub = path.join(abs, 'ateng-solid-mp');
  const appSub = path.join(abs, 'ateng-solid-app');
  const desktopSub = path.join(abs, 'ateng-solid-desktop');
  const portalWebSub = path.join(abs, 'ateng-solid-portal-web');
  if (
    fs.existsSync(path.join(abs, 'scripts', 'workspace.sh')) ||
    fs.existsSync(srvSub) ||
    fs.existsSync(webSub) ||
    fs.existsSync(vbenSub) ||
    fs.existsSync(mpSub) ||
    fs.existsSync(appSub) ||
    fs.existsSync(desktopSub) ||
    fs.existsSync(portalWebSub)
  ) {
    const hasWeb = fs.existsSync(webSub);
    const hasVben = fs.existsSync(vbenSub);
    const hasMp = fs.existsSync(mpSub);
    const hasApp = fs.existsSync(appSub);
    const hasDesktop = fs.existsSync(desktopSub);
    const hasPortalWeb = fs.existsSync(portalWebSub);
    return {
      mode: 'workspace',
      rootDir: abs,
      serverDir: fs.existsSync(srvSub) ? srvSub : '',
      adminWebDir: hasWeb ? webSub : '',
      adminWebVbenDir: hasVben ? vbenSub : '',
      mpDir: hasMp ? mpSub : '',
      appDir: hasApp ? appSub : '',
      desktopDir: hasDesktop ? desktopSub : '',
      portalWebDir: hasPortalWeb ? portalWebSub : '',
      hasServer: fs.existsSync(srvSub),
      hasAdminWeb: hasWeb || hasVben,
      hasMp,
      hasApp,
      hasDesktop,
      hasPortalWeb,
    };
  }

  // 2. 单仓独立服务端（支持完整仓、仅单体或仅 Cloud）
  if (
    fs.existsSync(path.join(abs, 'pom.xml')) &&
    (fs.existsSync(path.join(abs, 'ateng-solid-bootstrap')) ||
      fs.existsSync(path.join(abs, 'ateng-solid-cloud')) ||
      fs.existsSync(path.join(abs, 'ateng-solid-core-tests')))
  ) {
    return {
      mode: 'single-server',
      rootDir: abs,
      serverDir: abs,
      adminWebDir: '',
      adminWebVbenDir: '',
      mpDir: '',
      appDir: '',
      desktopDir: '',
      portalWebDir: '',
      hasServer: true,
      hasAdminWeb: false,
      hasMp: false,
      hasApp: false,
      hasDesktop: false,
      hasPortalWeb: false,
    };
  }

  // 3. 单仓独立跨平台原生 App（pubspec.yaml 含 sdk: flutter，与 pom.xml / package.json 正交）
  const pubspecPath = path.join(abs, 'pubspec.yaml');
  if (fs.existsSync(pubspecPath)) {
    let isFlutterApp = false;
    try {
      isFlutterApp = /sdk:\s*flutter/.test(fs.readFileSync(pubspecPath, 'utf8'));
    } catch {
      isFlutterApp = false;
    }
    if (isFlutterApp) {
      return {
        mode: 'single-app',
        rootDir: abs,
        serverDir: '',
        adminWebDir: '',
        adminWebVbenDir: '',
        mpDir: '',
        appDir: abs,
        desktopDir: '',
        portalWebDir: '',
        hasServer: false,
        hasAdminWeb: false,
        hasMp: false,
        hasApp: true,
        hasDesktop: false,
        hasPortalWeb: false,
      };
    }
  }

  // 4. 单仓独立跨平台桌面工作台（必须先于 single-admin-web 探测，判定 src-tauri/{tauri.conf.json,Cargo.toml} + package.json）
  const pkgPath = path.join(abs, 'package.json');
  if (
    fs.existsSync(pkgPath) &&
    fs.existsSync(path.join(abs, 'src-tauri', 'tauri.conf.json')) &&
    fs.existsSync(path.join(abs, 'src-tauri', 'Cargo.toml'))
  ) {
    return {
      mode: 'single-desktop',
      rootDir: abs,
      serverDir: '',
      adminWebDir: '',
      adminWebVbenDir: '',
      mpDir: '',
      appDir: '',
      desktopDir: abs,
      portalWebDir: '',
      hasServer: false,
      hasAdminWeb: false,
      hasMp: false,
      hasApp: false,
      hasDesktop: true,
      hasPortalWeb: false,
    };
  }

  // 5. 单仓独立移动端小程序（必须先于 single-admin-web 探测，因两者均含 package.json 与 src/config/brand.ts）
  if (fs.existsSync(pkgPath)) {
    let isUniMpPkg = false;
    try {
      const pkgText = fs.readFileSync(pkgPath, 'utf8');
      isUniMpPkg = pkgText.includes('@dcloudio/uni-mp-weixin');
    } catch {
      isUniMpPkg = false;
    }
    if (
      fs.existsSync(path.join(abs, 'manifest.config.ts')) ||
      fs.existsSync(path.join(abs, 'pages.config.ts')) ||
      isUniMpPkg
    ) {
      return {
        mode: 'single-mp',
        rootDir: abs,
        serverDir: '',
        adminWebDir: '',
        adminWebVbenDir: '',
        mpDir: abs,
        appDir: '',
        desktopDir: '',
        portalWebDir: '',
        hasServer: false,
        hasAdminWeb: false,
        hasMp: true,
        hasApp: false,
        hasDesktop: false,
        hasPortalWeb: false,
      };
    }
  }

  // 6. 单仓独立对外企业官网与多租户 CMS 内容门户（必须先于 single-admin-web 探测，正交判定 react-router 特征且不含 @atengk/vue）
  if (fs.existsSync(pkgPath)) {
    let hasReactRouterNode = false;
    let hasAtengVue = false;
    try {
      const pkgText = fs.readFileSync(pkgPath, 'utf8');
      hasReactRouterNode = pkgText.includes('@react-router/node');
      hasAtengVue = pkgText.includes('@atengk/vue');
    } catch {
      hasReactRouterNode = false;
      hasAtengVue = false;
    }
    const hasReactRouterConfig =
      fs.existsSync(path.join(abs, 'react-router.config.ts')) ||
      fs.existsSync(path.join(abs, 'react-router.config.mjs')) ||
      fs.existsSync(path.join(abs, 'react-router.config.js'));
    if ((hasReactRouterConfig || hasReactRouterNode) && !hasAtengVue) {
      return {
        mode: 'single-portal-web',
        rootDir: abs,
        serverDir: '',
        adminWebDir: '',
        adminWebVbenDir: '',
        mpDir: '',
        appDir: '',
        desktopDir: '',
        portalWebDir: abs,
        hasServer: false,
        hasAdminWeb: false,
        hasMp: false,
        hasApp: false,
        hasDesktop: false,
        hasPortalWeb: true,
      };
    }
  }

  // 7. 单仓独立自研版前端
  if (fs.existsSync(pkgPath) && fs.existsSync(path.join(abs, 'src', 'config', 'brand.ts'))) {
    return {
      mode: 'single-admin-web',
      rootDir: abs,
      serverDir: '',
      adminWebDir: abs,
      adminWebVbenDir: '',
      mpDir: '',
      appDir: '',
      desktopDir: '',
      portalWebDir: '',
      hasServer: false,
      hasAdminWeb: true,
      hasMp: false,
      hasApp: false,
      hasDesktop: false,
      hasPortalWeb: false,
    };
  }

  // 8. 单仓独立 VBen 生态版前端
  if (
    fs.existsSync(pkgPath) &&
    fs.existsSync(path.join(abs, 'apps', 'web-solid', 'src', 'preferences.ts'))
  ) {
    return {
      mode: 'single-admin-web-vben',
      rootDir: abs,
      serverDir: '',
      adminWebDir: '',
      adminWebVbenDir: abs,
      mpDir: '',
      appDir: '',
      desktopDir: '',
      portalWebDir: '',
      hasServer: false,
      hasAdminWeb: true,
      hasMp: false,
      hasApp: false,
      hasDesktop: false,
      hasPortalWeb: false,
    };
  }

  return {
    mode: 'unknown',
    rootDir: abs,
    serverDir: '',
    adminWebDir: '',
    adminWebVbenDir: '',
    mpDir: '',
    appDir: '',
    desktopDir: '',
    portalWebDir: '',
    hasServer: false,
    hasAdminWeb: false,
    hasMp: false,
    hasApp: false,
    hasDesktop: false,
    hasPortalWeb: false,
  };
}

function parseCliArgs(argv) {
  const flags = {
    dryRun: false,
    json: false,
    interactive: false,
    help: false,
  };
  const data = {};

  const flagToKey = {
    '--mode': 'mode',
    '--topology': 'topology',
    '--server-mode': 'serverMode',
    '--admin-web': 'adminWebVariant',
    '--admin-web-variant': 'adminWebVariant',
    '--mp': 'mpVariant',
    '--mp-variant': 'mpVariant',
    '--app': 'appVariant',
    '--app-variant': 'appVariant',
    '--desktop': 'desktopVariant',
    '--desktop-variant': 'desktopVariant',
    '--portal-web': 'portalWebVariant',
    '--portal-web-variant': 'portalWebVariant',
    '--extensions': 'extensions',
    '--slug': 'projectSlug',
    '--package': 'javaPackage',
    '--brand': 'brandShortName',
    '--title': 'appTitle',
    '--group-id': 'groupId',
    '--artifact-prefix': 'artifactPrefix',
    '--module-prefix': 'modulePrefix',
    '--class-prefix': 'classPrefix',
    '--config-prefix': 'configPrefix',
    '--env-prefix': 'envPrefix',
    '--redis-prefix': 'redisKeyPrefix',
    '--db-name': 'dbName',
    '--storage-prefix': 'storagePrefix',
    '--admin-web-repo-name': 'adminWebRepoName',
    '--admin-web-vben-repo-name': 'adminWebVbenRepoName',
    '--mp-repo-name': 'mpRepoName',
    '--mp-title': 'mpAppTitle',
    '--mp-appid': 'mpAppId',
    '--app-repo-name': 'appRepoName',
    '--app-dart-package': 'appDartPackage',
    '--app-title': 'appDisplayName',
    '--app-id': 'appId',
    '--app-android-id': 'appAndroidId',
    '--app-ios-bundle-id': 'appIosBundleId',
    '--app-scheme': 'appUrlScheme',
    '--desktop-repo-name': 'desktopRepoName',
    '--desktop-title': 'desktopProductName',
    '--desktop-id': 'desktopIdentifier',
    '--desktop-rust-lib': 'desktopRustLib',
    '--desktop-scheme': 'desktopUrlScheme',
    '--desktop-updater-pubkey': 'desktopUpdaterPubkey',
    '--portal-web-repo-name': 'portalWebRepoName',
    '--portal-title': 'portalSiteTitle',
    '--portal-origin': 'portalPublicOrigin',
    '--git-base-url': 'gitBaseUrl',
    '--author': 'authorName',
    '--primary-color': 'primaryColor',
    '--slogan': 'slogan',
    '--sub-slogan': 'subSlogan',
    '--footer-text': 'footerText',
    '--logo': 'logoPath',
    '--favicon': 'faviconPath',
    '--init-password': 'initPassword',
    '--super-admin-username': 'superAdminUsername',
    '--default-tenant-name': 'defaultTenantName',
    '--root-dept-name': 'rootDeptName',
    '--config': '_configFile',
    '--init-config': '_initConfigTarget',
    '--cwd': '_cwd',
  };

  const boolFlags = {
    '--reset-git': 'resetGit',
    '--replace-author': 'replaceAuthor',
    '--keep-upstream-docs': 'keepUpstreamDocs',
    '--keep-customizer': 'keepCustomizer',
    '--keep-e2e': 'keepE2e',
    '--allow-prerelease': 'allowPrerelease',
    '--verify': 'verify',
    '--force': 'force',
  };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '-h' || arg === '--help') {
      flags.help = true;
      continue;
    }
    if (arg === '--dry-run') {
      flags.dryRun = true;
      continue;
    }
    if (arg === '--json') {
      flags.json = true;
      continue;
    }
    if (arg === '-i' || arg === '--interactive') {
      flags.interactive = true;
      continue;
    }
    if (arg === '--init-config') {
      const next = argv[i + 1];
      if (next && !next.startsWith('-')) {
        flags._initConfigTarget = next;
        i += 1;
      } else {
        flags._initConfigTarget = 'customize.json';
      }
      continue;
    }

    const eqIdx = arg.indexOf('=');
    const keyPart = eqIdx !== -1 ? arg.slice(0, eqIdx) : arg;
    const inlineVal = eqIdx !== -1 ? arg.slice(eqIdx + 1) : undefined;

    if (keyPart.startsWith('--no-')) {
      const posKey = `--${keyPart.slice(5)}`;
      if (boolFlags[posKey]) {
        data[boolFlags[posKey]] = false;
        continue;
      }
    }

    if (boolFlags[keyPart]) {
      data[boolFlags[keyPart]] = inlineVal !== undefined ? inlineVal !== 'false' : true;
      continue;
    }

    if (flagToKey[keyPart]) {
      let val = inlineVal;
      if (val === undefined) {
        val = argv[i + 1];
        i += 1;
      }
      if (keyPart === '--config' || keyPart === '--init-config' || keyPart === '--cwd') {
        flags[flagToKey[keyPart]] = val;
      } else {
        data[flagToKey[keyPart]] = val;
      }
      continue;
    }

    throw new Error(`未知参数: ${arg}（运行 --help 查看完整用法）`);
  }

  return { flags, data };
}

function showHelp() {
  process.stdout.write(`用法: bash scripts/customize.sh [选项]

核心参数（其余 15+ 工程标识自动派生）:
  --slug <kebab-case>                 项目代号（如 acme-erp）
  --package <java.pkg>                Java 根包名（如 com.acme.erp，full 且保留后端时必填）
  --brand <short-name>                实例品牌短名（如 Acme ERP）
  --title <app-title>                 应用显示全称（如 星辰 ERP 管理后台）
  --topology <type>                   目标拓扑: polyrepo (默认) | monorepo | single
  --mode <mode>                       改造深度: full (默认全量脱壳) | brand (轻度换标)

架构形态裁剪（不传则非交互默认 both，交互/Skill 推荐 monolith + admin-web）:
  --server-mode <mode>                后端形态: monolith | cloud | both | none
  --admin-web <variant>               前端形态: admin-web | admin-web-vben | both | none
  --mp <variant>                      移动端小程序形态: mp | none（交互/--init-config 默认 none；开启且保留后端时需含 member 扩展）
  --app <variant>                     跨平台原生 App 形态: app | none（交互/--init-config 默认 none；开启且保留后端时需含 member 扩展）
  --desktop <variant>                 跨平台桌面工作台形态: desktop | none（交互/--init-config 默认 none；与 member/mall 无关）
  --portal-web <variant>              对外企业官网与门户形态: portal | none（交互/--init-config 默认 none；开启且保留后端时需含 portal 扩展）
  --extensions <all|none|csv>         可插拔扩展选择（非交互默认 all 兼容全留，--init-config/交互/Skill 推荐 none 极简核）
  --keep-e2e                          full 模式下保留并改造根 e2e 测试套件（默认裁剪）

输入与模式:
  --config <file.json>                读取声明式 JSON 清单（推荐 AI Agent 使用）
  --init-config [file.json]           导出样例 JSON 清单文件（默认 customize.json）
  -i, --interactive                   交互式逐项询问引导模式
  --dry-run                           演练模式：仅校验并输出变更计划，不写入磁盘
  --json                              向 stdout 输出结构化 JSON 报告

可选覆写与开关:
  --primary-color <#RRGGBB>           品牌主色（Light 自动派生 Dark 适配色阶）
  --logo <path>                       自定义 Logo 文件（svg/png/webp）；不传自动切换首字母徽标
  --favicon <path>                    自定义 Favicon（svg/png/webp/ico）；不传自动重绘 svg
  --init-password <pwd>               内置参数 sys.user.initPassword 初始密码（默认 ChangeMe@2026）
  --git-base-url <url>                Git 仓库前缀地址（如 https://github.com/acme-org）
  --author <name>                     下游二开文档约定作者名
  --admin-web-repo-name <name>        显式覆写自研版前端仓库名
  --admin-web-vben-repo-name <name>   显式覆写 VBen 版前端仓库名
  --mp-repo-name <name>               显式覆写小程序仓库名（默认 <slug>-mp）
  --mp-title <title>                  显式覆写小程序应用标题（默认随 mall 扩展派生）
  --mp-appid <wxAppId>                微信小程序 AppID（仅写入本地 .env.local，严禁进入受跟踪文件）
  --app-repo-name <name>              显式覆写原生 App 仓库名（默认 <slug>-app）
  --app-dart-package <name>           显式覆写 Dart 包名（snake_case，默认 <slug_snake>_app）
  --app-title <title>                 显式覆写原生 App 显示名称（默认随 mall 扩展派生）
  --app-id <reverse.dns>              统一双端应用 ID（2~5 段纯小写字母数字交集；无 javaPackage 时必填）
  --app-android-id <android.id>       独立覆写 Android namespace/applicationId（允许 _，禁 -）
  --app-ios-bundle-id <bundle.id>     独立覆写 iOS PRODUCT_BUNDLE_IDENTIFIER（允许 -，禁 _）
  --app-scheme <scheme>               显式覆写深链与支付回跳 URL Scheme（紧凑小写字母数字）
  --desktop-repo-name <name>          显式覆写桌面端仓库与主二进制名（默认 <slug>-desktop）
  --desktop-title <title>             显式覆写桌面端展示名与主窗标题（默认 <brand> 桌面端）
  --desktop-id <reverse.dns>          显式覆写桌面端 Tauri Reverse-DNS 标识（禁 _；无 javaPackage 时必填）
  --desktop-rust-lib <snake_case>     显式覆写桌面端 Rust Library 名称（默认 <desktop_repo>_lib）
  --desktop-scheme <scheme>           显式覆写桌面端自定义深链协议（允许单连字符，默认 <slug>-desktop）
  --desktop-updater-pubkey <pubkey>   可选覆写 Tauri Updater Ed25519 公钥（严禁传私钥；full 留空清洗为 ""）
  --portal-web-repo-name <name>       显式覆写门户仓库名（默认 <slug>-portal-web）
  --portal-title <title>              显式覆写门户站点默认标题（默认 <brand> 官网）
  --portal-origin <origin>            可选覆写门户静态公网基址（http(s):// 根地址；full 留空守住零反射 SEO）
  --reset-git                         重置为干净初始仓库（高危：会清空原 Git 提交历史）
  --replace-author                    覆盖存量源码中的 @author Ateng
  --keep-upstream-docs                将原厂 docs/{adr,specs,prototypes} 移入 docs/upstream-reference/ 保留
  --keep-customizer                   full 脱壳后保留定制脚本与引导 Skill
  --allow-prerelease                  允许对仍含 -SNAPSHOT / yalc 联调依赖的工作区执行脱壳
  --verify                            脱壳完成后自动运行后端 mvn test 与前端四合一验证
  --no-verify                         跳过收尾自动验证
  --force                             跳过工作区 Git 洁净度检查
`);
}

/**
 * 交互式引导收集定制配置清单（默认推荐极简内核 `extensions: 'none'`）。
 *
 * @param {object} seedData 预设字段种子
 * @param {object} context 工作区探测上下文
 * @param {{ input?: NodeJS.ReadableStream, output?: NodeJS.WritableStream, extensionsManifest?: import('./extensions-manifest.mjs').ExtensionSpec[] }} [ioOptions] 交互 I/O 与扩展清单覆盖项
 * @returns {Promise<object>} 归一化前的用户输入对象
 */
export async function promptInteractive(seedData, context, ioOptions = {}) {
  const manifest = normalizeExtensionsManifest(ioOptions.extensionsManifest ?? OFFICIAL_EXTENSIONS);
  const availableIds = manifest.map(spec => spec.id);
  const rl = readline.createInterface({
    input: ioOptions.input || process.stdin,
    output: ioOptions.output || process.stderr,
  });
  try {
    const ask = async (label, defVal = '') => {
      const suffix = defVal ? ` [${defVal}]` : '';
      const ans = (await rl.question(`${label}${suffix}: `)).trim();
      return ans || defVal;
    };

    const mode = await ask('1. 改造深度 (full/brand)', seedData.mode || 'full');
    const topologyDefault = context.mode.startsWith('single-') ? 'single' : seedData.topology || 'polyrepo';
    const topology = await ask('2. 目标拓扑 (polyrepo/monorepo/single)', topologyDefault);

    let serverMode = seedData.serverMode;
    let adminWebVariant = seedData.adminWebVariant;
    let mpVariant = seedData.mpVariant;
    let appVariant = seedData.appVariant;
    let desktopVariant = seedData.desktopVariant;
    let portalWebVariant = seedData.portalWebVariant;
    let mpAppTitle = seedData.mpAppTitle || seedData.overrides?.mpAppTitle || '';
    let mpAppId = seedData.mpAppId || seedData.overrides?.mpAppId || '';
    let appDisplayName = seedData.appDisplayName || seedData.overrides?.appDisplayName || '';
    let appId = seedData.appId || seedData.overrides?.appId || '';
    let appUrlScheme = seedData.appUrlScheme || seedData.overrides?.appUrlScheme || '';
    let desktopProductName = seedData.desktopProductName || seedData.overrides?.desktopProductName || '';
    let desktopIdentifier = seedData.desktopIdentifier || seedData.overrides?.desktopIdentifier || '';
    let desktopUrlScheme = seedData.desktopUrlScheme || seedData.overrides?.desktopUrlScheme || '';
    let portalSiteTitle = seedData.portalSiteTitle || seedData.overrides?.portalSiteTitle || '';
    let portalPublicOrigin = seedData.portalPublicOrigin || seedData.overrides?.portalPublicOrigin || '';
    if (context.mode === 'workspace') {
      serverMode = await ask(
        '3. 后端架构形态 (monolith/cloud/both/none)',
        seedData.serverMode || 'monolith',
      );
      adminWebVariant = await ask(
        '4. 管理端前端方案 (admin-web/admin-web-vben/both/none)',
        seedData.adminWebVariant || 'admin-web',
      );
      mpVariant = await ask(
        '5. 移动端小程序形态 (mp/none)',
        seedData.mpVariant || 'none',
      );
      appVariant = await ask(
        '5b. 跨平台原生 App 形态 (app/none)',
        seedData.appVariant || 'none',
      );
      desktopVariant = await ask(
        '5c. 跨平台桌面工作台形态 (desktop/none)',
        seedData.desktopVariant || 'none',
      );
      portalWebVariant = await ask(
        '5d. 对外企业官网与门户形态 (portal/none)',
        seedData.portalWebVariant || 'none',
      );
    } else if (context.mode === 'single-server') {
      serverMode = await ask('3. 后端架构形态 (monolith/cloud/both)', seedData.serverMode || 'monolith');
      adminWebVariant = 'none';
      mpVariant = 'none';
      appVariant = 'none';
      desktopVariant = 'none';
      portalWebVariant = 'none';
    } else if (context.mode === 'single-admin-web') {
      serverMode = 'none';
      adminWebVariant = 'admin-web';
      mpVariant = 'none';
      appVariant = 'none';
      desktopVariant = 'none';
      portalWebVariant = 'none';
    } else if (context.mode === 'single-admin-web-vben') {
      serverMode = 'none';
      adminWebVariant = 'admin-web-vben';
      mpVariant = 'none';
      appVariant = 'none';
      desktopVariant = 'none';
      portalWebVariant = 'none';
    } else if (context.mode === 'single-mp') {
      serverMode = 'none';
      adminWebVariant = 'none';
      mpVariant = 'mp';
      appVariant = 'none';
      desktopVariant = 'none';
      portalWebVariant = 'none';
    } else if (context.mode === 'single-app') {
      serverMode = 'none';
      adminWebVariant = 'none';
      mpVariant = 'none';
      appVariant = 'app';
      desktopVariant = 'none';
      portalWebVariant = 'none';
    } else if (context.mode === 'single-desktop') {
      serverMode = 'none';
      adminWebVariant = 'none';
      mpVariant = 'none';
      appVariant = 'none';
      desktopVariant = 'desktop';
      portalWebVariant = 'none';
    } else if (context.mode === 'single-portal-web') {
      serverMode = 'none';
      adminWebVariant = 'none';
      mpVariant = 'none';
      appVariant = 'none';
      desktopVariant = 'none';
      portalWebVariant = 'portal';
    }

    const defaultExtSeed =
      Array.isArray(seedData.extensions)
        ? seedData.extensions.map(v => String(v ?? '').trim()).filter(Boolean).join(',')
        : seedData.extensions != null && String(seedData.extensions).trim() !== ''
          ? String(seedData.extensions).trim()
          : '';
    const autoDefaultExts = [];
    if (mpVariant === 'mp' || appVariant === 'app') {
      if (availableIds.includes('member')) autoDefaultExts.push('member');
      if (availableIds.includes('mall')) autoDefaultExts.push('mall');
    }
    if (portalWebVariant === 'portal' && serverMode !== 'none' && availableIds.includes('portal')) {
      autoDefaultExts.push('portal');
    }
    const defaultExt = defaultExtSeed || (autoDefaultExts.length > 0 ? autoDefaultExts.join(',') : 'none');
    const extHint =
      availableIds.length > 0
        ? `可选: ${availableIds.join('/')} / all / none，逗号分隔`
        : 'none/all，当前暂无内置扩展可跳过';
    const extensions = await ask(`6. 可插拔扩展 extensions (${extHint})`, defaultExt);

    const needServer = serverMode !== 'none';
    const projectSlug = await ask('7. 项目代号 projectSlug (kebab-case)', seedData.projectSlug || 'acme-erp');
    const javaPackage =
      mode === 'full' && needServer
        ? await ask('8. Java 根包名 javaPackage', seedData.javaPackage || 'com.acme.erp')
        : seedData.javaPackage || '';
    const brandShortName = await ask('9. 品牌短名 brandShortName', seedData.brandShortName || 'Acme ERP');
    const appTitle = await ask(
      '10. 应用全称 appTitle',
      seedData.appTitle ||
        (context.mode === 'single-mp' || context.mode === 'single-app'
          ? `${brandShortName} 商城`
          : context.mode === 'single-desktop'
            ? `${brandShortName} 桌面端`
            : context.mode === 'single-portal-web'
              ? `${brandShortName} 官网`
              : `${brandShortName} 管理后台`),
    );
    if (mpVariant === 'mp') {
      mpAppTitle = await ask('10b. 小程序标题 mpAppTitle (留空按扩展自动派生)', mpAppTitle);
      mpAppId = await ask('10c. 微信 AppID mpAppId (可选，仅写本地 .env.local)', mpAppId);
    }
    if (appVariant === 'app') {
      appDisplayName = await ask('10d. 原生 App 名称 appDisplayName (留空按扩展自动派生)', appDisplayName);
      appId = await ask(
        `10e. 原生 App 双端统一应用 ID appId (${mode === 'full' && !javaPackage ? '无 javaPackage 必填' : '留空从 javaPackage 派生'})`,
        appId,
      );
      appUrlScheme = await ask('10f. 原生 App URL Scheme appUrlScheme (留空按代号派生)', appUrlScheme);
    }
    if (desktopVariant === 'desktop') {
      desktopProductName = await ask('10g. 桌面端产品展示名 desktopProductName (留空默认 "<品牌短名> 桌面端")', desktopProductName);
      desktopIdentifier = await ask(
        `10h. 桌面端 Reverse-DNS 标识 desktopIdentifier (${mode === 'full' && !javaPackage ? '无 javaPackage 必填' : '留空从 javaPackage 派生'})`,
        desktopIdentifier,
      );
      desktopUrlScheme = await ask('10i. 桌面端深链协议 desktopUrlScheme (留空默认 <slug>-desktop)', desktopUrlScheme);
    }
    if (portalWebVariant === 'portal') {
      portalSiteTitle = await ask('10j. 门户站点默认标题 portalSiteTitle (留空默认 "<品牌短名> 官网")', portalSiteTitle);
      portalPublicOrigin = await ask(
        '10k. 门户静态公网基址 portalPublicOrigin (可选 http(s):// 根地址，留空守住零反射 SEO)',
        portalPublicOrigin,
      );
    }
    const primaryColor = await ask('11. 品牌主色 primaryColor (留空保持 #1d4ed8)', seedData.primaryColor || '');
    const initPassword = await ask('12. 系统初始密码 initPassword', seedData.initPassword || 'ChangeMe@2026');
    const gitBaseUrl = await ask('13. Git 仓库前缀 URL (可选)', seedData.gitBaseUrl || '');

    return {
      ...seedData,
      mode,
      topology,
      serverMode,
      adminWebVariant,
      mpVariant,
      appVariant,
      desktopVariant,
      portalWebVariant,
      extensions,
      projectSlug,
      javaPackage,
      brandShortName,
      appTitle,
      overrides: {
        ...(seedData.overrides || {}),
        ...(mpAppTitle ? { mpAppTitle } : {}),
        ...(mpAppId ? { mpAppId } : {}),
        ...(appDisplayName ? { appDisplayName } : {}),
        ...(appId ? { appId } : {}),
        ...(appUrlScheme ? { appUrlScheme } : {}),
        ...(desktopProductName ? { desktopProductName } : {}),
        ...(desktopIdentifier ? { desktopIdentifier } : {}),
        ...(desktopUrlScheme ? { desktopUrlScheme } : {}),
        ...(portalSiteTitle ? { portalSiteTitle } : {}),
        ...(portalPublicOrigin ? { portalPublicOrigin } : {}),
      },
      primaryColor,
      initPassword,
      gitBaseUrl,
    };
  } finally {
    rl.close();
  }
}

function logInfo(msg, jsonMode) {
  const out = jsonMode ? process.stderr : process.stdout;
  out.write(`[customize] ${msg}\n`);
}

function resolveFinalDirs(context, id) {
  const isFull = id.mode === 'full';
  if (context.mode !== 'workspace') {
    return {
      finalServerDir: id.keepServer ? context.serverDir : '',
      finalAdminWebDir: id.keepAdminWeb ? context.adminWebDir : '',
      finalAdminWebVbenDir: id.keepAdminWebVben ? context.adminWebVbenDir : '',
      finalMpDir: id.keepMp ? context.mpDir : '',
      finalAppDir: id.keepApp ? context.appDir : '',
      finalDesktopDir: id.keepDesktop ? context.desktopDir : '',
      finalPortalWebDir: id.keepPortalWeb ? context.portalWebDir : '',
    };
  }
  return {
    finalServerDir:
      id.keepServer && context.serverDir
        ? path.join(context.rootDir, isFull ? id.serverRepoName : 'ateng-solid-server')
        : '',
    finalAdminWebDir:
      id.keepAdminWeb && context.adminWebDir
        ? path.join(context.rootDir, isFull ? id.adminWebRepoName : 'ateng-solid-admin-web')
        : '',
    finalAdminWebVbenDir:
      id.keepAdminWebVben && context.adminWebVbenDir
        ? path.join(context.rootDir, isFull ? id.adminWebVbenRepoName : 'ateng-solid-admin-web-vben')
        : '',
    finalMpDir:
      id.keepMp && context.mpDir
        ? path.join(context.rootDir, isFull ? id.mpRepoName : 'ateng-solid-mp')
        : '',
    finalAppDir:
      id.keepApp && context.appDir
        ? path.join(context.rootDir, isFull ? id.appRepoName : 'ateng-solid-app')
        : '',
    finalDesktopDir:
      id.keepDesktop && context.desktopDir
        ? path.join(context.rootDir, isFull ? id.desktopRepoName : 'ateng-solid-desktop')
        : '',
    finalPortalWebDir:
      id.keepPortalWeb && context.portalWebDir
        ? path.join(context.rootDir, isFull ? id.portalWebRepoName : 'ateng-solid-portal-web')
        : '',
  };
}

function runVerification(context, id, ops, warnings = []) {
  const verifyReport = {
    executed: true,
    serverPassed: null,
    adminWebPassed: null,
    adminWebVbenPassed: null,
    mpPassed: null,
    appPassed: null,
    desktopPassed: null,
    desktopRustPassed: null,
    portalWebPassed: null,
    errors: [],
  };
  const {
    finalServerDir,
    finalAdminWebDir,
    finalAdminWebVbenDir,
    finalMpDir,
    finalAppDir,
    finalDesktopDir,
    finalPortalWebDir,
  } = resolveFinalDirs(context, id);

  if (finalServerDir && fs.existsSync(finalServerDir)) {
    try {
      execFileSync('mvn', ['clean', 'test', '-B', '-T', '1C', '-nsu'], {
        cwd: finalServerDir,
        stdio: 'pipe',
        shell: process.platform === 'win32',
      });
      verifyReport.serverPassed = true;
    } catch (err) {
      verifyReport.serverPassed = false;
      verifyReport.errors.push(`后端校验失败: ${err.message}`);
    }
  }

  for (const [label, dir, key] of [
    ['自研前端', finalAdminWebDir, 'adminWebPassed'],
    ['VBen 前端', finalAdminWebVbenDir, 'adminWebVbenPassed'],
    ['移动端小程序', finalMpDir, 'mpPassed'],
    ['企业官网与门户', finalPortalWebDir, 'portalWebPassed'],
  ]) {
    if (!dir || !fs.existsSync(dir)) continue;
    try {
      for (const cmd of ['typecheck', 'lint', 'test', 'build']) {
        execFileSync('pnpm', ['run', cmd], {
          cwd: dir,
          stdio: 'pipe',
          shell: process.platform === 'win32',
        });
      }
      verifyReport[key] = true;
    } catch (err) {
      verifyReport[key] = false;
      verifyReport.errors.push(`${label}校验失败 (${ops.rel(dir)}): ${err.message}`);
    }
  }

  if (finalAppDir && fs.existsSync(finalAppDir)) {
    let hasFlutter = false;
    try {
      execFileSync('flutter', ['--version'], {
        stdio: 'pipe',
        shell: process.platform === 'win32',
      });
      hasFlutter = true;
    } catch {
      hasFlutter = false;
    }
    if (!hasFlutter) {
      if (context.mode === 'single-app') {
        verifyReport.appPassed = false;
        verifyReport.errors.push('原生 App 单仓校验失败：未检测到 flutter SDK');
      } else {
        verifyReport.appPassed = null;
        warnings.push('VERIFY_APP_SKIPPED_NO_FLUTTER: 未检测到 flutter SDK，已跳过原生 App 自动校验');
      }
    } else {
      try {
        execFileSync('flutter', ['pub', 'get'], {
          cwd: finalAppDir,
          stdio: 'pipe',
          shell: process.platform === 'win32',
        });
        execFileSync('dart', ['format', '--output=none', '--set-exit-if-changed', '.'], {
          cwd: finalAppDir,
          stdio: 'pipe',
          shell: process.platform === 'win32',
        });
        execFileSync('flutter', ['analyze', '--fatal-infos'], {
          cwd: finalAppDir,
          stdio: 'pipe',
          shell: process.platform === 'win32',
        });
        execFileSync('flutter', ['test', '--exclude-tags', 'live-backend'], {
          cwd: finalAppDir,
          stdio: 'pipe',
          shell: process.platform === 'win32',
        });
        verifyReport.appPassed = true;
      } catch (err) {
        verifyReport.appPassed = false;
        verifyReport.errors.push(`原生 App 校验失败 (${ops.rel(finalAppDir)}): ${err.message}`);
      }
    }
  }

  // 桌面端双段门禁：前端 5 步全模式硬执行；Rust 3 步按全栈告警放行 / single-desktop 硬拦截分层处理
  if (finalDesktopDir && fs.existsSync(finalDesktopDir)) {
    let desktopFrontendOk = true;
    try {
      for (const cmd of ['typecheck', 'lint', 'test', 'build', 'check:ext-prune']) {
        execFileSync('pnpm', ['run', cmd], {
          cwd: finalDesktopDir,
          stdio: 'pipe',
          shell: process.platform === 'win32',
        });
      }
    } catch (err) {
      desktopFrontendOk = false;
      verifyReport.errors.push(`桌面端前端校验失败 (${ops.rel(finalDesktopDir)}): ${err.message}`);
    }

    let hasCargo = false;
    try {
      execFileSync('cargo', ['--version'], {
        stdio: 'pipe',
        shell: process.platform === 'win32',
      });
      hasCargo = true;
    } catch {
      hasCargo = false;
    }

    if (!hasCargo) {
      if (context.mode === 'single-desktop') {
        verifyReport.desktopRustPassed = false;
        verifyReport.desktopPassed = false;
        verifyReport.errors.push('桌面端单仓校验失败：未检测到 cargo / rustc 工具链，请安装 Rust (https://rustup.rs)');
      } else {
        verifyReport.desktopRustPassed = null;
        verifyReport.desktopPassed = desktopFrontendOk;
        warnings.push('VERIFY_DESKTOP_RUST_SKIPPED_NO_CARGO: 未检测到 cargo 工具链，已跳过桌面端 Rust 自动校验');
      }
    } else {
      try {
        // full 模式已清理过期 Cargo.lock，首跑不附加 --locked 以允许 Cargo 自动刷新锁文件
        execFileSync('cargo', ['fmt', '--manifest-path', 'src-tauri/Cargo.toml', '--all', '--', '--check'], {
          cwd: finalDesktopDir,
          stdio: 'pipe',
          shell: process.platform === 'win32',
        });
        execFileSync(
          'cargo',
          ['clippy', '--manifest-path', 'src-tauri/Cargo.toml', '--all-targets', '--', '-D', 'warnings'],
          {
            cwd: finalDesktopDir,
            stdio: 'pipe',
            shell: process.platform === 'win32',
          },
        );
        execFileSync('cargo', ['test', '--manifest-path', 'src-tauri/Cargo.toml'], {
          cwd: finalDesktopDir,
          stdio: 'pipe',
          shell: process.platform === 'win32',
        });
        verifyReport.desktopRustPassed = true;
        verifyReport.desktopPassed = desktopFrontendOk;
      } catch (err) {
        verifyReport.desktopRustPassed = false;
        verifyReport.desktopPassed = false;
        const rawOutput = [
          err.message || '',
          err.stderr ? String(err.stderr) : '',
          err.stdout ? String(err.stdout) : '',
        ].join('\n');
        const isWindowsMsvcMissing =
          process.platform === 'win32' && /link\.exe|msvc|linker .* not found|LNK\d{4}/i.test(rawOutput);
        if (isWindowsMsvcMissing) {
          verifyReport.errors.push(
            `桌面端 Rust 校验失败 (${ops.rel(finalDesktopDir)})：Windows 宿主缺少 MSVC C++ 链接器 (link.exe)，请安装 Visual Studio C++ Build Tools (Desktop development with C++) 后重试`,
          );
        } else {
          verifyReport.errors.push(`桌面端 Rust 校验失败 (${ops.rel(finalDesktopDir)}): ${err.message}`);
        }
      }
    }
  }

  return verifyReport;
}

function collectPruningSummary(context, id) {
  const pruned = [];
  if (id.serverMode === 'none') {
    pruned.push('后端服务 (ateng-solid-server)');
  } else if (id.serverMode === 'monolith') {
    pruned.push('微服务 Cloud 三壳与 Nacos 资产 (ateng-solid-cloud / deploy/nacos / scripts/cloud.sh)');
  } else if (id.serverMode === 'cloud') {
    pruned.push('单体打包入口与脚本 (bootstrap/src/main / scripts/server.sh)');
  }

  if (id.adminWebVariant === 'none') {
    pruned.push('全部管理后台前端 (admin-web / admin-web-vben) 与 solid-admin-ux Skill');
  } else if (id.adminWebVariant === 'admin-web') {
    pruned.push('VBen 生态版前端 (ateng-solid-admin-web-vben)');
  } else if (id.adminWebVariant === 'admin-web-vben') {
    pruned.push('自研极简版前端 (ateng-solid-admin-web) 与 solid-admin-ux Skill');
  }

  if (!id.keepMp && context.hasMp) {
    pruned.push('移动端小程序与 H5 端 (ateng-solid-mp)');
  }
  if (!id.keepApp && context.hasApp) {
    pruned.push('跨平台原生 App 端 (ateng-solid-app)');
  }
  if (!id.keepDesktop && context.hasDesktop) {
    pruned.push('跨平台桌面工作台 (ateng-solid-desktop)');
  }
  if (!id.keepPortalWeb && context.hasPortalWeb) {
    pruned.push('对外企业官网与多租户 CMS 门户 (ateng-solid-portal-web)');
  }

  if (context.mode === 'workspace') {
    if (!id.keepServer || (!id.keepAdminWeb && !id.keepAdminWebVben && !id.keepPortalWeb)) {
      pruned.push('全栈根 Compose 编排 (deploy/compose)');
    }
    if (id.mode === 'full' && !id.keepE2e) {
      pruned.push('跨端黑盒 E2E 套件 (e2e/)');
    }
  }
  return pruned;
}

/**
 * 编程式或 CLI 执行定制流程的主函数（可供自动化测试直接导入调用）。
 *
 * @param {string[]} [argv] 命令行参数数组
 * @param {{ extensionsManifest?: import('./extensions-manifest.mjs').ExtensionSpec[], interactiveIo?: { input?: NodeJS.ReadableStream, output?: NodeJS.WritableStream } }} [runtimeOptions] 运行时注入选项（供单测与扩展调试使用）
 * @returns {Promise<{ exitCode: number, report: object }>} 执行状态码与结构化报告
 */
export async function runCli(argv = process.argv.slice(2), runtimeOptions = {}) {
  const extensionsManifest = normalizeExtensionsManifest(runtimeOptions.extensionsManifest ?? OFFICIAL_EXTENSIONS);
  const { flags, data } = parseCliArgs(argv);

  if (flags.help) {
    showHelp();
    return { exitCode: 0, report: null };
  }

  const workDir = path.resolve(flags._cwd || process.cwd());

  if (flags._initConfigTarget) {
    const outPath = path.resolve(workDir, flags._initConfigTarget);
    fs.mkdirSync(path.dirname(outPath), { recursive: true });
    fs.writeFileSync(outPath, `${JSON.stringify(generateExampleConfig(), null, 2)}\n`, 'utf8');
    if (!flags.json) {
      process.stdout.write(`已生成定制清单样例: ${toPosix(outPath)}\n`);
    } else {
      process.stdout.write(`${JSON.stringify({ ok: true, configPath: toPosix(outPath) }, null, 2)}\n`);
    }
    return { exitCode: 0, report: { ok: true, configPath: toPosix(outPath) } };
  }

  const context = detectWorkspaceContext(workDir);
  if (context.mode === 'unknown') {
    throw new Error(`未在当前目录检测到有效的 ateng-solid 工作区或子仓库: ${toPosix(workDir)}`);
  }

  let mergedInput = {};
  let manifestDir = workDir;
  if (flags._configFile) {
    const configAbs = path.resolve(workDir, flags._configFile);
    if (!fs.existsSync(configAbs)) {
      throw new Error(`指定的配置文件不存在: ${configAbs}`);
    }
    manifestDir = path.dirname(configAbs);
    let parsedConfig;
    try {
      parsedConfig = JSON.parse(fs.readFileSync(configAbs, 'utf8'));
    } catch (err) {
      throw new Error(`配置文件 JSON 解析失败 (${configAbs}): ${err.message}`, { cause: err });
    }
    if (!parsedConfig || typeof parsedConfig !== 'object' || Array.isArray(parsedConfig)) {
      throw new Error(`配置文件根节点必须为 JSON 对象 (${configAbs})`);
    }
    mergedInput = parsedConfig;
  }

  const optionKeys = new Set([
    'resetGit',
    'replaceAuthor',
    'keepUpstreamDocs',
    'keepCustomizer',
    'keepE2e',
    'allowPrerelease',
    'verify',
    'force',
  ]);
  const topLevelKeys = new Set([
    'mode',
    'topology',
    'serverMode',
    'adminWebVariant',
    'mpVariant',
    'appVariant',
    'desktopVariant',
    'portalWebVariant',
    'extensions',
    'projectSlug',
    'javaPackage',
    'brandShortName',
    'appTitle',
  ]);

  // CLI 显式传参覆盖 JSON 清单字段
  for (const [k, v] of Object.entries(data)) {
    if (optionKeys.has(k)) {
      mergedInput.options = { ...(mergedInput.options || {}), [k]: v };
    } else if (topLevelKeys.has(k)) {
      mergedInput[k] = v;
    } else {
      mergedInput.overrides = { ...(mergedInput.overrides || {}), [k]: v };
    }
  }

  if (context.mode.startsWith('single-') && !mergedInput.topology) {
    mergedInput.topology = 'single';
  }

  if (flags.interactive) {
    mergedInput = await promptInteractive(mergedInput, context, {
      ...(runtimeOptions.interactiveIo || {}),
      extensionsManifest,
    });
  }

  const validation = validateAndNormalizeInput(mergedInput, {
    contextMode: context.mode,
    hasServer: context.hasServer,
    hasAdminWeb: context.hasAdminWeb,
    hasMp: context.hasMp,
    hasApp: context.hasApp,
    hasDesktop: context.hasDesktop,
    hasPortalWeb: context.hasPortalWeb,
    baseDir: manifestDir,
    extensionsManifest,
  });

  if (!validation.valid) {
    const errReport = {
      schemaVersion: SCHEMA_VERSION,
      ok: false,
      dryRun: flags.dryRun,
      errors: validation.errors,
    };
    if (flags.json) {
      process.stdout.write(`${JSON.stringify(errReport, null, 2)}\n`);
    } else {
      process.stderr.write(`[ERROR] 参数校验失败:\n- ${validation.errors.join('\n- ')}\n`);
    }
    return { exitCode: 1, report: errReport };
  }

  const config = validation.config;
  if (context.mode === 'workspace' && config.topology === 'single') {
    throw new Error('在根工作区目录下请使用 polyrepo 或 monorepo；single 仅用于独立子仓库目录');
  }

  const id = deriveIdentity(config, {
    extensionsManifest,
    sharedFoundationAssets: runtimeOptions.sharedFoundationAssets ?? SHARED_FOUNDATION_ASSETS,
  });
  const warnings = [];

  const prunedItems = collectPruningSummary(context, id);
  if (prunedItems.length > 0) {
    warnings.push(
      `STACK_PRUNING_DELETIONS: 将按选型 [${id.serverMode} + ${id.adminWebVariant} + ${id.mpVariant} + ${id.appVariant} + ${id.desktopVariant} + ${id.portalWebVariant}] 物理删除 -> ${prunedItems.join('；')}`,
    );
  }
  if (id.mpAutoPrunedWithoutMember) {
    warnings.push(
      'MP_AUTO_PRUNED_WITHOUT_MEMBER: 未显式指定 --mp 且所选扩展不含 member，已自动将 mpVariant 收敛为 none 并移除 ateng-solid-mp',
    );
  }
  if (id.appAutoPrunedWithoutMember) {
    warnings.push(
      'APP_AUTO_PRUNED_WITHOUT_MEMBER: 未显式指定 --app 且所选扩展不含 member，已自动将 appVariant 收敛为 none 并移除 ateng-solid-app',
    );
  }
  if (id.desktopAutoPrunedForLegacySchema) {
    warnings.push(
      'DESKTOP_PRUNED_FOR_LEGACY_SCHEMA: 检测到旧版清单 (schemaVersion <= 1.4) 且未显式指定 desktopVariant，已自动将 desktopVariant 收敛为 none 并移除 ateng-solid-desktop',
    );
  }
  if (id.portalWebAutoPrunedForLegacySchema) {
    warnings.push(
      'PORTAL_WEB_PRUNED_FOR_LEGACY_SCHEMA: 检测到旧版清单 (schemaVersion <= 1.5) 且未显式指定 portalWebVariant，已自动将 portalWebVariant 收敛为 none 并移除 ateng-solid-portal-web',
    );
  }
  if (id.portalWebAutoPrunedWithoutPortal) {
    warnings.push(
      'PORTAL_WEB_AUTO_PRUNED_WITHOUT_PORTAL: 未显式指定 --portal-web 且所选扩展不含 portal，已自动将 portalWebVariant 收敛为 none 并移除 ateng-solid-portal-web',
    );
  }
  if (id.mode === 'full' && id.prunedExtensionSpecs.length > 0) {
    warnings.push(
      `EXTENSION_PRUNING_DELETIONS: 将按扩展选型 [${id.extensionsSpec}] 物理删除未选扩展 -> ${id.prunedExtensionSpecs.map(s => s.id).join(', ')}`,
    );
  } else if (id.mode === 'brand' && id.extensionsExplicit && id.allExtensionSpecs.length > 0) {
    warnings.push(
      `BRAND_MODE_EXTENSIONS_PRESERVED: brand 模式保留全部扩展源码，仅按选型 [${id.extensionsSpec}] 调整非 prod 默认开关`,
    );
  }
  if (id.serverMode === 'none') {
    const serverDependentExts = id.selectedExtensionSpecs.filter(s => s.requiresServer);
    if (serverDependentExts.length > 0) {
      warnings.push(
        `EXTENSION_REQUIRES_SERVER: 所选扩展 [${serverDependentExts.map(s => s.id).join(', ')}] 声明依赖后端服务，当前 serverMode=none 已仅保留前端侧资产（需对接外部独立后端）`,
      );
    }
  }

  // 前置门禁 1：Git 洁净度（覆盖全部既有仓库目录，包括拟裁剪仓库）
  const repoDirs = [
    context.rootDir,
    context.serverDir,
    context.adminWebDir,
    context.adminWebVbenDir,
    context.mpDir,
    context.appDir,
    context.desktopDir,
    context.portalWebDir,
  ].filter(Boolean);
  const gitCheck = checkGitClean(repoDirs, id.options.force);
  if (!gitCheck.clean) {
    const dirtyReport = {
      schemaVersion: SCHEMA_VERSION,
      ok: false,
      dryRun: flags.dryRun,
      errors: ['检测到存在未提交变更，请先提交/清理工作区或传入 --force 强制继续'],
      dirtyRepos: gitCheck.dirtyRepos,
    };
    if (flags.json) {
      process.stdout.write(`${JSON.stringify(dirtyReport, null, 2)}\n`);
    } else {
      process.stderr.write(`[ERROR] 工作区存在未提交改动（传入 --force 可跳过）:\n${JSON.stringify(gitCheck.dirtyRepos, null, 2)}\n`);
    }
    return { exitCode: 2, report: dirtyReport };
  }
  if (gitCheck.bypassed) {
    warnings.push('DIRTY_WORKSPACE_BYPASSED: 已按 --force 放行含未提交改动的工作区');
  }

  // 前置门禁 2：按保留架构形态侦测上游底座未锁版 Fail-Fast
  const prereleaseCheck = checkPrereleaseFoundation(
    {
      serverDir: context.serverDir,
      adminWebDir: context.adminWebDir,
      adminWebVbenDir: context.adminWebVbenDir,
      mpDir: context.mpDir,
      appDir: context.appDir,
      desktopDir: context.desktopDir,
      portalWebDir: context.portalWebDir,
    },
    id.options.allowPrerelease,
    {
      serverMode: id.serverMode,
      adminWebVariant: id.adminWebVariant,
      mpVariant: id.mpVariant,
      appVariant: id.appVariant,
      desktopVariant: id.desktopVariant,
      portalWebVariant: id.portalWebVariant,
      prunedServerModules:
        id.mode === 'full' ? id.prunedExtensionSpecs.flatMap(spec => spec.server?.mavenModules || []) : [],
    },
  );
  if (prereleaseCheck.blocked) {
    const blockedReport = {
      schemaVersion: SCHEMA_VERSION,
      ok: false,
      dryRun: flags.dryRun,
      guardReport: {
        prereleaseBlocked: true,
        prereleaseHits: prereleaseCheck.hits,
      },
      errors: ['检测到上游底座仍处于 -SNAPSHOT / yalc 联调态；建议切换至已锁版分支再脱壳，或显式传 --allow-prerelease 放行'],
    };
    if (flags.json) {
      process.stdout.write(`${JSON.stringify(blockedReport, null, 2)}\n`);
    } else {
      process.stderr.write('[ERROR] 检测到未锁版底座联调依赖（传入 --allow-prerelease 可放行）:\n');
      for (const hit of prereleaseCheck.hits) {
        process.stderr.write(`  - ${hit.file}: ${hit.reason}\n`);
      }
    }
    return { exitCode: 3, report: blockedReport };
  }
  if (prereleaseCheck.bypassed) {
    warnings.push('PRERELEASE_FOUNDATION_ALLOWED: 当前包含 -SNAPSHOT/yalc 联调底座，已按 --allow-prerelease 放行');
  }

  if (id.options.resetGit || (id.mode === 'full' && id.topology === 'monorepo')) {
    warnings.push('DANGEROUS_GIT_RESET: 本次操作将重建干净 Git 仓库并覆盖原提交历史');
  }

  // 改造前记录拟保留端与模块的上游底座完整性快照
  const beforeSnapshot = captureFoundationSnapshot({
    serverDir: context.serverDir,
    adminWebDir: context.adminWebDir,
    adminWebVbenDir: context.adminWebVbenDir,
    mpDir: context.mpDir,
    appDir: context.appDir,
    desktopDir: context.desktopDir,
    portalWebDir: context.portalWebDir,
    keepServer: id.keepServer && Boolean(context.serverDir),
    keepCloud: id.keepCloud,
    keepAdminWeb: id.keepAdminWeb && Boolean(context.adminWebDir),
    keepAdminWebVben: id.keepAdminWebVben && Boolean(context.adminWebVbenDir),
    keepMp: id.keepMp && Boolean(context.mpDir),
    keepApp: id.keepApp && Boolean(context.appDir),
    keepDesktop: id.keepDesktop && Boolean(context.desktopDir),
    keepPortalWeb: id.keepPortalWeb && Boolean(context.portalWebDir),
    prunedExtensionSpecs: id.mode === 'full' ? id.prunedExtensionSpecs : [],
    prunedSharedAssets: id.mode === 'full' ? id.prunedSharedAssets : [],
  });

  const ops = new OpRecorder(context.rootDir, flags.dryRun);

  logInfo(
    `开始${flags.dryRun ? '演练 (dry-run)' : '执行'} [${id.mode} / ${id.topology} / ${id.serverMode} + ${id.adminWebVariant} + ${id.mpVariant} + ${id.appVariant} + ${id.desktopVariant} + ${id.portalWebVariant}] -> ${id.projectSlug}`,
    flags.json,
  );
  if (context.serverDir && id.keepServer) {
    const { customizeServer } = await import('./adapters/server.mjs');
    customizeServer(context.serverDir, id, ops, warnings);
  }
  if (context.adminWebDir && id.keepAdminWeb) {
    const { customizeAdminWeb } = await import('./adapters/admin-web.mjs');
    customizeAdminWeb(context.adminWebDir, id, ops, warnings);
  }
  if (context.adminWebVbenDir && id.keepAdminWebVben) {
    const { customizeAdminWebVben } = await import('./adapters/admin-web-vben.mjs');
    customizeAdminWebVben(context.adminWebVbenDir, id, ops, warnings);
  }
  if (context.mpDir && id.keepMp) {
    const { customizeMp } = await import('./adapters/mp.mjs');
    customizeMp(context.mpDir, id, ops, warnings);
  }
  if (context.appDir && id.keepApp) {
    const { customizeApp } = await import('./adapters/app.mjs');
    customizeApp(context.appDir, id, ops, warnings);
  }
  let desktopResult = { pnpmLockRemoved: false, sourceLogoRelPath: '' };
  if (context.desktopDir && id.keepDesktop) {
    const { customizeDesktop } = await import('./adapters/desktop.mjs');
    desktopResult = customizeDesktop(context.desktopDir, id, ops, warnings) || desktopResult;
  }
  if (context.portalWebDir && id.keepPortalWeb) {
    const { customizePortalWeb } = await import('./adapters/portal-web.mjs');
    customizePortalWeb(context.portalWebDir, id, ops, warnings);
  }
  if (context.mode === 'workspace') {
    const { customizeRootAndTopology } = await import('./adapters/root.mjs');
    customizeRootAndTopology(context, id, ops, warnings);
  }

  // 事后双红线自检（非演练模式在真实磁盘文件上运行）
  let foundationCheck = { ok: true, diffs: [] };
  let residualHits = [];
  if (!flags.dryRun) {
    const {
      finalServerDir,
      finalAdminWebDir,
      finalAdminWebVbenDir,
      finalMpDir,
      finalAppDir,
      finalDesktopDir,
      finalPortalWebDir,
    } = resolveFinalDirs(context, id);
    const finalScanDirs = [context.rootDir];

    const afterSnapshot = captureFoundationSnapshot({
      serverDir: finalServerDir,
      adminWebDir: finalAdminWebDir,
      adminWebVbenDir: finalAdminWebVbenDir,
      mpDir: finalMpDir,
      appDir: finalAppDir,
      desktopDir: finalDesktopDir,
      portalWebDir: finalPortalWebDir,
      keepServer: id.keepServer && Boolean(finalServerDir),
      keepCloud: id.keepCloud,
      keepAdminWeb: id.keepAdminWeb && Boolean(finalAdminWebDir),
      keepAdminWebVben: id.keepAdminWebVben && Boolean(finalAdminWebVbenDir),
      keepMp: id.keepMp && Boolean(finalMpDir),
      keepApp: id.keepApp && Boolean(finalAppDir),
      keepDesktop: id.keepDesktop && Boolean(finalDesktopDir),
      keepPortalWeb: id.keepPortalWeb && Boolean(finalPortalWebDir),
    });
    foundationCheck = verifyFoundationIntegrity(beforeSnapshot, afterSnapshot);
    residualHits = scanResiduals(finalScanDirs, id, { keepCustomizer: id.options.keepCustomizer });

    if (foundationCheck.ok && residualHits.length === 0) {
      cleanupCustomizerTools(context, id, ops);
    }
  }

  // Git Remote 与历史重置须在自清理完成后执行，确保首提交干净无残留变更
  if (flags.dryRun || (foundationCheck.ok && residualHits.length === 0)) {
    if (context.mode === 'workspace') {
      const resolved = flags.dryRun
        ? {
            finalServerDir: id.keepServer ? context.serverDir : '',
            finalAdminWebDir: id.keepAdminWeb ? context.adminWebDir : '',
            finalAdminWebVbenDir: id.keepAdminWebVben ? context.adminWebVbenDir : '',
            finalMpDir: id.keepMp ? context.mpDir : '',
            finalAppDir: id.keepApp ? context.appDir : '',
            finalDesktopDir: id.keepDesktop ? context.desktopDir : '',
            finalPortalWebDir: id.keepPortalWeb ? context.portalWebDir : '',
          }
        : resolveFinalDirs(context, id);

      if (id.mode === 'full' && id.topology === 'monorepo') {
        applyGitAction(context.rootDir, id.projectSlug, id, ops, warnings);
      } else {
        applyGitAction(context.rootDir, id.projectSlug, id, ops, warnings);
        if (resolved.finalServerDir) {
          applyGitAction(resolved.finalServerDir, id.serverRepoName, id, ops, warnings);
        }
        if (resolved.finalAdminWebDir) {
          applyGitAction(resolved.finalAdminWebDir, id.adminWebRepoName, id, ops, warnings);
        }
        if (resolved.finalAdminWebVbenDir) {
          applyGitAction(resolved.finalAdminWebVbenDir, id.adminWebVbenRepoName, id, ops, warnings);
        }
        if (resolved.finalMpDir) {
          applyGitAction(resolved.finalMpDir, id.mpRepoName, id, ops, warnings);
        }
        if (resolved.finalAppDir) {
          applyGitAction(resolved.finalAppDir, id.appRepoName, id, ops, warnings);
        }
        if (resolved.finalDesktopDir) {
          applyGitAction(resolved.finalDesktopDir, id.desktopRepoName, id, ops, warnings);
        }
        if (resolved.finalPortalWebDir) {
          applyGitAction(resolved.finalPortalWebDir, id.portalWebRepoName, id, ops, warnings);
        }
      }
    } else if (context.mode === 'single-server' && id.mode === 'full') {
      applyGitAction(context.serverDir, id.serverRepoName, id, ops, warnings);
    } else if (context.mode === 'single-admin-web' && id.mode === 'full') {
      applyGitAction(context.adminWebDir, id.adminWebRepoName, id, ops, warnings);
    } else if (context.mode === 'single-admin-web-vben' && id.mode === 'full') {
      applyGitAction(context.adminWebVbenDir, id.adminWebVbenRepoName, id, ops, warnings);
    } else if (context.mode === 'single-mp' && id.mode === 'full') {
      applyGitAction(context.mpDir, id.mpRepoName, id, ops, warnings);
    } else if (context.mode === 'single-app' && id.mode === 'full') {
      applyGitAction(context.appDir, id.appRepoName, id, ops, warnings);
    } else if (context.mode === 'single-desktop' && id.mode === 'full') {
      applyGitAction(context.desktopDir, id.desktopRepoName, id, ops, warnings);
    } else if (context.mode === 'single-portal-web' && id.mode === 'full') {
      applyGitAction(context.portalWebDir, id.portalWebRepoName, id, ops, warnings);
    }
  }

  let verifyReport = {
    executed: false,
    serverPassed: null,
    adminWebPassed: null,
    adminWebVbenPassed: null,
    mpPassed: null,
    appPassed: null,
    desktopPassed: null,
    desktopRustPassed: null,
    portalWebPassed: null,
    errors: [],
  };
  if (!flags.dryRun && id.options.verify && foundationCheck.ok && residualHits.length === 0) {
    verifyReport = runVerification(context, id, ops, warnings);
  }

  const nextSteps = [];
  if (id.initPassword === 'ChangeMe@2026') {
    nextSteps.push('安全提醒：请在数据库初始化后尽快修改系统参数 sys.user.initPassword（当前默认占位 ChangeMe@2026）');
  }
  if (!id.options.verify && !flags.dryRun) {
    if (id.keepServer && context.serverDir) {
      nextSteps.push(`运行后端离线全量测试: cd ${context.mode === 'workspace' ? id.serverRepoName : '.'} && mvn clean test -B -T 1C -nsu`);
    }
    if (id.keepAdminWeb && context.adminWebDir) {
      nextSteps.push(
        `运行自研前端四合一校验: cd ${context.mode === 'workspace' ? id.adminWebRepoName : '.'} && pnpm typecheck && pnpm lint && pnpm test && pnpm build`,
      );
    }
    if (id.keepAdminWebVben && context.adminWebVbenDir) {
      nextSteps.push(
        `运行 VBen 前端四合一校验: cd ${context.mode === 'workspace' ? id.adminWebVbenRepoName : '.'} && pnpm typecheck && pnpm lint && pnpm test && pnpm build`,
      );
    }
    if (id.keepMp && context.mpDir) {
      nextSteps.push(
        `运行小程序五步门禁校验: cd ${context.mode === 'workspace' ? id.mpRepoName : '.'} && pnpm typecheck && pnpm lint && pnpm test && pnpm build:h5 && pnpm build:mp-weixin && pnpm check:size`,
      );
    }
    if (id.keepApp && context.appDir) {
      nextSteps.push(
        `重建原生 App 锁文件并执行四步离线门禁: cd ${context.mode === 'workspace' ? id.appRepoName : '.'} && flutter pub get && dart format --output=none --set-exit-if-changed . && flutter analyze --fatal-infos && flutter test --exclude-tags live-backend`,
      );
    }
    if (id.keepDesktop && context.desktopDir) {
      const desktopTargetDir = context.mode === 'workspace' ? id.desktopRepoName : '.';
      nextSteps.push(
        `运行桌面端八步离线门禁: cd ${desktopTargetDir} && pnpm typecheck && pnpm lint && pnpm test && pnpm build && pnpm check:ext-prune && cargo fmt --manifest-path src-tauri/Cargo.toml --all -- --check && cargo clippy --manifest-path src-tauri/Cargo.toml --all-targets -- -D warnings && cargo test --manifest-path src-tauri/Cargo.toml`,
      );
    }
    if (id.keepPortalWeb && context.portalWebDir) {
      const portalTargetDir = context.mode === 'workspace' ? id.portalWebRepoName : '.';
      nextSteps.push(
        `运行企业官网门户四合一校验: cd ${portalTargetDir} && pnpm typecheck && pnpm lint && pnpm test && pnpm build`,
      );
    }
  }
  if (id.keepDesktop && context.desktopDir && !flags.dryRun) {
    const desktopTargetDir = context.mode === 'workspace' ? id.desktopRepoName : '.';
    if (desktopResult.pnpmLockRemoved) {
      nextSteps.push(`桌面端裁剪独占 npm 依赖后已清理过期锁文件，请执行重建: cd ${desktopTargetDir} && pnpm install`);
    }
    if (desktopResult.sourceLogoRelPath) {
      nextSteps.push(
        `已预置品牌源图 ${desktopResult.sourceLogoRelPath}，请运行官方图标命令生成跨平台原生多分辨率图标: cd ${desktopTargetDir} && pnpm tauri icon ${desktopResult.sourceLogoRelPath}`,
      );
    }
    nextSteps.push(
      '桌面端发布前请按需配置本地忽略的 .env.local 与 src-tauri/tauri.local.conf.json，并在 CI 配置签名与更新公钥密钥',
    );
  }
  if (id.keepApp && context.appDir && !flags.dryRun) {
    nextSteps.push(
      '原生 App 上架前请配置本地 android/key.properties、在 ios/Runner/Runner.entitlements 实填正式 applinks 域名、回填 BrandConfig 备案号并按需刷新多分辨率原生图标与闪屏',
    );
  }

  const guardPassed = foundationCheck.ok && residualHits.length === 0;
  const verifyPassed =
    !verifyReport.executed ||
    (verifyReport.serverPassed !== false &&
      verifyReport.adminWebPassed !== false &&
      verifyReport.adminWebVbenPassed !== false &&
      verifyReport.mpPassed !== false &&
      verifyReport.appPassed !== false &&
      verifyReport.desktopPassed !== false &&
      verifyReport.desktopRustPassed !== false &&
      verifyReport.portalWebPassed !== false);
  const ok = guardPassed && verifyPassed;

  const report = {
    schemaVersion: SCHEMA_VERSION,
    ok,
    dryRun: flags.dryRun,
    mode: id.mode,
    topology: id.topology,
    stackProfile: {
      serverMode: id.serverMode,
      adminWebVariant: id.adminWebVariant,
      mpVariant: id.mpVariant,
      appVariant: id.appVariant,
      desktopVariant: id.desktopVariant,
      portalWebVariant: id.portalWebVariant,
      keepE2e: id.keepE2e,
      extensionsSpec: id.extensionsSpec,
      selectedExtensions: id.selectedExtensions,
      prunedExtensions: id.prunedExtensions,
      prunedSharedAssets: id.mode === 'full' ? id.prunedSharedAssetIds : [],
    },
    derivedIdentity: {
      projectSlug: id.projectSlug,
      javaPackage: id.javaPackage,
      groupId: id.groupId,
      serverRepoName: id.serverRepoName,
      adminWebRepoName: id.adminWebRepoName,
      adminWebVbenRepoName: id.adminWebVbenRepoName,
      mpRepoName: id.mpRepoName,
      mpAppTitle: id.mpAppTitle,
      appRepoName: id.appRepoName,
      appDartPackage: id.appDartPackage,
      appDisplayName: id.appDisplayName,
      appId: id.appId,
      appAndroidId: id.appAndroidId,
      appIosBundleId: id.appIosBundleId,
      appUrlScheme: id.appUrlScheme,
      desktopRepoName: id.desktopRepoName,
      desktopProductName: id.desktopProductName,
      desktopIdentifier: id.desktopIdentifier,
      desktopRustLib: id.desktopRustLib,
      desktopUrlScheme: id.desktopUrlScheme,
      desktopStoragePrefix: id.desktopStoragePrefix,
      portalWebRepoName: id.portalWebRepoName,
      portalSiteTitle: id.portalSiteTitle,
      portalPublicOrigin: id.portalPublicOrigin,
      portalStoragePrefix: id.portalStoragePrefix,
      vbenAppDir: id.vbenAppDir,
      vbenNamespace: id.vbenNamespace,
      moduleNames: id.moduleNames,
      classPrefix: id.classPrefix,
      configPrefix: id.configPrefix,
      envPrefix: id.envPrefix,
      redisKeyPrefix: id.redisKeyPrefix,
      dbName: id.dbName,
      storagePrefix: id.storagePrefix,
      brandShortName: id.brandShortName,
      appTitle: id.appTitle,
      primaryColor: id.primaryColor,
    },
    plannedOps: ops.summary(),
    warnings,
    guardReport: {
      prereleaseBlocked: false,
      foundationIntegrityOk: foundationCheck.ok,
      foundationDiffs: foundationCheck.diffs,
      residualHits,
    },
    verifyReport,
    nextSteps,
  };

  if (flags.json) {
    process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
  } else {
    process.stdout.write(`\n=== 脚手架定制${flags.dryRun ? '演练' : '执行'}报告 ===\n`);
    process.stdout.write(
      `项目代号: ${id.projectSlug} | 模式: ${id.mode} | 拓扑: ${id.topology} | 架构选型: ${id.serverMode} + ${id.adminWebVariant} + ${id.mpVariant} + ${id.appVariant} + ${id.desktopVariant} + ${id.portalWebVariant}\n`,
    );
    process.stdout.write(
      `变更文件数: ${report.plannedOps.fileUpdatesCount} | 重命名目录: ${report.plannedOps.dirRenames.length} | 删除目录: ${report.plannedOps.dirDeletes.length} | 删除文件: ${report.plannedOps.fileDeletes.length}\n`,
    );
    if (warnings.length > 0) {
      process.stdout.write(`\n[WARN]\n- ${warnings.join('\n- ')}\n`);
    }
    if (!foundationCheck.ok) {
      process.stderr.write(`\n[ERROR] 上游底座引用完整性校验失败:\n${JSON.stringify(foundationCheck.diffs, null, 2)}\n`);
    }
    if (residualHits.length > 0) {
      process.stderr.write(`\n[ERROR] 检测到 ${residualHits.length} 处残留标识:\n`);
      for (const hit of residualHits.slice(0, 20)) {
        process.stderr.write(`  - ${hit.file}:${hit.line} -> ${hit.match}\n`);
      }
    }
    if (nextSteps.length > 0) {
      process.stdout.write(`\n下一步建议:\n- ${nextSteps.join('\n- ')}\n`);
    }
  }

  return { exitCode: ok ? 0 : 4, report };
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(__filename)) {
  runCli().then(
    res => process.exit(res.exitCode),
    err => {
      process.stderr.write(`[ERROR] ${err.message}\n`);
      process.exit(1);
    },
  );
}
