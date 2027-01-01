/**
 * 后端服务工程（server）脱壳、形态裁剪（monolith/cloud/both）、包名迁移、YAML 重组与种子数据改造适配器（零第三方依赖）。
 *
 * @author Ateng
 * @since 2026-11-29
 */

import fs from 'node:fs';
import path from 'node:path';
import {
  applyExtensionRuntimeTogglesToEnv,
  applyExtensionRuntimeTogglesToYaml,
  buildExtensionRouteReplacements,
  collectExtensionExclusionMarkerIds,
  escapeRegExp,
  removeEnvVars,
  removeGatewayRoutesByIds,
  removeJavaExcludePaths,
  removeMavenDependencies,
  removeMavenModules,
  removeYamlExcludePaths,
  stripJsMarkerBlocks,
  stripXmlMarkerBlocks,
  stripYamlMarkerBlocks,
} from '../extensions-manifest.mjs';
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
  'SecurityAutoConfiguration',
  'SecurityWebMvcConfigurer',
  'UserRolePermissionLoader',
  'OperateLogStorageProvider',
  'DataPermissionHandler',
  'CloudGatewayApplication',
  'CloudSystemApplication',
  'CloudAuthApplication',
  'SecuritySpiTest',
  'TenantProperties',
  'SystemProperties',
  'AuthProperties',
  'Constants',
  'Application',
];

function escapeSqlLiteral(val) {
  return String(val).replaceAll("'", "''");
}

function buildSafeCloudLoginPassword(classPrefix) {
  const safeBase = (classPrefix || 'App').replace(/[^A-Za-z0-9]/g, '').slice(0, 12) || 'App';
  return `${safeBase}@Login1`;
}

function renderServerReadme(id) {
  const cloudIntro = id.keepCloud ? ' + `ateng-cloud`' : '';
  let archTitle = '同源双装配：5 模块共享核 + 单体壳 + Cloud 三壳';
  if (id.serverMode === 'monolith') {
    archTitle = '单体 6 模块架构：5 模块共享核 + 单体启动壳';
  } else if (id.serverMode === 'cloud') {
    archTitle = `微服务架构：5 模块共享核 + Cloud 三壳 + ${id.moduleNames.coreTests} 纯测试模块`;
  }

  const modulesList = [
    `1. \`${id.moduleNames.common}\`：全局常量、公共错误码（\`100xxx\`）、基础枚举与领域事件端口；`,
    `2. \`${id.moduleNames.systemApi}\`：系统域纯 Java 契约接口（\`Remote*Service\`）、跨模块 DTO/VO 与错误码（\`102xxx\`）；`,
    `3. \`${id.moduleNames.security}\`：跨启动壳共享的零持久层 MVC 运行时安全护栏；`,
    `4. \`${id.moduleNames.system}\`：系统管理域实现（\`/admin/system/**\`、租户、RBAC、组织、字典参数、审计日志与 Flyway 迁移）；`,
    `5. \`${id.moduleNames.auth}\`：认证与会话中心（\`/admin/auth/**\`、验证码、防爆破、在线会话、\`101xxx\`）；`,
  ];

  if (id.keepMonolith) {
    modulesList.push(`6. \`${id.moduleNames.bootstrap}\`：单体聚合启动入口、外部配置基线与 \`ArchitectureGuardTest\` 架构守卫；`);
  } else if (id.keepCloud) {
    modulesList.push(`6. \`${id.moduleNames.coreTests}\`：共享核离线集成测试与 \`ArchitectureGuardTest\` 架构守卫专用模块（无生产产物）；`);
  }

  if (id.keepCloud) {
    const idx = modulesList.length + 1;
    modulesList.push(
      `${idx}. \`${id.moduleNames.cloud}\`：微服务启动壳聚合（\`${id.moduleNames.cloudGateway}\` / \`${id.moduleNames.cloudAuth}\` / \`${id.moduleNames.cloudSystem}\`）。`,
    );
  }

  const configCopyCmds = [];
  if (id.keepMonolith) {
    configCopyCmds.push(
      `cp ${id.moduleNames.bootstrap}/src/main/resources/application-local.example.yml \\\n   ${id.moduleNames.bootstrap}/src/main/resources/application-local.yml`,
    );
  }
  if (id.keepCloud) {
    configCopyCmds.push(
      `cp ${id.moduleNames.cloud}/application-cloud-local.example.yml \\\n   ${id.moduleNames.cloud}/application-cloud-local.yml`,
    );
  }

  const runtimeCmds = [];
  if (id.keepMonolith) {
    runtimeCmds.push('bash scripts/server.sh check\nbash scripts/server.sh start --build');
  }
  if (id.keepCloud) {
    runtimeCmds.push('bash scripts/cloud.sh check\nbash scripts/cloud.sh start --build');
  }

  return `# ${id.serverRepoName}

**${id.appTitle}** 后端核心服务（Java 21 LTS + Spring Boot 3.3 + \`ateng-boot\`${cloudIntro}，${archTitle}，根包名 \`${id.javaPackage}.*\`）。

## 1. 模块结构

${modulesList.join('\n')}

## 2. 本地运行与测试

\`\`\`bash
# 复制本地配置文件（切勿提交至 Git）
${configCopyCmds.join('\n')}

# 离线测试（H2 + 内存降级 + ArchUnit）
mvn clean test -B -T 1C -nsu

# 通过运行时脚本启停
${runtimeCmds.join('\n')}
\`\`\`

## 3. 规范入口

- [\`AGENTS.md\`](./AGENTS.md) · [\`CONTEXT-MAP.md\`](./CONTEXT-MAP.md) · [\`llms.txt\`](./llms.txt)
`;
}

function renderServerLlms(id) {
  const cloudLink = id.keepCloud ? '\n- [同源与 Cloud 装配守则](./docs/agents/cloud-readiness.md)' : '';
  const archLabel =
    id.serverMode === 'monolith'
      ? '单体 6 模块架构'
      : id.serverMode === 'cloud'
        ? '微服务三壳架构'
        : '同源双装配架构';
  return `# ${id.serverRepoName}

> ${id.appTitle}后端核心服务（Java 21 虚拟线程 + Spring Boot 3.3 + \`ateng-boot\` ${archLabel}）。

## 核心规范摘要

- **版本基线真源**：以 [\`pom.xml\`](./pom.xml) 为准。
- **模块单向边界**：\`${id.moduleNames.systemApi}\` 仅依赖 \`${id.moduleNames.common}\`；\`${id.moduleNames.security}\` 与 \`${id.moduleNames.auth}\` 仅依赖 \`common\` + \`system-api\`；Controller 禁泄漏 Entity；全量强制构造器注入。
- **配置与环境变量**：业务配置前缀 \`${id.configPrefix}.*\`，生产必填环境变量统一以 \`${id.envPrefix}_*\` 开头。
- **离线验证**：推送至远端前本地执行一次 \`mvn clean test -B -T 1C -nsu\`（日常增量修改无需每次重跑全量测试）。

## 文档索引

- [后端工程规范 AGENTS.md](./AGENTS.md)
- [后端模块拓扑 CONTEXT-MAP.md](./CONTEXT-MAP.md)${cloudLink}
- [跨端通信与数据契约](./docs/agents/contracts.md)
- [编码规范、架构拆解与注释准则](./docs/agents/coding-standards.md)
- [二开扩展与底座复用指南](./docs/agents/extension-guide.md)
`;
}

function renderPrunedServerContextMap(id) {
  const contexts = [
    `- **[Common 公共基础底座](./${id.moduleNames.common}/CONTEXT.md)**（\`${id.moduleNames.common}\`）：全局常量、公共错误码（\`100000~100999\` 及 \`101005\`）、基础枚举（\`IBaseEnum\`）、上下文原语与领域事件端口。`,
    `- **[System API 系统域契约层](./${id.moduleNames.systemApi}/CONTEXT.md)**（\`${id.moduleNames.systemApi}\`）：系统管理域纯 Java 契约接口（\`Remote*Service\`）、跨模块 DTO/Command 与错误码（\`102000~102999\`）。`,
    `- **[Security 共享安全护栏](./${id.moduleNames.security}/CONTEXT.md)**（\`${id.moduleNames.security}\`）：零持久层 MVC 运行时安全装配上下文（权限回源、切租户复核、租户可用性守卫与审计桥接）。`,
    `- **[System 系统管理域](./${id.moduleNames.system}/CONTEXT.md)**（\`${id.moduleNames.system}\`）：租户、用户、角色、菜单、部门、岗位、动态字典、参数、枚举管控与审计日志实现（\`/admin/system/**\`）。`,
    `- **[Auth 认证与会话中心](./${id.moduleNames.auth}/CONTEXT.md)**（\`${id.moduleNames.auth}\`）：管理端认证登录、图形验证码、防爆破、个人中心与在线会话（\`/admin/auth/**\`、\`101000~101999\`）。`,
  ];

  if (id.keepMonolith) {
    contexts.push(
      `- **[Bootstrap 单体装配中心](./${id.moduleNames.bootstrap}/CONTEXT.md)**（\`${id.moduleNames.bootstrap}\`）：单体聚合主启动宿主、外部配置基线与 17 条共享核 ArchUnit 架构守卫。`,
    );
  }
  if (id.keepCloud) {
    contexts.push(
      `- **[Cloud 微服务启动壳群](./${id.moduleNames.cloud}/CONTEXT.md)**（\`${id.moduleNames.cloud}/{gateway,auth,system}\`）：基于 \`ateng-cloud\` 的分布式启动壳群与各自壳边界 ArchUnit 守卫。`,
    );
    if (!id.keepMonolith) {
      contexts.push(
        `- **[Core Tests 共享核测试模块](./${id.moduleNames.coreTests}/CONTEXT.md)**（\`${id.moduleNames.coreTests}\`）：无生产产物的共享核离线集成测试与 17 条 ArchUnit 守卫验证模块。`,
      );
    }
  }

  return `# Context Map: ${id.serverRepoName}

\`${id.serverRepoName}\` 是 **${id.appTitle}** 的后端核心服务仓库（包名 \`${id.javaPackage}.*\`）。

---

## Contexts

${contexts.join('\n')}
`;
}

function pruneRootPomForServerMode(pomText, id) {
  let next = pomText;
  if (id.serverMode === 'monolith') {
    next = next
      .replace(/^[ \t]*<module>ateng-solid-cloud<\/module>\r?\n/gm, '')
      .replace(/^[ \t]*<ateng-cloud\.version>[^<]*<\/ateng-cloud\.version>\r?\n/gm, '')
      .replace(
        /\r?\n?[ \t]*<!--[^\n]*ateng-cloud-bom[^\n]*-->\r?\n[ \t]*<dependency>\s*<groupId>io\.github\.atengk<\/groupId>\s*<artifactId>ateng-cloud-bom<\/artifactId>[\s\S]*?<\/dependency>/g,
        '',
      )
      .replace(
        /\r?\n?[ \t]*<dependency>\s*<groupId>io\.github\.atengk<\/groupId>\s*<artifactId>ateng-cloud-bom<\/artifactId>[\s\S]*?<\/dependency>/g,
        '',
      )
      .replace(
        /<description>[^<]*<\/description>/,
        `<description>${id.mode === 'full' ? id.appTitle : 'ateng-solid'} 后端服务（单体 6 模块架构）</description>`,
      );
  } else if (id.serverMode === 'cloud') {
    next = next
      .replace(/<module>ateng-solid-bootstrap<\/module>/g, `<module>${id.moduleNames.coreTests}</module>`)
      .replace(
        /<description>[^<]*<\/description>/,
        `<description>${id.mode === 'full' ? id.appTitle : 'ateng-solid'} 后端微服务三壳与共享核服务</description>`,
      );
  }
  return next;
}

function pruneBootstrapPomForCloud(pomText, id) {
  return pomText
    .replace(/<artifactId>ateng-solid-bootstrap<\/artifactId>/g, `<artifactId>${id.moduleNames.coreTests}</artifactId>`)
    .replace(
      /<description>[^<]*<\/description>/,
      `<description>${id.mode === 'full' ? id.projectSlug : 'ateng-solid'} 共享业务核离线集成测试与 ArchUnit 架构守卫专用模块（无生产代码与可执行 JAR）</description>`,
    )
    .replace(/\r?\n?[ \t]*<execution>(?:(?!<\/execution>)[\s\S])*?<goal>repackage<\/goal>[\s\S]*?<\/execution>/g, '');
}

function pruneServerReleaseYml(text, id) {
  let next = text;
  if (id.serverMode === 'monolith') {
    next = next
      .replace(/^[ \t]*"ateng-solid-cloud\/[^"]+"\r?\n/gm, '')
      .replace(/\[\s*"\$\{#jar_files\[@\]\}"\s*-ne\s*4\s*\]/g, '[ "${#jar_files[@]}" -ne 1 ]')
      .replace(/预期收集 4 枚可执行 Fat JAR/g, '预期收集 1 枚可执行 Fat JAR')
      .replace(/\r?\n?[ \t]*- image_name: ateng-solid-cloud-[\s\S]*?(?=\r?\n[ \t]*- image_name:|\r?\n[ \t]*steps:)/g, '');
  } else if (id.serverMode === 'cloud') {
    next = next
      .replace(/^[ \t]*"ateng-solid-bootstrap\/target"\r?\n/gm, '')
      .replace(/\[\s*"\$\{#jar_files\[@\]\}"\s*-ne\s*4\s*\]/g, '[ "${#jar_files[@]}" -ne 3 ]')
      .replace(/预期收集 4 枚可执行 Fat JAR/g, '预期收集 3 枚可执行 Fat JAR')
      .replace(/\r?\n?[ \t]*- image_name: ateng-solid-server[\s\S]*?(?=\r?\n[ \t]*- image_name:|\r?\n[ \t]*steps:)/g, '');
  }
  return next;
}

function updateServerDockerfile(text, id, docReplacements, replaceAuthor) {
  let next = text;
  if (id.serverMode === 'monolith') {
    next = next.replace(/^#[ \t]+-[ \t]+ateng-solid-cloud\/.*\r?\n/gm, '');
  } else if (id.serverMode === 'cloud') {
    next = next
      .replace(/^#[ \t]+-[ \t]+ateng-solid-bootstrap.*\r?\n/gm, '')
      .replace(/^ARG MODULE_PATH=ateng-solid-bootstrap$/m, 'ARG MODULE_PATH=ateng-solid-cloud/ateng-solid-cloud-gateway');
  }
  if (id.mode === 'full') {
    next = safeReplaceWithProtection(next, docReplacements, { replaceAuthor });
  }
  return next;
}

function updateServerDeployCompose(serverDir, id, ops, docReplacements, javaAndConfigReplacements, replaceAuthor) {
  const composeDir = path.join(serverDir, 'deploy', 'compose');
  if (!fs.existsSync(composeDir)) return;

  if (!id.keepCloud) {
    ops.deleteFile(path.join(composeDir, 'compose.cloud.yaml'));
  }
  if (!id.keepMonolith) {
    ops.deleteFile(path.join(composeDir, 'compose.yaml'));
  }

  const prunedSpecs = id.mode === 'full' ? id.prunedExtensionSpecs || [] : [];
  const prunedSharedAssets = id.mode === 'full' ? id.prunedSharedAssets || [] : [];
  const prunedMarkerIds = collectExtensionExclusionMarkerIds(prunedSpecs, prunedSharedAssets);
  const prunedEnvVars = Array.from(new Set(prunedSpecs.flatMap(spec => spec.compose?.envVars || [])));
  const selectedIdSet = new Set(id.selectedExtensions || []);

  const imageReplacements = [
    [/ghcr\.io\/atengk\/ateng-solid-server/g, `ghcr.io/${id.imageOwner}/${id.serverRepoName}`],
    [/ghcr\.io\/atengk\/ateng-solid-cloud-gateway/g, `ghcr.io/${id.imageOwner}/${id.moduleNames.cloudGateway}`],
    [/ghcr\.io\/atengk\/ateng-solid-cloud-auth/g, `ghcr.io/${id.imageOwner}/${id.moduleNames.cloudAuth}`],
    [/ghcr\.io\/atengk\/ateng-solid-cloud-system/g, `ghcr.io/${id.imageOwner}/${id.moduleNames.cloudSystem}`],
    [/registry\.cn-chengdu\.aliyuncs\.com\/atengk\/ateng-solid-server/g, `registry.cn-chengdu.aliyuncs.com/${id.acrNamespace}/${id.serverRepoName}`],
    [/registry\.cn-chengdu\.aliyuncs\.com\/atengk\/ateng-solid-cloud-gateway/g, `registry.cn-chengdu.aliyuncs.com/${id.acrNamespace}/${id.moduleNames.cloudGateway}`],
    [/registry\.cn-chengdu\.aliyuncs\.com\/atengk\/ateng-solid-cloud-auth/g, `registry.cn-chengdu.aliyuncs.com/${id.acrNamespace}/${id.moduleNames.cloudAuth}`],
    [/registry\.cn-chengdu\.aliyuncs\.com\/atengk\/ateng-solid-cloud-system/g, `registry.cn-chengdu.aliyuncs.com/${id.acrNamespace}/${id.moduleNames.cloudSystem}`],
  ];

  for (const composeFile of ['compose.yaml', 'compose.cloud.yaml']) {
    const abs = path.join(composeDir, composeFile);
    if (!fs.existsSync(abs)) continue;
    if ((composeFile === 'compose.yaml' && !id.keepMonolith) || (composeFile === 'compose.cloud.yaml' && !id.keepCloud)) {
      continue;
    }
    let next = ops.readText(abs);
    if (id.mode === 'full') {
      if (prunedMarkerIds.length > 0) {
        next = stripYamlMarkerBlocks(next, prunedMarkerIds);
      }
      next = safeReplaceWithProtection(next, [...imageReplacements, ...docReplacements, ...javaAndConfigReplacements], {
        replaceAuthor,
      });
    } else {
      next = safeReplaceWithProtection(next, [[/ateng_solid/g, id.dbName]], { replaceAuthor });
    }
    ops.writeText(abs, next);
  }

  const envExample = path.join(composeDir, '.env.example');
  if (fs.existsSync(envExample)) {
    let nextEnv = ops.readText(envExample);
    if (id.serverMode === 'monolith') {
      nextEnv = nextEnv
        .replace(/^# (?:SYSTEM|AUTH|GATEWAY)_IMAGE=.*\r?\n/gm, '')
        .replace(/^SOLID_(?:GATEWAY|AUTH|SYSTEM|DUBBO)_PORT=.*\r?\n/gm, '')
        .replace(/\r?\n# -+\r?\n# 8\. Cloud 微服务模式 Nacos 配置[\s\S]*$/m, '\n');
    } else if (id.serverMode === 'cloud') {
      nextEnv = nextEnv
        .replace(/^# APP_IMAGE=.*\r?\n/gm, '')
        .replace(/^SOLID_SERVER_PORT=.*\r?\n/gm, '');
    }
    if (id.mode === 'full') {
      if (prunedMarkerIds.length > 0) {
        nextEnv = stripYamlMarkerBlocks(nextEnv, prunedMarkerIds);
      }
      if (prunedEnvVars.length > 0) {
        nextEnv = removeEnvVars(nextEnv, prunedEnvVars);
      }
      if ((id.allExtensionSpecs || []).length > 0) {
        nextEnv = applyExtensionRuntimeTogglesToEnv(nextEnv, id.allExtensionSpecs, selectedIdSet);
      }
      nextEnv = safeReplaceWithProtection(nextEnv, [...imageReplacements, ...docReplacements, ...javaAndConfigReplacements], {
        replaceAuthor,
      });
    } else {
      if (id.extensionsExplicit && (id.allExtensionSpecs || []).length > 0) {
        nextEnv = applyExtensionRuntimeTogglesToEnv(nextEnv, id.allExtensionSpecs, selectedIdSet);
      }
      nextEnv = safeReplaceWithProtection(
        nextEnv,
        [
          [/ateng_solid/g, id.dbName],
          [/\bAteng Solid\b/g, id.brandShortName],
        ],
        { replaceAuthor },
      );
    }
    ops.writeText(envExample, nextEnv);
  }
}

function deletePathSafely(ops, absPath) {
  if (!ops.isAlive(absPath)) return;
  if (fs.existsSync(absPath) && fs.statSync(absPath).isDirectory()) {
    ops.deleteDir(absPath);
  } else {
    ops.deleteFile(absPath);
  }
}

function adaptServerYamlText(rawText, id, javaAndConfigReplacements, replaceAuthor, { isProdFile = false, applyBrandToggles = true } = {}) {
  const isFull = id.mode === 'full';
  let nextYaml = safeReplaceWithProtection(rawText, javaAndConfigReplacements, { replaceAuthor });
  if (!isFull && applyBrandToggles && id.extensionsExplicit && (id.allExtensionSpecs || []).length > 0) {
    nextYaml = applyExtensionRuntimeTogglesToYaml(nextYaml, id.allExtensionSpecs, new Set(id.selectedExtensions || []), {
      isProdFile,
    });
  }
  if (isFull) {
    nextYaml = rewriteSolidConfigYamlBlock(nextYaml, id.configPrefix);
  }
  return nextYaml;
}

function pruneServerExtensionsFull(serverDir, id, ops) {
  const prunedSpecs = id.prunedExtensionSpecs || [];
  const prunedSharedAssets = id.prunedSharedAssets || [];
  if (id.mode !== 'full' || (prunedSpecs.length === 0 && prunedSharedAssets.length === 0)) {
    return;
  }

  const prunedModules = [];
  const prunedExtraPaths = [];
  const prunedGatewayRouteIds = [];
  const prunedGatewayExcludePaths = [];
  const prunedSecurityExcludePaths = [];
  const hostDepsByPom = new Map();
  const yamlMarkersByFile = new Map();
  const javaMarkersByFile = new Map();

  for (const spec of prunedSpecs) {
    for (const modName of spec.server?.mavenModules || []) {
      prunedModules.push(modName);
      ops.deleteDir(path.join(serverDir, modName));
    }
    for (const extraRel of spec.server?.extraPaths || []) {
      prunedExtraPaths.push(extraRel);
      deletePathSafely(ops, path.join(serverDir, extraRel));
    }
    for (const dep of spec.server?.hostDependencies || []) {
      const list = hostDepsByPom.get(dep.pomRelPath) || [];
      list.push(dep);
      hostDepsByPom.set(dep.pomRelPath, list);
    }
    for (const blk of spec.server?.yamlMarkerBlocks || []) {
      const list = yamlMarkersByFile.get(blk.fileRelPath) || [];
      list.push(blk.markerId);
      yamlMarkersByFile.set(blk.fileRelPath, list);
    }
    for (const blk of spec.server?.javaMarkerBlocks || []) {
      const list = javaMarkersByFile.get(blk.fileRelPath) || [];
      list.push(blk.markerId);
      javaMarkersByFile.set(blk.fileRelPath, list);
    }
    prunedGatewayRouteIds.push(...(spec.server?.gatewayRouteIds || []));
    prunedGatewayExcludePaths.push(...(spec.server?.gatewayExcludePaths || []));
    prunedSecurityExcludePaths.push(...(spec.server?.securityExcludePaths || []));
  }

  for (const asset of prunedSharedAssets) {
    for (const dep of asset.hostDependencies || []) {
      const list = hostDepsByPom.get(dep.pomRelPath) || [];
      list.push(dep);
      hostDepsByPom.set(dep.pomRelPath, list);
    }
    for (const blk of asset.yamlMarkerBlocks || []) {
      const list = yamlMarkersByFile.get(blk.fileRelPath) || [];
      list.push(blk.markerId);
      yamlMarkersByFile.set(blk.fileRelPath, list);
    }
    for (const blk of asset.javaMarkerBlocks || []) {
      const list = javaMarkersByFile.get(blk.fileRelPath) || [];
      list.push(blk.markerId);
      javaMarkersByFile.set(blk.fileRelPath, list);
    }
  }

  const allPrunedMarkerIds = collectExtensionExclusionMarkerIds(prunedSpecs, prunedSharedAssets);
  const rootPomPath = path.join(serverDir, 'pom.xml');
  if (ops.isAlive(rootPomPath)) {
    let rootPom = ops.readText(rootPomPath);
    rootPom = removeMavenModules(rootPom, prunedModules);
    rootPom = removeMavenDependencies(rootPom, prunedModules);
    if (allPrunedMarkerIds.length > 0) {
      rootPom = stripXmlMarkerBlocks(rootPom, allPrunedMarkerIds);
    }
    ops.writeText(rootPomPath, rootPom);
  }

  for (const [pomRel, deps] of hostDepsByPom.entries()) {
    if (!id.keepCloud && pomRel.replaceAll('\\', '/').includes('ateng-solid-cloud/')) {
      continue;
    }
    const pomAbs = path.join(serverDir, pomRel);
    if (!ops.isAlive(pomAbs)) continue;
    let pomText = ops.readText(pomAbs);
    const artifactIds = deps.map(d => d.artifactId);
    const markerIds = deps.map(d => d.markerId).filter(Boolean);
    pomText = removeMavenDependencies(pomText, artifactIds);
    if (markerIds.length > 0) {
      pomText = stripXmlMarkerBlocks(pomText, markerIds);
    }
    ops.writeText(pomAbs, pomText);
  }

  for (const [fileRel, markerIds] of yamlMarkersByFile.entries()) {
    const posixRel = fileRel.replaceAll('\\', '/');
    if (!id.keepCloud && (posixRel.includes('ateng-solid-cloud/') || posixRel.includes('deploy/nacos/'))) {
      continue;
    }
    const yamlAbs = path.join(serverDir, fileRel);
    if (!ops.isAlive(yamlAbs)) continue;
    ops.writeText(yamlAbs, stripYamlMarkerBlocks(ops.readText(yamlAbs), markerIds));
  }

  for (const [fileRel, markerIds] of javaMarkersByFile.entries()) {
    const posixRel = fileRel.replaceAll('\\', '/');
    if (!id.keepCloud && posixRel.includes('ateng-solid-cloud/')) {
      continue;
    }
    const javaAbs = path.join(serverDir, fileRel);
    if (!ops.isAlive(javaAbs)) continue;
    ops.writeText(javaAbs, stripJsMarkerBlocks(ops.readText(javaAbs), markerIds));
  }

  if (id.keepCloud) {
    if (prunedGatewayRouteIds.length > 0) {
      const routesAbs = path.join(serverDir, 'deploy', 'nacos', 'gateway-routes.json');
      if (ops.isAlive(routesAbs)) {
        ops.writeText(routesAbs, removeGatewayRoutesByIds(ops.readText(routesAbs), prunedGatewayRouteIds));
      }
    }
    if (prunedGatewayExcludePaths.length > 0) {
      for (const gwRel of [
        path.join('ateng-solid-cloud', 'ateng-solid-cloud-gateway', 'src', 'main', 'resources', 'application.yml'),
        path.join('deploy', 'nacos', 'ateng-solid-cloud-gateway.yaml'),
      ]) {
        const gwAbs = path.join(serverDir, gwRel);
        if (ops.isAlive(gwAbs)) {
          ops.writeText(gwAbs, removeYamlExcludePaths(ops.readText(gwAbs), prunedGatewayExcludePaths));
        }
      }
      for (const gwTestRel of [
        path.join(
          'ateng-solid-cloud',
          'ateng-solid-cloud-gateway',
          'src',
          'test',
          'java',
          'io',
          'github',
          'atengk',
          'solid',
          'cloud',
          'gateway',
          'CloudConfigTemplatesContractTest.java',
        ),
        path.join(
          'ateng-solid-cloud',
          'ateng-solid-cloud-gateway',
          'src',
          'test',
          'java',
          'io',
          'github',
          'atengk',
          'solid',
          'cloud',
          'gateway',
          'GatewayYamlBaselineTest.java',
        ),
      ]) {
        const gwTestAbs = path.join(serverDir, gwTestRel);
        if (ops.isAlive(gwTestAbs)) {
          ops.writeText(gwTestAbs, removeJavaExcludePaths(ops.readText(gwTestAbs), prunedGatewayExcludePaths));
        }
      }
    }
  }

  if (prunedSecurityExcludePaths.length > 0) {
    for (const secRel of [
      path.join(
        'ateng-solid-security',
        'src',
        'main',
        'java',
        'io',
        'github',
        'atengk',
        'solid',
        'security',
        'SolidSecurityWebMvcConfigurer.java',
      ),
      path.join(
        'ateng-solid-security',
        'src',
        'test',
        'java',
        'io',
        'github',
        'atengk',
        'solid',
        'security',
        'SolidSecuritySpiTest.java',
      ),
    ]) {
      const secAbs = path.join(serverDir, secRel);
      if (ops.isAlive(secAbs)) {
        ops.writeText(secAbs, removeJavaExcludePaths(ops.readText(secAbs), prunedSecurityExcludePaths));
      }
    }
  }
}

function adaptSelectedExtensionResources(modDir, oldModName, id, ops, javaAndConfigReplacements, replaceAuthor) {
  const isFull = id.mode === 'full';
  const autoConfigImports = path.join(
    modDir,
    'src',
    'main',
    'resources',
    'META-INF',
    'spring',
    'org.springframework.boot.autoconfigure.AutoConfiguration.imports',
  );
  if (isFull && ops.isAlive(autoConfigImports)) {
    ops.writeText(
      autoConfigImports,
      safeReplaceWithProtection(ops.readText(autoConfigImports), javaAndConfigReplacements, { replaceAuthor }),
    );
  }
  const springFactories = path.join(modDir, 'src', 'main', 'resources', 'META-INF', 'spring.factories');
  if (isFull && ops.isAlive(springFactories)) {
    ops.writeText(
      springFactories,
      safeReplaceWithProtection(ops.readText(springFactories), javaAndConfigReplacements, { replaceAuthor }),
    );
  }

  for (const scope of ['main', 'test']) {
    const resDir = path.join(modDir, 'src', scope, 'resources');
    if (!ops.isAlive(resDir)) continue;
    for (const file of walkFiles(resDir)) {
      if (!ops.isAlive(file)) continue;
      if (file.endsWith('.yml') || file.endsWith('.yaml')) {
        const base = path.basename(file);
        const isProdFile = base === 'application-prod.yml' || base === 'application-prod.yaml';
        if (isFull || base.startsWith('application')) {
          ops.writeText(
            file,
            adaptServerYamlText(ops.readText(file), id, javaAndConfigReplacements, replaceAuthor, {
              isProdFile,
              applyBrandToggles: base.startsWith('application'),
            }),
          );
        }
      } else if (file.endsWith('.sql')) {
        let sql = ops.readText(file);
        if (path.basename(file).includes('_init')) {
          sql = sql.replace(/'Ateng@2026'/g, `'${escapeSqlLiteral(id.initPassword)}'`);
          if (id.brandShortName && id.brandShortName !== 'Ateng Solid') {
            sql = sql.replace(/\bAteng Solid\b/g, escapeSqlLiteral(id.brandShortName));
          }
        }
        if (isFull) {
          sql = safeReplaceWithProtection(
            sql,
            [
              [new RegExp(escapeRegExp(oldModName), 'g'), id.extensionModuleMap?.[oldModName] || oldModName],
              [/\bAteng Solid\b/g, escapeSqlLiteral(id.brandShortName)],
              [/\bateng-solid\b/g, id.projectSlug],
            ],
            { replaceAuthor },
          );
        }
        ops.writeText(file, sql);
      }
    }
  }
}

/**
 * 执行 server 端脱壳、架构形态裁剪与品牌配置改造。
 *
 * @param {string} serverDir 后端工程目录
 * @param {object} id 派生标识对象
 * @param {import('../fs-ops.mjs').OpRecorder} ops 操作记录器
 * @param {string[]} warnings 警告输出数组
 */
export function customizeServer(serverDir, id, ops, warnings) {
  if (!serverDir || !fs.existsSync(serverDir) || !id.keepServer) {
    return;
  }

  const isFull = id.mode === 'full';
  const replaceAuthor = Boolean(id.options.replaceAuthor);
  const bootstrapDirName = 'ateng-solid-bootstrap';
  const systemDirName = 'ateng-solid-system';
  const securityDirName = 'ateng-solid-security';
  const cloudRootName = 'ateng-solid-cloud';
  const cloudShells = ['ateng-solid-cloud-gateway', 'ateng-solid-cloud-auth', 'ateng-solid-cloud-system'];
  const targetAppName = isFull ? id.serverRepoName : `${id.projectSlug}-server`;
  const snake = id.projectSlug.replaceAll('-', '_');
  const finalBootstrapName = id.keepMonolith ? id.moduleNames.bootstrap : id.moduleNames.coreTests;
  const selectedIdSet = new Set(id.selectedExtensions || []);
  const selectedExtSpecs = isFull ? id.selectedExtensionSpecs || [] : id.allExtensionSpecs || [];
  const selectedExtModules = selectedExtSpecs.flatMap(spec => spec.server?.mavenModules || []);

  // 0. full 模式下优先执行声明式未选扩展物理裁剪（删除目录、POM 声明/依赖、网关路由与白名单、YAML 围栏）
  if (isFull) {
    pruneServerExtensionsFull(serverDir, id, ops);
  }

  // 1. Flyway 迁移脚本改造（V1.0.1 种子口令/租户/部门 + full 态全量 SQL 注释替换，递归覆盖 mysql/postgresql 方言目录）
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
    [/\bAteng Solid\b/g, id.brandShortName],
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

  const allClassRenames = Array.from(new Set([...(id.extensionClassSuffixes || []), ...SOLID_CLASS_RENAMES])).sort(
    (a, b) => b.length - a.length,
  );
  const extModuleReplacements = Object.entries(id.extensionModuleMap || {})
    .sort((a, b) => b[0].length - a[0].length)
    .map(([oldMod, newMod]) => [new RegExp(escapeRegExp(oldMod), 'g'), newMod]);
  const extRouteReplacements = isFull ? buildExtensionRouteReplacements(id.allExtensionSpecs || [], id.projectSlug) : [];

  if (!isFull) {
    if (id.serverMode === 'cloud') {
      javaAndConfigReplacements.push([/ateng-solid-bootstrap/g, id.moduleNames.coreTests]);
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
    javaAndConfigReplacements.push([/Ateng@Login1/g, buildSafeCloudLoginPassword(id.classPrefix)]);
    for (const suffix of allClassRenames) {
      javaAndConfigReplacements.push([new RegExp(`\\bSolid${escapeRegExp(suffix)}\\b`, 'g'), `${id.classPrefix}${suffix}`]);
    }
    javaAndConfigReplacements.push(
      [/io\.github\.atengk\.solid/g, id.javaPackage],
      [/io\/github\/atengk\/solid/g, id.javaPackageSlash],
      [/ateng\.solid/g, id.configPrefix],
      ...extModuleReplacements,
      [/ateng-solid-cloud-gateway/g, id.moduleNames.cloudGateway],
      [/ateng-solid-cloud-auth/g, id.moduleNames.cloudAuth],
      [/ateng-solid-cloud-system/g, id.moduleNames.cloudSystem],
      [/ateng-solid-cloud/g, id.moduleNames.cloud],
      [/ateng-solid-bootstrap/g, finalBootstrapName],
      [/ateng-solid-system-api/g, id.moduleNames.systemApi],
      [/ateng-solid-system/g, id.moduleNames.system],
      [/ateng-solid-security/g, id.moduleNames.security],
      [/ateng-solid-auth/g, id.moduleNames.auth],
      [/ateng-solid-common/g, id.moduleNames.common],
      [/ateng-solid-server/g, id.serverRepoName],
      [/ateng-solid-admin-web-vben/g, id.adminWebVbenRepoName],
      [/ateng-solid-admin-web/g, id.adminWebRepoName],
      [/ateng-solid-mp/g, id.mpRepoName || `${id.projectSlug}-mp`],
      [/ateng-solid-app/g, id.appRepoName || `${id.projectSlug}-app`],
      [/ateng-solid-desktop/g, id.desktopRepoName || `${id.projectSlug}-desktop`],
      [/ateng-solid-test-/g, `${id.testSecretPrefix}-`],
      [/solid-test-/g, `${id.testSecretPrefix}-`],
      [/Ateng@Test2026/g, id.testPassword],
      [/ateng-solid-hikari/g, id.hikariPoolName],
      [/\bsolid-auth\b/g, `${id.projectSlug}-auth`],
      [/\bsolid-system\b/g, `${id.projectSlug}-system`],
      [/\bsolid-storage-local\b/g, `${id.projectSlug}-storage-local`],
      [/(?<![-a-zA-Z0-9_])solid-mp(?![a-zA-Z0-9_])/g, `${id.projectSlug}-mp`],
      [/(?<![-a-zA-Z0-9_])solid-app(?![a-zA-Z0-9_])/g, `${id.projectSlug}-app`],
      [/(?<![-a-zA-Z0-9_])solid-desktop(?![a-zA-Z0-9_])/g, id.desktopUrlScheme || `${id.projectSlug}-desktop`],
      [
        /(?<![-a-zA-Z0-9_])solid_desktop(?![a-zA-Z0-9_])/g,
        (id.desktopUrlScheme || `${id.projectSlug}-desktop`).replaceAll('-', '_'),
      ],
      ...extRouteReplacements,
      [/\bateng-solid\b/g, id.projectSlug],
      [/ateng_solid_test/g, id.testDbName],
      [/ateng_solid/g, id.dbName],
      [/SOLID_\[A-Z0-9_\]\+/g, `${id.envPrefix}_[A-Z0-9_]+`],
      [/\$\{SOLID_\*\}/g, `\${${id.envPrefix}_*}`],
      [/\bSOLID_([A-Z0-9_]+)\b/g, `${id.envPrefix}_$1`],
      [/\bsolid_env\b/g, `${snake}_env`],
      [/\bsolid_test\b/g, `${snake}_test`],
    );
  }

  // brand 与 full 均需完整改写 Redis key 前缀及内部测试断言
  javaAndConfigReplacements.push(
    [/:solid:/g, `:${id.redisKeyPrefix}`],
    [/key-prefix:\s*solid:/g, `key-prefix: ${id.redisKeyPrefix}`],
    [/"solid:rate_limit:"/g, `"${id.redisKeyPrefix}rate_limit:"`],
    [/"solid:idempotent:"/g, `"${id.redisKeyPrefix}idempotent:"`],
    [/"solid:"/g, `"${id.redisKeyPrefix}"`],
    [/`solid:`/g, `\`${id.redisKeyPrefix}\``],
    [/(?<![a-zA-Z0-9_-])solid:(?=[a-z0-9_:-])/g, id.redisKeyPrefix],
  );

  // 3. 更新 bootstrap YAML（monolith/both 原地写；cloud 纯微服务模式转移至 src/test/resources 并删除 src/main）
  const bootMainResourcesDir = path.join(serverDir, bootstrapDirName, 'src', 'main', 'resources');
  const bootTestResourcesDir = path.join(serverDir, bootstrapDirName, 'src', 'test', 'resources');
  if (fs.existsSync(bootMainResourcesDir)) {
    for (const file of fs.readdirSync(bootMainResourcesDir)) {
      if (!file.startsWith('application') || (!file.endsWith('.yml') && !file.endsWith('.yaml'))) {
        continue;
      }
      if (file === 'application-local.yml') {
        if (id.serverMode === 'cloud') {
          warnings.push('cloud 纯微服务模式已清理单体 src/main（未保留本地未跟踪配置 application-local.yml）');
        } else {
          warnings.push('已保留本地未跟踪配置 server/application-local.yml（请按需核对环境变量前缀与库名）');
        }
        continue;
      }
      const abs = path.join(bootMainResourcesDir, file);
      if (!ops.isAlive(abs)) continue;
      const isProdFile = file === 'application-prod.yml' || file === 'application-prod.yaml';
      const nextYaml = adaptServerYamlText(ops.readText(abs), id, javaAndConfigReplacements, replaceAuthor, {
        isProdFile,
      });
      if (id.serverMode === 'cloud') {
        ops.writeText(path.join(bootTestResourcesDir, file), nextYaml, { isNew: true });
      } else {
        ops.writeText(abs, nextYaml);
      }
    }
  }

  // 4. 更新 common 与 security 模块 AutoConfiguration.imports
  if (isFull) {
    for (const coreModDir of ['ateng-solid-common', securityDirName]) {
      const autoConfigImports = path.join(
        serverDir,
        coreModDir,
        'src',
        'main',
        'resources',
        'META-INF',
        'spring',
        'org.springframework.boot.autoconfigure.AutoConfiguration.imports',
      );
      if (fs.existsSync(autoConfigImports)) {
        const nextImports = safeReplaceWithProtection(ops.readText(autoConfigImports), javaAndConfigReplacements, {
          replaceAuthor,
        });
        ops.writeText(autoConfigImports, nextImports);
      }
    }
  }

  // 5. 若保留 Cloud，更新三壳 YAML、application-cloud-local.example.yml 与 deploy/nacos/*
  if (id.keepCloud) {
    const cloudSharedLocal = path.join(serverDir, cloudRootName, 'application-cloud-local.yml');
    if (fs.existsSync(cloudSharedLocal)) {
      warnings.push('已保留本地未跟踪配置 server/ateng-solid-cloud/application-cloud-local.yml（请按需核对变量前缀）');
    }
    const cloudSharedExample = path.join(serverDir, cloudRootName, 'application-cloud-local.example.yml');
    if (fs.existsSync(cloudSharedExample)) {
      let nextExample = safeReplaceWithProtection(ops.readText(cloudSharedExample), javaAndConfigReplacements, {
        replaceAuthor,
      });
      if (isFull) {
        nextExample = rewriteSolidConfigYamlBlock(nextExample, id.configPrefix);
      }
      ops.writeText(cloudSharedExample, nextExample);
    }

    for (const shellName of cloudShells) {
      const shellResDir = path.join(serverDir, cloudRootName, shellName, 'src', 'main', 'resources');
      if (!fs.existsSync(shellResDir)) continue;
      for (const file of fs.readdirSync(shellResDir)) {
        if (!file.startsWith('application') || (!file.endsWith('.yml') && !file.endsWith('.yaml'))) {
          continue;
        }
        if (file === 'application-local.yml') {
          warnings.push(`已保留本地未跟踪配置 ${shellName}/application-local.yml`);
          continue;
        }
        const abs = path.join(shellResDir, file);
        if (!ops.isAlive(abs)) continue;
        const isProdFile = file === 'application-prod.yml' || file === 'application-prod.yaml';
        const nextYaml = adaptServerYamlText(ops.readText(abs), id, javaAndConfigReplacements, replaceAuthor, {
          isProdFile,
        });
        ops.writeText(abs, nextYaml);
      }
    }

    const nacosDir = path.join(serverDir, 'deploy', 'nacos');
    if (ops.isAlive(nacosDir)) {
      const routesJson = path.join(nacosDir, 'gateway-routes.json');
      if (ops.isAlive(routesJson) && isFull) {
        ops.writeText(
          routesJson,
          safeReplaceWithProtection(ops.readText(routesJson), javaAndConfigReplacements, { replaceAuthor }),
        );
      }

      const nacosYamlRenames = [
        ['ateng-solid-common.yaml', `${id.moduleNames.common}.yaml`],
        ['ateng-solid-cloud-gateway.yaml', `${id.moduleNames.cloudGateway}.yaml`],
        ['ateng-solid-cloud-auth.yaml', `${id.moduleNames.cloudAuth}.yaml`],
        ['ateng-solid-cloud-system.yaml', `${id.moduleNames.cloudSystem}.yaml`],
      ];
      for (const [oldFile, newFile] of nacosYamlRenames) {
        const abs = path.join(nacosDir, oldFile);
        if (!ops.isAlive(abs)) continue;
        // Nacos 配置模板会直接被各微服务 application-prod.yml 导入，brand 开关调优须按 prod 规则遵守 skipProdFiles
        const nextYaml = adaptServerYamlText(ops.readText(abs), id, javaAndConfigReplacements, replaceAuthor, {
          isProdFile: true,
        });
        ops.writeText(abs, nextYaml);
        if (isFull && oldFile !== newFile) {
          ops.renameFile(abs, path.join(nacosDir, newFile));
        }
      }
    }
  }

  // 6. 更新 Java 源码与测试源码
  const processJavaRoot = srcSub => {
    if (!fs.existsSync(srcSub)) return;
    for (const file of walkFiles(srcSub)) {
      if (!file.endsWith('.java')) continue;
      const nextJava = safeReplaceWithProtection(ops.readText(file), javaAndConfigReplacements, { replaceAuthor });
      ops.writeText(file, nextJava);

      if (isFull) {
        const base = path.basename(file);
        for (const suffix of allClassRenames) {
          if (base === `Solid${suffix}.java`) {
            ops.renameFile(file, path.join(path.dirname(file), `${id.classPrefix}${suffix}.java`));
            break;
          }
        }
      }
    }
    if (isFull) {
      moveJavaPackageTree(srcSub, 'io/github/atengk/solid', id.javaPackageSlash, ops);
    }
  };

  const sharedCoreModules = [
    'ateng-solid-common',
    'ateng-solid-system-api',
    'ateng-solid-security',
    'ateng-solid-system',
    'ateng-solid-auth',
  ];
  for (const mod of sharedCoreModules) {
    const modDir = path.join(serverDir, mod);
    if (!fs.existsSync(modDir)) continue;
    processJavaRoot(path.join(modDir, 'src', 'main', 'java'));
    processJavaRoot(path.join(modDir, 'src', 'test', 'java'));
  }

  for (const extMod of selectedExtModules) {
    const modDir = path.join(serverDir, extMod);
    if (!ops.isAlive(modDir)) continue;
    processJavaRoot(path.join(modDir, 'src', 'main', 'java'));
    processJavaRoot(path.join(modDir, 'src', 'test', 'java'));
    adaptSelectedExtensionResources(modDir, extMod, id, ops, javaAndConfigReplacements, replaceAuthor);
  }

  // bootstrap 模块 Java 源码（cloud 模式迁移启动类至 src/test/java 并删除 src/main）
  const bootModDir = path.join(serverDir, bootstrapDirName);
  if (fs.existsSync(bootModDir)) {
    if (id.serverMode === 'cloud') {
      processJavaRoot(path.join(bootModDir, 'src', 'test', 'java'));
      const mainJavaApp = path.join(bootModDir, 'src', 'main', 'java', 'io', 'github', 'atengk', 'solid', 'SolidApplication.java');
      if (fs.existsSync(mainJavaApp)) {
        const nextApp = safeReplaceWithProtection(ops.readText(mainJavaApp), javaAndConfigReplacements, { replaceAuthor });
        const targetPkgSlash = isFull ? id.javaPackageSlash : 'io/github/atengk/solid';
        const targetAppClass = isFull ? `${id.classPrefix}Application.java` : 'SolidApplication.java';
        ops.writeText(path.join(bootModDir, 'src', 'test', 'java', targetPkgSlash, targetAppClass), nextApp, {
          isNew: true,
        });
      }
      ops.deleteDir(path.join(bootModDir, 'src', 'main'));
    } else {
      processJavaRoot(path.join(bootModDir, 'src', 'main', 'java'));
      processJavaRoot(path.join(bootModDir, 'src', 'test', 'java'));
    }
  }

  if (id.keepCloud) {
    for (const shellName of cloudShells) {
      const shellDir = path.join(serverDir, cloudRootName, shellName);
      if (!fs.existsSync(shellDir)) continue;
      processJavaRoot(path.join(shellDir, 'src', 'main', 'java'));
      processJavaRoot(path.join(shellDir, 'src', 'test', 'java'));
    }
  }

  // 7. 裁剪多余后端资产（monolith 删 cloud/nacos/cloud.sh；cloud 删 server.sh）
  if (id.serverMode === 'monolith') {
    ops.deleteDir(path.join(serverDir, cloudRootName));
    ops.deleteDir(path.join(serverDir, 'deploy', 'nacos'));
    ops.deleteFile(path.join(serverDir, 'scripts', 'cloud.sh'));
  } else if (id.serverMode === 'cloud') {
    ops.deleteFile(path.join(serverDir, 'scripts', 'server.sh'));
  }

  // 8. 更新根与子模块 pom.xml（兼顾 brand 裁剪与 full 全量脱壳）
  const targetRepoCoord = id.gitOrg ? `${id.gitOrg}/${id.serverRepoName}` : `YOUR_ORG/${id.serverRepoName}`;
  const targetOwner = id.gitOrg || 'YOUR_ORG';
  const pomReplacements = [
    [
      /https:\/\/github\.com\/atengk\/ateng-solid-server/g,
      id.gitBaseUrl ? `${id.gitBaseUrl}/${id.serverRepoName}` : `https://example.com/${id.serverRepoName}`,
    ],
    [/<groupId>io\.github\.atengk<\/groupId>/g, `<groupId>${id.groupId}</groupId>`],
    ...extModuleReplacements,
    [/ateng-solid-cloud-gateway/g, id.moduleNames.cloudGateway],
    [/ateng-solid-cloud-auth/g, id.moduleNames.cloudAuth],
    [/ateng-solid-cloud-system/g, id.moduleNames.cloudSystem],
    [/ateng-solid-cloud/g, id.moduleNames.cloud],
    [/ateng-solid-bootstrap/g, finalBootstrapName],
    [/ateng-solid-system-api/g, id.moduleNames.systemApi],
    [/ateng-solid-system/g, id.moduleNames.system],
    [/ateng-solid-security/g, id.moduleNames.security],
    [/ateng-solid-auth/g, id.moduleNames.auth],
    [/ateng-solid-common/g, id.moduleNames.common],
    [/ateng-solid-server/g, id.serverRepoName],
    [/\bateng-solid\b/g, id.projectSlug],
  ];

  const rootPomPath = path.join(serverDir, 'pom.xml');
  if (fs.existsSync(rootPomPath)) {
    let rootPom = ops.readText(rootPomPath);
    rootPom = pruneRootPomForServerMode(rootPom, id);
    if (!isFull) {
      if (id.serverMode === 'both') {
        rootPom = rootPom.replace(/<description>[^<]*<\/description>/, `<description>${id.appTitle}后端服务</description>`);
      }
    } else {
      rootPom = safeReplaceWithProtection(rootPom, pomReplacements, { replaceAuthor });
    }
    ops.writeText(rootPomPath, rootPom);
  }

  const bootPomPath = path.join(bootModDir, 'pom.xml');
  if (fs.existsSync(bootPomPath)) {
    let bootPom = ops.readText(bootPomPath);
    if (id.serverMode === 'cloud') {
      bootPom = pruneBootstrapPomForCloud(bootPom, id);
    }
    if (isFull) {
      bootPom = safeReplaceWithProtection(bootPom, pomReplacements, { replaceAuthor });
    }
    ops.writeText(bootPomPath, bootPom);
  }

  const docReplacements = [
    [
      /https:\/\/github\.com\/atengk\/ateng-solid-server/g,
      id.gitBaseUrl ? `${id.gitBaseUrl}/${id.serverRepoName}` : `https://example.com/${id.serverRepoName}`,
    ],
    [
      /https:\/\/github\.com\/atengk\/ateng-solid/g,
      id.gitBaseUrl ? `${id.gitBaseUrl}/${id.projectSlug}` : `https://example.com/${id.projectSlug}`,
    ],
    [/atengk\/ateng-solid-server/g, targetRepoCoord],
    [/atengk\/ateng-solid/g, id.gitOrg ? `${id.gitOrg}/${id.projectSlug}` : `YOUR_ORG/${id.projectSlug}`],
    ...javaAndConfigReplacements,
  ];

  // 9. 更新 deploy/docker 与 deploy/compose（同时适配 brand 与 full）
  const dockerfilePath = path.join(serverDir, 'deploy', 'docker', 'Dockerfile');
  if (fs.existsSync(dockerfilePath)) {
    ops.writeText(
      dockerfilePath,
      updateServerDockerfile(ops.readText(dockerfilePath), id, docReplacements, replaceAuthor),
    );
  }
  updateServerDeployCompose(serverDir, id, ops, docReplacements, javaAndConfigReplacements, replaceAuthor);

  // 10. 更新 release.yml 中的后端制品与矩阵裁剪（若非 Monorepo 留存）
  const releaseYmlPath = path.join(serverDir, '.github', 'workflows', 'release.yml');
  if (id.topology !== 'monorepo' && fs.existsSync(releaseYmlPath)) {
    let relText = pruneServerReleaseYml(ops.readText(releaseYmlPath), id);
    if (isFull) {
      relText = safeReplaceWithProtection(relText, docReplacements, { replaceAuthor });
    }
    ops.writeText(releaseYmlPath, relText);
  }

  // brand 模式下只需处理 bootstrap -> core-tests 目录重命名并止步
  if (!isFull) {
    if (id.serverMode === 'cloud' && fs.existsSync(bootModDir)) {
      ops.renameDir(bootModDir, path.join(serverDir, finalBootstrapName));
    }
    return;
  }

  // 11. full 模式更新其余 POM（sharedCore + 已选扩展 + cloud）
  const otherPoms = [
    ...sharedCoreModules.map(m => path.join(serverDir, m, 'pom.xml')),
    ...selectedExtModules.map(m => path.join(serverDir, m, 'pom.xml')),
    ...(id.keepCloud
      ? [
          path.join(serverDir, cloudRootName, 'pom.xml'),
          ...cloudShells.map(s => path.join(serverDir, cloudRootName, s, 'pom.xml')),
        ]
      : []),
  ];
  for (const pom of otherPoms) {
    if (!ops.isAlive(pom)) continue;
    ops.writeText(pom, safeReplaceWithProtection(ops.readText(pom), pomReplacements, { replaceAuthor }));
  }

  // 12. full 模式提前更新各模块 CONTEXT.md / README.md（必须在目录重命名前完成）
  const docTargetModules = [
    ...sharedCoreModules,
    ...selectedExtModules,
    bootstrapDirName,
    ...(id.keepCloud ? [cloudRootName, ...cloudShells.map(s => path.join(cloudRootName, s))] : []),
  ];
  for (const modOldRel of docTargetModules) {
    const modDir = path.join(serverDir, modOldRel);
    if (!ops.isAlive(modDir)) continue;
    for (const docName of ['CONTEXT.md', 'README.md']) {
      const docPath = path.join(modDir, docName);
      if (!ops.isAlive(docPath)) continue;
      let next = safeReplaceWithProtection(ops.readText(docPath), docReplacements, { replaceAuthor });
      next = rewriteMarkdownYamlBlocks(next, id.configPrefix);
      ops.writeText(docPath, next);
    }
  }

  // 13. full 模式重命名全部保留模块目录（先内层 Cloud 三壳，后外层 Cloud 父目录）
  const dirMappings = [
    ['ateng-solid-common', id.moduleNames.common],
    ['ateng-solid-system-api', id.moduleNames.systemApi],
    ['ateng-solid-security', id.moduleNames.security],
    ['ateng-solid-system', id.moduleNames.system],
    ['ateng-solid-auth', id.moduleNames.auth],
    ['ateng-solid-bootstrap', finalBootstrapName],
  ];
  for (const [oldDir, newDir] of dirMappings) {
    ops.renameDir(path.join(serverDir, oldDir), path.join(serverDir, newDir));
  }
  for (const extMod of selectedExtModules) {
    const targetExtDir = id.extensionModuleMap?.[extMod] || extMod;
    const oldAbs = path.join(serverDir, extMod);
    if (extMod !== targetExtDir && ops.isAlive(oldAbs)) {
      ops.renameDir(oldAbs, path.join(serverDir, targetExtDir));
    }
  }
  if (id.keepCloud) {
    const cloudDirAbs = path.join(serverDir, cloudRootName);
    if (fs.existsSync(cloudDirAbs)) {
      ops.renameDir(path.join(cloudDirAbs, 'ateng-solid-cloud-gateway'), path.join(cloudDirAbs, id.moduleNames.cloudGateway));
      ops.renameDir(path.join(cloudDirAbs, 'ateng-solid-cloud-auth'), path.join(cloudDirAbs, id.moduleNames.cloudAuth));
      ops.renameDir(path.join(cloudDirAbs, 'ateng-solid-cloud-system'), path.join(cloudDirAbs, id.moduleNames.cloudSystem));
      ops.renameDir(cloudDirAbs, path.join(serverDir, id.moduleNames.cloud));
    }
  }

  // 14. full 模式更新 scripts/server.sh 与 scripts/cloud.sh
  const shReplacements = [
    ...allClassRenames.map(suffix => [new RegExp(`\\bSolid${escapeRegExp(suffix)}\\b`, 'g'), `${id.classPrefix}${suffix}`]),
    ...extModuleReplacements,
    [/ateng-solid-cloud-gateway/g, id.moduleNames.cloudGateway],
    [/ateng-solid-cloud-auth/g, id.moduleNames.cloudAuth],
    [/ateng-solid-cloud-system/g, id.moduleNames.cloudSystem],
    [/ateng-solid-cloud/g, id.moduleNames.cloud],
    [/ateng-solid-bootstrap/g, finalBootstrapName],
    [/ateng-solid-server/g, id.serverRepoName],
    [/load_windows_solid_env/g, `load_windows_${snake}_env`],
    [/SOLID_\*/g, `${id.envPrefix}_*`],
    [/\bSOLID_([A-Z0-9_]+)\b/g, `${id.envPrefix}_$1`],
    [/\^SOLID_\[A-Za-z0-9_\]\*\$/g, `^${id.envPrefix}_[A-Za-z0-9_]*$`],
    [/\bateng-solid\b/g, id.projectSlug],
  ];
  for (const shName of ['server.sh', 'cloud.sh']) {
    if ((shName === 'server.sh' && !id.keepMonolith) || (shName === 'cloud.sh' && !id.keepCloud)) {
      continue;
    }
    const shPath = path.join(serverDir, 'scripts', shName);
    if (fs.existsSync(shPath)) {
      ops.writeText(shPath, safeReplaceWithProtection(ops.readText(shPath), shReplacements, { replaceAuthor }));
    }
  }

  // 15. .cliff.toml、SECURITY.md、CONTRIBUTING.md、.github 与 AI 治理文档切换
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
      if (path.basename(file) === 'release.yml') continue;
      let next = safeReplaceWithProtection(ops.readText(file), docReplacements, { replaceAuthor });
      if (path.basename(file) === 'CODEOWNERS') {
        next = next.replace(/@atengk\b/g, `@${id.gitOrg || 'maintainers'}`);
      }
      ops.writeText(file, next);
    }
  }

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
    if (!id.keepCloud) {
      ops.deleteFile(path.join(agentsDir, 'cloud-readiness.md'));
    }
    if (id.topology !== 'monorepo') {
      ops.writeText(path.join(agentsDir, 'extension-guide.md'), renderExtensionGuideMd(id), { isNew: true });
      ops.writeText(path.join(agentsDir, 'issue-tracker.md'), renderIssueTrackerMd(id));
      for (const file of walkFiles(agentsDir)) {
        if (!ops.isAlive(file)) continue;
        const base = path.basename(file);
        if (base === 'extension-guide.md' || base === 'issue-tracker.md') continue;
        let next = safeReplaceWithProtection(ops.readText(file), docReplacements, { replaceAuthor });
        next = next.replace(/foundation-first-gate\.md/g, 'extension-guide.md');
        next = rewriteMarkdownYamlBlocks(next, id.configPrefix);
        ops.writeText(file, next);
      }
    } else if (id.keepCloud) {
      const cloudGuide = path.join(agentsDir, 'cloud-readiness.md');
      if (fs.existsSync(cloudGuide)) {
        let next = safeReplaceWithProtection(ops.readText(cloudGuide), docReplacements, { replaceAuthor });
        next = rewriteMarkdownYamlBlocks(next, id.configPrefix);
        ops.writeText(cloudGuide, next);
      }
    }
  }

  ops.writeText(path.join(serverDir, 'AGENTS.md'), renderServerAgentsMd(id));
  ops.writeText(path.join(serverDir, 'README.md'), renderServerReadme(id));
  ops.writeText(path.join(serverDir, 'llms.txt'), renderServerLlms(id));

  const rootCtxMap = path.join(serverDir, 'CONTEXT-MAP.md');
  if (fs.existsSync(rootCtxMap)) {
    ops.writeText(rootCtxMap, renderPrunedServerContextMap(id));
  }
}
