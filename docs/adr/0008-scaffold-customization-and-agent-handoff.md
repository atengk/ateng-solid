# ADR-0008: 脚手架脱壳定制双轨模型、架构形态裁剪与 AI Agent 二开交接治理

- **状态**：`Accepted`（`2026-12-02` 增量修订：`SCHEMA_VERSION = '1.2'`；`2026-12-12` 升级 `SHARED_FOUNDATION_ASSETS` 引用计数；`2026-12-25` 落地 `SCHEMA_VERSION = '1.3'` 纳管 `mp`；`2026-12-28` 落地 `SCHEMA_VERSION = '1.4'` 纳管 `app`；`2026-12-30` 随 `Spec 13E` 落地 `SCHEMA_VERSION = '1.5'` 纳管 `desktop` 与六仓分发；`2027-01-01` 随 [`Spec 14D`](../specs/phase6-spec14d-workspace-e2e-and-customize.md) 工程交付收口正式落地 **`SCHEMA_VERSION = '1.6'`**，纳管 `portalWebVariant`、`single-portal-web` 第 6 位前置探测、历史 `<= 1.5` 与老 CLI 双重隐式收敛、`PORTAL_PUBLIC_ORIGIN` 留空零反射默认、第 23 项 `portal` 扩展与第 5 项 VBen 共享资产 `vben-markdown-sanitize`、`deploy/compose/` 留存放宽与纯后端+门户自动去 Profile、`adapters/portal-web.mjs`、`PORTAL_WEB_ANCHORS`、`--verify` 门户四合一、7 仓单仓分发与 `REAL-EXT-51 ~ 54` 回归）
- **日期**：`2026-11-29`（修订：`2027-01-01`）
- **作者**：`Ateng`
- **关联模块**：`ateng-solid` 根工作区、`ateng-solid-server`（含 `security` 与 `cloud` 三壳）、`ateng-solid-admin-web`、`ateng-solid-admin-web-vben`、`ateng-solid-mp`、`ateng-solid-app`、`ateng-solid-desktop`、`ateng-solid-portal-web`、`deploy/`、`e2e/`（[`scaffold-customization-spec.md`](../specs/scaffold-customization-spec.md) · [`phase3-spec11d-e2e-and-customize.md`](../specs/phase3-spec11d-e2e-and-customize.md) · [`phase4-spec12d-e2e-and-customize.md`](../specs/phase4-spec12d-e2e-and-customize.md) · [`phase5-spec13e-workspace-e2e-and-customize.md`](../specs/phase5-spec13e-workspace-e2e-and-customize.md) · [`phase6-spec14d-workspace-e2e-and-customize.md`](../specs/phase6-spec14d-workspace-e2e-and-customize.md) · [`ADR-0001`](./0001-polyrepo-workspace-and-contract-sync.md) · [`ADR-0004`](./0004-foundation-driven-framework-coevolution.md) · [`ADR-0005`](./0005-kernel-plus-pluggable-extensions.md) · [`ADR-0010`](./0010-dual-admin-web-vben-architecture.md) · [`ADR-0012`](./0012-container-delivery-and-dual-registry-release.md) · [`ADR-0013`](./0013-mobile-mini-program-and-c-end-extension-architecture.md) · [`ADR-0014`](./0014-cross-platform-native-app-architecture.md) · [`ADR-0015`](./0015-cross-platform-desktop-and-companion-architecture.md) · [`ADR-0016`](./0016-enterprise-portal-react-ssr-and-cms-architecture.md) · [`ateng-solid-admin-web/CONTEXT.md`](../../ateng-solid-admin-web/CONTEXT.md) · [`ateng-solid-mp/CONTEXT.md`](../../ateng-solid-mp/CONTEXT.md) · [`ateng-solid-app/CONTEXT.md`](../../ateng-solid-app/CONTEXT.md) · [`ateng-solid-desktop/CONTEXT.md`](../../ateng-solid-desktop/CONTEXT.md) · [`ateng-solid-portal-web/CONTEXT.md`](../../ateng-solid-portal-web/CONTEXT.md)）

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
- **上游通用底座（Upstream Foundation，只读保护区）**：
  - 后端与自研前端底座：`ateng-boot`、`ateng-cloud`、`ateng-ui` 及其全部 Maven/npm 坐标、包名、配置前缀与组件名；
  - VBen 生态底座：`@vben/*`、`@vben-core/*`、`packages/`、`internal/`、`scripts/vsh/` 与 `NOTICE`；
  - 容器通用基础运行镜像：`(ghcr.io|registry.cn-chengdu\.aliyuncs\.com)/atengk/(openjdk21-jre|nginx-unprivileged)`（保障下游 `docker build` 开箱可用，如需替换须通过构建参数显式覆写）。
  以上资产任何定制档位下 **100% 原样保留**。
- **项目身份（Project Identity，静态工程骨架）**：代码、构建、部署与仓库层的归属标识，包含 `projectSlug`、组织/作者、Maven `groupId`/`artifactId`、全后端模块目录名（`common`/`system-api`/`security`/`system`/`auth`/`bootstrap`|`core-tests`/`cloud*`）、Java 根包名、`Solid*` 业务类前缀、配置前缀、环境变量前缀、Redis 键前缀、默认库名、浏览器存储键前缀、VBen `apps/web-admin` 与应用包名、业务容器镜像坐标及 Git 仓库坐标。
- **实例品牌（Instance Brand，终端呈现归属）**：沿用 [`ateng-solid-admin-web/CONTEXT.md`](../../ateng-solid-admin-web/CONTEXT.md) 既定术语，收敛运行态展示文案、应用全称、品牌短名、登录标语/副标语、页脚文本、品牌主色令牌与 Logo/Favicon 资产；坚持静态构建/配置期单点生效，**不在内核中引入数据库持久化或后台页面运行时动态换标**。

### 2.2 内置双轨交付机制（集中品牌单源 + 内置零依赖脱壳引擎）

- **Track 1（代码自身重构：集中式品牌单源）**：重构自研前端品牌、存储键与主色配置为单一配置边界（通过 Vite HTML 插件向入口同步标题、描述与防闪烁存储键），VBen 端收口品牌与默认偏好至 `apps/web-solid/src/preferences.ts` 与 `.env`，消除测试断言与页面中的硬编码；后端种子数据与测试夹具剥离强品牌耦合口令耦合，使框架本身即使不运行脱壳脚本也具备“一处修改、全端换标”的可维护性。
- **Track 2（仓库内置一键脱壳引擎）**：在根仓内置**外层 Bash 薄壳 + 零第三方依赖 Node 22+ ESM 核心引擎**，通过 CLI 参数、声明式 JSON 清单（`--config`）与交互向导（`--interactive`）驱动改写；未安装 Node 的纯后端宿主由 Bash 薄壳给出一次性 Docker 兜底命令。遵循 [`ADR-0001`](./0001-polyrepo-workspace-and-contract-sync.md) 唯一真源治理模式，按端插件化适配器（`root`/`server`/`admin-web`/`admin-web-vben`/`mp`/`app`/`desktop`/`portal-web`）统一维护于根仓，经 `scripts/workspace.sh` 单向分发单仓可执行入口至全部 7 个子仓并由 CI 校验防漂移。

### 2.3 双档改造深度、三种仓库拓扑与架构形态裁剪（Stack Profile Pruning）

| 维度 | 选项 | 适用场景与核心行为 |
| :--- | :--- | :--- |
| **改造深度** | **`full`**（默认，全量白标脱壳） | 同时改写**实例品牌**与**项目身份**（Maven 坐标、Java 根包、后端模块与类前缀、VBen `apps/web-admin` 与内部包名、配置/环境变量/Redis/存储前缀、DB 名、种子参数、容器业务镜像及脚本坐标） |
| | **`brand`**（轻度换标） | 仅改写**实例品牌**、应用显示名、Redis/DB 命名与种子默认口令，保留 Java 根包与 Maven 模块结构（仍支持显式架构形态裁剪） |
| **仓库拓扑** | **`polyrepo`**（默认保持） | 保持根仓与各子仓独立 Git 仓库结构，同步重命名保留的子仓目录并重写工作区同步脚本中的远端映射 |
| | **`monorepo`**（扁平合并单仓） | 合并为单一 Git 仓库（子工程保留 `<slug>-server/` 与保留的管理端目录），清理嵌套 `.git`/`.github`/重复 `.githooks`/重复 `docs/agents` 副本，移除根忽略条目并生成按路径触发的单仓聚合 CI |
| | **`single`**（单仓独立改造） | 支持仅克隆 `ateng-solid-server`（支持 `--server-mode monolith\|cloud\|both`）、`ateng-solid-admin-web`、`ateng-solid-admin-web-vben`、`ateng-solid-mp`（`single-mp`，支持 `--extensions member` 单裁商城保留纯会员壳）、`ateng-solid-app`（`single-app`，支持 `--extensions member` 单裁商城保留纯会员原生 App）、`ateng-solid-desktop`（`single-desktop`，独立于 `member`/`mall`，支持 `--extensions none` 纯内核脱壳）或 `ateng-solid-portal-web`（`single-portal-web`，第 6 位前置正交探测，保留 `pnpm-lock.yaml` 并支持四合一 `--verify`）时就地完成独立脱壳 |
| **后端形态**（`serverMode`） | **`monolith` / `cloud` / `both` / `none`** | 非交互 CLI / 清单缺省为 `both`（兼容既有调用防误删）；`--interactive` 与 `project-customize` Skill 必问并默认推荐 `monolith`（禁止 `none + none`） |
| **管理端形态**（`adminWebVariant`） | **`admin-web` / `admin-web-vben` / `both` / `none`** | 非交互 CLI / 清单缺省为 `both`；交互向导与 AI Skill 必问并默认推荐 `admin-web`。单选 `admin-web-vben` 时目录与仓名收敛为 `<slug>-admin-web`（保留端口 `28001`） |
| **移动端小程序形态**（`mpVariant`，`v1.3` 新增） | **`mp` / `none`** | 交互向导、`--init-config` 与 AI Skill 必问且默认推荐 `none`；显式 `--mp mp` 且保留后端时强校选中 `member`；未显式传入且消费 `1.0~1.2` 旧清单时，若存在仓且后端未显式排除 `member` 则默认 `mp` 防误删，显式排除 `member` 则自动收敛为 `none` 并告警；支持 `single-mp` 单仓独立脱壳（优先于 `single-admin-web` 探测）与 `--mp-appid` 仅写入 `.env.local` 零凭据边界 |
| **跨平台原生 App 形态**（`appVariant`，`v1.4` 新增） | **`app` / `none`** | 交互向导、`--init-config` 与 AI Skill 必问且默认推荐 `none`；显式 `--app app` 且保留后端时强校选中 `member`；未显式传入且消费 `1.0~1.3` 旧清单时，若存在仓且后端未显式排除 `member` 则默认 `app` 防误删，显式排除 `member` 则自动收敛为 `none` 并告警（`APP_AUTO_PRUNED_WITHOUT_MEMBER`）；支持 `single-app` 正交探测（`pubspec.yaml` + `sdk: flutter`）；Dart `snake_case` × Android（允 `_` 禁 `-`）× iOS（允 `-` 禁 `_`）采用纯小写字母数字交集默认派生 + 双端独立覆写（`--app-android-id`/`--app-ios-bundle-id`），无 `javaPackage` 时强校必填 `--app-id`（严禁 `com.example.*`）；原生图标/闪屏保持零生成器依赖单源 Logo 槽位；`--verify` 在全栈工作区缺 Flutter 时告警放行、在 `single-app` 下硬失败 |
| **跨平台桌面端形态**（`desktopVariant`，`v1.5` 新增） | **`desktop` / `none`** | 交互向导、`--init-config` 与 AI Skill 必问且默认推荐 `none`；桌面端面向内部员工且允许 `--extensions none` 纯内核独立运行；未显式传入且消费 `<= 1.4` 旧清单时自动收敛为 `none` 并告警（`DESKTOP_PRUNED_FOR_LEGACY_SCHEMA`）；支持 `single-desktop` 前置正交探测（判定 `src-tauri/tauri.conf.json` + `Cargo.toml`，排在 `single-admin-web` 之前）；四域强校验标识（放行单连字符 `desktopUrlScheme`、无 `javaPackage` 必填 `--desktop-id`、严禁 `_`/`com.tauri.*`/`com.example.*`、废除静态 `desktopUpdaterEndpoint`、`solid://` 进程内事件划入刻意稳定边界）；`full` 清理过期 `Cargo.lock` 并按依赖变更清理 `pnpm-lock.yaml`；`--verify` 前端硬执行、Rust 段全栈缺 `cargo` 告警放行而 `single-desktop` 硬拦截 |
| **对外企业门户形态**（`portalWebVariant`，`v1.6` 新增） | **`portal` / `none`** | 交互向导、`--init-config` 与 AI Skill 必问且默认推荐 `none`（六端禁全 `none`）；显式 `--portal-web portal` 且保留后端时强校 `extensions` 必含 `portal`；未显式传入时实行双重隐式收敛——消费 `<= 1.5` 旧清单自动收敛为 `none`（`PORTAL_WEB_PRUNED_FOR_LEGACY_SCHEMA`）、无版本老 CLI 排除 `portal` 扩展时亦自动收敛为 `none`（`PORTAL_WEB_AUTO_PRUNED_WITHOUT_PORTAL`）；支持 `single-portal-web` 第 6 位前置正交探测（判定 `react-router.config.*` 或 `@react-router/node` 且排除 `@atengk/vue`，严格置于 `single-admin-web` 之前）；提供 3 项门户覆写（`--portal-repo` / `--portal-title` / `--portal-origin`，`full` 未传 `--portal-origin` 留空 `""` 守住零反射 SEO 基线）；完整保留 `pnpm-lock.yaml` 与 `--solid-portal-*` 稳定边界，纳入 `--verify` 门户四合一门禁 |

**架构形态裁剪核心边界**：
1. **纯单体（`monolith`）**：保留 `common`/`system-api`/`security`/`system`/`auth`/`bootstrap` 6 模块与 17 条 ArchUnit 守卫；彻底删除 `ateng-solid-cloud/`、`pom.xml` 中 `ateng-cloud-bom` 与 `<ateng-cloud.version>`、`scripts/cloud.sh`、`deploy/nacos/`、`deploy/compose/compose.cloud.yaml`，同步将 `Dockerfile` 与 `release.yml` 收口为单体 1 枚制品/镜像。
2. **纯微服务（`cloud`）**：完整保留 5 共享核 + `cloud` 三壳（`gateway`/`auth`/`system`）及 `scripts/cloud.sh` / `deploy/nacos/`；剥离单体运行资产（删除 `bootstrap/src/main`、`repackage` 打包目标、`scripts/server.sh`、`deploy/compose/compose.yaml` 与 `release.yml` 单体项，收口为 3 枚制品/镜像），并将 `ateng-solid-bootstrap` 瘦身重命名为无生产产物的纯测试验证模块 **`<slug>-core-tests`**（保留 `build-info` 元数据、极简测试启动类、45+ 离线集成测试与 17 条共享核 ArchUnit 守卫）。
3. **跨仓资产联动**：裁掉自研版 `admin-web` 时同步删除根仓 `.agents/skills/solid-admin-ux`；根仓全栈 `deploy/compose/` 留存边界随 `v1.6` 放宽为 **`keepServer && (keepAdminWeb || keepAdminWebVben || keepPortalWeb)`** 并精准裁剪（纯后端 + 门户且无 PC 管理端时自动移除 `profiles: ["portal"]` 开箱直起），不满足条件时直接清理；`e2e/` 在 `full` 模式默认整目录删除（传入 `--keep-e2e` 时保留并支持按门户前端留存细粒度保留/剔除 `ext-portal.spec.ts` 与 `portal-{core,collab}.spec.ts`），同步精简 `scripts/<slug>.sh` 与根仓 `ci.yml`；`--dry-run` 预演强制列出所有待物理删除目录。

**扩展模块声明式裁剪边界（Extension Pruning，`SCHEMA_VERSION = '1.2'`）**：
1. **单源清单与跨仓同步**：在根仓 `scripts/customize/` 新增声明式清单 `extensions-manifest.mjs` 并纳入 `scripts/workspace.sh` `CUSTOMIZE_COMMON_FILES` 单向同步，配置 Schema 升级至 `SCHEMA_VERSION = '1.2'`（向下兼容 `1.1`），集中声明每个 `ext-<id>` 对应的后端模块（`ateng-solid-ext-<id>`）、启动壳可选依赖与网关独立路由（`gatewayRouteIds`）及匿名白名单（含 Nacos 模板）、双轨前端 `src/modules/ext-<id>/` 目录以及 `deploy/compose/.env.example` 运行期开关项；
2. **`full` / `brand` 档位与默认裁剪策略**：仅 `--mode full` 支持按勾选结果物理删除未选用扩展模块源码、依赖、白名单、独立网关路由与 Compose 开关项；`--mode brand` 保持框架代码结构可升级性，仅支持调整运行期 `ateng.solid.ext.<id>.enabled` 默认值。延续 `serverMode` / `adminWebVariant` 一贯原则：**非交互 CLI 未传 `--extensions` 或消费 `SCHEMA_VERSION = '1.1'` 旧清单时缺省保留全部官方扩展（`all` 防误删）**，而 **`--interactive` 交互向导与 `project-customize` Skill 必问勾选且默认全不选（`none`，极简纯内核起步）**；
3. **底座快照防误杀守卫**：改造 `guards.mjs` `captureFoundationSnapshot`，在采集上游底座引用基线快照前先排除待裁剪扩展目录及其专属扩展底座依赖（如裁剪 `ext-openapi` 时的 `ateng-boot-openapi`、`ext-notice` 时的 `ateng-boot-realtime` 等），避免正常裁剪扩展时触发“上游底座引用被篡改”误报。
4. **共享底座引用计数裁剪（`SHARED_FOUNDATION_ASSETS`，`v1.2` 引入并于 `v1.3`/`v1.6` 持续扩充）**：随着 Wave 3 及后续多端推进，多扩展共用底层可选基础设施（现行完整 **5 项**资产：`realtime: [notice, screen]`、`sms-mail: [auth-otp, message, member]`、`barcode-qrcode: [auth-mfa, pay]`、`document: [ai, document]`、`vben-markdown-sanitize: [ai, portal]`，后者统一纳管 VBen 侧 `markdown-it`、`dompurify` 与 `cspell` 词条，根治单裁 `ai` 保留 `portal` 击穿 VBen 构建的风险）。在 `extensions-manifest.mjs` 的顶层共享资产声明表 `SHARED_FOUNDATION_ASSETS`（声明 `id`、`owners`、共享 `hostDependencies`、`yamlMarkerBlocks`、`javaMarkerBlocks`、`adminWebPackageDependencies`、`adminWebVbenPackageDependencies`、`adminWebVbenCspellWords`、`anchorsExclusionMarkerIds` 与 `anchorsExclusionPatterns`）中，仅当 `owners` 集合全部未选中（引用计数归零）时才物理清除对应共享依赖/配置块/边缘代理围栏，并在 `guards.mjs` 中仅针对引用计数归零的共享底座放行快照剔除；单裁任一方扩展时，另一方所需共享底座依赖、运行时配置与底座完整性校验均 100% 完好保留，向下兼容 `1.0 ~ 1.5` 旧配置清单。

### 2.4 Detach-first 一次性脱壳与刻意稳定边界

1. **Detach-first 独立演进**：`full` 脱壳后即作为企业/团队自有项目独立演进，**不承诺脱壳后可继续与上游 `ateng-solid` 直接执行 `git merge`**。默认仅清除或替换指向 `atengk/*` 的 `origin` remote，绝不静默销毁既有 Git 提交历史；仅当显式传入 `--reset-git`（或选择 `monorepo` 合并新建单仓）时，才重置为干净的初始单提交仓库并在演练期显式警示。
2. **刻意不动边界（防过改与降风险）**：
   - **数据库物理表前缀 `sys_*` 保持不动**：`sys_user`、`sys_role`、`sys_tenant` 等表名代表通用系统管理域，二开表统一采用 `biz_*` 命名隔离，避免高风险大面积重写 SQL 与 Flyway 历史迁移脚本；
   - **前端内部样式前缀 `--solid-*` / `--solid-mp-*` / `--solid-desktop-*` / `--solid-portal-*` / `.solid-*` 与桌面端进程内事件前缀 `solid://*` 保持不动**：属于内部样式与纯进程内跨窗广播实现细节（对操作系统、用户与网络不可见），仅将品牌主色令牌收口至显著集中区块供按需覆写，避免高风险批量改写数十个页面 CSS 类名或跨窗事件协议；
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
| **纯 Cloud 场景直接物理删除 `bootstrap` 目录** | `ateng-solid-bootstrap` 承载 45+ 核心业务离线集成测试与 17 条共享核 ArchUnit 守卫，直接删除会使纯微服务工程失去共享核回归保护网；改为剥离单体生产源码/打包与运行脚本、瘦身为 `<slug>-core-tests` 纯测试模块 |
| **将容器基础运行镜像（`openjdk21-jre` / `nginx-unprivileged`）组织名一并替换** | 通用 JRE/Nginx 基础运行镜像托管于公共镜像仓，若随项目替换组织名会导致下游 `docker build` 直接拉取失败；将其划入只读保护区并通过构建参数开放按需覆写 |
| **原样保留上游 `AGENTS.md` 与 `docs/agents/` 仅替换项目名** | 无法清除底座建单、`-SNAPSHOT`/`yalc` 强制规范与 `-R atengk/ateng-solid` 坐标，会导致二开用户的 AI Agent 持续误判并阻塞正常业务开发 |
| **在本期引入数据库持久化与管理后台动态换标页面** | 违背 [`ateng-solid-admin-web/CONTEXT.md`](../../ateng-solid-admin-web/CONTEXT.md) 确立的“实例品牌静态归属”与“租户视角切标禁令”，会向系统域与前端注入额外存储、缓存与上传复杂度 |

---

## 4. 对上下游与未来多端的影响

- **根工作区**：新增定制引擎、单元测试、一次性引导 Skill 与工作区同步检查；[`CONTEXT-MAP.md`](../../CONTEXT-MAP.md) 纳入脱壳边界、架构形态裁剪与双态治理约束律；同步联动 `deploy/compose/` 与 `e2e/` 裁剪。
- **后端（`ateng-solid-server`）**：剥离种子口令与测试夹具中的品牌硬编码，覆盖 `security` 共享护栏、`cloud` 三壳、`deploy/` 及 `bootstrap` ➔ `<slug>-core-tests` 形态裁剪，通过同步分发的单仓脚本独立脱壳并通过全部 ArchUnit 守卫。
- **自研前端（`ateng-solid-admin-web`）**：重构建立实例品牌单一真源，所有页面、HTML 入口、浏览器存储键与组件单测统一切换消费配置真源，彻底消除分散硬编码，并补齐 `deploy/` 脱壳。
- **VBen 生态端（`ateng-solid-admin-web-vben`）**：纳入 `workspace.sh sync-tools/check-tools` 分发矩阵；严格保护 `@vben/*`、`packages/`、`internal/`、`scripts/vsh/`、`NOTICE` 不变，对 `apps/web-solid` ➔ `apps/web-admin`、包名、`pnpm-lock.yaml` importer 键、透明自适应 `favicon.svg`、命名空间与安全键、AI 文档及 `deploy/` 执行独立脱壳。
- **移动端小程序（`ateng-solid-mp`）、跨平台原生 App（`ateng-solid-app`）、跨平台桌面端（`ateng-solid-desktop`）与第六阶段企业门户端（`ateng-solid-portal-web`）**：`ateng-solid-mp` 按 `SCHEMA_VERSION = '1.3'` 纳入 `adapters/mp.mjs`、`MP_ANCHORS`、`solid-mp` 守卫与 `Spec 11D` 收口；`ateng-solid-app` 随 [`Spec 12D`](../specs/phase4-spec12d-e2e-and-customize.md) 落地 `SCHEMA_VERSION = '1.4'` 与五仓分发；`ateng-solid-desktop` 随 [`Spec 13E`](../specs/phase5-spec13e-workspace-e2e-and-customize.md) 落地 `SCHEMA_VERSION = '1.5'` 与六仓分发（`REAL-EXT-48 ~ 50`）。**`2027-01-01` 第六阶段工程交付落地（[`Spec 14D`](../specs/phase6-spec14d-workspace-e2e-and-customize.md) · [`ADR-0016`](./0016-enterprise-portal-react-ssr-and-cms-architecture.md)）**：正式落地 **`SCHEMA_VERSION = '1.6'`**，交付 `portalWebVariant`（`portal`/`none`）、六端禁全 `none`、`single-portal-web` 第 6 位前置正交探测（排在 `single-admin-web` 之前，识别 `react-router.config.*` / `@react-router/node` 且排除 `@atengk/vue`）、显式 `--portal-web portal` 强校 `portal` 扩展与 `<= 1.5`/老 CLI 双重隐式收敛、`PORTAL_PUBLIC_ORIGIN` 留空零反射默认、第 23 项 `OFFICIAL_EXTENSIONS` `portal` 声明与第 5 项 VBen 共享资产 `vben-markdown-sanitize`、`deploy/compose/` 留存放宽至 `keepServer && (keepAdminWeb || keepAdminWebVben || keepPortalWeb)` 及纯后端+门户自动去 Profile、`adapters/portal-web.mjs`、`.react-router`/`build` 跳过与 `PORTAL_WEB_ANCHORS`、`--verify` 门户四合一、7 仓单仓分发及 `REAL-EXT-51 ~ 54` 真实副本回归。
