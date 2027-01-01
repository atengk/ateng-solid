# 第六阶段：企业官网与内容门户 (`ateng-solid-portal-web` · React 19 SSR) 架构总蓝图 (Phase 6 Blueprint)

> **阶段定位**：`Blueprint ➔ Spec ➔ Ticket`（依据 [`AGENTS.md`](../../AGENTS.md) 重型任务门禁）。本文档为 `ateng-solid` 第六阶段对外企业官网与 CMS 内容发布门户 **`ateng-solid-portal-web`**（React 19 + React Router v8.5 Framework Mode 真 SSR、开发与容器宿主机默认端口 **`28004`**）、后端单一官方可插拔扩展 **`ateng-solid-ext-portal`** 及双轨管理端 1:1 运营治理面的架构总蓝图唯一真源（当前状态：**已完成全期工程交付与全仓 1:1 文档收口**，[`Spec 14A`](./phase6-spec14a-ext-portal-and-admin.md) ~ [`Spec 14D`](./phase6-spec14d-workspace-e2e-and-customize.md) 全量闭环，配套 [`ateng-solid-portal-web/docs/deployment.md`](../../ateng-solid-portal-web/docs/deployment.md) 生产部署与公网签收手册；公网 HTTPS 双跳反代、多域名 DNS/TLS 与搜索引擎抓取验真见人工签收清单；经实证核验，既有已锁版 **`ateng-boot 1.3.0` / `ateng-cloud 1.3.0` / `ateng-ui 1.3.0` 零底座改造**）。
>
> **一手调研证据、交互原型与架构决策真源**：[`ADR-0016`](../adr/0016-enterprise-portal-react-ssr-and-cms-architecture.md) · [`ADR-0004`](../adr/0004-foundation-driven-framework-coevolution.md) · [`ADR-0005`](../adr/0005-kernel-plus-pluggable-extensions.md) · [`ADR-0008`](../adr/0008-scaffold-customization-and-agent-handoff.md) · [`ADR-0009`](../adr/0009-unified-low-conflict-port-scheme.md) · [`ADR-0011`](../adr/0011-workspace-dual-driven-e2e-testing.md) · [`ADR-0012`](../adr/0012-container-delivery-and-dual-registry-release.md) · [`contracts.md`](../agents/contracts.md) · [`foundation-enhancements-checklist.md`](./foundation-enhancements-checklist.md) · [`React 19 SSR 与 UI/安全生态调研`](./_research/phase6-portal-react-ssr-and-ui-stack.md) · [`后端公开门户与可扩展领域接缝调研`](./_research/phase6-portal-backend-and-foundation-seams.md) · [`工作区脚本、容器、E2E 与脱壳 v1.6 调研`](./_research/phase6-portal-workspace-and-customize-seams.md) · [`第六阶段高保真可交互 HTML 原型`](../prototypes/phase6-portal/index.html)

---

## 1. 战略定位、原则与永久裁出范围

### 1.1 第六阶段目标全景

在前五阶段已完整落地双轨 B 端 PC 管理后台（`admin-web` / `admin-web-vben`）、双端 C 端移动消费矩阵（`mp` / `app`）与内部员工原生桌面效率工作台（`desktop`）的基础上，第六阶段补齐 `ateng-solid` 全端版图中唯一空缺的对外公开展示与内容营销触点——独立子仓 **`ateng-solid-portal-web`**，实现四项核心价值：

1. **精准补齐对外官网 + CMS 内容发布与线索闭环定位**：面向外部访客与潜在客户，聚焦品牌官网、10 类受控结构化首页区块、品牌自定义单页、产品与解决方案、客户案例、新闻资讯与企业公告（含站内检索与定时发布）、帮助文档与公开资料下载、商务咨询/试用留资表单及中英双语浅深色全响应体验，与既有 5 个客户端形成清晰互补、零功能重叠。
2. **确立真 SEO 一等公民与工作区 React 19 同构工程基线**：采用 **React 19 + React Router v8.5 Framework Mode（Vite 8 SSR + `@react-router/express` 薄生产 Server）**，原生兑现动态 CMS 首屏完整 HTML、动态 Meta/OG、转义 JSON-LD、动态 `sitemap.xml` / `robots.txt` 与双语 `hreflang`，并与既有 React 端 `ateng-solid-desktop` 保持最大工程同构（同 Vite 8 / `VITE_*` / `@base-ui/react` / Tailwind v4 / `typescript ~6.0.3` / 离线 Vitest 5）且坚守零私有前端共享包。
3. **单一高内聚后端扩展、零强绑既有扩展与底座 `v1.3.0` 零改动**：新建单一官方可插拔扩展 **`ateng-solid-ext-portal`**（挂 `bootstrap` 与 `cloud-system`，`70000~70999` / `131000~131999` / Flyway `300` / 精炼 12 表双库对称），不写死强绑 `ext-file`/`ext-job-local`/`ext-notice`/`ext-i18n`，仅经 `common/spi` 零编译耦合弱联动 `NoticeSendService`、`MessageSendService` 与 `AuditDiffService`，并在双轨管理端落地 1:1 六视图运营后台；经实证核验，`ateng-boot 1.3.0` 与 `ateng-cloud 1.3.0` **零底座改造阻塞**。
4. **一次性全生命周期闭环交付**：涵盖 `ADR-0009` 端口 **`28004`**、`workspace.sh` 7 子仓分发、`solid.sh` SSR 探活、`ADR-0012` 非 root Node 22 单进程生产容器（GHCR + 阿里云 ACR + Compose `profiles: ["portal"]` 按需启用）、根仓 32 档真 SSR + 离线多租户 E2E 验收及脚手架白标脱壳 **`SCHEMA_VERSION = '1.6'`**，无半成品“二期”。

### 1.2 六条不可妥协架构红线

1. **100% 纯公开匿名访客边界与废止 `satoken-portal`**：彻底废止早期第二阶段蓝图预留的第三套独立 `satoken-portal` 账号体系，首期亦不耦合 `ext-member` 登录态；`/portal/**` 在 Cloud 网关强制纳入 `anonymous-only-paths`（清洗误带 `satoken-admin`/`satoken-app` 并签发 `Same-Token`），**严禁开放匿名 `X-Tenant-Id` 白名单**。
2. **多租户防串站与零反射安全闭环**：
   - 后端 `/portal/**` 服务层**完全忽略入站 `TenantContextHolder`**（规避单体 `@Anonymous` 同步后台登录态串染）；
   - SSR 内网回源一律经专用只读头 **`X-Portal-Host`** 透传规范化外网主机名（绝不依赖会被 Node 22 `fetch()` 静默覆写的 `Host` 头），后端仅对物理对端命中 `trusted-proxies` 的来源按 `X-Portal-Host ➔ X-Forwarded-Host 首项 ➔ Host` 提取；
   - 对外 Canonical / Sitemap 绝对链接一律取自站点表权威 `primary_domain`（**严禁反射入站 Host**）；
   - 域名反查后**每次实时调用 `RemoteTenantService.isTenantAvailable(siteTenantId)`**（纯 Redis L2 `TenantStatusCache`，绝不缓存在门户 L1），停用/过期/软删租户与未绑定未知域名一律硬拦截返回 `404`（**绝不回落平台默认站 `0`**）。
3. **纯 Markdown 权威存储与全仓零裸 HTML / 零裸 SVG 安全红线**：产品、案例、新闻、公告、单页与帮助文档正文统一锁定 **规范 Markdown** 存储；SSR 服务端独占执行 `rehype-sanitize` 前置清洗与 `shiki` 代码高亮编译，**全仓 ESLint 硬禁 `dangerouslySetInnerHTML`**；公开媒体上传仅放行经魔数校验的栅格图片（`jpg/jpeg/png/webp/gif/ico`），**严禁上传裸 `.svg`** 防 Stored XSS。
4. **前后端不对称底座治理与跨端零共享源码包（[`ADR-0016`](../adr/0016-enterprise-portal-react-ssr-and-cms-architecture.md)）**：`ateng-solid-portal-web` 永久不引入 Vue 生态 `ateng-ui`（`@atengk/*`），显式豁免 `ADR-0004` 前端底座试金石与 `yalc` 门禁，并与同为 React 栈的 `ateng-solid-desktop` 保持独立仓库、零私有前端共享包；后端坚守 Cloud 精简三壳（不增壳、不入 `cloud-auth`）与 `ADR-0004` 零补丁红线。
5. **同源受控代理与双跳反代限流闭环**：浏览器与门户同源交互，由薄 Node Server 内的 **`Scoped Portal Proxy`** 严格按白名单转发 `/portal/**`、`/public/ext/i18n/**` 与 `/storage/local/download`（绝不透传 `/admin/**`/`/app/**`），生产双跳反代下须配 `SOLID_GATEWAY_TRUSTED_PROXY_COUNT=2`（Cloud）或将反代与网桥 CIDR 纳入 `SOLID_TRUSTED_PROXIES`（单体），防止公网留资共享单容器 IP 踩爆限流。
6. **草稿预览零后台凭据暴露**：后台草稿预览经 `/admin/ext/portal/preview-token` 签发 10 分钟高熵只读 Redis 令牌 `ptk_...`（绑定 `tenantId + targetType + targetId`），门户 `?previewToken=ptk_...` 强制 `Cache-Control: private, no-store` + `noindex`，绝不向公开站传递 `satoken-admin`。

### 1.3 明确永久裁出范围（Out of Scope）

- **AI 知识库与企业助手（`ext-ai`）**：已明确排除，不接入企业门户端。
- **冗余第三套门户账号体系（`satoken-portal` / `loginType = "portal"`）与首期 C 端会员登录耦合**：废止 `satoken-portal`，首期门户保持 100% 纯公开匿名访问，不耦合 `ext-member` 登录态。
- **独立域名浏览器跨域直调单体 `/portal/**`**：统一采用同源 `Scoped Portal Proxy` / SSR BFF 标准拓扑，不为此触发单体路径级动态 CORS 底座改造（`[B99]`）。
- **自由画布型低代码拖拽建站器与裸 HTML/SVG 上传**：不做自由像素排版画布，改用 10 类受控结构化区块 + 规范 Markdown；公开媒体严禁裸 `.svg`。
- **后端推送 Webhook 主动清前端 SSR 缓存或前端强绑共享 Redis**：保持单进程 Node 容器零中间件耦合，依靠后端强 `ETag`/`304` + SSR 进程内 30~60s 短 TTL 合并缓存实现最长 60s 全局生效（草稿预览直穿即时可见）。
- **公开社区论坛与开放式评论盖楼**（规避 UGC 内容合规与重审链路）。
- **完整在线商城购物车与交易结算闭环**（已由 `ateng-solid-mp` / `ateng-solid-app` + `ext-mall` 承接，门户仅保留询盘留资与受控外链）。
- **第三套企业管理后台 CRUD**（门户运营维护 100% 归口 `ateng-solid-admin-web` 与 `ateng-solid-admin-web-vben` 双轨管理端）。

---

## 2. 全栈拓扑、多租户解析链与领域词汇表

```mermaid
flowchart LR
    subgraph Visitors["公网访客与搜索引擎爬虫"]
        USER["桌面 / 移动浏览器 & SEO 爬虫<br/>Host: www.acme.com / en-US/..."]
    end

    subgraph Edge["外层 HTTPS 反代 (Nginx / SLB · 可选)"]
        NGX["TLS 终止 & 透传<br/>Host · X-Forwarded-Host<br/>X-Forwarded-Proto · X-Forwarded-For"]
    end

    subgraph Portal["ateng-solid-portal-web (:28004 -> :8080 · 非 root Node 22)"]
        SSR["React Router v8.5 Framework Mode (Vite 8 SSR)<br/>@react-router/express 薄 Server<br/>1. /healthz 零依赖探活<br/>2. 三维进程 LRU (siteHostKey, locale, cacheKey) + Single-Flight<br/>3. Safe Content Pipeline (Markdown -> rehype-sanitize -> Shiki)<br/>4. Scoped Portal Proxy (/portal/**, /public/ext/i18n/**, /storage/local/download)"]
    end

    subgraph Backend["ateng-solid-server (:28100 · 单体 / Cloud 精简三壳)"]
        GW["cloud-gateway (零 DB)<br/>/portal/** -> anonymous-only-paths<br/>排除加解密/验签 · 读(0)/写(-10)分离限流<br/>SOLID_GATEWAY_TRUSTED_PROXY_COUNT=2"]
        EXT_P["ateng-solid-ext-portal (挂 bootstrap / cloud-system)<br/>Flyway 300 (12 表) · 菜单 70000~70999 · 错码 131000~131999<br/>1:1 租户站点 · 纯 L2 租户实时核验 · 强 ETag/304 + Pub/Sub<br/>scene=pl_{tenantId} 隔离验证码 · ptk_ 草稿预览 · 禁裸 SVG 存储"]
        SPI["零编译耦合弱联动 SPI (Noop 兜底)<br/>NoticeSendService · MessageSendService · AuditDiffService"]
    end

    subgraph Admin["双轨管理后台 (1:1 六视图治理面)"]
        ADM1["admin-web (:28000)<br/>@atengk/editor-vue@^1.3.0 Markdown"]
        ADM2["admin-web-vben (:28001)<br/>内置 markdown-it 双栏编辑器"]
    end

    USER -->|"HTTPS"| NGX
    NGX -->|"HTTP :28004"| SSR
    SSR -->|"Docker 内网 API_UPSTREAM<br/>X-Portal-Host + X-Forwarded-For"| GW
    GW -->|"Same-Token + X-Portal-Host"| EXT_P
    EXT_P -.->|"afterCommit 弱联动"| SPI
    ADM1 -->|"/admin/ext/portal/** (satoken-admin)"| GW
    ADM2 -->|"/admin/ext/portal/** (satoken-admin)"| GW
```

### 2.1 核心领域术语（分仓沉淀至 `CONTEXT.md`）

**前端领域术语（[`ateng-solid-portal-web/CONTEXT.md`](../../ateng-solid-portal-web/CONTEXT.md)）**：
- **站点主机标识（`Site Host Key`）**：经 SSR 入口规范化校验的外网域名（`X-Portal-Host`）或本地兜底站点码（`/s/:siteCode`），作为后端站点解析与 SSR 三维缓存隔离的唯一键（严禁使用公网裸 `X-Tenant-Id`）。
- **结构化区块（`Portal Section Block`）**：10 类受控白名单声明式页面区块，支持排序、显隐与多语种配置，未知 `blockType` 静默忽略。
- **安全内容管线（`Safe Content Pipeline`）**：服务端独占的 Markdown 前置清洗（`rehype-sanitize`）与 `shiki` 代码高亮编译链，确保全仓零 `dangerouslySetInnerHTML`。
- **受控同源代理（`Scoped Portal Proxy`）**：薄 Node Server 内置的白名单转发层，仅放行 `/portal/**`、`/public/ext/i18n/**` 与 `/storage/local/download`，转发前剥离伪造 `X-Portal-Host` 并注入服务端规范值。
- **静态兜底品牌（`Static Fallback Brand`） vs 运行态站点品牌（`Runtime Site Brand`）**：前者定义于 `app/config/brand.ts` 与 `tokens.css` 围栏，供白标脱壳与后端不可用 `503` 兜底；后者由后端站点配置在 SSR 渲染期动态注入（含多租户主色、Logo、名称与备案）。

**后端领域术语（[`ateng-solid-ext-portal/CONTEXT.md`](../../ateng-solid-server/ateng-solid-ext-portal/CONTEXT.md)）**：
- **门户站点（`Portal Site`）**：与租户 1:1 绑定的独立对外官网配置聚合（`ext_portal_site`），持有唯一 `site_code` 与乐观缓存版本号 `site_version`。
- **权威主域名（`Primary Domain`）**：站点表登记的规范主访问域名，对外 Canonical 与 Sitemap 绝对 URL 的唯一真源（严禁反射入站 Host）。
- **门户内容条目（`Portal Entry`）**：统一承载品牌单页（`PAGE`）、产品方案（`PRODUCT`）、客户案例（`CASE`）、新闻资讯（`NEWS`）、企业公告（`NOTICE`）与帮助文档（`DOC`）六类公开内容的领域聚合（主表管生命周期 + 翻译子表管多语正文与 SEO）。
- **草稿预览令牌（`Preview Token`）**：管理端签发的 10 分钟高熵只读 Redis 令牌（`ptk_`），供管理员免暴露 `satoken-admin` 预览未发布草稿。
- **场景隔离留资验证码（`Scoped Lead Captcha`）**：复用底座 `CaptchaTemplate` 并传入 `scene = "pl_" + siteTenantId` 的物理隔离图形验证码。
- **商机留资（`Portal Lead`）**：外部匿名访客提交的加密脱敏商务咨询/试用申请记录及其跟进时间线。

---

## 3. 产品全景、10 类受控首页区块与交互基准

> 已完成离线零依赖高保真交互原型定稿、无头 Chrome 10 态实景核验（0 报错、0 横向溢出）及用户实体验审签收：[docs/prototypes/phase6-portal/index.html](../prototypes/phase6-portal/index.html)（走查手册：[README.md](../prototypes/phase6-portal/README.md)）。

### 3.1 10 类受控首页结构化区块白名单（`Portal Section Block`）

运营在双轨管理端对以下 10 类区块进行一维排序、显隐与多语种属性配置；前端遇未知 `blockType` 静默忽略不崩页：

| 序 | `blockType` | 核心结构与设计约束 |
| :-: | :--- | :--- |
| 1 | `hero` | 首屏主视觉（可选顶部公告条、主副标题、双 CTA、精密架构/产品图框）；**强制静态直出，严禁 `initial={{ opacity: 0 }}` 阻塞 LCP** |
| 2 | `stats` | 3~4 组量化指标带（`tabular-nums` 等宽数字 + 1px 细线分隔） |
| 3 | `features` | 2~4 列核心能力/优势网格（`lucide-react` 线性图标 + 语义标题，禁装饰眉标与假序号） |
| 4 | `products_showcase` | 产品与解决方案精选卡片（支持自动拉取 `is_featured=1` 或手选条目） |
| 5 | `cases_showcase` | 客户案例精选卡片（行业标签 + 量化成果指标 + 跳转详情） |
| 6 | `logo_wall` | 客户/合作伙伴 Logo 墙（单色秩序网格，`prefers-reduced-motion` 自动静止） |
| 7 | `testimonials` | 客户证言引用卡（引言 + 署名与职位） |
| 8 | `news_showcase` | 新闻资讯与企业公告精选（区分 `NEWS`/`NOTICE` 徽章与置顶标识） |
| 9 | `faq` | 常见问题语义手风琴（`<details>/<summary>` + 展开/收起全部，自动同步输出 `FAQPage` JSON-LD） |
| 10 | `cta_banner` | 底部行动号召横幅（深岩高对比底 + 直达 `/contact` 与 `/downloads`） |

### 3.2 全站标准路由与页面闭环

| 路由（默认语种 `/`；次语种 `/en-US/...`） | 承载内容与交互闭环 | 缓存与 SEO 策略 |
| :--- | :--- | :--- |
| `/` | 10 类结构化区块首页 + 双备案页脚（ICP + 公网安备） | `public, s-maxage=60, stale-while-revalidate=300` · `Vary: Host` · `WebSite` + `FAQPage` JSON-LD |
| `/products` · `/products/:slug` | 产品与解决方案分类筛选列表；详情含特性参数规格表、安全 Markdown、关联案例、关联资料下载与一键预填询盘 | 公开发布缓存 · `SoftwareApplication`/`Product` + `BreadcrumbList` JSON-LD |
| `/cases` · `/cases/:slug` | 客户案例行业筛选列表；详情含 3 项量化指标卡、挑战与方案正文、采用产品回链 | 公开发布缓存 · `Article` + `BreadcrumbList` JSON-LD |
| `/news` · `/news/:slug` | 新闻资讯与企业公告（类型切换 + 关键词筛选 + 可操作空态）；详情含阅读数与延伸阅读 | 公开发布缓存 · `NewsArticle` + `BreadcrumbList` JSON-LD |
| `/docs` · `/docs/:slug` | 三栏帮助文档中心（左多级文档树、中安全 Markdown + 服务端 Shiki 代码复制、右粘性 TOC 与上下篇） | 公开发布缓存 · `TechArticle` + `BreadcrumbList` JSON-LD |
| `/downloads` | 公开白皮书/手册下载中心（分类筛选 + `tabular-nums` 下载计数 + 受控直链/预签名下载） | 公开发布缓存 |
| `/search` | 跨 5 类公开内容聚合全文检索（`PortalSearchEngine`） | 强制 **`private, no-store`** + **`noindex, nofollow`**（防缓存键爆破） |
| `/contact` | 五层防刷商务咨询 / 试用留资表单（持续标签、提示置顶、`:user-invalid` 延迟校验、`scene="pl_*"` SVG 验证码、蜜罐、提交回执） | 强制 **`private, no-store`** |
| `/pages/:slug` | 品牌自定义单页（如 `/pages/about` 关于我们、`/pages/privacy` 隐私政策与服务条款） | 公开发布缓存 |
| `/s/:siteCode/**` | 多租户本地开发与未绑定独立域名兜底预览路由 | 默认附加 **`noindex`** 防分散主域名权重 |
| `/sitemap.xml` · `/robots.txt` · `/healthz` | React Router Resource Routes 动态生成多语种 `xhtml:link` Sitemap 与 Robots；`/healthz` 纯进程存活 `200 ok` | 绝对 URL 仅取站点 `primary_domain`，零硬编码 `127.0.0.1` |

---

## 4. React 19 + React Router v8 SSR 前端工程架构 (`ateng-solid-portal-web`)

### 4.1 锁定工具链与依赖基线（永久豁免 `ateng-ui`，零共享前端包）

| 分层 | 锁定选型与版本基线 | 核心约束与避坑铁律 |
| :--- | :--- | :--- |
| **运行时与渲染框架** | **Node `>=22.22.0`**（本机已升级 `v22.24.0`）+ `pnpm >=11.0.0` + **React `19.3.x`** + **React Router `8.5.x` Framework Mode**（`@react-router/{dev,node,express}`）+ `vite 8.4.x` + `babel-plugin-react-compiler` + `isbot` | 淘汰纯 Vite SPA；沿用 `VITE_*` 公开环境变量前缀（零突破 `contracts.md`）；服务端机密变量（`API_UPSTREAM`/`PORT`）严禁带 `VITE_` 前缀 |
| **薄生产 Server** | **`@react-router/express` + `express 5` + `compression`**（`server/index.ts`，约 80~120 行） | 统一承载 `/healthz`、`/assets/*` 不可变强缓存、严格白名单 `Scoped Portal Proxy`、HTTP 安全响应头（`nosniff`/`SAMEORIGIN`/CSP）与 `isbot` 全量流式 SSR |
| **语言与样式设计系统** | **`typescript ~6.0.3`**（Strict 模式）+ `tailwindcss 4.3.x`（`@tailwindcss/vite` + `@tailwindcss/typography`）+ **`@base-ui/react 1.10.x`** + `lucide-react` + `sonner` | 锁 `typescript ~6.0.3` 避开 TS 7 与 `typescript-eslint` `<6.1.0` 断层；独立令牌前缀 **`--solid-portal-*`** + 换色围栏；唯一无头原语 `@base-ui/react`，严禁 `@atengk/*` 与 `radix-ui` |
| **克制动效与表单** | **`motion 15.1.x`（`motion/react`）** + `react-hook-form` + `@hookform/resolvers` + `zod v4` | 根壳强制包裹 `<MotionConfig reducedMotion="user">` + `<LazyMotion features={domAnimation} strict>` 仅用 `m.*` 控体积至 ~5–6 KB gzip；**禁首屏 Hero `opacity: 0`** |
| **安全内容渲染与 SEO** | `unified` + `remark-parse` + `remark-gfm` + `remark-rehype(allowDangerousHtml: false)` + `rehype-slug` + `rehype-autolink-headings` + **`rehype-sanitize`** + **服务端 `shiki 4.8.x`**（CSS 变量双主题 + 精简语言子集）+ `schema-dts` | 先 `rehype-sanitize` 清洗 HAST 再由服务端 `shiki` 高亮，零客户端 WASM 下载，**全仓 100% 零 `dangerouslySetInnerHTML`**；JSON-LD 强制将 `<` 转义为 `\u003c` 防 `</script>` 注入 |
| **离线测试与质量门禁** | `eslint 10.x` + `vitest 5.1.x` + `@testing-library/react` + `happy-dom` | ESLint 4 条硬禁令：① 禁 `@atengk/*`；② 禁 `radix-ui`/`@radix-ui/*`；③ 全仓禁 `dangerouslySetInnerHTML`；④ 禁客户端导入 `*.server.ts`。Vitest 离线全覆盖 `X-Portal-Host` 规范化、三维缓存隔离、XSS/JSON-LD 逃逸、`loader` 原生 Request/Response 与 `createRoutesStub` |

### 4.2 目录分层与核心运行时机制

- **React Router v8 官方目录布局**：
  - `react-router.config.ts`（同时作为 `scripts/customize` 识别 `single-portal-web` 的高辨识正交指纹）；
  - `server/index.ts`（薄生产 Node Server 与 `Scoped Portal Proxy`）；
  - `app/routes/`（页面路由与 `sitemap[.]xml.ts` / `robots[.]txt.ts` Resource Routes）；
  - `app/api/`（手写强类型 `/portal/**` 契约层，对齐 `contracts.md` 统一 `Result<T>` 与雪花 `string` 主键，零 OpenAPI 代码生成）；
  - `app/components/`（基础 UI 与 10 类 `Portal Section Block` 渲染器）、`app/features/`（业务视图）、`app/lib/`（`host.server.ts`、`cache.server.ts`、`markdown.server.ts`、`seo.ts`、`i18n.ts`）；
  - `app/config/brand.ts`（`Static Fallback Brand` 单源）与 `app/styles/tokens.css`（`--solid-portal-*` 与 `/* === BRAND_PRIMARY_TOKENS_START/END === */` 换色围栏）。
- **三维防投毒进程缓存**：SSR 进程内维护有上限 LRU 缓存（TTL 30~60s + Promise Single-Flight 合并，协同后端强 `ETag`/`304` 保护后端 IP 限流），缓存键强制为 `(siteHostKey, locale, cacheKey)`；写请求、草稿预览、搜索与错误页强制绕过缓存并输出 `private, no-store`。
- **双语路由与弱联动 `ext-i18n`**：默认语种无前缀 `/`、次语种 `/en-US/...`（自动输出 `<html lang>`、`hreflang`、`x-default`）；内置 `zh-CN` / `en-US` 静态 UI 词典零强依赖运行，后端开启 `ext-i18n` 时按需经 SSR 合并缓存弱消费 `/public/ext/i18n/bundle` 覆写 UI 词条。

---

## 5. 后端单一扩展 (`ateng-solid-ext-portal`)、12 表模型与双轨管理端

### 5.1 扩展边界、号段配额与上游底座零改动确认

- **模块与挂载拓扑**：新建单一高内聚官方可插拔扩展 **`ateng-solid-ext-portal`**（单体挂 `bootstrap`、Cloud 直挂 `cloud-system`，不介入 `cloud-auth`、零新增 Dubbo 契约、严守 Cloud 精简三壳）。
- **配额与双层可选开关**：
  - `sys_menu` 种子号段：**`70000 ~ 70999`**（独立双库 Flyway `ext_portal` 顺位 **`300`**）；
  - 业务错误码段：**`131000 ~ 131999`**（由 `ResultCodeSegmentTest` 锁定零碰撞）；
  - `SolidExtensionDescriptor`：`id = "portal"`、`isTenantPackageGated = true`；运行期开关 `ateng.solid.ext.portal.enabled` 默认 `false`（Opt-in），内置 `lead.enabled`、`lead.captcha-enabled`（默认 `true`）等子开关；
  - 新增 4 条 ArchUnit 守卫：扩展间零依赖、非 Web 边界包零 `jakarta.servlet`、`/portal/**` 全方法强制 `@Anonymous` 且 `/admin/ext/portal/**` 严禁 `@Anonymous`、`131000~131999` 错码独占。
- **零强绑既有扩展 + 3 项零编译耦合弱联动**：
  - 媒体与下载直调 `StorageOperations` + `StorageGuard`（独立 `PortalMediaStorageHelper`，零依赖 `ext-file`）；定时发布内置轻量 `@Scheduled`（每 60s + 分布式锁/CAS，零依赖 `ext-job-local`）；站内检索内置双库 ANSI `LIKE ESCAPE '!'` + `PortalSearchEngine` 接口（零 ES 强依赖）；官网公告独立建模（不混用内部 `ext-notice`）；
  - 经既有 `common/spi`（自带 `Noop*` 退避）零编译耦合弱联动：**`NoticeSendService`**（新留资站内信/SSE）、**`MessageSendService`**（新留资邮件/企微/钉钉/飞书告警）、**`AuditDiffService`**（站点/域名/发布变更字段级 Diff）。
- **上游底座零改造裁决**：经一手源码审计证实，在同源 `Scoped Portal Proxy` / SSR BFF 标准拓扑下，已锁版的 **`ateng-boot 1.3.0`**、**`ateng-cloud 1.3.0`** 与 **`ateng-ui 1.3.0`** 100% 原生满足第六阶段全部能力，**零底座增强、零新提上游 Issue（不触发候选 `[B99]`）**，已同步登记至 [`foundation-enhancements-checklist.md`](./foundation-enhancements-checklist.md)。

### 5.2 精炼 12 表双库对称模型（Flyway `300` · MySQL 8.x & PostgreSQL 15+/18）

采用 **1:1 租户站点（支持单站多域名）** + **主表与 `*_i18n` 翻译子表** + **统一 `ext_portal_entry` 六类内容聚合**（全量表携带 `tenant_id BIGINT NOT NULL DEFAULT 0` 与防 H2 冲突索引前缀 `uk_ep_*`/`idx_ep_*`）：

| 分域 | 物理表 | 核心职责与约束 |
| :--- | :--- | :--- |
| **站点与导航（4 表）** | `ext_portal_site`、`ext_portal_site_i18n`、`ext_portal_site_domain`、`ext_portal_nav` | 1:1 站点配置（`site_code` 默认对齐 `tenant_code`、`default_locale`/`enabled_locales_json`、备案/触达配置、`site_version`）；`ext_portal_site_domain` 全局唯一域名 + `is_primary` 权威主域名且**无软删物理删**支持即时解绑重绑；`ext_portal_nav` 存头部/页脚导航树（短标签 `title_i18n_json`） |
| **首页结构化区块（2 表）** | `ext_portal_page_block`、`ext_portal_page_block_i18n` | 承载 `page_key` + 10 类白名单 `block_type` + 排序/显隐 + 语言无关配置 JSON 与多语种区块文案/CTA/FAQ JSON |
| **统一内容与文档/下载（4 表）** | `ext_portal_category`、`ext_portal_entry`、`ext_portal_entry_i18n`、`ext_portal_download` | `ext_portal_category` 按 `entry_type` 分域并支持树形 `parent_id` 承载文档多级目录；`ext_portal_entry` 统一承载 `PAGE`/`PRODUCT`/`CASE`/`NEWS`/`NOTICE`/`DOC`（共享 `(tenant_id, entry_type, slug, deleted)` 唯一键、`DRAFT ➔ SCHEDULED ➔ PUBLISHED ➔ OFFLINE` 状态机、置顶/推荐、`view_count` 与类型化 `extra_json`）；`ext_portal_entry_i18n`（`(entry_id, locale_code)` 唯一）存标题/摘要/SEO 元信息与**纯 Markdown 正文**；`ext_portal_download` 承载公开白皮书/手册资源与下载计数 |
| **留资与跟进（2 表）** | `ext_portal_lead`、`ext_portal_lead_log` | 加密手机号/邮箱（`@FieldEncrypt`）+ 归一化哈希防轰炸 + `NEW ➔ FOLLOWING ➔ CONVERTED \| INVALID` 状态机 + `assignee_user_id`；`ext_portal_lead_log` 记录跟进备注与状态流转时间线 |

### 5.3 公开 `/portal/**` 安全、缓存、媒体与五层留资防刷

- **公开端点族（全部显式 `@Anonymous`）**：`GET /portal/{bootstrap,home,pages/{slug},entries,entries/{entryType}/{slug},docs/tree,downloads,downloads/{id}/url,search,sitemap-data,captcha}` 与 `POST /portal/leads`；Cloud 网关同步三源路由，拆分读路由（`order: 0`）与写/验证码路由（`order: -10`），全量纳入 `anonymous-only-paths` + `crypto/sign.exclude-paths`。
- **缓存与异步计数**：域名映射 L1(30s)+L2(10m)+负缓存(60s)（严禁缓存租户可用态）；站点引导/首页/内容快照按 `site_version` 输出强 `ETag`/`304` + `afterCommit` 刷 L2 + Redis Pub/Sub 集群清 L1（无 Redis 退化本机 LRU）；浏览量与下载数经 Redis `INCRBY` 每 60s 异步批写 DB 不击穿缓存。
- **五层匿名留资防刷**：L1 网关写路由 IP 限流 + L2 `@RateLimiters`（短/长窗 IP + 联系方式摘要频控防手机号轰炸）+ L3 独立 `GET /portal/captcha`（`CaptchaTemplate` `scene = "pl_" + siteTenantId` 物理隔离后台登录与跨租户站点）+ L4 蜜罐字段（`websiteTrap`）& `@Idempotent` 防抖 + L5 `@FieldEncrypt` / `@FieldSensitive` / `@ExcelSensitive` 与 `operate-log.default-exclude-params` 隐私合规。
- **公开媒体双路径隔离（禁裸 SVG）**：`public/{tenantId}/portal/media/...` 仅放行栅格图片（`jpg/jpeg/png/webp/gif/ico`，10MB + 严格魔数校验，**禁传 `.svg`**）；`public/{tenantId}/portal/downloads/...` 放行常见文档（`pdf/docx/xlsx/pptx/zip`，50MB + 魔数校验）；仅落库 `objectKey`，按 `public-base-url` 动态拼装稳定 CDN 直链或降级预签名；配 `prod` 启动 Fail-Fast 守卫。

### 5.4 双轨管理端 1:1 六视图治理面

双端各新建自发现模块 `src/modules/ext-portal/`，在「门户管理（`/ext/portal`）」下 1:1 落地 6 个子菜单（`70000 ~ 70999`）：
1. **站点配置与域名**（基础品牌/多语/备案/社媒、多域名绑定与权威主域名切换、留资触达配置、页头/页脚导航树）；
2. **首页区块编排**（10 类受控区块一维排序、显隐、多语种抽屉与一键生成 10 分钟 `ptk_` 预览官网）；
3. **内容管理**（产品方案 / 客户案例 / 新闻资讯 / 企业公告 / 品牌单页分 Tab + 分类抽屉 + 定时发布/置顶/多语编辑）；
4. **帮助文档中心**（左树形目录 + 右 Markdown 编辑器分栏）；
5. **公开资料下载**（资源上传与下载计数）；
6. **商务留资线索**（`@FieldSensitive` 脱敏台账、`RemoteRecipientService` 选销售跟进人、跟进时间线抽屉与 Fesod `@ExcelSensitive` 导出）。

**纯 Markdown 编辑器双端零重型外部依赖对齐**：`ateng-solid-admin-web` 直接安装已正式发版的 **`@atengk/editor-vue@^1.3.0`**（`v-model:markdown` + 源码切换 + 图片直传）；`ateng-solid-admin-web-vben` 复用 Monorepo 内置 `markdown-it` + `dompurify` + `@tailwindcss/typography` 封装双栏实时预览 Markdown 编辑器；后台 Markdown/JSON 写接口标注 `@XssIgnore` 防宿主开启全局纯文本 `XssFilter` 破坏代码块符号 `<>` / `&`。

---

## 6. 端口、容器交付 (`ADR-0012`)、32 档 E2E 与白标脱壳 `v1.6`

### 6.1 端口、7 子仓脚本治理与子仓双工作流 CI

- **`ADR-0009` 端口划拨**：正式划拨 **`28004`** 予 `ateng-solid-portal-web`（本地 `dev`、生产预演 `start` 与容器宿主机映射三态一致；剩余 `28005 ~ 28099` 留予远期端）。
- **多仓治理脚本**：
  - `scripts/workspace.sh`：挂接第 7 仓 `ateng-solid-portal-web` 与 `adapters/portal-web.mjs`，贯通 7 仓同步、规约校验与单仓定制工具分发（子仓 ESLint 与边界检查排除 `scripts/customize/**`）；
  - `scripts/solid.sh`：复用 `web_*` 族，新增 `portal-web`（别名 `portal`）、`web_dist_dir_for("portal-web") = build`、环境变量兼容 `PORT`/`VITE_PORT` 与 `API_UPSTREAM`/`PORTAL_API_UPSTREAM`/`VITE_PROXY_TARGET`、启动探活升级为 **TCP 监听 + HTTP `/healthz` `200` 二次校验**；维持 `start all`/`build all` 低内存基线不变；
  - 子仓 `scripts/release.sh`（零副作用 Node 改写 `package.json` `version`）与 `.github/workflows/{ci,release}.yml`（Node `>=22.22.0` 四合一 + `foundation-lock-guard` + Dockerfile 冒烟 + 6 阶段双仓双架构发版与 `crane` 同步 ACR）。

### 6.2 `ADR-0012` 单进程非 root Node 22 容器与 Compose `profiles: ["portal"]`

- **生产容器形态**：单进程非 root Node 22 SSR 容器（`pnpm deploy --prod` + `@react-router/express`），运行阶段参数化官方 **`${BASE_IMAGE_REGISTRY}/library/node:22-alpine`**（Dockerfile 内建非 root `uid 1001`，零新增外部基础运行镜像仓），监听 `8080` 映射 `28004`、`NODE_OPTIONS=--max-old-space-size=256`、`init: true`、Node 原生 `fetch` 探活 `/healthz`（零 `curl`/`wget`）。
- **双仓双架构坐标**：权威源 `ghcr.io/<owner>/ateng-solid-portal-web` + 阿里云 ACR `registry.cn-chengdu.aliyuncs.com/<ns>/ateng-solid-portal-web`（`linux/amd64,linux/arm64`，`provenance: false`、`sbom: false`、`crane v0.22.1` 按 Digest 同步）。
- **根仓 `deploy/compose/` 按需启停**：在 `compose.yaml` 与 `compose.cloud.yaml` 为 `portal-web` 声明 **`profiles: ["portal"]`**（与 `ADR-0005` `ext-portal.enabled=false` 默认关闭及 4G 云主机预算对齐），按需在 `.env` 配 `SOLID_EXT_PORTAL_ENABLED=true` 与 `COMPOSE_PROFILES=portal` 激活；`deploy.sh update portal-web` 感知 Profile 在未激活时静默跳过防发版 SSH 误拉起；`.env.example` 明确双跳代理 IP 限流配置（Cloud `SOLID_GATEWAY_TRUSTED_PROXY_COUNT=2`、单体 `SOLID_TRUSTED_PROXIES`）。

### 6.3 根仓 `e2e/` 升至 32 档真 SSR + 离线多租户验收（`ADR-0011`）

- 复刻 `mp` 实启范式：新增 `portalWebUrl`（默认 `http://localhost:28004`）、`solid.sh` `ensure_test_portal_web_running()`（默认 `E2E_PORTAL_RUN_MODE=preview` 跑 `pnpm build && pnpm start` 验证真生产首屏 HTML 与缓存头，支持切 `dev`）与 `createPortalPage` 夹具（向 `127.0.0.1:28004` 注入 `X-Forwarded-Host` 绕开回环围栏，零 DNS 零改 `/etc/hosts` 离线验多租户）。
- 新增 2 档升至 **32 档 `--suite`**：
  - **`--suite ext-portal`（`@ext-portal`）**：后端 `ext-portal` + 双管理端 6 视图运营治理与套餐/权限门控；
  - **`--suite portal`（双切片聚合端级档）**：切片 1 **`@portal-core`**（裸 HTTP 真 SSR HTML/Meta/OG/转义 JSON-LD/`sitemap.xml`/`robots.txt` + 双管理端发布 ➔ 门户秒级生效 + `ptk_` 草稿预览 + 五层防刷加密留资与跟进 + 多租户域名隔离/停用拦截/未知域名 404 零反射 + 单体/Cloud 零信任等效）+ 切片 2 **`@portal-collab`**（联合启用 `ext-notice`/`ext-message`/`ext-audit-diff`/`ext-i18n` 验证零耦合 SPI 联动，零新增外部 Mock）；
  - 三标签写入 `--suite all` `grepInvert`，同步补齐 `ext=off` 纯内核零残留门禁。

### 6.4 脚手架白标脱壳升级 (`SCHEMA_VERSION = '1.5' ➔ '1.6'` · `ADR-0008`)

- **六端拓扑与双重隐式兼容收敛**：新增 `portalWebVariant`（`portal` | `none`）、六端禁全 `none`、第 7 种单仓 `single-portal-web`；`serverMode !== 'none'` 且显式 `--portal-web portal` 强校 `extensions` 必含 `portal`；同步实施 **`schemaVersion <= '1.5'`（`PORTAL_WEB_PRUNED_FOR_LEGACY_SCHEMA`）+ 老 CLI 缺 `portal` 扩展（`PORTAL_WEB_AUTO_PRUNED_WITHOUT_PORTAL`）双重隐式收敛**，确保既有 `REAL-EXT-1 ~ 50` 零击穿。
- **根仓 `deploy/compose/` 留存边界放宽**：由“后端 + PC 管理端”正式放宽为 **`id.keepServer && (id.keepAdminWeb || id.keepAdminWebVben || id.keepPortalWeb)`**（同步更新 `isComposePruned`），原生支持 `server + portal-web`（`adminWebVariant=none`）保留精简 Compose，且 `brand` 单裁门户时净除 `portal-web` 服务。
- **React Router v8 脱壳常量与回归**：
  - `single-portal-web` 探测排在第 6 位（**严格置于 `single-admin-web` 之前防误抢**），正交指纹：`package.json` 存在且（含 `react-router.config.{ts,mjs,js}` 或 `dependencies` 含 `@react-router/node`）且不含 `@atengk/vue`；
  - SSR 跳过目录：`.react-router`、`build`（外加 `.env.development.local` / `.env.production.local`）；
  - `PORTAL_WEB_ANCHORS` 底座快照锁：`react`、`react-dom`、`react-router`、`@react-router/node`、`@react-router/express`、`@base-ui/react`；残留守卫检出 `solid[-_]portal`（豁免 `--solid-portal-*` 与 `.solid-portal-*`）及 `ateng-solid-portal-web`；修正 `adapters/root.mjs` 无条件删 `.gitignore` `/ateng-solid-portal-web/` 的旧逻辑，接入 `--verify` 四合一、`OFFICIAL_EXTENSIONS` 第 23 项 `portal` 声明、7 仓单仓分发与 **`REAL-EXT-51 ~ 54`** 四组真实副本回归。

---

## 7. 下游分阶段实施路线图 (`Spec 14A ~ 14D`)

遵循「**后端单扩展与双轨管理端 ➔ 门户独立建仓与 SSR 安全底盘 ➔ 全量门户业务与真 SEO 闭环 ➔ 工作区 7 仓脚本、容器、32 档 E2E 与脱壳 `v1.6` 收口**」四波顺位，第六阶段全部四期工程与文档均已完成交付闭环（因上游三大底座 `v1.3.0` 零改造，全程无底座发版阻塞）：

| 实施阶段 | 下游详规与交付态 | 前置准入门禁 | 核心交付物与里程碑验收标准 |
| :---: | :--- | :--- | :--- |
| **Phase 6-A** | **[`Spec 14A`](./phase6-spec14a-ext-portal-and-admin.md)**（已交付闭环）：后端单一扩展 `ateng-solid-ext-portal` 与双轨管理端 1:1 六视图治理面 | 本蓝图审定定稿（零底座阻塞） | 交付 `ateng-solid-ext-portal`（`bootstrap` + `cloud-system`、`70000~70999`/`131000~131999`/Flyway `300` 12 表双库对称、`X-Portal-Host` 可信提取 + 纯 L2 租户拦截、`ptk_` 草稿预览、强 `ETag`/Pub/Sub 缓存、定时发布、五层留资防刷与 `Notice`/`Message`/`AuditDiff` 弱联动、禁裸 SVG 媒体隔离、Cloud 网关三源路由与 `anonymous-only-paths`、4 条新 ArchUnit 守卫）+ `admin-web`（`@atengk/editor-vue@^1.3.0` Markdown）& `admin-web-vben`（内置 `markdown-it` 双栏）1:1 六视图治理面 |
| **Phase 6-B** | **[`Spec 14B`](./phase6-spec14b-portal-web-repo-and-ssr-chassis.md)**（已交付闭环）：`ateng-solid-portal-web` 独立建仓、React Router v8 SSR 底盘与容器/CI 基线 | `Spec 14A` 后端契约冻结 | 创建 `atengk/ateng-solid-portal-web`（`main`+`dev`、Apache 2.0、Node `>=22.22.0`、`28004`、`workspace.sh` 最小挂接、`.githooks`、零副作用 `release.sh`、双工作流 CI/Release + 单进程非 root Node 22 `deploy/docker/Dockerfile` + 子仓 `deploy/compose/`）；交付 `@react-router/express` 薄 Server（`/healthz` + 白名单 `Scoped Portal Proxy` + 安全响应头）、`X-Portal-Host` + `/s/:siteCode/**` 中间件、三维 30~60s Single-Flight 缓存、`Safe Content Pipeline`（`rehype-sanitize` + 服务端 `shiki`）、`--solid-portal-*` 双态主题、双语路由、404/503 优雅降级骨架与 4 条 ESLint 硬禁令 |
| **Phase 6-C** | **[`Spec 14C`](./phase6-spec14c-portal-web-features-and-seo.md)**（已交付闭环）：`ateng-solid-portal-web` 全量门户业务闭环、真 SEO 与双端联调纠偏 | `Spec 14A` + `Spec 14B` 闭环 | 1:1 对齐已签收原型交付 10 类受控首页区块与双备案页脚、产品/方案列表与详情、客户案例列表与详情、新闻公告与跨实体 `/search`、三栏帮助文档与公开资料下载中心、五层防刷商务留资页（含 `scene="pl_*"` 验证码与回执）、品牌自定义单页、`ptk_` 草稿预览横幅、流式 `Scoped Portal Proxy`、基于 `Canonical Public Origin` 的动态 `sitemap.xml`/`robots.txt`/转义 JSON-LD/动态 Canonical、VBen 门户契约纠偏及子仓 `CONTEXT.md` 与 `ADR-0001`/`ADR-0002` 沉淀 |
| **Phase 6-D** | **[`Spec 14D`](./phase6-spec14d-workspace-e2e-and-customize.md)**（已交付闭环）：7 仓工作区脚本、Compose `profiles: ["portal"]`、32 档双驱动 E2E、脱壳 `v1.6` 与全仓 1:1 文档收口 | `Spec 14A ~ 14C` 全量闭环 | `workspace.sh` 7 仓分发与 `solid.sh` `portal-web` 目标及 `/healthz` 探活；根仓 `deploy/compose/` `profiles: ["portal"]`、`deploy.sh` Profile 守卫与双跳代理配置；根仓 `e2e/` 升至 32 档（默认 `preview + PORTAL_CACHE_TTL_MS=0` 实启 `28004`、`--suite ext-portal` + 双切片 `--suite portal` + `ext=off` 守卫）；脱壳引擎升级 `SCHEMA_VERSION = '1.6'`（`adapters/portal-web.mjs`、Compose 留存放宽与纯后端+门户自动去 Profile、`single-portal-web` 第 6 位前置正交指纹、双重旧版兼容收敛、第 23 项 `OFFICIAL_EXTENSIONS` `portal` 与第 5 项 VBen 共享资产 `vben-markdown-sanitize` 声明及 `REAL-EXT-51 ~ 54` 真实副本回归）；产出 [`ateng-solid-portal-web/docs/deployment.md`](../../ateng-solid-portal-web/docs/deployment.md) 并拉平全仓 1:1 文档与 4 份既有 ADR 交付态 |
