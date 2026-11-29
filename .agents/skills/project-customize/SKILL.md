---
name: project-customize
description: >-
  Guides AI Agents and developers through one-shot white-label customization of
  this open-source scaffold (renaming Project Identity, switching Instance Brand,
  choosing polyrepo/monorepo/single topology, switching AI governance docs from
  upstream maintainer mode to downstream consumer mode, and verifying builds).
  Use when the user asks to customize, rebrand, fork, rename, or initialize a
  new project from ateng-solid.
---

# 脚手架二开定制引导 Skill (Project Customize)

本 Skill 帮助开发者通过 AI Agent 将本开源脚手架安全改造为目标企业或个人自有项目，并在完成后自动随定制器一起退场（`full` 模式下默认自清理）。

---

## 执行纪律（严禁绕过）

1. **绝不手工全局搜索替换**：必须调用内置确定性引擎（`scripts/customize/index.mjs`），以防误伤 `ateng-boot`、`ateng-cloud`、`@atengk/*` 上游底座或漏改 Java 包目录/YAML 嵌套块/测试断言。
2. **绝不在项目工作区内创建临时文件**：生成的 JSON 清单与中间检查产物统一写入会话 Scratch 临时目录或系统临时目录。
3. **非交互调用**：始终使用 `--config <file>` + `--dry-run --json` 或显式 CLI 参数，严禁不带参数触发阻塞式交互。
4. **先预演、获确认、再落盘**：必须先展示派生标识表与影响范围并得到用户显式批准，方可移除 `--dry-run` 正式执行。

---

## 五步标准操作流程

### 第 1 步：采集核心 5 项参数与可选项

向用户一次性确认以下信息（给出清晰推荐默认值）：

- **必填核心 5 项**：
  1. `projectSlug`：项目代号（小写 `kebab-case`，如 `acme-erp`）
  2. `javaPackage`：Java 根包名（如 `com.acme.erp`；仅 `brand` 模式或纯前端单仓可省略）
  3. `brandShortName`：侧栏与登录面板品牌短名（如 `Acme ERP`）
  4. `appTitle`：应用显示全称（如 `星辰 ERP 管理后台`）
  5. `topology`：目标仓库拓扑（`polyrepo` 保持多仓 / `monorepo` 合并为单 Git 仓 / `single` 仅改单仓）
- **可选定制项**：
  - `mode`：`full`（默认全量白标脱壳）或 `brand`（仅换标换库名，保留包名）
  - `primaryColor`：6 位 Hex 主色（如 `#0f766e`，不填保留默认钴蓝）
  - `logoPath` / `faviconPath`：自定义图形路径（不传则自动降级为首字母几何徽标与匹配主色 Favicon，并关闭原厂线稿水印）
  - `initPassword`：`sys.user.initPassword` 初始密码（默认中性占位 `ChangeMe@2026`）
  - `gitBaseUrl`：目标团队仓库前缀（如 `https://github.com/acme-org`）
  - `authorName`：下游二开新建源码默认作者名

### 第 2 步：写入清单并执行 `--dry-run --json` 预演

将参数写为 JSON 清单（置入会话 Scratch 临时目录），执行预演并解析 JSON 输出：

```bash
node scripts/customize/index.mjs --config "<scratch>/customize.json" --dry-run --json
```

向用户清晰呈现预演报告核心摘要：
- 派生标识全表（`groupId`、`serverRepoName`、`adminWebRepoName`、`classPrefix`、`configPrefix`、`envPrefix`、`redisKeyPrefix`、`dbName`、`storagePrefix`）；
- 计划重命名目录/文件数、删除与更新文件数；
- 任何阻塞或警告（特别关注 `prereleaseBlocked` 是否因上游 `dev` 含 `-SNAPSHOT`/`file:.yalc` 触发——若处于联调测试且用户明确同意，方可在正式执行时附加 `--allow-prerelease`；若选 `monorepo` 或 `--reset-git`，必须高亮提示 `DANGEROUS_GIT_RESET`）。

### 第 3 步：获得用户确认后正式执行脱壳

得到用户确认后移除 `--dry-run`（按需附加 `--allow-prerelease`）执行正式改造：

```bash
node scripts/customize/index.mjs --config "<scratch>/customize.json" --json
```

核对返回 JSON：
- `ok === true`
- `guardReport.foundationIntegrityOk === true`
- `guardReport.residualHits.length === 0`

### 第 4 步：执行离线全量构建与测试验证

若第 3 步未附加 `--verify`，请立即在脱壳后的新目录验证前后端：
- **后端**：进入新服务端目录运行 `mvn clean test -B -T 1C -nsu`
- **前端**：进入新前端目录运行 `pnpm typecheck && pnpm lint && pnpm test && pnpm build`

### 第 5 步：交接与退场汇报

`full` 模式自检通过后会自动清理 `scripts/customize/`、`scripts/customize.sh` 及本引导 Skill，并将全仓 `AGENTS.md` / `llms.txt` / `docs/agents/` 切换为下游二开态。向用户汇报：
- 新的工作区入口（`AGENTS.md`、`docs/agents/extension-guide.md`）；
- 后端/前端验证通过情况；
- 安全提醒：首次建库后尽快更改 `sys.user.initPassword`（默认 `ChangeMe@2026`）及生产环境敏感凭据。
