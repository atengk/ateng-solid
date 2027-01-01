# ADR-0016: 企业官网与内容门户架构 (`ateng-solid-portal-web`)、React Router v8 SSR 选型、废止 `satoken-portal` 与单一扩展协同决策

- **状态**：`Accepted`（`2027-01-01` 第六阶段 `Spec 14A ~ 14D` 全部完成工程交付与全仓 1:1 文档收口，配套 [`ateng-solid-portal-web/docs/deployment.md`](../../ateng-solid-portal-web/docs/deployment.md) 生产部署与公网签收手册；上游三大底座 `v1.3.0` 零改造；公网双跳反代、多域名与搜索引擎抓取验真归口非阻塞人工签收清单）
- **日期**：`2026-12-31`（交付收口修订：`2027-01-01`）
- **作者**：`Ateng`
- **关联模块**：`ateng-solid` 根工作区、[`ateng-solid-portal-web`](../../ateng-solid-portal-web/README.md)（[`CONTEXT.md`](../../ateng-solid-portal-web/CONTEXT.md) · [`deployment.md`](../../ateng-solid-portal-web/docs/deployment.md) · [`ADR-0001`](../../ateng-solid-portal-web/docs/adr/0001-unified-express-ssr-runtime-and-safe-hast-pipeline.md) · [`ADR-0002`](../../ateng-solid-portal-web/docs/adr/0002-seo-zero-reflection-proxy-interactions-and-dual-news-routing.md)）、[`ateng-solid-server`](../../ateng-solid-server/CONTEXT-MAP.md)（[`ateng-solid-ext-portal/CONTEXT.md`](../../ateng-solid-server/ateng-solid-ext-portal/CONTEXT.md)）、[`ateng-solid-admin-web`](../../ateng-solid-admin-web/CONTEXT.md)、[`ateng-solid-admin-web-vben`](../../ateng-solid-admin-web-vben/README.md)、[`e2e`](../../e2e/README.md)、[`deploy/compose/`](../../deploy/compose/compose.yaml)、[`scripts/customize/`](../../scripts/customize/README.md)（[`第六阶段架构总蓝图`](../specs/phase6-portal-blueprint.md) · [`Spec 14A`](../specs/phase6-spec14a-ext-portal-and-admin.md) · [`Spec 14B`](../specs/phase6-spec14b-portal-web-repo-and-ssr-chassis.md) · [`Spec 14C`](../specs/phase6-spec14c-portal-web-features-and-seo.md) · [`Spec 14D`](../specs/phase6-spec14d-workspace-e2e-and-customize.md) · [`高保真门户原型`](../prototypes/phase6-portal/README.md) · [`ADR-0001`](./0001-polyrepo-workspace-and-contract-sync.md) · [`ADR-0004`](./0004-foundation-driven-framework-coevolution.md) · [`ADR-0005`](./0005-kernel-plus-pluggable-extensions.md) · [`ADR-0008`](./0008-scaffold-customization-and-agent-handoff.md) · [`ADR-0009`](./0009-unified-low-conflict-port-scheme.md) · [`ADR-0011`](./0011-workspace-dual-driven-e2e-testing.md) · [`ADR-0012`](./0012-container-delivery-and-dual-registry-release.md) · [`ADR-0015`](./0015-cross-platform-desktop-and-companion-architecture.md)）

---

## 1. 背景与决策驱动

前五阶段交付双轨 B 端管理后台（`admin-web` / `admin-web-vben`）、C 端移动消费矩阵（`mp` / `app`）与内部员工桌面效率工作台（`desktop`）后，`ateng-solid` 启动第六阶段企业对外官网与内容门户 **`ateng-solid-portal-web`**（技术栈锁定 React）架构规划。经三路一线源码与生态实证调研（[`React 19 SSR 与 UI 调研`](../specs/_research/phase6-portal-react-ssr-and-ui-stack.md) · [`后端公开门户与扩展接缝调研`](../specs/_research/phase6-portal-backend-and-foundation-seams.md) · [`工作区脚本、容器、E2E 与脱壳 v1.6 调研`](../specs/_research/phase6-portal-workspace-and-customize-seams.md)）与离线高保真交互原型审定，建仓前须锁定七项高反转成本的系统级架构决策：

1. **对外门户真 SEO 与 React 19 渲染架构定型**：面向搜索引擎与社媒卡片抓取的动态 CMS 官网无法接受纯 SPA 空壳 HTML；须在 React Router v8 Framework Mode、Next.js 16.5、TanStack Start 与纯 Vite SPA 间权衡真 SEO、多租户缓存透明度、工作区工程一致性与离线测试成本。
2. **历史预留 `satoken-portal` 账号域纠偏**：第二阶段早期蓝图在 `ext-member` 尚未建仓时曾预留 `/portal/**` + 第三套 `satoken-portal` 认证体系；现全框架已有 `sys_user`（B 端）与 `ext_member_user`（C 端），亟需决策是否废止第三套割裂认证域。
3. **Node 22 `fetch()` 丢弃 `Host` 头与多租户安全防串站**：本机实测证实 Node 22 原生 `fetch()` 静默覆写 `Host` 为内网容器地址，且源码审计暴露单体 `@Anonymous` 仍同步后台登录态及公开接口单 IP 限流风险，必须从传输与缓存架构彻底封闭串站与缓存投毒。
4. **正文安全渲染与双轨管理端对齐**：后端无重型白名单 HTML 净化库，若存储裸 HTML 既增 Stored XSS 风险又导致双管理端编辑器分叉；须拍板单一安全正文载体。
5. **后端扩展组织粒度、零强绑原则与底座改动边界**：按门户真实需求决定新建还是复用既有扩展（明确排除 `ext-ai`），并核定是否触发上游底座改造。
6. **生产容器镜像、双跳反代限流与全生命周期治理**：SSR 门户无法复用纯静态 `nginx-unprivileged` 镜像，须锁定非 root Node 22 容器基线、Compose 启停策略、32 档真 SSR E2E 与脱壳 `v1.6`（含 `deploy/compose/` 留存边界扩充）。

---

## 2. 核心决策（七大架构支柱）

### 2.1 产品定位与永久裁出边界

- **企业对外官网 + CMS 内容发布与线索门户**：面向外部访客与潜在客户，承载站点全局治理与多域名、10 类受控结构化首页区块、品牌自定义单页、产品与解决方案、客户案例、新闻资讯与企业公告（含站内检索与定时发布）、帮助文档与公开资料下载及五层防刷商务留资表单。
- **显式永久裁出**：排除 `ext-ai`、自由画布型低代码建站器、公开社区论坛与开放式评论、完整在线商城购物车结算（归 `mp`/`app` + `ext-mall`）及第三套管理后台 CRUD。

### 2.2 锁定 React Router v8.5 Framework Mode（Vite 8 SSR）与前端底座豁免

- **渲染框架定型**：锁定 **React 19 + React Router v8.5 Framework Mode（Vite 8 SSR + `@react-router/express` 薄生产 Server，约 80~120 行）**，Node 运行时锁定 **`>=22.22.0`**（淘汰纯 Vite SPA）。
  - 与 `ateng-solid-desktop` 保持最大工程同构（同 React 19.3 / Vite 8 / `react-router 8.5` / `@tailwindcss/vite` / `@base-ui/react 1.10` / `typescript ~6.0.3` / `VITE_*` 零改 `contracts.md`）；
  - v8 `middleware` + `RouterContextProvider` 无黑盒隐式缓存，多租户隔离完全显式透明；`loader`/`action` + `createRoutesStub` 100% 适配离线 Vitest 5 单测。
- **视觉、动效与安全内容基线**：延续 `Precision Slate & Cobalt`（独立前缀 `--solid-portal-*` + 换色围栏）、唯一无头原语 `@base-ui/react 1.10`、`motion 15.1`（`<LazyMotion features={domAnimation} strict>` + `<MotionConfig reducedMotion="user">`，禁首屏 Hero `opacity: 0`）；正文锁定 **纯 Markdown 单一权威载体** + 服务端独占 `rehype-sanitize` 前置清洗与 `shiki` 代码高亮编译，ESLint 4 条硬禁令封禁 `@atengk/*`、`radix-ui`、全仓 `dangerouslySetInnerHTML` 与客户端导入 `*.server.ts`；多语言锁定 **默认语种无前缀 `/` + 次语种 `/en-US/...`**，输出完整 `hreflang` 与转义 `<` ➔ `\u003c` 的 JSON-LD。
- **显式豁免 [`ADR-0004`](./0004-foundation-driven-framework-coevolution.md) 前端底座门禁**：永久不引入 Vue 生态 `ateng-ui`（`@atengk/*`），豁免前端试金石与 `yalc` 门禁，并与同为 React 栈的 `ateng-solid-desktop` 严守跨端零私有共享前端源码包。

### 2.3 正式废止 `satoken-portal`、确立多租户零串站与三维进程缓存

- **废止冗余第三套认证域**：正式废止第二阶段早期预留的 `satoken-portal` / `loginType = "portal"`，门户首期坚守 **100% 纯公开匿名访问**，不耦合 `ext-member` 登录态。
- **同源受控代理与 `X-Portal-Host` 协议**：浏览器仅与门户同源通信，由薄 Server 内白名单 **`Scoped Portal Proxy`**（仅 `/portal/**`、`/public/ext/i18n/**`、`/storage/local/download`）转发；SSR 回源统一经 **`X-Portal-Host`** 传递规范化外网主机名（绕开 Node 22 `fetch()` 静默覆写 `Host`），后端仅在物理来源命中 `trusted-proxies` 时按 `X-Portal-Host ➔ X-Forwarded-Host ➔ Host` 提取且严格零反射（Canonical 仅取站点 `primary_domain`）。
- **防单体串染与停用实时零容忍**：Cloud 网关将 `/portal/**` 纳入 `anonymous-only-paths` 且严禁开放匿名 `X-Tenant-Id` 白名单；后端服务层完全忽略入站 `TenantContextHolder`，经 `runWithoutTenant` 反查后**每次实时核验纯 L2 `RemoteTenantService.isTenantAvailable`**，停用/过期租户与未知域名一律硬返 `404`（绝不回落平台默认站 `0`）；本地/未绑域名兜底采用 `/s/:siteCode/**`（默认 `noindex`）。
- **SSR 三维进程短缓存**：SSR 进程内维护 `(siteHostKey, locale, cacheKey)` 30~60s 短 TTL LRU + Single-Flight 合并缓存（协同后端强 `ETag`/`304` 保护后端 IP 限流），写请求/草稿预览/搜索/错误页强制 `private, no-store`；首期不建后端推送 Webhook 主动失效或前端共享 Redis。

### 2.4 单一官方扩展 `ateng-solid-ext-portal`、12 表模型与底座零改动

- **单一高内聚扩展（挂 `cloud-system`、Cloud 三壳不动）**：新建 **`ateng-solid-ext-portal`**（菜单 `70000~70999`、错码 `131000~131999`、Flyway `300`、`isTenantPackageGated=true`、默认 `enabled=false` Opt-in + `lead.enabled` 子开关），不入 `cloud-auth`、零新增 Dubbo 契约。
- **精炼 12 表双库对称模型**：1:1 租户站点（单站多域名，`ext_portal_site_domain` 物理删）+ 主表/`*_i18n` 翻译子表 + 统一 `ext_portal_entry` 聚合 6 类公开内容（`PAGE`/`PRODUCT`/`CASE`/`NEWS`/`NOTICE`/`DOC`）+ `ext_portal_download` + `ext_portal_lead{,_log}`。
- **不写死强绑既有扩展 + 3 项弱联动 + 双轨管理端 1:1 六视图**：媒体直调底座 `StorageOperations` + 魔数校验（**禁传裸 `.svg`**、仅存 `objectKey`）、定时发布内置 `@Scheduled`、检索内置双库 ANSI `LIKE` + `PortalSearchEngine` 扩展口；经 `common/spi` 零编译耦合弱联动 `NoticeSendService`、`MessageSendService` 与 `AuditDiffService`；匿名留资采用五层防刷（`GET /portal/captcha` `scene = "pl_" + siteTenantId` 物理隔离）与 10 分钟只读 `ptk_` 草稿预览；双轨管理端 1:1 落地 6 视图（`admin-web` 用已发版 `@atengk/editor-vue@^1.3.0` Markdown，VBen 用内置 `markdown-it` 双栏，后台写接口标 `@XssIgnore`）。
- **上游底座 `v1.3.0` 零改造**：因锁定同源 BFF 拓扑、不支持独立域名浏览器跨域直调单体 `/portal/**`，确认 `ateng-boot 1.3.0`、`ateng-cloud 1.3.0` 与 `ateng-ui 1.3.0` **零底座改动（不触发 `[B99]` 候选）**。

### 2.5 端口 `28004`、`ADR-0012` Node 22 容器与 Compose `profiles: ["portal"]`

- **`ADR-0009` 划拨 `28004`**：本地 `dev`、生产预演 `start` 与容器宿主机映射三态一致占用 `28004`（余 `28005 ~ 28099`）。
- **非 root 单进程 Node 22 SSR 容器**：直接参数化官方 `${BASE_IMAGE_REGISTRY}/library/node:22-alpine`（Dockerfile 内建非 root `uid 1001`，零新增外部基础运行镜像仓），监听 `8080`、Node 原生 `fetch` 探活 `/healthz`、沿用 GHCR + 阿里云 ACR 双架构 `crane` 同步。
- **根仓 Compose 按需启用与双跳代理限流**：在根仓 `deploy/compose/{compose.yaml,compose.cloud.yaml}` 为 `portal-web` 声明 `profiles: ["portal"]`（对齐 `ext-portal.enabled=false` 与 4G 预算，`deploy.sh update portal-web` 未激活时静默跳过）；明确双跳代理真实 IP 配置（Cloud `SOLID_GATEWAY_TRUSTED_PROXY_COUNT=2`、单体 `SOLID_TRUSTED_PROXIES`）。

### 2.6 32 档真 SSR E2E（`ADR-0011`）与白标脱壳 `v1.6`（`ADR-0008`）

- **32 档双驱动 E2E**：复刻 `mp` 实启 `28004`（默认 `E2E_PORTAL_RUN_MODE=preview` 验收生产 SSR HTML/缓存头/零 Hydration 报错），新增 `--suite ext-portal` 与双切片 `--suite portal`（`@portal-core` + `@portal-collab`），离线注入 `X-Forwarded-Host` 验多租户并补齐 `ext=off` 守卫。
- **白标脱壳 `SCHEMA_VERSION = '1.6'`**：新增 `portalWebVariant`（`portal`/`none`）、六端禁全 `none`、`single-portal-web`（探测顺位强制排在 `single-admin-web` 之前，正交指纹锁定 `react-router.config.*` / `@react-router/node` 且无 `@atengk/vue`）、显式 `--portal-web portal` 强校 `portal` 扩展 + `<= 1.5`/老 CLI 双重隐式收敛、`deploy/compose/` 留存放宽为 `keepServer && (keepAdminWeb || keepAdminWebVben || keepPortalWeb)`、`.react-router`/`build` 跳过、`PORTAL_WEB_ANCHORS` 与 `REAL-EXT-51 ~ 54` 真实副本回归。

---

## 3. 备选方案与权衡

| 备选方案 | 放弃原因 |
| :--- | :--- |
| **纯 Vite + React 19 SPA（含预渲染）** | 动态 CMS 发文与多租户自定义域名无法产出真实首屏 HTML、动态 OG 卡片与实时 `sitemap.xml`，且 `vite-plugin-prerender` 已停更逾 4 年 |
| **Next.js 16.5 App Router** | 引入 Turbopack + PostCSS + `NEXT_PUBLIC_*`（突破 `contracts.md`），Vitest 官方不支持离线单测异步 RSC，且多租户 `"use cache"` 防投毒心智税高于 React Router v8 显式 `middleware` |
| **TanStack Start + Nitro v3** | Nitro v3 日期版本与 RSC 插件迭代节奏过于激进，离线测试范式成熟度尚不及 React Router v8，不适合作为长周期开源脚手架基线 |
| **保留早期预留的第三套 `satoken-portal` 账号体系** | 全框架已有 `sys_user` 与 `ext_member_user`，另造第三套认证域徒增跨壳与表维护成本且削弱公开门户缓存命中率 |
| **将门户拆分为 `ext-cms` + `ext-portal` 双扩展，或为 6 类内容各拆独立主表+翻译表** | 扩展间物理零依赖守卫会倒逼 `common/spi` 胶水泛滥，6 类内容分表会膨胀至 20+ 表与 6 套重复发布/检索/Sitemap 逻辑 |
| **存储裸富文本 HTML 或允许上传裸 `.svg`** | 后端无重型白名单 HTML 净化库且易引入 Stored XSS；纯 Markdown + 服务端先清洗后 `shiki` 高亮与仅放行栅格图片更安全简洁 |
| **自建 `ghcr.io/atengk/node22-runtime` 或在根仓 Compose 常驻拉起 `portal-web`** | 参数化官方 `node:22-alpine` 零外部镜像仓维护税；`profiles: ["portal"]` 避免默认未启 `ext-portal` 时白占 4G 云主机内存并返回 `503` |
| **支持独立域名浏览器跨域直调单体 `/portal/**`（触发 `[B99]`）** | 同源 `Scoped Portal Proxy` / SSR BFF 已天然消除浏览器跨域，无需为非主流拓扑强行改动已锁版 `ateng-boot 1.3.0` |

---

## 4. 对上下游与既有 ADR 的影响

- **[`ADR-0004`](./0004-foundation-driven-framework-coevolution.md)**：追加 `2026-12-31` 门户端演进注记，明确 `ateng-solid-portal-web` 显式豁免前端 `ateng-ui` / `yalc` 门禁，后端 `v1.3.0` 零底座改造。
- **[`ADR-0008`](./0008-scaffold-customization-and-agent-handoff.md)**：已于 `2027-01-01` 随 `Spec 14D` 落地脱壳 `SCHEMA_VERSION = '1.6'`、第 23 项 `portal` 扩展、第 5 项共享资产 `vben-markdown-sanitize`、7 仓单仓分发与 `REAL-EXT-51 ~ 54`。
- **[`ADR-0009`](./0009-unified-low-conflict-port-scheme.md)**：正式划拨 **`28004`** 予 `ateng-solid-portal-web`，剩余前端预留号段收口为 `28005 ~ 28099`。
- **[`ADR-0011`](./0011-workspace-dual-driven-e2e-testing.md)**：已于 `2027-01-01` 随 `Spec 14D` 落地 32 档真 SSR + 离线多租户 E2E（`--suite ext-portal` 与双切片 `--suite portal` + `ext=off` 守卫）。
- **[`ADR-0012`](./0012-container-delivery-and-dual-registry-release.md)**：已于 `2027-01-01` 随 `Spec 14B`/`14D` 落地 `ateng-solid-portal-web` 非 root Node 22 SSR 容器、Compose `profiles: ["portal"]`、`deploy.sh` Profile 守卫、双跳代理配置契约与 `docs/deployment.md`。
- **[`docs/agents/contracts.md`](../agents/contracts.md)**：增补 `/portal/**` 纯匿名契约与废止 `satoken-portal` 声明、`X-Portal-Host` 透传头、菜单种子 `70000~70999` 与错码 `131000~131999` 配额及 `28004` 端口速查，经 `workspace.sh sync-rules` 同步全仓。
- **[`CONTEXT-MAP.md`](../../CONTEXT-MAP.md)**、[`docs/specs/README.md`](../specs/README.md)、[`docs/adr/README.md`](./README.md)、[`llms.txt`](../../llms.txt) 与 [`README.md`](../../README.md)：已完成第六阶段 `Spec 14A ~ 14D` 全量交付态 1:1 文档拉平。

### 4.1 交付闭环与 `Spec 14D` 实证校准注记（`2027-01-01`）

在 `Spec 14A ~ 14D` 工程落地与全仓源码实证过程中，固化以下 5 项增量校准结论（均已同步回写对应代码、脱壳清单与运维文档，零突破本 ADR 既定架构红线）：

1. **真实环境变量主开关校准**：后端 `ext-portal` 开关环境变量真源为 **`SOLID_EXT_PORTAL_ENABLED`**（同步修正第六阶段蓝图早期多余 `ATENG_` 前缀笔误），与全仓 `SOLID_EXT_*_ENABLED` 命名体系严格一致。
2. **VBen 侧 Markdown 渲染依赖共享引用计数化**：实证发现 `admin-web-vben` 中 `ext-ai` 与 `ext-portal` 共同依赖 `markdown-it` 与 `dompurify`（含 `cspell` 词条），在脱壳引擎 `v1.6` 升格为第 5 项 `SHARED_FOUNDATION_ASSETS`（`vben-markdown-sanitize`，`owners: ['ai', 'portal']`），仅两者同时裁除时才清理依赖，根治单裁 `ai` 保留 `portal` 击穿 VBen 构建的风险。
3. **门户静态兜底图标与 503 自定义 Logo 槽位闭环**：补齐 `ateng-solid-portal-web/public/favicon.svg` 与 `BRAND_CONFIG.faviconSrc`（`app/root.tsx` 回退），并修正 `BrandMark.tsx` 在 503 静态兜底态下同样响应自定义 Logo，使白标脱壳 `--logo` / `--favicon` 在后端离线与正常渲染双态保持一致。
4. **纯后端 + 门户单前端交付自动去 Profile 规则**：在根仓 `deploy/compose/` 留存条件放宽为 `keepServer && (keepAdminWeb || keepAdminWebVben || keepPortalWeb)` 的基础上，当下游仅保留 `server + portal-web`（`adminWebVariant = 'none'`）时，脱壳引擎自动去除 `portal-web` 服务的 `profiles: ["portal"]` 约束并将门户作为默认常驻服务，确保 `./deploy.sh start` 一步拉起全栈；同时保留任一 PC 管理端时继续保留 `profiles: ["portal"]` 与 `deploy.sh` Profile 守卫。
5. **真实副本脱壳回归编号收口**：在持续护航既有 `REAL-EXT-1 ~ 50` 零击穿的前提下，第六阶段门户扩展交叉裁剪、多态矩阵、`single-portal-web` 四合一实跑及负例守卫统一收敛登记为 **`REAL-EXT-51 ~ 54`**。
