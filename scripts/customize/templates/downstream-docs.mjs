/**
 * 下游二开态 AI 治理文档与 Monorepo 聚合 CI 模板生成器（支持架构形态裁剪，彻底摘除原厂底座改码门禁与公开上游坐标）。
 *
 * @author Ateng
 * @since 2026-11-29
 */

/**
 * 构建根工作区保留端表格行与描述片段。
 *
 * @param {object} id 派生标识对象
 * @returns {string[]} 子端概述行列表
 */
function buildActiveStackBullets(id) {
  const lines = [];
  if (id.keepServer) {
    let archDesc = '同源双装配（5 模块共享核 + 单体壳 + Cloud 三壳）';
    if (id.serverMode === 'monolith') {
      archDesc = '单体 6 模块架构（5 模块共享核 + 单体启动壳）';
    } else if (id.serverMode === 'cloud') {
      archDesc = `微服务架构（5 模块共享核 + Cloud 三壳 + \`${id.moduleNames.coreTests}\` 纯测试模块）`;
    }
    lines.push(`- 后端服务：[\`${id.serverRepoName}\`](./${id.serverRepoName})（Java 21 / Spring Boot 3.3 / ${archDesc}，包名 \`${id.javaPackage}.*\`）`);
  }
  if (id.keepAdminWeb) {
    lines.push(`- 管理后台${id.keepBothFrontends ? '（自研极简版，28000）' : ''}：[\`${id.adminWebRepoName}\`](./${id.adminWebRepoName})（Node 22+ / pnpm 11+ / Vue 3.5 / TS Strict / Tailwind v4 无 Preflight）`);
  }
  if (id.keepAdminWebVben) {
    lines.push(`- 管理后台${id.keepBothFrontends ? '（VBen 生态版，28001）' : '（VBen 生态版，28001）'}：[\`${id.adminWebVbenRepoName}\`](./${id.adminWebVbenRepoName})（Node 22.18+ / pnpm 12+ / Vue Vben Admin v5 / antdv-next / \`${id.vbenAppDir}\`）`);
  }
  if (id.keepMp) {
    lines.push(`- 移动端小程序 / H5（28002）：[\`${id.mpRepoName}\`](./${id.mpRepoName})（Node 22+ / pnpm 11+ / UniApp Vue 3 / \`@wot-ui/ui\` v2 / UnoCSS）`);
  }
  if (id.keepApp) {
    lines.push(`- 跨平台原生 App（Android + iOS）：[\`${id.appRepoName}\`](./${id.appRepoName})（Flutter / Dart 3 / Riverpod / GoRouter / Dio，包名 \`${id.appDartPackage}\`）`);
  }
  if (id.keepDesktop) {
    lines.push(`- 跨平台桌面工作台（28003）：[\`${id.desktopRepoName}\`](./${id.desktopRepoName})（Tauri v2 Rust 原生壳 + React 19 / \`@base-ui/react\` / Tailwind v4，标识 \`${id.desktopIdentifier}\`）`);
  }
  if (id.keepPortalWeb) {
    lines.push(`- 对外企业官网与多租户 CMS 门户（28004）：[\`${id.portalWebRepoName}\`](./${id.portalWebRepoName})（React 19 + React Router v8 SSR + Express 5 + \`@base-ui/react\` + Tailwind v4）`);
  }
  return lines;
}

/**
 * 构建根工作区二开态 AGENTS.md。
 *
 * @param {object} id 派生标识对象
 * @returns {string} Markdown 正文
 */
export function renderRootAgentsMd(id) {
  const isMono = id.topology === 'monorepo';
  const activeRepos = [];
  if (id.keepServer) activeRepos.push(`\`${id.serverRepoName}\``);
  if (id.keepAdminWeb) activeRepos.push(`\`${id.adminWebRepoName}\``);
  if (id.keepAdminWebVben) activeRepos.push(`\`${id.adminWebVbenRepoName}\``);
  if (id.keepMp) activeRepos.push(`\`${id.mpRepoName}\``);
  if (id.keepApp) activeRepos.push(`\`${id.appRepoName}\``);
  if (id.keepDesktop) activeRepos.push(`\`${id.desktopRepoName}\``);
  if (id.keepPortalWeb) activeRepos.push(`\`${id.portalWebRepoName}\``);

  const repoRule = isMono
    ? `- **单仓统一管理（Monorepo）**：留存子工程同处单一 Git 仓库（${activeRepos.join('、')}），统一使用 \`dev\`（日常开发）+ \`main\`（只读发布）与 Conventional Commits；未获明确指令前改动保留工作区，暂存显式指定路径（禁 \`git add .\`/\`-A\`）。`
    : `- **仓库隔离与双分支（Polyrepo）**：各子仓（${activeRepos.join('、')}）独立提交推送，严禁将子仓源码提交到根仓；统一 \`main\`（只读发布）+ \`dev\`（日常开发）与 Conventional Commits；未获明确指令前改动保留工作区，暂存显式指定路径（禁 \`git add .\`/\`-A\`）。`;

  const syncLine = isMono
    ? ''
    : `- **公共规约单源同步**：跨端公共规约仅在根仓 \`docs/agents/{contracts,extension-guide,coding-standards,documentation-specification}.md\` 修改，改完运行 \`bash scripts/workspace.sh sync-rules\` 同步子仓。\n`;

  const stackDesc = [
    id.keepServer ? '`ateng-boot`' : '',
    id.keepCloud ? '`ateng-cloud`' : '',
    id.keepAdminWeb ? '`ateng-ui`' : '',
    id.keepAdminWebVben ? 'Vue Vben Admin v5' : '',
    id.keepMp ? 'UniApp + Wot UI v2' : '',
    id.keepApp ? 'Flutter' : '',
    id.keepDesktop ? 'Tauri v2 + React 19' : '',
    id.keepPortalWeb ? 'React 19 + React Router v8 SSR' : '',
  ]
    .filter(Boolean)
    .join(' 与 ');

  const versionSources = [];
  if (id.keepServer) versionSources.push(`\`${id.serverRepoName}/pom.xml\``);
  if (id.keepAdminWeb) versionSources.push(`\`${id.adminWebRepoName}/package.json\``);
  if (id.keepAdminWebVben) versionSources.push(`\`${id.adminWebVbenRepoName}/package.json\``);
  if (id.keepMp) versionSources.push(`\`${id.mpRepoName}/package.json\``);
  if (id.keepApp) versionSources.push(`\`${id.appRepoName}/pubspec.yaml\``);
  if (id.keepDesktop) {
    versionSources.push(`\`${id.desktopRepoName}/package.json\``);
    versionSources.push(`\`${id.desktopRepoName}/src-tauri/Cargo.toml\``);
  }
  if (id.keepPortalWeb) {
    versionSources.push(`\`${id.portalWebRepoName}/package.json\``);
  }

  const targets = [
    id.keepServer && (id.keepAdminWeb || id.keepAdminWebVben || id.keepMp || id.keepPortalWeb) ? 'all' : '',
    id.keepServer ? 'server' : '',
    id.keepAdminWeb ? 'admin-web' : '',
    id.keepAdminWebVben ? 'admin-web-vben' : '',
    id.keepMp ? 'mp' : '',
    id.keepApp ? 'app' : '',
    id.keepDesktop ? 'desktop' : '',
    id.keepPortalWeb ? 'portal-web' : '',
  ]
    .filter(Boolean)
    .join('|');

  const subAgentsLinks = [
    '[`llms.txt`](./llms.txt)',
    '[`CONTEXT-MAP.md`](./CONTEXT-MAP.md)',
    id.keepServer ? `[\`${id.serverRepoName}/AGENTS.md\`](./${id.serverRepoName}/AGENTS.md)` : '',
    id.keepAdminWeb ? `[\`${id.adminWebRepoName}/AGENTS.md\`](./${id.adminWebRepoName}/AGENTS.md)` : '',
    id.keepAdminWebVben ? `[\`${id.adminWebVbenRepoName}/AGENTS.md\`](./${id.adminWebVbenRepoName}/AGENTS.md)` : '',
    id.keepMp ? `[\`${id.mpRepoName}/AGENTS.md\`](./${id.mpRepoName}/AGENTS.md)` : '',
    id.keepApp ? `[\`${id.appRepoName}/AGENTS.md\`](./${id.appRepoName}/AGENTS.md)` : '',
    id.keepDesktop ? `[\`${id.desktopRepoName}/AGENTS.md\`](./${id.desktopRepoName}/AGENTS.md)` : '',
    id.keepPortalWeb ? `[\`${id.portalWebRepoName}/AGENTS.md\`](./${id.portalWebRepoName}/AGENTS.md)` : '',
  ]
    .filter(Boolean)
    .join(' · ');

  const testCmdNote = id.keepE2e ? ' | test' : '';

  return `# ${id.projectSlug} 工作区开发规范 (AGENTS.md)

**${id.appTitle}**（代号 \`${id.projectSlug}\`）是基于 ${stackDesc || '独立基础设施'} 构建的企业级业务系统（依赖版本真源见 ${versionSources.join(' 与 ')}）。

${buildActiveStackBullets(id).join('\n')}

---

## 1. 工作区核心纪律

${repoRule}
- **验证门禁时机（仅推送前执行）**：严禁每次修改完都执行耗时的全量测试或前端四合一检查，统一在最终准备推送至远端前执行一次全量验证门禁。
- **业务扩展与底座复用原则**：优先消费已引入的通用底座能力；新增行业业务通过独立扩展模块（后端 \`biz-*\` + SPI + 独立 Flyway，前端独立业务视图/模块）装配，不篡改或污染 \`auth\` / \`system\` 框架内核与 \`sys_*\` 核心系统表（业务表统一采用 \`biz_*\` 前缀）。
${syncLine}- **代码署名约定**：新建源码文件头部统一使用 \`@author ${id.authorName}\` 与当前日期 \`@since YYYY-MM-DD\`；修改既有文件保留原作者署名。
- **零明文凭据**：真实连接串与密钥仅存 \`.gitignore\` 忽略的 \`application-local.yml\` / \`.env.local\`，入库文件统一使用 \`\${${id.envPrefix}_*}\` 环境变量占位符。

---

## 2. 工作区命令 (\`scripts/workspace.sh\` / \`scripts/${id.artifactPrefix}.sh\`)

\`\`\`bash
bash scripts/workspace.sh init
bash scripts/${id.artifactPrefix}.sh <start | stop | restart | status | logs | build | check${testCmdNote}> [${targets}]
\`\`\`

---

## 3. 按需必读文档

| 何时必先读 | 文档 |
| :--- | :--- |
| 改接口、错误码、DDL、多租户、权限码、枚举或 Excel 协议 | [\`docs/agents/contracts.md\`](./docs/agents/contracts.md) |
| 设计新服务/页面、拆分大类、写注释或做 Code Review | [\`docs/agents/coding-standards.md\`](./docs/agents/coding-standards.md) |
| 新增业务模块、扩展 SPI、自定义表或复用底座能力 | [\`docs/agents/extension-guide.md\`](./docs/agents/extension-guide.md) |
| 功能通过测试后逆向沉淀模块 \`README.md\` 与 \`llms.txt\` | [\`docs/agents/documentation-specification.md\`](./docs/agents/documentation-specification.md) |
| 查阅工作区拓扑与各端规范 | ${subAgentsLinks} |
`;
}

/**
 * 构建根工作区二开态 README.md。
 *
 * @param {object} id 派生标识对象
 * @returns {string} Markdown 正文
 */
export function renderRootReadmeMd(id) {
  const repoRows = [];
  if (id.keepServer) {
    const serverDesc =
      id.serverMode === 'monolith'
        ? `后端单体服务（Java 根包 \`${id.javaPackage}\`，6 模块）`
        : id.serverMode === 'cloud'
          ? `后端微服务三壳（Java 根包 \`${id.javaPackage}\`，含 \`${id.moduleNames.coreTests}\`）`
          : `后端核心服务（Java 根包 \`${id.javaPackage}\`，单体 + Cloud 双装配）`;
    repoRows.push(`| [\`${id.serverRepoName}\`](./${id.serverRepoName}) | ${serverDesc} | Java 21 / Spring Boot 3.3 / MyBatis-Plus / Sa-Token / Flyway |`);
  }
  if (id.keepAdminWeb) {
    repoRows.push(`| [\`${id.adminWebRepoName}\`](./${id.adminWebRepoName}) | PC 管理后台前端工程（自研版） | Node 22+ / pnpm 11+ / Vue 3.5 / Vite 6 / TypeScript Strict / TailwindCSS v4 |`);
  }
  if (id.keepAdminWebVben) {
    repoRows.push(`| [\`${id.adminWebVbenRepoName}\`](./${id.adminWebVbenRepoName}) | PC 管理后台前端工程（VBen 生态版，\`${id.vbenAppDir}\`） | Node 22.18+ / pnpm 12+ / Vue Vben Admin v5 / antdv-next / VxeTable |`);
  }
  if (id.keepMp) {
    repoRows.push(`| [\`${id.mpRepoName}\`](./${id.mpRepoName}) | 移动端小程序与 H5 消费端工程 | Node 22+ / pnpm 11+ / UniApp Vue 3 / \`@wot-ui/ui\` v2 / UnoCSS |`);
  }
  if (id.keepApp) {
    repoRows.push(`| [\`${id.appRepoName}\`](./${id.appRepoName}) | 跨平台原生 App 消费端工程（Android + iOS） | Flutter / Dart 3 / Riverpod / GoRouter / Dio |`);
  }
  if (id.keepDesktop) {
    repoRows.push(`| [\`${id.desktopRepoName}\`](./${id.desktopRepoName}) | 跨平台企业员工桌面效率工作台 | Tauri v2 (Rust) / React 19 / \`@base-ui/react\` / Tailwind CSS v4 |`);
  }
  if (id.keepPortalWeb) {
    repoRows.push(`| [\`${id.portalWebRepoName}\`](./${id.portalWebRepoName}) | 对外企业官网与多租户 CMS 内容门户端 | Node 22+ / pnpm 11+ / React 19 / React Router v8 SSR / Express 5 / \`@base-ui/react\` |`);
  }
  if (id.keepE2e) {
    repoRows.push(`| [\`e2e\`](./e2e) | 全栈双驱动 E2E 结合测试套件 | Node 22+ / Playwright / Vitest |`);
  }

  const copySteps = [];
  if (id.keepServer) {
    if (id.keepMonolith) {
      copySteps.push(
        `cp ${id.serverRepoName}/${id.moduleNames.bootstrap}/src/main/resources/application-local.example.yml \\\n   ${id.serverRepoName}/${id.moduleNames.bootstrap}/src/main/resources/application-local.yml`,
      );
    }
    if (id.keepCloud) {
      copySteps.push(
        `cp ${id.serverRepoName}/${id.moduleNames.cloud}/application-cloud-local.example.yml \\\n   ${id.serverRepoName}/${id.moduleNames.cloud}/application-cloud-local.yml`,
      );
    }
  }
  if (id.keepAdminWeb) {
    copySteps.push(`cp ${id.adminWebRepoName}/.env.example ${id.adminWebRepoName}/.env.local`);
  }
  if (id.keepAdminWebVben) {
    copySteps.push(`cp ${id.adminWebVbenRepoName}/${id.vbenAppDir}/.env.example ${id.adminWebVbenRepoName}/${id.vbenAppDir}/.env.local`);
  }
  if (id.keepMp) {
    copySteps.push(`cp ${id.mpRepoName}/.env.example ${id.mpRepoName}/.env.local`);
  }
  if (id.keepApp) {
    copySteps.push(`cp ${id.appRepoName}/config/dart_defines.example.json ${id.appRepoName}/config/dart_defines.local.json`);
  }
  if (id.keepDesktop) {
    copySteps.push(`cp ${id.desktopRepoName}/.env.example ${id.desktopRepoName}/.env.local`);
  }
  if (id.keepPortalWeb) {
    copySteps.push(`cp ${id.portalWebRepoName}/.env.example ${id.portalWebRepoName}/.env.local`);
  }

  const testCmds = [];
  if (id.keepServer) {
    testCmds.push(`- 后端离线测试（H2 + 内存降级 + ArchUnit）：\`cd ${id.serverRepoName} && mvn clean test -B -T 1C -nsu\``);
  }
  if (id.keepAdminWeb) {
    testCmds.push(`- 自研前端四合一门禁：\`cd ${id.adminWebRepoName} && pnpm typecheck && pnpm lint && pnpm test && pnpm build\``);
  }
  if (id.keepAdminWebVben) {
    testCmds.push(`- VBen 前端四合一门禁：\`cd ${id.adminWebVbenRepoName} && pnpm typecheck && pnpm lint && pnpm test && pnpm build\``);
  }
  if (id.keepMp) {
    testCmds.push(`- 移动端小程序五步门禁：\`cd ${id.mpRepoName} && pnpm typecheck && pnpm lint && pnpm test && pnpm build:h5 && pnpm build:mp-weixin && pnpm check:size\``);
  }
  if (id.keepApp) {
    testCmds.push(`- 原生 App 离线门禁：\`cd ${id.appRepoName} && flutter pub get && dart format --output=none --set-exit-if-changed . && flutter analyze --fatal-infos && flutter test --exclude-tags live-backend\``);
  }
  if (id.keepDesktop) {
    testCmds.push(`- 跨平台桌面工作台八步门禁：\`cd ${id.desktopRepoName} && pnpm typecheck && pnpm lint && pnpm test && pnpm build && pnpm check:ext-prune && cargo fmt --manifest-path src-tauri/Cargo.toml --all -- --check && cargo clippy --manifest-path src-tauri/Cargo.toml --all-targets -- -D warnings && cargo test --manifest-path src-tauri/Cargo.toml\``);
  }
  if (id.keepPortalWeb) {
    testCmds.push(`- 企业官网门户四合一门禁：\`cd ${id.portalWebRepoName} && pnpm typecheck && pnpm lint && pnpm test && pnpm build\``);
  }

  const securityTip = id.keepServer
    ? `\n> **安全提醒**：首次初始化数据库后，请尽快修改内置系统参数 \`sys.user.initPassword\` 的默认初始密码。\n`
    : '';

  return `# ${id.appTitle} (${id.projectSlug})

${id.subSlogan}

## 仓库结构

| 目录 | 职责说明 | 技术栈 |
| :--- | :--- | :--- |
${repoRows.join('\n')}

## 快速初始化与本地启动

\`\`\`bash
# 1. 初始化 Git Hooks 与工具链巡检
bash scripts/workspace.sh init

# 2. 复制本地隐私配置模板并填写真实连接串（切勿提交至 Git）
${copySteps.join('\n')}

# 3. 检查并一键启停留存服务
bash scripts/${id.artifactPrefix}.sh check
bash scripts/${id.artifactPrefix}.sh start
\`\`\`
${securityTip}
## 离线测试命令

${testCmds.join('\n')}
`;
}

/**
 * 构建根工作区二开态 CONTEXT-MAP.md。
 *
 * @param {object} id 派生标识对象
 * @returns {string} Markdown 正文
 */
export function renderRootContextMapMd(id) {
  const contexts = [`- **[Root 根工作区](./AGENTS.md)**：工程治理脚本、跨端契约规范与研发文档中心。`];
  if (id.keepServer) {
    let srvTopology = '';
    if (id.serverMode === 'monolith') {
      srvTopology = `单体 6 模块（\`${id.moduleNames.common}\` -> \`${id.moduleNames.systemApi}\` -> {\`${id.moduleNames.security}\`, \`${id.moduleNames.system}\`, \`${id.moduleNames.auth}\`} -> \`${id.moduleNames.bootstrap}\`）`;
    } else if (id.serverMode === 'cloud') {
      srvTopology = `微服务共享核 + Cloud 三壳（\`${id.moduleNames.cloudGateway}\` / \`${id.moduleNames.cloudAuth}\` / \`${id.moduleNames.cloudSystem}\`）+ 纯测试模块 \`${id.moduleNames.coreTests}\``;
    } else {
      srvTopology = `同源双装配（共享核 + \`${id.moduleNames.bootstrap}\` 单体壳 + \`${id.moduleNames.cloud}\` 微服务三壳）`;
    }
    contexts.push(`- **[Backend 后端核心](./${id.serverRepoName}/CONTEXT-MAP.md)**（\`${id.serverRepoName}\`）：${srvTopology}，包名 \`${id.javaPackage}.*\`。`);
  }
  if (id.keepAdminWeb) {
    contexts.push(`- **[Admin Web 管理后台](./${id.adminWebRepoName}/CONTEXT.md)**（\`${id.adminWebRepoName}\`）：Vue 3.5 + TypeScript Strict + \`@atengk/*\` + TailwindCSS v4（无 Preflight）单页管理后台，品牌真源收敛于 \`src/config/brand.ts\`。`);
  }
  if (id.keepAdminWebVben) {
    contexts.push(`- **[Admin Web VBen 管理后台](./${id.adminWebVbenRepoName}/CONTEXT.md)**（\`${id.adminWebVbenRepoName}\`）：Vue Vben Admin v5 + \`antdv-next\` + VxeTable 管理后台（\`${id.vbenAppDir}\`），品牌真源收敛于 \`src/preferences.ts\`。`);
  }
  if (id.keepMp) {
    contexts.push(`- **[MiniProgram 移动端消费端](./${id.mpRepoName}/CONTEXT.md)**（\`${id.mpRepoName}\`）：UniApp Vue 3 + \`@wot-ui/ui\` v2 + UnoCSS 小程序与 H5 消费端，品牌真源收敛于 \`src/config/brand.ts\`。`);
  }
  if (id.keepApp) {
    contexts.push(`- **[Native App 跨平台原生端](./${id.appRepoName}/CONTEXT.md)**（\`${id.appRepoName}\`）：Flutter Android + iOS 双原生消费端（Android \`${id.appAndroidId}\` / iOS \`${id.appIosBundleId}\`），品牌真源收敛于 \`lib/core/config/brand_config.dart\`。`);
  }
  if (id.keepDesktop) {
    contexts.push(`- **[Desktop 跨平台桌面工作台](./${id.desktopRepoName}/CONTEXT.md)**（\`${id.desktopRepoName}\`）：Tauri v2 Rust 原生壳 + React 19 B 端员工效率工作台（Identifier \`${id.desktopIdentifier}\` / Scheme \`${id.desktopUrlScheme}://\`），品牌真源收敛于 \`src/core/config/brand.ts\` 与 \`src-tauri/src/core/brand.rs\`。`);
  }
  if (id.keepPortalWeb) {
    contexts.push(`- **[Portal Web 企业官网与 CMS 门户](./${id.portalWebRepoName}/CONTEXT.md)**（\`${id.portalWebRepoName}\`）：React 19 + React Router v8 SSR + Express 5 对外企业官网与多租户 CMS 门户，静态兜底品牌收敛于 \`app/config/brand.ts\`。`);
  }
  if (id.keepE2e) {
    contexts.push(`- **[E2E 全栈测试套件](./e2e/CONTEXT.md)**（\`e2e/\`）：跨端黑盒双驱动验收测试。`);
  }

  return `# Context Map: ${id.projectSlug}

**${id.appTitle}**（\`${id.projectSlug}\`）按既定架构形态裁剪交付，支持业务域独立插拔扩展。

## Contexts

${contexts.join('\n')}

## 核心约束律

1. **三层扩展隔离律**：\`auth\` / \`system\` 保持平台内核纯净，新增行业业务采用独立模块与 \`biz_*\` 业务表挂载，避免篡改 \`sys_*\` 内核表或侵入通用鉴权主线。
2. **跨端契约唯一真源律**：\`docs/agents/contracts.md\` 定义统一响应 \`Result<T>\`、6 位错误码、雪花 \`string\` 主键与 \`tenant_id BIGINT\` 协议，前后端严格对齐。
3. **实例品牌静态真源律**：前端文案、标题、标语、主色与存储键前缀统一在构建/配置期单源管控，不随跨租户切换动态变标。
`;
}

/**
 * 构建根工作区二开态 llms.txt。
 *
 * @param {object} id 派生标识对象
 * @returns {string} Markdown 正文
 */
export function renderRootLlmsTxt(id) {
  const versionSources = [];
  if (id.keepServer) versionSources.push(`[${id.serverRepoName}/pom.xml](./${id.serverRepoName}/pom.xml)`);
  if (id.keepAdminWeb) versionSources.push(`[${id.adminWebRepoName}/package.json](./${id.adminWebRepoName}/package.json)`);
  if (id.keepAdminWebVben) versionSources.push(`[${id.adminWebVbenRepoName}/package.json](./${id.adminWebVbenRepoName}/package.json)`);
  if (id.keepMp) versionSources.push(`[${id.mpRepoName}/package.json](./${id.mpRepoName}/package.json)`);
  if (id.keepApp) versionSources.push(`[${id.appRepoName}/pubspec.yaml](./${id.appRepoName}/pubspec.yaml)`);
  if (id.keepDesktop) {
    versionSources.push(`[${id.desktopRepoName}/package.json](./${id.desktopRepoName}/package.json)`);
    versionSources.push(`[${id.desktopRepoName}/src-tauri/Cargo.toml](./${id.desktopRepoName}/src-tauri/Cargo.toml)`);
  }
  if (id.keepPortalWeb) {
    versionSources.push(`[${id.portalWebRepoName}/package.json](./${id.portalWebRepoName}/package.json)`);
  }

  const subLinks = [];
  if (id.keepServer) {
    subLinks.push(`- [${id.serverRepoName} AI 索引](./${id.serverRepoName}/llms.txt) | [后端规范](./${id.serverRepoName}/AGENTS.md)`);
  }
  if (id.keepAdminWeb) {
    subLinks.push(`- [${id.adminWebRepoName} AI 索引](./${id.adminWebRepoName}/llms.txt) | [自研前端规范](./${id.adminWebRepoName}/AGENTS.md)`);
  }
  if (id.keepAdminWebVben) {
    subLinks.push(`- [${id.adminWebVbenRepoName} AI 索引](./${id.adminWebVbenRepoName}/llms.txt) | [VBen 前端规范](./${id.adminWebVbenRepoName}/AGENTS.md)`);
  }
  if (id.keepMp) {
    subLinks.push(`- [${id.mpRepoName} AI 索引](./${id.mpRepoName}/llms.txt) | [小程序规范](./${id.mpRepoName}/AGENTS.md)`);
  }
  if (id.keepApp) {
    subLinks.push(`- [${id.appRepoName} AI 索引](./${id.appRepoName}/llms.txt) | [原生 App 规范](./${id.appRepoName}/AGENTS.md)`);
  }
  if (id.keepDesktop) {
    subLinks.push(`- [${id.desktopRepoName} AI 索引](./${id.desktopRepoName}/llms.txt) | [桌面工作台规范](./${id.desktopRepoName}/AGENTS.md)`);
  }
  if (id.keepPortalWeb) {
    subLinks.push(`- [${id.portalWebRepoName} AI 索引](./${id.portalWebRepoName}/llms.txt) | [企业官网门户规范](./${id.portalWebRepoName}/AGENTS.md)`);
  }

  return `# ${id.projectSlug}

> ${id.appTitle}全栈工程工作区。

## AI 编程助手必读约定 (Instructions for AI Agents)

- **基线版本真源**：依赖版本查阅 ${versionSources.join(' 与 ')}。
- **代码署名规范**：新建文件头部统一使用 \`@author ${id.authorName}\` 与当前日期 \`@since YYYY-MM-DD\`。
- **二开扩展边界**：优先复用已引入的通用底座能力；新业务通过独立扩展模块（\`biz-*\`）与独立前端视图实现，不侵入内核主表 \`sys_*\`。

## 核心规范与架构索引

- [工作区开发规范](./AGENTS.md): 分支纪律、运行命令与按需文档导航
- [工作区上下文地图](./CONTEXT-MAP.md): 根工作区与各端上下文边界
- [跨端通信与数据契约](./docs/agents/contracts.md): 响应信封 \`Result<T>\`、6 位错误码、雪花 \`string\` 主键与权限标识
- [编码规范、架构拆解与注释准则](./docs/agents/coding-standards.md): 公共提取阶梯、大类拆分线、事务防 N+1 与注释规范
- [二开扩展与底座复用指南](./docs/agents/extension-guide.md): \`biz-*\` 独立扩展、SPI 接入与底座消费边界
- [文档 1:1 保真与模块规范](./docs/agents/documentation-specification.md): 测试驱动沉淀与 \`README.md\` 规范

## 子工程入口

${subLinks.join('\n')}
`;
}

/**
 * 构建二开态业务扩展与底座复用指南（替代上游跨仓改码 SOP）。
 *
 * @param {object} id 派生标识对象
 * @returns {string} Markdown 正文
 */
export function renderExtensionGuideMd(id) {
  const sections = [
    `# 二开业务扩展与底座复用指南 (extension-guide.md)

本文档指导团队成员与 AI Agent 在 **${id.appTitle}**（\`${id.projectSlug}\`）中规范扩展新业务功能并复用既有基础设施底座。

---

## 1. 三层架构边界

| 层级 | 工程载体 | 职责边界 |
| :--- | :--- | :--- |
| **底层基础设施** | ${[id.keepServer ? '`ateng-boot`' : '', id.keepCloud ? '`ateng-cloud`' : '', id.keepAdminWeb ? '`@atengk/*`' : '', id.keepAdminWebVben ? '`@vben/*`' : '', id.keepMp ? '`@wot-ui/ui` / UniApp' : '', id.keepApp ? 'Flutter / Dart 3' : '', id.keepDesktop ? 'Tauri v2 / React 19 / `@base-ui/react`' : '', id.keepPortalWeb ? 'React 19 / React Router v8 SSR / `@base-ui/react`' : ''].filter(Boolean).join(' / ')} | 提供通用基础能力与 UI 套件；按配置与 SPI 消费，不篡改上游版本锁 |
| **通用管理内核** | ${id.keepServer ? `\`${id.moduleNames.common}\` / \`${id.moduleNames.security}\` / \`${id.moduleNames.system}\` / \`${id.moduleNames.auth}\` 与` : ''}管理端基础页 | 承载认证、RBAC、组织架构、多租户、动态字典与审计日志；尽量保持内核稳定与最小修改 |
| **项目二开业务域** | 后端 \`biz-*\` 模块与前端独立业务模块/视图 | 承载具体业务领域逻辑、业务表（\`biz_*\`）与业务页面 |`,
  ];

  if (id.keepServer) {
    sections.push(`---

## 2. 后端扩展建议

1. **包名与模块隔离**：业务类置于 \`${id.javaPackage}.biz.<domain>\`（或独立 Maven 模块），遵守 \`ArchitectureGuardTest\` 全部静态约束（构造器注入、零字段注入、Controller 返回 \`Result<T>\`、禁止泄漏 \`Entity\`）。
2. **自定义配置收口**：新增业务配置统一使用 \`@ConfigurationProperties(prefix = "${id.configPrefix}.<domain>")\`，禁散落 \`@Value\`；环境变量统一以 \`${id.envPrefix}_\` 为前缀。
3. **扩展点优先**：扩展认证方式实现 \`AuthGrantHandler\`；扩展审计存储实现 \`OperateLogStorageProvider\`；新增系统枚举直接实现 \`IBaseEnum\` 并纳入 \`${id.javaPackage}\` 扫描包即可自动注册至 \`/admin/system/enums\`。
4. **数据库表命名**：业务新表统一使用 \`biz_*\` 前缀，需支持多租户隔离的业务表携带 \`tenant_id BIGINT NOT NULL DEFAULT 0\` 并实现 \`TenantAware<Long>\`；若需保留多库切换能力，DDL 按 \`{vendor}\` 分层，常规 SQL 优先标准 ANSI SQL（0/1 开关列实体映射用 \`Integer\`）。`);
  }

  if (id.keepAdminWeb) {
    sections.push(`---

## ${id.keepServer ? '3' : '2'}. 自研管理端（\`${id.adminWebRepoName}\`）扩展建议

1. **强类型 API 与雪花 ID**：所有新业务接口定义于 \`src/api/<domain>/\`，复用 \`adminHttpClient\`，所有主键与 \`tenantId\` 一律声明为 \`string\`。
2. **品牌与样式对齐**：引用 \`src/config/brand.ts\` 获取实例品牌与 \`brandStorageKey\`；样式延续 TailwindCSS v4（无 Preflight）布局类名 + \`src/styles/tokens.css\` CSS 变量（严禁硬编码 Hex 色值）。
3. **复用通用组件**：优先使用 \`AtengQueryForm\`、\`AtengTable\`、\`AtengDialog\`、\`AtengDrawer\`、\`AtengDict*\` 与 \`usePagination\` / \`useDetailDialogState\` / \`useConfirmAction\`。`);
  }

  if (id.keepAdminWebVben) {
    const idx = (id.keepServer ? 1 : 0) + (id.keepAdminWeb ? 1 : 0) + 2;
    sections.push(`---

## ${idx}. VBen 生态端（\`${id.adminWebVbenRepoName}\`）扩展建议

1. **业务目录边界**：业务代码统一落在 \`${id.vbenAppDir}/src/{api,views,store,router}/\`，严禁修改上游框架包 \`packages/*\` 与 \`internal/*\`。
2. **强类型 API 与雪花 ID**：接口定义于 \`${id.vbenAppDir}/src/api/<domain>/\` 并经 \`src/api/index.ts\` 桶导出，所有主键与 \`tenantId\` 一律声明为 \`string\`。
3. **复用 VBen 原生能力**：列表页使用 \`useVbenVxeGrid\`，表单弹窗使用 \`useVbenForm\` + \`useVbenModal\` / \`useVbenDrawer\`，品牌偏好集中配置在 \`${id.vbenAppDir}/src/preferences.ts\`。`);
  }

  if (id.keepMp) {
    const idx = (id.keepServer ? 1 : 0) + (id.keepAdminWeb ? 1 : 0) + (id.keepAdminWebVben ? 1 : 0) + 2;
    sections.push(`---

## ${idx}. 移动端小程序与 H5 端（\`${id.mpRepoName}\`）扩展建议

1. **生态隔离**：严禁引入 \`@atengk/*\`、\`APP-PLUS\` 条件编译或 \`v-html\`；平台条件编译统一收口至 \`src/utils/platform.ts\`。
2. **强类型 API 与分包**：接口定义于 \`src/api/\` 并统一走 \`/app/**\` 契约；新增业务页面优先落入独立分包，严控主包体积严格小于 \`1.8MB\`。
3. **品牌单源**：文案、标题、主色与存储键前缀统一引用 \`src/config/brand.ts\`（前缀 \`${id.mpStoragePrefix}-\`）；真实微信 AppID 仅写本地 \`.env.local\`。`);
  }

  if (id.keepApp) {
    const idx =
      (id.keepServer ? 1 : 0) +
      (id.keepAdminWeb ? 1 : 0) +
      (id.keepAdminWebVben ? 1 : 0) +
      (id.keepMp ? 1 : 0) +
      2;
    sections.push(`---

## ${idx}. 跨平台原生 App 端（\`${id.appRepoName}\`）扩展建议

1. **纯手写与生态隔离**：延续纯手写 Riverpod + Dart 3 不可变模型，严禁引入 \`@atengk/*\` 或 \`build_runner\`。
2. **原生标识与品牌单源**：Android \`${id.appAndroidId}\`、iOS \`${id.appIosBundleId}\` 与 URL Scheme \`${id.appUrlScheme}\` 已完成独立配置；实例品牌与备案号集中维护在 \`lib/core/config/brand_config.dart\`（存储前缀 \`${id.appStoragePrefix}_\`）。
3. **本地敏感文件隔离**：\`config/dart_defines.local.json\`、\`android/key.properties\`、\`android/local.properties\` 严禁提交版本库。`);
  }

  if (id.keepDesktop) {
    const idx =
      (id.keepServer ? 1 : 0) +
      (id.keepAdminWeb ? 1 : 0) +
      (id.keepAdminWebVben ? 1 : 0) +
      (id.keepMp ? 1 : 0) +
      (id.keepApp ? 1 : 0) +
      2;
    sections.push(`---

## ${idx}. 跨平台桌面工作台（\`${id.desktopRepoName}\`）扩展建议

1. **无环分层与生态隔离**：延续 Tauri v2 Rust 托管网关 + React 19 + \`@base-ui/react\`，严禁引入 \`@atengk/*\` 或 \`radix-ui\`；业务层严禁绕过 \`src/bridge/\` 裸调 Tauri API。
2. **四域标识与扩展边界**：二进制名 \`${id.desktopRepoName}\`、Identifier \`${id.desktopIdentifier}\`、Rust Lib \`${id.desktopRustLib}\` 与 Scheme \`${id.desktopUrlScheme}://\` 已独立收敛；新增业务模块落入 \`src/modules/\` 与 \`src-tauri/src/modules/\`，保持零横向耦合。
3. **本地敏感文件隔离**：\`.env.local\`、\`src-tauri/tauri.local.conf.json\` 及 \`*.key\`/\`*.pem\`/\`*.p12\`/\`*.pfx\` 严禁提交版本库。`);
  }

  if (id.keepPortalWeb) {
    const idx =
      (id.keepServer ? 1 : 0) +
      (id.keepAdminWeb ? 1 : 0) +
      (id.keepAdminWebVben ? 1 : 0) +
      (id.keepMp ? 1 : 0) +
      (id.keepApp ? 1 : 0) +
      (id.keepDesktop ? 1 : 0) +
      2;
    sections.push(`---

## ${idx}. 对外企业官网与多租户 CMS 门户（\`${id.portalWebRepoName}\`）扩展建议

1. **生态与安全五禁令**：延续 React 19 + React Router v8 SSR + Express 5 + \`@base-ui/react\`，严禁引入 \`@atengk/*\`、\`radix-ui\`、\`dangerouslySetInnerHTML\`、客户端导入 \`*.server\`/\`server/**\` 与全量 \`motion.*\`。
2. **静态兜底与运行态品牌边界**：静态兜底品牌集中维护在 \`app/config/brand.ts\`（存储前缀 \`${id.portalStoragePrefix}\`）与 \`app/styles/tokens.css\`（\`--solid-portal-*\`）；多租户运行态品牌由后端 \`/portal/bootstrap\` 动态覆写。
3. **零反射 SEO 与私有配置隔离**：权威公网基址仅源自站点主域名或显式配置的 \`PORTAL_PUBLIC_ORIGIN\`，严禁反射入站 \`Host\`；本地覆写仅存 \`.env.local\` 与 \`.env.*.local\`。`);
  }

  return `${sections.join('\n\n')}\n`;
}

/**
 * 构建二开态工单与协作指南（彻底移除上游公开仓库坐标）。
 *
 * @param {object} id 派生标识对象
 * @returns {string} Markdown 正文
 */
export function renderIssueTrackerMd(id) {
  const repoCoord = id.gitOrg ? `${id.gitOrg}/${id.projectSlug}` : '<YOUR_ORG>/<YOUR_REPO>';
  const ghTip = id.gitOrg
    ? `当前工作区仓库坐标为 \`${repoCoord}\`（操作子仓请对应目标仓库地址）。`
    : '请在团队内部平台或当前仓库中管理需求与缺陷工单；执行 `gh` 操作前请先核实 `git remote -v` 指向本团队自有仓库。';

  const scopes = [];
  if (id.keepServer) scopes.push(`   - \`[server]\`：后端 \`${id.serverRepoName}\` 变更；`);
  if (id.keepAdminWeb) scopes.push(`   - \`[admin-web]\`：自研前端 \`${id.adminWebRepoName}\` 变更；`);
  if (id.keepAdminWebVben) scopes.push(`   - \`[admin-web-vben]\`：VBen 前端 \`${id.adminWebVbenRepoName}\` 变更；`);
  if (id.keepMp) scopes.push(`   - \`[mp]\`：移动端小程序 \`${id.mpRepoName}\` 变更；`);
  if (id.keepApp) scopes.push(`   - \`[app]\`：跨平台原生 App \`${id.appRepoName}\` 变更；`);
  if (id.keepDesktop) scopes.push(`   - \`[desktop]\`：跨平台桌面工作台 \`${id.desktopRepoName}\` 变更；`);
  if (id.keepPortalWeb) scopes.push(`   - \`[portal-web]\`：对外企业官网与多租户 CMS 门户 \`${id.portalWebRepoName}\` 变更；`);
  if (
    id.keepServer &&
    (id.keepAdminWeb || id.keepAdminWebVben || id.keepMp || id.keepApp || id.keepDesktop || id.keepPortalWeb)
  ) {
    scopes.push(`   - \`[fullstack]\`：跨端联调与发布配置任务。`);
  }

  return `# 工单与协作规范 (Issue Tracker)

${ghTip}

## 常用工作约定

1. **禁止跨仓库误提单**：创建或检索 Issue 前，确认目标为本团队自有仓库，严禁向开源上游脚手架或第三方底座仓库提交本项目的业务需求。
2. **工单前缀建议**：
${scopes.join('\n')}
3. **Windows PowerShell 安全准则**：传多行文本使用 \`-F <file>\`（先写会话临时文件，禁止污染仓库目录），含 \`@\` 参数加双引号（如 \`"@me"\`）。
4. **显式 Git 授权**：未获得开发者明确指令前，变更保留本地工作区，不擅自 \`git commit\` / \`git push\`。
`;
}

/**
 * 构建后端二开态 AGENTS.md（按 serverMode 动态输出准确模块拓扑）。
 *
 * @param {object} id 派生标识对象
 * @returns {string} Markdown 正文
 */
export function renderServerAgentsMd(id) {
  const cloudIntro = id.keepCloud ? ' + `ateng-cloud-bom`' : '';
  let archTitle = '同源双装配（5 模块共享核 + 单体壳 + Cloud 三壳）';
  let shellBullets = `  - \`${id.moduleNames.bootstrap}\`（单体启动宿主、配置与 17 条共享核 \`ArchitectureGuardTest\`）；\n  - \`${id.moduleNames.cloud}\`（\`gateway\` / \`auth\` / \`system\` 微服务启动壳群与各自架构守卫）。`;
  let cloudReadinessLink = ' · [`docs/agents/cloud-readiness.md`](./docs/agents/cloud-readiness.md)';

  if (id.serverMode === 'monolith') {
    archTitle = '单体 6 模块架构（5 模块共享核 + 单体启动宿主）';
    shellBullets = `  - \`${id.moduleNames.bootstrap}\`（单体启动宿主、配置、事件桥接与 17 条 \`ArchitectureGuardTest\` 守卫）。`;
    cloudReadinessLink = '';
  } else if (id.serverMode === 'cloud') {
    archTitle = '微服务架构（5 模块共享核 + Cloud 三壳 + 纯测试验证模块）';
    shellBullets = `  - \`${id.moduleNames.cloud}\`（\`${id.moduleNames.cloudGateway}\` / \`${id.moduleNames.cloudAuth}\` / \`${id.moduleNames.cloudSystem}\` 微服务启动壳群）；\n  - \`${id.moduleNames.coreTests}\`（无生产产物的共享核离线集成测试与 17 条 \`ArchitectureGuardTest\` 守卫专用模块）。`;
  }

  return `# ${id.serverRepoName} 后端工程规范 (AGENTS.md)

\`${id.serverRepoName}\` 是基于 Java 21 LTS（虚拟线程）+ Spring Boot 3.3 + \`ateng-boot-bom\`${cloudIntro} 构建的 **${archTitle}** 后端核心服务。根包名 \`${id.javaPackage}.*\`，依赖版本真源见 [\`pom.xml\`](./pom.xml)。

---

## 1. 模块边界与依赖铁律

- **共享核单向依赖 + 启动宿主隔离**：
  - \`${id.moduleNames.common}\`（\`100xxx\` 公共常量、错误码、枚举、事件端口）；
  - \`${id.moduleNames.systemApi}\`（\`102xxx\` 纯 Java \`Remote*Service\` 契约与 DTO/VO，仅依赖 \`common\`；禁 Web/ORM/Entity 与 \`Result<T>\`）；
  - \`${id.moduleNames.security}\`（跨启动壳零持久层 MVC 运行时安全护栏，仅依赖 \`common\` + \`system-api\`）；
  - \`${id.moduleNames.system}\`（实现 \`*-api\`，\`/admin/system/**\`，Flyway 迁移置 \`${id.moduleNames.system}/src/main/resources/db/migration/system/{vendor}/\`）；
  - \`${id.moduleNames.auth}\`（\`/admin/auth/**\`，\`101xxx\`，仅依赖 \`common\` + \`system-api\`，禁依赖 \`system\` 与 \`security\`）；
${shellBullets}
- **扩展边界**：新增行业业务通过独立 Maven 模块或 \`${id.javaPackage}.biz.*\` 扩展装配，优先消费 \`ateng-boot-*\` 既有 Starter，严禁引入 \`ateng-boot-all\` 或跨模块 SQL JOIN / 外键。

---

## 2. Java 21、持久层与安全硬约束

- **分层与对象映射**：强制 \`@RequiredArgsConstructor\` 构造器注入（禁 \`@Autowired\` 字段注入）；Controller 显式返回 \`Result<T>\` / \`PageResult<VO>\`（禁 Entity 出入参）；I/O 临界区用 \`ReentrantLock\` 替代 \`synchronized\`；模型转换使用 \`BeanUtil\` 或静态工厂。
- **实体阶梯与多库兼容**：业务主表继 \`BaseLogicEntity\`（业务新表前缀 \`biz_*\`），流水关联表继 \`BaseIdEntity\`；SQL 禁 \`\${}\` 拼接，常规查询优先兼容 H2 与目标关系型数据库（0/1 开关列实体映射用 \`Integer\`）。
- **多租户、认证与配置**：
  - 租户开关配置键 \`${id.configPrefix}.tenant.enabled\` 与 \`ateng.boot.mybatis-plus.tenant.enabled\` 必须保持一致；
  - 管理端 \`/admin/**\` 绑定 \`loginType="admin"\`（请求头 \`satoken-admin\`），超管角色 \`super_admin\`；
  - 业务扩展配置收口于 \`@ConfigurationProperties(prefix = "${id.configPrefix}.*")\`，禁 \`@RefreshScope\` 与零散 \`@Value\`；环境变量统一 \`${id.envPrefix}_*\`。
- **代码署名**：新建文件使用 \`@author ${id.authorName}\`。

---

## 3. 离线验证与按需必读

- 推送至远端前本地执行一次 \`mvn clean test -B -T 1C -nsu\`（H2 + 内存降级 + \`ArchitectureGuardTest\` 全绿；日常增量修改无需每次重跑全量测试）。
- 真实凭据仅存 \`.gitignore\` 忽略的 \`application-local.yml\`${id.keepCloud ? ' / `application-cloud-local.yml`' : ''}。
- 规范索引：[\`docs/agents/contracts.md\`](./docs/agents/contracts.md) · [\`docs/agents/coding-standards.md\`](./docs/agents/coding-standards.md)${cloudReadinessLink} · [\`docs/agents/extension-guide.md\`](./docs/agents/extension-guide.md) · [\`llms.txt\`](./llms.txt)
`;
}

/**
 * 构建自研前端二开态 AGENTS.md。
 *
 * @param {object} id 派生标识对象
 * @returns {string} Markdown 正文
 */
export function renderAdminWebAgentsMd(id) {
  return `# ${id.adminWebRepoName} 前端工程规范 (AGENTS.md)

\`${id.adminWebRepoName}\` 是基于 Node 22+ / pnpm 11+ / Vue 3.5+ / TypeScript Strict / Vite / Pinia / Element Plus / \`@atengk/{core,vue,element-plus}\` + TailwindCSS v4（禁用 Preflight）的管理后台工程。依赖版本真源见 [\`package.json\`](./package.json)。

---

## 1. 依赖与品牌单源约束

- **复用底座能力**：优先使用 \`@atengk/core\`、\`@atengk/vue\`、\`@atengk/element-plus\` 提供的 HTTP 客户端、权限/租户管理、\`AtengTable\` / \`AtengQueryForm\` / \`AtengDialog\` / \`AtengDrawer\` 等能力；禁引入 \`lodash\`、\`moment\`、Vuex、Options API。
- **品牌单一真源**：应用标题、短名、标语、页脚、Logo 模式与浏览器存储前缀（\`${id.storagePrefix}-\`）全部收口在 \`src/config/brand.ts\`，严禁在页面或单测中分散硬编码。

---

## 2. 协议、Vue 3.5 与样式硬约束

- **强类型 \`src/api/*\`**：对齐后端 \`/admin/**\` 契约；所有雪花 ID 与 \`tenantId\` 一律声明为 \`string\`；列表兜底返回 \`[]\`；\`createAtengVue({ superAdminRoles: ['super_admin'] })\` 必须保留。
- **Vue 3.5 SFC**：统一 \`<script setup lang="ts">\` + 泛型 \`defineProps<{...}>()\` / \`defineEmits<{...}>()\`；严禁 \`any\` 与直接突变 \`props\`；表单保留“内存真明文”，列表渲染调用 \`formatMask*\`；副作用必须在 \`onUnmounted\` / \`onScopeDispose\` 释放。
- **TailwindCSS v4（禁 Preflight）**：仅导入 \`tailwindcss/theme.css\` 与 \`tailwindcss/utilities.css\`；色彩统一收口在 \`src/styles/tokens.css\`，严禁组件内硬编码 Hex 色值。
- **代码署名**：新建文件使用 \`@author ${id.authorName}\`。

---

## 3. 验证门禁与按需必读

- 推送至远端前本地执行一次四合一检查：\`pnpm typecheck && pnpm lint && pnpm test && pnpm build\`（日常增量修改无需每次重复执行全量四合一）。
- 私人接口代理与密钥仅存 \`.env.local\`（参考 \`.env.example\`）。
- 规范索引：[\`docs/agents/styling-and-ateng-ui.md\`](./docs/agents/styling-and-ateng-ui.md) · [\`docs/agents/contracts.md\`](./docs/agents/contracts.md) · [\`docs/agents/coding-standards.md\`](./docs/agents/coding-standards.md) · [\`docs/agents/extension-guide.md\`](./docs/agents/extension-guide.md) · [\`llms.txt\`](./llms.txt)
`;
}

/**
 * 构建 VBen 生态端二开态 AGENTS.md。
 *
 * @param {object} id 派生标识对象
 * @returns {string} Markdown 正文
 */
export function renderAdminWebVbenAgentsMd(id) {
  return `# ${id.adminWebVbenRepoName} 前端工程规范 (AGENTS.md)

\`${id.adminWebVbenRepoName}\` 是基于 Node 22.18+ / pnpm 12+ / Vue Vben Admin v5 / \`antdv-next\` / \`VxeTable\` / TypeScript Strict 的 PC 管理后台工程（内部 Monorepo 业务应用位于 \`${id.vbenAppDir}\`，包名 \`${id.vbenAppPkgName}\`）。依赖版本真源见 [\`package.json\`](./package.json)、[\`pnpm-workspace.yaml\`](./pnpm-workspace.yaml) 与 [\`${id.vbenAppDir}/package.json\`](./${id.vbenAppDir}/package.json)。

---

## 1. 框架保护与生态边界

- **严禁直接魔改 VBen 框架基座**：\`packages/*\`（\`@vben/*\`、\`@vben-core/*\`）、\`internal/*\`、\`scripts/vsh/\` 属于框架基础设施，业务代码统一放在 \`${id.vbenAppDir}/src/\` 下。
- **生态隔离禁令**：严禁引入 \`@atengk/*\`、经典 \`ant-design-vue\`、\`lodash\`、\`moment\`、Options API 或 Nitro/Mock 服务。
- **品牌与存储命名空间单源**：实例品牌短名、链接、默认主色与偏好配置收口在 \`${id.vbenAppDir}/src/preferences.ts\`；浏览器持久化命名空间统一使用 \`${id.vbenNamespace}\`（\`${id.vbenAppDir}/.env\`），切租户绝不换标。

---

## 2. 协议、Vue 3.5 与组件硬约束

- **强类型 \`${id.vbenAppDir}/src/api/*\`**：对齐后端 \`/admin/**\` 契约；所有雪花 ID 与 \`tenantId\` 一律声明为 \`string\`；列表兜底返回 \`[]\`；超管固定 \`super_admin\`。
- **Vue 3.5 SFC**：统一 \`<script setup lang="ts">\` + 泛型 \`defineProps<{...}>()\` / \`defineEmits<{...}>()\`；严禁 \`any\` 与直接突变 \`props\`；表单保留“内存真明文”，列表渲染调用 \`formatMask*\`；优先使用 \`useVbenVxeGrid\`、\`useVbenForm\`、\`useVbenModal\` / \`useVbenDrawer\`。
- **代码署名**：新建文件使用 \`@author ${id.authorName}\`。

---

## 3. 验证门禁与按需必读

- 推送至远端前本地执行一次四合一检查：\`pnpm typecheck && pnpm lint && pnpm test && pnpm build\`（日常增量修改无需每次重复执行全量四合一）。
- 本机代理配置仅存 \`.env.local\`（参考 \`${id.vbenAppDir}/.env.example\`）。
- 规范索引：[\`docs/agents/vben-and-antdv-next.md\`](./docs/agents/vben-and-antdv-next.md) · [\`docs/agents/contracts.md\`](./docs/agents/contracts.md) · [\`docs/agents/coding-standards.md\`](./docs/agents/coding-standards.md) · [\`docs/agents/extension-guide.md\`](./docs/agents/extension-guide.md) · [\`llms.txt\`](./llms.txt)
`;
}

/**
 * 构建移动端小程序工程二开态 AGENTS.md。
 *
 * @param {object} id 派生标识对象
 * @returns {string} Markdown 正文
 */
export function renderMpAgentsMd(id) {
  const extLine = id.keepMallInMp
    ? '- **扩展形态**：已保留精简示范商城扩展（`pages/category`、`pages/cart`、`pages-mall` 分包）；若后续调整页面或 TabBar，请同步维护 `pages.config.ts`、`src/tabbar/config.ts` 与 `scripts/ensure-base-files.mjs`。'
    : '- **扩展形态**：已单裁商城扩展，当前为纯会员壳（首页、我的双栏底栏与 `pages-member` 分包）。';

  return `# ${id.mpRepoName} 移动端小程序工程规范 (AGENTS.md)

\`${id.mpRepoName}\` 是 **${id.mpAppTitle}** 基于 Node 22+ / pnpm 11+ / UniApp（Vue 3 + TypeScript Strict + Vite）/ \`@wot-ui/ui\`（Wot UI v2）/ \`UnoCSS\` / \`Pinia\` 的 C 端移动端消费端（仅面向微信小程序与 H5）。依赖版本真源见根目录 [\`package.json\`](./package.json)。

---

## 1. 生态隔离与平台边界

- **严禁引入 \`@atengk/*\`**：本仓运行于非 DOM 小程序生态，严禁引入 PC 底座依赖，也不与 PC 管理后台抽取私有前端共享源码包。
- **平台收敛**：仅支持微信小程序与 H5，严禁引入 \`APP-PLUS\` 或 \`v-html\`；条件编译统一收敛于 \`src/utils/platform.ts\`。
- **品牌与凭据单源**：标题、短名、主色与本地存储前缀（\`${id.mpStoragePrefix}-\`）收口于 \`src/config/brand.ts\`；真实微信 AppID 与代理覆写仅写入被 \`.gitignore\` 忽略的 \`.env.local\`。
${extLine}
- **代码署名**：新建文件使用 \`@author ${id.authorName}\`。

---

## 2. 协议、状态与质量门禁

- **统一接口契约**：独占消费 \`/app/**\`（\`satoken-app\` + 无感 \`X-Tenant-Id\`），所有雪花主键声明为 \`string\`；H5 默认端口 \`28002\`。
- **五步质量门禁与主包体积守卫**：推送至远端前本地执行一次 \`pnpm typecheck && pnpm lint && pnpm test && pnpm build:h5 && pnpm build:mp-weixin && pnpm check:size\`（主包剔除分包后严格 \`< 1.8MB\`；日常增量修改无需每次重跑全量构建）。
- **规范索引**：[\`docs/agents/contracts.md\`](./docs/agents/contracts.md) · [\`docs/agents/coding-standards.md\`](./docs/agents/coding-standards.md) · [\`docs/agents/extension-guide.md\`](./docs/agents/extension-guide.md) · [\`llms.txt\`](./llms.txt)
`;
}

/**
 * 构建跨平台原生 App 工程二开态 AGENTS.md。
 *
 * @param {object} id 派生标识对象
 * @returns {string} Markdown 正文
 */
export function renderAppAgentsMd(id) {
  const extLine = id.keepMallInApp
    ? '- **扩展形态**：已保留精简示范商城扩展（`lib/features/mall`、`test/features/mall` 与 `test/live/live_mall_smoke_test.dart`）；新增或调整商城挂载点时保持 `EXT:MALL:START/END` 围栏完整。'
    : '- **扩展形态**：已单裁商城扩展，当前为纯会员双栏底栏壳态（首页与个人中心）。';
  const pruneStep = id.keepMallInApp ? '、`bash scripts/check-mall-prune.sh`' : '';

  return `# ${id.appRepoName} 跨平台原生 App 工程规范 (AGENTS.md)

\`${id.appRepoName}\` 是 **${id.appDisplayName}** 基于 Flutter / Dart 3 / Riverpod / GoRouter / Dio 的跨平台原生消费端工程（Android + iOS 双原生合规上架骨架）。依赖版本真源见根目录 [\`pubspec.yaml\`](./pubspec.yaml)（Dart 包名 \`${id.appDartPackage}\`）。

---

## 1. 原生标识、生态隔离与合规红线

- **标识真源**：Android \`${id.appAndroidId}\` · iOS \`${id.appIosBundleId}\` · URL Scheme \`${id.appUrlScheme}\` · 本地存储前缀 \`${id.appStoragePrefix}_\`。
- **严禁引入 \`@atengk/*\` 与代码生成框架**：延续纯手写 Riverpod 与 Dart 3 不可变模型，禁引 \`build_runner\` / \`freezed\` / \`json_serializable\`。
- **隐私冷启动与凭据隔离**：同意隐私政策前严禁发起任何联网请求或初始化三方 SDK；\`config/dart_defines.local.json\`、\`android/key.properties\` 与证书私钥严禁入库。
- **品牌与备案单源**：标题、主色、Logo 模式与工信部双备案槽位收口于 \`lib/core/config/brand_config.dart\`。
${extLine}
- **代码署名**：新建文件使用 \`@author ${id.authorName}\`。

---

## 2. 协议与离线门禁

- **统一接口契约**：直连后端 \`/app/**\`（请求头 \`satoken-app\` 与无感 \`X-Tenant-Id\`），所有雪花主键声明为 \`String\`。
- **离线验证门禁**：推送前执行一次 \`flutter pub get && dart format --output=none --set-exit-if-changed . && flutter analyze --fatal-infos && flutter test --exclude-tags live-backend\`${pruneStep}。
- **规范索引**：[\`docs/agents/contracts.md\`](./docs/agents/contracts.md) · [\`docs/agents/coding-standards.md\`](./docs/agents/coding-standards.md) · [\`docs/agents/extension-guide.md\`](./docs/agents/extension-guide.md) · [\`llms.txt\`](./llms.txt)
`;
}

/**
 * 构建跨平台桌面工作台工程二开态 AGENTS.md。
 *
 * @param {object} id 派生标识对象
 * @returns {string} Markdown 正文
 */
export function renderDesktopAgentsMd(id) {
  const desktopExtIds = ['desktop', 'workspace', 'notice', 'workflow', 'file', 'document', 'task-center'];
  const selectedSet = new Set(id.selectedExtensions || []);
  const retainedExts = id.mode === 'full' ? desktopExtIds.filter(extId => selectedSet.has(extId)) : desktopExtIds;
  const extLine =
    retainedExts.length === 0
      ? '- **扩展形态**：已物理裁剪全部可选桌面扩展，当前为纯内核常驻态（3 项常驻入口：聚焦 / 剪贴板历史 / 设置）。'
      : `- **扩展形态**：已保留 ${retainedExts.length} 项零耦合桌面扩展（${retainedExts.map(e => `\`ext-${e}\``).join('、')}），各扩展间严禁横向导入，挂载统一收口于 \`src/app/extension-wiring.ts\` 与 \`EXT:*\` 围栏。`;

  return `# ${id.desktopRepoName} 跨平台桌面工作台工程规范 (AGENTS.md)

\`${id.desktopRepoName}\` 是 **${id.desktopProductName}** 基于 **Tauri v2（Rust 原生壳）+ React 19** 构建的跨平台企业员工桌面效率工作台（开发端口 \`28003\`）。依赖版本真源见根目录 [\`package.json\`](./package.json) 与 [\`src-tauri/Cargo.toml\`](./src-tauri/Cargo.toml)。

---

## 1. 四域标识、生态隔离与无环分层硬红线

- **四域工程标识**：仓库与主二进制名 \`${id.desktopRepoName}\` · Bundle \`identifier\` \`${id.desktopIdentifier}\` · Rust Library 名 \`${id.desktopRustLib}\` · 存储前缀 \`${id.desktopStoragePrefix}\` · 自定义 URL Scheme \`${id.desktopUrlScheme}://\`。
- **渲染栈与禁用依赖黑名单**：采用 React 19 + Vite 8 + Tailwind CSS v4（\`--solid-desktop-*\`）+ \`@base-ui/react\`；严禁引入 \`@atengk/*\`、\`radix-ui\`、\`tauri-plugin-sql\`、\`tauri-plugin-stronghold\`、\`printers\`、\`tauri-plugin-printer\`、\`tauri-driver\`、\`@wdio/tauri-service\`。
- **Rust 托管网关与凭据零入 WebView**：所有 \`/admin/**\` 与 \`/public/**\` 请求由前端传相对路径经 Rust 单例 \`reqwest::Client\` 发出；严禁向 WebView 暴露明文 \`satoken-admin\`，业务层严禁绕过 \`src/bridge/\` 裸调 Tauri API。
- **品牌单源与进程内事件边界**：品牌名称、主色、Logo 模式与四域标识统一收敛于 \`src/core/config/brand.ts\`、\`src-tauri/src/core/brand.rs\` 与 \`src/styles/tokens.css\`；16 项纯进程内跨窗广播事件名 \`solid://*\` 保持稳定不变。
${extLine}
- **零明文凭据**：严禁提交 \`.env.local\`、\`src-tauri/tauri.local.conf.json\`、\`*.key\`、\`*.pem\`、\`*.p12\`、\`*.pfx\`；主干分支严禁 \`Cargo.toml\` 残留 \`path = "../"\` 本地路径依赖。
- **代码署名**：新建源码文件头部统一使用 \`@author ${id.authorName}\`。

---

## 2. 离线验证门禁与按需必读

- **推送前八步全量离线门禁**：
  \`\`\`bash
  pnpm typecheck && pnpm lint && pnpm test && pnpm build && pnpm check:ext-prune
  cargo fmt --manifest-path src-tauri/Cargo.toml --all -- --check
  cargo clippy --manifest-path src-tauri/Cargo.toml --all-targets -- -D warnings
  cargo test --manifest-path src-tauri/Cargo.toml
  \`\`\`
- **规范索引**：[\`docs/agents/contracts.md\`](./docs/agents/contracts.md) · [\`docs/agents/coding-standards.md\`](./docs/agents/coding-standards.md) · [\`docs/agents/extension-guide.md\`](./docs/agents/extension-guide.md) · [\`docs/agents/issue-tracker.md\`](./docs/agents/issue-tracker.md) · [\`CONTEXT.md\`](./CONTEXT.md) · [\`llms.txt\`](./llms.txt)
`;
}

/**
 * 构建对外企业官网与多租户 CMS 内容门户工程二开态 AGENTS.md。
 *
 * @param {object} id 派生标识对象
 * @returns {string} Markdown 正文
 */
export function renderPortalWebAgentsMd(id) {
  return `# ${id.portalWebRepoName} 企业官网与门户工程规范 (AGENTS.md)

\`${id.portalWebRepoName}\` 是 **${id.portalSiteTitle}** 基于 **React 19 + React Router v8 SSR + Express 5 + \`@base-ui/react\` + Tailwind CSS v4** 构建的对外企业官网与多租户 CMS 内容门户端（本地默认端口 \`28004\`，容器内端口 \`8080\`）。依赖版本真源见根目录 [\`package.json\`](./package.json)。

---

## 1. 生态隔离、安全管线与零反射 SEO 红线

- **五条静态硬禁令（ESLint 10 + Git Hooks）**：严禁引入 Vue 生态 \`@atengk/*\`、严禁引入 \`radix-ui\`/\`@radix-ui/*\`（唯一无头原语锁定 \`@base-ui/react\`）、全仓零例外禁绝 \`dangerouslySetInnerHTML\`、严禁客户端导入 \`*.server\`/\`server/**\`、严禁引入全量 \`motion.*\` 或 \`framer-motion\`（必须经 \`LazyMotion(domAnimation, strict)\` + \`m.*\` 按需动效）。
- **受控同源代理与零鉴权边界**：仅面向公开匿名 \`/portal/**\` 协议，服务端在转发前剥离伪造主机头与管理端/会员端鉴权凭据，严禁向下游发送匿名 \`X-Tenant-Id\`。
- **零反射权威公网基址**：Canonical、\`hreflang\` 与 \`/sitemap.xml\` 仅采信站点主域名或显式配置的 \`PORTAL_PUBLIC_ORIGIN\`，缺失或经副域名访问时主动收敛，严禁反射入站 \`Host\`/\`X-Forwarded-Host\`。
- **静态兜底品牌单源**：默认名称、标题、主色、Logo/Favicon 槽位与浏览器存储前缀（\`${id.portalStoragePrefix}\`）集中维护于 \`app/config/brand.ts\` 与 \`app/styles/tokens.css\`（\`--solid-portal-*\`）；运行态多租户品牌由 \`/portal/bootstrap\` 动态覆写。
- **零明文凭据**：本机覆写与私有配置仅写入 \`.gitignore\` 忽略的 \`.env.local\` 与 \`.env.*.local\`。
- **代码署名**：新建源码文件头部统一使用 \`@author ${id.authorName}\`。

---

## 2. 离线验证门禁与按需必读

- **推送前四合一全量离线门禁**：
  \`\`\`bash
  pnpm typecheck && pnpm lint && pnpm test && pnpm build
  \`\`\`
- **规范索引**：[\`docs/agents/contracts.md\`](./docs/agents/contracts.md) · [\`docs/agents/coding-standards.md\`](./docs/agents/coding-standards.md) · [\`docs/agents/extension-guide.md\`](./docs/agents/extension-guide.md) · [\`docs/agents/issue-tracker.md\`](./docs/agents/issue-tracker.md) · [\`CONTEXT.md\`](./CONTEXT.md) · [\`llms.txt\`](./llms.txt)
`;
}

/**
 * 构建 Monorepo 路径过滤聚合 CI 工作流（按保留端动态生成 Job）。
 *
 * @param {object} id 派生标识对象
 * @returns {string} YAML 内容
 */
export function renderMonorepoCiYaml(id) {
  const outputs = [];
  const filters = [];
  const jobs = [];

  if (id.keepServer) {
    outputs.push(`      server: \${{ steps.filter.outputs.server }}`);
    filters.push(`            server:\n              - '${id.serverRepoName}/**'`);
    jobs.push(`  server-test:
    name: 后端构建与测试 (${id.serverRepoName})
    runs-on: ubuntu-latest
    needs: [detect-changes]
    if: needs.detect-changes.outputs.server == 'true'
    timeout-minutes: 25
    steps:
      - name: 检出源码
        uses: actions/checkout@v4

      - name: 配置 JDK 21
        uses: actions/setup-java@v4
        with:
          distribution: temurin
          java-version: '21'
          cache: maven

      - name: 运行 Maven 离线全量测试
        working-directory: ${id.serverRepoName}
        run: mvn clean test -B -T 1C -nsu`);
  }

  if (id.keepAdminWeb) {
    outputs.push(`      admin_web: \${{ steps.filter.outputs.admin_web }}`);
    filters.push(`            admin_web:\n              - '${id.adminWebRepoName}/**'`);
    jobs.push(`  admin-web-check:
    name: 自研前端四合一门禁 (${id.adminWebRepoName})
    runs-on: ubuntu-latest
    needs: [detect-changes]
    if: needs.detect-changes.outputs.admin_web == 'true'
    timeout-minutes: 15
    steps:
      - name: 检出源码
        uses: actions/checkout@v4

      - name: 安装 pnpm 与 Node 22
        uses: pnpm/action-setup@v4
        with:
          version: 11

      - name: 配置 Node.js
        uses: actions/setup-node@v4
        with:
          node-version: '22'
          cache: pnpm
          cache-dependency-path: ${id.adminWebRepoName}/pnpm-lock.yaml

      - name: 安装依赖并执行四合一门禁
        working-directory: ${id.adminWebRepoName}
        run: |
          pnpm install --frozen-lockfile
          pnpm typecheck
          pnpm lint
          pnpm test
          pnpm build`);
  }

  if (id.keepAdminWebVben) {
    outputs.push(`      admin_web_vben: \${{ steps.filter.outputs.admin_web_vben }}`);
    filters.push(`            admin_web_vben:\n              - '${id.adminWebVbenRepoName}/**'`);
    jobs.push(`  admin-web-vben-check:
    name: VBen 前端四合一门禁 (${id.adminWebVbenRepoName})
    runs-on: ubuntu-latest
    needs: [detect-changes]
    if: needs.detect-changes.outputs.admin_web_vben == 'true'
    timeout-minutes: 25
    env:
      TZ: Asia/Shanghai
    steps:
      - name: 检出源码
        uses: actions/checkout@v4

      - name: 安装 pnpm
        uses: pnpm/action-setup@v4

      - name: 配置 Node.js
        uses: actions/setup-node@v4
        with:
          node-version: '22'
          cache: pnpm
          cache-dependency-path: ${id.adminWebVbenRepoName}/pnpm-lock.yaml

      - name: 安装依赖并执行四合一门禁
        working-directory: ${id.adminWebVbenRepoName}
        run: |
          pnpm install --frozen-lockfile
          pnpm run typecheck
          pnpm run lint
          pnpm run test
          pnpm run build`);
  }

  if (id.keepMp) {
    outputs.push(`      mp_changed: \${{ steps.filter.outputs.mp_changed }}`);
    filters.push(`            mp_changed:\n              - '${id.mpRepoName}/**'`);
    jobs.push(`  mp-ci:
    name: 小程序五步质量门禁 (${id.mpRepoName})
    runs-on: ubuntu-latest
    needs: [detect-changes]
    if: needs.detect-changes.outputs.mp_changed == 'true'
    timeout-minutes: 20
    env:
      TZ: Asia/Shanghai
    steps:
      - name: 检出源码
        uses: actions/checkout@v4

      - name: 安装 pnpm
        uses: pnpm/action-setup@v4

      - name: 配置 Node.js
        uses: actions/setup-node@v4
        with:
          node-version: '22'
          cache: pnpm
          cache-dependency-path: ${id.mpRepoName}/pnpm-lock.yaml

      - name: 安装依赖并执行五步质量门禁与主包体积守卫
        working-directory: ${id.mpRepoName}
        run: |
          pnpm install --frozen-lockfile
          pnpm run typecheck
          pnpm run lint
          pnpm run test
          pnpm run build:h5
          pnpm run build:mp-weixin
          pnpm run check:size`);
  }

  if (id.keepApp) {
    const pruneCmd = id.keepMallInApp ? '\n          bash scripts/check-mall-prune.sh' : '';
    outputs.push(`      app_changed: \${{ steps.filter.outputs.app_changed }}`);
    filters.push(`            app_changed:\n              - '${id.appRepoName}/**'`);
    jobs.push(`  app-ci:
    name: 原生 App 离线门禁与 Debug APK 构建 (${id.appRepoName})
    runs-on: ubuntu-latest
    needs: [detect-changes]
    if: needs.detect-changes.outputs.app_changed == 'true'
    timeout-minutes: 30
    env:
      TZ: Asia/Shanghai
    steps:
      - name: 检出源码
        uses: actions/checkout@v4

      - name: 配置 JDK 21
        uses: actions/setup-java@v4
        with:
          distribution: temurin
          java-version: '21'

      - name: 配置 Flutter (stable)
        uses: subosito/flutter-action@v2
        with:
          channel: 'stable'
          cache: true

      - name: 安装依赖并执行格式 / 静态分析 / 离线单测 / Debug APK 构建
        working-directory: ${id.appRepoName}
        run: |
          flutter pub get
          dart format --output=none --set-exit-if-changed .
          flutter analyze --fatal-infos
          flutter test --exclude-tags live-backend
          flutter build apk --debug${pruneCmd}`);
  }

  if (id.keepDesktop) {
    outputs.push(`      desktop_changed: \${{ steps.filter.outputs.desktop_changed }}`);
    filters.push(`            desktop_changed:\n              - '${id.desktopRepoName}/**'`);
    jobs.push(`  desktop-ci:
    name: 跨平台桌面工作台静态与单测门禁 (${id.desktopRepoName})
    runs-on: ubuntu-24.04
    needs: [detect-changes]
    if: needs.detect-changes.outputs.desktop_changed == 'true'
    timeout-minutes: 30
    env:
      TZ: Asia/Shanghai
    steps:
      - name: 检出源码
        uses: actions/checkout@v4

      - name: 安装 Linux Tauri 系统依赖
        run: |
          sudo apt-get update
          sudo apt-get install -y \\
            pkg-config \\
            libclang-dev \\
            libxcb1-dev \\
            libxrandr-dev \\
            libdbus-1-dev \\
            libpipewire-0.3-dev \\
            libwayland-dev \\
            libwebkit2gtk-4.1-dev \\
            libappindicator3-dev \\
            librsvg2-dev \\
            patchelf \\
            libssl-dev \\
            libgtk-3-dev

      - name: 安装 pnpm 11
        uses: pnpm/action-setup@v4
        with:
          version: 11

      - name: 配置 Node.js 22
        uses: actions/setup-node@v4
        with:
          node-version: '22'
          cache: pnpm
          cache-dependency-path: ${id.desktopRepoName}/pnpm-lock.yaml

      - name: 配置 Rust Stable
        uses: dtolnay/rust-toolchain@stable
        with:
          components: rustfmt, clippy

      - name: 缓存 Rust 构建产物
        uses: Swatinem/rust-cache@v2
        with:
          workspaces: ${id.desktopRepoName}/src-tauri -> target

      - name: 执行前端五步与 Rust 三步离线门禁
        working-directory: ${id.desktopRepoName}
        run: |
          if [ -f pnpm-lock.yaml ]; then
            pnpm install --frozen-lockfile
          else
            pnpm install
          fi
          pnpm typecheck
          pnpm lint
          pnpm test
          pnpm build
          pnpm check:ext-prune
          cargo fmt --manifest-path src-tauri/Cargo.toml --all -- --check
          cargo clippy --manifest-path src-tauri/Cargo.toml --all-targets -- -D warnings
          cargo test --manifest-path src-tauri/Cargo.toml`);
  }

  if (id.keepPortalWeb) {
    outputs.push(`      portal_web_changed: \${{ steps.filter.outputs.portal_web_changed }}`);
    filters.push(`            portal_web_changed:\n              - '${id.portalWebRepoName}/**'`);
    jobs.push(`  portal-web-ci:
    name: 企业官网门户四合一门禁 (${id.portalWebRepoName})
    runs-on: ubuntu-latest
    needs: [detect-changes]
    if: needs.detect-changes.outputs.portal_web_changed == 'true'
    timeout-minutes: 15
    env:
      TZ: Asia/Shanghai
    steps:
      - name: 检出源码
        uses: actions/checkout@v4

      - name: 安装 pnpm 11
        uses: pnpm/action-setup@v4
        with:
          version: 11

      - name: 配置 Node.js 22
        uses: actions/setup-node@v4
        with:
          node-version: '22'
          cache: pnpm
          cache-dependency-path: ${id.portalWebRepoName}/pnpm-lock.yaml

      - name: 安装依赖并执行四合一质量门禁
        working-directory: ${id.portalWebRepoName}
        run: |
          pnpm install --frozen-lockfile
          pnpm run typecheck
          pnpm run lint
          pnpm run test
          pnpm run build
          node --check build/server-entry.mjs`);
  }

  outputs.push(`      scripts: \${{ steps.filter.outputs.scripts }}`);
  filters.push(`            scripts:\n              - 'scripts/**'\n              - '.githooks/**'\n              - '.github/workflows/**'`);

  const allCheckNeeds = ['detect-changes', 'verify-scripts'];
  if (id.keepServer) allCheckNeeds.push('server-test');
  if (id.keepAdminWeb) allCheckNeeds.push('admin-web-check');
  if (id.keepAdminWebVben) allCheckNeeds.push('admin-web-vben-check');
  if (id.keepMp) allCheckNeeds.push('mp-ci');
  if (id.keepApp) allCheckNeeds.push('app-ci');
  if (id.keepDesktop) allCheckNeeds.push('desktop-ci');
  if (id.keepPortalWeb) allCheckNeeds.push('portal-web-ci');
  const allCheckChecks = allCheckNeeds
    .map(name => `"\${{ needs.${name}.result }}"`)
    .join(' ');

  return `# ==============================================================================
# 工作流：${id.projectSlug} Monorepo 持续集成流水线
# 触发分支：main, dev
# ==============================================================================

name: Monorepo CI

on:
  push:
    branches: [main, dev]
  pull_request:
    branches: [main, dev]
    types: [opened, edited, synchronize, reopened]

concurrency:
  group: \${{ github.workflow }}-\${{ github.event.pull_request.number || github.ref }}
  cancel-in-progress: \${{ github.event_name == 'pull_request' }}

permissions:
  contents: read

jobs:
  detect-changes:
    name: 探测变更范围
    runs-on: ubuntu-latest
    timeout-minutes: 5
    outputs:
${outputs.join('\n')}
    steps:
      - name: 检出源码
        uses: actions/checkout@v4

      - name: 分析改动目录
        uses: dorny/paths-filter@v3
        id: filter
        with:
          filters: |
${filters.join('\n')}

  verify-scripts:
    name: 脚本静态检查
    runs-on: ubuntu-latest
    needs: [detect-changes]
    if: needs.detect-changes.outputs.scripts == 'true'
    timeout-minutes: 5
    steps:
      - name: 检出源码
        uses: actions/checkout@v4

      - name: Bash 语法检查
        run: |
          if ls scripts/*.sh >/dev/null 2>&1; then
            bash -n scripts/*.sh
          fi

${jobs.join('\n\n')}

  all-checks-passed:
    name: 质量门禁终审 (All Checks Passed)
    runs-on: ubuntu-latest
    needs: [${allCheckNeeds.join(', ')}]
    if: always()
    timeout-minutes: 5
    steps:
      - name: 汇总校验结果
        run: |
          for res in ${allCheckChecks}; do
            if [ "$res" = "failure" ] || [ "$res" = "cancelled" ]; then
              echo "::error::Monorepo CI 质量门禁检查失败！"
              exit 1
            fi
          done
          echo "✅ Monorepo CI 全部门禁检查通过！"
`;
}

/**
 * 构建 Monorepo 模式精简版 scripts/workspace.sh。
 *
 * @param {object} id 派生标识对象
 * @returns {string} Shell 脚本
 */
export function renderMonorepoWorkspaceSh(id) {
  const chmodServerScripts = id.keepServer
    ? `  if [[ -d "$ROOT_DIR/${id.serverRepoName}/scripts" ]]; then\n    chmod +x "$ROOT_DIR/${id.serverRepoName}/scripts/"*.sh 2>/dev/null || true\n  fi\n`
    : '';
  const chmodAppScripts = id.keepApp
    ? `  if [[ -d "$ROOT_DIR/${id.appRepoName}/scripts" ]]; then\n    chmod +x "$ROOT_DIR/${id.appRepoName}/scripts/"*.sh 2>/dev/null || true\n  fi\n`
    : '';
  const chmodDesktopScripts = id.keepDesktop
    ? `  if [[ -d "$ROOT_DIR/${id.desktopRepoName}/scripts" ]]; then\n    chmod +x "$ROOT_DIR/${id.desktopRepoName}/scripts/"*.sh 2>/dev/null || true\n  fi\n`
    : '';
  const chmodPortalWebScripts = id.keepPortalWeb
    ? `  if [[ -d "$ROOT_DIR/${id.portalWebRepoName}/scripts" ]]; then\n    chmod +x "$ROOT_DIR/${id.portalWebRepoName}/scripts/"*.sh 2>/dev/null || true\n  fi\n`
    : '';
  const tools = [];
  if (id.keepServer) tools.push('java', 'mvn');
  if (id.keepAdminWeb || id.keepAdminWebVben || id.keepMp || id.keepDesktop || id.keepPortalWeb) {
    tools.push('node', 'pnpm');
  }
  if (id.keepApp) tools.push('flutter', 'dart');
  if (id.keepDesktop) tools.push('rustc', 'cargo');

  return `#!/usr/bin/env bash
# ==============================================================================
# ${id.projectSlug} Monorepo 工作区初始化与状态检查脚本
# ==============================================================================

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "\${BASH_SOURCE[0]}")" && pwd)"
ROOT_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"

log_info() { printf "[INFO] %s\\n" "$1"; }
log_ok() { printf "[OK] %s\\n" "$1"; }
log_warn() { printf "[WARN] %s\\n" "$1" >&2; }

cmd_init() {
  if [[ -d "$ROOT_DIR/.githooks" ]]; then
    chmod +x "$ROOT_DIR/.githooks/"* 2>/dev/null || true
    git -C "$ROOT_DIR" config core.hooksPath .githooks || true
    log_ok "已激活 core.hooksPath = .githooks"
  fi
  if [[ -d "$ROOT_DIR/scripts" ]]; then
    chmod +x "$ROOT_DIR/scripts/"*.sh 2>/dev/null || true
  fi
${chmodServerScripts}${chmodAppScripts}${chmodDesktopScripts}${chmodPortalWebScripts}  for cmd in ${tools.join(' ')}; do
    if command -v "$cmd" >/dev/null 2>&1; then
      log_ok "工具就绪: $cmd"
    else
      log_warn "未检测到命令: $cmd"
    fi
  done
}

cmd_status() {
  git -C "$ROOT_DIR" status --short || true
}

ACTION="\${1:-status}"
case "$ACTION" in
  init) cmd_init ;;
  status) cmd_status ;;
  *)
    echo "用法: bash scripts/workspace.sh <init|status>"
    exit 1
    ;;
esac
`;
}
