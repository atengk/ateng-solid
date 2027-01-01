/**
 * 前置安全防呆门禁（Git 洁净度、未锁版底座阻断）与事后双红线自检守卫（零第三方依赖）。
 *
 * @author Ateng
 * @since 2026-11-29
 */

import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import {
  collectExtensionExclusionMarkerIds,
  collectExtensionExclusionPaths,
  collectExtensionExclusionPatterns,
  escapeRegExp,
  stripJsMarkerBlocks,
  stripXmlMarkerBlocks,
  stripYamlMarkerBlocks,
} from './extensions-manifest.mjs';
import { toPosix, walkFiles } from './fs-ops.mjs';

const SERVER_BOOT_ANCHORS = ['ateng-boot-bom', 'io.github.atengk.boot.', 'ateng.boot.'];
const SERVER_CLOUD_ANCHORS = ['ateng-cloud-bom', 'io.github.atengk.cloud.', 'ateng.cloud.'];
const ADMIN_WEB_ANCHORS = ['@atengk/core', '@atengk/vue', '@atengk/element-plus', 'AtengTable', 'ATENG_PRO_LAYOUT_KEY'];
const ADMIN_WEB_VBEN_ANCHORS = ['@vben/preferences', '@vben/layouts', '@vben/request'];
const MP_ANCHORS = ['@wot-ui/ui', '@dcloudio/uni-app'];
const APP_ANCHORS = ['sdk: flutter', 'flutter_riverpod', 'go_router', 'dio'];
const DESKTOP_ANCHORS = ['react', '@base-ui/react', '@tauri-apps/api', 'tauri-build', 'tauri ='];
const PORTAL_WEB_ANCHORS = [
  'react',
  'react-dom',
  'react-router',
  '@react-router/node',
  '@react-router/express',
  '@base-ui/react',
];
const ALL_FOUNDATION_ANCHORS = Array.from(
  new Set([
    ...SERVER_BOOT_ANCHORS,
    ...SERVER_CLOUD_ANCHORS,
    ...ADMIN_WEB_ANCHORS,
    ...ADMIN_WEB_VBEN_ANCHORS,
    ...MP_ANCHORS,
    ...APP_ANCHORS,
    ...DESKTOP_ANCHORS,
    ...PORTAL_WEB_ANCHORS,
  ]),
);
const PROTECTED_BASE_IMAGE_REGEX =
  /(?:ghcr\.io|registry\.cn-chengdu\.aliyuncs\.com)\/atengk\/(?:openjdk21-jre|nginx-unprivileged)[^\s)"'`<>]*/g;

const CODE_AND_BUILD_EXTS = new Set([
  '.java',
  '.xml',
  '.yml',
  '.yaml',
  '.sql',
  '.ts',
  '.tsx',
  '.mts',
  '.jsx',
  '.mjs',
  '.cjs',
  '.vue',
  '.css',
  '.scss',
  '.html',
  '.json',
  '.dart',
  '.kts',
  '.gradle',
  '.rs',
  '.toml',
]);

const TEXT_SCAN_EXTS = new Set([
  '.java',
  '.xml',
  '.yml',
  '.yaml',
  '.sql',
  '.ts',
  '.tsx',
  '.mts',
  '.js',
  '.jsx',
  '.mjs',
  '.cjs',
  '.vue',
  '.css',
  '.scss',
  '.html',
  '.json',
  '.md',
  '.mdx',
  '.txt',
  '.sh',
  '.rs',
  '.toml',
  '.template',
  '.nsi',
  '.wxs',
  '.desktop',
  '.example',
  '.development',
  '.production',
  '.properties',
  '.dart',
  '.kt',
  '.kts',
  '.gradle',
  '.swift',
  '.plist',
  '.pbxproj',
  '.xcconfig',
  '.arb',
  '.entitlements',
  '.xcprivacy',
]);

const APP_IGNORED_FILES = new Set([
  'pubspec.lock',
  'Podfile.lock',
  'dart_defines.local.json',
  'key.properties',
  'local.properties',
  '.flutter-plugins-dependencies',
  'Generated.xcconfig',
  'flutter_export_environment.sh',
]);

const DESKTOP_IGNORED_FILES = new Set([
  'Cargo.lock',
  'tauri.local.conf.json',
]);

const DESKTOP_SENSITIVE_EXT_REGEX = /\.(?:key|pem|p12|pfx|cer|mobileprovision)$/i;

function isDesktopGeneratedOrSensitivePath(posixPath, baseName) {
  return (
    DESKTOP_IGNORED_FILES.has(baseName) ||
    posixPath.includes('/src-tauri/gen/') ||
    DESKTOP_SENSITIVE_EXT_REGEX.test(baseName)
  );
}

function stripTomlInlineComments(content) {
  return content
    .split(/\r?\n/)
    .map(line => {
      let inDouble = false;
      let inSingle = false;
      let escaped = false;
      for (let i = 0; i < line.length; i += 1) {
        const ch = line[i];
        if (inDouble) {
          if (escaped) {
            escaped = false;
          } else if (ch === '\\') {
            escaped = true;
          } else if (ch === '"') {
            inDouble = false;
          }
        } else if (inSingle) {
          if (ch === "'") {
            inSingle = false;
          }
        } else if (ch === '"') {
          inDouble = true;
        } else if (ch === "'") {
          inSingle = true;
        } else if (ch === '#') {
          return line.slice(0, i);
        }
      }
      return line;
    })
    .join('\n');
}

/**
 * 检查目标仓库路径的工作区 Git 洁净度。
 *
 * @param {string[]} repoDirs 含 .git 的仓库路径列表
 * @param {boolean} [force] 是否强制放行脏工作区
 * @returns {{ clean: boolean, bypassed: boolean, dirtyRepos: Array<{ repo: string, files: string[] }> }} 检查结果
 */
export function checkGitClean(repoDirs, force = false) {
  const dirtyRepos = [];
  for (const dir of repoDirs) {
    if (!dir || !fs.existsSync(path.join(dir, '.git'))) {
      continue;
    }
    try {
      const output = execFileSync('git', ['-C', dir, 'status', '--porcelain'], {
        encoding: 'utf8',
      }).trim();
      if (output) {
        const files = output
          .split(/\r?\n/)
          .map(line => line.trim())
          .filter(Boolean);
        dirtyRepos.push({ repo: toPosix(dir), files });
      }
    } catch {
      // 非 Git 仓库或无 git 命令时跳过
    }
  }

  if (dirtyRepos.length === 0) {
    return { clean: true, bypassed: false, dirtyRepos: [] };
  }
  return {
    clean: Boolean(force),
    bypassed: Boolean(force),
    dirtyRepos,
  };
}

/**
 * 探测上游底座未锁版联调依赖（-SNAPSHOT / file:.yalc / link: / .tgz / 本地 path 依赖）。
 *
 * @param {{ serverDir?: string, adminWebDir?: string, adminWebVbenDir?: string, mpDir?: string, appDir?: string, desktopDir?: string, portalWebDir?: string }} targets 端目录集合
 * @param {boolean} [allowPrerelease] 是否放行未锁版底座
 * @param {{ serverMode?: string, adminWebVariant?: string, mpVariant?: string, appVariant?: string, desktopVariant?: string, portalWebVariant?: string }} [profile] 拟保留架构形态
 * @returns {{ blocked: boolean, bypassed: boolean, hits: Array<{ file: string, reason: string }> }} 检查结果
 */
export function checkPrereleaseFoundation(targets, allowPrerelease = false, profile = {}) {
  const hits = [];
  const serverMode = profile.serverMode || 'both';
  const keepServer = serverMode !== 'none';
  const keepCloud = serverMode === 'cloud' || serverMode === 'both';
  const adminWebVariant = profile.adminWebVariant || 'both';
  const keepAdminWeb = adminWebVariant === 'admin-web' || adminWebVariant === 'both';
  const keepAdminWebVben = adminWebVariant === 'admin-web-vben' || adminWebVariant === 'both';
  const keepMp = profile.mpVariant !== undefined ? profile.mpVariant === 'mp' : Boolean(targets.mpDir);
  const keepApp = profile.appVariant !== undefined ? profile.appVariant === 'app' : Boolean(targets.appDir);
  const keepDesktop =
    profile.desktopVariant !== undefined ? profile.desktopVariant === 'desktop' : Boolean(targets.desktopDir);
  const keepPortalWeb =
    profile.portalWebVariant !== undefined ? profile.portalWebVariant === 'portal' : Boolean(targets.portalWebDir);
  const prunedServerModules = Array.isArray(profile.prunedServerModules)
    ? profile.prunedServerModules.map(m => String(m || '').replaceAll('\\', '/').replace(/^\/+|\/+$/g, '')).filter(Boolean)
    : [];

  if (keepServer && targets.serverDir && fs.existsSync(targets.serverDir)) {
    const pomFiles = walkFiles(targets.serverDir).filter(f => {
      if (path.basename(f) !== 'pom.xml') return false;
      const relPosix = `/${toPosix(path.relative(targets.serverDir, f))}`;
      if (!keepCloud && matchesSubPath(relPosix, 'ateng-solid-cloud')) {
        return false;
      }
      if (prunedServerModules.some(sub => matchesSubPath(relPosix, sub))) {
        return false;
      }
      return true;
    });
    for (const pom of pomFiles) {
      const content = fs.readFileSync(pom, 'utf8');
      if (/<ateng-boot\.version>[^<]*-SNAPSHOT<\/ateng-boot\.version>/.test(content)) {
        hits.push({
          file: toPosix(pom),
          reason: '检测到 <ateng-boot.version> 仍为 -SNAPSHOT 联调版本',
        });
      }
      if (keepCloud && /<ateng-cloud\.version>[^<]*-SNAPSHOT<\/ateng-cloud\.version>/.test(content)) {
        hits.push({
          file: toPosix(pom),
          reason: '检测到 <ateng-cloud.version> 仍为 -SNAPSHOT 联调版本',
        });
      }
      const keepExtJob = !prunedServerModules.includes('ateng-solid-ext-job');
      if (keepExtJob && /<ateng-job\.version>[^<]*-SNAPSHOT<\/ateng-job\.version>/.test(content)) {
        hits.push({
          file: toPosix(pom),
          reason: '检测到 <ateng-job.version> 仍为 -SNAPSHOT 联调版本',
        });
      }
      const subMatch = content.match(/<artifactId>ateng-(boot|cloud|job)-[a-z0-9-]+<\/artifactId>\s*<version>[^<]*-SNAPSHOT<\/version>/);
      if (subMatch && (subMatch[1] === 'boot' || (subMatch[1] === 'cloud' && keepCloud) || (subMatch[1] === 'job' && keepExtJob))) {
        hits.push({
          file: toPosix(pom),
          reason: '检测到底座子模块直接依赖 -SNAPSHOT 版本',
        });
      }
    }
  }

  if (keepAdminWeb && targets.adminWebDir && fs.existsSync(targets.adminWebDir)) {
    const pkgPath = path.join(targets.adminWebDir, 'package.json');
    if (fs.existsSync(pkgPath)) {
      const content = fs.readFileSync(pkgPath, 'utf8');
      if (/file:\.yalc\/|file:\.\.\/|link:|yalc:|file:[^"]*\.tgz/.test(content)) {
        hits.push({
          file: toPosix(pkgPath),
          reason: '检测到前端 package.json 包含本地联调依赖（file:.yalc / link: / .tgz）',
        });
      }
    }
  }

  if (keepAdminWebVben && targets.adminWebVbenDir && fs.existsSync(targets.adminWebVbenDir)) {
    const pkgCandidates = [
      path.join(targets.adminWebVbenDir, 'package.json'),
      ...walkFiles(path.join(targets.adminWebVbenDir, 'apps')).filter(f => path.basename(f) === 'package.json'),
    ];
    for (const pkgPath of pkgCandidates) {
      if (!fs.existsSync(pkgPath)) continue;
      const content = fs.readFileSync(pkgPath, 'utf8');
      if (/file:\.yalc\/|file:\.\.\/|link:|yalc:|file:[^"]*\.tgz/.test(content)) {
        hits.push({
          file: toPosix(pkgPath),
          reason: '检测到 VBen 前端 package.json 包含本地联调依赖（file:.yalc / link: / .tgz）',
        });
      }
    }
  }

  if (keepMp && targets.mpDir && fs.existsSync(targets.mpDir)) {
    const pkgPath = path.join(targets.mpDir, 'package.json');
    if (fs.existsSync(pkgPath)) {
      const content = fs.readFileSync(pkgPath, 'utf8');
      if (/file:\.yalc\/|file:\.\.\/|link:|yalc:|file:[^"]*\.tgz/.test(content)) {
        hits.push({
          file: toPosix(pkgPath),
          reason: '检测到小程序工程 package.json 包含本地联调依赖（file:.yalc / link: / .tgz）',
        });
      }
    }
  }

  if (keepApp && targets.appDir && fs.existsSync(targets.appDir)) {
    const pubspecPath = path.join(targets.appDir, 'pubspec.yaml');
    if (fs.existsSync(pubspecPath)) {
      const uncommented = fs
        .readFileSync(pubspecPath, 'utf8')
        .split(/\r?\n/)
        .filter(line => !/^\s*#/.test(line))
        .join('\n');
      if (/^\s*path:\s*\.\.\//m.test(uncommented)) {
        hits.push({
          file: toPosix(pubspecPath),
          reason: '检测到原生 App 工程 pubspec.yaml 包含本地相对路径联调依赖 (path: ../)',
        });
      }
    }
  }

  if (keepDesktop && targets.desktopDir && fs.existsSync(targets.desktopDir)) {
    const pkgPath = path.join(targets.desktopDir, 'package.json');
    if (fs.existsSync(pkgPath)) {
      const content = fs.readFileSync(pkgPath, 'utf8');
      if (/file:\.yalc\/|file:\.\.\/|link:|yalc:|file:[^"]*\.tgz/.test(content)) {
        hits.push({
          file: toPosix(pkgPath),
          reason: '检测到桌面端工程 package.json 包含本地联调依赖（file:.yalc / file:../ / link: / .tgz）',
        });
      }
    }
    const cargoTomlPath = path.join(targets.desktopDir, 'src-tauri', 'Cargo.toml');
    if (fs.existsSync(cargoTomlPath)) {
      const uncommented = stripTomlInlineComments(fs.readFileSync(cargoTomlPath, 'utf8'));
      if (/\bpath\s*=\s*["']\.\.\//.test(uncommented)) {
        hits.push({
          file: toPosix(cargoTomlPath),
          reason: '检测到桌面端 src-tauri/Cargo.toml 包含本地相对路径联调依赖 (path = "../")',
        });
      }
    }
  }

  if (keepPortalWeb && targets.portalWebDir && fs.existsSync(targets.portalWebDir)) {
    const pkgPath = path.join(targets.portalWebDir, 'package.json');
    if (fs.existsSync(pkgPath)) {
      const content = fs.readFileSync(pkgPath, 'utf8');
      if (/file:\.yalc\/|file:\.\.\/|link:|yalc:|file:[^"]*\.tgz/.test(content)) {
        hits.push({
          file: toPosix(pkgPath),
          reason: '检测到企业官网门户工程 package.json 包含本地联调依赖（file:.yalc / file:../ / link: / .tgz）',
        });
      }
    }
  }

  if (hits.length === 0) {
    return { blocked: false, bypassed: false, hits: [] };
  }
  return {
    blocked: !allowPrerelease,
    bypassed: Boolean(allowPrerelease),
    hits,
  };
}

function matchesSubPath(relPosixPath, subPath) {
  const clean = String(subPath || '').replaceAll('\\', '/').replace(/^\/+|\/+$/g, '');
  if (!clean) return false;
  const target = `/${clean}`;
  return relPosixPath === target || relPosixPath.startsWith(`${target}/`);
}

function stripExtensionAnchors(content, ext, stripMarkerIds, stripPatterns) {
  let working = content;
  if (stripMarkerIds.length > 0) {
    if (ext === '.xml') {
      working = stripXmlMarkerBlocks(working, stripMarkerIds);
    } else if (ext === '.yml' || ext === '.yaml' || ext === '.toml' || ext === '.template' || ext === '.conf') {
      working = stripYamlMarkerBlocks(working, stripMarkerIds);
    } else if (ext === '.vue') {
      working = stripJsMarkerBlocks(working, stripMarkerIds);
      working = stripXmlMarkerBlocks(working, stripMarkerIds);
    } else if (
      ext === '.java' ||
      ext === '.js' ||
      ext === '.mjs' ||
      ext === '.cjs' ||
      ext === '.ts' ||
      ext === '.mts' ||
      ext === '.jsx' ||
      ext === '.tsx' ||
      ext === '.dart' ||
      ext === '.rs'
    ) {
      working = stripJsMarkerBlocks(working, stripMarkerIds);
    }
  }
  for (const pat of stripPatterns) {
    if (typeof pat === 'string') {
      working = working.replaceAll(pat, '');
    } else if (pat instanceof RegExp) {
      const globalPat = pat.global ? new RegExp(pat.source, pat.flags) : new RegExp(pat.source, `${pat.flags}g`);
      working = working.replace(globalPat, '');
    }
  }
  return working;
}

function countAnchorsInDir(
  dir,
  anchors,
  counts,
  { skipSubDirs = [], stripMarkerIds = [], stripPatterns = [], baseDir = dir } = {},
) {
  if (!dir || !fs.existsSync(dir)) return;
  const rootPosix = toPosix(path.resolve(baseDir || dir)).replace(/\/+$/, '');
  const ignoreDirs = new Set([
    '.git',
    'node_modules',
    'target',
    'dist',
    '.yalc',
    '.idea',
    '.turbo',
    'docs',
    'logs',
    'tmp',
    '.agents',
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
  for (const file of walkFiles(dir, ignoreDirs)) {
    const absPosix = toPosix(path.resolve(file));
    const relPosix = absPosix.startsWith(`${rootPosix}/`) ? `/${absPosix.slice(rootPosix.length + 1)}` : absPosix;
    const base = path.basename(absPosix);
    if (
      absPosix.includes('/scripts/customize/') ||
      base === 'pnpm-lock.yaml' ||
      base === 'yalc.lock' ||
      base === 'application-local.yml' ||
      base === 'application-cloud-local.yml' ||
      base === '.env.local' ||
      base === '.env.development.local' ||
      base === '.env.production.local' ||
      APP_IGNORED_FILES.has(base) ||
      isDesktopGeneratedOrSensitivePath(absPosix, base) ||
      /^GeneratedPluginRegistrant\./.test(base) ||
      relPosix === '/src/pages.json' ||
      relPosix === '/src/manifest.json' ||
      relPosix === '/src/types/uni-pages.d.ts'
    ) {
      continue;
    }
    if (skipSubDirs.some(sub => matchesSubPath(relPosix, sub))) {
      continue;
    }
    const ext = path.extname(file).toLowerCase();
    if (!CODE_AND_BUILD_EXTS.has(ext)) continue;
    let content = fs.readFileSync(file, 'utf8');
    content = stripExtensionAnchors(content, ext, stripMarkerIds, stripPatterns);
    if (ext === '.xml') {
      content = content.replace(/<!--[\s\S]*?-->/g, '');
    }
    for (const anchor of anchors) {
      let idx = content.indexOf(anchor);
      while (idx !== -1) {
        counts[anchor] += 1;
        idx = content.indexOf(anchor, idx + anchor.length);
      }
    }
  }
}

/**
 * 统计代码与构建文件中上游底座关键标识频次，用于改造前后完整性比对。
 * 支持传入路径数组（全量锚点）或分端目标对象（按拟保留形态精准采样，防止合法裁剪误报）。
 *
 * @param {string[]|{ serverDir?: string, adminWebDir?: string, adminWebVbenDir?: string, mpDir?: string, appDir?: string, desktopDir?: string, portalWebDir?: string, serverMode?: string, keepServer?: boolean, keepCloud?: boolean, keepAdminWeb?: boolean, keepAdminWebVben?: boolean, keepMp?: boolean, keepApp?: boolean, keepDesktop?: boolean, keepPortalWeb?: boolean, prunedExtensionSpecs?: Array<object>, prunedSharedAssets?: Array<object> }} scanSpec 待扫描目录列表或分端目标
 * @returns {Record<string, number>} 各底座锚点出现总次数
 */
export function captureFoundationSnapshot(scanSpec) {
  if (Array.isArray(scanSpec)) {
    const counts = Object.fromEntries(ALL_FOUNDATION_ANCHORS.map(k => [k, 0]));
    for (const dir of scanSpec) {
      countAnchorsInDir(dir, ALL_FOUNDATION_ANCHORS, counts);
    }
    return counts;
  }

  const counts = {};
  const initKeys = keys => {
    for (const k of keys) {
      counts[k] = counts[k] ?? 0;
    }
  };
  const keepServer = scanSpec.keepServer !== false && Boolean(scanSpec.serverDir);
  const keepCloud = scanSpec.keepCloud !== undefined ? scanSpec.keepCloud : scanSpec.serverMode === 'cloud' || scanSpec.serverMode === 'both';
  const keepAdminWeb = scanSpec.keepAdminWeb !== false && Boolean(scanSpec.adminWebDir);
  const keepAdminWebVben = Boolean(scanSpec.keepAdminWebVben) && Boolean(scanSpec.adminWebVbenDir);
  const keepMp = Boolean(scanSpec.keepMp) && Boolean(scanSpec.mpDir);
  const keepApp = Boolean(scanSpec.keepApp) && Boolean(scanSpec.appDir);
  const keepDesktop = Boolean(scanSpec.keepDesktop) && Boolean(scanSpec.desktopDir);
  const keepPortalWeb = Boolean(scanSpec.keepPortalWeb) && Boolean(scanSpec.portalWebDir);
  const prunedSpecs = Array.isArray(scanSpec.prunedExtensionSpecs) ? scanSpec.prunedExtensionSpecs : [];
  const prunedSharedAssets = Array.isArray(scanSpec.prunedSharedAssets) ? scanSpec.prunedSharedAssets : [];
  const stripMarkerIds = collectExtensionExclusionMarkerIds(prunedSpecs, prunedSharedAssets);
  const stripPatterns = collectExtensionExclusionPatterns(prunedSpecs, prunedSharedAssets);

  if (keepServer) {
    const srvAnchors = keepCloud ? [...SERVER_BOOT_ANCHORS, ...SERVER_CLOUD_ANCHORS] : [...SERVER_BOOT_ANCHORS];
    initKeys(srvAnchors);
    const baseSkipSubs = keepCloud ? [] : ['/ateng-solid-cloud/', '/deploy/nacos/'];
    countAnchorsInDir(scanSpec.serverDir, srvAnchors, counts, {
      skipSubDirs: [...baseSkipSubs, ...collectExtensionExclusionPaths(prunedSpecs, 'server', prunedSharedAssets)],
      stripMarkerIds,
      stripPatterns,
    });
  }
  if (keepAdminWeb) {
    initKeys(ADMIN_WEB_ANCHORS);
    countAnchorsInDir(scanSpec.adminWebDir, ADMIN_WEB_ANCHORS, counts, {
      skipSubDirs: collectExtensionExclusionPaths(prunedSpecs, 'adminWeb', prunedSharedAssets),
      stripMarkerIds,
      stripPatterns,
    });
  }
  if (keepAdminWebVben) {
    initKeys(ADMIN_WEB_VBEN_ANCHORS);
    countAnchorsInDir(path.join(scanSpec.adminWebVbenDir, 'apps'), ADMIN_WEB_VBEN_ANCHORS, counts, {
      skipSubDirs: collectExtensionExclusionPaths(prunedSpecs, 'adminWebVben', prunedSharedAssets),
      stripMarkerIds,
      stripPatterns,
      baseDir: scanSpec.adminWebVbenDir,
    });
  }
  if (keepMp) {
    initKeys(MP_ANCHORS);
    countAnchorsInDir(scanSpec.mpDir, MP_ANCHORS, counts, {
      skipSubDirs: collectExtensionExclusionPaths(prunedSpecs, 'mp', prunedSharedAssets),
      stripMarkerIds,
      stripPatterns,
    });
  }
  if (keepApp) {
    initKeys(APP_ANCHORS);
    countAnchorsInDir(scanSpec.appDir, APP_ANCHORS, counts, {
      skipSubDirs: collectExtensionExclusionPaths(prunedSpecs, 'app', prunedSharedAssets),
      stripMarkerIds,
      stripPatterns,
    });
  }
  if (keepDesktop) {
    initKeys(DESKTOP_ANCHORS);
    const desktopSkipSubDirs = collectExtensionExclusionPaths(prunedSpecs, 'desktop', prunedSharedAssets);
    const hasPrunedDesktopExt = prunedSpecs.some(
      spec =>
        (spec?.desktop?.moduleDirs?.length || 0) > 0 ||
        (spec?.desktop?.extraPaths?.length || 0) > 0,
    );
    if (hasPrunedDesktopExt) {
      // 任一桌面扩展被裁剪时 adapters/desktop.mjs 会删除总集成测试（内含 react / @tauri-apps/api 引用），须前置预排除
      desktopSkipSubDirs.push('/test/modules/all-extensions-integration.test.tsx');
    }
    // 裁剪桌面独占依赖（如 workspace 的 @tiptap/react）时会移除含锚点子串的依赖名，须同步预剥离防误报
    const desktopDepPatterns = prunedSpecs.flatMap(spec =>
      (spec?.desktop?.packageDependencies || []).map(dep => `"${dep}"`),
    );
    countAnchorsInDir(scanSpec.desktopDir, DESKTOP_ANCHORS, counts, {
      skipSubDirs: desktopSkipSubDirs,
      stripMarkerIds,
      stripPatterns: [...stripPatterns, ...desktopDepPatterns],
    });
  }
  if (keepPortalWeb) {
    initKeys(PORTAL_WEB_ANCHORS);
    countAnchorsInDir(scanSpec.portalWebDir, PORTAL_WEB_ANCHORS, counts, {
      skipSubDirs: [],
      stripMarkerIds,
      stripPatterns,
    });
  }
  return counts;
}

/**
 * 校验改造前后上游底座引用完整性（严禁任意底座引用减少）。
 *
 * @param {Record<string, number>} before 改造前快照
 * @param {Record<string, number>} after 改造后快照
 * @returns {{ ok: boolean, diffs: Array<{ anchor: string, before: number, after: number }> }} 校验结论
 */
export function verifyFoundationIntegrity(before, after) {
  const diffs = [];
  for (const anchor of Object.keys(before)) {
    const b = before[anchor] ?? 0;
    const a = after[anchor] ?? 0;
    if (a < b) {
      diffs.push({ anchor, before: b, after: a });
    }
  }
  return {
    ok: diffs.length === 0,
    diffs,
  };
}

function shouldScanTextFile(filePath, keepCustomizer, mode = 'full') {
  const posix = toPosix(filePath);
  const base = path.basename(posix);
  if (
    base === 'LICENSE' ||
    base === 'NOTICE' ||
    base === 'cspell.json' ||
    base === 'pnpm-lock.yaml' ||
    base === 'yalc.lock' ||
    base === 'application-local.yml' ||
    base === 'application-cloud-local.yml' ||
    base === '.env.local' ||
    base === '.env.development.local' ||
    base === '.env.production.local' ||
    APP_IGNORED_FILES.has(base) ||
    isDesktopGeneratedOrSensitivePath(posix, base) ||
    /^GeneratedPluginRegistrant\./.test(base) ||
    posix.endsWith('.iml')
  ) {
    return false;
  }
  if (
    /\/(?:packages\/(?:@core|effects|icons|locales|styles|types|utils|constants|stores|preferences)|internal|scripts\/vsh)\//.test(
      posix,
    )
  ) {
    return false;
  }
  if (mode === 'brand' && posix.includes('/docs/')) {
    return false;
  }
  if (posix.includes('/docs/upstream-reference/') || posix.includes('/scripts/customize/') || posix.includes('/.agents/skills/project-customize/') || posix.endsWith('/scripts/customize.sh') || posix.includes('/public/file-viewer/')) {
    return false;
  }
  if (keepCustomizer && posix.includes('/scripts/customize')) {
    return false;
  }
  const ext = path.extname(base).toLowerCase();
  return TEXT_SCAN_EXTS.has(ext) || base.startsWith('.env') || base === 'commit-msg' || base === 'pre-commit' || base === 'pre-push';
}

/**
 * 扫描脱壳后的目标工作区，检查是否存在白名单外的原厂项目特征残留。
 *
 * @param {string[]} scanDirs 目标目录集合
 * @param {object} identity 派生标识对象
 * @param {object} [options] { keepCustomizer?: boolean }
 * @returns {Array<{ file: string, line: number, match: string }>} 残留命中列表
 */
export function scanResiduals(scanDirs, identity, options = {}) {
  const hits = [];
  const ignoreDirs = new Set([
    '.git',
    'node_modules',
    'target',
    'dist',
    '.yalc',
    '.idea',
    '.turbo',
    'logs',
    'tmp',
    'playwright-report',
    'test-results',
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
  const keepCustomizer = Boolean(options.keepCustomizer);

  const fullChecks = [
    /\bateng-solid\b/g,
    /ateng-solid-portal-web\b/g,
    /\bateng_solid\b/g,
    /\bateng_solid_app\b/g,
    /ateng_solid_desktop(?:_lib)?\b/g,
    /io\.github\.atengk\.solid\b/g,
    /io\/github\/atengk\/solid\b/g,
    /\bateng\.solid\b/g,
    /atengk\/ateng-solid\b/g,
    /\bAteng Solid\b/g,
    /@ateng-solid\/web-solid\b/g,
    /\bapps\/web-solid\b/g,
    /\bsolid-vben-/g,
    /(?<![-a-zA-Z0-9_])solid-mp(?![a-zA-Z0-9_])/g,
    /(?<![-a-zA-Z0-9_])solid[-_]app(?![a-zA-Z0-9_])/g,
    /(?<![-a-zA-Z0-9_])solid[-_]desktop(?![a-zA-Z0-9_])/g,
    /(?<![-.a-zA-Z0-9_])solid[-_]portal(?![a-zA-Z0-9_])/g,
    /\batengsolid\b/g,
    /\batengsoliddesktop\b/gi,
    /(?<![-.\w])solid-ext-[a-z0-9-]+(?![-.\w])/g,
    /\bateng-solid-vben-storage-key\b/g,
    /\bSOLID_[A-Z0-9_]+\b/g,
    /\b(?:SolidApplication|SolidConstants|SolidTenantProperties|SolidAuthProperties|SolidSystemProperties|SolidDataPermissionHandler|SolidUserRolePermissionLoader|SolidOperateLogStorageProvider|SolidOperateLogStorageProviderTest|SolidDataPermissionHandlerTest|SolidSecurityAutoConfiguration|SolidSecurityWebMvcConfigurer|SolidSecuritySpiTest|SolidCloudGatewayApplication|SolidCloudAuthApplication|SolidCloudSystemApplication)\b/g,
    /Ateng@Test2026/g,
  ];
  const extClassSuffixes = Array.isArray(identity.extensionClassSuffixes) ? identity.extensionClassSuffixes : [];
  if (extClassSuffixes.length > 0) {
    const escapedSuffixes = extClassSuffixes.map(s => escapeRegExp(s));
    fullChecks.push(new RegExp(`\\bSolid(?:${escapedSuffixes.join('|')})\\b`, 'g'));
  }
  const commonChecks = identity.initPassword !== 'Ateng@2026' ? [/Ateng@2026/g] : [];

  const checks = identity.mode === 'full' ? [...fullChecks, ...commonChecks] : commonChecks;
  if (identity.mode === 'full' && identity.redisKeyPrefix !== 'solid:') {
    checks.push(/(?<![a-zA-Z0-9_-])solid:(?!\/\/)/g);
  }

  for (const dir of scanDirs) {
    if (!dir || !fs.existsSync(dir)) continue;
    for (const file of walkFiles(dir, ignoreDirs)) {
      if (!shouldScanTextFile(file, keepCustomizer, identity.mode)) continue;
      const lines = fs.readFileSync(file, 'utf8').split(/\r?\n/);
      for (let idx = 0; idx < lines.length; idx += 1) {
        const lineText = lines[idx].replace(PROTECTED_BASE_IMAGE_REGEX, '');
        for (const regex of checks) {
          regex.lastIndex = 0;
          const m = regex.exec(lineText);
          if (m) {
            hits.push({
              file: toPosix(file),
              line: idx + 1,
              match: m[0],
            });
          }
        }
      }
    }
  }
  return hits;
}
