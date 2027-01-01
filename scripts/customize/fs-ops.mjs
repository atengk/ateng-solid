/**
 * 安全文件系统操作器、上游底座哨兵保护替换及 YAML 嵌套块重组工具（零第三方依赖）。
 *
 * @author Ateng
 * @since 2026-11-29
 */

import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

/**
 * 将路径分隔符统一归一化为 POSIX 正斜杠。
 *
 * @param {string} targetPath 路径字符串
 * @returns {string} POSIX 风格路径
 */
export function toPosix(targetPath) {
  return String(targetPath).replaceAll('\\', '/');
}

/**
 * 规范化文本行尾为 LF（仅作用于受管文本写入，防止 Windows CRLF 破坏 Shell 与 CI 校验）。
 *
 * @param {string} text 原始文本
 * @returns {string} LF 换行文本
 */
export function normalizeLf(text) {
  return text.replace(/\r\n/g, '\n');
}

/**
 * 演练/落盘统一文件操作记录器。
 */
export class OpRecorder {
  /**
   * @param {string} workspaceRoot 操作根路径
   * @param {boolean} dryRun 是否演练模式（true 时绝不写入磁盘）
   */
  constructor(workspaceRoot, dryRun = false) {
    this.workspaceRoot = path.resolve(workspaceRoot);
    this.dryRun = Boolean(dryRun);
    this.dirRenames = [];
    this.fileRenames = [];
    this.fileUpdates = new Set();
    this.fileCreates = new Set();
    this.fileDeletes = new Set();
    this.dirDeletes = new Set();
    this.gitActions = [];
    this.virtualTexts = new Map();
  }

  rel(targetPath) {
    return toPosix(path.relative(this.workspaceRoot, path.resolve(targetPath))) || '.';
  }

  /**
   * 判断目标文件或目录在当前操作视图（含 dry-run 虚拟删除/新建态）下是否仍存活。
   *
   * @param {string} targetPath 目标路径
   * @returns {boolean} 是否存活
   */
  isAlive(targetPath) {
    const abs = path.resolve(targetPath);
    const relPath = this.rel(abs);
    if (this.fileDeletes.has(relPath) || this.dirDeletes.has(relPath)) {
      return false;
    }
    for (const delDir of this.dirDeletes) {
      if (delDir === '.') return false;
      if (relPath.startsWith(`${delDir}/`)) {
        return false;
      }
    }
    if (this.virtualTexts.has(abs)) {
      return true;
    }
    return fs.existsSync(abs);
  }

  readText(filePath) {
    const abs = path.resolve(filePath);
    if (this.virtualTexts.has(abs)) {
      return this.virtualTexts.get(abs);
    }
    return fs.readFileSync(abs, 'utf8');
  }

  writeText(filePath, rawContent, { isNew = false } = {}) {
    const abs = path.resolve(filePath);
    const content = normalizeLf(rawContent);
    const existed = this.virtualTexts.has(abs) || fs.existsSync(abs);
    if (existed) {
      const prev = normalizeLf(this.readText(abs));
      if (prev === content) {
        return false;
      }
    }
    if (this.dryRun) {
      this.virtualTexts.set(abs, content);
    } else {
      fs.mkdirSync(path.dirname(abs), { recursive: true });
      fs.writeFileSync(abs, content, 'utf8');
    }
    const r = this.rel(abs);
    if (!existed || isNew) {
      this.fileCreates.add(r);
    } else {
      this.fileUpdates.add(r);
    }
    return true;
  }

  copyBinary(srcPath, destPath) {
    const absSrc = path.resolve(srcPath);
    const absDest = path.resolve(destPath);
    const existed = fs.existsSync(absDest);
    if (!this.dryRun) {
      fs.mkdirSync(path.dirname(absDest), { recursive: true });
      fs.copyFileSync(absSrc, absDest);
    }
    const r = this.rel(absDest);
    if (existed) {
      this.fileUpdates.add(r);
    } else {
      this.fileCreates.add(r);
    }
  }

  renameFile(fromPath, toPath) {
    const absFrom = path.resolve(fromPath);
    const absTo = path.resolve(toPath);
    if (absFrom === absTo) return;
    if (!this.dryRun) {
      fs.mkdirSync(path.dirname(absTo), { recursive: true });
      fs.renameSync(absFrom, absTo);
    } else if (this.virtualTexts.has(absFrom)) {
      this.virtualTexts.set(absTo, this.virtualTexts.get(absFrom));
      this.virtualTexts.delete(absFrom);
    }
    this.fileRenames.push({ from: this.rel(absFrom), to: this.rel(absTo) });
  }

  renameDir(fromDir, toDir) {
    const absFrom = path.resolve(fromDir);
    const absTo = path.resolve(toDir);
    if (absFrom === absTo || !fs.existsSync(absFrom)) return;
    if (!this.dryRun) {
      fs.mkdirSync(path.dirname(absTo), { recursive: true });
      fs.renameSync(absFrom, absTo);
    }
    this.dirRenames.push({ from: this.rel(absFrom), to: this.rel(absTo) });
  }

  deleteFile(filePath) {
    const abs = path.resolve(filePath);
    if (!fs.existsSync(abs) && !this.virtualTexts.has(abs)) return;
    if (!this.dryRun) {
      fs.rmSync(abs, { force: true });
    } else {
      this.virtualTexts.delete(abs);
    }
    this.fileDeletes.add(this.rel(abs));
  }

  deleteDir(dirPath) {
    const abs = path.resolve(dirPath);
    if (!fs.existsSync(abs)) return;
    if (!this.dryRun) {
      fs.rmSync(abs, { recursive: true, force: true });
    }
    this.dirDeletes.add(this.rel(abs));
  }

  recordGitAction(action) {
    this.gitActions.push(action);
  }

  summary() {
    return {
      dirRenames: [...this.dirRenames],
      fileRenames: [...this.fileRenames],
      fileUpdatesCount: this.fileUpdates.size + this.fileCreates.size,
      fileDeletes: Array.from(this.fileDeletes).sort(),
      dirDeletes: Array.from(this.dirDeletes).sort(),
      gitActions: [...this.gitActions],
    };
  }
}

/**
 * 递归列出目录下所有符合过滤条件的普通文件（跳过忽略目录）。
 *
 * @param {string} rootDir 起始目录
 * @param {Set<string>} [ignoreDirs] 跳过目录名集合
 * @returns {string[]} 绝对文件路径列表
 */
export function walkFiles(
  rootDir,
  ignoreDirs = new Set([
    '.git',
    'node_modules',
    'target',
    'dist',
    '.yalc',
    '.idea',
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
  ]),
) {
  if (!fs.existsSync(rootDir)) return [];
  const results = [];
  const stack = [path.resolve(rootDir)];
  while (stack.length > 0) {
    const current = stack.pop();
    const entries = fs.readdirSync(current, { withFileTypes: true });
    for (const entry of entries) {
      const fullPath = path.join(current, entry.name);
      if (entry.isDirectory()) {
        if (!ignoreDirs.has(entry.name)) {
          stack.push(fullPath);
        }
      } else if (entry.isFile()) {
        results.push(fullPath);
      }
    }
  }
  results.sort();
  return results;
}

/**
 * 迁移 Java 目录树下的所有文件至新包目录，并清理源目录下变空的父文件夹。
 *
 * @param {string} srcRoot Java 源码根（如 .../src/main/java）
 * @param {string} oldSubPath 旧包相对路径（如 io/github/atengk/solid）
 * @param {string} newSubPath 新包相对路径（如 com/acme/erp）
 * @param {OpRecorder} ops 文件操作器
 */
export function moveJavaPackageTree(srcRoot, oldSubPath, newSubPath, ops) {
  const fromBase = path.join(srcRoot, oldSubPath);
  const toBase = path.join(srcRoot, newSubPath);
  if (!fs.existsSync(fromBase) || path.resolve(fromBase) === path.resolve(toBase)) {
    return;
  }

  const files = walkFiles(fromBase, new Set());
  if (!ops.dryRun) {
    for (const file of files) {
      const rel = path.relative(fromBase, file);
      const target = path.join(toBase, rel);
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.renameSync(file, target);
    }
    // 清理空目录并防止残留半截旧路径（如 io/github/atengk）
    pruneEmptyDirs(fromBase, srcRoot);
  }
  ops.dirRenames.push({ from: ops.rel(fromBase), to: ops.rel(toBase) });
}

function pruneEmptyDirs(dirPath, stopAtRoot) {
  const absStop = path.resolve(stopAtRoot);
  const stack = [path.resolve(dirPath)];
  const visited = [];
  while (stack.length > 0) {
    const cur = stack.pop();
    if (!fs.existsSync(cur)) continue;
    visited.push(cur);
    for (const entry of fs.readdirSync(cur, { withFileTypes: true })) {
      if (entry.isDirectory()) {
        stack.push(path.join(cur, entry.name));
      }
    }
  }
  // 自底向上删除空目录
  visited.sort((a, b) => b.length - a.length);
  for (const dir of visited) {
    if (fs.existsSync(dir) && fs.readdirSync(dir).length === 0) {
      fs.rmdirSync(dir);
    }
  }
  let parent = path.dirname(path.resolve(dirPath));
  while (parent.startsWith(absStop) && parent !== absStop) {
    if (fs.existsSync(parent) && fs.readdirSync(parent).length === 0) {
      fs.rmdirSync(parent);
      parent = path.dirname(parent);
    } else {
      break;
    }
  }
}

/**
 * 构建上游底座只读保护正则列表（先隔离再还原，彻底阻断误伤）。
 *
 * @param {boolean} [replaceAuthor] 是否允许改写存量 @author Ateng
 * @returns {RegExp[]} 保护正则数组
 */
function buildProtectionPatterns(replaceAuthor = false) {
  const patterns = [
    // 1. Maven POM 中引用上游底座依赖与版本块
    /<dependency>\s*<groupId>io\.github\.atengk<\/groupId>\s*<artifactId>ateng-(?:boot|cloud)-[a-z0-9-]+<\/artifactId>[\s\S]*?<\/dependency>/g,
    /<ateng-(?:boot|cloud)\.version>[^<]*<\/ateng-(?:boot|cloud)\.version>/g,
    // 2. Java / 资源路径中的上游底座包名与点分配置键
    /io\.github\.atengk\.(?:boot|cloud)(?:\.[a-zA-Z0-9_.*-]+)*/g,
    /io\/github\/atengk\/(?:boot|cloud)(?:\/[a-zA-Z0-9_.-]+)*/g,
    /\bateng\.(?:boot|cloud)(?:\.[a-zA-Z0-9_*-]+)*/g,
    // 3. 前端底座 npm 包、yalc、Vite chunk 与框架标识符
    /@atengk\/[a-z0-9-]+/g,
    /\.yalc\/@atengk/g,
    /\bvendor-ateng-ui\b/g,
    /\bATENG_PRO_LAYOUT_KEY\b/g,
    /\batengUiScopedHash\b/g,
    /\bAteng[A-Z][A-Za-z0-9]*\b/g,
    // 4. VBen 生态内部框架包命名空间
    /@vben(?:-core)?\/[a-z0-9-]+/g,
    // 5. 上游底座产品、仓库 URL 与通用容器基础运行镜像（只读保护，确保下游 docker build 开箱拉取）
    /(?:ghcr\.io|registry\.cn-chengdu\.aliyuncs\.com)\/atengk\/(?:openjdk21-jre|nginx-unprivileged)[^\s)"'`<>]*/g,
    /https:\/\/github\.com\/atengk\/ateng-(?:boot|cloud|ui)[^\s)"'`<>]*/g,
    /\batengk\/ateng-(?:boot|cloud|ui)\b/g,
    /\bateng-(?:boot|cloud|ui)(?:-[a-z0-9-]+)*/g,
  ];
  if (!replaceAuthor) {
    patterns.push(/@author\s+Ateng\b/g);
  }
  return patterns;
}

/**
 * 执行带上游底座哨兵隔离的精准文本替换。
 *
 * @param {string} content 原始文本
 * @param {Array<[string|RegExp, string|Function]>} replacements 替换规则列表
 * @param {object} [options] { replaceAuthor?: boolean }
 * @returns {string} 安全替换后的文本
 */
export function safeReplaceWithProtection(content, replacements, options = {}) {
  if (!content) return content;
  const protectedChunks = [];
  let working = content;
  const patterns = buildProtectionPatterns(Boolean(options.replaceAuthor));

  for (const regex of patterns) {
    working = working.replace(regex, match => {
      const idx = protectedChunks.length;
      protectedChunks.push(match);
      return `\uE000__ATENG_PROTECTED_${idx}__\uE001`;
    });
  }

  for (const [pattern, replacement] of replacements) {
    if (typeof pattern === 'string') {
      working = working.replaceAll(pattern, replacement);
    } else {
      working = working.replace(pattern, replacement);
    }
  }

  working = working.replace(/\uE000__ATENG_PROTECTED_(\d+)__\uE001/g, (_full, idxStr) => {
    const idx = Number.parseInt(idxStr, 10);
    return protectedChunks[idx] ?? '';
  });

  return working;
}

/**
 * 将 Spring YAML 中嵌套在 `ateng:` 下的 `  solid:` 块安全抽离并重组为独立顶层配置块（保留 `ateng.boot.*` 完好）。
 *
 * @param {string} yamlContent 原始 YAML 文本
 * @param {string} configPrefix 目标点分前缀（如 acme.erp）
 * @returns {string} 重组后的 YAML 文本
 */
export function rewriteSolidConfigYamlBlock(yamlContent, configPrefix) {
  if (!yamlContent || !configPrefix || configPrefix === 'ateng.solid') {
    return yamlContent;
  }

  const lines = normalizeLf(yamlContent).split('\n');
  let atengStart = -1;
  let atengEnd = lines.length;
  for (let i = 0; i < lines.length; i += 1) {
    if (/^ateng:\s*(?:#.*)?$/.test(lines[i])) {
      atengStart = i;
      for (let j = i + 1; j < lines.length; j += 1) {
        if (/^[a-zA-Z0-9_-]+:/.test(lines[j])) {
          atengEnd = j;
          break;
        }
      }
      break;
    }
  }

  if (atengStart === -1) {
    return yamlContent;
  }

  let solidLineIdx = -1;
  for (let i = atengStart + 1; i < atengEnd; i += 1) {
    if (/^ {2}solid:\s*(?:#.*)?$/.test(lines[i])) {
      solidLineIdx = i;
      break;
    }
  }

  if (solidLineIdx === -1) {
    return yamlContent;
  }

  let solidEndIdx = atengEnd;
  for (let i = solidLineIdx + 1; i < atengEnd; i += 1) {
    const line = lines[i];
    if (line.trim() === '') continue;
    // 命中同级或更外层键（例如 2 空格的 `  boot:` 或 0 空格的顶层键）
    if (/^ {0,2}[^\s#]/.test(line)) {
      solidEndIdx = i;
      break;
    }
  }

  // 回退剥离块尾空行，防止吞掉后续段落间距
  let bodyEndIdx = solidEndIdx;
  while (bodyEndIdx > solidLineIdx + 1 && lines[bodyEndIdx - 1].trim() === '') {
    bodyEndIdx -= 1;
  }

  const capturedBody = lines.slice(solidLineIdx + 1, bodyEndIdx).map(line => {
    if (line.trim() === '') return '';
    return line.startsWith('    ') ? line.slice(4) : line.replace(/^ +/, '');
  });

  // 移除 `  solid:` 及块体
  const remaining = [...lines.slice(0, solidLineIdx), ...lines.slice(bodyEndIdx)];

  // 若移除后 `ateng:` 下完全为空（仅剩注释或空行），清理空 `ateng:` 键
  const atengContentAfter = remaining.slice(atengStart + 1, atengEnd - (bodyEndIdx - solidLineIdx));
  const hasRealChild = atengContentAfter.some(l => l.trim() !== '' && !l.trim().startsWith('#'));
  let cleaned = remaining;
  if (!hasRealChild) {
    const removeEnd = atengStart + 1 + atengContentAfter.length;
    cleaned = [...remaining.slice(0, atengStart), ...remaining.slice(removeEnd)];
  }

  // 构建新顶层块
  const parts = configPrefix.split('.');
  const newBlockLines = [];
  parts.forEach((seg, idx) => {
    newBlockLines.push(`${'  '.repeat(idx)}${seg}:`);
  });
  const baseIndent = '  '.repeat(parts.length);
  for (const bodyLine of capturedBody) {
    newBlockLines.push(bodyLine === '' ? '' : `${baseIndent}${bodyLine}`);
  }

  // 插入到 top-level `logging:` 之前或文件末尾
  const insertAt = cleaned.findIndex(l => /^logging:\s*(?:#.*)?$/.test(l));
  if (insertAt !== -1) {
    const before = cleaned.slice(0, insertAt);
    while (before.length > 0 && before.at(-1).trim() === '') {
      before.pop();
    }
    const merged = [...before, '', ...newBlockLines, '', ...cleaned.slice(insertAt)];
    return merged.join('\n');
  }

  while (cleaned.length > 0 && cleaned.at(-1).trim() === '') {
    cleaned.pop();
  }
  return [...cleaned, '', ...newBlockLines].join('\n') + '\n';
}

/**
 * 扫描 Markdown 文本中的 YAML 代码块，将其中的 `ateng.solid` 嵌套配置重组为新顶层前缀。
 *
 * @param {string} mdContent Markdown 原文
 * @param {string} configPrefix 目标配置前缀
 * @returns {string} 重组后的 Markdown 文本
 */
export function rewriteMarkdownYamlBlocks(mdContent, configPrefix) {
  if (!mdContent || !configPrefix || configPrefix === 'ateng.solid') {
    return mdContent;
  }
  return mdContent.replace(/```yaml\n([\s\S]*?)```/g, (_full, body) => {
    const rewritten = rewriteSolidConfigYamlBlock(body, configPrefix).trim();
    return `\`\`\`yaml\n${rewritten}\n\`\`\``;
  });
}

/**
 * 处理单个仓库的 Git Remote 更新、上游指向清理或历史重置。
 *
 * @param {string} repoDir 仓库目录
 * @param {string} repoName 目标仓库名
 * @param {object} id 派生标识对象
 * @param {OpRecorder} ops 操作记录器
 * @param {string[]} warnings 警告输出数组
 */
export function applyGitAction(repoDir, repoName, id, ops, warnings) {
  if (!repoDir || !fs.existsSync(repoDir)) return;
  const gitDir = path.join(repoDir, '.git');
  const hasGit = fs.existsSync(gitDir);

  if (id.options.resetGit || (id.topology === 'monorepo' && repoName === id.projectSlug)) {
    ops.recordGitAction(`RESET_GIT: ${ops.rel(repoDir)} (初始化干净仓库并激活 .githooks)`);
    if (ops.dryRun) return;
    if (hasGit) {
      fs.rmSync(gitDir, { recursive: true, force: true });
    }
    execFileSync('git', ['-C', repoDir, 'init', '-b', 'dev'], { stdio: 'ignore' });
    if (fs.existsSync(path.join(repoDir, '.githooks'))) {
      execFileSync('git', ['-C', repoDir, 'config', 'core.hooksPath', '.githooks'], { stdio: 'ignore' });
    }
    if (id.gitBaseUrl) {
      execFileSync('git', ['-C', repoDir, 'remote', 'add', 'origin', `${id.gitBaseUrl}/${repoName}.git`], {
        stdio: 'ignore',
      });
    }
    execFileSync('git', ['-C', repoDir, 'add', '-A'], { stdio: 'ignore' });
    execFileSync(
      'git',
      [
        '-C',
        repoDir,
        '-c',
        `user.name=${id.authorName}`,
        '-c',
        'user.email=dev@example.com',
        'commit',
        '--no-verify',
        '-m',
        `chore: initialize ${id.projectSlug} from scaffold`,
      ],
      { stdio: 'ignore' },
    );
    return;
  }

  if (!hasGit) return;

  try {
    const remotes = execFileSync('git', ['-C', repoDir, 'remote'], { encoding: 'utf8' });
    const hasOrigin = remotes.split(/\r?\n/).some(r => r.trim() === 'origin');
    if (id.gitBaseUrl) {
      const nextUrl = `${id.gitBaseUrl}/${repoName}.git`;
      ops.recordGitAction(`SET_ORIGIN: ${ops.rel(repoDir)} -> ${nextUrl}`);
      if (!ops.dryRun) {
        if (hasOrigin) {
          execFileSync('git', ['-C', repoDir, 'remote', 'set-url', 'origin', nextUrl], { stdio: 'ignore' });
        } else {
          execFileSync('git', ['-C', repoDir, 'remote', 'add', 'origin', nextUrl], { stdio: 'ignore' });
        }
      }
    } else if (hasOrigin) {
      const currentOrigin = execFileSync('git', ['-C', repoDir, 'remote', 'get-url', 'origin'], {
        encoding: 'utf8',
      }).trim();
      if (currentOrigin.includes('atengk/ateng-solid')) {
        ops.recordGitAction(`REMOVE_UPSTREAM_ORIGIN: ${ops.rel(repoDir)} (${currentOrigin})`);
        if (!ops.dryRun) {
          execFileSync('git', ['-C', repoDir, 'remote', 'remove', 'origin'], { stdio: 'ignore' });
        }
        warnings.push(`已移除 ${ops.rel(repoDir)} 指向公开上游的 origin (${currentOrigin})，推送前请绑定团队仓库`);
      }
    }
  } catch {
    // 忽略读取远端失败
  }
}

/**
 * 在 full 模式双红线自检通过后清理一次性定制脚本与引导 Skill。
 *
 * @param {object} context 运行上下文
 * @param {object} id 派生标识对象
 * @param {OpRecorder} ops 操作记录器
 */
export function cleanupCustomizerTools(context, id, ops) {
  if (id.mode !== 'full' || id.options.keepCustomizer) {
    return;
  }
  const serverFinalDir =
    context.mode === 'workspace'
      ? id.keepServer && context.serverDir
        ? path.join(context.rootDir, id.serverRepoName)
        : ''
      : context.serverDir;
  const webFinalDir =
    context.mode === 'workspace'
      ? id.keepAdminWeb && context.adminWebDir
        ? path.join(context.rootDir, id.adminWebRepoName)
        : ''
      : context.adminWebDir;
  const vbenFinalDir =
    context.mode === 'workspace'
      ? id.keepAdminWebVben && context.adminWebVbenDir
        ? path.join(context.rootDir, id.adminWebVbenRepoName)
        : ''
      : context.adminWebVbenDir;
  const mpFinalDir =
    context.mode === 'workspace'
      ? id.keepMp && context.mpDir
        ? path.join(context.rootDir, id.mpRepoName)
        : ''
      : context.mpDir;
  const appFinalDir =
    context.mode === 'workspace'
      ? id.keepApp && context.appDir
        ? path.join(context.rootDir, id.appRepoName)
        : ''
      : context.appDir;
  const desktopFinalDir =
    context.mode === 'workspace'
      ? id.keepDesktop && context.desktopDir
        ? path.join(context.rootDir, id.desktopRepoName)
        : ''
      : context.desktopDir;
  const portalWebFinalDir =
    context.mode === 'workspace'
      ? id.keepPortalWeb && context.portalWebDir
        ? path.join(context.rootDir, id.portalWebRepoName)
        : ''
      : context.portalWebDir;

  const targets = [
    context.rootDir,
    serverFinalDir,
    webFinalDir,
    vbenFinalDir,
    mpFinalDir,
    appFinalDir,
    desktopFinalDir,
    portalWebFinalDir,
  ].filter(Boolean);
  for (const base of targets) {
    ops.deleteFile(path.join(base, 'scripts', 'customize.sh'));
    ops.deleteDir(path.join(base, 'scripts', 'customize'));
  }
  if (context.mode === 'workspace') {
    ops.deleteDir(path.join(context.rootDir, '.agents', 'skills', 'project-customize'));
  }
}
