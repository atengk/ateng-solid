/**
 * 下游二开态 AI 治理文档与 Monorepo 聚合 CI 模板生成器（彻底摘除原厂底座改码门禁与公开上游仓库坐标）。
 *
 * @author Ateng
 * @since 2026-11-29
 */

/**
 * 构建根工作区二开态 AGENTS.md。
 *
 * @param {object} id 派生标识对象
 * @returns {string} Markdown 正文
 */
export function renderRootAgentsMd(id) {
  const isMono = id.topology === 'monorepo';
  const repoRule = isMono
    ? `- **单仓统一管理（Monorepo）**：前后端同处单一 Git 仓库（\`${id.serverRepoName}/\` 与 \`${id.adminWebRepoName}/\`），统一使用 \`dev\`（日常开发）+ \`main\`（只读发布）与 Conventional Commits；未获明确指令前改动保留工作区，暂存显式指定路径（禁 \`git add .\`/\`-A\`）。`
    : `- **仓库隔离与双分支（Polyrepo）**：各子仓（\`${id.serverRepoName}\`、\`${id.adminWebRepoName}\`）独立提交推送，严禁将子仓源码提交到根仓；统一 \`main\`（只读发布）+ \`dev\`（日常开发）与 Conventional Commits；未获明确指令前改动保留工作区，暂存显式指定路径（禁 \`git add .\`/\`-A\`）。`;
  const syncLine = isMono
    ? ''
    : `- **公共规约单源同步**：跨端公共规约仅在根仓 \`docs/agents/{contracts,extension-guide,coding-standards,documentation-specification}.md\` 修改，改完运行 \`bash scripts/workspace.sh sync-rules\` 同步子仓。\n`;

  return `# ${id.projectSlug} 工作区开发规范 (AGENTS.md)

**${id.appTitle}**（代号 \`${id.projectSlug}\`）是基于 \`ateng-boot\` 与 \`ateng-ui\` 通用基础设施底座构建的企业级全栈业务系统（依赖版本真源见 \`${id.serverRepoName}/pom.xml\` 与 \`${id.adminWebRepoName}/package.json\`）。

- 后端服务：[\`${id.serverRepoName}\`](./${id.serverRepoName})（Java 21 / Spring Boot 3.3 / 包名 \`${id.javaPackage}.*\`）
- 管理后台：[\`${id.adminWebRepoName}\`](./${id.adminWebRepoName})（Node 22+ / pnpm 11+ / Vue 3.5 / TS Strict / Tailwind v4 无 Preflight）

---

## 1. 工作区核心纪律

${repoRule}
- **验证门禁时机（仅推送前执行）**：严禁每次修改完都执行耗时的全量测试或前端四合一检查，统一在最终准备推送至远端前执行一次全量验证门禁。
- **业务扩展与底座复用原则**：优先消费已引入的 \`ateng-boot\` / \`@atengk/*\` 通用能力；新增行业业务通过独立扩展模块（后端 \`biz-*\` + SPI + 独立 Flyway，前端 \`src/modules/*\`）装配，不篡改或污染 \`auth\` / \`system\` 框架内核与 \`sys_*\` 核心系统表（业务表统一采用 \`biz_*\` 前缀）。
${syncLine}- **代码署名约定**：新建源码文件头部统一使用 \`@author ${id.authorName}\` 与当前日期 \`@since YYYY-MM-DD\`；修改既有文件保留原作者署名。
- **零明文凭据**：真实连接串与密钥仅存 \`.gitignore\` 忽略的 \`application-local.yml\` / \`.env.local\`，入库文件统一使用 \`\${${id.envPrefix}_*}\` 环境变量占位符。

---

## 2. 工作区命令 (\`scripts/workspace.sh\` / \`scripts/${id.artifactPrefix}.sh\`)

\`\`\`bash
bash scripts/workspace.sh init
bash scripts/${id.artifactPrefix}.sh <start | stop | restart | status | logs | build | check> [all|server|admin-web]
\`\`\`

---

## 3. 按需必读文档

| 何时必先读 | 文档 |
| :--- | :--- |
| 改接口、错误码、DDL、多租户、权限码、枚举或 Excel 协议 | [\`docs/agents/contracts.md\`](./docs/agents/contracts.md) |
| 设计新服务/页面、拆分大类、写注释或做 Code Review | [\`docs/agents/coding-standards.md\`](./docs/agents/coding-standards.md) |
| 新增业务模块、扩展 SPI、自定义表或复用底座能力 | [\`docs/agents/extension-guide.md\`](./docs/agents/extension-guide.md) |
| 功能通过测试后逆向沉淀模块 \`README.md\` 与 \`llms.txt\` | [\`docs/agents/documentation-specification.md\`](./docs/agents/documentation-specification.md) |
| 查阅工作区拓扑与各端规范 | [\`llms.txt\`](./llms.txt) · [\`CONTEXT-MAP.md\`](./CONTEXT-MAP.md) · [\`${id.serverRepoName}/AGENTS.md\`](./${id.serverRepoName}/AGENTS.md) · [\`${id.adminWebRepoName}/AGENTS.md\`](./${id.adminWebRepoName}/AGENTS.md) |
`;
}

/**
 * 构建根工作区二开态 README.md。
 *
 * @param {object} id 派生标识对象
 * @returns {string} Markdown 正文
 */
export function renderRootReadmeMd(id) {
  return `# ${id.appTitle} (${id.projectSlug})

${id.subSlogan}

## 仓库结构

| 目录 | 职责说明 | 技术栈 |
| :--- | :--- | :--- |
| [\`${id.serverRepoName}\`](./${id.serverRepoName}) | 后端核心服务（Java 根包 \`${id.javaPackage}\`） | Java 21 / Spring Boot 3.3 / MyBatis-Plus / Sa-Token / Flyway |
| [\`${id.adminWebRepoName}\`](./${id.adminWebRepoName}) | PC 管理后台前端工程 | Node 22+ / pnpm 11+ / Vue 3.5 / Vite 6 / TypeScript Strict / TailwindCSS v4 |

## 快速初始化与本地启动

\`\`\`bash
# 1. 初始化 Git Hooks 与工具链巡检
bash scripts/workspace.sh init

# 2. 复制本地隐私配置模板并填写真实连接串（切勿提交至 Git）
cp ${id.serverRepoName}/${id.moduleNames.bootstrap}/src/main/resources/application-local.example.yml \\
   ${id.serverRepoName}/${id.moduleNames.bootstrap}/src/main/resources/application-local.yml
cp ${id.adminWebRepoName}/.env.example ${id.adminWebRepoName}/.env.local

# 3. 检查并一键启停前后端
bash scripts/${id.artifactPrefix}.sh check
bash scripts/${id.artifactPrefix}.sh start
\`\`\`

> **安全提醒**：首次初始化数据库后，请尽快修改内置系统参数 \`sys.user.initPassword\` 的默认初始密码。

## 离线测试命令

- 后端离线测试（H2 + 内存降级 + ArchUnit）：\`cd ${id.serverRepoName} && mvn clean test -B -T 1C -nsu\`
- 前端四合一门禁：\`cd ${id.adminWebRepoName} && pnpm typecheck && pnpm lint && pnpm test && pnpm build\`
`;
}

/**
 * 构建根工作区二开态 CONTEXT-MAP.md。
 *
 * @param {object} id 派生标识对象
 * @returns {string} Markdown 正文
 */
export function renderRootContextMapMd(id) {
  return `# Context Map: ${id.projectSlug}

**${id.appTitle}**（\`${id.projectSlug}\`）由后端 5 模块服务与管理后台前端构成，底层复用独立通用组件 \`ateng-boot\` 与 \`ateng-ui\`，支持按业务域插拔扩展。

## Contexts

- **[Root 根工作区](./AGENTS.md)**：工程治理脚本、跨端契约规范与研发文档中心。
- **[Backend 后端核心](./${id.serverRepoName}/CONTEXT-MAP.md)**（\`${id.serverRepoName}\`）：5 模块同源双装配（\`${id.moduleNames.common}\` -> \`${id.moduleNames.systemApi}\` -> {\`${id.moduleNames.system}\`, \`${id.moduleNames.auth}\`} -> \`${id.moduleNames.bootstrap}\`），包名 \`${id.javaPackage}.*\`。
- **[Admin Web 管理后台](./${id.adminWebRepoName}/CONTEXT.md)**（\`${id.adminWebRepoName}\`）：Vue 3.5 + TypeScript Strict + \`@atengk/*\` + TailwindCSS v4（无 Preflight）单页管理后台，品牌真源收敛于 \`src/config/brand.ts\`。

## 核心约束律

1. **三层扩展隔离律**：\`auth\` / \`system\` 保持平台内核纯净，新增行业业务采用独立模块与 \`biz_*\` 业务表挂载，避免篡改 \`sys_*\` 内核表或侵入通用鉴权主线。
2. **跨端契约唯一真源律**：\`docs/agents/contracts.md\` 定义统一响应 \`Result<T>\`、6 位错误码、雪花 \`string\` 主键与 \`tenant_id BIGINT\` 协议，前后端严格对齐。
3. **实例品牌静态真源律**：前端文案、标题、标语、主色与存储键前缀统一受 \`src/config/brand.ts\` 与 \`src/styles/tokens.css\` 管控，不随跨租户切换动态变标。
`;
}

/**
 * 构建根工作区二开态 llms.txt。
 *
 * @param {object} id 派生标识对象
 * @returns {string} Markdown 正文
 */
export function renderRootLlmsTxt(id) {
  return `# ${id.projectSlug}

> ${id.appTitle}全栈工程工作区（Java 21 / Spring Boot 3.3 后端 + Vue 3.5 / TypeScript Strict / TailwindCSS v4 管理后台）。

## AI 编程助手必读约定 (Instructions for AI Agents)

- **基线版本真源**：依赖版本查阅 [${id.serverRepoName}/pom.xml](./${id.serverRepoName}/pom.xml) 与 [${id.adminWebRepoName}/package.json](./${id.adminWebRepoName}/package.json)。
- **代码署名规范**：新建文件头部统一使用 \`@author ${id.authorName}\` 与当前日期 \`@since YYYY-MM-DD\`。
- **二开扩展边界**：优先复用 \`ateng-boot\` / \`@atengk/*\` 已有能力；新业务通过独立扩展模块（\`biz-*\`）与独立前端视图实现，不侵入内核主表 \`sys_*\`。

## 核心规范与架构索引

- [工作区开发规范](./AGENTS.md): 分支纪律、运行命令与按需文档导航
- [工作区上下文地图](./CONTEXT-MAP.md): 根工作区与各端上下文边界
- [跨端通信与数据契约](./docs/agents/contracts.md): 响应信封 \`Result<T>\`、6 位错误码、雪花 \`string\` 主键与权限标识
- [编码规范、架构拆解与注释准则](./docs/agents/coding-standards.md): 公共提取阶梯、大类拆分线、事务防 N+1 与注释规范
- [二开扩展与底座复用指南](./docs/agents/extension-guide.md): \`biz-*\` 独立扩展、SPI 接入与 \`ateng-boot\`/\`ateng-ui\` 消费边界
- [文档 1:1 保真与模块规范](./docs/agents/documentation-specification.md): 测试驱动沉淀与 \`README.md\` 规范

## 子工程入口

- [${id.serverRepoName} AI 索引](./${id.serverRepoName}/llms.txt) | [后端规范](./${id.serverRepoName}/AGENTS.md)
- [${id.adminWebRepoName} AI 索引](./${id.adminWebRepoName}/llms.txt) | [前端规范](./${id.adminWebRepoName}/AGENTS.md)
`;
}

/**
 * 构建二开态业务扩展与底座复用指南（替代上游跨仓改码 SOP）。
 *
 * @param {object} id 派生标识对象
 * @returns {string} Markdown 正文
 */
export function renderExtensionGuideMd(id) {
  return `# 二开业务扩展与底座复用指南 (extension-guide.md)

本文档指导团队成员与 AI Agent 在 **${id.appTitle}**（\`${id.projectSlug}\`）中规范扩展新业务功能并复用既有基础设施底座。

---

## 1. 三层架构边界

| 层级 | 工程载体 | 职责边界 |
| :--- | :--- | :--- |
| **底层基础设施** | \`ateng-boot\` / \`ateng-ui\` 依赖包 | 提供响应信封、多租户 SQL 隔离、两级缓存、Sa-Token、Fesod Excel、存储与 \`Ateng*\` 通用组件；按配置与 SPI 消费，不篡改上游版本锁 |
| **通用管理内核** | \`${id.moduleNames.common}\` / \`${id.moduleNames.system}\` / \`${id.moduleNames.auth}\` 与基础页面 | 承载认证、RBAC、组织架构、多租户、动态字典与审计日志；尽量保持内核稳定与最小修改 |
| **项目二开业务域** | 新增后端 \`biz-*\` 模块（或独立 \`*.biz.*\` 包）与前端 \`src/modules/*\` / \`src/views/biz/*\` | 承载具体业务领域逻辑、业务 Flyway 迁移（\`biz_*\` 表）与业务页面 |

---

## 2. 后端扩展建议

1. **包名与模块隔离**：业务类置于 \`${id.javaPackage}.biz.<domain>\`（或独立 Maven 模块），遵守 \`ArchitectureGuardTest\` 全部静态约束（构造器注入、零字段注入、Controller 返回 \`Result<T>\`、禁止泄漏 \`Entity\`）。
2. **自定义配置收口**：新增业务配置统一使用 \`@ConfigurationProperties(prefix = "${id.configPrefix}.<domain>")\`，禁散落 \`@Value\`；环境变量统一以 \`${id.envPrefix}_\` 为前缀。
3. **扩展点优先**：扩展认证方式实现 \`AuthGrantHandler\`；扩展审计存储实现 \`OperateLogStorageProvider\`；新增系统枚举直接实现 \`IBaseEnum\` 并纳入 \`${id.javaPackage}\` 扫描包即可自动注册至 \`/admin/system/enums\`。
4. **数据库表命名**：业务新表统一使用 \`biz_*\` 前缀，需支持多租户隔离的业务表携带 \`tenant_id BIGINT NOT NULL DEFAULT 0\` 并实现 \`TenantAware<Long>\`；若需保留多库切换能力，DDL 按 \`{vendor}\` + \`common\` 分层，常规 SQL 优先标准 ANSI SQL（0/1 开关列实体映射用 \`Integer\`），确需专属方言须标注 \`// @db-dialect(<vendor>)\` 并登记方言清单。

---

## 3. 前端扩展建议

1. **强类型 API 与雪花 ID**：所有新业务接口定义于 \`src/api/<domain>/\`，复用 \`adminHttpClient\`，所有主键与 \`tenantId\` 一律声明为 \`string\`。
2. **品牌与样式对齐**：引用 \`src/config/brand.ts\` 获取实例品牌与 \`brandStorageKey\`；样式延续 TailwindCSS v4（无 Preflight）布局类名 + \`src/styles/tokens.css\` CSS 变量（严禁硬编码 Hex 色值）。
3. **复用通用组件**：优先使用 \`AtengQueryForm\`、\`AtengTable\`、\`AtengDialog\`、\`AtengDrawer\`、\`AtengDict*\` 与 \`usePagination\` / \`useDetailDialogState\` / \`useConfirmAction\`。
`;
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

  return `# 工单与协作规范 (Issue Tracker)

${ghTip}

## 常用工作约定

1. **禁止跨仓库误提单**：创建或检索 Issue 前，确认目标为本团队自有仓库，严禁向开源上游脚手架或第三方底座仓库提交本项目的业务需求。
2. **工单前缀建议**：
   - \`[server]\`：后端 \`${id.serverRepoName}\` 变更；
   - \`[admin-web]\`：前端 \`${id.adminWebRepoName}\` 变更；
   - \`[fullstack]\`：跨端联调与发布配置任务。
3. **Windows PowerShell 安全准则**：传多行文本使用 \`-F <file>\`（先写会话临时文件，禁止污染仓库目录），含 \`@\` 参数加双引号（如 \`"@me"\`）。
4. **显式 Git 授权**：未获得开发者明确指令前，变更保留本地工作区，不擅自 \`git commit\` / \`git push\`。
`;
}

/**
 * 构建后端二开态 AGENTS.md。
 *
 * @param {object} id 派生标识对象
 * @returns {string} Markdown 正文
 */
export function renderServerAgentsMd(id) {
  return `# ${id.serverRepoName} 后端工程规范 (AGENTS.md)

\`${id.serverRepoName}\` 是基于 Java 21 LTS（虚拟线程）+ Spring Boot 3.3 + \`ateng-boot-bom\` 构建的 **5 模块同源双装配**后端核心服务。根包名 \`${id.javaPackage}.*\`，依赖版本真源见 [\`pom.xml\`](./pom.xml)。

---

## 1. 模块边界与依赖铁律

- **5 模块单向依赖**：
  - \`${id.moduleNames.common}\`（\`100xxx\` 公共常量、错误码、枚举、事件端口）；
  - \`${id.moduleNames.systemApi}\`（\`102xxx\` 纯 Java \`Remote*Service\` 契约与 DTO/VO，仅依赖 \`common\`；禁 Web/ORM/Entity 与 \`Result<T>\`）；
  - \`${id.moduleNames.system}\`（实现 \`*-api\`，\`/admin/system/**\`，Flyway 迁移置 \`${id.moduleNames.system}/src/main/resources/db/migration/system/{vendor}/\`，按数据库方言各自完整自洽）；
  - \`${id.moduleNames.auth}\`（\`/admin/auth/**\`，\`101xxx\`，仅依赖 \`common\` + \`system-api\`，禁依赖 \`system\` 实现包）；
  - \`${id.moduleNames.bootstrap}\`（单体启动宿主、配置、事件桥接与 \`ArchitectureGuardTest\` 守卫）。
- **扩展边界**：新增行业业务通过独立 Maven 模块或 \`${id.javaPackage}.biz.*\` 扩展装配，优先消费 \`ateng-boot-*\` 既有 Starter，严禁在业务模块引入 \`ateng-boot-all\` 或跨模块 SQL JOIN / 外键。

---

## 2. Java 21、持久层与安全硬约束

- **分层与对象映射**：强制 \`@RequiredArgsConstructor\` 构造器注入（禁 \`@Autowired\` 字段注入）；Controller 显式返回 \`Result<T>\` / \`PageResult<VO>\`（禁 Entity 出入参）；I/O 临界区用 \`ReentrantLock\` 替代 \`synchronized\`；模型转换使用 \`BeanUtil\` 或静态工厂。
- **实体阶梯与多库兼容**：业务主表继 \`BaseLogicEntity\`（业务新表前缀 \`biz_*\`），流水关联表继 \`BaseIdEntity\`；SQL 禁 \`\${}\` 拼接，常规查询优先兼容 H2 与目标关系型数据库（0/1 开关列实体映射用 \`Integer\`）；若确需编写数据库专属方言 SQL，须标注 \`// @db-dialect(<vendor>)\` 注释并登记至 \`docs/specs/database-and-flyway-spec.md\` 方言清单。
- **多租户、认证与配置**：
  - 租户开关配置键 \`${id.configPrefix}.tenant.enabled\` 与 \`ateng.boot.mybatis-plus.tenant.enabled\` 必须保持一致；
  - 管理端 \`/admin/**\` 绑定 \`loginType="admin"\`（请求头 \`satoken-admin\`），超管角色 \`super_admin\`；
  - 业务扩展配置收口于 \`@ConfigurationProperties(prefix = "${id.configPrefix}.*")\`，禁 \`@RefreshScope\` 与零散 \`@Value\`；环境变量统一 \`${id.envPrefix}_*\`。
- **代码署名**：新建文件使用 \`@author ${id.authorName}\`。

---

## 3. 离线验证与按需必读

- 推送至远端前本地执行一次 \`mvn clean test -B -T 1C -nsu\`（H2 + 内存降级 + \`ArchitectureGuardTest\` 全绿；日常增量修改无需每次重跑全量测试）。
- 真实凭据仅存 \`.gitignore\` 忽略的 \`application-local.yml\`（参考 \`application-local.example.yml\`）。
- 规范索引：[\`docs/agents/contracts.md\`](./docs/agents/contracts.md) · [\`docs/agents/coding-standards.md\`](./docs/agents/coding-standards.md) · [\`docs/agents/cloud-readiness.md\`](./docs/agents/cloud-readiness.md) · [\`docs/agents/extension-guide.md\`](./docs/agents/extension-guide.md) · [\`llms.txt\`](./llms.txt)
`;
}

/**
 * 构建前端二开态 AGENTS.md。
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
 * 构建 Monorepo 路径过滤聚合 CI 工作流。
 *
 * @param {object} id 派生标识对象
 * @returns {string} YAML 内容
 */
export function renderMonorepoCiYaml(id) {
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
    name: 探测前后端变更范围
    runs-on: ubuntu-latest
    timeout-minutes: 5
    outputs:
      server: \${{ steps.filter.outputs.server }}
      admin_web: \${{ steps.filter.outputs.admin_web }}
      scripts: \${{ steps.filter.outputs.scripts }}
    steps:
      - name: 检出源码
        uses: actions/checkout@v4

      - name: 分析改动目录
        uses: dorny/paths-filter@v3
        id: filter
        with:
          filters: |
            server:
              - '${id.serverRepoName}/**'
            admin_web:
              - '${id.adminWebRepoName}/**'
            scripts:
              - 'scripts/**'
              - '.githooks/**'
              - '.github/workflows/**'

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

  server-test:
    name: 后端构建与测试 (${id.serverRepoName})
    runs-on: ubuntu-latest
    needs: [detect-changes]
    if: needs.detect-changes.outputs.server == 'true'
    timeout-minutes: 20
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
        run: mvn clean test -B -T 1C -nsu

  admin-web-check:
    name: 前端四合一质量门禁 (${id.adminWebRepoName})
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
          pnpm build
`;
}

/**
 * 构建 Monorepo 模式精简版 scripts/workspace.sh。
 *
 * @param {object} id 派生标识对象
 * @returns {string} Shell 脚本
 */
export function renderMonorepoWorkspaceSh(id) {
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
  if [[ -d "$ROOT_DIR/${id.serverRepoName}/scripts" ]]; then
    chmod +x "$ROOT_DIR/${id.serverRepoName}/scripts/"*.sh 2>/dev/null || true
  fi
  for cmd in java mvn node pnpm; do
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
