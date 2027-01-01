# 第六阶段详细实施规格 — Spec 14D：门户工作区纳管、Compose Profile 交付、32 档真 SSR E2E、脚手架脱壳 `v1.6` 与全仓文档收口

> **文档状态**：`已完成工程交付与全仓 1:1 文档收口`（追踪规格单：[`atengk/ateng-solid#477`](https://github.com/atengk/ateng-solid/issues/477)，垂直切片子工单 `T1 ~ T8`：`#478`、`#479`、`#481 ~ #486` 全部闭环交付至 `dev`；依据 [`AGENTS.md`](../../AGENTS.md) 重型任务门禁，由 [`第六阶段架构总蓝图`](./phase6-portal-blueprint.md) 与 [`ADR-0016`](../adr/0016-enterprise-portal-react-ssr-and-cms-architecture.md) 向下展开；前置 [`Spec 14A`](./phase6-spec14a-ext-portal-and-admin.md) ~ [`Spec 14C`](./phase6-spec14c-portal-web-features-and-seo.md) 与本期 `Spec 14D` 已全部完成工程交付与全仓 1:1 文档拉平，上游三大底座 `ateng-boot 1.3.0` / `ateng-cloud 1.3.0` / `ateng-ui 1.3.0` 零底座改造；完整自动化 E2E/回归测试按需触发，第 7 章公网 HTTPS 双跳反代与 SEO 抓取验真见 [`ateng-solid-portal-web/docs/deployment.md`](../../ateng-solid-portal-web/docs/deployment.md) 人工签收清单）。
>
> **上游蓝图、ADR 与领域真源**：
> - [第六阶段企业官网与内容门户架构总蓝图](./phase6-portal-blueprint.md)
> - [`Spec 14A`（后端单一扩展 `ateng-solid-ext-portal` 与双轨管理端治理面）](./phase6-spec14a-ext-portal-and-admin.md) · [`Spec 14B`（`ateng-solid-portal-web` 独立建仓与 SSR 安全底盘）](./phase6-spec14b-portal-web-repo-and-ssr-chassis.md) · [`Spec 14C`（全量门户业务闭环、零反射真 SEO 与 VBen 纠偏）](./phase6-spec14c-portal-web-features-and-seo.md)
> - [`Spec 13E`（第五阶段工作区纳管、E2E 与脱壳 `v1.5` 参考范式）](./phase5-spec13e-workspace-e2e-and-customize.md) · [`scaffold-customization-spec.md`（脚手架脱壳定制规格）](./scaffold-customization-spec.md)
> - [`ADR-0008`（脚手架脱壳与架构形态裁剪）](../adr/0008-scaffold-customization-and-agent-handoff.md) · [`ADR-0009`（统一低冲突端口规划 · 划拨 `28004`）](../adr/0009-unified-low-conflict-port-scheme.md) · [`ADR-0011`（根工作区双驱动 E2E 测试）](../adr/0011-workspace-dual-driven-e2e-testing.md) · [`ADR-0012`（容器交付与双仓发布规范）](../adr/0012-container-delivery-and-dual-registry-release.md) · [`ADR-0016`（企业官网门户 React SSR 与 `ext-portal` 架构决策）](../adr/0016-enterprise-portal-react-ssr-and-cms-architecture.md)
> - [`e2e/CONTEXT.md`](../../e2e/CONTEXT.md) · [`ateng-solid-portal-web/CONTEXT.md`](../../ateng-solid-portal-web/CONTEXT.md) · [`ateng-solid-server/ateng-solid-ext-portal/CONTEXT.md`](../../ateng-solid-server/ateng-solid-ext-portal/CONTEXT.md) · [`contracts.md`](../agents/contracts.md) · [`documentation-specification.md`](../agents/documentation-specification.md) · [`工作区脚本、容器、E2E 与脱壳 v1.6 一手调研`](./_research/phase6-portal-workspace-and-customize-seams.md)

---

## 1. 范围收敛、领域词汇修订、克制 ADR 边界与明确非目标

### 1.1 本期交付范围（Spec 14D）

在 `Spec 14A ~ 14C` 全部完成代码与 1:1 文档收口的基础上，本期作为第六阶段收官规格，一次性闭环 **6 大板块**：

1. **Track 1 跨仓最小源头收口与真缺陷堵漏（`ateng-solid-portal-web` & `ateng-solid-admin-web` & 共享资产基线）**：补齐门户静态兜底图标槽位（`public/favicon.svg` + `BRAND_CONFIG.faviconSrc` + `app/root.tsx` 回退）并修复 `BrandMark.tsx` 503 静态兜底态跳过自定义 Logo 的缺口；加固 `server/env.ts` 对无值 `--host` 与宿主 `HOSTNAME` 的健壮解析；消除 `test/server/*.test.ts` 11 处改品牌名或 `storagePrefix` 即误红的单测假阳性与样式注释硬编码；为 `admin-web` 的 `extensionArchitecture.spec.ts` 补齐 `EXT:PORTAL_CFG` 围栏；在脱壳清单将 VBen 端 `markdown-it` 与 `dompurify` 从 `ai` 专属升格为第 5 项共享底座引用计数资产（`vben-markdown-sanitize`，`owners: ['ai', 'portal']`），根治单裁 `ai` 保留 `portal` 击穿 VBen 构建的隐蔽缺陷。
2. **工作区 7 仓运维、全栈运行时托管与根仓 Compose Profile 交付（`scripts/workspace.sh`、`scripts/solid.sh`、`deploy/compose/`）**：在 `workspace.sh` 的 `get_repo_adapter_file()` 挂接第 7 仓 `ateng-solid-portal-web` ➔ `adapters/portal-web.mjs`；在 `solid.sh` 纳管 `portal-web`（别名 `portal`，端口 `28004`，纯环境变量 `HOST`/`PORT`/`API_UPSTREAM` 启动避开无值 `--host` 崩溃，`build/server-entry.mjs` 存在性校验 + TCP 与 HTTP `/healthz` `200` 二次探活，维持 `start all`/`build all` 低内存基线），并接入 `ext_portal` 后端参数、秒级定时覆写与 `ensure_test_portal_web_running()`（默认 `E2E_PORTAL_RUN_MODE=preview` + `PORTAL_CACHE_TTL_MS=0`）；在根仓 `deploy/compose/{compose.yaml,compose.cloud.yaml,.env.example,deploy.sh}` 接入 `portal-web` 服务（`profiles: ["portal"]`）及显式 `COMPOSE_PROFILES` 感知守卫，防止 `release.yml` 远端 SSH 执行 `deploy.sh update portal-web` 绕过 Profile 误拉起未启用容器。
3. **根仓 `e2e/` 升至 32 档真 SSR + 离线多租户与四扩展协作验收**：保持纯 Node 22 + Playwright 单引擎与零外部 DNS 依赖，新增 `portalWebUrl`（默认 `http://localhost:28004`）与 `createPortalPage` 夹具（基于 `127.0.0.1:28004` + `X-Forwarded-Host` 离线模拟多租户自定义域名）；新增 `--suite ext-portal`（零启动 `28004`，专注后端 `ext-portal` + 双轨管理端 6 视图治理与协议）与双切片聚合 `--suite portal`（实启 `28004`：Slice 1 `@portal-core` 覆盖裸 HTTP 真 SSR/SEO/转义 JSON-LD/`sitemap.xml`/`robots.txt`、双管理端发文秒级可见、`ptk_` 草稿预览、经 `RedisProbe` 读取真实验证码的五层留资防刷与多租户隔离/停用拦截/未知域名 `404` 零反射；Slice 2 `@portal-collab` 联合启用 `ext-notice`/`ext-message`/`ext-audit-diff`/`ext-i18n` 并复用 `message-webhook-mock-receiver` 验证全部 4 项 SPI 弱联动）；同步补齐 `smoke.spec.ts` / `cloud-parity.spec.ts` 的 `ext=off` 纯内核守卫与 `all` 排除清单。
4. **脚手架白标脱壳引擎升级 `SCHEMA_VERSION = '1.6'` 与 `adapters/portal-web.mjs`**：新增 `portalWebVariant: 'portal' | 'none'`、六端禁全 `none`、`single-portal-web` 前置正交探测（排第 6 位，严格置于 `single-admin-web` 之前）、3 项门户覆写标识（`portalWebRepoName`/`portalSiteTitle`/`portalPublicOrigin`，`full` 未传 `portalPublicOrigin` 留空 `""` 守住零反射 SEO 基线）、显式 `--portal-web portal` 强校 `portal` 扩展与历史清单 `<= 1.5`/老 CLI 双重隐式收敛（护航 `REAL-EXT-1 ~ 50` 零击穿）；登记第 23 项官方扩展 `portal` 与第 5 项 VBen 共享资产 `vben-markdown-sanitize`；放宽根仓 `deploy/compose/` 留存至 `keepServer && (keepAdminWeb || keepAdminWebVben || keepPortalWeb)`，且 `server + portal-web`（`adminWebVariant=none`）场景自动移除 `profiles: ["portal"]` 实现开箱直起；补齐 `PORTAL_WEB_ANCHORS`、`guards.mjs` / `fs-ops.mjs`、双模板联动、`--keep-e2e` 细粒度门户套件联动、`--verify` 门户四合一门禁，并落地 **`REAL-EXT-51 ~ 54`** 真实副本回归。
5. **生产反代/SEO 部署手册与全仓 1:1 文档一次性拉平**：新建 `ateng-solid-portal-web/docs/deployment.md`，系统沉淀单应用/根仓 Compose `profiles: ["portal"]` 启用、外层 HTTPS 反代（Nginx/Caddy）与双跳真实 IP 限流配置、多租户自定义域名 DNS/TLS 绑定与公网 SEO/社媒卡片人工签收清单；同步一次性 1:1 拉平 7 子仓与根仓门面、Specs、Scripts、Customize、E2E、Skill 与 4 份 ADR 交付态（并修正蓝图第 228 行环境变量笔误为真源 `SOLID_EXT_PORTAL_ENABLED`）。
6. **公网生产环境非阻塞人工签收清单**：明确自动化离线门禁与黑盒 E2E 之外需在真实公网域名、HTTPS 证书与搜索引擎站长平台完成的人工核验边界。

### 1.2 领域词汇修订

- [`ateng-solid-portal-web/CONTEXT.md`](../../ateng-solid-portal-web/CONTEXT.md) 既有 7 项规范术语（站点主机标识、路由作用域、受控同源代理、安全内容管线、结构化区块、静态兜底品牌 vs 运行态站点品牌、权威公网基址）与 [`ateng-solid-server/ateng-solid-ext-portal/CONTEXT.md`](../../ateng-solid-server/ateng-solid-ext-portal/CONTEXT.md) 既有 8 项规范术语已完整覆盖第六阶段门户业务域，**零新增**。
- [`e2e/CONTEXT.md`](../../e2e/CONTEXT.md) 保持纯领域词汇表形态，已就地微调 **「全端协同验证 (Cross-Client Collaborative Verification)」** 定义，补充纳入“对外企业官网门户界面”。

### 1.3 克制 ADR 边界

本期属既有系统级架构决策的工程落地收口，**不新建 `ADR-0017`**，仅在收口阶段（`T8`）增量回写以下 4 份既有 ADR 及索引 [`docs/adr/README.md`](../adr/README.md)：

- [`ADR-0008`](../adr/0008-scaffold-customization-and-agent-handoff.md)：增量登记 `SCHEMA_VERSION = '1.6'`、`portalWebVariant` / `single-portal-web` 前置正交探测、历史清单 `<= 1.5` 与老 CLI 双重隐式收敛、`PORTAL_PUBLIC_ORIGIN` 留空零反射默认、第 23 项 `portal` 扩展与第 5 项 VBen 共享资产 `vben-markdown-sanitize`、根仓 `deploy/compose/` 留存放宽及 `server + portal-web` 去 Profile 规则、`PORTAL_WEB_ANCHORS`、`--verify` 门户四合一、`REAL-EXT-51 ~ 54` 与 7 子仓单仓工具分发。
- [`ADR-0011`](../adr/0011-workspace-dual-driven-e2e-testing.md)：增量登记 32 档体系、`--suite ext-portal`（零启动 `28004`）与双切片聚合 `--suite portal`（默认 `preview + PORTAL_CACHE_TTL_MS=0` 实启 `28004`、经 `RedisProbe` 读取真实验证码的五层留资闭环、`PT2S` 秒级调度覆写、离线 `X-Forwarded-Host` 多租户与四扩展 SPI 弱联动）以及 `ext=off` 纯内核防回归增量。
- [`ADR-0012`](../adr/0012-container-delivery-and-dual-registry-release.md)：增量登记根仓全栈 Compose 的 `portal-web` `profiles: ["portal"]` 按需启用、`deploy.sh` 显式 `COMPOSE_PROFILES` 解析与未激活时 `update portal-web` 静默跳过守卫，以及双跳反代真实 IP 配置契约。
- [`ADR-0016`](../adr/0016-enterprise-portal-react-ssr-and-cms-architecture.md)：刷新第六阶段全量交付态，补充 `Spec 14D` 实证校准注记（真实主开关名 `SOLID_EXT_PORTAL_ENABLED`、VBen `markdown-it`/`dompurify` 共享引用计数、静态兜底 `public/favicon.svg` 与 503 自定义 Logo 槽位、`server + portal-web` 单前端去 Profile 及 `REAL-EXT-51 ~ 54` 回归编号）。

### 1.4 明确非目标（Out of Scope）

1. **严禁修改三大上游底座源码**：`ateng-boot 1.3.0`、`ateng-cloud 1.3.0` 与 `ateng-ui 1.3.0` 保持零改动、已锁版状态。
2. **零改动后端 `ext-portal` 业务接口契约与双轨管理端业务页面**：`Spec 14A` 与 `Spec 14C` 已完成 12 项公开契约与双轨 6 视图 1:1 对齐，本期仅在 `admin-web` 架构单测补齐 `EXT:PORTAL_CFG` 裁剪围栏，不改写后端业务接口或双管理端交互逻辑。
3. **不向 `e2e/` 引入外部通配 DNS 或宿主机 `/etc/hosts` 修改**：多租户自定义域名验收全部通过回环 `127.0.0.1:28004` + `X-Forwarded-Host` 与后端 `allow-local-test-domains=true` 离线确定性完成。
4. **不新增外部自建 Node 基础镜像仓库**：继续沿用参数化官方 `${BASE_IMAGE_REGISTRY}/library/node:22-alpine`（Dockerfile 内建 UID `1001` 非 root），`PROTECTED_BASE_IMAGE_REGEX` 无需额外扩充。
5. **不向纯 Node 22 脱壳引擎引入第三方 npm 依赖或图像缩放库**：`--logo` / `--favicon` 保持零依赖单源拷贝与矢量 SVG 生成。
6. **真实公网域名备案、TLS 证书签发与搜索引擎站长平台抓取收录验证不阻塞自动化关单**：统一归口第 7 章非阻塞人工签收清单与 `ateng-solid-portal-web/docs/deployment.md`。

---

## 2. Track 1 跨仓最小源头收口与真缺陷堵漏

为确保 `solid.sh` 运行托管、`e2e/` 双态验收与 `adapters/portal-web.mjs` 脱壳换标/裁剪任意扩展组合后 100% 无构建击穿或假阳性失败，前置完成 **5 项最小源头收口**（零新增 npm 依赖、零运行态协议漂移）：

### 2.1 `ateng-solid-portal-web` 静态兜底图标与 503 自定义 Logo 槽位
- **源码实证缺口**：[`ateng-solid-portal-web`](../../ateng-solid-portal-web) 当前缺少 `public/` 目录与默认 `favicon.svg`，[`app/root.tsx`](../../ateng-solid-portal-web/app/root.tsx) 仅在后端返回 `bootstrap.faviconUrl` 时才输出 `<link rel="icon">`，且 [`app/components/BrandMark.tsx`](../../ateng-solid-portal-web/app/components/BrandMark.tsx) 在 `forceStaticFallback=true`（503 维护/离线兜底页）跳过了 `BRAND_CONFIG.markMode === 'custom'` 渲染分支，导致脱壳传入 `--logo` / `--favicon` 后兜底态不生效。
- **收口要求**：
  1. 新建 `ateng-solid-portal-web/public/favicon.svg`（Precision Slate & Cobalt 默认三阶精密基座矢量图标，Vite 构建自动拷贝至 `build/client/favicon.svg` 并由 Express 生产态与开发态同源直出）；
  2. 在 [`app/config/brand.ts`](../../ateng-solid-portal-web/app/config/brand.ts) 的 `StaticBrandConfig` 与 `BRAND_CONFIG` 增补 `readonly faviconSrc: string`（原厂默认值 `'/favicon.svg'`），统一兼容脱壳传入 `.svg`/`.png`/`.webp`/`.ico` 任意格式 `--favicon`；
  3. 更新 [`app/root.tsx`](../../ateng-solid-portal-web/app/root.tsx)：`const effectiveFaviconUrl = sanitizeSafeUrl(bootstrap?.faviconUrl, 'src') ?? sanitizeSafeUrl(BRAND_CONFIG.faviconSrc, 'src');`，确保后端未配置站点图标或处于 503 兜底态时仍输出稳定 `<link rel="icon">`;
  4. 更新 [`app/components/BrandMark.tsx`](../../ateng-solid-portal-web/app/components/BrandMark.tsx)：将 `if (!forceStaticFallback && BRAND_CONFIG.markMode === 'custom')` 修正为 `if (BRAND_CONFIG.markMode === 'custom')`，确保 503 静态兜底页正确渲染白标自定义的 `BRAND_CONFIG.customLogoSrc`（安全经 `sanitizeSafeUrl(..., 'src')` 校验），无图时仍遵循 `monogram` / `default` 降级链。

### 2.2 `ateng-solid-portal-web/server/env.ts` CLI `--host` 与宿主 `HOSTNAME` 健壮性加固
- **源码实证缺口**：[`server/env.ts`](../../ateng-solid-portal-web/server/env.ts) 的 `extractCliOption(argv, ['--host'])` 在收到无值 `--host` 紧跟 `--port 28004` 时会把 `'--port'` 当作主机名导致 `app.listen` 崩溃；且 `env.HOST || env.HOSTNAME` 在 Linux/macOS/Git Bash 宿主机容易被系统自带机器名环境变量 `HOSTNAME` 劫持。
- **收口要求**：
  1. 在 `extractCliOption` 中当 `token === name` 且下一项缺失或以 `-` 开头时，不吞并下一个选项标志（对 `--host` 标志型传入识别为 `'0.0.0.0'`，对 `--port`/`-p` 缺失值返回 `undefined`）；
  2. 在 `test/server/chassis.test.ts` 增补无值 `--host --port 28004` 与显式 `HOST=127.0.0.1` 优先级覆盖单测；
  3. 配合 `scripts/solid.sh` 启动 `portal-web` 时显式透传 `HOST`/`PORT`/`API_UPSTREAM`，双保险规避宿主 `HOSTNAME` 劫持。

### 2.3 `ateng-solid-portal-web` 11 处单测假阳性与样式头部注释去硬编码
将以下随 `brandShortName` / `storagePrefix` 脱壳改写即误红或命中残留扫描的硬编码全部改为动态引用单源常量或中性测试文案：
1. [`test/server/error-matrix-and-theme.test.ts`](../../ateng-solid-portal-web/test/server/error-matrix-and-theme.test.ts)：
   - `buildThemeInitScript()` 断言改用 `PORTAL_THEME_STORAGE_KEY` 替代硬编码 `'solid-portal:color-mode'`；
   - 测试 Cookie 请求头改用 `${PORTAL_THEME_STORAGE_KEY}=dark`；
   - 5 处 `unknownHtml` / `disabledHtml` / `maintHtml` / `offHtml` / 断连 `html` 断言改用 `BRAND_CONFIG.shortName` 替代硬编码 `'Ateng Solid'`；
2. [`test/server/chassis.test.ts`](../../ateng-solid-portal-web/test/server/chassis.test.ts)：2 处测试桩 HTML 与断言改用中性品牌 `'Portal Test Shell'`；
3. [`test/server/home-blocks-ssr.test.ts`](../../ateng-solid-portal-web/test/server/home-blocks-ssr.test.ts)：硬编码框架文案负向断言改为同时校验 `BRAND_CONFIG.shortName` 与 `'同源双装配'`；
4. [`test/server/cache-and-api.test.ts`](../../ateng-solid-portal-web/test/server/cache-and-api.test.ts)：示例 `siteName` 改用中性示例 `'Demo Portal'`；
5. [`app/styles/tokens.css`](../../ateng-solid-portal-web/app/styles/tokens.css) 与 [`app/styles/markdown.css`](../../ateng-solid-portal-web/app/styles/markdown.css)：顶部注释中的 `Ateng Solid Portal Web` 保持中性或在脱壳适配器替换清单中同步更新，确保 `scanResiduals` 零误报。

### 2.4 `ateng-solid-admin-web` `extensionArchitecture.spec.ts` 补齐 `EXT:PORTAL_CFG` 围栏
- **源码实证缺口**：[`ateng-solid-admin-web/tests/extensions/extensionArchitecture.spec.ts`](../../ateng-solid-admin-web/tests/extensions/extensionArchitecture.spec.ts) 中存在 6 处 `ext-portal` 视图路径映射断言（`#L128-L145`）与独立测试块 `isolates @atengk/editor-vue strictly inside ext-portal...`（`#L480-L494`），尚未包裹裁剪围栏。
- **收口要求**：用 `// === EXT:PORTAL_CFG:START ===` ~ `// === EXT:PORTAL_CFG:END ===` 精确包裹 `ext-portal` 视图路径映射断言与 `@atengk/editor-vue` 隔离测试两段门户专属代码，并在 `extensions-manifest.mjs` 的 `portal.adminWeb.jsMarkerBlocks` 登记，确保裁掉 `portal` 扩展时移除 `@atengk/editor-vue` 与 `ext-portal` 全部测试引用且 `pnpm test` 全绿。

### 2.5 VBen 端 `markdown-it` / `dompurify` 升格为第 5 项 `SHARED_FOUNDATION_ASSETS`（关键缺陷防护）
- **源码实证缺口**：现行 [`scripts/customize/extensions-manifest.mjs`](../../scripts/customize/extensions-manifest.mjs) 将 `packageDependencies: ['markdown-it', 'dompurify']` 与 `cspellWords: ['dompurify']` 挂在 `ai` 扩展的 `adminWebVben` 独占资产下；但 `Spec 14A` 中 VBen 端 `ext-portal`（`portal-helper.ts` 与 `portal-markdown-editor.vue`）同样复用这两项依赖。一旦下游选择 `--extensions portal`（未选 `ai`），裁剪引擎会物理删去 `markdown-it`、`dompurify` 与 `pnpm-workspace.yaml` catalog 条目，直接导致 VBen 端编译失败。
- **收口要求（归属 `T5` 同步落地）**：
  1. 在 `SHARED_FOUNDATION_ASSETS` 新增第 5 项共享资产 **`vben-markdown-sanitize`**（`owners: ['ai', 'portal']`、`adminWebVbenPackageDependencies: ['markdown-it', 'dompurify']`、`adminWebVbenCspellWords: ['dompurify']`）；
  2. 将 `markdown-it`、`dompurify` 与 `'dompurify'` 词条从 `ai.adminWebVben` 迁移至该共享资产；扩展 `normalizeSharedFoundationAssets`、`pruneFrontendExtensionAssets` 与 `adapters/admin-web-vben.mjs` 的 `cspell.json` 清理逻辑，确保**仅当 `ai` 与 `portal` 同时未选（引用计数归零）时**才移除这两项依赖与 `dompurify` 拼写词条；
  3. 同步更新既有 `extensions-pruning.test.mjs` 对 `aiSpec.adminWebVben` 的断言，并在 `REAL-EXT-51` 补全 `ai` × `portal` 四态交叉裁剪验证。

---

## 3. 工作区 7 仓运维、全栈脚本托管与根仓 Compose Profile 交付

### 3.1 `scripts/workspace.sh` 第 7 仓工具分发挂接
`Spec 14B` 已完成 `REPOS` 第 7 仓登记与 `sync-rules` 规约同步；本期补齐最后 1 处挂接：

| 文件与位置 | 精确改动 |
| :--- | :--- |
| [`scripts/workspace.sh`](../../scripts/workspace.sh) `get_repo_adapter_file()` | 追加 `ateng-solid-portal-web) printf '%s\n' "scripts/customize/adapters/portal-web.mjs" ;;`，正式将第 7 仓纳入 `sync-tools` / `check-tools` 七子仓单向分发与防漂移校验矩阵（`ateng-solid-portal-web/eslint.config.mjs` 与 `test/guards/eslint-bans.test.ts` 已预先排除 `scripts/customize/**`） |

### 3.2 `scripts/solid.sh` 纳管 `portal-web` 与 E2E 后端/门户联调契约
直接复用既有 `web_*` 函数族与 Bash 3.2 兼容 `KEY=VALUE` 命名参数机制，新增精准 SSR 支持点（并同步在 [`scripts/customize/templates/runtime-and-deploy.mjs`](../../scripts/customize/templates/runtime-and-deploy.mjs) 的 `renderWorkspaceRuntimeSh` 按 `id.keepPortalWeb` 1:1 对称生成与裁剪）：

| 改造锚点 | 精确行为契约 |
| :--- | :--- |
| **路径与目标归一化** | 新增 `PORTAL_WEB_DIR="$ROOT_DIR/ateng-solid-portal-web"`；`normalize_target` 与 `parse_args` 支持目标 **`portal-web`** 及别名 **`portal`**；`validate_runtime_args` 将 `portal-web` 纳入 `--web-args`/`--` 端口冲突拦截（同时拦截 `--port`/`--port=*`/`-p`/`-p=*`/`--host`/`--host=*`） |
| **`web_*_for` 路由表** | 6 个路由函数全部追加 `portal-web)` 分支：目录 `$PORTAL_WEB_DIR`、仓名 `ateng-solid-portal-web`、env 目录 `$PORTAL_WEB_DIR`、产物目录 **`$PORTAL_WEB_DIR/build`**、默认端口 **`28004`**、状态键 **`portal-web`** |
| **端口与上游解析** | `resolve_web_port "portal-web"` 优先读 `.env.local` ➔ `.env.development` 的 **`PORT` ➔ `VITE_PORT`**（兜底 `28004`）；`resolve_web_proxy_target "portal-web"` 优先读 **`API_UPSTREAM` ➔ `PORTAL_API_UPSTREAM` ➔ `VITE_PROXY_TARGET`**（兜底 `http://127.0.0.1:28100`） |
| **`web_start` 启动与 `/healthz` 二次探活** | ① `--preview` 构建存在性检查同时校验 `! -f "$dist_dir/server-entry.mjs"`；<br>② 启动分支彻底避开无值 `--host` 与 `.yalc/@atengk` `--force`，统一以环境变量显式注入 `HOST="${PORTAL_HOST:-127.0.0.1}"`（防止宿主 `HOSTNAME` 劫持）、`PORT="$web_port"`、`API_UPSTREAM="${API_UPSTREAM:-$proxy_target}"`（若设置 `PORTAL_CACHE_TTL_MS` 则一并透传），开发态调 `pnpm run dev`、`--preview` 调 `pnpm run preview`；<br>③ 就绪探活升级为 **TCP 监听 (`is_port_listening`) + HTTP `GET http://127.0.0.1:${web_port}/healthz` 返回 `200`** 二次校验（复用剩余 timeout），彻底消除 SSR 首编译窗口瞬态 `502`/超时 |
| **全生命周期子命令** | ① 单端 `start`/`stop`/`restart`/`status`/`logs`/`build`/`check portal-web` 全线打通，`build portal-web --with-tests` 跑四合一 `typecheck && lint && test && build`；<br>② **严守 `start all` / `build all` 低内存基线不变**（不默认拉起 `portal-web`）；`stop all` 在 `$PID_DIR/portal-web.pid` 存在时自动补停；`logs all` 在 `$LOG_DIR/portal-web.log` 存在时纳入彩色聚合；`status all` / `check all` 在 `$PORTAL_WEB_DIR` 存在时自动输出状态与依赖巡检；`test portal-web` 拒绝并打印子仓离线门禁与 `bash scripts/solid.sh test all --suite portal` 验收入口 |
| **E2E 后端 `KEY=VALUE` 扩展键** | 在 `invoke_server_for_mode_with_flags`、`build_default_restore_kv_flags`、`prepare_test_server_flags` 追加 5 个门户命名开关并同步透传至单体与 Cloud `cloud-system`：<br>- `ext_portal=true\|false`（`SOLID_EXT_PORTAL_ENABLED` / `--ateng.solid.ext.portal.enabled`）<br>- `ext_portal_site_code_fallback=true\|false`（`SOLID_EXT_PORTAL_ALLOW_SITE_CODE_FALLBACK` / `--ateng.solid.ext.portal.allow-site-code-fallback`，解决 Cloud 态 `application-dev.yml` 默认 `false` 导致 `/s/:siteCode` 拒止）<br>- `ext_portal_local_test_domains=true\|false`（`SOLID_EXT_PORTAL_ALLOW_LOCAL_TEST_DOMAINS` / `--ateng.solid.ext.portal.allow-local-test-domains`，解决 Cloud 态 `.test` 测试域名拒止）<br>- `ext_portal_schedule_interval=<iso>`（`--ateng.solid.ext.portal.schedule-publish-interval`，E2E 传 `PT2S` 实现 3 秒内真实闭环定时发布）<br>- `ext_portal_counter_flush_interval=<iso>`（`--ateng.solid.ext.portal.counter-flush-interval`，E2E 传 `PT2S` 实现 3 秒内真实闭环异步计数回写 DB） |
| **`ensure_test_portal_web_running()` 与 32 档白名单** | `--suite` 白名单扩展至 **32 档**（追加 `ext-portal`、`portal`，均加入 `--captcha true` 互斥拒绝列表）；导出 `E2E_PORTAL_WEB_URL="${E2E_PORTAL_WEB_URL:-http://127.0.0.1:${portal_web_port}}"`；仅当 `OPT_TEST_SUITE == "portal"` 时调用 `ensure_test_portal_web_running()` 按需拉起 `portal-web`（默认 `E2E_PORTAL_RUN_MODE=preview` 跑 `build/server-entry.mjs`，支持设为 `dev`，且托管启动时默认注入 **`PORTAL_CACHE_TTL_MS=0`**，同时登记进 `TEST_STARTED_WEB_TARGETS+=("portal-web")` 测后自动停机还原）并同步启动既有 `start_message_webhook_mock_receiver` 供 Slice 2 消费 |

### 3.3 根仓 `deploy/compose/` `profiles: ["portal"]` 与 `deploy.sh` Profile 感知守卫
在 `Spec 14A` 已预埋后端 `EXT:PORTAL_COMPOSE` 10 项环境变量的基础上，补齐门户容器服务与防误拉起守卫（环境变量全量经后端 `application*.yml` 与门户 `server/env.ts` 实证核对，主开关真源为 **`SOLID_EXT_PORTAL_ENABLED`**）：

1. **[`deploy/compose/compose.yaml`](../../deploy/compose/compose.yaml) & [`deploy/compose/compose.cloud.yaml`](../../deploy/compose/compose.cloud.yaml)**：
   - 新增 `portal-web` 服务，声明 **`profiles: ["portal"]`**（原厂默认不随纯后台启动，守住 4G 云主机内存预算）：
     - `image: ${PORTAL_WEB_IMAGE:-${IMAGE_REGISTRY:-ghcr.io/atengk}/ateng-solid-portal-web:${PORTAL_WEB_TAG:-latest}}`
     - `container_name: ateng-solid-portal-web`
     - `init: true`
     - `ports: ["${BIND_HOST:-0.0.0.0}:${PORTAL_WEB_PORT:-28004}:8080"]`
     - `environment`：`TZ`、`NODE_ENV: production`、`PORT: "8080"`、`HOST: "0.0.0.0"`、`HOSTNAME: "0.0.0.0"`、`NODE_OPTIONS: ${PORTAL_NODE_OPTS:---max-old-space-size=256}`、`API_UPSTREAM`（单体 `${API_UPSTREAM:-http://server:28100}` / Cloud `${CLOUD_API_UPSTREAM:-http://gateway:28100}`）、`PORTAL_TRUST_PROXY: ${PORTAL_TRUST_PROXY:-loopback}`、`PORTAL_CACHE_TTL_MS: ${PORTAL_CACHE_TTL_MS:-30000}`、`PORTAL_CACHE_MAX_ENTRIES: ${PORTAL_CACHE_MAX_ENTRIES:-1000}`、`PORTAL_UPSTREAM_TIMEOUT_MS: ${PORTAL_UPSTREAM_TIMEOUT_MS:-5000}`、`PORTAL_I18N_TIMEOUT_MS: ${PORTAL_I18N_TIMEOUT_MS:-1500}`、`PORTAL_PUBLIC_ORIGIN: ${PORTAL_PUBLIC_ORIGIN:-}`
     - `depends_on`：单体 `server: { condition: service_healthy }` / Cloud `gateway: { condition: service_healthy }`
     - `logging` 与 `restart: unless-stopped` 同其余服务基线一致。
2. **[`deploy/compose/.env.example`](../../deploy/compose/.env.example)**：
   - 新增注释项 `# COMPOSE_PROFILES=portal`（与 `SOLID_EXT_PORTAL_ENABLED=true` 配对启用说明）；
   - 新增 `PORTAL_WEB_TAG=latest`、`PORTAL_WEB_PORT=28004`、`PORTAL_NODE_OPTS=--max-old-space-size=256`、`PORTAL_TRUST_PROXY=loopback`、`PORTAL_CACHE_TTL_MS=30000`、`PORTAL_CACHE_MAX_ENTRIES=1000`、`PORTAL_UPSTREAM_TIMEOUT_MS=5000`、`PORTAL_I18N_TIMEOUT_MS=1500`、`PORTAL_PUBLIC_ORIGIN=`；
   - 强化 `SOLID_TRUSTED_PROXIES` 与 `SOLID_GATEWAY_TRUSTED_PROXY_COUNT` 双跳反代注释：外层 HTTPS Nginx ➔ `portal-web` SSR 容器 ➔ 后端时，Cloud 态须设 `SOLID_GATEWAY_TRUSTED_PROXY_COUNT=2`、单体态须将外层 Nginx IP 与 Docker Compose 网桥 CIDR 纳入 `SOLID_TRUSTED_PROXIES`，并同步设置 `PORTAL_TRUST_PROXY` 为外层反代跳数或 CIDR。
3. **[`deploy/compose/deploy.sh`](../../deploy/compose/deploy.sh)**（关键 Profile 守卫，规避 Docker Compose v2 `up <service>` 绕过 `profiles` 陷阱）：
   - `show_help`、`detect_active_mode`（追加 `ateng-solid-portal-web` 容器嗅探）与 `resolve_services`（纳入 `portal-web`）全线补齐；
   - 新增 `is_portal_profile_active()`：合并解析当前 shell 环境变量 `COMPOSE_PROFILES` 与同目录 `.env` 文件中的 `COMPOSE_PROFILES=`，按逗号分项精确匹配 `portal`（兼容空白与引号）；
   - **分级 Profile 守卫规则**：
     - 当 `ACTION == "update"` 且 `TARGET == "portal-web"`：若 `! is_portal_profile_active` 且宿主机未运行 `ateng-solid-portal-web` 容器，打印 `[INFO] 当前环境未启用 portal Profile (COMPOSE_PROFILES 不含 portal)，已静默跳过 portal-web 更新` 并**直接返回 `0`**，确保 `ateng-solid-portal-web/.github/workflows/release.yml` 远端 SSH 自动更新在纯后台服务器上零误拉起、零误报红；
     - 当 `ACTION ∈ {start, restart, pull}` 且 `TARGET == "portal-web"` 而 `! is_portal_profile_active` 时，明确报错退出 `1` 并打印在 `.env` 开启 `COMPOSE_PROFILES=portal` 与 `SOLID_EXT_PORTAL_ENABLED=true` 的操作指引；
     - 当 `COMPOSE_PROFILES` 已激活 `portal` 时，`start`/`stop`/`restart`/`switch`/`update`/`status`/`logs` 对 `all` 与 `portal-web` 均原生生效。

---

## 4. 根仓 `e2e/` 32 档体系与真 SSR / 离线多租户双驱动验收

### 4.1 32 档编排架构、双切片设计与标签隔离

严守 [`ADR-0011`](../adr/0011-workspace-dual-driven-e2e-testing.md) 纯 Node 22 + Playwright + 只读 DB/Redis 探针单引擎边界，**零外部 DNS、零修改 `/etc/hosts`、零业务测试后门**：

1. **配置与夹具增量**：
   - [`e2e/src/core/config.ts`](../../e2e/src/core/config.ts)：在 `E2eRuntimeConfig` 新增 `portalWebUrl`（读取 `E2E_PORTAL_WEB_URL`，默认 `http://localhost:28004`），并强制纳入 `assertSafeTargetUrl(portalWebUrl, allowRemote)` 回环安全围栏；
   - [`e2e/src/fixtures/test-fixtures.ts`](../../e2e/src/fixtures/test-fixtures.ts)：对称 `createMpPage` 新增 **`createPortalPage(options)`** 夹具：
     - 默认桌面端视口 `1440×900`（支持覆写 `390×844` 移动端视口与 `isMobile`）；
     - 支持 `hostHeader?: string`（经 `extraHTTPHeaders: { 'X-Forwarded-Host': hostHeader }` 注入规范外网测试域名，所有请求统一落至回环 `portalWebUrl` 绕开 `guards.ts` 非回环拦截）；
     - 支持 `initialStorage`、`path`、`query`，自动挂载 `RuntimeInvariantTracker`（强断言零 `pageerror`、零 `console.error`（天然捕获 React Hydration Mismatch）与零 `5xx`），测后 LIFO 自动释放上下文；
   - 新增专属客户端、规则与动作模块：`e2e/src/clients/ext-portal-api-client.ts`、`e2e/src/core/ext-portal-rules.ts`、`e2e/src/pages/ext-portal-actions.ts` 与单元测试 `e2e/tests/unit/ext-portal-rules.spec.ts`（同步更新 `config.spec.ts` 与 `orchestration.spec.ts` 覆盖 32 档）。
2. **`TestSuiteTier` 升至 32 档与标签隔离（[`e2e/src/core/orchestration.ts`](../../e2e/src/core/orchestration.ts)）**：
   - 第 31 档：`ext-portal`（`tenant=true, captcha=false`，禁组合 `--captcha true`）；
   - 第 32 档：`portal`（`tenant=true, captcha=false`，禁组合 `--captcha true`，两切片顺序执行）；
   - `buildAllCaptchaOffSteps` 的 `tenantOffInvert` 与 `tenantOnInvert` 追加 **`@ext-portal|@portal-core|@portal-collab`**，确保默认 `--suite all` 持续 100% 隔离全部门户用例。

| 档位 / 切片 | Playwright Grep | 是否实启 `28004` | 后端启用扩展与覆写参数 | 覆盖核心套件文件 |
| :--- | :---: | :---: | :--- | :--- |
| **`--suite ext-portal`** | `@ext-portal` | 否（轻量快速） | `ext_portal=true` + `ext_portal_site_code_fallback=true` + `ext_portal_local_test_domains=true` + `ext_portal_schedule_interval=PT2S` + `ext_portal_counter_flush_interval=PT2S` | `e2e/tests/e2e/ext-portal.spec.ts` |
| **`--suite portal` · Slice 1** | `@portal-core` | 是（`preview` + `PORTAL_CACHE_TTL_MS=0`） | 同上 `ext-portal` 全套开关 | `e2e/tests/e2e/portal-core.spec.ts` |
| **`--suite portal` · Slice 2** | `@portal-collab` | 是（复用 `28004`） | 全套 `ext-portal` 门户开关与 `PT2S` 调度覆写 + `ext_notice=true` + `ext_message=true`（挂既有 `message-webhook-mock-receiver`）+ `ext_audit_diff=true` + `ext_i18n=true` | `e2e/tests/e2e/portal-collab.spec.ts` |

### 4.2 `ext=off` 纯内核防回归增量（`smoke.spec.ts` & `cloud-parity.spec.ts`）
在 `e2e/src/core/ext-portal-rules.ts` 定义 `ext=off` 门户断言助手，并纳入 `smoke.spec.ts` 与 `cloud-parity.spec.ts`：
- **公开匿名端点拒止（单体 `404` / Cloud 网关 `404`，绝不可得 `200`）**：`GET /portal/bootstrap`、`GET /portal/home`、`GET /portal/captcha`、`POST /portal/leads`；
- **管理端点拒止（单体 `404` / Cloud 缺 `satoken-admin` 返回 `401`、带有效令牌返回 `404`）**：`GET /admin/ext/portal/site`、`GET /admin/ext/portal/blocks`、`GET /admin/ext/portal/entries/page`、`GET /admin/ext/portal/leads/page`；
- **双轨管理端页面与摘要拒止**：`GET /admin/auth/info` 的 `enabledExtensions` 不含 `portal`，菜单/路由树零 `/ext/portal` 与 `ext:portal:*` 残留，双管理端直访 `/ext/portal/site` 与 `/ext/portal/entries` 均落 `404` 守卫。

### 4.3 三套门户核心 E2E 套件验收清单（单体 + Cloud 双态 + 双轨管理端 1:1）

1. **`ext-portal.spec.ts`（`@ext-portal` · 后端与双轨管理端 6 视图治理面）**：
   - **双轨管理端 6 视图全覆盖（`admin-web` & `admin-web-vben`）**：进入「站点配置」「首页编排」「内容管理」「帮助文档」「资料下载」「留资线索」全部 6 个菜单，验证细粒度权限门控、租户套餐门控（未授 `portal` 套餐的业务租户返回 `403`/公开访问返回 `131003`）、主域名存在他域禁删 `131006` 与原子切换、导航 2 级限制 `131023`；
   - **内容、上传安全、定时发布与异步计数**：
     - 公开图片上传拒绝伪装 `.svg` 触发 `131020`，合法 PNG 上传返回 `objectKey`；公开资料走 `PUT application/octet-stream` 上传合法 PDF 落盘并生成台账；
     - 新建一篇 `SCHEDULED`（发布时间 `+2s`）文章，借助 `PT2S` 定时周期轮询验证自动 CAS 推进至 `PUBLISHED` 且递增 `site_version`；
     - 调用 `GET /portal/entries/NEWS/{slug}` 与 `GET /portal/downloads/{id}/url` 后等待 `PT2S` 异步刷库，`db-probe` 核验 `ext_portal_entry.view_count` 与 `ext_portal_download.download_count` 实际累加落库；
   - **五层留资防刷协议闭环（保持 `lead.captcha-enabled=true`，零后门）**：
     - 调用 `GET /portal/captcha` 拿到 `captchaKey`；通过 `redis.scanKeys('*' + captchaKey + '*', 10, false)` 定位 Redis 物理键 `*captcha:s:pl_{tenantId}:{captchaKey}`，先提交错误码断言 `131012` 且旧键原子烧毁；
     - 重新拉取验证码并通过 `redis.get` 读出真实验证码完成真实 `POST /portal/leads` 建单，`db-probe` 核验 `ext_portal_lead.phone`/`email` 为 `@FieldEncrypt` 密文（零明文）且 `ext_portal_lead_log` 落盘 `CREATE`；
     - 验证蜜罐字段 `websiteTrap` 填值返回静默假成功且 DB 行数不变；验证同 `contact_hash` 达上限触发 `131015` / IP 短窗突发触发 `429`（测后 `registerCleanup` 调 `redis.deleteRateLimitKeys` 精准清理）；
     - 双轨管理端「留资线索」核验列表 `@FieldSensitive` 脱敏、详情明文、`POST .../follow` 只追加跟进日志及 `GET .../export` 脱敏 Excel 导出；
   - **Cloud 零信任等效**：Cloud 态绕过网关直击 `cloud-system:28102` 匿名 `/portal/**` 与认证 `/admin/ext/portal/**` 缺 `SA-SAME-TOKEN` 全部返回 `403`；网关携带 `satoken-admin` 访问 `/portal/**` 被 `anonymous-only-paths` 剥离不串租户。

2. **`portal-core.spec.ts`（`@portal-core` · 真 SSR/SEO、草稿预览、浏览器留资与离线多租户）**：
   - **裸 HTTP 真 SSR HTML 与防 XSS/逃逸 SEO 断言（不执行 JS）**：
     - 通过双管理端为测试租户 `e2e_t1` 绑定独立主域名 `e2e-t1.portal.test`、发布含特殊字符 `</script><script>alert(1)</script>` 标题的产品/新闻/文档与含 `faq` 的首页区块；
     - 用裸 HTTP `request.get(portalWebUrl + path, { headers: { 'X-Forwarded-Host': 'e2e-t1.portal.test' } })` 请求 `/`、`/products/:slug`、`/news/:slug`、`/docs/:slug`、`/en-US/...`，断言 HTTP `200`、完整首屏正文直出、`<title>`/OG/`<link rel="canonical" href="https://e2e-t1.portal.test/...">`/`hreflang`、`script[type="application/ld+json"]` 可 `JSON.parse` 且 `<` 已安全转义为 `\u003c`、`Cache-Control: public, s-maxage=60, stale-while-revalidate=300` + `Vary: Host`；
     - 验证 `GET /sitemap.xml`（仅含 `e2e_t1` 已发布条目与精确多语种，零草稿/下线/跨租户 URL，绝对前缀仅取 `primaryDomain`）与 `GET /robots.txt`（主域放行并输出 `Sitemap:`，副域/未绑域收敛 `Disallow: /`）；
     - 验证 `/search` 与 `/contact` 响应头强制 `Cache-Control: private, no-store`（`/search` 附 `X-Robots-Tag: noindex, nofollow`）。
   - **双管理端发文秒级生效与 `ptk_` 草稿预览**：
     - 新建草稿文章 ➔ 门户直访返回站点壳 `404` 且不入 `sitemap.xml`；管理端签发 `ptk_` 令牌 ➔ `createPortalPage` 访问 `?previewToken=ptk_...` 断言 `200`、`private, no-store`、`noindex`、顶部预览横幅可见且浏览器零水合/控制台报错；管理端点击发布 ➔ 门户（`PORTAL_CACHE_TTL_MS=0`）立刻可见更新内容；下线后立刻回退 `404`。
   - **浏览器端真实留资交互与资料下载**：
     - 通过 `createPortalPage({ hostHeader: 'e2e-t1.portal.test' })` 打开 `/contact`，验证图形验证码客户端懒拉渲染、故意输错触发 `131012` 自动换图、经 `RedisProbe` 读取真码填表提交拿到雪花流水号回执卡（零 `pageerror`/`console.error`）；验证 `/downloads` 点击下载同源代理流式返回 `200` 且局部刷新下载计数。
   - **离线双租户隔离、停用拦截与未知域名零反射**：
     - 新建第二个独立租户 `e2e_t2`（绑定 `e2e-t2.portal.test`），验证双域名内容、站点品牌与 `sitemap.xml` 100% 物理隔离；用 `e2e-t1.portal.test` 访问 `e2e_t2` 文章返回站点壳 `404`；
     - 平台停用 `e2e_t2` ➔ 立即请求 `e2e-t2.portal.test` 返回**中性静态 `404`**（零泄漏租户 `0` 品牌、零 `e2e_t2` 导航，留资提交被硬阻断）；
     - 发送未绑定恶意域名 `evil-attacker.test` ➔ 返回中性静态 `404` 且响应 HTML 与全部头**绝不反射 `evil-attacker.test`**；
     - 验证 `/s/:siteCode` 兜底路径附带 `X-Robots-Tag: noindex, nofollow` 且已绑域名叠加 `/s/<otherSiteCode>` 严守互斥不串站。

3. **`portal-collab.spec.ts`（`@portal-collab` · 四扩展零编译耦合 SPI 弱联动闭环）**：
   - **`NoticeSendService` 站内信联动**：在站点配置设置新留资接收员工 ➔ 门户提交真实留资 ➔ 轮询验证目标员工站内信收件箱收到含线索摘要与 `/ext/portal/leads` 跳转链接的定向通知；
   - **`MessageSendService` 外部告警联动**：在 `ext-message` 指向宿主机已托管的 `E2E_MESSAGE_WEBHOOK_MOCK_URL` 创建 Webhook 渠道与消息模板，并在门户站点绑定该模板 ➔ 提交真实留资 ➔ 轮询核验回环监听器收到真实请求且 `db-probe` 确认 `ext_message_log` 落库成功记录；
   - **`AuditDiffService` 字段级 Diff 联动**：修改站点品牌/域名/区块/内容发布状态 ➔ 调用 `ext-audit-diff` 只读查询接口核验生成 `PORTAL_SITE` / `PORTAL_DOMAIN` / `PORTAL_BLOCK` / `PORTAL_ENTRY` 四类字段级 Diff 留痕；
   - **`ext-i18n` UI 词条动态覆写联动**：在管理端 `ext-i18n` 为 `zh-CN` 写入一条 `portal.*` 命名空间测试词条 ➔ 裸 HTTP 访问门户 SSR 页面验证响应 HTML 实时渲染覆写后的 UI 词条（同时确认关闭或未命中时静默回退静态词典）。

---

## 5. 脚手架白标脱壳引擎 `SCHEMA_VERSION = '1.6'` 与 `adapters/portal-web.mjs` 规格

### 5.1 Schema `1.6` 契约、第 6 位前置正交探测与双重隐式兼容收敛

涉及 [`scripts/customize/schema.mjs`](../../scripts/customize/schema.mjs)、[`scripts/customize/derive.mjs`](../../scripts/customize/derive.mjs) 与 [`scripts/customize/index.mjs`](../../scripts/customize/index.mjs)：

1. **版本与六端非全空校验**：
   - `SCHEMA_VERSION = '1.6'`，`SUPPORTED_SCHEMA_VERSIONS = ['1.0', '1.1', '1.2', '1.3', '1.4', '1.5', '1.6']`；
   - 新增 `VALID_PORTAL_WEB_VARIANTS = ['portal', 'none']`；工作区模式下六端（`serverMode` / `adminWebVariant` / `mpVariant` / `appVariant` / `desktopVariant` / `portalWebVariant`）禁止全为 `'none'`；
   - **8 类执行上下文与单仓互斥强校**：既有 6 种单仓（`single-server`/`single-admin-web`/`single-admin-web-vben`/`single-mp`/`single-app`/`single-desktop`）全部拦截 `portalWebVariant === 'portal'`；新增第 7 种单仓 **`single-portal-web`**，强校验其余五端均为 `'none'` 且 `portalWebVariant === 'portal'`；因门户前端自身无 `EXT:*` 物理裁剪围栏，`single-portal-web` **不强制 `--extensions` 必须包含 `portal`**（允许单仓纯换标零摩擦）。
2. **`single-portal-web` 前置正交探测顺位（`index.mjs#detectWorkspaceContext`）**：
   - `1. workspace`（新增 `portalWebDir` / `hasPortalWeb`）➔ `2. single-server` ➔ `3. single-app` ➔ `4. single-desktop` ➔ `5. single-mp` ➔ **`6. single-portal-web`（`package.json` 存在且（含 `react-router.config.{ts,mjs,js}` 或 `package.json` 依赖含 `@react-router/node`）且不含 `@atengk/vue`，严格排在 `single-admin-web` 之前防误抢）** ➔ `7. single-admin-web` ➔ `8. single-admin-web-vben`。
3. **门户扩展双向依赖与双重隐式兼容收敛（护航 `REAL-EXT-1 ~ 50` 零击穿）**：
   - 显式传入 `--portal-web portal` / `portalWebVariant: 'portal'` 且 `serverMode !== 'none'` 时，**强校 `extensions` 必须包含 `portal`**；
   - 反方向 `portalWebVariant === 'none'` 且 `extensions` 包含 `portal` 时**允许通过**（支持下游仅留后端 CMS 与双管理端、自研独立官网）；
   - 未显式传入 `portalWebVariant` 时的确定性收敛顺位：
     1. `contextMode === 'single-portal-web'` ➔ `'portal'`；
     2. 其他 6 类 `single-*` 或工作区无 `ateng-solid-portal-web/` 目录 ➔ `'none'`；
     3. 消费显式 `schemaVersion <= '1.5'` 历史清单 ➔ 自动收敛 `'none'` 并记录告警 **`PORTAL_WEB_PRUNED_FOR_LEGACY_SCHEMA`**；
     4. 未声明旧 `schemaVersion` 且 `serverMode !== 'none'` 且所选 `extensions` 不含 `portal` ➔ 自动收敛 `'none'` 并记录告警 **`PORTAL_WEB_AUTO_PRUNED_WITHOUT_PORTAL`**；
     5. 其余场景（目录存在且满足扩展条件或 `serverMode === 'none'`）➔ 默认保留 `'portal'` 防非交互误删；交互向导、`--init-config` 与 `project-customize` Skill 统一必问且推荐 `'none'`。

### 5.2 门户标识派生与强校验表（`derive.mjs` & `schema.mjs`）

| 字段层级 | 键名 | CLI 选项 | 校验与 `full` 默认派生（以 `acme-erp` 为例） | `brand` 模式行为 |
| :--- | :--- | :--- | :--- | :--- |
| 顶层 | `portalWebVariant` | `--portal-web` / `--portal-web-variant` | `'portal' \| 'none'`（交互与 `--init-config` 推荐 `'none'`） | 同左 |
| `overrides` | `portalWebRepoName` | `--portal-web-repo-name` | `SLUG_REGEX`（3~32 位小写 `kebab-case`，禁 `ateng-solid`）；默认 `<artifactPrefix>-portal-web`（`acme-erp-portal-web`） | 保持 `ateng-solid-portal-web` |
| `overrides` | `portalSiteTitle` | `--portal-title` | 1~64 非空字符；默认 `${brandShortName} 官网`（`Acme ERP 官网`） | 改写展示标题 |
| `overrides` | `portalPublicOrigin` | `--portal-origin` | 可选合法 `http(s)://` 根基址（禁路径/查询串/片段，自动去尾 `/`）；**`full` 未传时留空 `""`**（严禁写入假域名，契合零反射 SEO 矩阵） | 仅显式传入时更新 |
| 派生 | `portalStoragePrefix` | — | `${storagePrefix}-portal`（`acme-erp-portal`） | 保持 `solid-portal` |

### 5.3 第 23 项官方扩展 `portal` 与第 5 项共享资产 `vben-markdown-sanitize`

在 [`scripts/customize/extensions-manifest.mjs`](../../scripts/customize/extensions-manifest.mjs) 登记完整声明：

1. **第 5 项共享资产 `SHARED_FOUNDATION_ASSETS`**：
   - `id: 'vben-markdown-sanitize'`、`owners: ['ai', 'portal']`、`adminWebVbenPackageDependencies: ['markdown-it', 'dompurify']`、`adminWebVbenCspellWords: ['dompurify']`（同步从 `ai.adminWebVben` 迁出，仅当 `ai` 与 `portal` 均未选时清理 `package.json`、`apps/web-solid/package.json`、`pnpm-workspace.yaml` catalog 与 `cspell.json`）。
2. **第 23 项官方扩展 `OFFICIAL_EXTENSIONS` (`id: 'portal'`)**：
   - `label`: `'企业官网与多租户 CMS 内容门户'`、`requiresServer: true`、`skipProdFiles: false`；
   - `runtimeToggleConfigKeys`: `['ateng.solid.ext.portal.enabled']`、`runtimeToggleEnvVars`: `['SOLID_EXT_PORTAL_ENABLED']`；
   - `anchorsExclusionMarkerIds`: `['PORTAL_DEP', 'PORTAL_CFG', 'PORTAL_COMPOSE']`、`anchorsExclusionPatterns`: `[/@atengk\/editor-vue/g]`；
   - **`server`**：
     - `mavenModules`: `['ateng-solid-ext-portal']`；
     - `hostDependencies`: `ateng-solid-bootstrap/pom.xml` 与 `ateng-solid-cloud/ateng-solid-cloud-system/pom.xml`（`artifactId: 'ateng-solid-ext-portal'`, `markerId: 'PORTAL_DEP'`）；
     - `extraPaths`: 覆盖 7 份宿主集成/契约测试（`ExtPortalLifecycleAndSiteSecurityIntegrationTest.java`、`ExtPortalCmsPreviewAndSearchIntegrationTest.java`、`ExtPortalMediaDownloadAndLeadAntiSpamIntegrationTest.java`、`CloudSystemExtPortalAssemblyIntegrationTest.java`、`CloudSystemExtPortalEnabledIntegrationTest.java`、`CloudGatewayExtPortalContractTest.java`、`CloudGatewayExtPortalRouteIntegrationTest.java`）；
     - `classSuffixes`: `['ExtPortalProperties']`；
     - `yamlMarkerBlocks`: 全量 11 处 `PORTAL_CFG` 围栏文件（`bootstrap/application{,-dev,-test,-local.example}.yml`、`cloud-system/application{,-local.example}.yml`、`cloud-auth/application.yml`、`cloud-gateway/application.yml`、`cloud/application-cloud-local.example.yml`、`deploy/nacos/ateng-solid-cloud-{auth,system,gateway}.yaml`）；
     - `javaMarkerBlocks`: `GatewayYamlBaselineTest.java` 与 `CloudConfigTemplatesContractTest.java`（`markerId: 'PORTAL_CFG'`）；
     - `gatewayRouteIds`: `['solid-ext-portal-public-write', 'solid-ext-portal-public-read', 'solid-ext-portal-admin']`；
     - `gatewayExcludePaths`: `['/portal/**']`；
   - **`adminWeb`**：`moduleDirs: ['src/modules/ext-portal']`、`extraPaths: ['tests/extensions/extPortalViews.spec.ts']`、`jsMarkerBlocks: [{ fileRelPath: 'tests/extensions/extensionArchitecture.spec.ts', markerId: 'PORTAL_CFG' }]`、`packageDependencies: ['@atengk/editor-vue']`；
   - **`adminWebVben`**：`moduleDirs: ['apps/web-solid/src/modules/ext-portal']`、`cspellWords: []`（`dompurify` 归共享资产计数托管）；
   - **`compose`**：`markerIds: ['PORTAL_COMPOSE']`、`envVars`: 全量 10 个 `SOLID_EXT_PORTAL_*` 变量与 `envDefaults`；
   - **`e2e`**：`extraPaths`: 全部门户 E2E 资产（`ext-portal-api-client.ts`、`ext-portal-rules.ts`、`ext-portal-actions.ts`、`ext-portal-rules.spec.ts`、`ext-portal.spec.ts`、`portal-core.spec.ts`、`portal-collab.spec.ts`）。

### 5.4 `scripts/customize/adapters/portal-web.mjs` 改写清册

遵循与 `adapters/admin-web.mjs` / `adapters/desktop.mjs` 一致的确定性多步流程：

1. **步骤 1（静态兜底品牌单源、双态主色围栏与 Logo/Favicon 槽位，`full` & `brand` 共用）**：
   - 重写 `app/config/brand.ts`：`shortName`（`id.brandShortName`）、`siteTitle`（`import.meta.env.VITE_APP_TITLE || <portalSiteTitle>`）、`metaDescription`（`id.metaDescription`）、`footerText`（`id.footerText`）、`storagePrefix`（`full` 为 `id.portalStoragePrefix`，`brand` 保持 `'solid-portal'`）、`markMode`（传 `--logo` 为 `'custom'`，未传为 `'monogram'`）、`customLogoSrc`（传 `--logo` 为 `'/brand-logo.<ext>'`，未传为 `''`）、`faviconSrc`（传 `--favicon` 为 `'/favicon.<ext>'`，未传为 `'/favicon.svg'`）、`primaryColorLight`/`primaryColorDark`；
   - 经 `/* === BRAND_PRIMARY_TOKENS_START/END === */` 围栏更新 `app/styles/tokens.css` 8 个双态主色基线变量（**刻意保持 `--solid-portal-*` 变量前缀不变**）；
   - 图标资产：传 `--logo` 拷贝至 `public/brand-logo.<ext>`；传 `--favicon` 拷贝至 `public/favicon.<ext>`（若非 `.svg` 同时清理旧 `public/favicon.svg` 防冗余），未传 `--favicon` 按目标主色与首字母重绘覆盖 `public/favicon.svg`；
   - 更新 `.env.example` / `.env.development` / `.env.production` 的 `VITE_APP_TITLE`（及显式传入 `--portal-origin` 时的 `PORTAL_PUBLIC_ORIGIN`；`full` 模式未传则置空 `PORTAL_PUBLIC_ORIGIN=`）；**严格保护 `.env.local` 与 `.env.*.local` 不触碰**。
2. **步骤 2（工程标识、容器与双工作流改写，仅 `full` 模式）**：
   - 改写 `package.json`（`name: id.portalWebRepoName`、`description`、`repository`），因门户端零扩展依赖增删，**完整保留 `pnpm-lock.yaml`** 保障下游离线构建即刻通过；
   - 改写 `deploy/docker/Dockerfile`（`LABEL org.opencontainers.image.{title,description}` 与注释，保持官方 `${BASE_IMAGE_REGISTRY}/library/node:22-alpine` 不动）、`deploy/compose/compose.yaml`（`APP_IMAGE` 切换为 `ghcr.io/${imageOwner}/${id.portalWebRepoName}:latest`）与 `deploy/compose/.env.example`；
   - 改写 `.github/workflows/{ci,release}.yml`（`IMAGE_REPO`、`IMAGE_NAME`、归档包 `${id.portalWebRepoName}-${RELEASE_TAG_NAME}.tar.gz`、`ci-smoke` 标签与 `DEPLOY_DIR: /data/${id.projectSlug}`）、`eslint.config.mjs` 提示文案、`scripts/release.sh`、`.cliff.toml`、`SECURITY.md`、`CONTRIBUTING.md`、`.github/CODEOWNERS`；
   - 替换 `app/`、`server/`、`test/` 中遗留的原厂标识、注释与可选 `@author`（保护 `LICENSE` 与 `--solid-portal-*`）。
3. **步骤 3（下游 AI 上下文与治理文档双态切换，仅 `full` 模式）**：
   - 在 [`scripts/customize/templates/downstream-docs.mjs`](../../scripts/customize/templates/downstream-docs.mjs) 新增 `renderPortalWebAgentsMd(id)`，刷新子仓 `AGENTS.md`、`README.md`、`CONTEXT.md`、`llms.txt`、`docs/agents/{extension-guide,issue-tracker}.md`，清理或归档（`--keep-upstream-docs`）上游 `docs/{adr,specs}`（保留子仓 `docs/deployment.md` 并同步改写仓名与示例标识）。

### 5.5 根仓 `deploy/compose/` 留存放宽、`guards.mjs`、`root.mjs` 与 `--verify` 联动

1. **根仓 `deploy/compose/` 条件留存放宽与单门户去 Profile 规则（`adapters/root.mjs` & `templates/runtime-and-deploy.mjs`）**：
   - 留存判定正式放宽为 **`const hasAnyDeployableWeb = id.keepAdminWeb || id.keepAdminWebVben || id.keepPortalWeb;`**，仅当 `!id.keepServer || !hasAnyDeployableWeb` 时删除根仓 `deploy/compose/`；
   - 重写判定扩展为 **`const isComposePruned = id.serverMode !== 'both' || id.adminWebVariant !== 'both' || id.portalWebVariant !== 'portal';`**，确保 `brand` 模式单裁门户也会重写 Compose 剔除 `portal-web`；
   - **单门户自动去 Profile 规则**：在 `renderComposePortalWebService(id, ...)` 中，当 `id.keepAdminWeb || id.keepAdminWebVben` 为真时保留 `profiles: ["portal"]` 与 `deploy.sh` Profile 守卫；当 **`!id.keepAdminWeb && !id.keepAdminWebVben && id.keepPortalWeb`**（纯后端 + 门户交付）时，**不生成 `profiles: ["portal"]`** 且 `deploy.sh` 将 `portal-web` 视作默认常驻服务，使 `./deploy.sh start` 一步拉起全栈！
2. **`adapters/root.mjs` 联动**：
   - 修正 `updateRootGitignore` 移除无条件删除 `/ateng-solid-portal-web/` 的旧逻辑：Polyrepo 按 `id.keepPortalWeb` 条件保留或改名为 `/${id.portalWebRepoName}/`，Monorepo 移除忽略行并追加 `.react-router/`；
   - `updateRootWorkspaceScript` 补齐 `REPOS` 与 `get_repo_adapter_file` 第 7 仓裁剪/改名；物理删仓、Monorepo 嵌套 `.git`/`.github`/`.githooks`/重复规约清理与目录重命名全线纳入门户仓；
   - `--keep-e2e` 细粒度联动：保留后端 `portal` 扩展但 `portalWebVariant === 'none'` 时，自动保留 `ext-portal.spec.ts` 并精准剔除依赖 `28004` 的 `portal-core.spec.ts` 与 `portal-collab.spec.ts`。
3. **`guards.mjs` & `fs-ops.mjs` 补齐**：
   - 新增 `PORTAL_WEB_ANCHORS = ['react', 'react-dom', 'react-router', '@react-router/node', '@react-router/express', '@base-ui/react']` 接入 `ALL_FOUNDATION_ANCHORS` 与 `captureFoundationSnapshot({ portalWebDir, keepPortalWeb })`；
   - `CODE_AND_BUILD_EXTS` 补 `.mjs`/`.cjs`/`.mts`；`TEXT_SCAN_EXTS` 补 `.cjs`/`.mts`/`.mdx`/`.template`；
   - `ignoreDirs` 与 `fs-ops.mjs#walkFiles` 补充 `.react-router`（`build` 已在跳过列表）；`shouldScanTextFile` 额外豁免 `.env.development.local` 与 `.env.production.local`；
   - `checkPrereleaseFoundation` 补扫 `portalWebDir/package.json`（拦截 `file:.yalc/`、`file:../`、`link:`、`.tgz`）；
   - `scanResiduals` `fullChecks` 追加 `/(?<![-a-zA-Z0-9_])solid[-_]portal(?![a-zA-Z0-9_])/g`（天然豁免 `--solid-portal-*` 与 `.solid-portal-*`）与 `/ateng-solid-portal-web\b/g`；
   - `fs-ops.mjs#cleanupCustomizerTools` 补 `portalWebFinalDir`，保障 `full` 脱壳后全部 7 子仓自清理完毕。
4. **`index.mjs`、`downstream-docs.mjs` 与 `--verify`**：
   - CLI 解析、交互向导（新增 `5d. 对外企业官网与门户形态 (portal/none)`）、JSON 报告（`stackProfile.portalWebVariant`、`derivedIdentity.portalWeb*`、`verifyReport.portalWebPassed`）全线补齐；
   - `runVerification` 将 `['企业官网与门户', finalPortalWebDir, 'portalWebPassed']` 纳入既有前端四合一循环（`pnpm typecheck && pnpm lint && pnpm test && pnpm build`）；
   - `renderMonorepoCiYaml` 新增 `portal_web_changed` 与 `ubuntu-latest` `portal-web-ci`（Node 22 + pnpm 四合一）。

### 5.6 真实副本回归修复与新增 `REAL-EXT-51 ~ 54`

1. 更新 `scripts/customize/tests/{schema,derive,guards,pruning-and-vben,e2e-dryrun}.test.mjs` 中的 `SCHEMA_VERSION` 断言至 `'1.6'` 并补充六端禁全 `none`、`single-portal-web` 探测顺位与 `server + portal-web` 独留 Compose 单测；
2. 更新 `extensions-pruning.test.mjs` 的 `copyRealWorkspaceWithoutHeavyDirs` 与 `copyRealSingleRepoWithoutHeavyDirs` 跳过 `.react-router`、`build` 与 `.env.{development,production}.local`，保障既有 `REAL-EXT-1 ~ 50` 100% 持续全绿；
3. 新增 4 组真实副本回归（`REAL-EXT-51 ~ 54`）：
   - **`REAL-EXT-51`（第 23 项 `portal` 扩展与第 5 项 VBen `vben-markdown-sanitize` 四态交叉裁剪）**：验证 `portal` 声明完整度、`ai` 单独裁剪保留 `markdown-it`/`dompurify`/`dompurify` 词条、`portal` 单独裁剪保留共享依赖及清理 `@atengk/editor-vue` 与 `extensionArchitecture.spec.ts` 围栏、两者全裁引用归零净除全部依赖与词条；
   - **`REAL-EXT-52`（全工作区 `v1.6` 多态矩阵）**：覆盖 `--dry-run --json`、`polyrepo` 全量含门户、`server + portal-web (adminWebVariant=none)` 独留 Compose 且无 `profiles` 与 `deploy.sh` `bash -n`、`v1.5` 与无版本 `--extensions none` 双重隐式收敛、`monorepo` 生成 `portal-web-ci`、`brand` 保留与单裁门户净除 Compose，以及 `--keep-e2e` 保留 `portal` 扩展但裁门户前端时精准保留 `ext-portal.spec.ts`、删除 `portal-{core,collab}.spec.ts`；
   - **`REAL-EXT-53`（`single-portal-web` 独立单仓真实副本与四合一实跑）**：验证精准探测为 `single-portal-web`（绝不误判 `single-admin-web`）、`--logo`/`--favicon`/`--portal-title`/`--portal-origin`（含未传留空 `""`）、`.env.local` 保护、`pnpm-lock.yaml` 保留、`PORTAL_WEB_ANCHORS` 与 0 残留自检；未设 `SOLID_SKIP_PORTAL_VERIFY=1` 时自动对真实脱壳副本实跑 `pnpm typecheck && pnpm lint && pnpm test && pnpm build`；
   - **`REAL-EXT-54`（`v1.6` 负例校验与守卫专项）**：拦截六端全 `none`、既有 6 类单仓误传 `--portal-web portal`、显式 `--portal-web portal` 缺 `portal` 扩展、非法 `--portal-origin`、门户 `package.json` 注入 `file:.yalc/` 退出码 `3` 与 `--allow-prerelease` 放行，以及 `solid-portal` 残留精准拦截并放行 `--solid-portal-*` 与拷贝过滤器自测。

---

## 6. 4 条测试接缝与全量验收矩阵

| 测试接缝 | 层级与职责 | 核心覆盖范围 | 标准验收命令 |
| :--- | :---: | :--- | :--- |
| **1. 根仓黑盒 E2E（32 档 · 实启 `28004`）** | 最高层 · 全栈双态 | 32 档编排单测、`ext=off` 增量守卫（`smoke`/`cloud`）、`--suite ext-portal`（零启 `28004`）与双切片 `--suite portal`（`preview + PORTAL_CACHE_TTL_MS=0` 实启 `28004`、`@portal-core` + `@portal-collab`）单体/Cloud 双态闭环 | `pnpm --dir e2e run typecheck && pnpm --dir e2e run test:unit`<br>`bash scripts/solid.sh test all --mode monolith --suite ext-portal`<br>`bash scripts/solid.sh test all --mode monolith --suite portal`<br>`bash scripts/solid.sh test all --mode cloud --suite portal`<br>`bash scripts/solid.sh test all --mode monolith --suite smoke`<br>`bash scripts/solid.sh test all --mode cloud --suite cloud` |
| **2. `ateng-solid-portal-web` 离线四合一与容器冒烟** | 子仓闭环 | Track 1 源头收口后的类型检查、ESLint 五条硬禁令、全量离线 Vitest、生产 SSR 打包及 `solid.sh start/status/stop portal-web` `/healthz` 探活 | `bash scripts/solid.sh build portal-web --with-tests`<br>`bash scripts/solid.sh check portal-web` |
| **3. 脚手架脱壳 CLI 黑盒与真实副本全回归** | 最高层 · 零外部依赖 | `schema`/`derive`/`guards`/`extensions-pruning` 全量单测、`REAL-EXT-1 ~ 50` 零击穿、新增 `REAL-EXT-51 ~ 54`（含 `single-portal-web` 真实四合一与 `SOLID_SKIP_PORTAL_VERIFY=1`） | `node --test scripts/customize/tests/*.test.mjs` |
| **4. 工作区脚本、Compose 语法与 7 仓规约/工具防漂移** | 静态治理门禁 | `workspace.sh`、`solid.sh`、`deploy/compose/deploy.sh` 语法与防漂移校验（`check-rules` + `check-tools` 7 子仓全绿） | `bash -n scripts/workspace.sh scripts/solid.sh deploy/compose/deploy.sh`<br>`bash scripts/workspace.sh check-rules && bash scripts/workspace.sh check-tools` |

---

## 7. 生产公网、双跳反代与 SEO 人工签收清单（非阻塞人工验收）

自动化离线门禁与 32 档黑盒 E2E 闭环后，依赖真实公网域名、HTTPS 证书、CDN 与搜索引擎站长平台的验收项按以下清单人工签收（不阻塞 `Spec 14D` 工程关单；完整配置示例同步沉淀于 `T8` 新建的 `ateng-solid-portal-web/docs/deployment.md`）：

- [ ] **双跳 HTTPS 反代与真实访客 IP 限流实测**：部署外层 Nginx / Caddy（TLS 终止并透传 `Host`、`X-Forwarded-Host`、`X-Forwarded-Proto`、`X-Forwarded-For`）➔ `portal-web` 容器（`PORTAL_TRUST_PROXY` 指向外层反代）➔ 后端（Cloud `SOLID_GATEWAY_TRUSTED_PROXY_COUNT=2` / 单体 `SOLID_TRUSTED_PROXIES` 含反代与网桥 CIDR），以两台不同公网 IP 设备验证留资限流互不误伤、同一设备突发精准命中 `429`。
- [ ] **多租户真实域名 DNS/TLS 与副域名权重收敛**：为两个生产租户绑定独立公网主域名与 1 个副域名，验证独立主域名各自返回正确品牌、Canonical 与 `sitemap.xml`，副域名自动返回 `robots.txt Disallow: /` 且 Canonical 指向主域名，未绑定泛解析域名返回中性 `404`。
- [ ] **生产容器 `profiles: ["portal"]` 按需启停与发版钩子验证**：分别在未设与已设 `COMPOSE_PROFILES=portal` 的服务器上执行 `deploy.sh update portal-web`，核验未启用环境静默跳过退出 `0`、启用环境无损滚动更新且 `/healthz` 健康探针稳定 `healthy`（内存驻留低于 `256MB` 堆预算）。
- [ ] **搜索引擎与社媒卡片真实抓取验收**：使用 Google Search Console / Bing Webmaster / 百度资源平台提交 `/sitemap.xml` 校验收录无错，使用 Rich Results Test 校验 `Organization`/`WebSite`/`FAQPage`/`SoftwareApplication`/`NewsArticle`/`TechArticle` 结构化数据，使用微信/飞书/X 分享卡片实测 OG 标题、摘要与封面图公网可达。
- [ ] **公开媒体对象存储公网 CDN 与 50MB 大文件并发下载压测**：切换生产 S3/OSS 驱动并配 `HTTPS` `SOLID_EXT_PORTAL_PUBLIC_BASE_URL` 校验 `ExtPortalProdFailFastGuard` 通过，实测公网大体积白皮书下载稳定且容器堆内存无飙升。

---

## 8. 全仓 1:1 文档一次性拉平收口清单（归属 `T8`）

1. **新建 `ateng-solid-portal-web/docs/deployment.md`**：单应用与根仓 Compose `profiles: ["portal"]` 启用指南、Nginx/Caddy 外层 HTTPS 双跳反代模板、双跳真实 IP 限流配置（`SOLID_GATEWAY_TRUSTED_PROXY_COUNT=2` / `SOLID_TRUSTED_PROXIES` / `PORTAL_TRUST_PROXY`）、多租户域名绑定与第 7 章公网人工签收清单。
2. **门户子仓文档同步**：[`ateng-solid-portal-web/README.md`](../../ateng-solid-portal-web/README.md)（补充 `docs/deployment.md`、白标单仓脱壳与 `solid.sh` 入口）、[`ateng-solid-portal-web/AGENTS.md`](../../ateng-solid-portal-web/AGENTS.md)、[`ateng-solid-portal-web/llms.txt`](../../ateng-solid-portal-web/llms.txt)。
3. **脱壳与脚本体系文档同步**：[`docs/specs/scaffold-customization-spec.md`](./scaffold-customization-spec.md)（升至 `v1.6`、23 项扩展、5 项共享资产与 Compose 留存放宽）、[`scripts/customize/README.md`](../../scripts/customize/README.md)、[`scripts/README.md`](../../scripts/README.md)（升至 7 子仓 + `portal-web` 目标 + 32 档 `--suite` + `v1.6`）、[`.agents/skills/project-customize/SKILL.md`](../../.agents/skills/project-customize/SKILL.md)（补齐 `portalWebVariant` 推荐 `'none'`、3 项覆写与 `PORTAL_PUBLIC_ORIGIN` 零反射默认）。
4. **测试与根仓全景文档拉平**：[`e2e/README.md`](../../e2e/README.md)（32 档体系、`--suite ext-portal` 与实启 `28004` 双切片 `--suite portal` 说明）、[`README.md`](../../README.md)、[`AGENTS.md`](../../AGENTS.md)、[`CONTEXT-MAP.md`](../../CONTEXT-MAP.md)、[`llms.txt`](../../llms.txt)、[`docs/specs/README.md`](./README.md)、[`docs/specs/phase6-portal-blueprint.md`](./phase6-portal-blueprint.md)（同步交付态并修正第 228 行 `SOLID_EXT_PORTAL_ENABLED` 环境变量名）以及 4 份既有 ADR（[`ADR-0008`](../adr/0008-scaffold-customization-and-agent-handoff.md) / [`ADR-0011`](../adr/0011-workspace-dual-driven-e2e-testing.md) / [`ADR-0012`](../adr/0012-container-delivery-and-dual-registry-release.md) / [`ADR-0016`](../adr/0016-enterprise-portal-react-ssr-and-cms-architecture.md)）交付态回写。

---

## 9. 有序实施工单拆解（`T1 ~ T8` · 追踪父单 [`#477`](https://github.com/atengk/ateng-solid/issues/477)）

| 工单 | Issue | 归属 | 前置依赖 | 范围与核心交付物 | 完成验收标准 |
| :---: | :---: | :---: | :---: | :--- | :--- |
| **`T1`** | [`#478`](https://github.com/atengk/ateng-solid/issues/478) | `[fullstack]` | — | **Track 1 跨仓源头收口与真缺陷前置堵漏**：`ateng-solid-portal-web` 新增 `public/favicon.svg` + `BRAND_CONFIG.faviconSrc` + `root.tsx` 回退 + `BrandMark.tsx` 503 自定义 Logo 支持、`server/env.ts` 无值 `--host` 加固与单测、11 处 `test/server/*.test.ts` 去硬编码；`ateng-solid-admin-web` `extensionArchitecture.spec.ts` 补齐 `EXT:PORTAL_CFG` 围栏 | `portal-web` 与 `admin-web` 离线类型检查、Lint、单测与构建全绿，零运行态行为漂移 |
| **`T2`** | [`#479`](https://github.com/atengk/ateng-solid/issues/479) | `[fullstack]` | — | **全栈脚本 `solid.sh` 托管与根仓 Compose `profiles: ["portal"]` 交付**：`solid.sh` 纳管 `portal-web`（`28004`、纯环境变量启动、`/healthz` 二次探活、`ext_portal*` 5 项 `KEY=VALUE` 键与秒级调度覆写、`ensure_test_portal_web_running` 默认 `preview + PORTAL_CACHE_TTL_MS=0`、32 档白名单）；根仓 `deploy/compose/{compose.yaml,compose.cloud.yaml,.env.example,deploy.sh}` 接入 `portal-web` `profiles: ["portal"]` 与 `COMPOSE_PROFILES` 守卫 | `bash -n scripts/solid.sh deploy/compose/deploy.sh` 全绿；`solid.sh check/start/status/stop portal-web` 实测通过；未启用 Profile 时 `deploy.sh update portal-web` 静默退出 `0` |
| **`T3`** | [`#481`](https://github.com/atengk/ateng-solid/issues/481) | `[fullstack]` | `#479` | **根仓 `e2e/` 32 档基建、`ext=off` 纯内核防回归与 `--suite ext-portal` 双态闭环**：扩展 `config.ts`（`portalWebUrl`）、`orchestration.ts`（32 档 + `all` 排除）及单元测试；新增 `ext-portal-{api-client,rules,actions}.ts` 与 `ext-portal-rules.spec.ts`；在 `smoke`/`cloud-parity` 补齐 `ext=off` 门户守卫；落地 `ext-portal.spec.ts`（零启动 `28004`，覆盖双轨管理端 6 视图、媒体上传、定时发布与异步计数、`RedisProbe` 真验证码五层防刷与 Cloud `403`） | `e2e` `typecheck` + `test:unit` 全绿；`--suite smoke`/`cloud`/`ext-portal` 单体与 Cloud 双态通过 |
| **`T4`** | [`#482`](https://github.com/atengk/ateng-solid/issues/482) | `[fullstack]` | `#478`、`#481` | **根仓 `e2e/` `createPortalPage` 与 `--suite portal` 双切片全端闭环**：在 `test-fixtures.ts` 新增 `createPortalPage` 夹具；落地 `portal-core.spec.ts`（`@portal-core`：裸 HTTP 真 SSR/SEO/转义 JSON-LD/`sitemap.xml`/`robots.txt`、双管理端发文秒级生效、`ptk_` 草稿预览、浏览器真验证码留资与下载、离线 `X-Forwarded-Host` 多租户隔离/停用拦截/未知域名 `404` 零反射）与 `portal-collab.spec.ts`（`@portal-collab`：`Notice`/`Message`/`AuditDiff`/`i18n` 四扩展 SPI 联动） | `solid.sh test all --mode monolith --suite portal` 与 `--mode cloud --suite portal` 全绿 |
| **`T5`** | [`#483`](https://github.com/atengk/ateng-solid/issues/483) | `[fullstack]` | `#478`、`#482` | **脚手架脱壳引擎升级 `SCHEMA_VERSION = '1.6'`、第 23 项扩展与第 5 项共享资产及守卫补齐**：升级 `schema.mjs`/`derive.mjs`（六端禁全 `none`、3 项覆写与 `PORTAL_PUBLIC_ORIGIN` 留空、双重隐式兼容收敛）；升级 `extensions-manifest.mjs`（第 5 项 `vben-markdown-sanitize` 共享资产 + 第 23 项 `portal` 扩展全声明）；升级 `guards.mjs`（`PORTAL_WEB_ANCHORS`、`solid[-_]portal` 残留守卫与跳过规则）与 `fs-ops.mjs`；更新基础单测断言至 `1.6` | 脱壳基础单测（`schema`/`derive`/`guards`/`protection-and-yaml`）全绿，双红线与未锁版拦截精准生效 |
| **`T6`** | [`#484`](https://github.com/atengk/ateng-solid/issues/484) | `[fullstack]` | `#479`、`#483` | **落地 `adapters/portal-web.mjs`、Compose 留存放宽、双模板联动与 7 仓分发**：实现 `adapters/portal-web.mjs`（品牌/主色/Logo+Favicon 槽位/容器与双工作流改写/保留 `pnpm-lock.yaml`）；升级 `adapters/root.mjs`（放宽 Compose 留存与 `server + portal-web` 去 Profile、修 `.gitignore`、`--keep-e2e` 细粒度联动）；同步 `runtime-and-deploy.mjs` 与 `downstream-docs.mjs`（`renderPortalWebAgentsMd` + Monorepo `portal-web-ci`）；升级 `index.mjs`（第 6 位 `single-portal-web` 前置探测与 `--verify` 四合一）；在 `workspace.sh` 登记 `portal-web.mjs` 并执行 `sync-tools` 7 仓分发 | `workspace.sh sync-tools && workspace.sh check-tools` 7 子仓全绿；`--dry-run --json` 报告与生成脚本 `bash -n` 无误 |
| **`T7`** | [`#485`](https://github.com/atengk/ateng-solid/issues/485) | `[fullstack]` | `#484` | **真实副本脱壳回归全绿保持与 `REAL-EXT-51 ~ 54` 落地**：更新拷贝过滤器跳过 `.react-router`/`build`/`.env.*.local`；保障 `REAL-EXT-1 ~ 50` 全绿；新增 `REAL-EXT-51`（`portal` + `vben-markdown-sanitize` 四态交叉）、`REAL-EXT-52`（全工作区 `v1.6` 多态 + 单留门户无 Profile + 双兼容收敛）、`REAL-EXT-53`（`single-portal-web` 实跑四合一，支持 `SOLID_SKIP_PORTAL_VERIFY=1`）与 `REAL-EXT-54`（负例与守卫专项） | `node --test scripts/customize/tests/*.test.mjs` 全量通过 |
| **`T8`** | [`#486`](https://github.com/atengk/ateng-solid/issues/486) | `[fullstack]` | `#482`、`#485` | **新建 `ateng-solid-portal-web/docs/deployment.md` 并一次性 1:1 拉平第六阶段全仓文档**：落盘部署与公网签收手册，按第 8 章清单一次性同步 7 子仓、根仓、Scripts、Customize、E2E、Skill、Specs（含修正蓝图 `SOLID_EXT_PORTAL_ENABLED`）与 4 份既有 ADR 交付态 | `workspace.sh check-rules && workspace.sh check-tools` 7 子仓全绿；全量文档零本地路径/盘符/明文凭据/临时回指词 |

> **验证门禁纪律**：遵循工作区验证时机规定，日常增量编码仅运行受影响模块最小验证，全部工单收口准备推送前统一执行全量验证门禁。
