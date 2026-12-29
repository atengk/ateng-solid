/**
 * 跨平台原生 App 工程（ateng-solid-app / Flutter Android + iOS）脱壳、单裁商城与品牌配置适配器（零第三方依赖）。
 *
 * 严格保护 LICENSE、本地忽略配置（dart_defines.local.json / key.properties / local.properties）与
 * Runner.entitlements 安全占位，重写 Dart 包名导入、Android Gradle/Kotlin 包树、iOS 6 处 Bundle ID、
 * BrandConfig 单源与单源 Logo 槽位，并在 full 模式下切换下游二开态 AI 治理文档。
 *
 * @author Ateng
 * @since 2026-12-28
 */

import fs from 'node:fs';
import path from 'node:path';
import { pruneFrontendExtensionAssets } from '../extensions-manifest.mjs';
import { moveJavaPackageTree, safeReplaceWithProtection, walkFiles } from '../fs-ops.mjs';
import {
  renderAppAgentsMd,
  renderExtensionGuideMd,
  renderIssueTrackerMd,
} from '../templates/downstream-docs.mjs';

function escapeXml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function escapeSingleQuoted(str) {
  return String(str)
    .replace(/\\/g, '\\\\')
    .replace(/'/g, "\\'")
    .replace(/\r?\n/g, ' ');
}

function hexToDartColor(hex, fallback) {
  const clean = String(hex || '').trim().replace(/^#/, '');
  if (/^[0-9a-fA-F]{6}$/.test(clean)) {
    return `Color(0xFF${clean.toUpperCase()})`;
  }
  return fallback;
}

function renderAppReadme(id) {
  const scopeNote = id.keepMallInApp
    ? '隐私合规冷启动门禁、多端认证（微信 App / Sign in with Apple / 短信）、三态版本更新、个人中心与精简示范商城交易/售后闭环'
    : '隐私合规冷启动门禁、多端认证（微信 App / Sign in with Apple / 短信）、三态版本更新与纯会员个人中心门户（已裁剪商城扩展）';
  const pruneLine = id.keepMallInApp
    ? '\n# 校验 EXT:MALL 裁剪边界\nbash scripts/check-mall-prune.sh\n'
    : '';
  return `# ${id.appRepoName}

**${id.appDisplayName}** 跨平台原生 App 消费端工程（Flutter / Dart 3 / Riverpod / GoRouter / Dio，支持 Android 与 iOS 双原生合规上架）。

> 承载${scopeNote}。本仓直连后端 \`/app/**\` 契约，严禁引入 \`@atengk/*\` 或代码生成框架（\`build_runner\`）。

## 标识与品牌单一真源

- **Dart 包名**：\`${id.appDartPackage}\`
- **Android 包名**：\`${id.appAndroidId}\`
- **iOS Bundle ID**：\`${id.appIosBundleId}\`
- **URL Scheme**：\`${id.appUrlScheme}\`
- **本地存储前缀**：\`${id.appStoragePrefix}_\`
- 实例品牌、主色令牌、Logo 模式与工信部双备案槽位单一真源：[\`lib/core/config/brand_config.dart\`](./lib/core/config/brand_config.dart)。

## 本地配置与四步离线门禁

\`\`\`bash
cp config/dart_defines.example.json config/dart_defines.local.json
flutter pub get

# 离线格式、严格静态分析与单测门禁
dart format --output=none --set-exit-if-changed .
flutter analyze --fatal-infos
flutter test --exclude-tags live-backend
${pruneLine}\`\`\`

> 上架前请配置本地忽略的 \`android/key.properties\`，在 Xcode 中挂接正式签名与 \`Runner.entitlements\` 域名（Associated Domains），并在 \`BrandConfig\` 中实填运营主体与备案号。

## 规范入口

- [\`AGENTS.md\`](./AGENTS.md) · [\`CONTEXT.md\`](./CONTEXT.md) · [\`llms.txt\`](./llms.txt)
`;
}

function renderAppLlms(id) {
  const mallTip = id.keepMallInApp
    ? '已保留精简示范商城扩展（`lib/features/mall` 与 `EXT:MALL` 围栏）。'
    : '已单裁商城扩展，保留纯会员双栏底栏壳态。';
  return `# ${id.appRepoName}

> ${id.appDisplayName} 跨平台原生 App 消费端工程（Flutter / Dart 3 / Android + iOS）。

## 核心约束

- **版本真源**：以 [\`pubspec.yaml\`](./pubspec.yaml) 为准（Dart 包名 \`${id.appDartPackage}\`）。
- **双原生标识**：Android \`${id.appAndroidId}\` · iOS \`${id.appIosBundleId}\` · Scheme \`${id.appUrlScheme}\`。
- **品牌单一真源**：[\`lib/core/config/brand_config.dart\`](./lib/core/config/brand_config.dart)（存储前缀 \`${id.appStoragePrefix}_\`）。
- **扩展形态**：${mallTip}
- **离线门禁**：\`flutter pub get && dart format --output=none --set-exit-if-changed . && flutter analyze --fatal-infos && flutter test --exclude-tags live-backend\`。

## 文档索引

- [原生 App 工程规范 AGENTS.md](./AGENTS.md)
- [领域上下文词汇表 CONTEXT.md](./CONTEXT.md)
- [跨端通信与数据契约](./docs/agents/contracts.md)
- [编码规范、架构拆解与注释准则](./docs/agents/coding-standards.md)
- [二开扩展与底座复用指南](./docs/agents/extension-guide.md)
`;
}

function renderAppContextMd(id) {
  const scopeDesc = id.keepMallInApp
    ? '承载隐私合规门禁、多端会员认证、三态版本更新与精简示范商城交易/售后闭环。'
    : '承载隐私合规门禁、多端会员认证、三态版本更新与纯会员个人中心体验（商城扩展已裁剪）。';
  const mallGlossary = id.keepMallInApp
    ? `
**原生支付编排 (Native Pay Orchestrator)**:
统一驱动微信 App 支付、支付宝 App 支付与受控模拟支付调起，并在切回前台后执行短周期结果轮询收敛。
_Avoid_: H5 跳板支付、同步假成功
`
    : '';
  return `# ${id.appRepoName} 领域上下文词汇表

\`${id.appRepoName}\` 是面向外部消费者的 Flutter 双原生移动应用上下文，${scopeDesc}

## Language

**隐私冷启动门禁 (Privacy Launch Gate)**:
首次安装尚未同意用户协议与隐私政策前，阻断一切联网请求与三方 SDK 初始化的合规前置屏障。
_Avoid_: 启动弹窗广告、静默初始化

**会员 (Member)**:
面向外部消费端的租户内独立消费者档案，与内部管理端操作员账号彻底物理隔离。
_Avoid_: 用户、后台账号

**启动引导配置 (Boot Config)**:
应用进入或切换门店时拉取的公开能力清单，决定当前生效门店与可用认证方式。
_Avoid_: 初始化字典、写死开关

**单活会话切店清态 (Single-Active Store Session)**:
消费端同一时刻仅维护当前门店的一份 \`satoken-app\` 登录态；主动切换或扫码进入其他门店时退出并清理上一门店会话。
_Avoid_: 多租户并发令牌槽位
${mallGlossary}`;
}

function updateBrandConfigDart(brandPath, id, customLogoAsset, storagePrefix, urlScheme, defaultPkg, ops) {
  if (!ops.isAlive(brandPath)) return;
  const markMode = customLogoAsset ? 'BrandMarkMode.custom' : 'BrandMarkMode.monogram';
  let content = ops.readText(brandPath);
  content = content
    .replace(/shortName:\s*'[^']*'/, `shortName: '${escapeSingleQuoted(id.brandShortName)}'`)
    .replace(/appTitle:\s*'[^']*'/, `appTitle: '${escapeSingleQuoted(id.appDisplayName)}'`)
    .replace(/storagePrefix:\s*'[^']*'/, `storagePrefix: '${escapeSingleQuoted(storagePrefix)}'`)
    .replace(/urlScheme:\s*'[^']*'/, `urlScheme: '${escapeSingleQuoted(urlScheme)}'`)
    .replace(/defaultPackageName:\s*'[^']*'/, `defaultPackageName: '${escapeSingleQuoted(defaultPkg)}'`)
    .replace(/markMode:\s*BrandMarkMode\.[a-zA-Z]+/, `markMode: ${markMode}`)
    .replace(/customLogoAsset:\s*'[^']*'/, `customLogoAsset: '${escapeSingleQuoted(customLogoAsset)}'`);

  if (id.palette) {
    const lightExpr = hexToDartColor(id.palette.light?.primary, 'Color(0xFF1D4ED8)');
    const darkExpr = hexToDartColor(id.palette.dark?.primary, 'Color(0xFF3B82F6)');
    content = content
      .replace(/primaryColorLight:\s*Color\(0x[0-9a-fA-F]{8}\)/, `primaryColorLight: ${lightExpr}`)
      .replace(/primaryColorDark:\s*Color\(0x[0-9a-fA-F]{8}\)/, `primaryColorDark: ${darkExpr}`);
  }
  ops.writeText(brandPath, content);
}

/**
 * 执行跨平台原生 App 工程（ateng-solid-app）的脱壳、单裁商城与品牌配置改造。
 *
 * @param {string} appDir 原生 App 工程根目录
 * @param {object} id 派生标识对象
 * @param {import('../fs-ops.mjs').OpRecorder} ops 操作记录器
 * @param {string[]} [warnings] 警告输出数组
 */
export function customizeApp(appDir, id, ops, warnings = []) {
  if (!appDir || !fs.existsSync(appDir)) {
    return;
  }

  const isFull = id.mode === 'full';
  const replaceAuthor = Boolean(id.options.replaceAuthor);
  const storagePrefix = isFull ? id.appStoragePrefix : 'solid_app';
  const urlScheme = isFull ? id.appUrlScheme : 'atengsolid';
  const defaultPkg = isFull ? id.appAndroidId : 'io.github.atengk.solid.app';

  // 0. full 模式：按扩展清册剥离未选扩展（如 EXT:MALL）并清理过期 pubspec.lock
  const prunedSharedAssets = Array.isArray(id.prunedSharedAssets) ? id.prunedSharedAssets : [];
  if (
    isFull &&
    ((Array.isArray(id.prunedExtensionSpecs) && id.prunedExtensionSpecs.length > 0) || prunedSharedAssets.length > 0)
  ) {
    pruneFrontendExtensionAssets(appDir, id.prunedExtensionSpecs || [], 'app', ops, prunedSharedAssets);
  }
  if (isFull) {
    ops.deleteFile(path.join(appDir, 'pubspec.lock'));
  }

  // 1. pubspec.yaml、全仓 Dart package 导入与本地化标题重写
  const pubspecPath = path.join(appDir, 'pubspec.yaml');
  if (ops.isAlive(pubspecPath)) {
    let pubspec = ops.readText(pubspecPath);
    if (isFull) {
      pubspec = pubspec.replace(/^name:\s*ateng_solid_app\s*$/m, `name: ${id.appDartPackage}`);
    }
    pubspec = pubspec.replace(
      /^description:\s*.*$/m,
      `description: ${id.appDisplayName} C 端跨平台原生 App 消费端（Flutter Android + iOS 双原生合规骨架）`,
    );
    ops.writeText(pubspecPath, pubspec);
  }

  for (const arbName of ['app_zh.arb', 'app_en.arb']) {
    const arbPath = path.join(appDir, 'lib', 'l10n', arbName);
    if (!ops.isAlive(arbPath)) continue;
    const nextArb = ops
      .readText(arbPath)
      .replace(/"appTitle":\s*"[^"]*"/, `"appTitle": ${JSON.stringify(id.appDisplayName)}`);
    ops.writeText(arbPath, nextArb);
  }

  for (const l10nDartName of ['app_localizations_zh.dart', 'app_localizations_en.dart']) {
    const l10nPath = path.join(appDir, 'lib', 'l10n', l10nDartName);
    if (!ops.isAlive(l10nPath)) continue;
    const nextDart = ops
      .readText(l10nPath)
      .replace(
        /String get appTitle => '[^']*';/,
        `String get appTitle => '${escapeSingleQuoted(id.appDisplayName)}';`,
      );
    ops.writeText(l10nPath, nextDart);
  }

  const l10nBasePath = path.join(appDir, 'lib', 'l10n', 'app_localizations.dart');
  if (ops.isAlive(l10nBasePath)) {
    const nextBase = ops
      .readText(l10nBasePath)
      .replace(
        /\/\/\/ \*\*'Ateng Solid'\*\*/,
        `/// **'${escapeSingleQuoted(id.appDisplayName)}'**`,
      );
    ops.writeText(l10nBasePath, nextBase);
  }

  // 批量重写 lib/ 与 test/ 下 Dart 包导入、仓库名、环境变量前缀与可选作者署名
  for (const subDir of ['lib', 'test']) {
    const targetDir = path.join(appDir, subDir);
    if (!fs.existsSync(targetDir)) continue;
    for (const file of walkFiles(targetDir)) {
      if (!ops.isAlive(file) || path.extname(file).toLowerCase() !== '.dart') continue;
      let next = ops.readText(file);
      if (isFull) {
        next = next
          .replaceAll('package:ateng_solid_app/', `package:${id.appDartPackage}/`)
          .replaceAll('ateng-solid-app', id.appRepoName)
          .replace(/\bSOLID_([A-Z0-9_]+)\b/g, `${id.envPrefix}_$1`);
      }
      if (replaceAuthor) {
        next = next
          .replace(/@author\s+Ateng\b/g, `@author ${id.authorName}`)
          .replace(/作者：Ateng\b/g, `作者：${id.authorName}`);
      }
      ops.writeText(file, next);
    }
  }

  if (replaceAuthor) {
    for (const subDir of ['android/app/src', 'scripts', '.githooks']) {
      const targetDir = path.join(appDir, subDir);
      if (!fs.existsSync(targetDir)) continue;
      for (const file of walkFiles(targetDir)) {
        if (!ops.isAlive(file)) continue;
        const ext = path.extname(file).toLowerCase();
        if (!['.kt', '.java', '.sh', '.mjs', '.js'].includes(ext) && subDir !== '.githooks') continue;
        const next = ops.readText(file).replace(/@author\s+Ateng\b/g, `@author ${id.authorName}`);
        ops.writeText(file, next);
      }
    }
  }

  // 2. Android 与 iOS 双原生工程改写（Runner.entitlements 保持 applinks:example.com 安全占位）
  const gradlePath = path.join(appDir, 'android', 'app', 'build.gradle.kts');
  if (isFull && ops.isAlive(gradlePath)) {
    const nextGradle = ops
      .readText(gradlePath)
      .replace(/namespace\s*=\s*"io\.github\.atengk\.solid\.app"/, `namespace = "${id.appAndroidId}"`)
      .replace(/applicationId\s*=\s*"io\.github\.atengk\.solid\.app"/, `applicationId = "${id.appAndroidId}"`);
    ops.writeText(gradlePath, nextGradle);
  }

  const kotlinRoot = path.join(appDir, 'android', 'app', 'src', 'main', 'kotlin');
  const mainActivityPath = path.join(kotlinRoot, 'io', 'github', 'atengk', 'solid', 'app', 'MainActivity.kt');
  if (isFull && ops.isAlive(mainActivityPath)) {
    const nextActivity = ops
      .readText(mainActivityPath)
      .replace(/^package\s+io\.github\.atengk\.solid\.app\s*$/m, `package ${id.appAndroidId}`);
    ops.writeText(mainActivityPath, nextActivity);
    moveJavaPackageTree(
      kotlinRoot,
      'io/github/atengk/solid/app',
      id.appAndroidId.replaceAll('.', '/'),
      ops,
    );
  }

  const manifestPath = path.join(appDir, 'android', 'app', 'src', 'main', 'AndroidManifest.xml');
  if (ops.isAlive(manifestPath)) {
    let nextManifest = ops
      .readText(manifestPath)
      .replace(/android:label="[^"]*"/, `android:label="${escapeXml(id.appDisplayName)}"`);
    if (isFull) {
      nextManifest = nextManifest.replace(
        /<data\s+android:scheme="atengsolid"\s*\/>/,
        `<data android:scheme="${escapeXml(id.appUrlScheme)}" />`,
      );
    }
    ops.writeText(manifestPath, nextManifest);
  }

  const pbxprojPath = path.join(appDir, 'ios', 'Runner.xcodeproj', 'project.pbxproj');
  if (isFull && ops.isAlive(pbxprojPath)) {
    const nextPbx = ops
      .readText(pbxprojPath)
      .replaceAll(
        'PRODUCT_BUNDLE_IDENTIFIER = io.github.atengk.solid.app.RunnerTests;',
        `PRODUCT_BUNDLE_IDENTIFIER = ${id.appIosBundleId}.RunnerTests;`,
      )
      .replaceAll(
        'PRODUCT_BUNDLE_IDENTIFIER = io.github.atengk.solid.app;',
        `PRODUCT_BUNDLE_IDENTIFIER = ${id.appIosBundleId};`,
      );
    ops.writeText(pbxprojPath, nextPbx);
  }

  const infoPlistPath = path.join(appDir, 'ios', 'Runner', 'Info.plist');
  if (ops.isAlive(infoPlistPath)) {
    let nextPlist = ops
      .readText(infoPlistPath)
      .replace(
        /(<key>CFBundleDisplayName<\/key>\s*<string>)[^<]*(<\/string>)/,
        `$1${escapeXml(id.appDisplayName)}$2`,
      );
    if (isFull) {
      nextPlist = nextPlist
        .replace(
          /(<key>CFBundleName<\/key>\s*<string>)[^<]*(<\/string>)/,
          `$1${escapeXml(id.appDartPackage)}$2`,
        )
        .replace(
          /(<key>CFBundleURLName<\/key>\s*<string>)[^<]*(<\/string>)/,
          `$1${escapeXml(id.appIosBundleId)}$2`,
        )
        .replace(
          /(<key>CFBundleURLSchemes<\/key>\s*<array>\s*<string>)[^<]*(<\/string>)/,
          `$1${escapeXml(id.appUrlScheme)}$2`,
        );
    }
    ops.writeText(infoPlistPath, nextPlist);
  }

  // 3. BrandConfig 单源与单源 Logo 槽位（传 --logo 切换 custom，未传切换 monogram，零位图缩放依赖）
  let customLogoAsset = '';
  if (id.logoPath) {
    const ext = path.extname(id.logoPath).toLowerCase();
    const logoName = `logo${ext}`;
    ops.copyBinary(id.logoPath, path.join(appDir, 'assets', 'brand', logoName));
    customLogoAsset = `assets/brand/${logoName}`;
  }
  updateBrandConfigDart(
    path.join(appDir, 'lib', 'core', 'config', 'brand_config.dart'),
    id,
    customLogoAsset,
    storagePrefix,
    urlScheme,
    defaultPkg,
    ops,
  );

  // 本地忽略配置保护提示
  for (const localRel of ['config/dart_defines.local.json', 'android/key.properties']) {
    if (fs.existsSync(path.join(appDir, localRel))) {
      warnings.push(`已保留本地未跟踪配置 app/${localRel}（未修改其中的本地签名或代理值）`);
    }
  }

  if (!isFull) {
    return;
  }

  // 4. full 模式：仓库治理、CI、文档与 AI 规则切换（严格保护 LICENSE，不伪造 NOTICE）
  const targetOwner = id.gitOrg || 'YOUR_ORG';
  const targetRepoCoord = id.gitOrg ? `${id.gitOrg}/${id.appRepoName}` : `YOUR_ORG/${id.appRepoName}`;
  const commonReplacements = [
    [
      /https:\/\/github\.com\/atengk\/ateng-solid-app/g,
      id.gitBaseUrl ? `${id.gitBaseUrl}/${id.appRepoName}` : `https://example.com/${id.appRepoName}`,
    ],
    [
      /https:\/\/github\.com\/atengk\/ateng-solid/g,
      id.gitBaseUrl ? `${id.gitBaseUrl}/${id.projectSlug}` : `https://example.com/${id.projectSlug}`,
    ],
    [/atengk\/ateng-solid-app/g, targetRepoCoord],
    [/atengk\/ateng-solid/g, id.gitOrg ? `${id.gitOrg}/${id.projectSlug}` : `YOUR_ORG/${id.projectSlug}`],
    [/io\.github\.atengk\.solid\.app/g, id.appAndroidId],
    [/io\.github\.atengk\.solid/g, id.javaPackage || `com.example.${id.configPrefix}`],
    [/ateng\.solid/g, id.configPrefix],
    [/\bSOLID_([A-Z0-9_]+)\b/g, `${id.envPrefix}_$1`],
    [/ateng-solid-admin-web-vben/g, id.adminWebVbenRepoName || `${id.projectSlug}-admin-web-vben`],
    [/ateng-solid-admin-web/g, id.adminWebRepoName || `${id.projectSlug}-admin-web`],
    [/ateng-solid-server/g, id.serverRepoName || `${id.projectSlug}-server`],
    [/ateng-solid-mp/g, id.mpRepoName || `${id.projectSlug}-mp`],
    [/ateng-solid-app/g, id.appRepoName],
    [/scripts\/solid\.sh/g, `scripts/${id.artifactPrefix}.sh`],
    [/ateng_solid_app/g, id.appDartPackage],
    [/atengsolid/g, id.appUrlScheme],
    [/\bsolid_app\b/g, id.appStoragePrefix],
    [/\bAteng Solid\b/g, id.brandShortName],
    [/\bateng-solid\b/g, id.projectSlug],
  ];

  const cliffPath = path.join(appDir, '.cliff.toml');
  if (ops.isAlive(cliffPath)) {
    let cliff = ops.readText(cliffPath);
    cliff = cliff
      .replace(/^owner\s*=\s*"atengk"/m, `owner = "${targetOwner}"`)
      .replace(/^repo\s*=\s*"ateng-solid-app"/m, `repo = "${id.appRepoName}"`);
    cliff = safeReplaceWithProtection(cliff, commonReplacements, { replaceAuthor });
    ops.writeText(cliffPath, cliff);
  }

  for (const metaRel of [
    'SECURITY.md',
    'CONTRIBUTING.md',
    path.join('docs', 'deployment.md'),
    path.join('scripts', 'release.sh'),
    path.join('scripts', 'commit.sh'),
    path.join('scripts', 'check-mall-prune.sh'),
  ]) {
    const metaPath = path.join(appDir, metaRel);
    if (ops.isAlive(metaPath)) {
      ops.writeText(
        metaPath,
        safeReplaceWithProtection(ops.readText(metaPath), commonReplacements, { replaceAuthor }),
      );
    }
  }

  const ghDir = path.join(appDir, '.github');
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

  // 归档或清理原厂过程文档
  for (const subDocs of ['adr', 'specs']) {
    const dir = path.join(appDir, 'docs', subDocs);
    if (!fs.existsSync(dir)) continue;
    if (id.options.keepUpstreamDocs) {
      ops.renameDir(dir, path.join(appDir, 'docs', 'upstream-reference', subDocs));
    } else {
      ops.deleteDir(dir);
    }
  }
  if (!id.options.keepUpstreamDocs) {
    ops.writeText(
      path.join(appDir, 'docs', 'adr', 'README.md'),
      `# ${id.appRepoName} 架构决策记录索引\n\n本目录记录原生应用演进过程中的关键技术决策。\n`,
      { isNew: true },
    );
    ops.writeText(
      path.join(appDir, 'docs', 'specs', 'README.md'),
      `# ${id.appRepoName} 技术规格索引\n\n本目录按需沉淀原生页面与模块实现级设计细则。\n`,
      { isNew: true },
    );
  }

  // AI 治理文档切换
  const agentsDir = path.join(appDir, 'docs', 'agents');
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

  ops.writeText(path.join(appDir, 'AGENTS.md'), renderAppAgentsMd(id));
  ops.writeText(path.join(appDir, 'README.md'), renderAppReadme(id));
  ops.writeText(path.join(appDir, 'CONTEXT.md'), renderAppContextMd(id));
  ops.writeText(path.join(appDir, 'llms.txt'), renderAppLlms(id));
}
