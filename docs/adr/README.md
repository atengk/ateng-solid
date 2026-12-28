# 架构决策记录 (Architecture Decision Records - ADR)

本目录记录 `ateng-solid` 全端工作区级与跨端协同相关的架构决策（ADR）。各独立子工程内部的专有技术选型决策收敛于各自仓库的 `docs/adr/`。

## 决策矩阵总览 (Decision Matrix)

| 编号 | 决策标题 | 状态 | 核心收益与权衡 | 影响范围 | 详细文档 |
| :---: | :--- | :---: | :--- | :--- | :---: |
| **0001** | **Polyrepo 隔离、单向契约同步与渐进披露治理架构** | 🟢 Accepted | 兼顾多仓独立发版与单开子仓 AI 自洽；采用极简常驻 `AGENTS.md` + `docs/agents/` 按需渐进披露控预算，根仓持有公共规约真源并通过 `workspace.sh` 同步防漂移 | 全工作区 | [查看](./0001-polyrepo-workspace-and-contract-sync.md) |
| **0002** | **行级多租户 `tenant_id BIGINT` 与租户套餐边界模型** | 🟢 Accepted | 统一全库 `tenant_id` 为 `BIGINT`（默认 `0`、`tenant_code='000000'`），100% 契合 `ateng-boot` `DefaultTenantLineHandler` 防索引失效；纳入 `sys_tenant_package` 与超管受控切租户边界（`2026-11-27` 明确租户软删逻辑归档边界与跨租户引用过滤 `sys_tenant.deleted = 0` 不变量） | 跨端契约、后端、前端 | [查看](./0002-multi-tenant-bigint-and-package-model.md) |
| **0003** | **多租户默认关闭可开关策略、权限隔离边界与安全初始化协议** | 🟢 Accepted | 确立多租户默认关闭可开关（零重构保留 `tenant_id`）、4 张关联表携带 `tenant_id`、平台/租户分层、超管启动引导器动态初始化及 Excel 原子批注回写协议 | 跨端契约、后端、前端 | [查看](./0003-tenant-toggle-auth-boundary-and-seed-strategy.md) |
| **0004** | **“独立通用底座 + 零补丁上层框架”双生演进模型与双阶门禁** | 🟢 Accepted | 确立底座通用独立性与上层零补丁原则；`2026-11-26` 修订为 `dev` 放行本地 `-SNAPSHOT`/`yalc` 协同并可按特性关单，`main`/Release 阶段强锁正式版与四项双轴验收 | 全工作区 | [查看](./0004-foundation-driven-framework-coevolution.md) |
| **0005** | **“最小稳定内核 + 双层可插拔扩展”框架扩展模型** | 🟢 Accepted | 确立前后端装配期插拔机制（Spring AutoConfiguration + 轻量 SPI + 独立 Flyway；前端 `src/modules/ext-<id>/` 自发现）、内核/扩展边界与 1:1 子表防侵入原则；`2026-12-02` 修订升级为“装配期物理裁剪 + 运行期 `enabled=false` Opt-in”双层可选全链路规范（`GET /admin/auth/login-config` + `SolidExtensionDescriptor` 跨壳并集 + `50000~89999` 种子与空目录剪枝 + `110000~199999` 码段与 Cloud 归口三壳 + 双轨前端 4 处插槽（含 Wave 2 `login-tab`） + `extensions-manifest.mjs`） | 全工作区、后端（含 `cloud`）、双前端、`scripts/customize` | [查看](./0005-kernel-plus-pluggable-extensions.md) |
| **0006** | **首期最小技术栈裁剪与后端对象映射策略** | 🟢 Accepted | 首期裁剪 `observability`/`@atengk/monitor` 等辅助包保持极简内核（`2026-11-28` 演进注记：后端仅在 `bootstrap` 引入 `ateng-boot-observability`，业务核保持零观测依赖）；对比 `BeanUtil`、`MapStruct` 与 `MapStruct-Plus`，确立首期 `BeanUtil` + 显式映射及二期演进阈值 | 全工作区、后端、前端 | [查看](./0006-stage1-minimal-stack-and-object-mapping.md) |
| **0007** | **API 列表动态脱敏与编辑详情真明文边界契约** | 🟢 Accepted | 明确列表/树节点经 `@FieldSensitive` 服务端出界脱敏、Excel 经 `@ExcelSensitive` 脱敏，而编辑详情（`UserDetailVO`/`DeptVO`/`PersonalProfileVO`）保持内存真明文，同步纠偏 `@FieldSensitive` 真名 | 跨端契约、后端、前端 | [查看](./0007-api-list-masking-and-detail-plaintext-contract.md) |
| **0008** | **脚手架脱壳定制双轨模型、架构形态裁剪与 AI Agent 二开交接治理** | 🟢 Accepted | 拆分“项目身份”与“实例品牌”，确立品牌单一真源 + 零依赖内置脱壳引擎（`full`/`brand` 双档、`polyrepo`/`monorepo`/`single` 三拓扑、Detach-first 稳定边界）及 AI 治理文档上游态➔二开态自动切换；`2026-12-02` 增量补齐 `serverMode × adminWebVariant` 架构形态裁剪、纯 Cloud `<slug>-core-tests` 瘦身、VBen 生态版脱壳、容器基础镜像只读保护，以及 `SCHEMA_VERSION = '1.2'` `extensions-manifest.mjs` 声明式扩展裁剪与底座快照防误杀守卫；`2026-12-12` 升级 `SHARED_FOUNDATION_ASSETS` 共享底座引用计数裁剪模型防单裁误杀；`2026-12-25` 升级至 `SCHEMA_VERSION = '1.3'`，纳入 `mpVariant` / `single-mp`、`adapters/mp.mjs` 零凭据与单裁 `mall`、隐式旧清单兼容收敛及 `MP_ANCHORS`/`solid-mp` 守卫 | 全工作区、后端（含 `cloud`）、双前端、`ateng-solid-mp`、`deploy/`、`e2e/` | [查看](./0008-scaffold-customization-and-agent-handoff.md) |
| **0009** | **全端统一低冲突三层偏移端口段规范 (`28xxx / 29xxx / 30xxx`)** | 🟢 Accepted | 收敛全端至 `10000~31999` 安全号段（前端 `28000`、后端业务 `28100~28102`、`prod` 管理 `+1000`、Dubbo `+2000`），保持单体/网关对称入口、收口 `SOLID_SERVER_PORT` 并规避高频口与 OS 动态池 | 全工作区、后端（含 `ADR-0007/0008` 演进）、前端 | [查看](./0009-unified-low-conflict-port-scheme.md) |
| **0010** | **双轨平行管理端架构与 VBen 生态版 (`ateng-solid-admin-web-vben`) 演进决策** | 🟢 Accepted | 确立自研与 VBen 双官方管理端长期并存与零前端源码共享；VBen 版采用 `vue-vben-admin@a15f3bcb`（`web-antdv-next` ➔ `apps/web-solid` 精简 Monorepo），显式豁免 `ADR-0004` `ateng-ui` 门禁、零侵入适配 `/admin/**` 并分配 `28001` 端口 | 全工作区、前端双端、工作区脚本 | [查看](./0010-dual-admin-web-vben-architecture.md) |
| **0011** | **根工作区独立双驱动 E2E 结合测试架构** | 🟢 Accepted | 确立根仓 `e2e/` 黑盒双驱动测试上下文（Playwright TS + DB/Redis 探针），在不共享子仓源码前提下协同校验双前端、单体/微服务双态与多租户开关，并补齐 `bootstrap` 验证码环境变量开关；`2026-12-25` 增补 `ateng-solid-mp` 手机视口 `390×844` 全端协同验证、本地回环离线协议替身及非 `prod` 秒级超时覆写（`prod` 物理熔断、严守只读 DB 探针） | 全工作区、`e2e/`、工作区脚本、前后端契约验收、`ateng-solid-mp` | [查看](./0011-workspace-dual-driven-e2e-testing.md) |
| **0012** | **跨三仓极简容器交付与双仓镜像发版规范** | 🟢 Accepted | 确立三仓统一 `deploy/{docker,compose}/` 根目录零文件布局、复用自建基础运行镜像、后端四壳参数化单 Dockerfile 与双态 Compose 分离、前端 `API_UPSTREAM` 模板反代、GHCR + 阿里云 ACR 两级坐标同步，以及根仓全栈聚合部署与发版后 SSH 自动更新闭环 | 根工作区、`ateng-solid-server`、`ateng-solid-admin-web`、`ateng-solid-admin-web-vben` | [查看](./0012-container-delivery-and-dual-registry-release.md) |
| **0013** | **移动端小程序架构 (`ateng-solid-mp`)、C 端双层扩展分层与前端底座豁免决策** | 🟢 Accepted | 确立 `ateng-solid-mp` 走 C 端通用会员骨架 + 可裁剪精简精品商城路线，前端采用 `unibest`（Detach 仅留 `mp-weixin + h5`）+ `Wot UI v2` + `UnoCSS` 并显式豁免 `ADR-0004` 前端底座门禁，后端坚守 `ateng-boot-wechat-mp` 下沉、同仓拆分 `ext-member`（`127xxx`/`66xxx`）+ `ext-mall`（`128xxx`/`67xxx`）归口 Cloud 三壳、分配 `28002` H5 端口接入 `e2e/` 并与 `ateng-solid-app` 保持双仓分离（`Spec 11A ~ 11D` 已完成工程交付与全仓文档收口，上游底座正式发版锁版独立交接） | 全工作区、`ateng-solid-mp`、`ateng-solid-server`、双管理端、`e2e/` | [查看](./0013-mobile-mini-program-and-c-end-extension-architecture.md) |
| **0014** | **跨平台原生 App 架构 (`ateng-solid-app`)、Flutter 双原生选型与最小后端增量决策** | 🟢 Accepted | 确立 `ateng-solid-app` 为纯 C 端 Flutter（`>=3.47` / Dart `^3.13`）Android + iOS 双原生独立子仓，零 `build_runner` + 四层无环 DAG + 双层本地化并显式豁免 `ADR-0004` 前端底座门禁；一次性闭环 25 路由页、5 项双商店合规、三态版本更新与生物识别锁；后端最小增量归口既有 `ext-member`/`ext-mall`/`ext-pay` 与 Cloud 三壳、提报 `ateng-boot` `B92`/`B93`（`ateng-cloud`/`ateng-ui` 零改），不占 `28003` 端口、不发生产容器镜像，确立双速 CI、三层跨仓测试与脱壳 `SCHEMA_VERSION = '1.4'` 纳管边界 | 全工作区、`ateng-solid-app`、`ateng-solid-server`、双管理端、`e2e/`、`scripts/customize` | [查看](./0014-cross-platform-native-app-architecture.md) |

---

## 编写与防膨胀准则 (ADR Governance)

1. 仅当发生跨端协议重大调整、新增端仓库或变更工作区协同拓扑时新建全局 ADR（四位编号递增）。
2. 仅涉及后端内部或前端内部的实现型决策，一律写入对应子仓库 `docs/adr/`，不在根仓堆砌细节。
3. 优化既有决策时优先在原 ADR 中增量修订，并同步更新本索引表与 [`CONTEXT-MAP.md`](../../CONTEXT-MAP.md)。
