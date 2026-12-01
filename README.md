# ateng-solid

**ateng-solid** 是面向企业级场景的**开源全栈上层应用框架**与多端数字化系统聚合工作区（Polyrepo Workspace），以独立通用的 [`ateng-boot`](https://github.com/atengk/ateng-boot)、[`ateng-cloud`](https://github.com/atengk/ateng-cloud) 与 [`ateng-ui`](https://github.com/atengk/ateng-ui) 为基础设施底座，后端同步落地“单体壳 + `ateng-cloud` 微服务三壳”双态同源并存架构。

> **双生生态定位**：`ateng-solid` 既用真实业务场景实战验证并反哺锤炼底层底座（遇底座缺口即下沉改造底座，绝不打上层补丁将就；`dev` 放行本地协同联调，`main` 强制锁回底座正式版），又将其自身沉淀为可直接面向行业二次开发的纯净、零补丁企业级上层框架。

---

## 1. 仓库矩阵与工程目录

本工程采用松耦合的多仓库架构（Polyrepo），各子工程均为完全独立的 Git 仓库，支持**从根工作区联合协同**或**单开任意子仓独立开发与发布**：

| 子工程目录 | 仓库链接 | 职责描述 | 技术基线 | 状态 |
| :--- | :--- | :--- | :--- | :--- |
| [`ateng-solid-server`](./ateng-solid-server) | [atengk/ateng-solid-server](https://github.com/atengk/ateng-solid-server) | 后端统一核心服务（5 模块共享业务与安全核 + `bootstrap` 单体壳 + `ateng-solid-cloud/{gateway,auth,system}` 微服务三壳，共 9 个源码模块；含双端口可观测防线与 17+3 项 ArchUnit 守卫） | Java 21 / Spring Boot 3.3 / `ateng-boot` + `ateng-cloud` / Maven（精确版本见 [pom.xml](./ateng-solid-server/pom.xml)） | 首期与 Spec 5 双态落地 |
| [`ateng-solid-admin-web`](./ateng-solid-admin-web) | [atengk/ateng-solid-admin-web](https://github.com/atengk/ateng-solid-admin-web) | 管理后台 Web 前端（自研极简版） | Node 22+ / pnpm 11+ / Vue 3.5 / Vite / TS / `ateng-ui` + TailwindCSS | 首期落地 |
| [`ateng-solid-admin-web-vben`](./ateng-solid-admin-web-vben) | [atengk/ateng-solid-admin-web-vben](https://github.com/ateng-solid-admin-web-vben) | 管理后台 Web 前端（VBen 生态版） | Node 22+ / pnpm 11+ / Vue 3.5 / VBen v5 / `antdv-next` + VxeTable | 正式落地 |
| [`e2e`](./e2e/README.md) | 根工作区内置 | 全栈双驱动闭环黑盒验收工程（浏览器 + `/admin/**` + 只读 DB/Redis 探针） | Node.js / pnpm / Playwright TS / Vitest（精确版本见 [package.json](./e2e/package.json)） | 正式落地 |
| `ateng-solid-mp` | - | 移动端小程序工程 | 规划中 | 待初始化 |
| `ateng-solid-app` | - | 移动端跨平台 App (iOS / Android) | 规划中 | 待初始化 |
| `ateng-solid-desktop` | - | PC 桌面客户端工程 | 规划中 | 待初始化 |
| `ateng-solid-portal-web` | - | 门户与官网 Web 前端工程 | 规划中 | 待初始化 |

---

## 2. 架构设计原则与规范导航

1. **总控与独立自洽并存**：根仓通过极简常驻 [`AGENTS.md`](./AGENTS.md) 与按需同步规约 [`docs/agents/contracts.md`](./docs/agents/contracts.md)、[`docs/agents/foundation-first-gate.md`](./docs/agents/foundation-first-gate.md)、[`docs/agents/coding-standards.md`](./docs/agents/coding-standards.md)、[`docs/agents/documentation-specification.md`](./docs/agents/documentation-specification.md) 统管跨端契约、编码注释与协同纪律；每个子仓均内置独立自洽的 `AGENTS.md`、专职按需参考与同步规约副本。
2. **双态同源并存演进**：后端以 `common` ➔ `system-api` ➔ `security` / `{system, auth}` 共享业务与安全核为根基，同时挂载单体宿主 `bootstrap` 与分布式三壳 `ateng-solid-cloud/{gateway,auth,system}`（`gateway+nacos+dubbo`，严格禁用跨模块 SQL JOIN 与物理外键），前端零修改即兼容双态运行。
3. **行级多租户与套餐边界**：全库业务表 `tenant_id` 统一为 `BIGINT`（平台默认租户 `0`，业务编码 `000000`），配合 `sys_tenant_package` 收敛租户能力边界。
4. **文档、AI 索引与底座增强清单**：
   - AI 全局索引：[`llms.txt`](./llms.txt)
   - 文档 1:1 保真规范：[`docs/agents/documentation-specification.md`](./docs/agents/documentation-specification.md)
   - 全端拓扑地图：[`CONTEXT-MAP.md`](./CONTEXT-MAP.md)
   - 首期 MVP 架构蓝图：[`docs/specs/mvp-architecture-and-domain-blueprint.md`](./docs/specs/mvp-architecture-and-domain-blueprint.md)
   - 脚手架白标定制与 AI 交接规格：[`docs/specs/scaffold-customization-spec.md`](./docs/specs/scaffold-customization-spec.md)
   - 底层基础设施待增强清单：[`docs/specs/foundation-enhancements-checklist.md`](./docs/specs/foundation-enhancements-checklist.md)
   - 架构决策记录：[`docs/adr/README.md`](./docs/adr/README.md)（含 [ADR-0008 白标定制与 AI 交接](./docs/adr/0008-scaffold-customization-and-agent-handoff.md)）

---

## 3. 工作区初始化与环境基线

### 3.1 环境基线
- **Java / Maven**：OpenJDK 21 LTS（启用虚拟线程）+ Apache Maven 3.9+
- **Node.js / pnpm**：Node.js v22+ + pnpm 11+
- **中间件（连接云端或测试实例）**：MySQL 8.4 LTS / PostgreSQL 15+ 等关系型数据库 + Redis 8.x + S3 兼容对象存储（本地凭据隔离于未跟踪的 `application-local.yml` / `.env.local`；单测保持 H2 双模 / 内存离线自洽；多库切换与方言登记清单见 [`database-and-flyway-spec.md`](./ateng-solid-server/docs/specs/database-and-flyway-spec.md)）

### 3.2 工作区治理脚本（`scripts/workspace.sh`）
全工作区统一维护单一 POSIX Bash 脚本 [`scripts/workspace.sh`](./scripts/workspace.sh)（Windows 下通过 Git Bash 直接执行）：

```bash
# 1. 首次拉取工作区：克隆缺失子仓、激活全部 Hooks、切齐 dev 分支、同步契约并检查工具链
bash scripts/workspace.sh sync
bash scripts/workspace.sh init

# 2. 日常状态巡检与公共规约同步
bash scripts/workspace.sh status
bash scripts/workspace.sh sync-rules
bash scripts/workspace.sh check-rules

# 3. 增量拉取与统一切换分支
bash scripts/workspace.sh sync --pull
bash scripts/workspace.sh checkout dev

# 4. 脚手架白标定制与单仓定制工具同步校验
bash scripts/workspace.sh customize --help
bash scripts/workspace.sh sync-tools
bash scripts/workspace.sh check-tools
```

### 3.3 全栈运行时管理脚本（`scripts/solid.sh`）
全工作区提供 [`scripts/solid.sh`](./scripts/solid.sh) 统一编排前后端启动、优雅关闭、状态查看、日志追踪、产物构建与双驱动结合测试（`test` 子命令；无子命令时默认输出 `--help` 帮助，支持 `web`/`admin` 作为 `admin-web` 别名，支持 `vben` 作为 `admin-web-vben` 别名；支持 `--web <admin-web|vben>` 选择全栈启动的目标前端；检测到 `.yalc/@atengk` 目录时自动追加 `--force` 启动 Vite；后端支持 **`--mode <monolith|cloud>`** 双模式切换，其中默认 `monolith` 调用 [`ateng-solid-server/scripts/server.sh`](./ateng-solid-server/scripts/server.sh)，`cloud` 模式委派 [`ateng-solid-server/scripts/cloud.sh`](./ateng-solid-server/scripts/cloud.sh) 按 `system ➔ auth ➔ gateway` 顺序编排微服务三壳与 `Nacos`，运行时 PID 与日志隔离归集至 `tmp/run/` 与 `logs/`）：

```bash
# 0. 查看全部支持选项（无参默认行为等同于 --help）
bash scripts/solid.sh

# 1. 前置环境与配置巡检（单体 / 微服务双模式）
bash scripts/solid.sh check
bash scripts/solid.sh --mode cloud check

# 2. 一键后台启动全栈（单体 28100+28000；微服务三壳 28102/28101/28100+28000）或单端启动
bash scripts/solid.sh start
bash scripts/solid.sh --mode cloud start --build
bash scripts/solid.sh start server --build
bash scripts/solid.sh start admin-web --preview
bash scripts/solid.sh start admin-web-vben
bash scripts/solid.sh --mode cloud start --web vben

# 3. 四层运行参数透传（脚本选项支持 --opt=val；单端可用 -- 尾随透传，全栈用 --server-args / --web-args；支持 --fg 前台阻塞运行）
bash scripts/solid.sh start server --port=28105 --jvm-opts="-Xms512m -Xmx1g" -- --logging.level.root=DEBUG
bash scripts/solid.sh start admin-web -- --open --mode staging
bash scripts/solid.sh start --server-args "--spring.main.lazy-initialization=true" --web-args "--open"

# 4. 产物构建、全栈状态与实时聚合日志（build 支持 --clean 与 --with-tests；logs 支持 --error 仅看错误日志）
bash scripts/solid.sh build all --with-tests
bash scripts/solid.sh status
bash scripts/solid.sh logs -f --error
bash scripts/solid.sh logs server -n 200

# 5. 重启与优雅停止（仅清理脚本纳管进程，按需追加 --force 清理外部端口占用）
bash scripts/solid.sh restart server --build
bash scripts/solid.sh stop

# 6. 全栈双驱动结合测试（支持冒烟、认证双态、多租户双态、Cloud 双态等效与全矩阵回归）
bash scripts/solid.sh test all --smoke
bash scripts/solid.sh test all --mode cloud --suite cloud --captcha false --tenant matrix
bash scripts/solid.sh test all --mode monolith --suite all --captcha matrix --tenant matrix --with-unit
```

> **运行时参数优先级与防呆约定**：
> - **后端应用参数**：环境变量 `SOLID_APP_ARGS` 兜底，CLI `--server-args "..."` 覆盖前者，末尾 `-- <args...>`（仅限 `server` 单端目标）按原样追加在最后；
> - **前端 CLI 参数**：环境变量 `SOLID_WEB_ARGS` 兜底，CLI `--web-args "..."` 覆盖前者，末尾 `-- <args...>`（仅限 `admin-web` 单端目标）按原样追加在最后；
> - **冲突拦截**：端口与 Profile（`--server.port*` / `--spring.profiles.active*` / Vite `--port`）请统一使用脚本参数 `--server-port` / `--web-port` / `--port` / `-p`，透传中出现上述键将被主动拦截以防状态探活失配。

### 3.4 脚手架白标定制与 AI Agent 二开交接（`scripts/customize.sh`）

当基于本脚手架启动自有商业项目或内部系统时，请使用统一的白标定制工具（外层 POSIX Bash 薄壳 [`scripts/customize.sh`](./scripts/customize.sh)，内核为零依赖 Node.js 22+ ESM 引擎 [`scripts/customize/`](./scripts/customize/index.mjs)），支持 **AI Agent 引导、JSON 清单、交互问答与命令行直传** 四种使用方式：

1. **AI Agent 对话直接引导（推荐二开用户）**：
   - 根仓内置一次性引导技能 [`.agents/skills/project-customize/SKILL.md`](./.agents/skills/project-customize/SKILL.md)。直接在支持的 AI 编程助手中描述目标项目（例如：“帮我把这个脚手架白标定制为 acme-erp，包名 com.acme.erp，品牌 Acme ERP，采用 monorepo”），Agent 将自动完成参数采集 ➔ `--dry-run --json` 变更预演 ➔ 用户确认 ➔ 正式改写与全绿验证 ➔ 引导 Skill 自退场，并将全仓 `AGENTS.md`/`docs/agents/*` 自动切换为无上游干扰的**下游二开态**。
2. **命令行与声明式 JSON 清单（支持多端全量 / 轻度换标 / Polyrepo / Monorepo）**：

```bash
# 1. 交互式问答向导（或导出 JSON 清单模板后手工微调）
bash scripts/customize.sh --interactive
bash scripts/customize.sh --init-config customize.json

# 2. 零写入演练（校验参数、预览 15+ 派生标识、目录重命名及风险告警）
bash scripts/customize.sh --config customize.json --dry-run --json

# 3. 全量脱壳（--mode full，默认；支持 polyrepo / monorepo，可附 --verify 自动跑前后端验证）
bash scripts/customize.sh \
  --mode full --topology polyrepo \
  --slug acme-erp --package com.acme.erp \
  --brand "Acme ERP" --title "星辰 ERP 管理后台" \
  --primary-color "#1d4ed8" --git-base-url "https://github.com/acme-org" \
  --verify

# 4. 轻度换标（--mode brand：保留 Java 包名、模块结构与定制脚本，仅换品牌、主色、库名/Redis 前缀与初始口令）
bash scripts/customize.sh \
  --mode brand --slug star-oa \
  --brand "Star OA" --title "星耀协同办公" \
  --primary-color "#7c3aed" --init-password "YourInit@2026"

# 5. 无 Node 22+ 纯后端主机容器零安装兜底
docker run --rm -v "$PWD:/work" -w /work node:22-alpine \
  node scripts/customize/index.mjs --config customize.json --dry-run --json
```

> **白标边界、安全门禁与自清理说明**：
> - **底座零改写保护**：引擎对 `ateng-boot`、`ateng-cloud`、`@atengk/*`、`Ateng*` 组件、`ATENG_PRO_LAYOUT_KEY` 实施只读哨兵隔离，并默认保留物理表前缀 `sys_*`、CSS 变量 `--solid-*`/`.solid-*`、`@author Ateng`（除非传 `--replace-author`）及本机未跟踪的 `application-local.yml`/`.env.local`。
> - **前置双门禁**：默认拦截未提交脏工作区（传 `--force` 跳过）以及仍含 `-SNAPSHOT`/`file:.yalc` 的上游联调期分支（建议基于已锁版 `main` 脱壳，测试阶段可显式传 `--allow-prerelease` 放行）。
> - **历史重置与工具自清理**：未传 `--reset-git`（且非 `monorepo`）时仅更新/清理上游 `origin`，保留原提交历史；`full` 模式经双红线自检全绿后默认自动清理 `scripts/customize*` 与一次性引导 Skill（传入 `--keep-customizer` 可保留）。详细机制参见 [`docs/specs/scaffold-customization-spec.md`](./docs/specs/scaffold-customization-spec.md)。

---

## 4. 参与贡献与开源协议

- 分支模型与提交流程详见 [贡献指南 (`CONTRIBUTING.md`)](./CONTRIBUTING.md)，安全漏洞披露请参考 [安全策略 (`SECURITY.md`)](./SECURITY.md)。
- 本工作区基于 [Apache License 2.0](./LICENSE) 协议开源。
