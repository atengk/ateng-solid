# VBen 生态版管理后台详细实施规格与工单拆解 (`ateng-solid-admin-web-vben`)

> **文档状态**：`M0~M2 已正式落地`（已完成 VBen M0~M2 全量实现、单体与微服务双态后端联调及双管理端 `28000` / `28001` 并行全链路冒烟，M3 白标脱壳适配器按需演进；上游蓝图见 [`admin-web-vben-blueprint.md`](./admin-web-vben-blueprint.md)，架构决策见 [`ADR-0010`](../adr/0010-dual-admin-web-vben-architecture.md)）。

> **实现级 1:1 详规**：与代码、组件及单测 1:1 同步的技术实现规范见 [`ateng-solid-admin-web-vben/docs/specs/`](../../ateng-solid-admin-web-vben/docs/specs/README.md)（[`vben-architecture-and-adapters-spec.md`](../../ateng-solid-admin-web-vben/docs/specs/vben-architecture-and-adapters-spec.md) · [`views-and-routes-spec.md`](../../ateng-solid-admin-web-vben/docs/specs/views-and-routes-spec.md)）。

---

## 1. 仓级社区与治理文件同步矩阵

为保障 `ateng-solid-admin-web-vben` 作为独立 Polyrepo 子仓具备与 [`ateng-solid-admin-web`](../../ateng-solid-admin-web/README.md) 完全同等的开源治理、安全防线、Hooks 门禁与 AI 上下文自洽度，建仓初始化（`M0`）阶段须逐项同步并适配以下文件：

| 目标文件 (`ateng-solid-admin-web-vben/`) | 参考基线（`ateng-solid-admin-web` / 根仓） | 同步与适配细则 |
| :--- | :--- | :--- |
| `CODE_OF_CONDUCT.md` | [`ateng-solid-admin-web/CODE_OF_CONDUCT.md`](../../ateng-solid-admin-web/CODE_OF_CONDUCT.md) | 原样对齐同步 Contributor Covenant 2.1 中文行为准则 |
| `CONTRIBUTING.md` | [`ateng-solid-admin-web/CONTRIBUTING.md`](../../ateng-solid-admin-web/CONTRIBUTING.md) | 对齐 `main`（只读发布）+ `dev`（开发）双分支模型、四合一验证门禁、Conventional Commits 与 `bash scripts/commit.sh`/`release.sh`，工程名与指南链接指向 `ateng-solid-admin-web-vben` |
| `SECURITY.md` | [`ateng-solid-admin-web/SECURITY.md`](../../ateng-solid-admin-web/SECURITY.md) | 对齐私有安全漏洞报告流程，Advisories 链接指向 `atengk/ateng-solid-admin-web-vben` |
| `LICENSE` | [`ateng-solid-admin-web/LICENSE`](../../ateng-solid-admin-web/LICENSE) | **Apache License 2.0**（`Copyright 2026 Ateng (atengk)`），与根工作区及兄弟子仓保持一致 |
| `NOTICE` | `vbenjs/vue-vben-admin` `LICENSE`（MIT） | **必须新增**：完整保留上游 `Vue Vben Admin` MIT 许可原文、版权声明（`Copyright (c) 2020-present Vben`）及 Detach 基线快照注记（`vbenjs/vue-vben-admin@a15f3bcb`），同步满足 Apache-2.0 Section 4(d) 与 MIT 归属要求 |
| `CONTEXT.md` | [`ateng-solid-admin-web/CONTEXT.md`](../../ateng-solid-admin-web/CONTEXT.md) | 遵循根仓 [`domain.md`](../agents/domain.md) 单上下文 Frontend 规范；继承核心业务词汇（管理端会话、平台超管、多租户开关、工作租户视角、跨租户观察态、静态枚举/动态字典、内存真明文与列表脱敏、实例品牌归属），增补 VBen 专属术语（如双向图标兼容解析、偏好边界），严守纯词汇表零实现细节 |
| `llms.txt` | [`ateng-solid-admin-web/llms.txt`](../../ateng-solid-admin-web/llms.txt) | 遵循 `llmstxt.org` 格式索引子仓 `README.md`、`AGENTS.md`、`CONTEXT.md`、`docs/adr/`、`docs/agents/` 与 `docs/specs/`；纯相对路径 `./...`，**严禁硬编码依赖版本号** |
| `AGENTS.md` | [`ateng-solid-admin-web/AGENTS.md`](../../ateng-solid-admin-web/AGENTS.md) | 确立纯 VBen v5 + `antdv-next` 栈边界（禁 `@atengk/*`、禁经典 `ant-design-vue`）、`ADR-0010` 豁免说明、VBen 原生优先约定、四合一门禁与按需必读表 |
| `README.md` | [`documentation-specification.md`](../agents/documentation-specification.md) | `M0` 建职责边界、目录矩阵与快速启动占位；`M1`/`M2` 通过四合一检查后按五维模板 1:1 逆向沉淀 |
| `.cliff.toml` · `scripts/{commit,release}.sh` | `ateng-solid-admin-web` 同名文件 | 对齐 Conventional Commits 校验、Changelog 生成与标准发版脚本（发版门禁适配 `apps/web-solid` 与 `packages/*`） |
| `.githooks/{commit-msg,pre-commit,pre-push}` | [`pre-commit`](../../ateng-solid-admin-web/.githooks/pre-commit) · [`pre-push`](../../ateng-solid-admin-web/.githooks/pre-push) | 保留 `commit-msg` 与主干 `file:.yalc/` / `file:../` / `link:` / `.tgz` 拦截，并追加拦截误引入 `@atengk/` 依赖；`pre-commit` 在存在依赖时跑轻量静态校验或全量 `typecheck && lint` |
| `.github/` 全部模板与工作流 | [`ci.yml`](../../ateng-solid-admin-web/.github/workflows/ci.yml) 等 | 同步 `CODEOWNERS`、`dependabot.yml`、`PULL_REQUEST_TEMPLATE.md`、`ISSUE_TEMPLATE/*`、`ci.yml`（PR 标题校验 + 文档改动短路 + 主干洁净依赖守卫 + Node 22 / pnpm 11 四合一门禁）与 `release.yml` |
| `docs/agents/` | [`domain.md`](../../ateng-solid-admin-web/docs/agents/domain.md) · [`issue-tracker.md`](../../ateng-solid-admin-web/docs/agents/issue-tracker.md) · [`triage-labels.md`](../../ateng-solid-admin-web/docs/agents/triage-labels.md) | 4 份公共规约由 [`workspace.sh`](../../scripts/workspace.sh) `sync-rules` 单向同步；`issue-tracker.md` 统一收口 `-R atengk/ateng-solid` 并在工单标题使用 `[admin-web-vben]` 前缀；新增 `vben-and-antdv-next.md` 替代 `styling-and-ateng-ui.md` |
| `docs/adr/` · `docs/specs/` | 子仓内部决策与规格 | 建立 `docs/adr/README.md` 与 `docs/specs/`（承载适配器详细契约、页面映射矩阵及后续内建 ADR） |

---

## 2. 上游 `a15f3bcb` 精确裁剪清单与工程配置规格

### 2.1 目标仓库目录树（Detach 裁剪后）

```text
ateng-solid-admin-web-vben/
├── .github/                      # CI/Release 工作流与模板（对齐 ateng-solid-admin-web）
├── .githooks/                    # commit-msg / pre-commit / pre-push 门禁
├── apps/
│   └── web-solid/                # 唯一保留的业务前端应用（由 apps/web-antdv-next 重命名收敛）
│       ├── .env
│       ├── .env.development      # VITE_PORT=28001, VITE_PROXY_TARGET=http://127.0.0.1:28100
│       ├── .env.example
│       ├── .env.production
│       ├── index.html
│       ├── package.json          # @ateng-solid/web-solid
│       ├── public/
│       ├── src/
│       │   ├── adapter/          # form.ts / vxe-table.ts / component/
│       │   ├── api/              # request.ts + types.ts + auth/ + system/ (12 域)
│       │   ├── components/       # 最小业务增强件（TenantSwitcher / TenantObserveBanner / Excel 等）
│       │   ├── layouts/          # basic.vue / auth.vue
│       │   ├── locales/          # zh-CN 默认完整业务词条 + en-US 基础壳保留
│       │   ├── router/           # access.ts / guard.ts / routes/ (core + static)
│       │   ├── store/            # auth.ts / tenant.ts
│       │   ├── utils/            # icon.ts / dict.ts / page.ts / mask.ts
│       │   ├── views/            # login / dashboard / profile / _core/fallback / system/*
│       │   ├── bootstrap.ts
│       │   ├── main.ts
│       │   └── preferences.ts    # 品牌单源（ateng-solid-mark.svg + #1d4ed8 + solid-vben-）
│       ├── tsconfig.json
│       └── vite.config.ts        # /admin 反向代理 + dev/preview 同端口 28001
├── docs/                         # 子仓 adr / agents / specs
├── internal/                     # VBen 内部工程构建与检查配置（原名保留）
├── packages/                     # VBen @core / effects / 基础包（原名保留）
├── scripts/                      # commit.sh / release.sh + VBen 保留的构建清理工具
├── AGENTS.md
├── CODE_OF_CONDUCT.md
├── CONTEXT.md
├── CONTRIBUTING.md
├── LICENSE                       # Apache-2.0
├── llms.txt
├── NOTICE                        # VBen MIT 许可声明与 a15f3bcb 基线说明
├── package.json                  # 根工作区统一门禁脚本
├── pnpm-workspace.yaml           # catalog 依赖真源
├── README.md
├── SECURITY.md
├── turbo.json
└── vitest.config.ts
```

**强制删除目录清单**：`apps/web-antd`、`apps/web-ele`、`apps/web-naive`、`apps/web-tdesign`、`apps/backend-mock`、`playground`、`docs`（原 VBen VitePress 文档）、`.changeset`、`.gitpod.yml`、`tea.yaml`、`README.ja-JP.md`、`lefthook.yml`（统一用 `.githooks/` 替代以对齐根工作区）。

### 2.2 根 `package.json` 命令与配置清理清单

1. **统一根命令入口**：
   - `dev` / `dev:force`：`pnpm -F @ateng-solid/web-solid run dev`（`dev:force` 附加 `--force`）；
   - `build`：`pnpm -F @ateng-solid/web-solid run build`；
   - `preview`：`pnpm -F @ateng-solid/web-solid run preview`；
   - `typecheck`：`turbo run typecheck`（覆盖 `packages/*`、`internal/*` 与 `apps/web-solid`）；
   - `lint` / `format`：保留 VBen 原生 `vsh lint` 与 `vsh lint --format`（并清理 `cspell.json` / `eslint` / `oxlint` 中对已删 `apps/web-*`/`playground`/`docs` 的无效引用）；
   - `test`：`vitest run`（离线 `happy-dom` 执行单测，替代原需交互或未统一命名的 `test:unit`）。
   - 删除 `dev:antd`、`dev:ele`、`dev:naive`、`dev:tdesign`、`dev:play`、`dev:docs`、`build:antd`、`build:ele`、`build:naive`、`build:tdesign`、`build:play`、`build:docs` 与 `prepare: lefthook install` 等冗余脚本。
2. **工具链与包名规则**：
   - `packages/*` 与 `internal/*` 内所有 `@vben/*`、`@vben-core/*` 目录与包名 **100% 保持原名**；
   - 仅将 `apps/web-antdv-next` 改为 `apps/web-solid`（`name: "@ateng-solid/web-solid"`），`turbo.json`、`vben-admin.code-workspace` 及 `internal/*` 中如有硬编码 `@vben/web-antdv-next` 的检查规则同步指向 `@ateng-solid/web-solid`。

### 2.3 Vite、环境变量与上游演示杂质清理

- **`apps/web-solid/.env.development`**（Git 追踪，与 `.env.example` 保持同构模板，本机覆写走 `.gitignore` 忽略的 `.env.local`）：
  - `VITE_PORT=28001`
  - `VITE_BASE=/`
  - `VITE_GLOB_API_URL=`（置空，避免在请求路径重复拼接 `/api`）
  - `VITE_PROXY_TARGET=http://127.0.0.1:28100`
  - `VITE_NITRO_MOCK=false`
  - `VITE_APP_TITLE=Ateng Solid 管理后台`
  - `VITE_APP_NAMESPACE=solid-vben`（替代上游易撞名/随版本号漂移的命名空间，静态固定以保障持久化稳定）
- **`apps/web-solid/vite.config.ts`**：
  - 分别配置 `server.port = Number(env.VITE_PORT || 28001)` 与 `preview.port = Number(env.VITE_PORT || 28001)`；
  - `server.proxy` 与 `preview.proxy` 统一代理 `'/admin'` ➔ `{ target: env.VITE_PROXY_TARGET || 'http://127.0.0.1:28100', changeOrigin: true, ws: false }`，**严禁配置 `rewrite` 抹除 `/admin` 前缀**。
- **清理 VBen 原生演示内容**：
  - `apps/web-solid/src/layouts/basic.vue`：移除硬编码的 6 条测试通知列表 `notifications` 与外部 `VBEN_DOC_URL`/`VBEN_GITHUB_URL` 菜单项；顶栏右侧保留租户切换器、主题/偏好入口、全屏、语言与 `UserDropdown`（个人中心 + 修改密码 `/profile?tab=password` + 退出登录）；侧栏 Brand Lockup 固定展示 `Ateng Solid`；
  - `apps/web-solid/src/layouts/auth.vue` 与 `views/_core/authentication/login.vue`：移除 `MOCK_USER_OPTIONS` 与 `SliderCaptcha`，通过本地 `authentication` 语言覆盖、定制 SVG 浮动插画 `LoginSloganIllustration` 与 `app-name="Ateng Solid"` 对齐项目企业级定位，接入真实登录表单（条件租户编码 + 账号 + 密码 + 图形验证码 + 锁定倒计时提示）。

### 2.4 `@vben/access` 源码实测缺陷定向修复（2 处）

核查 `vbenjs/vue-vben-admin@a15f3bcb` 源码确认，原生 `@vben/access` 存在以下两处与 `ateng-solid` 契约不兼容的局限，须在 `M1` 阶段直接修复并配套 Vitest 单测覆盖：

1. **`packages/effects/access/src/use-access.ts` 缺失 `*:*:*` 通配符识别**：
   - 原实现 `hasAccessByCodes(codes)` 仅执行 `userCodesSet.has(item)` 精确匹配，导致后台 `super_admin` 下发 `permissions: ['*:*:*']` 时所有按钮指令全部被移除；
   - **修复方案**：`hasAccessByCodes(codes: string[])` 中若 `userStore.userRoles.includes('super_admin')` 或 `accessStore.accessCodes.includes('*:*:*')`，直接返回 `true`；同时封装全局辅助方法支持全匹配与任一匹配语义，严禁将 `'admin'` 视作超管放行角色。
2. **`packages/effects/access/src/directive.ts` 局限 `v-access:role` 仅在 `frontend` 模式生效**：
   - 原实现为 `accessMode.value === 'frontend' && binding.arg === 'role' ? hasAccessByRoles : hasAccessByCodes`，当处于 `accessMode: 'backend'` 时使用 `v-access:role` 会误调 `hasAccessByCodes`；
   - **修复方案**：明确按 `binding.arg === 'role'` 调用 `hasAccessByRoles`，`binding.arg === 'code'` 或未传 `arg` 调用 `hasAccessByCodes`（解耦 `accessMode` 限制）。

---

## 3. `/admin/**` 强类型 API 契约与 HTTP 4 段拦截链规格

### 3.1 `apps/web-solid/src/api/` 目录与类型铁律

按后端服务域 1:1 对齐 [`ateng-solid-admin-web`](../../ateng-solid-admin-web/docs/specs/views-and-routes-spec.md) 建立 **12 个强类型域文件**：

- 基础类型：`src/api/types.ts`（`PageQuery`、`PageSort`、`PageResult<T>`、`MenuType = 'M' | 'C' | 'F'`、`VisibleStatus = 0 | 1`、`CommonStatus = 0 | 1`、`GenderValue = '0' | '1' | '2'`、`DataScopeType` 等）；
- 认证会话域：`src/api/auth/types.ts` 与 `src/api/auth/index.ts`（100% 对齐 [`auth/types.ts`](../../ateng-solid-admin-web/src/api/auth/types.ts) 与 [`auth/index.ts`](../../ateng-solid-admin-web/src/api/auth/index.ts) 的 11 个 `/admin/auth/**` 端点）；
- 系统管理域：`src/api/system/` 下 11 个模块（`tenant.ts`、`tenant-package.ts`、`user.ts`、`role.ts`、`menu.ts`、`dept.ts`、`post.ts`、`dict.ts`、`config.ts`、`log.ts`、`enum.ts`）。
- **字段防退化红线**：所有 `id`、`parentId`、`deptId`、`tenantId`、`packageId`、`roleIds`、`menuIds`、`postIds` 均声明为 `string` / `string[]`；列表、树、选项与分页兜底均为 `[]`；`importUsers` 显式传 `{ timeout: 120_000 }`。

### 3.2 `apps/web-solid/src/api/request.ts` 四段拦截链

禁用上游 `bearer` 前缀、禁用 `enableRefreshToken`、禁用 `successCode: 0`，按以下确定性顺序注册拦截器：

1. **请求拦截器（Auth & Tenant Header Injection）**：
   - 从 `useAccessStore()` 读取 `accessToken`；非空时设置 `config.headers['satoken-admin'] = accessToken`（**裸 Token，禁止拼接 `Bearer `**）；
   - 从 `useTenantStore()` 读取 `activeTenantId`；写入 `config.headers['X-Tenant-Id'] = activeTenantId || '0'`；
   - 写入 `Accept-Language`。
2. **响应拦截器 1（Blob 双态 JSON 异常嗅探）**：
   - 当 `config.responseType === 'blob'` 且 `response.data instanceof Blob` 且响应头 `content-type` 匹配 `application/json` 时：
     读取 `await response.data.text()` 并解析 `Result<unknown>`，交由业务异常分发器抛出携带 `{ code, msg, traceId, data }` 的 `AdminApiError`，避免将后台报错 JSON 落地为损坏 `.xlsx`。
3. **响应拦截器 2（`Result<T>` 统一解包与业务状态码分发）**：
   - `config.responseReturn === 'raw'` 原样返回完整 `AxiosResponse`；
   - `config.responseReturn === 'body'` 原样返回后端 JSON 载荷；
   - 默认模式校验 `status >= 200 && status < 400` 且 `responseData?.code === 200` 时直接解包返回 `responseData.data`；
   - 若 `responseData?.code === 401 || responseData?.code === 101005`（未登录或令牌失效/被踢出）：调用单飞 `doReAuthenticate()` 后抛出 `AdminApiError`；
   - 若 `responseData?.code === 100002`（跨租户观察态目标租户失效）：**严禁注销登录态**，触发 `await tenantStore.handleHttpInvalidTenantSwitch(router)` 安全回退至 `'0'` 后抛出 `AdminApiError`；
   - 其余非 `200` 业务码：构造 `AdminApiError({ code, msg, traceId, data })` 抛出（保留 `data` 供 `101004` 读取 `lockType` 与 `remainSeconds`）。
4. **响应拦截器 3（HTTP 异常与防重复报错）**：
   - 若 HTTP 状态码为 `401`，同样触发单飞 `doReAuthenticate()`；
   - 对网络错误、超时（提示 `requestTimeout`）、`403`/`404`/`429`/`500` 及业务 `AdminApiError` 提取 `err.msg` 触发全局 `message.error`；支持自定义请求选项 `silentError?: boolean`（如登录页内联拦截 `101004` 倒计时时抑制重复全局 Toast）。

---

## 4. 认证、多租户 7 步强时序与动态路由守卫规格

### 4.1 `useAuthStore` 与 `useTenantStore` 契约

- **`apps/web-solid/src/store/auth.ts`**：
  - 持有 `tenantEnabled: Ref<boolean>`、`tenantEnabledKnown: Ref<boolean>`、`loginLoading: Ref<boolean>`、`passwordNeedsChange: Ref<boolean>`；
  - `login(payload)`：提交 `POST /admin/auth/login` ➔ 写入 `accessStore.setAccessToken(res.tokenValue)` ➔ 调用 `tenantStore.recordLoginTenant(res.tenantId, res.tenantName)` ➔ 拉取 `getAuthInfo()` 同步 `userStore.setUserInfo(...)`、`userStore.setUserRoles(profile.roles)`、`accessStore.setAccessCodes(profile.permissions)` 及 `tenantStore.initForUser(profile)` ➔ 跳转安全校验后的 `redirect` 或 `/dashboard`；
  - `clearLocalSession()`：单飞清 `accessToken`、`accessCodes`、`userInfo`、`userRoles`、重置动态路由与 `isAccessChecked = false`、调用 `tenantStore.resetLocalTenant()`、清空字典缓存、复位密码提醒忽略状态；
  - `logout(options?: { remote?: boolean; redirect?: string })`：`remote !== false` 时尽力调用 `POST /admin/auth/logout`（失败不阻断本地清理），随后执行 `clearLocalSession()`，在非登录页时携带白名单过滤后的单层 `redirect` 跳转 `/login`（保留 `#8417` 修复，避免登录页嵌套 `?redirect=`）。

- **`apps/web-solid/src/store/tenant.ts`**（1:1 对齐 [`ateng-solid-admin-web/src/stores/tenant.ts`](../../ateng-solid-admin-web/src/stores/tenant.ts) 状态机）：
  - 维护 `ownerTenantId`、`activeTenantId`（独立持久化于 `${namespace}-active-tenant-id`，默认 `'0'`）、`activeTenantName`、`tenantOptions`、`switching`、`guardInitDepth`、`recoveryPromise`；
  - **严格权限计算**：
    - `isSuperAdminTenantSwitchAllowed = authStore.tenantEnabled && ownerTenantId === '0' && userRoles.includes('super_admin')`；
    - `isObservingTenant = isSuperAdminTenantSwitchAllowed && activeTenantId !== '0'`；
    - 普通租户用户登录或 `initForUser` 时强制锁定 `activeTenantId === ownerTenantId`，单租户关闭时自动清除残留非 `'0'` 标识。
  - **切租户 7 步强时序（`switchTenant(targetTenantId)`）**：
    1. 更新 `activeTenantId` 与临时 `activeTenantName`；
    2. 清空全部动态字典与选项缓存（`dictStore.clearCache()`）；
    3. 调用 `@vben/stores` `useTabbarStore().closeOtherTabs(...)` 或清理全部非 `affixTab` 页签；
    4. 卸载已注册动态路由并重置 `accessStore.setIsAccessChecked(false)`；
    5. 通过 `Promise.allSettled` 等待 `authStore.fetchUserInfo()` 与动态路由重拉/重建（防止旧请求错峰污染）；
    6. 校验 `router.currentRoute.value.path` 是否仍在静态白名单或新租户菜单内，不可见时 `router.replace('/dashboard')`；
    7. 刷新 `activeTenantName`（若步骤 5 遇 `100002` 则调用 `recoverFromInvalidTenant()` 回退 `'0'`，遇其他网络错误且登录态有效则回滚原租户并重新加载原视图）。

### 4.2 路由配置、初始化守卫与动态路由转换

- **静态路由表（`src/router/routes/`）**：
  - `Root`（`BasicLayout`）下内置静态业务路由：`/dashboard`（`Dashboard`，`affixTab: true`，`keepAlive: true`）与 `/profile`（`Profile`，`hideInMenu: true`，`keepAlive: true`）；
  - 核心公共/异常路由：`/login`、`/403`（零菜单账号防死锁页：当登录用户 `hasAccessibleMenus === false` 且访问业务路径时落入此页，页面显式提供 `[退出登录]` 按钮）、`/:path(.*)*`（`NotFound`）。
- **路由守卫改造（`src/router/guard.ts`）**：
  - 首次加载或刷新时使用 `tenantStore.setGuardInitializationActive(true)` 包裹（`try / finally false`），防止 `info` 与 `routes` 并发遇 `100002` 时由 HTTP 拦截器抢先重复跳路由；
  - 拉取 `authStore.fetchUserInfo()` 后，显式调用 `tenantStore.initForUser(profile)`，并在 `isSuperAdminTenantSwitchAllowed` 时预加载租户选项；
  - 若生成后的动态路由为空（0 菜单账号）且目标路径非 `/dashboard`、`/profile`、`/403`，统一引导至 `/403`（或允许停留在受限工作台提示卡）。
- **动态路由转换器（`src/router/access.ts`）**：

| 后端 `RouteMenuVO` 字段 | 转换目标（VBen `RouteRecordStringComponent` / `RouteMeta`） | 边界与转换规则 |
| :--- | :--- | :--- |
| `menuType === 'F'` | **过滤不入路由表** | 仅 `'M'`（目录）与 `'C'`（菜单）入路由树 |
| `path` | `route.path` | 与后端保持一致（小写连字符）；若为外链则挂 `meta.link` 或 `meta.iframeSrc` |
| `name` | `route.name` | 保留 PascalCase，与页面 SFC `defineOptions({ name })` 一致，确保 `<KeepAlive>` 命中 |
| `component` | `route.component` | 目录 `'M'` 且无组件时映射 `'BasicLayout'`；菜单 `'C'` 映射如 `'system/user/index'` 交由 `import.meta.glob('../views/**/*.vue')` 解析 |
| `redirect` | `route.redirect` | 有值透传；目录节点无 `redirect` 时留空交由 VBen 自动指向首个可见子路由 |
| `title` | `meta.title` | 菜单显示标题 |
| `icon` | `meta.icon` | 经 `resolveVbenMenuIcon(icon)` 转换为 Iconify 字符串（`ep:*` 或透传 `prefix:name`） |
| `visible` | `meta.hideInMenu` | `visible === 1` 时为 `true`，否则 `false` |
| `keepAlive` | `meta.keepAlive` | 严格透传布尔值（操作日志/登录日志/在线会话为 `false`） |
| `sort` | `meta.order` | 升序排列数值 |
| `isExternal` | `meta.openInNewWindow` / `link` | `isExternal === true` 时按外链打开 |

---

## 5. VBen 原生表单/表格、双向图标、字典与 Excel 规格

### 5.1 `VxeTable` 与 `VbenForm` 全局适配（`src/adapter/`）

- **`apps/web-solid/src/adapter/vxe-table.ts`**：
  - `proxyConfig.response` 全局配置为：`{ result: 'records', total: 'total', list: 'records' }`；
  - 提供公共分页参数构造器 `toPageQuery(page, formValues, sorts)`：将 Vxe 分页 `{ currentPage, pageSize }` 与排序状态映射为后端契约 `{ current, size, sorts: [{ property, direction }] }`；
  - 全局注册自定义单元格渲染器：`CellDictTag`（消费字典类型与值渲染 `antdv-next` `Tag`）、`CellStatusTag`（`0` 正常 / `1` 停用）、`CellImage`、`CellCopyText`；
  - 默认 `border: false`、`round: true`、`showOverflow: true`、`columnConfig: { resizable: true }`，树形表格（角色菜单树、菜单列表、部门列表）统一启用 Vxe `treeConfig` 与原生自定义列工具栏。
- **`apps/web-solid/src/adapter/form.ts`**：
  - 全量注册 `antdv-next` 表单基础控件（`Input`、`InputPassword`、`InputNumber`、`Select`、`TreeSelect`、`RadioGroup`、`CheckboxGroup`、`Switch`、`DatePicker`、`RangePicker`、`Textarea`）；
  - 注册最小业务桥接组件：`DictSelect`、`DictRadioGroup`、`EnumSelect`、`MenuIconPicker`、`DeptTreeSelect`；
  - 遵循 [`ADR-0007`](../adr/0007-api-list-masking-and-detail-plaintext-contract.md)：表单弹窗/抽屉编辑始终拉取详情接口（`GET /{id}`）填充内存真明文，严禁将列表脱敏 `***` 回填至提交表单。

### 5.2 双向兼容图标解析器（`src/utils/icon.ts`）

- 后端 `ateng-solid-server/ateng-solid-system/src/main/resources/db/migration/system/` 下种子迁移脚本 `V1.0.1__system_init_seed.sql` 既有 16 个无前缀 Element Plus 图标：`Setting`、`User`、`UserFilled`、`Menu`、`OfficeBuilding`、`Postcard`、`Tools`、`Collection`、`Operation`、`Grid`、`Suitcase`、`Tickets`、`Monitor`、`Document`、`Key`、`Connection`。
- 引入 `@iconify-json/ep`（注册到 `@iconify/vue` 本地集合或 Iconify 离线集，保证无外网环境可用）：
  - **带冒号（如 `ep:user`、`lucide:shield`）**：原样透传给 VBen `VbenIcon`；
  - **带 `el-icon-` 前缀**：去掉前缀后按 kebab-case 规范化为 `ep:<kebab>`；
  - **无前缀 PascalCase / kebab-case（如 `OfficeBuilding`、`UserFilled`）**：通用正则转为 `ep:office-building`、`ep:user-filled`（并对极少数名称差异建立静态兜底表确保 16 个种子 100% 命中）；
  - **菜单编辑双向保护**：`MenuIconPicker` 默认展示与 `@atengk/element-plus` 一致的兼容图标名集合，编辑存量菜单时保留原始无前缀字符串，确保回切自研版 `admin-web` 后所有菜单图标完好。

### 5.3 静态枚举、动态字典标签映射与 Excel 导入导出

- **字典与枚举缓存（`src/utils/dict.ts`）**：
  - 封装 `useDictStore` / `DictCache`：按 `dictType` 缓存动态字典数据，按 `enumName` 缓存 `/admin/system/enums` 静态选项；支持并发相同键请求自动合并（In-flight dedupe），并在租户切换、登出及字典数据增删改后精确失效；
  - `sys_dict_data.tag_type` 映射表：

| 后端 `tag_type` | `antdv-next` `Tag` `color` / 语义 | 兜底默认 |
| :--- | :--- | :--- |
| `primary` | `processing`（主题蓝） | 是（默认态） |
| `success` | `success`（成功绿） | - |
| `warning` | `warning`（警示琥珀） | - |
| `danger` | `error`（危险红） | - |
| `info` | `default`（中性灰） | - |

- **Excel 原子导入导出桥接组件**：
  - 导出按钮统一经 `requestClient` 发起 `responseType: 'blob'` 请求，结合 `Content-Disposition` 文件名解析保存，4 段拦截器自动嗅探 JSON 错误；
  - 导入弹窗基于 `useVbenModal` + `antdv-next` `Upload`（`customRequest` 接管请求，禁用原生无鉴权 `action` URL），提交 `POST /admin/system/user/import`（`timeout: 120_000`）；收到 `ImportResultVO`（`totalCount` / `successCount` / `failCount` / `errors[]` / `feedbackToken`）后表格展示逐行失败原因，并提供通过 `requestClient` 带鉴权下载标红批注 `.xlsx` 的按钮。

### 5.4 品牌单源与原生偏好设置（`src/preferences.ts`）

- 引入透明背景蓝调三阶层叠 Favicon 规范（`apps/web-solid/public/favicon.svg`，明暗双态自适应），侧栏与登录页 Brand Lockup 字标统一为 `Ateng Solid`；
- `overridesPreferences` 固化核心默认值：`app.name` 读取 `VITE_APP_TITLE`、`app.accessMode: 'backend'`、`app.enableRefreshToken: false`、`app.locale: 'zh-CN'`、`app.defaultHomePath: '/dashboard'`、`theme.colorPrimary` 对齐 `#1d4ed8`、`copyright` 归属当前实例；
- 保留 VBen 原生偏好设置抽屉与 `vue-i18n`，**严禁**任何接口或租户切换动作动态覆盖实例品牌名与 Logo。

---

## 6. 根工作区脚本与 `.gitignore` 集成规格（M0 落地）

> 以下工作区集成配置已按 M0 规范实施完毕：

1. **[`.gitignore`](../../.gitignore)**：在子工程目录段追加 `/ateng-solid-admin-web-vben/`。
2. **[`scripts/workspace.sh`](../../scripts/workspace.sh)**：
   - 在 `REPOS` 数组追加 `"ateng-solid-admin-web-vben|https://github.com/atengk/ateng-solid-admin-web-vben.git"`；
   - **重要避坑（`sync-tools` / `check-tools`）**：当前 `sync_tools()` 与 `check_tools()` 对 `REPOS` 中每个仓强制分发并校验 `CUSTOMIZE_COMMON_FILES`（`scripts/customize*`）。在 `M3` 尚未实现 `scripts/customize/adapters/admin-web-vben.mjs` 前，须为无单仓定制适配器（`get_repo_adapter_file` 返回空且目标未接入定制器）的子仓设计显式跳过逻辑（或维护独立 `CUSTOMIZE_REPOS` 列表），防止 `M0` 执行 `workspace.sh init` / `check-tools` 时误报 `缺少单仓定制工具`。
3. **[`scripts/solid.sh`](../../scripts/solid.sh)**：
   - 新增变量 `ADMIN_WEB_VBEN_DIR="$ROOT_DIR/ateng-solid-admin-web-vben"` 与 `OPT_WEB_TARGET="admin-web"`（`--web <admin-web|vben>`）；
   - 目标参数支持 `admin-web-vben`（兼容别名 `vben`），`start` / `stop` / `restart` / `status` / `logs` / `build` / `check` 全子命令对等支持；
   - `solid.sh start` 默认目标 `all` 保持启动 **`server + admin-web`**，传 `--web vben` 时启动 **`server + admin-web-vben`**；
   - PID / Meta / 日志隔离至 `tmp/run/admin-web-vben.{pid,meta}` 与 `logs/admin-web-vben.log`，端口默认按 `ADMIN_WEB_VBEN_DIR/apps/web-solid/.env.{local,development}` 的 `VITE_PORT` 或 `28001` 解析；
   - `build` / `check` 调用根目录 `pnpm build` 或四合一命令 `pnpm typecheck && pnpm lint && pnpm test && pnpm build`。

---

## 7. 四合一门禁与核心适配层离线 Vitest 验收矩阵

除全仓 `pnpm typecheck && pnpm lint && pnpm build` 外，Vitest（`happy-dom`，`vi.mock` 零外部网络）必须覆盖以下核心适配测试文件与断言：

| 测试文件 | 覆盖目标与必验断言 | 所属阶段 |
| :--- | :--- | :---: |
| `apps/web-solid/src/api/__tests__/request.spec.ts` | 注入裸 `satoken-admin`（无 `Bearer `）与 `X-Tenant-Id`；`code=200` 解包 `data`；`401`/`101005` 触发单飞登出；`100002` 触发租户回退 `'0'` 且不断登录态；Blob JSON 错误双态嗅探；`importUsers` 超时 `120_000` | `M1` |
| `packages/effects/access/src/__tests__/solid-access.spec.ts` | `*:*:*` 通配符与 `super_admin` 全放行；`'admin'` 角色**不免检**；`v-access:role` 与 `v-access:code` 在 `backend` 模式下均准确生效 | `M1` |
| `apps/web-solid/src/store/__tests__/tenant.spec.ts` | `tenantEnabled=false` 强制锁 `'0'`；普通用户禁止写入非归属 `tenantId`；超管切租户 7 步强时序（清字典 ➔ 关页签 ➔ 卸路由 ➔ 重拉并发等待 ➔ 路由校准 ➔ 刷名称）；`100002` 回退与非 `100002` 异常回滚 | `M1` |
| `apps/web-solid/src/router/__tests__/route-transform.spec.ts` | `M`/`C`/`F` 过滤、雪花 `string` ID 保持、`component` glob 解析、`visible=1` 映射 `hideInMenu`、`keepAlive` 与外链映射、0 菜单账号引导 `/403` 防死锁 | `M1` |
| `apps/web-solid/src/utils/__tests__/icon.spec.ts` | `V1.0.1` 种子全部 16 个无前缀图标 ➔ `ep:*` 转换命中；`el-icon-*` 与标准 `ep:*`/`lucide:*` 透传；空值安全 | `M1` |
| `apps/web-solid/src/utils/__tests__/dict.spec.ts` | 并发相同 `dictType` 去重；静态枚举 `/admin/system/enums` 缓存；`tag_type` 5 色映射兜底；切租户清空缓存 | `M2` |
| `apps/web-solid/src/adapter/__tests__/vxe-adapter.spec.ts` | `buildPageQuery` 分页排序转换（`current`/`size`/`sorts`）及 `records`/`total` 空安全解包兜底 `[]` | `M2` |

---

## 8. M0 ~ M3 工程化 Ticket 拆分表与建仓前确认项

### 8.1 分阶段工单拆解（统一挂靠 `-R atengk/ateng-solid`，前缀 `[admin-web-vben]`）

| 里程碑 | 工单序号与标题 | 核心范围与关键依赖 | 验收完成标准 |
| :---: | :--- | :--- | :--- |
| **M0** | `[admin-web-vben] M0-1 建仓与 Detach 裁剪 VBen a15f3bcb 骨架` | 创建 `atengk/ateng-solid-admin-web-vben`（`main`+`dev`）；拉取 `a15f3bcb`；按第 2 章裁剪冗余 apps/docs 并收敛为 `apps/web-solid`；修正端口 `28001` 与 `/admin` 代理 | `pnpm install`、`pnpm typecheck`、`pnpm lint`、`pnpm test`、`pnpm build` 在 `dev` 首次跑绿 |
| **M0** | `[admin-web-vben] M0-2 同步开源治理、Hooks、CI 与 AI 文档基线` | 按第 1 章对齐 `CODE_OF_CONDUCT.md`、`CONTRIBUTING.md`、`SECURITY.md`、`LICENSE`+`NOTICE`、`CONTEXT.md`、`llms.txt`、`AGENTS.md`、`.githooks/*`、`.github/*`、`scripts/{commit,release}.sh` | `pre-commit` / `pre-push` 激活可运行；GitHub CI 在 `dev` 分支首跑通过 |
| **M0** | `[admin-web-vben] M0-3 根工作区脚本与 .gitignore 集成` | 更新 `.gitignore`、`scripts/workspace.sh`（含 `sync-tools` 豁免守卫）、`scripts/solid.sh`（`admin-web-vben`/`vben` 目标与 `--web vben`） | `workspace.sh status/check-rules/check-tools` 全绿；`solid.sh check admin-web-vben` 与 `start admin-web-vben` 正常启动停止 |
| **M1** | `[admin-web-vben] M1-1 请求客户端、12 域强类型 API 与 @vben/access 通配增强` | 落地 `request.ts` 4 段拦截链、12 域 `src/api/*` 契约与 `packages/effects/access` 2 处修复；通过 `request.spec.ts` 与 `solid-access.spec.ts` | 四合一门禁全绿，单测覆盖全部协议与通配分支 |
| **M1** | `[admin-web-vben] M1-2 登录舞台、图形验证码与锁定倒计时` | 基于 `AuthenticationLogin` + `useVbenForm` 对接 `/admin/auth/captcha` 与 `login`、`tenantEnabled` 条件显示与 `101004` 倒计时 | 前后端联调可用平台超管与租户账号正常登录与锁定提示 |
| **M1** | `[admin-web-vben] M1-3 多租户 7 步状态机、观察态警示条与顶栏切换器` | 落地 `useTenantStore`、`TenantSwitcher`、`TenantObserveBanner`、`100002` 单飞恢复；通过 `tenant.spec.ts` | 切换租户无旧态残留、关闭租户开关隐藏入口、`100002` 自动回退 `'0'` |
| **M1** | `[admin-web-vben] M1-4 动态路由转换、双向图标、/dashboard 与 /profile` | 落地 `access.ts`、`guard.ts`、`icon.ts`、工作台（改密引导+动态快捷入口+0 菜单 `/403` 防死锁）与个人中心（资料+头像+改密）；通过 `route-transform.spec.ts` & `icon.spec.ts` | 4 目录 12 菜单种子图标全部渲染正确；四合一全绿 |
| **M1** | `[admin-web-vben] M1-5 Vben 原生表格/表单适配器、字典缓存与 Excel 桥接` | 落地 `vxe-table.ts`、`form.ts`、`dict.ts`（含 `tag_type` 映射）与 Excel 导入批注组件；通过 `dict.spec.ts` & `vxe-adapter.spec.ts` | 具备 M2 业务页零阻塞开发脚手架 |
| **M2** | `[admin-web-vben] M2-1 组织权限域 5 页（用户/角色/菜单/部门/岗位）` | 对等实现用户（部门树+导入批注/导出+精确手机号）、角色（菜单树+5 级 `@DataScope`）、菜单（双向图标兼容+即时刷新路由）、部门（防自环+负责人搜索）、岗位 | 对接 `ateng-solid-server` 全链路功能与权限验证通过 |
| **M2** | `[admin-web-vben] M2-2 多租户与配置域 4 页（租户/租户套餐/字典/参数）` | 对等实现租户（新建凭据弹窗）、租户套餐（`shrink-preview` 裁剪预览）、字典（双面板+`tag_type` 实时预览+`isDefault` 互斥）、参数（内置只读与密码规则） | 租户与非租户双态下边界全部验证通过 |
| **M2** | `[admin-web-vben] M2-3 审计安全域 3 页（操作日志/登录日志/在线会话）` | 对等实现只读分页、操作日志详情抽屉 JSON 美化与 `traceId` 复制、在线会话强退与 `currentSession` 禁退 | 12 模块 100% 对等闭环 |
| **M2** | `[admin-web-vben] M2-4 全量端到端冒烟与 1:1 文档沉淀` | 对接单体与 Cloud 网关双模式后端完成 12 模块冒烟；按五维模板 1:1 沉淀子仓 `README.md`、`CONTEXT.md`、`llms.txt` 与 Specs | 四合一全绿 + 文档保真 10 项自检全过 |
| **M3** | `[admin-web-vben] M3-1 白标脱壳引擎 VBen 适配器与管理端二选一支持` | 按 [`scaffold-customization-spec.md`](./scaffold-customization-spec.md) 新增 `scripts/customize/adapters/admin-web-vben.mjs` 及残留/底座哨兵扫描 | 脱壳引擎双端单测与 `full`/`brand` 双档全绿 |
