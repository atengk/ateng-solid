# Context Map: ateng-solid

**ateng-solid** 是兼具“**底座实战试金石**”与“**可直接二开的企业级开源上层框架**”双定位的多端聚合工作区（Polyrepo Workspace），由根仓库统筹跨端通信契约与系统级蓝图，各端作为独立 Git 仓库并行演进并保持运行时解耦。

---

## Contexts (工作区与子工程边界)

- **[Root 根工作区](./AGENTS.md)**（`ateng-solid`）：
  聚合工作区总控中心。维护全端跨端契约唯一真源（[`docs/agents/contracts.md`](./docs/agents/contracts.md)）、底层零补丁与跨仓联调 SOP（[`docs/agents/foundation-first-gate.md`](./docs/agents/foundation-first-gate.md)）、编码与注释规范（[`docs/agents/coding-standards.md`](./docs/agents/coding-standards.md)）、文档 1:1 保真规范（[`docs/agents/documentation-specification.md`](./docs/agents/documentation-specification.md)）、系统级 ADR（[`docs/adr/`](./docs/adr/README.md)，含 [`ADR-0012`](./docs/adr/0012-container-delivery-and-dual-registry-release.md)）、全端架构蓝图与底层待增强清单（[`docs/specs/`](./docs/specs/README.md)）、全栈容器聚合编排 [`deploy/compose/`](./deploy/compose/compose.yaml) / [`deploy.sh`](./deploy/compose/deploy.sh) 及统一运维/全栈运行脚本 [`scripts/workspace.sh`](./scripts/workspace.sh) / [`scripts/solid.sh`](./scripts/solid.sh)。
- **[Server 后端核心服务](./ateng-solid-server/CONTEXT-MAP.md)**（`atengk/ateng-solid-server`，单体与微服务双态同源并存）：
  Spring Boot + `ateng-boot` / `ateng-cloud` **同源双装配**后端工程（实际基线见 [pom.xml](./ateng-solid-server/pom.xml)）：由 `common`、`system-api`、`security`（共享安全护栏）、`system`、`auth` 共享核同时装配 `bootstrap` 单体壳与 `ateng-solid-cloud/{gateway,auth,system}` 微服务启动壳群（`gateway+nacos+dubbo` 极简三件套，锁定 `register-mode: interface` 多协议注册隔离），通过 22 条共享核守卫 + 3 套 Cloud 壳 ArchUnit 守卫保护，对外统一暴露对称 `/admin/**` 契约。
- **[Admin Web PC 管理后台](./ateng-solid-admin-web/CONTEXT.md)**（`atengk/ateng-solid-admin-web`，自研极简版）：
  Vue 3 + Vite + TypeScript Strict + `@atengk/core`/`@atengk/vue`/`@atengk/element-plus` + TailwindCSS（禁用 Preflight）单页后台应用（默认端口 `28000`），手写强类型 `src/api/*` 契约层直接对齐后端，承担 `ateng-ui` 底座实战试金石定位。
- **Admin Web VBen 生态版管理后台**（`atengk/ateng-solid-admin-web-vben`，默认端口 `28001`，见 [`门面文档`](./ateng-solid-admin-web-vben/README.md) · [`架构蓝图`](./docs/specs/admin-web-vben-blueprint.md) · [`ADR-0010`](./docs/adr/0010-dual-admin-web-vben-architecture.md)）：
  完整落地认证安全、跨租户观察态（含 `100002` 无登出自动恢复）、双向菜单图标兼容、VxeTable + VbenForm 适配与 12 项系统管理模块，并与自研 `admin-web` 长期平等并存。基于 `Vue Vben Admin v5` + `antdv-next` 精简内部 Monorepo（`apps/web-solid`），彻底脱离 `@atengk/*` 并显式豁免 `ateng-ui` 试金石与 `yalc` 门禁，通过纯前端薄适配层零侵入消费后端 `/admin/**` 契约，两套管理端之间零前端源码共享。
- **[E2E 全栈双驱动结合测试](./e2e/README.md)**（`e2e/`，领域词汇表见 [`CONTEXT.md`](./e2e/CONTEXT.md)，架构决策见 [`ADR-0011`](./docs/adr/0011-workspace-dual-driven-e2e-testing.md)）：
  作为纯外部消费端串联浏览器 UI（双 PC 管理端与 `390×844` 手机视口 `ateng-solid-mp` H5）、`/admin/**` 与 `/app/**` / `/open/**` 接口直调、本地回环离线协议替身以及只读数据库/缓存/异步审计核验探针（全量 **27 档 `--suite`**、**31 个离线单测** / **39 个 E2E 套件**），协同验证单体与 Cloud 微服务三壳双态（含网关等效、`SA-SAME-TOKEN` 零信任、Dubbo 跨壳审计与网关态多租户透传）、自研与 VBen 双管理端、多租户/验证码开关双态以及全部 20 项官方扩展双态（含 `ext-file`/`ext-notice`/`ext-openapi`/`ext-auth-otp`/`ext-auth-social`（含本地 RS256 OIDC Mock IdP）/ `ext-auth-mfa`（纯 Node RFC 6238 无后门动态计算 + `ALL_USERS` 跨切片隔离）/ `ext-open-platform`（含本地可控 Webhook Mock Receiver）/ `ext-screen` / `ext-message`（含本地独立群机器人 Mock Receiver） / `ext-task-center` / `ext-audit-diff` / `ext-sso-server` / `ext-workflow` / `ext-pay`（离线零真实密钥五场景、三源对账与网关零篡改透传） / `ext-document`（离线可控 Mock Gotenberg、双域印章隐私隔离、固定六步 PDF 治理与双端预览） / `ext-i18n`（离线零外网双态双端闭环） / `ext-ai`（离线可控多协议 OpenAI/DashScope Mock、双模有界 RAG 与 8 事件命名 SSE） / `ext-job-local` / `ext-member`（离线微信协议替身 `wechat-mp-mock-server.ts` + `390×844` 手机视口全端协同） / `ext-mall`（双态交易、`25s` 惰性+扫表超时关单与整单售后闭环）、聚合 `--suite mp`，以及零模拟器/零 `28002` H5 依赖的原生 App 双标签套件 `ext-member-app.spec.ts` / `ext-mall-app.spec.ts`（聚合离线社交替身 `native-app-social-mock-server.ts` 与聚合 `--suite app`））及 `ext=off` 纯内核零回归；不向任何业务子仓引入共享前端或后端源码依赖。
- **[MP 移动端小程序与 H5 消费端](./ateng-solid-mp/CONTEXT.md)**（`atengk/ateng-solid-mp`，默认 H5 端口 `28002`，见 [`门面文档`](./ateng-solid-mp/README.md) · [`ADR-0001`](./ateng-solid-mp/docs/adr/0001-custom-tabbar-and-thin-native-transport.md) · [`Spec 11C`](./docs/specs/phase3-spec11c-mp.md) · [`Spec 11D`](./docs/specs/phase3-spec11d-e2e-and-customize.md) · [`ADR-0013`](./docs/adr/0013-mobile-mini-program-and-c-end-extension-architecture.md)）：
  面向 C 端消费者的官方移动端小程序仓（微信小程序一等公民 + H5 预览与 `e2e/` 闭环载体，不触碰 `APP-PLUS`），采用 `skiyee/unibest@base`（Detach 裁剪）+ `Wot UI v2`（`@wot-ui/ui`）+ `UnoCSS` + `Pinia` + 原生 `uni.request` 极薄传输层 + 自定义 `wd-tabbar`（支持 `mallEnabled` 4/2 Tab 动态收敛与单活会话切店清态），显式豁免 `ateng-ui` 与 `yalc` 门禁；独占消费后端 `/app/**`（`loginType = "app"`、`satoken-app`）与无感多租户解析，后端在 `ateng-solid-server` 同仓以双层可插拔扩展承载并归口 Cloud 三壳——`ext-member`（`Spec 11A` 已完成交付）+ `ext-mall`（`Spec 11B` 已完成交付）；[`Spec 11C`](./docs/specs/phase3-spec11c-mp.md)（全站 19 页、40 项 `/app/**` 契约、`EXT:MALL` 7 处围栏、`< 1.8MB` 主包体积守卫、子仓 `ADR-0001`）与 [`Spec 11D`](./docs/specs/phase3-spec11d-e2e-and-customize.md)（4 项源头收口含 `SolidBrandMark` 三态无图降级与 10 组单测拆分、双态 H5 全端协同自动化 E2E 套件、脱壳 `SCHEMA_VERSION = '1.3'` 与 `adapters/mp.mjs` 单仓分发及全仓 1:1 文档同步）均已完成工程交付收口；微信开发者工具真机验证见 `Spec 11D` 第 6 章人工签收清单，上游底座 `B90`/`B91`/`C26` 正式发版与 `main` 锁版独立推进。
- **[APP 跨平台原生移动消费端](./ateng-solid-app/CONTEXT.md)**（`atengk/ateng-solid-app`，见 [`门面文档`](./ateng-solid-app/README.md) · [`部署与上架手册`](./ateng-solid-app/docs/deployment.md) · [`ADR-0001`](./ateng-solid-app/docs/adr/0001-privacy-gate-runtime-and-static-shell-architecture.md) · [`第四阶段架构蓝图`](./docs/specs/phase4-app-blueprint.md) · [`Spec 12B`](./docs/specs/phase4-spec12b-app-member-skeleton.md) · [`Spec 12C`](./docs/specs/phase4-spec12c-app-mall-and-pay.md) · [`Spec 12D`](./docs/specs/phase4-spec12d-e2e-and-customize.md) · [`ADR-0014`](./docs/adr/0014-cross-platform-native-app-architecture.md)）：
  面向 C 端消费者的官方跨平台原生 App 独立仓（Flutter Android + iOS 双原生端一等公民，不启用 Flutter Web / Desktop / 鸿蒙，不占 `28003` 端口；依赖版本真源见 [pubspec.yaml](./ateng-solid-app/pubspec.yaml)），采用零代码生成纯手写现代 Dart 栈，显式豁免 `ateng-ui` 与 `yalc` 门禁；独占复用 `/app/**`（`satoken-app` + 无冲突头 `X-Client-App-Id` / `X-Client-Channel`）。[`Spec 12A`](./docs/specs/phase4-spec12a-backend-and-admin-sync.md) ~ [`Spec 12D`](./docs/specs/phase4-spec12d-e2e-and-customize.md) 已完成全量工程交付与 1:1 文档收口（25 条标准路由、46 项 `/app/**` 契约、4 级全局覆层、双渠道原生支付与 `EXT:MALL` 无残留双态裁剪、`--suite app` 协议双态闭环、脱壳 `SCHEMA_VERSION = '1.4'` 与 `adapters/app.mjs` 单仓分发、`docs/deployment.md` 双端上架部署手册）；真机签名与双应用商店上架见人工签收清单，上游底座 `B90~B93`/`C26` 正式发版与 `main` 锁版独立推进。
- **[DESKTOP 跨平台桌面效率工作台](./ateng-solid-desktop/CONTEXT.md)**（`atengk/ateng-solid-desktop`，默认开发端口 `28003`，见 [`门面文档`](./ateng-solid-desktop/README.md) · [`ADR-0001`](./ateng-solid-desktop/docs/adr/0001-rust-managed-gateway-scoped-vault-and-multi-window-runtime.md) · [`ADR-0002`](./ateng-solid-desktop/docs/adr/0002-zero-coupling-extension-runtime-and-native-spooler-printing.md) · [`第五阶段架构蓝图`](./docs/specs/phase5-desktop-blueprint.md) · [`Spec 13B`](./docs/specs/phase5-spec13b-ext-desktop-and-ext-workspace.md) · [`Spec 13C`](./docs/specs/phase5-spec13c-desktop-repo-and-core-shell.md) · [`Spec 13D`](./docs/specs/phase5-spec13d-desktop-extensions-and-native-print.md) · [`高保真原型`](./docs/prototypes/phase5-desktop/README.md) · [`ADR-0015`](./docs/adr/0015-cross-platform-desktop-and-companion-architecture.md)）：
  面向企业内部员工（`sys_user`）的官方 B 端跨平台原生桌面效率工作台（Windows + macOS 双一等公民，Linux 源码兼容与 CI 可构建；开发端口 `28003`，生产走 Rust 托管 HTTP 网关绕开 CORS 且凭据零入 WebView），采用 **Tauri v2（Rust 原生壳）+ React 19 + `shadcn/ui` v4（唯一锁定 `@base-ui/react`，零 `radix-ui`）+ TailwindCSS v4**，成为全工作区首个官方 React 端并显式豁免 `ateng-ui` 与 `yalc` 门禁；复用 `/admin/**` + `satoken-admin`（借 `X-Client-Device=DESKTOP` + `X-Device-Id` 隔离 `7d/24h` 长会话，排除 `ext-ai` 与全量后台 CRUD）。[`Spec 13A`](./docs/specs/phase5-spec13a-kernel-and-extensions-sync.md) ~ [`Spec 13D`](./docs/specs/phase5-spec13d-desktop-extensions-and-native-print.md) 均已完成工程交付与 1:1 文档收口（纯内核 6 项常驻底盘 + 7 项零横向耦合扩展切片全量装配 + 零外挂本机原生 PDF 直打 + 临时副本双态真裁剪守卫），待按 `Spec 13E` 收口工作区脚本、E2E 与脱壳 `SCHEMA_VERSION = '1.5'`。
- **远期多端扩展工程（规划中）**：
  `ateng-solid-portal-web`（门户官网，预留 `28004 ~ 28099` 端口段与 `/portal/**` 独立前缀），前端各端之间零代码共享。

---

## Relationships (协同与依赖拓扑)

```mermaid
flowchart LR
    subgraph Root["ateng-solid (根工作区真源)"]
        CONTRACTS["docs/agents/<br/>contracts + gate + coding + docs"]
        SPECS["docs/specs/ & docs/adr/<br/>蓝图 / 待增强清单 / 决策"]
        SCRIPT["scripts/workspace.sh + solid.sh<br/>多仓初始化 · 规约同步 · 全栈编排"]
    end

    subgraph Foundation["基础设施底座 (上游硬门禁纳管)"]
        BOOT["ateng-boot (Spring Boot 3.3)<br/>(版本号真源见各子仓 pom.xml)"]
        CLOUD["ateng-cloud (gateway + nacos + dubbo)<br/>(版本号真源见 server pom.xml)"]
        UI["ateng-ui (@atengk/core, vue, element-plus)<br/>(版本号真源见 admin-web package.json)"]
    end

    subgraph Repos["独立业务子仓"]
        SERVER["ateng-solid-server<br/>同源双装配（单体 + Cloud 三壳并存）"]
        ADMIN["ateng-solid-admin-web<br/>自研 Vue 3 + ateng-ui (28000)"]
        ADMIN_VBEN["ateng-solid-admin-web-vben<br/>VBen v5 + antdv-next (28001)"]
        MP["ateng-solid-mp<br/>UniApp + Wot UI v2 (28002)"]
        APP["ateng-solid-app<br/>Flutter Android + iOS"]
        DESKTOP["ateng-solid-desktop<br/>Tauri v2 + React 19 (28003)"]
    end

    SCRIPT -->|单向同步并校验| SERVER
    SCRIPT -->|单向同步并校验| ADMIN
    SCRIPT -->|单向同步并校验| ADMIN_VBEN
    SCRIPT -->|单向同步并校验| MP
    SCRIPT -->|单向同步并校验| APP
    SCRIPT -->|单向同步并校验| DESKTOP
    BOOT -->|BOM 按需引入| SERVER
    CLOUD -->|Spec 5 微服务三壳按需装配| SERVER
    UI -->|npm 依赖| ADMIN
    ADMIN -->|"/admin/** (satoken-admin, X-Tenant-Id)"| SERVER
    ADMIN_VBEN -->|"/admin/** (satoken-admin, X-Tenant-Id)"| SERVER
    DESKTOP -->|"/admin/** (satoken-admin, X-Client-Device=DESKTOP)"| SERVER
    MP -->|"/app/** (satoken-app, X-Tenant-Id)"| SERVER
    APP -->|"/app/** (satoken-app, X-Client-App-Id)"| SERVER
```

### 核心约束律
1. **单向规约真源律**：`contracts.md`、`foundation-first-gate.md`、`coding-standards.md` 与 `documentation-specification.md` 只允许在根仓库修订，由 `workspace.sh sync-rules` 单向分发，根仓 CI 与 `workspace.sh check-rules` 负责阻止子仓漂移。
2. **底层零补丁与双阶门禁律（`dev` 协同 · `main` 锁版）**：发现 `ateng-boot`、`ateng-cloud`、`ateng-ui` 缺失能力或缺陷时，严禁在上层编写临时补丁，严禁在底座写死本项目约定；默认先向底座提通用 Issue 并登记增强清单，**未经用户明确确认严禁直接修改外部底座仓库源码**（仅获确认后方可在底座本地改造联调）。本地刷新 `-SNAPSHOT` / `yalc` 后可在 `dev` 继续编码、测试、提交并关闭功能/缺陷 Issue，合入 `main` 与发版前必须完成底座正式发布与四项双轴验收并锁回正式版本。**平行豁免界限（[`ADR-0010`](./docs/adr/0010-dual-admin-web-vben-architecture.md) · [`ADR-0013`](./docs/adr/0013-mobile-mini-program-and-c-end-extension-architecture.md) · [`ADR-0014`](./docs/adr/0014-cross-platform-native-app-architecture.md) · [`ADR-0015`](./docs/adr/0015-cross-platform-desktop-and-companion-architecture.md)）**：`ateng-solid-admin-web-vben`（纯 VBen 生态平行管理端）、已落地的 `ateng-solid-mp`（UniApp 非 DOM 小程序端）、已落地的 `ateng-solid-app`（Flutter 双原生 App 端）与已落地的 `ateng-solid-desktop`（Tauri v2 + React 19 桌面效率工作台）均不引入 `@atengk/*`，显式豁免前端 `ateng-ui` 试金石与 `yalc` 门禁，但仍严格受跨端契约、工作区编码/文档规范约束；后端 `ateng-solid-server`（含微信小程序协议向 `ateng-boot-wechat-mp` 下沉、多端支付与原生社交/Apple 协议向 `ateng-boot-{pay,social}` 下沉、以及桌面端通用 CORS/多设备增强向 `ateng-boot-{web,satoken}` 与 `ateng-cloud-gateway` 下沉）与自研 `ateng-solid-admin-web` 的底层零补丁及双阶锁版门禁 100% 保持不变。
3. **三层二开扩展界限律**：纯技术基础设施沉底座；通用管理域内核留 `ateng-solid`；具体行业二开业务（`biz-*`）按独立域扩展挂载，不篡改或侵入框架内核（`auth`/`system`）。
4. **终端物理隔离律**：每个前端仓库只消费对应前缀的后端端点与独立 `loginType` 会话体系（自研与 VBen 双轨管理端共同对齐独占 `/admin/**` + `satoken-admin` 契约，分别占用 `28000` 与 `28001` 端口支持并行联调），后端无论是单体还是经过 `ateng-cloud-gateway`，前端仅需消费同一份 `/admin/**` 契约。
5. **无共享前端包律**：不同终端仓库之间（包括 `admin-web` 与 `admin-web-vben` 双轨管理端之间）不抽取私有共享 UI/业务源码包，通用能力一律下沉至 `ateng-ui`（仅服务 `ateng-ui` 路线）或由各仓消费统一后端 API 契约。
6. **租户软删除逻辑隔离归档边界**：SaaS 多租户删除仅对租户主表（`sys_tenant`）执行逻辑删除，不在线上请求事务内级联软删子表业务/组织记录，以此避免长事务锁表并维持审计流水（`sys_oper_log`、`sys_login_log`）关联溯源；运行时由缓存驱逐、会话强退、租户可用性守卫、`RbacPrivilegeGuard` 及跨表 SQL 联合校验 `sys_tenant.deleted = 0` 与超管 `100002` 自动回退共同封闭访问路径，冷数据回收交由离线 DBA 按 `tenant_id` 分片归档/清理（详见 [`03-tenant-and-package.md`](./docs/specs/prd/03-tenant-and-package.md)）。
7. **脚手架脱壳边界、架构形态裁剪与 AI 治理双态切换律**：二开定制严格区分静态“项目身份”与运行态“实例品牌”，所有档位下均严守上游底座（`ateng-boot`、`ateng-cloud`、`ateng-ui`、VBen `packages/*`/`internal/*`/`@vben/*`、小程序 `@wot-ui/ui`/`@dcloudio/uni-app`/`NOTICE`、原生 App Flutter 核心栈 `APP_ANCHORS` 及 `LICENSE`）、容器通用基础运行镜像（`openjdk21-jre`/`nginx-unprivileged`）零篡改边界与系统表 `sys_*` / CSS 变量 `--solid-*`/`--solid-mp-*` 前缀稳定边界；现行 `SCHEMA_VERSION = '1.4'` 支持按 `serverMode`（`monolith`/`cloud`/`both`/`none`）× `adminWebVariant`（`admin-web`/`admin-web-vben`/`both`/`none`）× `mpVariant`（`mp`/`none`，含 `single-mp` 与隐式旧清单兼容收敛）× `appVariant`（`app`/`none`，含 `single-app` 正交探测、三域 ID 交集派生与双端独立覆写、无 `javaPackage` 必填 `--app-id`、`APP_AUTO_PRUNED_WITHOUT_MEMBER` 兼容收敛）× `extensions`（**22 项官方扩展**（含 `desktop`/`workspace` 前瞻登记） + **4 项 `SHARED_FOUNDATION_ASSETS` 共享底座引用计数**）执行**架构形态与扩展无残留裁剪**（`guards.mjs` 守卫 `MP_ANCHORS`/`APP_ANCHORS`、`pubspec.yaml path: ../` 拦截及 `solid-mp`/`ateng_solid_app`/`solid[-_]app`/`atengsolid` 残留，根仓 `deploy/compose/` 仅在后端与 PC 管理端同时保留时留存、`e2e/` 在 `full` 模式默认清理）；执行一次性脱壳（Detach-first）时同步将全仓 AI 上下文与治理规则从“上游框架维护态”切换为“下游二开业务态”，彻底摘除底座跨仓联调硬门禁与公开上游仓库坐标，防止二开 AI Agent 被上游规则毒化（详见 [`ADR-0008`](./docs/adr/0008-scaffold-customization-and-agent-handoff.md) 与 [`脚手架脱壳定制规格`](./docs/specs/scaffold-customization-spec.md)）。

---

## Architectural Decisions

跨端及工作区级架构决策索引维护于 **[架构决策记录看板 (docs/adr/README.md)](./docs/adr/README.md)**。
