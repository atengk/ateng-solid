#!/usr/bin/env node
/**
 * 脚手架脱壳定制统一引擎入口（支持 CLI 参数、JSON 清单、交互向导、--dry-run --json 与双红线自检）。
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
import { applyGitAction, cleanupCustomizerTools, OpRecorder, toPosix } from './fs-ops.mjs';
import {
  captureFoundationSnapshot,
  checkGitClean,
  checkPrereleaseFoundation,
  scanResiduals,
  verifyFoundationIntegrity,
} from './guards.mjs';
import { generateExampleConfig, validateAndNormalizeInput } from './schema.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

function detectWorkspaceContext(cwd) {
  const abs = path.resolve(cwd);
  // 1. 优先判定根工作区（含 scripts/workspace.sh 或同时出现后端/前端子目录）
  const srvSub = path.join(abs, 'ateng-solid-server');
  const webSub = path.join(abs, 'ateng-solid-admin-web');
  if (fs.existsSync(path.join(abs, 'scripts', 'workspace.sh')) || fs.existsSync(srvSub) || fs.existsSync(webSub)) {
    return {
      mode: 'workspace',
      rootDir: abs,
      serverDir: fs.existsSync(srvSub) ? srvSub : '',
      adminWebDir: fs.existsSync(webSub) ? webSub : '',
      hasServer: fs.existsSync(srvSub),
      hasAdminWeb: fs.existsSync(webSub),
    };
  }
  // 2. 单仓独立服务端
  if (fs.existsSync(path.join(abs, 'pom.xml')) && fs.existsSync(path.join(abs, 'ateng-solid-bootstrap'))) {
    return {
      mode: 'single-server',
      rootDir: abs,
      serverDir: abs,
      adminWebDir: '',
      hasServer: true,
      hasAdminWeb: false,
    };
  }
  // 3. 单仓独立前端
  if (fs.existsSync(path.join(abs, 'package.json')) && fs.existsSync(path.join(abs, 'src', 'config', 'brand.ts'))) {
    return {
      mode: 'single-admin-web',
      rootDir: abs,
      serverDir: '',
      adminWebDir: abs,
      hasServer: false,
      hasAdminWeb: true,
    };
  }
  return {
    mode: 'unknown',
    rootDir: abs,
    serverDir: '',
    adminWebDir: '',
    hasServer: false,
    hasAdminWeb: false,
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
  --slug <kebab-case>           项目代号（如 acme-erp）
  --package <java.pkg>          Java 根包名（如 com.acme.erp，full+后端必填）
  --brand <short-name>          实例品牌短名（如 Acme ERP）
  --title <app-title>           应用显示全称（如 星辰 ERP 管理后台）
  --topology <type>             目标拓扑: polyrepo (默认) | monorepo | single
  --mode <mode>                 改造深度: full (默认全量脱壳) | brand (轻度换标)

输入与模式:
  --config <file.json>          读取声明式 JSON 清单（推荐 AI Agent 使用）
  --init-config [file.json]     导出样例 JSON 清单文件（默认 customize.json）
  -i, --interactive             交互式逐项询问引导模式
  --dry-run                     演练模式：仅校验并输出变更计划，不写入磁盘
  --json                        向 stdout 输出结构化 JSON 报告

可选覆写与开关:
  --primary-color <#RRGGBB>     品牌主色（Light 自动派生 Dark 适配色阶）
  --logo <path>                 自定义 Logo 文件（svg/png/webp）；不传自动切换首字母徽标
  --favicon <path>              自定义 Favicon（svg/png/webp/ico）；不传自动重绘 svg
  --init-password <pwd>         内置参数 sys.user.initPassword 初始密码（默认 ChangeMe@2026）
  --git-base-url <url>          Git 仓库前缀地址（如 https://github.com/acme-org）
  --author <name>               下游二开文档约定作者名
  --reset-git                   重置为干净初始仓库（高危：会清空原 Git 提交历史）
  --replace-author              覆盖存量源码中的 @author Ateng
  --keep-upstream-docs          将原厂 docs/{adr,specs,prototypes} 移入 docs/upstream-reference/ 保留
  --keep-customizer             full 脱壳后保留定制脚本与引导 Skill
  --allow-prerelease            允许对仍含 -SNAPSHOT / yalc 联调依赖的工作区执行脱壳
  --verify                      脱壳完成后自动运行后端 mvn test 与前端四合一验证
  --force                       跳过工作区 Git 洁净度检查
`);
}

async function promptInteractive(seedData, context) {
  const rl = readline.createInterface({ input: process.stdin, output: process.stderr });
  try {
    const ask = async (label, defVal = '') => {
      const suffix = defVal ? ` [${defVal}]` : '';
      const ans = (await rl.question(`${label}${suffix}: `)).trim();
      return ans || defVal;
    };

    const mode = await ask('1. 改造深度 (full/brand)', seedData.mode || 'full');
    const topologyDefault = context.mode.startsWith('single-') ? 'single' : seedData.topology || 'polyrepo';
    const topology = await ask('2. 目标拓扑 (polyrepo/monorepo/single)', topologyDefault);
    const projectSlug = await ask('3. 项目代号 projectSlug (kebab-case)', seedData.projectSlug || 'acme-erp');
    const javaPackage =
      mode === 'full' && context.hasServer
        ? await ask('4. Java 根包名 javaPackage', seedData.javaPackage || 'com.acme.erp')
        : seedData.javaPackage || '';
    const brandShortName = await ask('5. 品牌短名 brandShortName', seedData.brandShortName || 'Acme ERP');
    const appTitle = await ask('6. 应用全称 appTitle', seedData.appTitle || `${brandShortName} 管理后台`);
    const primaryColor = await ask('7. 品牌主色 primaryColor (留空保持 #1d4ed8)', seedData.primaryColor || '');
    const initPassword = await ask('8. 系统初始密码 initPassword', seedData.initPassword || 'ChangeMe@2026');
    const gitBaseUrl = await ask('9. Git 仓库前缀 URL (可选)', seedData.gitBaseUrl || '');

    return {
      ...seedData,
      mode,
      topology,
      projectSlug,
      javaPackage,
      brandShortName,
      appTitle,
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

function runVerification(context, id, ops) {
  const verifyReport = {
    executed: true,
    serverPassed: null,
    adminWebPassed: null,
    errors: [],
  };
  const finalServerDir =
    context.mode === 'workspace' && context.serverDir
      ? path.join(context.rootDir, id.mode === 'full' ? id.serverRepoName : 'ateng-solid-server')
      : context.serverDir;
  const finalWebDir =
    context.mode === 'workspace' && context.adminWebDir
      ? path.join(context.rootDir, id.mode === 'full' ? id.adminWebRepoName : 'ateng-solid-admin-web')
      : context.adminWebDir;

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

  if (finalWebDir && fs.existsSync(finalWebDir)) {
    try {
      for (const cmd of ['typecheck', 'lint', 'test', 'build']) {
        execFileSync('pnpm', ['run', cmd], {
          cwd: finalWebDir,
          stdio: 'pipe',
          shell: process.platform === 'win32',
        });
      }
      verifyReport.adminWebPassed = true;
    } catch (err) {
      verifyReport.adminWebPassed = false;
      verifyReport.errors.push(`前端校验失败 (${ops.rel(finalWebDir)}): ${err.message}`);
    }
  }

  return verifyReport;
}

/**
 * 编程式或 CLI 执行定制流程的主函数（可供自动化测试直接导入调用）。
 *
 * @param {string[]} argv 命令行参数数组
 * @returns {Promise<{ exitCode: number, report: object }>} 执行状态码与结构化报告
 */
export async function runCli(argv = process.argv.slice(2)) {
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
    mergedInput = JSON.parse(fs.readFileSync(configAbs, 'utf8'));
  }

  // CLI 显式传参覆盖 JSON 清单字段
  for (const [k, v] of Object.entries(data)) {
    if (['resetGit', 'replaceAuthor', 'keepUpstreamDocs', 'keepCustomizer', 'allowPrerelease', 'verify', 'force'].includes(k)) {
      mergedInput.options = { ...(mergedInput.options || {}), [k]: v };
    } else if (['mode', 'topology', 'projectSlug', 'javaPackage', 'brandShortName', 'appTitle'].includes(k)) {
      mergedInput[k] = v;
    } else {
      mergedInput.overrides = { ...(mergedInput.overrides || {}), [k]: v };
    }
  }

  if (context.mode.startsWith('single-') && !mergedInput.topology) {
    mergedInput.topology = 'single';
  }

  if (flags.interactive) {
    mergedInput = await promptInteractive(mergedInput, context);
  }

  const validation = validateAndNormalizeInput(mergedInput, {
    hasServer: context.hasServer,
    hasAdminWeb: context.hasAdminWeb,
    baseDir: manifestDir,
  });

  if (!validation.valid) {
    const errReport = {
      schemaVersion: '1.0',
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

  const id = deriveIdentity(config);
  const warnings = [];

  // 前置门禁 1：Git 洁净度
  const repoDirs = [context.rootDir, context.serverDir, context.adminWebDir].filter(Boolean);
  const gitCheck = checkGitClean(repoDirs, id.options.force);
  if (!gitCheck.clean) {
    const dirtyReport = {
      schemaVersion: '1.0',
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

  // 前置门禁 2：上游底座未锁版 Fail-Fast 拦截
  const prereleaseCheck = checkPrereleaseFoundation(
    { serverDir: context.serverDir, adminWebDir: context.adminWebDir },
    id.options.allowPrerelease,
  );
  if (prereleaseCheck.blocked) {
    const blockedReport = {
      schemaVersion: '1.0',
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

  if (id.options.resetGit || id.topology === 'monorepo') {
    warnings.push('DANGEROUS_GIT_RESET: 本次操作将重建干净 Git 仓库并覆盖原提交历史');
  }

  // 改造前记录上游底座完整性快照
  const beforeScanDirs = [context.serverDir, context.adminWebDir].filter(Boolean);
  const beforeSnapshot = captureFoundationSnapshot(beforeScanDirs);

  const ops = new OpRecorder(context.rootDir, flags.dryRun);

  logInfo(`开始${flags.dryRun ? '演练 (dry-run)' : '执行'} [${id.mode} / ${id.topology}] -> ${id.projectSlug}`, flags.json);
  if (context.serverDir) {
    const { customizeServer } = await import('./adapters/server.mjs');
    customizeServer(context.serverDir, id, ops, warnings);
  }
  if (context.adminWebDir) {
    const { customizeAdminWeb } = await import('./adapters/admin-web.mjs');
    customizeAdminWeb(context.adminWebDir, id, ops, warnings);
  }
  if (context.mode === 'workspace') {
    const { customizeRootAndTopology } = await import('./adapters/root.mjs');
    customizeRootAndTopology(context, id, ops, warnings);
  }

  // 事后双红线自检（非演练模式在真实磁盘文件上运行）
  let foundationCheck = { ok: true, diffs: [] };
  let residualHits = [];
  if (!flags.dryRun) {
    const finalScanDirs =
      context.mode === 'workspace'
        ? [context.rootDir]
        : [
            context.serverDir ? path.join(context.rootDir, '.') : '',
            context.adminWebDir ? path.join(context.rootDir, '.') : '',
          ].filter(Boolean);

    const codeAfterDirs =
      context.mode === 'workspace'
        ? [
            context.serverDir ? path.join(context.rootDir, id.mode === 'full' ? id.serverRepoName : 'ateng-solid-server') : '',
            context.adminWebDir ? path.join(context.rootDir, id.mode === 'full' ? id.adminWebRepoName : 'ateng-solid-admin-web') : '',
          ].filter(Boolean)
        : [context.rootDir];

    const afterSnapshot = captureFoundationSnapshot(codeAfterDirs);
    foundationCheck = verifyFoundationIntegrity(beforeSnapshot, afterSnapshot);
    residualHits = scanResiduals(finalScanDirs, id, { keepCustomizer: id.options.keepCustomizer });

    if (foundationCheck.ok && residualHits.length === 0) {
      cleanupCustomizerTools(context, id, ops);
    }
  }

  // Git Remote 与历史重置须在自清理完成后执行，确保 --reset-git / monorepo 首提交干净无残留变更
  if (flags.dryRun || (foundationCheck.ok && residualHits.length === 0)) {
    if (context.mode === 'workspace') {
      const resolvedServerDir = flags.dryRun
        ? context.serverDir
        : context.serverDir
          ? path.join(context.rootDir, id.mode === 'full' ? id.serverRepoName : 'ateng-solid-server')
          : '';
      const resolvedWebDir = flags.dryRun
        ? context.adminWebDir
        : context.adminWebDir
          ? path.join(context.rootDir, id.mode === 'full' ? id.adminWebRepoName : 'ateng-solid-admin-web')
          : '';
      if (id.mode === 'full' && id.topology === 'monorepo') {
        applyGitAction(context.rootDir, id.projectSlug, id, ops, warnings);
      } else {
        applyGitAction(context.rootDir, id.projectSlug, id, ops, warnings);
        if (resolvedServerDir) {
          applyGitAction(resolvedServerDir, id.serverRepoName, id, ops, warnings);
        }
        if (resolvedWebDir) {
          applyGitAction(resolvedWebDir, id.adminWebRepoName, id, ops, warnings);
        }
      }
    } else if (context.mode === 'single-server' && id.mode === 'full') {
      applyGitAction(context.serverDir, id.serverRepoName, id, ops, warnings);
    } else if (context.mode === 'single-admin-web' && id.mode === 'full') {
      applyGitAction(context.adminWebDir, id.adminWebRepoName, id, ops, warnings);
    }
  }

  let verifyReport = { executed: false, serverPassed: null, adminWebPassed: null, errors: [] };
  if (!flags.dryRun && id.options.verify && foundationCheck.ok && residualHits.length === 0) {
    verifyReport = runVerification(context, id, ops);
  }

  const nextSteps = [];
  if (id.initPassword === 'ChangeMe@2026') {
    nextSteps.push('安全提醒：请在数据库初始化后尽快修改系统参数 sys.user.initPassword（当前默认占位 ChangeMe@2026）');
  }
  if (!id.options.verify && !flags.dryRun) {
    if (context.hasServer) {
      nextSteps.push(`运行后端离线全量测试: cd ${context.mode === 'workspace' ? id.serverRepoName : '.'} && mvn clean test -B -T 1C -nsu`);
    }
    if (context.hasAdminWeb) {
      nextSteps.push(`运行前端四合一校验: cd ${context.mode === 'workspace' ? id.adminWebRepoName : '.'} && pnpm typecheck && pnpm lint && pnpm test && pnpm build`);
    }
  }

  const guardPassed = foundationCheck.ok && residualHits.length === 0;
  const verifyPassed = !verifyReport.executed || (verifyReport.serverPassed !== false && verifyReport.adminWebPassed !== false);
  const ok = guardPassed && verifyPassed;

  const report = {
    schemaVersion: '1.0',
    ok,
    dryRun: flags.dryRun,
    mode: id.mode,
    topology: id.topology,
    derivedIdentity: {
      projectSlug: id.projectSlug,
      javaPackage: id.javaPackage,
      groupId: id.groupId,
      serverRepoName: id.serverRepoName,
      adminWebRepoName: id.adminWebRepoName,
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
    process.stdout.write(`项目代号: ${id.projectSlug} | 模式: ${id.mode} | 拓扑: ${id.topology}\n`);
    process.stdout.write(`变更文件数: ${report.plannedOps.fileUpdatesCount} | 重命名目录: ${report.plannedOps.dirRenames.length} | 删除文件: ${report.plannedOps.fileDeletes.length}\n`);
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
