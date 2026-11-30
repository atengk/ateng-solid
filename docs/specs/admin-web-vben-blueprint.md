# VBen 生态版管理后台架构蓝图 (`ateng-solid-admin-web-vben`)

> **文档状态**：`M0~M2 已正式落地（M3 脱壳适配器待演进）`（详细实施规格与工单拆解见 [`admin-web-vben-spec.md`](./admin-web-vben-spec.md)，实现级 1:1 详规见 [`vben-architecture-and-adapters-spec.md`](../../ateng-solid-admin-web-vben/docs/specs/vben-architecture-and-adapters-spec.md)；对应 [`AGENTS.md`](../../AGENTS.md) 重型任务 `Blueprint ➔ Spec ➔ Ticket`；关联决策：[`ADR-0010`](../adr/0010-dual-admin-web-vben-architecture.md) · [`ADR-0004`](../adr/0004-foundation-driven-framework-coevolution.md) · [`ADR-0008`](../adr/0008-scaffold-customization-and-agent-handoff.md) · [`ADR-0009`](../adr/0009-unified-low-conflict-port-scheme.md)）。

---

## 1. 定位、对比矩阵与不可妥协红线

### 1.1 双轨管理端定位对比

`ateng-solid` 在管理端领域并行维护两套官方独立仓库，共同对接 [`ateng-solid-server`](../../ateng-solid-server/CONTEXT-MAP.md) 的同一份 `/admin/**` 契约，供二开团队按偏好二选一：

| 对比维度 | 自研轻量版 (`ateng-solid-admin-web`) | VBen 生态版 (`ateng-solid-admin-web-vben`) |
| :--- | :--- | :--- |
| **核心定位** | 轻量自研管理后台 + `ateng-ui` 底座试金石 | 成熟 VBen v5 生态开箱即用后台（多布局 / 多主题 / 高级组件） |
| **仓库与目录** | `atengk/ateng-solid-admin-web`（单仓单应用） | `atengk/ateng-solid-admin-web-vben`（精简内部 Monorepo `apps/web-solid`） |
| **UI 与底层依赖** | Element Plus + `@atengk/{core,vue,element-plus}` | **`antdv-next`** + 纯 `@vben/*` 原生体系（**零 `@atengk/*`**） |
| **`ADR-0004` 门禁** | 强约束（遇底座缺口先改 `ateng-ui` + `yalc`） | **显式豁免 `ateng-ui` 与 `yalc` 门禁**（仍守后端 `/admin/**` 契约） |
| **表格与表单范式** | `AtengTable` + `AtengQueryForm` + 手写表单弹窗 | **VBen 原生优先**：`useVbenVxeGrid` (`VxeTable`) + `useVbenForm` + `useVbenModal`/`Drawer` |
| **主题与国际化** | `Precision Slate & Cobalt` 自有静态令牌；无 `vue-i18n` | 保留 VBen 原生偏好抽屉（多布局/主题色/暗黑/锁屏）与 `vue-i18n`（默认 `zh-CN`） |
| **默认本地端口** | **`28000`**（`dev` & `preview`） | **`28001`**（`dev` & `preview`，支持双管理端同机并行联调） |
| **源码共享关系** | 与 VBen 版**零前端源码共享** | 与自研版**零前端源码共享** |

### 1.2 六条不可妥协红线

1. **纯 VBen 栈零混入**：严禁引入 `@atengk/core`、`@atengk/vue`、`@atengk/element-plus`、旧版停滞 `ant-design-vue` 或在内部抽取双端共享前端包。
2. **后端零妥协**：`ateng-solid-server` 不为迎合 VBen 习惯改写 `/admin/**` 接口路径、字段、错误码或认证机制；全部协议差异在 `apps/web-solid` 前端适配层消化。
3. **VBen 原生优先**：业务表单、查询列表、树表、弹窗/抽屉、偏好设置与国际化骨架优先复用 VBen 原生方案（`useVbenForm`、`useVbenVxeGrid`、`@vben/layouts`、`@vben/preferences`），不重复造第二套页面框架。
4. **安全与强类型红线**：全部雪花主外键 ID 与 `tenantId` 统一声明为 `string`；超管唯一识别码为 `super_admin`（全权限 `*:*:*`），严禁将 `"admin"` 当作超管免检绕过；列表兜底返回 `[]`；编辑器与状态层保持内存真明文。
5. **实例品牌静态归属**：品牌名称、Logo 与主色仅静态归属当前系统实例，**严禁随多租户开关或平台超管切换工作租户而换标**。
6. **跨端兼容与许可合规**：合规保留 VBen 原生 MIT `LICENSE` 与版权声明；双前端共享同一后端菜单与字典数据库种子时，必须保证在 VBen 端操作后不破坏自研版的图标与标签展示。

---

## 2. 上游基线锁定与 Detach 裁剪矩阵

### 2.1 基线快照与工具链对齐

- **锁定上游快照**：`vbenjs/vue-vben-admin` **`main@a15f3bcb`**（`2026-11-29`，内部版本 `5.8.0` 预备态）。
- **选型依据**：相比 `2026-05-21` 的 `v5.7.0` 正式 Tag（仍锁定 `pnpm@10` 且滞后 347 个提交），`a15f3bcb` 在 Linux 与 Windows 双平台 GitHub CI 均全绿通过，原生要求 **`pnpm >= 11.0.0`**（`packageManager: pnpm@11.16.0`）与 **`Node ^22.18.0 || ^24.12.0`**，完全契合本工作区基线，并包含近半年面向 `web-antdv-next` 与核心包的稳定性修复（如 `#8205` 弹窗上传预览层级、`#8343` 命令式提示主题上下文、`#8417` 登出 `redirect` 嵌套、`#8459` `IconPicker` 单一 `v-model` 协议桥接、`#8481` `oxlint`/`oxfmt` 工具链、`#8482` 全包 `typecheck`、`#8525` 应用级国际化向适配器共享）。
- **Detach 策略**：新建独立 GitHub 仓库 `atengk/ateng-solid-admin-web-vben`（`main` + `dev` 双分支），一次拉取快照并完成下文裁剪后独立演进，不保留上游 Git 历史与 `merge` 承诺，后续按需手工移植上游修复。

### 2.2 内部 Monorepo 裁剪矩阵

保留 VBen v5 精简内部 Monorepo 结构与 `packages/*`、`internal/*` 下既有 `@vben/*` / `@vben-core/*` 内部包名（零破坏构建链，保留上游比对能力），仅裁剪冗余应用与演示包：

| 上游目录 / 文件 | 处置策略 | 目标形态与关键改造点 |
| :--- | :---: | :--- |
| `apps/web-antdv-next/` | **保留并重命名** | 重命名为 **`apps/web-solid/`**（包名可收口为 `@ateng-solid/web-solid` 或保持 `@vben/web-solid` 并在 Spec 阶段固化）；移除演示业务页面，重构 `api` / `store` / `router` / `adapter` / `utils` / `views` |
| `apps/web-antd/`、`web-ele/`、`web-naive/`、`web-tdesign/` | **彻底删除** | 消除无关 UI 库适配器、依赖拉取与构建耗时 |
| `apps/backend-mock/` | **彻底删除** | 全面对接真实 `ateng-solid-server`（单测使用 Vitest `vi.mock` 离线自洽） |
| `playground/`、`docs/`、`.changeset/` | **彻底删除** | 移除 VBen 官网文档与演练场；子仓文档收敛至独立 `README.md`、`CONTEXT.md`、`llms.txt`、`docs/` |
| `packages/@core/`、`packages/effects/`、`packages/{constants,icons,locales,preferences,stores,styles,types,utils}/` | **核心保留** | 原样保留包名与导出结构；在 `pnpm-workspace.yaml` 与 `cspell` 等校验配置中清理失效 app 引用 |
| `internal/{lint-configs,node-utils,tailwind-config,tsconfig,vite-config}/` | **核心保留** | 复用 VBen 的 `oxlint` / `oxfmt` / `eslint` / `stylelint` / `vitest` / `vite` 工程基础设施 |
| 根 `package.json`、`turbo.json`、`pnpm-workspace.yaml` | **收口精简** | 统一暴露 `pnpm dev` / `pnpm build` / `pnpm preview` / `pnpm typecheck` / `pnpm lint` / `pnpm test`，直指唯一应用 `apps/web-solid` 与核心包检查 |
| `LICENSE` + `NOTICE` + 社区治理文件 | **对齐同步** | 根目录 `LICENSE` 与 `ateng-solid-admin-web` 对齐采用 Apache License 2.0，同步新增 `NOTICE` 完整保留上游 VBen MIT 许可声明与快照坐标；同步建立 `CODE_OF_CONDUCT.md`、`CONTRIBUTING.md`、`SECURITY.md`、`CONTEXT.md`、`llms.txt`、`AGENTS.md`、`.cliff.toml`、`.githooks/*`、`.github/*` 与 `scripts/{commit,release}.sh`（详见 [`admin-web-vben-spec.md`](./admin-web-vben-spec.md) 第 1 章） |

---

## 3. `/admin/**` 跨端协议零侵入适配架构

本蓝图将 VBen 默认约定与 [`contracts.md`](../agents/contracts.md) 的差异逐项映射如下，确保服务端零改动即可双态（单体 `bootstrap` / 微服务 `cloud-gateway`）透明联调。

### 3.1 HTTP 客户端与异常处理（`apps/web-solid/src/api/request.ts`）

| 协议维度 | VBen `a15f3bcb` 默认行为 | `ateng-solid` 契约要求 | 前端适配器改造方案 |
| :--- | :--- | :--- | :--- |
| **鉴权头** | `Authorization: Bearer <token>` | `satoken-admin: <token>`（裸值无 `Bearer`） | 请求拦截器注入 `config.headers['satoken-admin'] = accessToken`，移除 `Authorization` 拼接 |
| **租户头** | 无 | `X-Tenant-Id: <activeTenantId>`（默认 `"0"`） | 请求拦截器从 `useTenantStore()` 读取工作租户字符串并写入 `X-Tenant-Id` |
| **成功码与解包** | `successCode: 0` | `Result<T>` 响应 `code === 200` | `defaultResponseInterceptor({ codeField: 'code', dataField: 'data', successCode: 200 })` |
| **RefreshToken** | `enableRefreshToken` 自动刷新重试 | Sa-Token 无独立 RefreshToken 端点 | 显式置 `enableRefreshToken: false` |
| **错误体字段** | 取 `error` / `message` | 取 `msg`，附带 6 位 `code` 与 `traceId` | 自定义错误拦截器提取 `{ code, msg, traceId }` 映射语义化错误对象并提示 |
| **失效会话拦截** | HTTP `401` 触发重认证 | HTTP `401` 或业务码 `101005` | 两者均清空本地凭据/租户/动态路由/字典缓存并跳转 `/login`（保留无套娃 `redirect`） |
| **失效租户自愈** | 无 | 业务码 `100002`（跨租户观察目标失效） | 拦截 `100002`：**不登出平台会话**，立即触发 `recoverFromInvalidTenant()` 回退 `"0"` 并刷新菜单 |
| **Blob 双态嗅探** | 默认按二进制或通用错误处理 | 导出/批注下载出错时返回 JSON `Result` | 增加响应拦截器：当 `responseType === 'blob'` 且 `Content-Type` 含 `application/json` 时，前置 `Blob.text()` ➔ `JSON.parse()` 转为业务异常抛出 |
| **慢哈希超时** | 默认全局超时（通常 10s~30s） | `POST /admin/system/user/import`（500 行并行 PBKDF2） | `importUsers` 显式传请求级 `{ timeout: 120_000 }` |
| **雪花 ID 精度** | 普通 `JSON.parse` 易受 `number` 习惯影响 | 全库 `id` / `*Id` / `tenantId` 均由后端序列为 `string` | 全站 `src/api/*` 类型与表单/表格键严格声明为 `string`，严禁 `Number(...)` 强转 |

### 3.2 认证、权限通配与超管防越权（`src/store/auth.ts` + `@vben/access`）

1. **三段式权限与 `*:*:*` 通配符桥接（关键防坑点）**：
   - 后端平台超管（`super_admin`）返回的权限集合包含全权限通配符 `*:*:*`，而 VBen `@vben/access` 内置 `hasAccessByCodes` 默认仅执行精确数组 `includes` 匹配，不会自动放行 `*:*:*`；
   - 必须在前端权限封装层（统一 `hasPermission(codes, mode?)`、基于 `@vben/access` 覆写或扩展指令 `v-access:code` / `v-permission` 语义）明确判定：**只要当前用户角色含 `'super_admin'` 或权限码含 `'*:*:*'` 即放行**，同时绝不将 `'admin'` 视为超管角色（普通租户管理员使用 `tenant_admin` 等显式权限）。
2. **登录与安全态**：
   - 登录前调用前置开关/验证码接口获取 `tenantEnabled`（控制是否渲染租户编码输入，默认 `000000`）与图形验证码；
   - 错误码 `101004`（防爆破锁定）解析区分 `IP` / `ACCOUNT` 维度与剩余锁定秒数并展示实时倒计时；
   - `/admin/auth/info` 返回 `passwordNeedsChange === true` 时，在工作台呈现非阻塞修改密码引导横幅。

### 3.3 多租户开关与跨租户观察态（`src/store/tenant.ts`）

- **可见性受控**：仅当后端下发 `tenantEnabled === true` 时显示租户编码输入框与顶栏租户控件；仅当同时满足 `tenantEnabled === true && ownerTenantId === '0' && hasRole('super_admin')` 时允许切换工作租户视角。
- **切租户 7 步强时序**（严格对齐 [`views-and-routes-spec.md`](../../ateng-solid-admin-web/docs/specs/views-and-routes-spec.md)）：
  1. 更新 `activeTenantId` 并持久化工作租户标识；
  2. 清空所有动态字典与选项缓存；
  3. 通过 `@vben/stores`（`useTabbarStore`）关闭除固定页签（`affixTab`）外的全部已打开页签；
  4. 调用 VBen 动态路由重置与访问检查复位（`accessStore.setIsAccessChecked(false)` ➔ 重新注册干净静态/动态路由）；
  5. 并发或顺序重拉 `GET /admin/auth/info` 与 `GET /admin/auth/routes`；
  6. 校验当前路由是否仍在目标租户可访问菜单内，否则安全回退 `/dashboard`；
  7. 更新当前工作租户展示名称并提示观察态生效。
- **跨租户观察态提示条**：当平台超管切入非 `"0"` 租户时，在 VBen 主布局内容区顶部/页签栏下方挂接统一高度的非侵入警示通栏（`Amber` 警示语义色），展示当前观察目标租户名与一键 `[返回平台租户]` 按钮。

### 3.4 动态路由映射与双向兼容图标（`src/router/access.ts` + `src/utils/icon.ts`）

- **后端动态路由转换**：
  - VBen `accessMode` 配置为 `'backend'`；
  - `fetchMenuListAsync` 调用 `GET /admin/auth/routes`，由纯转换函数将 `ateng-solid` 树形菜单节点（`menuType`: `'M'` 目录 / `'C'` 菜单 / `'F'` 按钮、`title`、`name`、`path`、`component`、`redirect`、`icon`、`sort`、`visible`、`keepAlive`、`isExternal`）映射为 VBen `RouteRecordStringComponent[]`：
    - `component: 'system/user/index'` 通过 `import.meta.glob('../views/**/*.vue')` 精准解析；
    - 外链（`isExternal === 1`）按 VBen `iframeSrc` / `link` 协议转换；
    - `keepAlive` 映射至 VBen `meta.keepAlive`，`visible === 1` 映射至 `meta.hideInMenu: true`，目录重定向保留 `redirect`；
    - `menuType === 'F'` 的按钮节点不注入路由表（按钮权限码由 `/admin/auth/info` 扁平数组统一供给）。
- **跨管理端图标双向兼容（零侵入后端种子）**：
  - 核查 `ateng-solid-server/ateng-solid-system/src/main/resources/db/migration/system/` 下种子迁移脚本 `V1.0.1__system_init_seed.sql` 可知，数据库既有的 4 个目录与 12 个菜单的 `sys_menu.icon` 存储无前缀 Element Plus 图标名（如 `Setting`、`User`、`UserFilled`、`Menu`、`OfficeBuilding`、`Postcard`、`Tools`、`Collection`、`Operation`、`Grid`、`Suitcase`、`Tickets`、`Monitor`、`Document`、`Key`、`Connection`）。
  - 在 `admin-web-vben` 侧建立 `src/utils/icon.ts` 映射表：集成 `@iconify-json/ep`（或精简内置 SVG/Iconify 别名映射表），支持无前缀名称（`Setting` ➔ `ep:setting`、`OfficeBuilding` ➔ `ep:office-building` 等，兼容 `el-icon-*` 与 kebab-case/PascalCase）以及标准 Iconify `prefix:name` 字符串；
  - 在菜单管理页面中，VBen 图标选择器优先以 `@iconify-json/ep` / 兼容别名列表为主选项并允许输入原名，确保在 VBen 端保存菜单后不会破坏自研 `admin-web` 的侧栏图标显示。

### 3.5 VBen 原生表单/表格适配器与字典兼容（`src/adapter/` + `src/utils/dict.ts`）

- **全局分页与查询协议适配（`src/adapter/vxe-table.ts`）**：
  - 将 `VxeTable` `proxyConfig.response` 全局调整为 `{ result: 'records', total: 'total', list: 'records' }`（列表兜底归 `[]`）；
  - 请求转换辅助统一将 VBen 分页参数 `{ page.currentPage, page.pageSize, sorts }` 映射为 `PageQuery` 契约 `{ current, size, sorts: [{ property, direction }] }`；
  - 利用 `VxeTable` 原生列配置、列显示设置、弹性高度与树表能力（`treeConfig`）承接菜单/部门等树形列表。
- **表单与弹窗编排（`src/adapter/form.ts`）**：
  - 封装并注册 `antdv-next` 标准表单控件及 `ateng-solid` 业务适配控件（`DictSelect`、`DictRadioGroup`、`EnumSelect`、`MenuIconPicker`、`DeptTreeSelect`）；
  - 遵循 [`ADR-0007`](../adr/0007-api-list-masking-and-detail-plaintext-contract.md)：表格行展示服务端动态脱敏后的 `phone`/`email`（列表不强求明文），编辑弹窗/抽屉请求 `GET /{id}` 或 `/admin/auth/profile` 后在表单内保留真明文编辑与提交。
- **动态字典与静态枚举管理（`src/utils/dict.ts`）**：
  - 统一缓存 `/admin/system/enums`（`IBaseEnum` 静态选项）与 `/admin/system/dict/data/type/{dictType}`（可运营动态字典），支持并发请求去重、切租户清空与列表字典编辑后精准失效；
  - 将 `sys_dict_data.tag_type` 约定的 5 类语义值（`primary` / `success` / `warning` / `danger` / `info`）映射为 `antdv-next` `Tag` 色彩/变体（如 `processing` / `success` / `warning` / `error` / `default`），并注册全局 `CellDictTag` 渲染器供 `VxeTable` 直接复用。
- **Excel 原子导入与批注回写**：
  - 封装贴合 `antdv-next` + `useVbenModal` 的流式导入导出组件，对接后端导出流与导入原子校验协议（`ImportResultVO`: `totalCount`/`successCount`/`failCount`/`errors[]`/`feedbackToken`），支持通过携带 `satoken-admin` 与 `X-Tenant-Id` 的请求客户端下载标红批注 `.xlsx`。

### 3.6 品牌单源与偏好配置（`apps/web-solid/src/preferences.ts`）

- 接入根仓品牌资产真源 [`ateng-solid-mark.svg`](../assets/brand/ateng-solid-mark.svg)，默认品牌短名 `ateng-solid`、默认应用标题由 `.env*` 与配置单源控制、默认主题主色 `#1d4ed8`；
- 保留 VBen 原生偏好设置抽屉（布局模式、侧栏折叠、多页签风格、亮暗切换、锁屏等）与 `vue-i18n`（默认 `zh-CN`）；
- 为防止跨管理端在同源或本地开发时相互污染缓存，VBen 子仓浏览器持久化命名空间使用独立前缀（`solid-vben-`）。

---

## 4. 工作区协同、端口规划与质量门禁

### 4.1 低冲突端口与本地联调

- 依据修订后的 [`ADR-0009`](../adr/0009-unified-low-conflict-port-scheme.md)，`ateng-solid-admin-web-vben` 默认固定使用 **`28001`**（`VITE_PORT=28001`），`dev` 与 `preview` 共用同一端口；
- Vite 开发代理 `/admin` 指向 `VITE_PROXY_TARGET=http://127.0.0.1:28100`，无缝穿透单体 `ateng-solid-bootstrap` 与微服务 `ateng-solid-cloud-gateway`，与 `admin-web:28000` 同机同时运行零冲突且无需额外修改后端 CORS 白名单。

### 4.2 根工作区脚本演进设计（M0/M1 阶段落地）

- **[`scripts/workspace.sh`](../../scripts/workspace.sh)**：将 `ateng-solid-admin-web-vben|https://github.com/atengk/ateng-solid-admin-web-vben.git` 加入 `REPOS` 数组，自动参与 `sync`、`init`、`status`、`checkout` 与 `sync-rules`/`check-rules` 防漂移校验（`sync-tools` / `check-tools` 待 M3 增加适配器后再接入）。
- **[`scripts/solid.sh`](../../scripts/solid.sh)**：
  - 新增目标 `admin-web-vben`（兼容别名 `vben`），独立维护 `tmp/run/admin-web-vben.{pid,meta}` 与 `logs/admin-web-vben.log`；
  - `solid.sh start`（`all`）**默认仍启动 `server + admin-web`**，避免每次默认全栈启动同时拉起两套 Vite 进程浪费内存；
  - 支持通过 `solid.sh start --web vben` 切换全栈目标前端，或显式 `solid.sh start admin-web-vben` / `stop` / `restart` / `status` / `logs` / `build` / `check`。

### 4.3 四合一验证门禁、离线单测与 AI 治理

- **独立自洽子仓治理**：子仓建立独立的 `AGENTS.md`、`CONTEXT.md`、`llms.txt`、`README.md` 与 `.github/workflows/ci.yml`（以及 `.githooks` 双分支护栏），从根仓同步 `docs/agents/{contracts,foundation-first-gate,coding-standards,documentation-specification}.md`。
- **根级四合一命令**：`pnpm typecheck && pnpm lint && pnpm test && pnpm build`：
  - `typecheck`：全仓工作区类型检查；
  - `lint`：整合 VBen 原生 `oxlint` / `eslint` / `stylelint`（及格式/循环依赖检查）；
  - `test`：Vitest（`happy-dom`）离线单测，**优先聚焦核心适配层与高风险状态机**——HTTP 拦截解包与 `401`/`101005`/`100002`、Blob JSON 异常嗅探、雪花 `string` 保持、权限 `*:*:*` 与 `super_admin` 判定、切租户 7 步强时序、`RouteMenuVO` 转换器、双向图标解析与 `VxeTable` 分页映射；不强制对全部 12 个业务页编写重型 UI 快照单测；
  - `build`：`apps/web-solid` 生产产物构建与静态产物检查。

---

## 5. 分阶段实施路线图与交付里程碑

| 里程碑 | 阶段目标 | 核心交付物与验收标准 |
| :---: | :--- | :--- |
| **M0** | **建仓初始化与裁剪** | 创建 `atengk/ateng-solid-admin-web-vben`（`main`+`dev`）、拉取 `a15f3bcb` 完成应用/包裁剪与 `apps/web-solid` 收敛、集成 MIT 许可/Ports/`28001` 代理/基础门禁 CI、更新 `.gitignore`、`workspace.sh` 与 `solid.sh` 并跑通骨架四合一全绿 |
| **M1** | **核心壳与认证多租户闭环** | 产出子仓详细 Spec；落地 `/admin/**` HTTP 适配、登录/验证码/锁定倒计时、动态路由与 `*:*:*` 权限守卫、`tenantEnabled` 与超管跨租户观察态（含 `100002` 回退）、工作台（改密提醒/快捷入口/0 菜单受限态）、个人中心（资料/头像/改密）及核心适配层 Vitest 全绿 |
| **M2** | **12 个系统管理模块 100% 业务对等** | 对齐 [`views-and-routes-spec.md`](../../ateng-solid-admin-web/docs/specs/views-and-routes-spec.md) 全部 12 个业务模块：租户（凭据回显）、租户套餐（裁剪预览）、用户（部门树+导入批注回写/导出+精确手机号）、角色（5 级 `@DataScope`）、菜单（双向图标+即时刷新动态路由）、部门、岗位、字典（双面板+`tag_type` 预览）、参数、操作日志、登录日志、在线会话；通过全端联调冒烟与 1:1 文档沉淀 |
| **M3** | **白标脱壳引擎适配器补齐** | 依据 [`scaffold-customization-spec.md`](./scaffold-customization-spec.md) 新增 `scripts/customize/adapters/admin-web-vben.mjs`，支持脱壳引擎按参数保留自研版或 VBen 版（或双保留），完善双红线残留扫描与单测 |

---

### 阶段落地进展与历史记录

- **M0~M2（已闭环）**：已完成 `atengk/ateng-solid-admin-web-vben` 建仓与裁剪、根仓 `.gitignore` / `scripts/workspace.sh` / `scripts/solid.sh` 登记接入、`/admin/**` 适配与 12 项系统管理模块落地，并通过后端单体/微服务双态及双管理端（`28000` / `28001`）全链路冒烟与 [1:1 子仓文档沉淀](../../ateng-solid-admin-web-vben/docs/specs/README.md)；
- **M3（按需演进）**：按 [`scaffold-customization-spec.md`](./scaffold-customization-spec.md) 补齐 `scripts/customize/adapters/admin-web-vben.mjs` 白标脱壳适配器。
