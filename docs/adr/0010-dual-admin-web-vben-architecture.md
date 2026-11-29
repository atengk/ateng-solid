# ADR-0010: 双轨平行管理端架构与 VBen 生态版 (`ateng-solid-admin-web-vben`) 演进决策

- **状态**：`Accepted`
- **日期**：`2026-11-29`
- **作者**：`Ateng`
- **关联模块**：`ateng-solid` 根工作区、`ateng-solid-admin-web-vben`（规划新建）、[`ateng-solid-admin-web`](../../ateng-solid-admin-web/CONTEXT.md)、[`ateng-solid-server`](../../ateng-solid-server/CONTEXT-MAP.md)（[`ADR-0001`](./0001-polyrepo-workspace-and-contract-sync.md) · [`ADR-0004`](./0004-foundation-driven-framework-coevolution.md) · [`ADR-0008`](./0008-scaffold-customization-and-agent-handoff.md) · [`ADR-0009`](./0009-unified-low-conflict-port-scheme.md) · [`admin-web-vben-blueprint.md`](../specs/admin-web-vben-blueprint.md) · [`admin-web-vben-spec.md`](../specs/admin-web-vben-spec.md)）

---

## 1. 背景与决策驱动

当前首期落地的 [`ateng-solid-admin-web`](../../ateng-solid-admin-web/CONTEXT.md) 采用“轻量自研壳 + `@atengk/{core,vue,element-plus}`（`ateng-ui`）+ TailwindCSS v4（无 Preflight）”路线，在保持极简内核与反哺锤炼 `ateng-ui` 底座方面达到预期目标。但在面向更广泛二开群体落地时，部分团队有强烈的成熟开源管理台生态诉求——开箱即用的多布局模式、丰富外观偏好抽屉、企业级 `VxeTable` 生态、Schema 表单编排与国际化骨架，从而与定位“轻量自研 + 底座试金石”的现有管理端形成两条并行的业务诉求：

1. **不能在单个前端仓内混搭两套架构**：在 `ateng-solid-admin-web` 内同时挂载自研壳与 `Vue Vben Admin` 会造成请求层、权限守卫、布局状态机与样式系统互相污染。
2. **避免与既有底座零补丁约束隐式冲突**：[`ADR-0004`](./0004-foundation-driven-framework-coevolution.md) 要求上层工程作为通用底座（`ateng-boot` / `ateng-cloud` / `ateng-ui`）的实战试金石且禁止上层补丁；引入完全基于 `Vue Vben Admin` 生态的新管理端，必须明确划定其与 `ateng-ui` 底座门禁的适用边界，防止后续维护与 AI 协作发生规则误判。
3. **经典 `ant-design-vue` 维护停滞与 VBen v5 选型窗口**：原 `vueComponent/ant-design-vue` v4 更新长期放缓，社区已演进出对齐 Ant Design v6 规范的现代继任者 `antdv-next`，且 `vbenjs/vue-vben-admin` v5 已原生内置并持续维护 `apps/web-antdv-next`；同时需要锁定清晰的上游基线、裁剪模式、跨端契约兼容边界与低冲突开发端口，确保双管理端长期并存且互不干扰。

---

## 2. 核心决策（六大架构支柱）

### 2.1 双轨平行管理端定位与零前端源码共享

- 将规划建设的 `ateng-solid-admin-web-vben` 确立为与 [`ateng-solid-admin-web`](../../ateng-solid-admin-web/CONTEXT.md) **长期平等并存、定位互补的官方平行管理端**，供二开团队按偏好二选一：
  - **自研版（`ateng-solid-admin-web`）**：定位“轻量极简自研 + `ateng-ui` 底座试金石”，基于 Element Plus 与 `@atengk/*`。
  - **VBen 生态版（`ateng-solid-admin-web-vben`）**：定位“VBen v5 生态开箱即用 + 丰富多布局与主题偏好”，基于 `Vue Vben Admin v5` 与 `antdv-next`。
- **零共享前端源码**：延续 [`CONTEXT-MAP.md`](../../CONTEXT-MAP.md) 约束律，两个管理端之间**不抽取私有共享前端源码包**，统一以根仓 [`contracts.md`](../agents/contracts.md) 及后端 `/admin/**` HTTP 契约作为唯一交汇真源。

### 2.2 纯 VBen 原生技术栈与 `ADR-0004` 前端底座豁免

- `ateng-solid-admin-web-vben` **彻底脱离 `@atengk/core`、`@atengk/vue`、`@atengk/element-plus`**，全面使用 VBen 原生包（`@vben/request`、`@vben/access`、`@vben/layouts`、`@vben/stores`、`@vben/preferences`、`@vben/common-ui`、`@vben/plugins/vxe-table` 等）及 `antdv-next`。
- **显式豁免边界**：在 [`ADR-0004`](./0004-foundation-driven-framework-coevolution.md) 与 [`CONTEXT-MAP.md`](../../CONTEXT-MAP.md) 中显式声明 `ateng-solid-admin-web-vben` **豁免 `ateng-ui` 试金石与 `yalc` 门禁**；但其仍必须严格遵守跨端契约（[`contracts.md`](../agents/contracts.md)）、编码与注释规范（[`coding-standards.md`](../agents/coding-standards.md)）及 1:1 文档保真规范（[`documentation-specification.md`](../agents/documentation-specification.md)）。既有 `ateng-solid-admin-web` 与后端 `ateng-solid-server` 的底座双阶门禁 100% 维持不变。

### 2.3 上游基线锁定、UI 选型与精简内部 Monorepo

- **上游基线锁定**：锁定 `vbenjs/vue-vben-admin` 仓库 **`main@a15f3bcb`**（`2026-11-29`，`5.8.0` 预备态）作为初始快照基线。该提交在 Linux 与 Windows 双平台 GitHub CI 全绿，原生对齐本工作区工具链（`pnpm >= 11.0.0`、`Node ^22.18 || ^24.12`），并已包含近半年面向 `web-antdv-next` 与核心包的大量稳定性修复（如 `#8205` 弹窗上传预览层级、`#8343` 命令式提示主题上下文、`#8417` 登出 `redirect` 嵌套、`#8459` `IconPicker` 单一 `v-model` 协议、`#8481` `oxlint`/`oxfmt` 工具链收口、`#8482` 全仓类型检查、`#8525` 应用级国际化向适配器透传）。
- **单一 UI 适配器**：选用 VBen 官方内置的 `apps/web-antdv-next`（基于活跃维护的 `antdv-next`，对齐 Ant Design v6 设计规范与 Design Tokens），与自研版 Element Plus 构成技术栈互补。
- **精简内部 Monorepo 形态**：
  - 删除冗余应用与演示目录：移除 `apps/{web-antd,web-ele,web-naive,web-tdesign,backend-mock}`、`playground`、`docs`。
  - 保留核心共享底座与工具链：`packages/*` 与 `internal/*` **原样保留 `@vben/*` / `@vben-core/*` 内部包名不做全局重命名**，避免破坏构建链路并保留日后按需手工移植上游修复的可比对性。
  - 唯一业务应用收口：将原 `apps/web-antdv-next` 规范化重命名为 **`apps/web-solid`**，根 `package.json` 暴露统一命令入口（`pnpm dev`、`pnpm build`、`pnpm preview`、`pnpm typecheck`、`pnpm lint`、`pnpm test`）。

### 2.4 独立 Polyrepo 子仓与 Detach 裁剪快照演进

- 新建独立 Git 仓库 `atengk/ateng-solid-admin-web-vben`（检出至根工作区同级目录 `ateng-solid-admin-web-vben/`，纳入根 `.gitignore` 解耦），延续 [`ADR-0001`](./0001-polyrepo-workspace-and-contract-sync.md) 的 `main`（只读发布）+ `dev`（日常开发）双分支与公共规约单向同步机制。
- 对 `vue-vben-admin` 采用 **Detach 裁剪快照策略**：根目录 `LICENSE` 对齐全工作区采用 Apache License 2.0，同步新增 `NOTICE` 完整保留上游 `Vue Vben Admin` MIT 许可原文与版权声明（`Copyright (c) 2020-present Vben`）及基线快照坐标；同时参照 `ateng-solid-admin-web` 对称建立 `CODE_OF_CONDUCT.md`、`CONTRIBUTING.md`、`SECURITY.md`、`CONTEXT.md`、`llms.txt`、`AGENTS.md`、`.githooks/*` 与 `.github/*`；不保留上游 Git 提交历史与远端 `merge` 兼容承诺，后续自主演进并按需手工移植上游核心修复。

### 2.5 `/admin/**` 契约零妥协与 VBen 原生优先适配层

- **后端契约零修改**：`ateng-solid-server` 既有 `/admin/**` 接口、错误码段、雪花字符串主键与多租户逻辑保持零改动；全部协议差异收敛于 `apps/web-solid` 薄适配层：
  - **HTTP 与鉴权头**：配置 `@vben/request` 的 `RequestClient` 注入裸 `satoken-admin`（不加 `Bearer ` 前缀）与 `X-Tenant-Id`；响应拦截器设置 `successCode: 200` 并抽取 `code`/`msg`/`traceId`；关闭 `enableRefreshToken`；新增 Blob 双态 JSON 异常嗅探；`importUsers` 显式配置 `timeout: 120_000`。
  - **超管全权限通配与防越权**：显式在前端权限判断桥接层兼容后端下发的 `*:*:*` 通配符与 `super_admin` 角色（弥补 VBen 默认仅做精确 `includes` 匹配的盲区），严禁以 `"admin"` 作为超管标识。
  - **多租户开关与跨租户观察态**：依据登录前置响应 `tenantEnabled` 显隐租户输入框、顶栏切换器与租户菜单；切租户严格执行 7 步强时序（更新工作租户 ➔ 清空字典缓存 ➔ 关除固定页签外页签 ➔ 重置动态路由 ➔ 重拉 `/admin/auth/info` 与 `/routes` ➔ 校验当前路由落点 ➔ 刷新显示名），顶部展示非侵入观察态提示条与一键切回 `"0"` 出口，遇 `100002` 自动回退 `"0"` 而不强退会话。
  - **表单/表格与主题国际化策略**：业务页面**优先采用 VBen 原生 `useVbenForm`、`useVbenVxeGrid`、`useVbenModal` / `useVbenDrawer`**（`proxyConfig.response` 全局映射 `records`/`total`，入参映射 `current`/`size`/`sorts`）；保留 VBen 原生偏好设置抽屉与 `vue-i18n`（默认 `zh-CN`），品牌单源收敛默认短名 `ateng-solid`、主标 [`ateng-solid-mark.svg`](../assets/brand/ateng-solid-mark.svg) 与主色 `#1d4ed8`，严格恪守“实例品牌静态归属、切租户不换标”。
  - **双向图标与字典标签兼容**：在共用同一数据库菜单种子数据（无前缀 Element Plus 图标名，如 `Setting`、`User`、`OfficeBuilding`）的前提下，建立前端双向图标解析器同时支持无前缀旧名与 Iconify `prefix:name` 格式，确保双管理端互不破坏彼此的菜单图标渲染；字典组件映射 `sys_dict_data.tag_type`（`primary`/`success`/`warning`/`danger`/`info`）至 `antdv-next` Tag 语义色。

### 2.6 独立端口 `28001`、工作区脚本集成、门禁与分期路线

- **端口分配**：依据 [`ADR-0009`](./0009-unified-low-conflict-port-scheme.md) 预留号段，为 `ateng-solid-admin-web-vben` 分配 **`28001`**（`dev` 与 `preview` 一致，Vite `/admin` 代理转发至 `http://127.0.0.1:28100`），实现与自研版 `admin-web:28000` 同机并行联调且无需调整后端 CORS。
- **脚本集成**：接入 `scripts/workspace.sh` 仓库矩阵与规则同步；`scripts/solid.sh` 新增 `admin-web-vben`（别名 `vben`）目标，`solid.sh start`（默认 `all`）维持启动 `server + admin-web` 以控内存与端口占用，通过 `--web vben` 或显式 `start admin-web-vben` 调度 VBen 版。
- **质量门禁与分期交付**：子仓自建 `AGENTS.md`、`CONTEXT.md`、`llms.txt` 与 GitHub CI，落实四合一检查（`pnpm typecheck && pnpm lint && pnpm test && pnpm build`），其中 Vitest 单测优先覆盖核心适配层与认证/多租户/路由状态机；分四阶段推进：**M0**（建仓裁剪与工作区接入）➔ **M1**（壳与认证/多租户/动态路由/工作台/个人中心闭环）➔ **M2**（12 个系统管理模块 100% 业务对等）➔ **M3**（[`scripts/customize/`](../../scripts/customize/index.mjs) 白标脱壳引擎适配器）。

---

## 3. 备选方案与权衡

| 备选方案 | 放弃原因 |
| :--- | :--- |
| **使用经典 `ant-design-vue`（`apps/web-antd`）** | 原 `vueComponent/ant-design-vue` 仓库长期维护放缓，缺少对齐 Ant Design v6 规范的现代 CSS-in-JS / Design Token 体系；`antdv-next` 活跃演进且已在 VBen v5 官方内置 `apps/web-antdv-next` |
| **选用 `apps/web-ele`（Element Plus）** | 虽与现有自研 `admin-web` 技术栈一致且维护稳健，但无法满足希望采用 Ant Design 体系、实现两套管理端 UI 生态互补的目标 |
| **混合引入 `@atengk/core` 搭配 VBen UI** | `@atengk/core` 强绑定自身请求客户端、Token/租户管理器和事件模型，与 `@vben/request`、`@vben/stores`、`@vben/access` 高度重叠，混用会制造双份状态真源与类型割裂 |
| **将 VBen v5 拆平为非 Monorepo 单 `src/` 工程** | 需要手工内联重整十余个 `@vben/*` / `@vben-core/*` 内部包及其构建配置，改造成本高、极易踩坑，且后续完全丧失比对移植上游修复的能力 |
| **锁定半年之前的正式 Tag `v5.7.0`（`63a38dce`）** | `v5.7.0` 停留在 `pnpm@10` 且缺少近 6 个月 347 个提交中的 `web-antdv-next` 关键修复与全仓 `typecheck` / `oxlint` 工程化收口；`main@a15f3bcb` 双平台 CI 全绿且原生匹配 `pnpm >= 11` |
| **与 `admin-web` 互斥共用 `28000` 端口** | 无法在本机同时启动自研版与 VBen 版做 1:1 交互和接口行为对比联调；采用 `ADR-0009` 预留 `28001` 且走 Vite 同源代理零额外配置成本 |
| **为迎合 VBen 习惯修改后端 `/admin/**` 接口** | 会破坏与既有自研 `admin-web` 及后端已锁定契约的对称性；由前端做薄适配成本可控且可保后端 100% 稳定 |
| **保留上游 `vue-vben-admin` 远端持续执行 `git merge`** | 业务应用名收敛（`apps/web-solid`）、目录裁剪及深度登录/多租户/路由改造后长期自动合并必然大面积冲突，远不如 Detach 后按需精准移植可控 |
| **彻底移除 VBen `vue-i18n` 与偏好抽屉** | 砍掉多布局、多主题与 i18n 会丧失引入 VBen 生态的核心价值，且强行剥离极易破坏 `@vben/layouts` / `@vben/preferences` 内部耦合 |
| **在 M1 同期强行改造 `scripts/customize/` 脱壳引擎** | 尚未沉淀 VBen 端真实目录结构、品牌配置文件与残余扫描规则前先行改写脱壳脚本易反复返工，延后至 M2 稳定后的 M3 更稳健 |

---

## 4. 对上下游与既有 ADR 的影响

- **[`ADR-0001`](./0001-polyrepo-workspace-and-contract-sync.md)**：Polyrepo 子仓同步矩阵在建仓时扩展纳入 `ateng-solid-admin-web-vben`，公共规约继续由根仓单向分发防漂移。
- **[`ADR-0004`](./0004-foundation-driven-framework-coevolution.md)**：增量明确“纯 VBen 平行管理端不依赖 `@atengk/*`，显式豁免 `ateng-ui` 试金石与 `yalc` 门禁”，消除后续研发与 AI 协作规则冲突。
- **[`ADR-0008`](./0008-scaffold-customization-and-agent-handoff.md)**：明确在 M3 补齐 `admin-web-vben` 白标脱壳适配器与目标管理端二选一机制，不在 M0–M2 阻塞首期交付。
- **[`ADR-0009`](./0009-unified-low-conflict-port-scheme.md)**：从前端预留号段 `28001 ~ 28099` 中正式分配 `28001` 给 `ateng-solid-admin-web-vben`，其余端预留段收口为 `28002 ~ 28099`。
- **`ateng-solid-server`**：保持零改动，继续对外暴露唯一 `/admin/**` 契约，两套管理端通过各自前端适配层无缝共用同一套运行中的单体或微服务后端。
