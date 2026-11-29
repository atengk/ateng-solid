# ADR-0008: 脚手架脱壳定制双轨模型与 AI Agent 二开交接治理

- **状态**：`Accepted`
- **日期**：`2026-11-29`
- **作者**：`Ateng`
- **关联模块**：`ateng-solid` 根工作区、`ateng-solid-server`、`ateng-solid-admin-web`、未来多端扩展仓（[`scaffold-customization-spec.md`](../specs/scaffold-customization-spec.md) · [`ADR-0001`](./0001-polyrepo-workspace-and-contract-sync.md) · [`ADR-0004`](./0004-foundation-driven-framework-coevolution.md) · [`ateng-solid-admin-web/CONTEXT.md`](../../ateng-solid-admin-web/CONTEXT.md)）

---

## 1. 背景与决策驱动

`ateng-solid` 兼具“独立通用底座实战试金石”与“开箱即用企业级开源二开脚手架”双定位。当前阶段，框架专属特征（`ateng-solid`、`io.github.atengk.solid`、`Solid*`、`ateng.solid.*`、`SOLID_*`、`solid-*`、`Ateng@2026`、三阶几何品牌标识及 `atengk/*` 仓库坐标）分散嵌入后端 Maven/Java/YAML/Flyway 种子、前端页面/HTML/Store/测试用例以及工作区脚本中，导致二开团队落地时面临四类结构性摩擦：

1. **手工全局替换极易误伤上游底座**：上层业务标识与上游通用独立底座（`io.github.atengk:ateng-boot-bom`、`io.github.atengk.boot.*`、`ateng.boot.*`、`@atengk/*`、`Ateng*` 组件）共享 `ateng` / `atengk` 词根；开发者或自动化工具若直接执行朴素字符串替换，极易破坏 Maven 坐标、YAML 配置键或前端底座导入。
2. **实例品牌缺乏集中单源**：前端品牌短名、浏览器标题、登录页标语/水印、页脚名称与浏览器存储键前缀散落在多个组件与测试断言中，仅做轻量换标也需跨多文件人工排查。
3. **AI Agent 上游规则毒化（Upstream Rule Poisoning）**：当前工作区面向 AI 编程助手构建了完善的 [`AGENTS.md`](../../AGENTS.md)、`llms.txt`、`CONTEXT.md` 与 [`foundation-first-gate.md`](../agents/foundation-first-gate.md)，但其规则服务于**框架原厂维护者**（如强制要求遇底座缺口先停止上层开发、前往外部底座仓库提 Issue 并切 `-SNAPSHOT`/`yalc` 联调）。下游二开团队使用 AI Agent 基于本项目开发业务时，若直接继承这套上下文，Agent 会被错误引导至“试图改造不可控上游底座”的死胡同。
4. **外部仓库坐标泄漏（Issue/PR Target Leakage）**：[`issue-tracker.md`](../agents/issue-tracker.md) 与各类 GitHub 模板硬编码了 `-R atengk/ateng-solid` 与 `atengk/*` 坐标，下游 AI Agent 执行研发协作流程时极易误向公开开源主仓发起读写操作。

---

## 2. 核心决策（六大架构支柱）

确立 **“概念正交分层 + 内置双轨交付 + AI 治理双态切换 + Detach-first 一次性脱壳”** 架构：

### 2.1 概念正交分层（项目身份 vs 实例品牌 vs 上游底座）

严格划分三层互不越界的标识概念：
- **上游通用底座（Upstream Foundation，只读保护区）**：`ateng-boot`、`ateng-cloud`、`ateng-ui` 及其全部 Maven/npm 坐标、包名、配置前缀与组件名，任何定制档位下 **100% 原样保留**。
- **项目身份（Project Identity，静态工程骨架）**：代码、构建、部署与仓库层的归属标识，包含 `projectSlug`、组织/作者、Maven `groupId`/`artifactId`、5 模块目录名、Java 根包名、`Solid*` 业务类前缀、配置前缀、环境变量前缀、Redis 键前缀、默认库名、浏览器存储键前缀及 Git 仓库坐标。
- **实例品牌（Instance Brand，终端呈现归属）**：沿用 [`ateng-solid-admin-web/CONTEXT.md`](../../ateng-solid-admin-web/CONTEXT.md) 既定术语，收敛运行态展示文案、应用全称、品牌短名、登录标语/副标语、页脚文本、品牌主色令牌与 Logo/Favicon 资产；坚持静态构建/配置期单点生效，**不在内核中引入数据库持久化或后台页面运行时动态换标**。

### 2.2 内置双轨交付机制（集中品牌单源 + 内置零依赖脱壳引擎）

- **Track 1（代码自身重构：集中式品牌单源）**：重构前端品牌、存储键与主色配置为单一配置边界（通过 Vite HTML 插件向入口同步标题、描述与防闪烁存储键），消除测试断言与页面中的硬编码；后端种子数据与测试夹具剥离强品牌耦合口令耦合，使框架本身即使不运行脱壳脚本也具备“一处修改、全端换标”的可维护性。
- **Track 2（仓库内置一键脱壳引擎）**：在根仓内置**外层 Bash 薄壳 + 零第三方依赖 Node 22+ ESM 核心引擎**，通过 CLI 参数、声明式 JSON 清单（`--config`）与交互向导（`--interactive`）驱动改写；未安装 Node 的纯后端宿主由 Bash 薄壳给出一次性 Docker 兜底命令。遵循 [`ADR-0001`](./0001-polyrepo-workspace-and-contract-sync.md) 唯一真源治理模式，按端插件化适配器（`root`/`server`/`admin-web`，预留未来 `mp`/`app`/`desktop`/`portal-web`）统一维护于根仓，经 `scripts/workspace.sh` 单向分发单仓可执行入口至各子仓并由 CI 校验防漂移。

### 2.3 双档改造深度与三种目标仓库拓扑

| 维度 | 选项 | 适用场景与核心行为 |
| :--- | :--- | :--- |
| **改造深度** | **`full`**（默认，全量白标脱壳） | 同时改写**实例品牌**与**项目身份**（Maven 坐标、Java 根包、模块目录、`Solid*` 类前缀、配置/环境变量/Redis/存储前缀、DB 名、种子参数及脚本坐标） |
| | **`brand`**（轻度换标） | 仅改写**实例品牌**、应用显示名、Redis/DB 命名与种子默认口令，保留 Java 根包与 Maven 模块结构 |
| **仓库拓扑** | **`polyrepo`**（默认保持） | 保持根仓与各子仓独立 Git 仓库结构，同步重命名子仓目录并重写工作区同步脚本中的远端映射 |
| | **`monorepo`**（扁平合并单仓） | 合并为单一 Git 仓库（子工程保留 `<slug>-server/` 与 `<slug>-admin-web/`），清理嵌套 `.git`/`.github`/重复 `.githooks`/重复 `docs/agents` 副本，移除根忽略条目并生成按路径触发的单仓聚合 CI |
| | **`single`**（单仓独立改造） | 支持仅克隆 `ateng-solid-server` 或 `ateng-solid-admin-web` 时就地完成对应端的独立脱壳 |

### 2.4 Detach-first 一次性脱壳与刻意稳定边界

1. **Detach-first 独立演进**：`full` 脱壳后即作为企业/团队自有项目独立演进，**不承诺脱壳后可继续与上游 `ateng-solid` 直接执行 `git merge`**。默认仅清除或替换指向 `atengk/*` 的 `origin` remote，绝不静默销毁既有 Git 提交历史；仅当显式传入 `--reset-git`（或选择 `monorepo` 合并新建单仓）时，才重置为干净的初始单提交仓库并在演练期显式警示。
2. **刻意不动边界（防过改与降风险）**：
   - **数据库物理表前缀 `sys_*` 保持不动**：`sys_user`、`sys_role`、`sys_tenant` 等表名代表通用系统管理域，二开表统一采用 `biz_*` 命名隔离，避免高风险大面积重写 SQL 与 Flyway 历史迁移脚本；
   - **前端内部样式前缀 `--solid-*` / `.solid-*` 保持不动**：属于内部样式实现细节，仅将品牌主色令牌收口至显著集中区块供按需覆写，避免高风险批量改写数十个页面 CSS 类名；
   - **存量源码 `@author Ateng` 默认保留**：尊重开源原作者归属，仅在显式传入 `--replace-author` 时覆盖；新建文件的作者规范写入生成的下游 `AGENTS.md`。
3. **无图冷启动视觉降级**：未传入自定义 Logo/Favicon 时，自动切换前端图形主标模式为首字母几何徽标（`monogram`），关闭登录页左侧原厂“三阶精密基座”线稿水印（仅保留建筑制图网格），并生成匹配新主色与首字母的 `favicon.svg`。
4. **自清理收口**：`full` 模式完成双红线自检后，默认自动清理已无用的一次性脱壳脚本目录与初始化引导 Skill（支持参数保留）；`brand` 模式默认保留以便持续微调品牌项。

### 2.5 AI Agent 一等公民交接与双态治理切换

1. **AI 原生执行契约**：提供核心 5 参数（`projectSlug`、`javaPackage`、`brandShortName`、`appTitle`、`topology`）自动派生 15+ 工程标识的能力；全程支持非交互 CLI、`--config` 清单与 `--dry-run --json` 预演输出，杜绝任何阻塞 stdin 的强制交互；内置一次性引导 Skill，使二开用户只需向任意兼容 Agent 提出定制诉求即可走完“需求采集 ➔ 预演确认 ➔ 脱壳执行 ➔ 编译验证 ➔ 引导 Skill 自清理”闭环。
2. **双态上下文切换（Upstream Maintainer Mode ➔ Downstream Consumer Mode）**：脱壳阶段自动将全仓 `AGENTS.md`、`llms.txt`、`CONTEXT-MAP.md`、`CONTEXT.md`、`docs/agents/*` 与视觉辅助 Skill 切换为下游二开模式：
   - **摘除**仅面向框架作者的跨仓联调门禁（`foundation-first-gate.md` 改写为“优先复用已引入底座能力，禁止随意篡改框架内核、业务通过独立模块扩展”的二开指引）、`-R atengk/ateng-solid` 工单指向，以及原厂阶段性过程文档（首期 MVP PRD、HTML 原型、底座增强清单、原厂历史 ADR；支持 `--keep-upstream-docs` 可选保留）；
   - **保留并刷新**对二开长期有益的架构红线（5 模块单向边界、ArchUnit 守卫、雪花 `string` 主键、`biz-*` 扩展模式、前端四合一门禁与零明文凭据规范），全部同步替换为目标项目的包名、模块名、前缀与仓库坐标。

### 2.6 前置与事后防呆门禁

- **前置拦截**：默认校验工作区 Git 洁净度（`--force` 显式覆盖）；自动探测 `pom.xml` 中底座 `-SNAPSHOT`（延续 [`ADR-0004`](./0004-foundation-driven-framework-coevolution.md) `dev` 态联调特征）及 `package.json` 中 `file:.yalc`/`link:`/`file:../`/`.tgz` 依赖，命中时**默认 Fail-Fast 中止**并引导用户切换至已锁版分支或正式发布 Tag（`--allow-prerelease` 仅限联调期放行）。
- **事后双红线自检**：改造结束强制执行“上游底座引用完整性前后比对断言 + 白名单外原厂工程标识（`ateng-solid`、`io.github.atengk.solid`、`Ateng@2026`、`atengk/ateng-solid`）零残留扫描”，并支持 `--verify` 一键串跑后端全量离线单测（含 ArchUnit）与前端四合一检查。

---

## 3. 备选方案与权衡

| 备选方案 | 放弃原因 |
| :--- | :--- |
| **独立外部脚手架仓库（如 `create-ateng-solid` CLI / Maven Archetype）** | 需维护第二套独立模板仓库，与 `ateng-solid` 业务主干极易版本漂移；在工作区内维护同源双轨可 100% 保证“改即所见、单测即模板真源” |
| **纯 Git Bash（`sed` / `awk`）实现全量替换引擎** | Windows Git Bash 默认缺少 `jq`，难以安全解析/输出 JSON 配置与 AI 报告；`sed -i` 在跨平台、中文字符、词边界保护及性能上脆弱且缺乏原生单测生态，改为“Bash 薄壳入口 + 零依赖 Node 22+ ESM 内核”更稳健 |
| **强约束脱壳后仍兼容上游 `git merge` 同步升级** | `full` 档位会重命名 Maven 模块目录、Java 根包与大量文件名，强行保留 merge 兼容只能停留在浅层换标或引入脆弱的代码生成补丁层，违背企业级二开白标彻底接管的诉求 |
| **将数据库 `sys_*` 表前缀与 `--solid-*` CSS 变量一并重写** | 重写 17 张核心系统表与全部 Flyway SQL/Mapper XML/H2 测试及全站数十个组件的 CSS 类名风险收益比极低，且 `sys_*` 本就代表系统管理域通用惯例 |
| **原样保留上游 `AGENTS.md` 与 `docs/agents/` 仅替换项目名** | 无法清除底座建单、`-SNAPSHOT`/`yalc` 强制规范与 `-R atengk/ateng-solid` 坐标，会导致二开用户的 AI Agent 持续误判并阻塞正常业务开发 |
| **在本期引入数据库持久化与管理后台动态换标页面** | 违背 [`ateng-solid-admin-web/CONTEXT.md`](../../ateng-solid-admin-web/CONTEXT.md) 确立的“实例品牌静态归属”与“租户视角切标禁令”，会向系统域与前端注入额外存储、缓存与上传复杂度 |

---

## 4. 对上下游与未来多端的影响

- **根工作区**：新增定制引擎、单元测试、一次性引导 Skill 与工作区同步检查；[`CONTEXT-MAP.md`](../../CONTEXT-MAP.md) 纳入脱壳边界与双态治理约束律。
- **后端（`ateng-solid-server`）**：剥离种子口令与测试夹具中的品牌硬编码，通过同步分发的单仓脚本即可独立完成全量白标脱壳并通过 `ArchitectureGuardTest` 守卫。
- **前端（`ateng-solid-admin-web`）**：重构建立实例品牌单一真源，所有页面、HTML 入口、浏览器存储键与组件单测统一切换消费配置真源，彻底消除分散硬编码。
- **远期多端扩展（`mp`、`app`、`desktop`、`portal-web`）**：任何新增端仓库接入工作区时，必须在根仓定制引擎注册对应端适配器与双态 AI 上下文模板，并纳入 `workspace.sh` 同步防漂移矩阵。
