/**
 * 后端服务工程（server）脱壳、包名迁移、YAML 重组与种子数据改造适配器（零第三方依赖）。
 *
 * @author Ateng
 * @since 2026-11-29
 */

import fs from 'node:fs';
import path from 'node:path';
import {
  moveJavaPackageTree,
  rewriteMarkdownYamlBlocks,
  rewriteSolidConfigYamlBlock,
  safeReplaceWithProtection,
  walkFiles,
} from '../fs-ops.mjs';
import {
  renderExtensionGuideMd,
  renderIssueTrackerMd,
  renderServerAgentsMd,
} from '../templates/downstream-docs.mjs';

const SOLID_CLASS_RENAMES = [
  'OperateLogStorageProviderTest',
  'DataPermissionHandlerTest',
  'OperateLogStorageProvider',
  'UserRolePermissionLoader',
  'DataPermissionHandler',
  'TenantProperties',
  'AuthProperties',
  'SystemProperties',
  'Constants',
  'Application',
];

function escapeSqlLiteral(val) {
  return String(val).replaceAll("'", "''");
}

function renderServerReadme(id) {
  return `# ${id.serverRepoName}

**${id.appTitle}** 后端核心服务（Java 21 LTS + Spring Boot 3.3 + \`ateng-boot\` 5 模块同源双装配，根包名 \`${id.javaPackage}.*\`）。

## 1. 模块结构

1. \`${id.moduleNames.common}\`：全局常量、公共错误码（\`100xxx\`）、基础枚举与领域事件端口；
2. \`${id.moduleNames.systemApi}\`：系统域纯 Java 契约接口（\`Remote*Service\`）、跨模块 DTO/VO 与错误码（\`102xxx\`）；
3. \`${id.moduleNames.system}\`：系统管理域实现（\`/admin/system/**\`、租户、RBAC、组织、字典参数、审计日志与 Flyway 迁移）；
4. \`${id.moduleNames.auth}\`：认证与会话中心（\`/admin/auth/**\`、验证码、防爆破、在线会话、\`101xxx\`）；
5. \`${id.moduleNames.bootstrap}\`：单体聚合启动入口、外部配置基线与 \`ArchitectureGuardTest\` 架构守卫。

## 2. 本地运行与测试

\`\`\`bash
# 复制本地配置文件（切勿提交至 Git）
cp ${id.moduleNames.bootstrap}/src/main/resources/application-local.example.yml \\
   ${id.moduleNames.bootstrap}/src/main/resources/application-local.yml

# 离线测试（H2 + 内存降级 + ArchUnit）
mvn clean test -B -T 1C -nsu

# 通过运行时脚本启停
bash scripts/server.sh check
bash scripts/server.sh start --build
\`\`\`

## 3. 规范入口

- [\`AGENTS.md\`](./AGENTS.md) · [\`CONTEXT-MAP.md\`](./CONTEXT-MAP.md) · [\`llms.txt\`](./llms.txt)
`;
}

function renderServerLlms(id) {
  return `# ${id.serverRepoName}

> ${id.appTitle}后端核心服务（Java 21 虚拟线程 + Spring Boot 3.3 + \`ateng-boot\` 5 模块同源双装配）。

## 核心规范摘要

- **版本基线真源**：以 [\`pom.xml\`](./pom.xml) 为准。
- **5 模块单向边界**：\`${id.moduleNames.systemApi}\` 仅依赖 \`${id.moduleNames.common}\`；\`${id.moduleNames.auth}\` 仅依赖 \`common\` + \`system-api\`；Controller 禁泄漏 Entity；全量强制构造器注入。
- **配置与环境变量**：业务配置前缀 \`${id.configPrefix}.*\`，生产必填环境变量统一以 \`${id.envPrefix}_*\` 开头。
- **离线验证**：推送至远端前本地执行一次 \`mvn clean test -B -T 1C -nsu\`（日常增量修改无需每次重跑全量测试）。

## 文档索引

- [后端工程规范 AGENTS.md](./AGENTS.md)
- [后端模块拓扑 CONTEXT-MAP.md](./CONTEXT-MAP.md)
- [同源双装配守则](./docs/agents/cloud-readiness.md)
- [跨端通信与数据契约](./docs/agents/contracts.md)
- [编码规范、架构拆解与注释准则](./docs/agents/coding-standards.md)
- [二开扩展与底座复用指南](./docs/agents/extension-guide.md)
`;
}

/**
 * 执行 server 端脱壳与品牌配置改造。
 *
 * @param {string} serverDir 后端工程目录
 * @param {object} id 派生标识对象
 * @param {import('../fs-ops.mjs').OpRecorder} ops 操作记录器
 * @param {string[]} warnings 警告输出数组
 */
export function customizeServer(serverDir, id, ops, warnings) {
  if (!serverDir || !fs.existsSync(serverDir)) {
    return;
  }

  const isFull = id.mode === 'full';
  const replaceAuthor = Boolean(id.options.replaceAuthor);
  const bootstrapDirName = 'ateng-solid-bootstrap';
  const systemDirName = 'ateng-solid-system';
  const targetAppName = isFull ? id.serverRepoName : `${id.projectSlug}-server`;
  const snake = id.projectSlug.replaceAll('-', '_');

  // 1. Flyway 迁移脚本改造（V1.0.1 种子口令/租户/部门 + full 态全量 SQL 注释替换）
  const migrationDir = path.join(serverDir, systemDirName, 'src', 'main', 'resources', 'db', 'migration', 'system');
  if (fs.existsSync(migrationDir)) {
    for (const sqlFile of walkFiles(migrationDir)) {
      if (!sqlFile.endsWith('.sql')) continue;
      let sql = ops.readText(sqlFile);
      if (path.basename(sqlFile).startsWith('V1.0.1__')) {
        sql = sql.replace(/'Ateng@2026'/g, `'${escapeSqlLiteral(id.initPassword)}'`);
        if (id.defaultTenantName !== '平台默认租户') {
          sql = sql.replace(/'平台默认租户'/g, `'${escapeSqlLiteral(id.defaultTenantName)}'`);
        }
        if (id.rootDeptName !== '平台总部') {
          sql = sql.replace(/'平台总部'/g, `'${escapeSqlLiteral(id.rootDeptName)}'`);
        }
      }
      if (isFull) {
        sql = safeReplaceWithProtection(
          sql,
          [
            [/ateng-solid-system/g, id.moduleNames.system],
            [/\bateng-solid\b/g, id.projectSlug],
          ],
          { replaceAuthor },
        );
      }
      ops.writeText(sqlFile, sql);
    }
  }

  // 2. 构建核心文本替换规则
  const javaAndConfigReplacements = [
    [/Ateng@2026/g, id.initPassword],
  ];
  if (id.defaultTenantName !== '平台默认租户') {
    javaAndConfigReplacements.push([/平台默认租户/g, id.defaultTenantName]);
  }
  if (id.rootDeptName !== '平台总部') {
    javaAndConfigReplacements.push([/平台总部/g, id.rootDeptName]);
  }
  if (id.superAdminUsername !== 'superadmin') {
    javaAndConfigReplacements.push([/"superadmin"/g, `"${id.superAdminUsername}"`]);
    javaAndConfigReplacements.push([/super-admin-username:\s*superadmin/g, `super-admin-username: ${id.superAdminUsername}`]);
  }

  if (!isFull) {
    // brand 模式：更新根 POM 描述、application*.yml、测试断言
    const rootPomPath = path.join(serverDir, 'pom.xml');
    if (fs.existsSync(rootPomPath)) {
      const nextPom = ops
        .readText(rootPomPath)
        .replace(/<description>[^<]*<\/description>/, `<description>${id.appTitle}后端服务</description>`);
      ops.writeText(rootPomPath, nextPom);
    }
    javaAndConfigReplacements.push(
      [/name:\s*ateng-solid-server/g, `name: ${targetAppName}`],
      [/application=\\"ateng-solid-server\\"/g, `application=\\"${targetAppName}\\"`],
      [/pool-name:\s*ateng-solid-hikari/g, `pool-name: ${id.hikariPoolName}`],
      [/"ateng-solid-hikari"/g, `"${id.hikariPoolName}"`],
      [/ateng_solid_test/g, id.testDbName],
      [/ateng_solid/g, id.dbName],
      [/\[ateng-solid\]/g, `[${id.brandShortName}]`],
    );
  } else {
    // full 模式：全量类前缀、包名、模块名、环境变量、Redis/DB 前缀替换
    for (const suffix of SOLID_CLASS_RENAMES) {
      javaAndConfigReplacements.push([
        new RegExp(`\\bSolid${suffix}\\b`, 'g'),
        `${id.classPrefix}${suffix}`,
      ]);
    }
    javaAndConfigReplacements.push(
      [/io\.github\.atengk\.solid/g, id.javaPackage],
      [/io\/github\/atengk\/solid/g, id.javaPackageSlash],
      [/ateng\.solid/g, id.configPrefix],
      [/ateng-solid-bootstrap/g, id.moduleNames.bootstrap],
      [/ateng-solid-system-api/g, id.moduleNames.systemApi],
      [/ateng-solid-system/g, id.moduleNames.system],
      [/ateng-solid-auth/g, id.moduleNames.auth],
      [/ateng-solid-common/g, id.moduleNames.common],
      [/ateng-solid-server/g, id.serverRepoName],
      [/ateng-solid-admin-web/g, id.adminWebRepoName],
      [/ateng-solid-test-/g, `${id.testSecretPrefix}-`],
      [/Ateng@Test2026/g, id.testPassword],
      [/ateng-solid-hikari/g, id.hikariPoolName],
      [/\bateng-solid\b/g, id.projectSlug],
      [/ateng_solid_test/g, id.testDbName],
      [/ateng_solid/g, id.dbName],
      [/\bSOLID_([A-Z0-9_]+)\b/g, `${id.envPrefix}_$1`],
      [/\bsolid_env\b/g, `${snake}_env`],
      [/\bsolid_test\b/g, `${snake}_test`],
    );
  }

  // brand 与 full 均需完整改写 Redis key 前缀及内部测试断言（含 solid:semaphore:* / solid:idempotent:*）
  javaAndConfigReplacements.push(
    [/:solid:/g, `:${id.redisKeyPrefix}`],
    [/key-prefix:\s*solid:/g, `key-prefix: ${id.redisKeyPrefix}`],
    [/"solid:rate_limit:"/g, `"${id.redisKeyPrefix}rate_limit:"`],
    [/"solid:idempotent:"/g, `"${id.redisKeyPrefix}idempotent:"`],
    [/"solid:"/g, `"${id.redisKeyPrefix}"`],
    [/`solid:`/g, `\`${id.redisKeyPrefix}\``],
    [/(?<![a-zA-Z0-9_-])solid:(?=[a-z0-9_:-])/g, id.redisKeyPrefix],
  );

  // 3. 更新 application*.yml（跳过本地隐私文件 application-local.yml）
  const resourcesDir = path.join(serverDir, bootstrapDirName, 'src', 'main', 'resources');
  if (fs.existsSync(resourcesDir)) {
    for (const file of fs.readdirSync(resourcesDir)) {
      if (!file.startsWith('application') || (!file.endsWith('.yml') && !file.endsWith('.yaml'))) {
        continue;
      }
      if (file === 'application-local.yml') {
        warnings.push('已保留本地未跟踪配置 server/application-local.yml（请按需核对环境变量前缀与库名）');
        continue;
      }
      const abs = path.join(resourcesDir, file);
      let nextYaml = safeReplaceWithProtection(ops.readText(abs), javaAndConfigReplacements, { replaceAuthor });
      if (isFull) {
        nextYaml = rewriteSolidConfigYamlBlock(nextYaml, id.configPrefix);
      }
      ops.writeText(abs, nextYaml);
    }
  }

  // 4. 更新全部 Java 源码与测试源码
  const modules = [
    'ateng-solid-common',
    'ateng-solid-system-api',
    'ateng-solid-system',
    'ateng-solid-auth',
    'ateng-solid-bootstrap',
  ];
  for (const mod of modules) {
    const modDir = path.join(serverDir, mod);
    if (!fs.existsSync(modDir)) continue;
    for (const srcSub of [path.join(modDir, 'src', 'main', 'java'), path.join(modDir, 'src', 'test', 'java')]) {
      if (!fs.existsSync(srcSub)) continue;
      for (const file of walkFiles(srcSub)) {
        if (!file.endsWith('.java')) continue;
        const nextJava = safeReplaceWithProtection(ops.readText(file), javaAndConfigReplacements, { replaceAuthor });
        ops.writeText(file, nextJava);

        // full 模式同步重命名 Solid*.java 文件
        if (isFull) {
          const base = path.basename(file);
          for (const suffix of SOLID_CLASS_RENAMES) {
            if (base === `Solid${suffix}.java`) {
              ops.renameFile(file, path.join(path.dirname(file), `${id.classPrefix}${suffix}.java`));
              break;
            }
          }
        }
      }

      // full 模式迁移 Java 根包目录
      if (isFull) {
        moveJavaPackageTree(srcSub, 'io/github/atengk/solid', id.javaPackageSlash, ops);
      }
    }
  }

  if (!isFull) {
    return;
  }

  // 5. full 模式更新全套 pom.xml（上游 ateng-boot-* 依赖 block 受哨兵保护）
  const pomFiles = [path.join(serverDir, 'pom.xml'), ...modules.map(m => path.join(serverDir, m, 'pom.xml'))];
  const pomReplacements = [
    [/https:\/\/github\.com\/atengk\/ateng-solid-server/g, id.gitBaseUrl ? `${id.gitBaseUrl}/${id.serverRepoName}` : `https://example.com/${id.serverRepoName}`],
    [/<groupId>io\.github\.atengk<\/groupId>/g, `<groupId>${id.groupId}</groupId>`],
    [/ateng-solid-bootstrap/g, id.moduleNames.bootstrap],
    [/ateng-solid-system-api/g, id.moduleNames.systemApi],
    [/ateng-solid-system/g, id.moduleNames.system],
    [/ateng-solid-auth/g, id.moduleNames.auth],
    [/ateng-solid-common/g, id.moduleNames.common],
    [/ateng-solid-server/g, id.serverRepoName],
    [/\bateng-solid\b/g, id.projectSlug],
  ];
  for (const pom of pomFiles) {
    if (!fs.existsSync(pom)) continue;
    const nextPom = safeReplaceWithProtection(ops.readText(pom), pomReplacements, { replaceAuthor });
    ops.writeText(pom, nextPom);
  }

  // 6. 提前更新各模块 CONTEXT.md / README.md（必须在目录重命名前完成）与元信息文件
  const targetRepoCoord = id.gitOrg ? `${id.gitOrg}/${id.serverRepoName}` : `YOUR_ORG/${id.serverRepoName}`;
  const targetOwner = id.gitOrg || 'YOUR_ORG';
  const docReplacements = [
    [/https:\/\/github\.com\/atengk\/ateng-solid-server/g, id.gitBaseUrl ? `${id.gitBaseUrl}/${id.serverRepoName}` : `https://example.com/${id.serverRepoName}`],
    [/https:\/\/github\.com\/atengk\/ateng-solid/g, id.gitBaseUrl ? `${id.gitBaseUrl}/${id.projectSlug}` : `https://example.com/${id.projectSlug}`],
    [/atengk\/ateng-solid-server/g, targetRepoCoord],
    [/atengk\/ateng-solid/g, id.gitOrg ? `${id.gitOrg}/${id.projectSlug}` : `YOUR_ORG/${id.projectSlug}`],
    ...javaAndConfigReplacements,
  ];

  for (const modOldName of modules) {
    const modDir = path.join(serverDir, modOldName);
    for (const docName of ['CONTEXT.md', 'README.md']) {
      const docPath = path.join(modDir, docName);
      if (!fs.existsSync(docPath)) continue;
      let next = safeReplaceWithProtection(ops.readText(docPath), docReplacements, { replaceAuthor });
      next = rewriteMarkdownYamlBlocks(next, id.configPrefix);
      ops.writeText(docPath, next);
    }
  }

  // 7. 重命名 5 个 Maven 子模块目录
  const dirMappings = [
    ['ateng-solid-common', id.moduleNames.common],
    ['ateng-solid-system-api', id.moduleNames.systemApi],
    ['ateng-solid-system', id.moduleNames.system],
    ['ateng-solid-auth', id.moduleNames.auth],
    ['ateng-solid-bootstrap', id.moduleNames.bootstrap],
  ];
  for (const [oldDir, newDir] of dirMappings) {
    ops.renameDir(path.join(serverDir, oldDir), path.join(serverDir, newDir));
  }

  // 8. 更新 scripts/server.sh（含 SolidApplication / load_windows_*_env 与 SOLID_* 通配）
  const serverShPath = path.join(serverDir, 'scripts', 'server.sh');
  if (fs.existsSync(serverShPath)) {
    const shReplacements = [
      ...SOLID_CLASS_RENAMES.map(suffix => [new RegExp(`\\bSolid${suffix}\\b`, 'g'), `${id.classPrefix}${suffix}`]),
      [/ateng-solid-bootstrap/g, id.moduleNames.bootstrap],
      [/ateng-solid-server/g, id.serverRepoName],
      [/load_windows_solid_env/g, `load_windows_${snake}_env`],
      [/SOLID_\*/g, `${id.envPrefix}_*`],
      [/\bSOLID_([A-Z0-9_]+)\b/g, `${id.envPrefix}_$1`],
      [/\^SOLID_\[A-Za-z0-9_\]\*\$/g, `^${id.envPrefix}_[A-Za-z0-9_]*$`],
      [/\bateng-solid\b/g, id.projectSlug],
    ];
    const nextSh = safeReplaceWithProtection(ops.readText(serverShPath), shReplacements, { replaceAuthor });
    ops.writeText(serverShPath, nextSh);
  }

  // 9. .cliff.toml、SECURITY.md、CONTRIBUTING.md、.github 与 AI 治理文档切换
  const cliffPath = path.join(serverDir, '.cliff.toml');
  if (fs.existsSync(cliffPath)) {
    let cliff = ops.readText(cliffPath);
    cliff = cliff
      .replace(/^owner\s*=\s*"atengk"/m, `owner = "${targetOwner}"`)
      .replace(/^repo\s*=\s*"ateng-solid-server"/m, `repo = "${id.serverRepoName}"`);
    cliff = safeReplaceWithProtection(cliff, docReplacements, { replaceAuthor });
    ops.writeText(cliffPath, cliff);
  }

  for (const metaDoc of ['SECURITY.md', 'CONTRIBUTING.md']) {
    const metaPath = path.join(serverDir, metaDoc);
    if (fs.existsSync(metaPath)) {
      ops.writeText(metaPath, safeReplaceWithProtection(ops.readText(metaPath), docReplacements, { replaceAuthor }));
    }
  }

  const ghDir = path.join(serverDir, '.github');
  if (id.topology !== 'monorepo' && fs.existsSync(ghDir)) {
    for (const file of walkFiles(ghDir)) {
      let next = safeReplaceWithProtection(ops.readText(file), docReplacements, { replaceAuthor });
      if (path.basename(file) === 'CODEOWNERS') {
        next = next.replace(/@atengk\b/g, `@${id.gitOrg || 'maintainers'}`);
      }
      ops.writeText(file, next);
    }
  }

  // 清理或归档原厂设计文档 docs/adr & docs/specs
  for (const subDocs of ['adr', 'specs']) {
    const dir = path.join(serverDir, 'docs', subDocs);
    if (!fs.existsSync(dir)) continue;
    if (id.options.keepUpstreamDocs) {
      ops.renameDir(dir, path.join(serverDir, 'docs', 'upstream-reference', subDocs));
    } else {
      ops.deleteDir(dir);
    }
  }

  const agentsDir = path.join(serverDir, 'docs', 'agents');
  if (fs.existsSync(agentsDir)) {
    ops.deleteFile(path.join(agentsDir, 'foundation-first-gate.md'));
    if (id.topology !== 'monorepo') {
      ops.writeText(path.join(agentsDir, 'extension-guide.md'), renderExtensionGuideMd(id), { isNew: true });
      ops.writeText(path.join(agentsDir, 'issue-tracker.md'), renderIssueTrackerMd(id));
      for (const file of walkFiles(agentsDir)) {
        const base = path.basename(file);
        if (base === 'extension-guide.md' || base === 'issue-tracker.md') continue;
        let next = safeReplaceWithProtection(ops.readText(file), docReplacements, { replaceAuthor });
        next = next.replace(/foundation-first-gate\.md/g, 'extension-guide.md');
        next = rewriteMarkdownYamlBlocks(next, id.configPrefix);
        ops.writeText(file, next);
      }
    } else {
      const cloudGuide = path.join(agentsDir, 'cloud-readiness.md');
      if (fs.existsSync(cloudGuide)) {
        const next = safeReplaceWithProtection(ops.readText(cloudGuide), docReplacements, { replaceAuthor });
        ops.writeText(cloudGuide, next);
      }
    }
  }

  ops.writeText(path.join(serverDir, 'AGENTS.md'), renderServerAgentsMd(id));
  ops.writeText(path.join(serverDir, 'README.md'), renderServerReadme(id));
  ops.writeText(path.join(serverDir, 'llms.txt'), renderServerLlms(id));

  // 更新 CONTEXT-MAP.md 与各模块 CONTEXT.md / README.md
  const rootCtxMap = path.join(serverDir, 'CONTEXT-MAP.md');
  if (fs.existsSync(rootCtxMap)) {
    const nextMap = safeReplaceWithProtection(ops.readText(rootCtxMap), docReplacements, { replaceAuthor })
      .replace(/\n## Architectural Decisions[\s\S]*$/m, '');
    ops.writeText(rootCtxMap, `${nextMap.trimEnd()}\n`);
  }
}
