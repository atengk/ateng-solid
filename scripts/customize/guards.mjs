/**
 * 前置安全防呆门禁（Git 洁净度、未锁版底座阻断）与事后双红线自检守卫（零第三方依赖）。
 *
 * @author Ateng
 * @since 2026-11-29
 */

import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { toPosix, walkFiles } from './fs-ops.mjs';

const FOUNDATION_ANCHORS = [
  'ateng-boot-bom',
  'io.github.atengk.boot.',
  'ateng.boot.',
  '@atengk/core',
  '@atengk/vue',
  '@atengk/element-plus',
  'AtengTable',
  'ATENG_PRO_LAYOUT_KEY',
];

const CODE_AND_BUILD_EXTS = new Set([
  '.java',
  '.xml',
  '.yml',
  '.yaml',
  '.sql',
  '.ts',
  '.vue',
  '.css',
  '.html',
  '.json',
]);

const TEXT_SCAN_EXTS = new Set([
  '.java',
  '.xml',
  '.yml',
  '.yaml',
  '.sql',
  '.ts',
  '.js',
  '.mjs',
  '.vue',
  '.css',
  '.html',
  '.json',
  '.md',
  '.txt',
  '.sh',
  '.toml',
  '.example',
  '.development',
  '.production',
  '.properties',
]);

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
 * 探测上游底座未锁版联调依赖（-SNAPSHOT / file:.yalc / link: / .tgz）。
 *
 * @param {{ serverDir?: string, adminWebDir?: string }} targets 端目录集合
 * @param {boolean} [allowPrerelease] 是否放行未锁版底座
 * @returns {{ blocked: boolean, bypassed: boolean, hits: Array<{ file: string, reason: string }> }} 检查结果
 */
export function checkPrereleaseFoundation(targets, allowPrerelease = false) {
  const hits = [];
  if (targets.serverDir && fs.existsSync(targets.serverDir)) {
    const pomFiles = walkFiles(targets.serverDir).filter(f => path.basename(f) === 'pom.xml');
    for (const pom of pomFiles) {
      const content = fs.readFileSync(pom, 'utf8');
      if (/<ateng-(?:boot|cloud)\.version>[^<]*-SNAPSHOT<\/ateng-(?:boot|cloud)\.version>/.test(content)) {
        hits.push({
          file: toPosix(pom),
          reason: '检测到 <ateng-boot.version>/<ateng-cloud.version> 仍为 -SNAPSHOT 联调版本',
        });
      }
      if (/<artifactId>ateng-(?:boot|cloud)-[a-z0-9-]+<\/artifactId>\s*<version>[^<]*-SNAPSHOT<\/version>/.test(content)) {
        hits.push({
          file: toPosix(pom),
          reason: '检测到底座子模块直接依赖 -SNAPSHOT 版本',
        });
      }
    }
  }

  if (targets.adminWebDir && fs.existsSync(targets.adminWebDir)) {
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

  if (hits.length === 0) {
    return { blocked: false, bypassed: false, hits: [] };
  }
  return {
    blocked: !allowPrerelease,
    bypassed: Boolean(allowPrerelease),
    hits,
  };
}

/**
 * 统计代码与构建文件中上游底座关键标识频次，用于改造前后完整性比对。
 *
 * @param {string[]} scanDirs 待扫描目录列表
 * @returns {Record<string, number>} 各底座锚点出现总次数
 */
export function captureFoundationSnapshot(scanDirs) {
  const counts = Object.fromEntries(FOUNDATION_ANCHORS.map(k => [k, 0]));
  const ignoreDirs = new Set([
    '.git',
    'node_modules',
    'target',
    'dist',
    '.yalc',
    '.idea',
    'docs',
    'logs',
    'tmp',
    '.agents',
  ]);

  for (const dir of scanDirs) {
    if (!dir || !fs.existsSync(dir)) continue;
    for (const file of walkFiles(dir, ignoreDirs)) {
      const posix = toPosix(file);
      if (posix.includes('/scripts/customize/')) continue;
      if (!CODE_AND_BUILD_EXTS.has(path.extname(file).toLowerCase())) continue;
      const content = fs.readFileSync(file, 'utf8');
      for (const anchor of FOUNDATION_ANCHORS) {
        let idx = content.indexOf(anchor);
        while (idx !== -1) {
          counts[anchor] += 1;
          idx = content.indexOf(anchor, idx + anchor.length);
        }
      }
    }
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
  for (const anchor of FOUNDATION_ANCHORS) {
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
    base === 'pnpm-lock.yaml' ||
    base === 'yalc.lock' ||
    base === 'application-local.yml' ||
    base === '.env.local' ||
    posix.endsWith('.iml')
  ) {
    return false;
  }
  if (mode === 'brand' && posix.includes('/docs/')) {
    return false;
  }
  if (posix.includes('/docs/upstream-reference/') || posix.includes('/scripts/customize/') || posix.includes('/.agents/skills/project-customize/') || posix.endsWith('/scripts/customize.sh')) {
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
  const ignoreDirs = new Set(['.git', 'node_modules', 'target', 'dist', '.yalc', '.idea', 'logs', 'tmp']);
  const keepCustomizer = Boolean(options.keepCustomizer);

  const fullChecks = [
    /\bateng-solid\b/g,
    /\bateng_solid\b/g,
    /io\.github\.atengk\.solid\b/g,
    /io\/github\/atengk\/solid\b/g,
    /\bateng\.solid\b/g,
    /atengk\/ateng-solid\b/g,
    /\bSOLID_[A-Z0-9_]+\b/g,
    /\b(?:SolidApplication|SolidConstants|SolidTenantProperties|SolidAuthProperties|SolidSystemProperties|SolidDataPermissionHandler|SolidUserRolePermissionLoader|SolidOperateLogStorageProvider|SolidOperateLogStorageProviderTest|SolidDataPermissionHandlerTest)\b/g,
    /Ateng@Test2026/g,
  ];
  const commonChecks = identity.initPassword !== 'Ateng@2026' ? [/Ateng@2026/g] : [];

  const checks = identity.mode === 'full' ? [...fullChecks, ...commonChecks] : commonChecks;
  if (identity.mode === 'full' && identity.redisKeyPrefix !== 'solid:') {
    checks.push(/(?<![a-zA-Z0-9_-])solid:/g);
  }

  for (const dir of scanDirs) {
    if (!dir || !fs.existsSync(dir)) continue;
    for (const file of walkFiles(dir, ignoreDirs)) {
      if (!shouldScanTextFile(file, keepCustomizer, identity.mode)) continue;
      const lines = fs.readFileSync(file, 'utf8').split(/\r?\n/);
      for (let idx = 0; idx < lines.length; idx += 1) {
        const lineText = lines[idx];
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
