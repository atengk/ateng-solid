# 第六阶段：企业对外门户 (`ateng-solid-portal-web` · React 19 SSR) 渲染框架、UI 与内容安全生态及轻量容器基线一手调研报告

- **调研基准日**：`2026-12-31`
- **对应议题**：`ateng-solid` #448（`wayfinder:research`，隶属第六阶段总路线图 #447）
- **目标子仓定位**：`ateng-solid-portal-web`（Polyrepo 独立子仓，开发与容器宿主机默认端口预留 **`28004`**，定位「企业对外官网 + CMS 内容发布与线索门户（支持按需弱耦合联动既有扩展）」；支持多租户多站点——关多租户退化为单官网，开多租户支持自定义域名/子域名绑定与本地/兜底路由解析；永久排除 `ext-ai`、永久废止独立第三套 `satoken-portal` 账号体系、永久豁免 Vue 生态 `ateng-ui` [`@atengk/*`] 与 `yalc` 门禁，并与同为 React 19 栈的 `ateng-solid-desktop` 坚守端间零私有前端共享源码包；接入 `ADR-0012` 生产容器镜像与 `deploy/compose/` 交付体系）。
- **一手证据采集来源**：
  1. **本机实测 CLI 与运行时探测（`2026-12-31`）**：实测本机 `node`、`pnpm`、`docker` 版本，并在本机 Node `v22.19.0` 进程内运行真实 HTTP 环回实验验证原生 `fetch()`（Undici）覆写 `Host` 请求头的实际行为；
  2. **npm 官方注册表与下载统计实时采集（`2026-12-31`）**：逐包实时查询 `https://registry.npmjs.org/<pkg>`（采集最新稳定版 `latest`、发布日期、`dist-tags`、`engines`、`peerDependencies` 与核心 `dependencies`）及 `https://api.npmjs.org/downloads/point/last-month/<pkg>`（采集近 30 天真实下载量），覆盖全部 70+ 核心候选生态包；
  3. **上游官方文档一手核实**：Next.js 16.5（`nextjs.org`）、React Router v8 Framework Mode（`reactrouter.com`）、TanStack Start 1.x / Nitro v3（`tanstack.com` / `nitro.build`）、Base UI（`base-ui.com`）、Motion（`motion.dev`）、Tailwind CSS v4（`tailwindcss.com`）、Shiki / unified / rehype 生态官方文档；
  4. **本工作区既有仓源码真源**：[`../../../ateng-solid-desktop/package.json`](../../../ateng-solid-desktop/package.json)、[`../../../ateng-solid-desktop/vite.config.ts`](../../../ateng-solid-desktop/vite.config.ts)、[`../../../ateng-solid-desktop/tsconfig.json`](../../../ateng-solid-desktop/tsconfig.json)、[`../../../ateng-solid-desktop/eslint.config.mjs`](../../../ateng-solid-desktop/eslint.config.mjs)、[`../../../ateng-solid-desktop/vitest.config.ts`](../../../ateng-solid-desktop/vitest.config.ts)、[`../../../ateng-solid-desktop/src/styles/tokens.css`](../../../ateng-solid-desktop/src/styles/tokens.css)、[`../../../ateng-solid-admin-web/deploy/docker/Dockerfile`](../../../ateng-solid-admin-web/deploy/docker/Dockerfile)、[`../../adr/0009-unified-low-conflict-port-scheme.md`](../../adr/0009-unified-low-conflict-port-scheme.md)、[`../../adr/0012-container-delivery-and-dual-registry-release.md`](../../adr/0012-container-delivery-and-dual-registry-release.md)、[`../../adr/0015-cross-platform-desktop-and-companion-architecture.md`](../../adr/0015-cross-platform-desktop-and-companion-architecture.md)、[`../../agents/contracts.md`](../../agents/contracts.md)、[`../../../deploy/compose/compose.yaml`](../../../deploy/compose/compose.yaml)、[`../../../scripts/customize/guards.mjs`](../../../scripts/customize/guards.mjs)、[`../../../ateng-solid-server/ateng-solid-bootstrap/src/main/resources/application.yml`](../../../ateng-solid-server/ateng-solid-bootstrap/src/main/resources/application.yml) 与 [`../../../ateng-solid-server/ateng-solid-ext-i18n/src/main/java/io/github/atengk/solid/ext/i18n/controller/I18nPublicController.java`](../../../ateng-solid-server/ateng-solid-ext-i18n/src/main/java/io/github/atengk/solid/ext/i18n/controller/I18nPublicController.java)。

---

## 核心调研结论摘要

1. **本机工具链与既有 React 19 基线已成型，但实测暴露一项关键 Node 小版本碰撞预警**：本机已就绪 **Node `v22.19.0`、pnpm `11.21.0`、Docker `29.10.2`**，且 `ateng-solid-desktop` 已验证完备的 **React `19.3.1` + TypeScript `~6.0.3`（规避 `typescript@latest 7.1.2` 与 ESLint 约束冲突）+ Tailwind CSS `4.3.5` + `@base-ui/react 1.10.0` + React Compiler `1.0.0` + ESLint `10.17.0` + Vitest `5.1.2`** 现代 React 基线。但实时探测发现，**`@react-router/dev` / `node` / `serve 8.5.5` 与 `nitro 3.0.26123000` 的 `engines.node` 均为 `>=22.22.0`**，**`isomorphic-dompurify 4.11.0` 为 `^22.22.2`**，略高于本机当前 `v22.19.0`；而 **`next 16.5.3`（`>=20.9.0`）与 `sanitize-html 2.19.0`（`>=22.12.0`）** 可零升级直接匹配本机。若选用 Vite SSR（React Router v8 或 TanStack Start），本机开发环境应同步将 Node 升级至 `>=22.22.0`（容器构建与 CI 使用 `node:22-alpine` / `node-version: 22` 天然满足）。
2. **四大 React 19 门户渲染路线实证分级清晰——首推 React Router v8 Framework Mode（Vite SSR），Next.js 16.5 作为强备选，明确淘汰纯 SPA**：
   - **纯 Vite + React 19 SPA（含预渲染）明确淘汰**：无法满足动态 CMS 实时发文的真 SEO（动态 OG 社交卡片抓取器不执行 JS、动态 `sitemap.xml`/`robots.txt` 与多租户自定义域名无法在构建期静态预生成，且 `vite-plugin-prerender 1.0.8` 已停更逾四年）。
   - **主推荐「React Router v8 Framework Mode（Vite 8 SSR + 薄 Node Server + `pnpm deploy --prod`）」**：100% 满足动态 CMS 真 SEO（路由级 `meta`/OG/JSON-LD、Resource Routes 动态 `sitemap.xml`/`robots.txt`、混合 `prerender`），且与 `ateng-solid-desktop` 保持 **Vite 8 + `react-router 8.5.5` + `@tailwindcss/vite 4.3.5` + `VITE_*`（零突破 `contracts.md`）+ 离线 Vitest 5 全量测试（`loader` 直测 + `createRoutesStub`）** 高度同构；v8 转正的 `middleware` + `RouterContextProvider` 令多租户 Host 透传与防缓存投毒完全显式无黑盒，全工作区维护税与脱壳改造成本最低。
   - **强备选「Next.js 16.5（App Router + `output: 'standalone'` + `proxy.ts` + `reactCompiler: true`）」**：行业官网生态知名度与月下载量（4.12 亿）断层第一，原生 `generateMetadata`/`sitemap.ts`/`robots.ts`、RSC 零客户端 Markdown/Shiki JS 负载、内置 `output: 'standalone'` 无需手写 Server 且直接兼容本机 `Node v22.19.0`；代价是成为工作区唯一非 Vite 端（独立 Turbopack + `@tailwindcss/postcss` + 需在 `contracts.md` 豁免 `NEXT_PUBLIC_*`）、异步 RSC 无法在 Vitest 离线单测（官方明确需交 Playwright E2E）、且 `"use cache"` 多租户防投毒与 `next/image` 自托管域名约束需额外治理。
   - **观察备选「TanStack Start `1.170.3`（Vite 8 + Nitro v3）」**：已于 `2026-10` 正式 GA 1.0 且月下载升至 7,608 万，Nitro `.output` 镜像最轻（`70~120 MB`），但发版极高频（Nitro v3 日期版本 + `@tanstack/react-start-rsc 0.1.72`）、离线测试生态尚需自行封装，暂不建议作为长稳开源脚手架首选。
3. **本机实测与后端源码审计揪出两项 SSR 多租户致命真坑（`Host` 静默剥离与单 IP 限流击穿）**：
   - 本机实测证实 Node 22 原生 `fetch()`（Undici）按 Fetch 规范将手动传入的 `Host` 请求头**静默丢弃并覆写为实际内网地址**（如 `server:28100`）；SSR 内网回源绝不可依赖 `Host` 头识别租户，必须由 SSR 入口规范化提取外网主机名并通过显式受控协议头（如 `X-Portal-Host`）或查询参数传递，同时在后端/网关侧校验域名白名单并清洗公网伪造头。
   - 审计 `I18nPublicController.java` 证实既有公开端点携带 `@RateLimiter(limitType = LimitType.IP, count = 120, time = 60)`；高并发公网流量经由单台 SSR 容器内网回源后端时将共享单一容器 IP，若 SSR 层不做按 `(host, locale)` 分键的短 TTL + Single-Flight 合并缓存（或未按可信代理链透传真实访客 IP），极易在突发访问下触发后端限流导致全站降级。
4. **门户容器化与 `ADR-0012` 静态前端镜像存在本质差异**：既有 `admin-web`/`admin-web-vben` 复用 `ghcr.io/atengk/nginx-unprivileged:1.30-alpine`（纯静态 + `envsubst` 反代），而动态 SSR 门户须以**非 root Node 22 轻量容器**运行（容器内端口对齐 `8080`、宿主机映射 `28004`、内置 `/healthz` 以 Node 原生 `fetch` 健康探测零 `curl`/`wget` 依赖，并由 SSR 进程内置同源 `/portal/**`、`/public/**`、`/storage/local/download` 转发以单容器兑现 `ADR-0012` 开箱联调约束）。
5. **现代官网 UI、动效与内容安全生态完全成熟，须严守「零裸 `dangerouslySetInnerHTML`」纵深防线**：UI 锁定 `@base-ui/react 1.10.0` + `tailwindcss 4.3.5` + `@tailwindcss/typography 0.5.20` + `lucide-react 1.98.0`；动效采用 `motion 15.1.0`（`motion/react`）配合 `<MotionConfig reducedMotion="user">` 与 `<LazyMotion features={domAnimation} strict>` 将首屏动效 JS 压至 `~5–6 KB gzip`；表单采用 `react-hook-form 7.94.0` + `@hookform/resolvers 7.1.2` + `zod 4.6.7`；内容安全方面，Markdown 走 `react-markdown 10.1.0` + `remark-gfm 4.0.1` + `rehype-slug` / `rehype-autolink-headings` + `shiki 4.8.3`（禁裸开 `rehype-raw`，严格隔离 Shiki 高亮与 `rehype-sanitize 6.0.0` 执行序防高亮被洗或 CSS XSS），富文本 HTML 清洗**力推纯流式 `sanitize-html 2.19.0`** 并明确淘汰依赖 `jsdom 31` 易引发长驻 Docker SSR 内存爬升的 `isomorphic-dompurify 4.11.0`。

---

## 一、本机与工作区 React 19 + 容器工程基线实测

### 1.1 本机宿主机工具链实测与引擎约束预警

下表汇总 `2026-12-31` 本机实测环境，并与本工作区及门户候选生态的引擎基线逐项比对：

| 检查项 | 本机实测版本（`2026-12-31`） | 工作区既有约定 | 候选门户生态约束 | 工程就绪度与预警 |
| :--- | :--- | :--- | :--- | :--- |
| **Node.js** | **`v22.19.0`** | `>=22.0.0`（全端 `package.json`） | `next 16.5.3`：`>=20.9.0`<br>`vite 8.4.6` / `vitest 5.1.2` / `sanitize-html 2.19.0`：`>=22.12.0`<br>`@tanstack/react-start 1.170.3`：`>=22.12.0`<br>**`@react-router/* 8.5.5` / `nitro 3.0.26123000`：`>=22.22.0`**<br>**`isomorphic-dompurify 4.11.0`：`^22.22.2 \|\| ^24.15.0 \|\| >=26.0.0`** | ⚠️ **关键版本差预警**：本机 `v22.19.0` 满足 Next.js 16.5 与 Vite 8，但比 React Router v8.5.5 / Nitro 3 声明的 `>=22.22.0` 低 3 个小版本（`ateng-solid-desktop` 未开 `engine-strict` 仅作纯浏览器模式可运行，但门户 SSR 服务端开发建议本机升级至 `Node >=22.22.0` 或最新 Node 22/24 LTS；Docker 运行镜像 `node:22-alpine` 天然拉取最新 22.x） |
| **pnpm** | **`11.21.0`** | `>=11.0.0`（Dockerfile 锁定 `PNPM_VERSION=11.21.0`） | 全面支持 `pnpm deploy --prod` 精简生产依赖 | ✅ 完全就绪，支持零痛点复用既有 `Dockerfile` 构建段模板 |
| **Docker CLI** | **`29.10.2`** (`build 57d3ebd`) | `ADR-0012` Docker Compose V2 + Buildx 双架构 | 支持多阶段构建、非 root 运行与本地容器验证 | ✅ 完全就绪 |
| **端口预留** | `ADR-0009` 已分配 `28000~28003` | `admin-web` `28000`、`vben` `28001`、`mp` `28002`、`desktop` `28003` | **`28004`** 划拨予 `ateng-solid-portal-web`（开发与容器宿主机映射端口） | ✅ 零冲突，`28005 ~ 28099` 继续保留 |

### 1.2 既有 `ateng-solid-desktop` React 19 工程基线盘点（可复用范式，严守零共享源码包）

经一手审计 `ateng-solid-desktop` 根配置文件，工作区已于第五阶段沉淀了一套经实战验证的现代 React 19 工程基线。`ateng-solid-portal-web` 坚守「端间零私有前端共享源码包」原则，**仅对齐版本锁版策略与工程治理模式，不抽公共 npm 包**：

| 工程维度 | `ateng-solid-desktop` 现行配置真源 | 门户仓（`ateng-solid-portal-web`）可继承策略与差异点 |
| :--- | :--- | :--- |
| **React 与编译器** | `react 19.3.1` + `react-dom 19.3.1` + `babel-plugin-react-compiler 1.0.0`（Vite 8 下经 `@vitejs/plugin-react 6.4.0` `reactCompilerPreset()` + `@rolldown/plugin-babel 0.3.2` + `@babel/core 8.1.9` 接入） | 全版本对齐 `react 19.3.1` 与 `babel-plugin-react-compiler 1.0.0`；若走 Vite SSR 延续 `@rolldown/plugin-babel`，若走 Next.js 16.5 则直接开启原生 `reactCompiler: true` |
| **TypeScript 严格锁版** | 显式锁定 **`typescript ~6.0.3`**，`tsconfig.json` 开启 `strict: true`、`noUnusedLocals`、`noUnusedParameters`、`noUncheckedIndexedAccess`、`moduleResolution: "bundler"` | **强制继承 `typescript ~6.0.3`**：`2026-12-31` 实测 `typescript@latest` 已达 `7.1.2`，而 `typescript-eslint 8.79.0` 与 `eslint-config-next 16.5.3` 的 `peerDependencies` 仍硬限制 **`>=4.8.4 <6.1.0`**，锁 `~6.0.3` 是避免两套生态 peer 报错的必选项 |
| **样式与无头原语** | `tailwindcss 4.3.5` + `@tailwindcss/vite 4.3.5` + `@base-ui/react 1.10.0`；`tokens.css` 采用 `color-scheme: light dark` + `light-dark()` + `/* === BRAND_PRIMARY_TOKENS_START === */` 脱壳换色围栏；独立变量前缀 `--solid-desktop-*` | 继承 `@base-ui/react 1.10.0` 单一无头原语、`Precision Slate & Cobalt` (`#1D4ED8`) 视觉基因与围栏换色结构；**门户独立前缀切换为 `--solid-portal-*`**，且门户不同于桌面端全屏 `overflow: hidden`，须回归正常文档流滚动并增配 `@tailwindcss/typography` |
| **ESLint 10 边界守卫** | `eslint 10.17.0` + `typescript-eslint 8.79.0` + `eslint-plugin-react-hooks 7.1.1` + `no-restricted-imports` 禁入 `@atengk/*` 与 `radix-ui`/`@radix-ui/*` | 继承 ESLint 10 扁平配置与双禁入守卫（禁 `@atengk/*`、禁 `radix-ui`），并针对门户新增**禁裸 `dangerouslySetInnerHTML`** 规则（除单一白名单安全渲染组件外全仓报错）与**禁客户端代码误导入服务端机密模块**守卫 |
| **离线单测基线** | `vitest 5.1.2` + `@testing-library/react 16.3.3` + `@testing-library/jest-dom 8.0.0` + `happy-dom 21.0.4` | 门户组件、Zod 校验、SEO Meta/JSON-LD 生成器、HTML 清洗器与 SSR `loader`/域名解析器均需支持零网络、零后端的离线 Vitest 单测 |
| **品牌单源与脱壳保护** | `src/core/config/brand.ts` 集中承载静态品牌默认值，`.env.local` 严禁脱壳触碰 | 门户分为两层品牌：① **静态兜底/脚手架默认品牌**（`brand.ts` + `tokens.css` 围栏，供白标脱壳与后端不可达兜底）；② **运行期多租户站点动态品牌**（来自后端 CMS 站点配置，通过 SSR 注入 `<title>`、Favicon、动态 CSS 变量与结构化数据） |

### 1.3 `ADR-0012` 容器规范盘点与 SSR 门户镜像底座演进分析

经审计 [`../../adr/0012-container-delivery-and-dual-registry-release.md`](../../adr/0012-container-delivery-and-dual-registry-release.md)、[`../../../ateng-solid-admin-web/deploy/docker/Dockerfile`](../../../ateng-solid-admin-web/deploy/docker/Dockerfile)、[`../../../deploy/compose/compose.yaml`](../../../deploy/compose/compose.yaml) 与 [`../../../scripts/customize/guards.mjs`](../../../scripts/customize/guards.mjs)，现有容器交付体系的核心契约与门户 SSR 接入变化如下：

1. **必须 100% 沿用的 `ADR-0012` 硬规范**：
   - **根目录零部署文件**：所有容器资产收敛于 `deploy/docker/Dockerfile` 与 `deploy/compose/{compose.yaml,.env.example}`，根目录仅保留 `.dockerignore`。
   - **单应用交付边界**：子仓 `compose.yaml` 与根仓聚合 `deploy/compose/compose.yaml` 仅治理应用容器本身，不捆绑数据库或 Redis，经环境变量 `API_UPSTREAM`（单仓默认 `http://host.docker.internal:28100` + `extra_hosts`，根仓聚合默认容器内网 `http://server:28100` 或 Cloud `http://gateway:28100`）直连后端。
   - **双仓双架构发布**：`.github/workflows/release.yml` 构建 `linux/amd64,linux/arm64` 推送 GHCR（`ghcr.io/<owner>/ateng-solid-portal-web`），显式关闭 `provenance: false`、`sbom: false`，并经非阻断 `crane` 作业同步阿里云 ACR 个人版两级仓库及联动 `deploy.sh update portal-web`。
   - **非 root 与健康检查契约**：容器内统一采用**非 root UID** 运行、监听非特权端口 **`8080`**（宿主机映射 `${PORTAL_WEB_PORT:-28004}:8080`，与 `admin-web` `28000:8080`、`admin-web-vben` `28001:8080` 保持对称），并暴露轻量零依赖健康检查端点 **`/healthz`**（返回 `200 ok`，不访问后端与数据库，防止后端短抖动导致门户容器被编排器误杀重启）。
2. **与既有静态前端容器的核心差异（不能复用 `nginx-unprivileged` 单层运行镜像）**：
   - `admin-web` 与 `admin-web-vben` 为纯静态 SPA，运行阶段采用 `ghcr.io/atengk/nginx-unprivileged:1.30-alpine`（UID `101`），但动态 SSR 门户必须常驻 **Node.js 22 HTTP 服务进程**实时渲染 HTML。
   - 核查 `scripts/customize/guards.mjs` 第 39 行 `PROTECTED_BASE_IMAGE_REGEX` 可知，当前 `ghcr.io/atengk/` 自建底座仅包含 `openjdk21-jre` 与 `nginx-unprivileged`，**尚未发布自建非 root Node 运行镜像**。
   - **轻量单进程方案（强烈推荐，拒绝容器内跑 Nginx + Node 双进程）**：
     - 运行阶段基于 `${BASE_IMAGE_REGISTRY}/library/node:22-alpine`（参数化 `BASE_NODE_IMAGE`，一键兼容国内加速源；后续亦可按需沉淀自建 `ghcr.io/atengk/node-unprivileged:22-alpine`），在 Dockerfile 内创建非 root 用户（如 `uid 1001`），以 `USER 1001` 启动 Node SSR 服务监听 `0.0.0.0:8080`；
     - `HEALTHCHECK` 直接采用 Node 22 内置 `fetch`（`CMD ["node", "-e", "fetch('http://127.0.0.1:8080/healthz').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"]`），**零 `curl`/`wget` 额外包依赖**；
     - **同源浏览请求转发收口进 SSR 进程**：访客浏览器发起的公开交互请求（如 `POST /portal/leads`、`GET /storage/local/download`、`GET /public/ext/i18n/**`）由 SSR 服务内置轻量同源代理转发至 `${API_UPSTREAM}`，彻底避免在单容器内塞入 Nginx + Supervisor，同时保持单容器启动即开箱同源联调（生产外部接入 TLS / CDN / 限流仍交宿主机外层 Nginx / Traefik / 云负载均衡承担）。

---

## 二、四大 React 19 门户渲染路线实证横向对比

### 2.1 四大路线核心包实时版本、引擎与生态体量总表

> 下表全部版本号、发布日期、`engines`、`peerDependencies` 与近 30 天下载量均实测采自 `registry.npmjs.org` 与 `api.npmjs.org`（采集日：`2026-12-31`）。

| 渲染路线 | 核心包名 | 最新稳定版（发布日） | `engines.node` | 关键 `peerDependencies` / 依赖特征 | 30 天下载量 |
| :--- | :--- | :--- | :--- | :--- | :---: |
| **Next.js App Router** | `next` | **`16.5.3`** (`2026-12-17`) | `>=20.9.0` | `react ^19.0.0`、`babel-plugin-react-compiler *`；内置 Turbopack、`@next/safe-image-optimization` | **4.12 亿** |
| **Next.js 配套** | `eslint-config-next`<br>`@next/eslint-plugin-next` | **`16.5.3`** (`2026-12-17`) | — | `eslint >=9.0.0`、**`typescript >=4.8.4 <6.1.0`**；自带 `typescript-eslint ^8.56` + `eslint-plugin-react-hooks ^7.1` | 2.02 亿 / 2.31 亿 |
| **Next.js 图片(可选)** | `sharp` | **`0.35.6`** (`2026-11-28`) | `>=20.9.0` | 原生 libvips 二进制（Docker 自托管开 `next/image` 优化时需安装，增重约 25~40 MB） | 8.18 亿 |
| **React Router v8 SSR** | `react-router` | **`8.5.5`** (`2026-12-16`) | **`>=22.22.0`** | `react >=19.2.7`、`react-dom >=19.2.7`；已移除 `react-router-dom`，v8 `middleware`/Vite Env API 默认转正 | **3.58 亿**（含 SPA） |
| **React Router v8 构建/运行** | `@react-router/dev`<br>`@react-router/node`<br>`@react-router/serve`<br>`@react-router/express` | **`8.5.5`** (`2026-12-16`) | **`>=22.22.0`** | `dev`：`vite ^7 \|\| ^8`、`typescript ^5.1 \|\| ^6 \|\| ^7`（内部依赖 `@babel/core ^7.29.7`）；`serve` 底层为 `express 5.2.1` + `compression` | 2,038 万 / 2,165 万<br>835 万 / 1,137 万 |
| **React Router 流式辅助** | `isbot` | **`5.2.11`** (`2026-12-29`) | `>=18` | 爬虫 UA 识别（用于 SSR 对搜索引擎等待 `onAllReady` 全量输出后再返回完整 HTML） | 1.71 亿 |
| **TanStack Start** | `@tanstack/react-start` | **`1.170.3`** (`2026-12-23`) | `>=22.12.0` | **`vite >=8.0.0`**（或 `@rsbuild/core ^2.0.5`）；`2026-10` 正式 1.0 GA；依赖 `@tanstack/react-router 1.172.1`、`@tanstack/react-start-rsc 0.1.72` | **7,608 万** |
| **TanStack Start 服务端** | `nitro`<br>`srvx` | `nitro 3.0.26123000` (`2026-12-30`)<br>`srvx 1.0.11` (`2026-12-18`) | `nitro`: **`>=22.22.0`**<br>`srvx`: `>=20.16.0` | `nitro 3` 基于 `h3 ^2.1.2` + `rou3` + `srvx`，打包极简 `.output/` 无独立 `node_modules` | 4,195 万 / 1.66 亿 |
| **纯 Vite + React SPA** | `vite`<br>`@vitejs/plugin-react`<br>`vite-plugin-prerender` | `vite 8.4.6` (`2026-12-24`)<br>`plugin-react 6.4.0` (`2026-12-22`)<br>`prerender 1.0.8` (`2022-09-05`) | `^20.19.0 \|\| >=22.12.0` | `vite-plugin-prerender` 已停更逾 4 年（30d 仅 3.58 万）；静态 Head 辅包 `unhead`/`@unhead/react 3.5.5` 或 `react-helmet-async 3.2.0` 仅改客户端 DOM | 13.62 亿 / 6.71 亿<br>3.58 万 |
| **共享测试与基础** | `vitest` / `@playwright/test`<br>`hono` / `express` | `vitest 5.1.2` / `playwright 1.66.1`<br>`hono 5.0.7` / `express 5.3.0` | `vitest`: `>=22.12.0`<br>`hono`: `>=22.12.0` | 可供 React Router 薄自定义生产 Server 承载 `/healthz` 与 `/portal/**` 代理 | 8.96 亿 / 5.98 亿<br>5.44 亿 / 9.45 亿 |

### 2.2 四大渲染路线十维深度横向对比矩阵

| 评估维度 | Next.js 16.5<br>（App Router + `standalone`） | React Router v8.5.5 Framework Mode<br>（Vite 8 SSR + 薄 Node Server） | TanStack Start `1.170`<br>（Vite 8 + Nitro v3） | 纯 Vite 8 + React 19 SPA<br>（含可选预渲染） |
| :--- | :--- | :--- | :--- | :--- |
| **1. 动态 CMS 真 SEO（Meta / OG / JSON-LD / Sitemap / Robots）** | ✅ **行业标杆**：`generateMetadata()` 原生异步拉数据写 Head；内置 `app/sitemap.ts`、`app/robots.ts` 路由约定；RSC 服务端直出 `<script type="application/ld+json">`，爬虫与微信/飞书/X 卡片零 JS 完整抓取 | ✅ **完整一等公民**：路由 `loader` 拉数据 ➔ `meta()` 直出标题/OG/Twitter Card；`isbot` 对爬虫自动等 `onAllReady` 吐全量完整 HTML；Resource Routes（`sitemap[.]xml.ts` / `robots[.]txt.ts`）原生返回动态 XML/文本；支持混合 `prerender` | ✅ **完整一等公民**：路由 `loader` + `head()` 声明式动态 Meta/Links/JSON-LD；Server Routes 原生输出 `sitemap.xml` / `robots.txt`；流式 SSR 完备 | ❌ **硬伤淘汰**：动态发布的新文章、多租户自定义域名首页在无 JS 抓取器下仅见空壳 HTML，无法产出动态 OG 卡片与实时 `sitemap.xml`；预渲染需改文即重编重发容器，违背动态 CMS 定位 |
| **2. 多租户缓存安全与防缓存投毒** | ⚠️ **能力强但需严防心智陷阱**：16.x 引入 `cacheComponents: true` + 显式 `"use cache"` / `cacheTag` / `cacheLife` 告别隐式缓存黑盒，但在多租户下须严禁未带 `(tenantHost, locale)` 显式入参的 `"use cache"`，`proxy.ts` 不可直接缓存需重写路径或传头至 RSC | ✅ **最透明防呆**：无框架层隐式跨请求 HTML/Data 缓存魔术；v8 `middleware` + `RouterContextProvider` 统一解析外网 Host、按 `(host, locale)` 做显式短 TTL 进程缓存并精确下发 `Cache-Control` + `Vary: Host`，几乎消除框架黑盒串租户风险 | ✅ **清晰可控**：基于 Server Middleware 注入租户上下文与响应头；Nitro `cachedFunction` / `routeRules` 支持显式缓存键，需开发者显式把 `host` 纳入 `getKey` | ✅ 无服务端多租户 HTML 缓存（由浏览器按当前域名拉接口），但以牺牲 SEO 为代价 |
| **3. 环境变量前缀与 `contracts.md` 兼容性** | ⚠️ **存在规约冲突需豁免**：浏览器端公开变量强制 `NEXT_PUBLIC_*`（构建期静态内联），服务端运行时变量无前缀（`API_UPSTREAM`、`PORT`）；需修改根仓 `contracts.md` 第 1 节「前端环境变量统一 `VITE_*`」增加门户例外条款 | ✅ **100% 契合工作区规约**：构建期公开变量延续 **`VITE_*`**，服务端运行期变量使用无前缀/标准服务端键（`API_UPSTREAM`、`PORT`），与 `admin-web`/`vben`/`mp`/`desktop` 及 `contracts.md` 完全一致 | ✅ **100% 契合工作区规约**：基于 Vite 8，客户端公开变量延续 **`VITE_*`**，服务端运行时读取 `process.env` | ✅ 100% 延续 `VITE_*` |
| **4. React 19 + Tailwind v4 + React Compiler + `ts ~6.0.3` 兼容性** | ✅ **开箱最顺**：`reactCompiler: true` 稳定内置一行开启；`@tailwindcss/postcss 4.3.5` 稳定；`eslint-config-next 16.5.3` 天然声明 `typescript >=4.8.4 <6.1.0`；`engines.node >=20.9.0` 零摩擦兼容本机 `v22.19.0` | ✅ **与 `desktop` 高度同构**：复用 `@tailwindcss/vite 4.3.5` + `vite 8.4.6` + `typescript ~6.0.3` + `eslint 10.17.0`；React Compiler 复用 `@rolldown/plugin-babel` 接入（注意 `@react-router/dev` 内部仍带 Babel 7 依赖）；⚠️ `engines.node >=22.22.0` 略高于本机 `v22.19.0` | ⚠️ **Vite 8 原生但迭代极快**：硬依赖 `vite >=8.0.0`、`@tailwindcss/vite 4.3.5`；Nitro v3 同样要求 `Node >=22.22.0`；`@tanstack/react-start-rsc 0.1.72` 与 Nitro 日期版本迭代极快，三插件组合升版摩擦风险最高 | ✅ 最简单，与 `desktop` 前端段一致 |
| **5. 客户端 JS 负载与内容渲染优势** | ✅ **RSC 显著领先**：Markdown（`react-markdown`/`shiki`）与 HTML 清洗（`sanitize-html`）仅在 Server Component 执行，**0 KB** 解析/高亮代码下发浏览器；代价是 `@base-ui/react`/`motion`/`react-hook-form` 须拆 `"use client"` 边界 | 🟡 **可通过 Loader 预渲染逼近**：虽无生产稳定 RSC（`@vitejs/plugin-rsc` 尚在 `0.5.x`），但在服务端 `loader` 内直接完成 `unified`+`shiki` / `sanitize-html` 编译为安全 HTML 或精简 HAST，浏览器同样无需加载解析器与 Shiki WASM，且全栈无 `"use client"` 边界割裂心智 | 🟡 **同 Vite SSR 模型**：通过 `loader` / `createServerFn` 在服务端完成内容编译，RSC 仍处早期 | ❌ Markdown/清洗/路由逻辑全部下发浏览器端，首屏体积与 LCP 最差 |
| **6. Docker 非 root 体积与冷启动（基于 `node:22-alpine`）** | 🟡 **中等精简（约 `150 ~ 220 MB`）**：`output: 'standalone'` 自动做 NFT 依赖追踪生成独立 `server.js`；若关 `next/image` 优化器免装 `sharp` 可省 ~30 MB；冷启动约 `0.4 ~ 1.0s` | 🟡 **可控精简（约 `120 ~ 170 MB`）**：标准复制全量生产依赖易臃肿（`180~300 MB`），但采用 **`pnpm deploy --prod` + 薄自定义 Server**（~60 行，内置 `/healthz` + `/portal/**` 代理）可压至 `120~170 MB`，冷启动极快（`0.2 ~ 0.5s`） | ✅ **SSR 最轻（约 `70 ~ 120 MB`）**：Nitro `.output/` 打包内联绝大部分运行时模块，几乎零独立 `node_modules`，冷启动 `0.2 ~ 0.4s` | ✅ **极致轻量（`25 ~ 40 MB`）**：直接复用 `ghcr.io/atengk/nginx-unprivileged:1.30-alpine`，零 Node 进程 |
| **7. 离线 Vitest / Playwright 测试友好度** | ⚠️ **存在官方测试缺口**：Next.js 官方明确 **Vitest 暂不支持独立渲染测试异步 Server Components**，仅能测 Client Components / 纯函数，异步页面必须交 Playwright E2E（起真服务或 Mock Server） | ✅ **离线单测极度友好**：无异步 RSC 阻碍；`loader`/`action`/`middleware` 是标准 Web Fetch 函数，直接在 Node Vitest 传 `new Request(...)` 零网络断言；UI 用 `createRoutesStub` + `happy-dom` 离线跑通，Playwright 仅做黑盒全链路验收 | 🟡 **可测但需脚手架胶水**：Vitest 测组件与纯逻辑顺畅，但测试 `createServerFn` RPC 边界常需 Mock `@tanstack/react-start` 或引入社区 harness，官方测试范式成熟度不如 React Router | ✅ 纯前端 Vitest + Playwright 最简单 |
| **8. 白标脱壳（`scripts/customize`）复杂度** | 🟡 **中等**：需新增 Next.js 专属适配规则（`next.config.ts`、`NEXT_PUBLIC_*`、`.next/` 忽略保护、`PORTAL_ANCHORS` 锁定 `next` 与 `@base-ui/react`、`deploy/` 非静态 Node 容器模板）；文件少、模式规整 | ✅ **较低（同构复用高）**：沿用工作区既有 Vite 8 + `VITE_*` + `brand.ts` + `tokens.css` 围栏范式，仅增加薄 Node Server 与 `deploy/` 非静态容器模板、`PORTAL_ANCHORS` 锁定 `@react-router/node` 与 `@base-ui/react` | 🟡 **中等偏高**：除 Vite/Nitro 配置外，还涉及自动生成的 `routeTree.gen.ts` 排除扫描保护与 Nitro 配置段 | ✅ 最低（近乎复制 `admin-web` 静态模板） |
| **9. 企业官网社区认知与开源吸引力** | ✅ **绝对第一**：4.12 亿月下载，绝大多数企业与开发者默认将 Next.js 视作 React SSR 企业官网首选标准 | 🟡 **工程派高口碑、官网直觉次之**：`react-router` 总量 3.58 亿，但 Framework Mode (`@react-router/dev` 2,038 万 / `serve` 835 万) 在纯官网领域知名度弱于 Next.js | 🟡 **2026 高速新星**：7,608 万月下载势头迅猛，深受现代全栈 TS 开发者喜爱，但企业官网模板存量远少于 Next.js | ❌ 社区普遍认知 SPA 不适合对外 SEO 官网 |
| **10. 维护税与全仓一致性** | ⚠️ 引入第二套构建器（Turbopack + PostCSS）、第二套环境变量体系与 RSC/Client 双心智 | ✅ 与既有 4 个前端仓保持 **100% 全 Vite + `VITE_*` + 离线 Vitest** 工程大一统 | 🟡 同 Vite 8，但强绑高频迭代的 Nitro v3 与文件路由代码生成 | ✅ 最低，但核心 SEO 需求不达标 |

### 2.3 核心专题：动态 CMS 真 SEO、SSR 内网透传陷阱与防多租户缓存投毒

无论最终在 `#451` 拍板 React Router v8 Framework Mode 还是 Next.js 16.5，只要门户以 Node SSR 容器运行在 `deploy/compose/` 内网并回源后端 `28100`，都会面对以下**四项经本机与本仓源码实证确认的架构陷阱**，必须在建仓期从协议层根治：

#### 陷阱一（本机实测铁证）：Node 22 原生 `fetch()` 静默丢弃 `Host` 请求头

`2026-12-31` 在本机 `Node v22.19.0` 启动本地 HTTP 监听服务并调用原生 `fetch()`（底层为 Undici），显式传入 `headers: { Host: 'tenant-a.example.com', 'X-Forwarded-Host': 'tenant-a.example.com', 'X-Portal-Host': 'tenant-a.example.com', 'Accept-Language': 'en-US,en;q=0.9' }`，实测服务端收到的原始请求头如下：

```json
{
  "host": "127.0.0.1:5275",
  "xfh": "tenant-a.example.com",
  "xph": "tenant-a.example.com",
  "al": "en-US,en;q=0.9"
}
```

- **实证结论**：WHATWG Fetch 规范将 `Host` 列为禁改头（Forbidden Header Name），Node 22 `fetch()` 会**静默忽略业务代码传入的 `Host` 值并强制覆写为内网目标地址**（Docker Compose 中即为 `server:28100` 或 `gateway:28100`）。因此后端 `/portal/**` 若仅依赖 `HttpServletRequest#getServerName()` 或 `Host` 头解析多租户域名，在 SSR 内网直连架构下将 **100% 失效**。
- **工程解法**：
  1. SSR 入口层（React Router v8 `middleware` 或 Next.js `proxy.ts`）从访客入站请求解析规范化外网主机名：在受控反代后（`PORTAL_TRUST_PROXY=true`）优先取首个合法 `X-Forwarded-Host`，否则取入站 `Host`；去除端口号、转小写并经严格域名字符集正则校验（防 CRLF / 路径注入）。
  2. SSR 内网请求 `${API_UPSTREAM}/portal/**` 时，**统一通过显式只读协议传递站点标识**（推荐专用头 `X-Portal-Host` 或显式查询参数 `domain`/`siteCode`，辅以 `Accept-Language`/`X-Locale` 与链路追踪 `X-Trace-Id`）。
  3. 后端侧按「已绑定且已发布站点域名表精确白名单」映射目标 `tenantId` 与 `siteId`，**严禁盲信公网直接传入的裸 `X-Tenant-Id`**；单官网模式（`ateng.solid.tenant.enabled=false`）固定解析平台默认租户 `0`；多租户模式下未命中白名单域名的外部 Host 严禁默认回落至租户 `0` 主站（防跨租户信息泄漏），统一返回明确的「站点未配置 `404`」（仅在显式开启本地开发/兜底路由如 `/s/:siteCode` 或 `PORTAL_DEV_SITE_HOST` 时允许按站点编码解析）。

#### 陷阱二（后端源码实证）：SSR 容器单内网 IP 踩爆后端 `@RateLimiter(LimitType.IP)`

审计 [`I18nPublicController.java`](../../../ateng-solid-server/ateng-solid-ext-i18n/src/main/java/io/github/atengk/solid/ext/i18n/controller/I18nPublicController.java) 第 53 与 79 行证实，后端公开端点默认挂载 `@RateLimiter(limitType = LimitType.IP, count = 120, time = 60)`，且后续 `/portal/**` 公开读接口极可能延续类似的按 IP 限流策略。

- **真坑场景**：公网 500 个并发访客访问官网 ➔ 全部命中同一台 SSR Node 容器 ➔ 若每次 SSR 渲染都裸透传直打内网 `http://server:28100`，且 `ateng.boot.web.trusted-proxies` 未配置容器网段，后端看到的源 IP **100% 都是 SSR 容器自身的单个内网 IP**，不到 1 秒即触发 `429` 限流把整座官网打垮！
- **工程解法（双管齐下）**：
  1. **SSR 进程内高命中短 TTL + Single-Flight 合并缓存**：对高频读、低频变的公共元数据（站点配置、导航菜单、栏目树、`ext-i18n` 启用语种与词条包），在 SSR 服务端维护有上限的 LRU 内存缓存（TTL 30~60s，同一缓存键并发穿透时做 Promise Single-Flight 合并，同时保留上一次 `ETag` 向 `/public/ext/i18n/bundle` 发 `If-None-Match` 复用 `304`），将回源 QPS 压低 2~3 个数量级。
  2. **可信代理网段与真实客户端 IP 透传**：针对不可缓存的写请求（如线索提交 `POST /portal/leads`），SSR 同源代理须透传 `X-Forwarded-For` / `X-Real-IP`，并在 `deploy/compose/` 文档明确通过 `${SOLID_TRUSTED_PROXIES}` 将容器内网 CIDR 纳入后端可信代理，确保限流按真实公网访客 IP 生效。

#### 陷阱三：多租户 SSR 缓存投毒（Cache Poisoning）与 `Vary` 失控

- **防投毒铁律（四层一致）**：
  1. **缓存键强制包含三维隔离键**：任何 SSR 进程内缓存、Next.js `"use cache"` 函数入参或 Nitro 缓存键，都必须显式包含 `(normalizedHostOrSiteKey, resolvedLocale, routePath)`，**严禁基于无租户参数的全局单例缓存**。
  2. **CDN / 外层反代 `Vary` 最小化**：公开发布页响应头统一设为 `Cache-Control: public, s-maxage=60, stale-while-revalidate=300` + **`Vary: Host`**（当多语言采用 URL 路径前缀区分如 `/zh-CN/...`、`/en-US/...` 时，不同语种本身拥有不同 URL，无需加入 `Vary: Accept-Language` 导致 CDN 缓存碎片爆炸）。
  3. **敏感与非发布态严格禁缓存**：后台草稿预览页、搜索结果页（防缓存键爆破）、`4xx`/`5xx` 错误页及所有写接口响应强制返回 **`Cache-Control: private, no-store`**，且错误页明确附加 `<meta name="robots" content="noindex, nofollow" />`（或响应头 `X-Robots-Tag: noindex`）。
  4. **JSON-LD 序列化防 `</script>` 注入逃逸**：服务端渲染 `<script type="application/ld+json">` 时，必须对 `JSON.stringify(ld)` 中的 `<` 转义为 `\u003c`（同步转义 `>` / `&` 或 `\u2028`/`\u2029`），防止文章标题中含 `</script><script>...` 破坏脚本标签引发反射型 XSS。

#### 陷阱四：多租户动态 `sitemap.xml` / `robots.txt` 与规范链（Canonical）一致性

- `robots.txt` 中的 `Sitemap:` 绝对地址与每页 `<link rel="canonical">`、`og:url` 必须基于**当前请求的规范化外网协议（`X-Forwarded-Proto` 或站点配置协议）与外网域名**实时拼接，绝不可硬编码 `http://127.0.0.1:28004` 或构建期环境变量。
- 多租户域名绑定场景下，租户 A 的 `/sitemap.xml` 仅吐出租户 A 已发布的页面/文章 URL，与租户 B 物理隔离；当页面为本地兜底路由预览态或未绑定正式域名时，`robots.txt` 可按开关配置默认禁止爬虫收录（防止临时测试域名分散主域名 SEO 权重）。

### 2.4 渲染路线综合裁决结论（推荐主选与备选分级）

综合动态 CMS 真 SEO、多租户安全隔离、全工作区工程一致性、离线测试门禁、Docker 轻量交付与白标脱壳成本，本报告给出如下明确分级建议（交由 `#451` 决策单最终拍板）：

1. **首选推荐：React Router v8 Framework Mode（`react-router 8.5.5` + `@react-router/dev 8.5.5` + Vite `8.4.6` SSR + 薄自定义 Node Server + `pnpm deploy --prod`）**
   - **核心理由**：
     - 完整具备企业官网动态 CMS 真 SEO 的全部一等能力（流式 SSR、`isbot` 爬虫全量输出、路由 `meta`/OG/JSON-LD、动态 `sitemap.xml`/`robots.txt`、静态页混合 `prerender`）；
     - 与第五阶段刚落地的 `ateng-solid-desktop` 保持 **最大工程同构率**（同 React 19.3 + 同 Vite 8 + 同 `react-router 8.5.5` + 同 `@tailwindcss/vite 4.3.5` + 同 `@base-ui/react 1.10.0` + 同 `typescript ~6.0.3` + 同 ESLint 10 + 同 `VITE_*` 零改 `contracts.md`）；
     - v8 `middleware` + `RouterContextProvider` 显式请求管线无隐式缓存黑盒，天然贴合多租户域名解析与防缓存投毒，且 `loader`/`action` + `createRoutesStub` 100% 适配本仓重度离线 Vitest 门禁；
     - 容器镜像通过薄自定义 Node Server（内建 `/healthz` + `/portal/**` & `/storage/local/download` 同源代理）+ `pnpm deploy --prod` 稳定控制在 `120 ~ 170 MB`，脱壳改造面最小。
   - **前置执行项**：将本地开发机 Node 从 `v22.19.0` 升级至 `>=22.22.0`（或最新 Node 22/24 LTS）以严格对齐 `engines.node`。
2. **战略强备选：Next.js `16.5.3`（App Router + `output: 'standalone'` + `proxy.ts` + `reactCompiler: true` + `images.unoptimized: true`）**
   - **适用切换条件**：若 `#451` 决策单更看重**开源生态中 React 企业官网的第一直觉心智（吸引 Next.js 社区贡献者）、RSC 原生零客户端内容解析包体、免维护自定义 `server.js` 以及零升级兼容本机 `Node v22.19.0`**，则切换到 Next.js 16.5 完全成立。
   - **配套治理前提**：须在 `contracts.md` 显式豁免门户仓浏览器环境变量前缀 `NEXT_PUBLIC_*`；在 `scripts/customize` 增配 Next.js 适配逻辑；关闭 `next/image` 默认服务端压缩（避免 `sharp` 体积税与多租户任意域名白名单冲突）；异步 RSC 路由测试明确划归根仓 `e2e/` Playwright 闭环，Vitest 专注纯逻辑与客户端交互组件；严立多租户缓存键守卫规避 `"use cache"` 串站。
3. **暂不推荐（持续观察）：TanStack Start `1.170.3`（Vite 8 + Nitro v3）**
   - 虽已 GA 1.0 且 Nitro `.output` 镜像最轻（`70 ~ 120 MB`），但底层 Nitro v3 与 `@tanstack/react-start-rsc 0.1.72` 迭代节奏过于激进、离线单测生态成熟度仍弱于前两者，不适合追求长周期稳定低维护税的开源脚手架基线。
4. **明确淘汰：纯 Vite + React 19 SPA（含可选预渲染）**
   - 无法兑现动态 CMS 内容实时发文的真 SEO（动态 OG 卡片、实时 `sitemap.xml`、多租户自定义域名动态首屏 HTML），不符合第六阶段核心产品定位。

---

## 三、现代企业官网 UI、克制动效、安全内容渲染与表单生态实证

### 3.1 现代企业官网推荐依赖清单与实时生态体量

> 全部版本、发布日期、`engines`/`peerDependencies` 与近 30 天下载量实测采自 `registry.npmjs.org` 与 `api.npmjs.org`（`2026-12-31`）。

| 能力域 | 推荐选型包 | 最新稳定版（发布日） | 30 天下载量 | SSR / React 19 兼容性与选型要点 |
| :--- | :--- | :--- | :---: | :--- |
| **无头 UI 原语** | `@base-ui/react` | **`1.10.0`** (`2026-12-18`) | **1.54 亿** | 与 `ateng-solid-desktop` 唯一对齐，ESLint 硬禁 `radix-ui`；支持 React 19 SSR，根容器需加 `isolation: isolate` 保 Portal 叠层上下文，`body` 加 `position: relative` 适配移动 Safari；若选 Next.js RSC 须在封装组件顶部标 `"use client"` |
| **样式与长文排版** | `tailwindcss`<br>`@tailwindcss/vite`（或 `postcss`）<br>`@tailwindcss/typography`<br>`clsx` / `tailwind-merge` / `class-variance-authority` | `4.3.5` (`2026-11-06`)<br>`4.3.5` (`2026-11-06`)<br>`0.5.20` (`2026-06-08`)<br>`2.1.1` / `3.7.3` / `0.7.1` | 8.63 亿<br>3.37 亿 / 2.71 亿<br>1.16 亿<br>7.94 亿 / 5.33 亿 / 3.97 亿 | Tailwind v4 CSS-first；`@tailwindcss/typography 0.5.20` 已声明兼容 `tailwindcss >=4.0.0`（在主 CSS 中用 `@plugin "@tailwindcss/typography";` 挂载），为新闻/案例/文档正文提供一致的 `prose` 排版；独立令牌前缀 `--solid-portal-*` |
| **图标与轻提示** | `lucide-react`<br>`sonner` | **`1.98.0`** (`2026-12-31`)<br>**`2.0.8`** (`2026-08-09`) | 6.54 亿<br>2.68 亿 | 按需 Tree-shaking 线性 SVG 图标（SSR 直接输出 `<svg>` 无闪烁）；`sonner` 承载线索提交成功/失败等轻提示（客户端挂载） |
| **克制动效** | `motion`（`motion/react`） | **`15.1.0`** (`2026-12-31`) | **1.74 亿** | 原 `framer-motion` 升级形态，原生支持 React 19 SSR；**强制搭配 `<LazyMotion features={domAnimation} strict>` + `m.*` + `<MotionConfig reducedMotion="user">`**（详见 3.3 节） |
| **表单与校验** | `react-hook-form`<br>`@hookform/resolvers`<br>`zod` | **`7.94.0`** (`2026-12-18`)<br>**`7.1.2`** (`2026-12-31`)<br>**`4.6.7`** (`2026-10-12`) | 2.97 亿<br>2.41 亿<br>**20.76 亿** | `@hookform/resolvers 7.1.2` 原生兼容 `zod ^4.0.0` 与 `react-hook-form ^7.55`；前后端同构复用 Zod Schema（前端即时校验 + SSR Action/Route 服务端防篡改预校验） |
| **Markdown 安全渲染** | `react-markdown`<br>`remark-gfm`<br>`rehype-slug`<br>`rehype-autolink-headings`<br>`rehype-sanitize` | `10.1.0` (`2025-03-07`)<br>`4.0.1` (`2025-02-10`)<br>`6.0.0` (`2023-08-31`)<br>`7.1.0` (`2023-11-08`)<br>`6.0.0` (`2023-08-26`) | 2.72 亿<br>3.48 亿<br>2,827 万<br>1,359 万<br>1.10 亿 | 默认转义裸 HTML（禁开 `rehype-raw`），天然零 `dangerouslySetInnerHTML`；也可在 SSR 服务端经 `unified 11.0.6` 预编译为安全节点进一步实现浏览器端零解析 JS |
| **代码高亮** | `shiki`<br>`@shikijs/rehype` | **`4.8.3`** (`2026-12-29`)<br>**`4.8.3`** (`2026-12-29`) | 2.01 亿<br>583 万 | 面向技术文档/更新日志/开发者门户文章高亮；**强制仅在 SSR 服务端运行并限定精简语言包**（零客户端 WASM 下载），使用 CSS 变量双主题消除深浅色切换水合闪烁 |
| **富文本 HTML 清洗** | **`sanitize-html`**（推荐）<br>*(淘汰 `isomorphic-dompurify`)* | **`2.19.0`** (`2026-12-16`)<br>*(对比：`4.11.0`)* | **8,586 万**<br>*(对比：3,752 万)* | 纯 `htmlparser2 12.0.0` 流式解析，`engines.node >=22.12.0`，Docker 长驻内存极稳定；对比 `isomorphic-dompurify 4.11.0` 强绑 `jsdom 31` 存在体积与 SSR 内存增长风险（详见 3.2 节） |
| **零裸 HTML 转 React** | `unified` + `rehype-parse`<br>+ `rehype-sanitize` + `rehype-react` | `11.0.6` / `9.0.1`<br>`6.0.0` / `8.0.0` | 4.44 亿 / 5,305 万<br>1.10 亿 / 325 万 | 可将服务端清洗后的富文本 HTML 解析为安全 HAST 并直接映射为 React 组件（支持拦截 `<a>`/`<img>` 注入外链安全属性与懒加载），彻底消灭裸 `dangerouslySetInnerHTML` |
| **结构化 SEO 类型** | `schema-dts` | **`2.1.0`** (`2026-10-02`) | 1,832 万 | 纯 TypeScript 类型声明（零运行时体积），强类型约束 `Organization`/`WebSite`/`Article`/`BreadcrumbList`/`Product`/`FAQPage` JSON-LD |
| **多语言（按需）** | 轻量自研词典加载器<br>或 `next-intl`（若选 Next） / `i18next` | `next-intl 4.17.5` (`2026-12-23`)<br>`i18next 27.2.17` (`2026-12-25`) | 4,579 万<br>1.71 亿 | 官网静态 UI 词条精简，优先薄封装兼容 `ext-i18n` 公开契约；仅在复杂复数/格式化诉求下按需引入 `next-intl`（Next.js 线）或 `i18next`（React Router 线） |

### 3.2 富文本与 Markdown 安全内容渲染纵深防线（零裸 `dangerouslySetInnerHTML`）

企业对外官网直接面向全网匿名访客与搜索引擎，后台 CMS 编辑误粘贴恶意片段或富文本供应链注入将直接危及整个主域名信任度。门户须建立**「后端入库清洗 + SSR 渲染前清洗 + 零裸 HTML 注入 + CSP 兜底」**四层防线：

#### A. 富文本 HTML 清洗选型实证：`sanitize-html 2.19.0` vs `isomorphic-dompurify 4.11.0`

| 对比维度 | **`sanitize-html 2.19.0`（推荐首选）** | `isomorphic-dompurify 4.11.0`（不推荐用于 Node SSR） |
| :--- | :--- | :--- |
| **底层解析机制** | 基于 **`htmlparser2 12.0.0`** 流式文本/AST 解析，零 DOM 仿真 | 在 Node 端强拉 **`jsdom ^31.3.0`** + `dompurify ^3.5.2` 构建虚拟浏览器 DOM |
| **Docker SSR 内存与稳定性** | **极低且瞬态可回收**：无持久化全局 DOM 窗口，长驻高并发容器 RSS 平稳可控 | **存在实证 OOM 风险**：默认共享全局 `jsdom` window 实例，高吞吐下若未周期性 `clearWindow()` 或按请求重建，易出现堆内存持续爬升 |
| **容器体积与 Node 约束** | 依赖树极轻；`engines.node >=22.12.0` **直接兼容本机 `v22.19.0`** | `jsdom` 携带大量子依赖显著拉大 `node_modules`/镜像体积；`engines.node ^22.22.2` **高于本机 `v22.19.0`** |
| **白名单治理契合度** | 声明式 JSON 白名单（允许标签、允许属性、允许 URL 协议 `['https', 'http', 'mailto', 'tel']`、强制外链 `rel="noopener noreferrer"`、禁 `style` 仅放行受控安全 `class`），可 100% 离线 Vitest 断言 | 偏向浏览器端配置习惯，服务端与客户端一致性好但对 SSR 服务进程性价比过低 |

#### B. Markdown + Shiki + `rehype-sanitize` 防坑流水线与零裸 `dangerouslySetInnerHTML` 落地

1. **严禁盲目开启 `rehype-raw`**：`react-markdown 10.1.0` 默认将 Markdown 中混写的原始 HTML 视为纯文本转义，天然阻断 `<script>` / `<img onerror=...>` 攻击；CMS 若同时支持 Markdown 与富文本，应通过后端字段 `contentFormat: 'MARKDOWN' | 'HTML'` 明确区分走两条独立渲染管线，而非在 Markdown 中开启 `rehype-raw` 混写。
2. **解决 `@shikijs/rehype 4.8.3` 与 `rehype-sanitize 6.0.0` 的经典冲突**：
   - `rehype-sanitize` 默认会剥离全部内联 `style` 属性（防 CSS 注入与点击劫持）；若在 `@shikijs/rehype` 之后执行默认 `rehype-sanitize`，Shiki 产出的行内颜色 `style` 会被全部洗白导致代码高亮失效；反之若对所有标签放行 `style`，则等于拆除安全防线。
   - **推荐安全流水线顺序**：
     - 路径 1（纯 Markdown 无 `rehype-raw`）：`remark-parse` ➔ `remark-gfm` ➔ `remark-rehype`（`allowDangerousHtml: false`）➔ `rehype-slug` ➔ `rehype-autolink-headings` ➔ **`rehype-sanitize`**（先将用户 Markdown 衍生的 HAST 清洗至严格白名单）➔ **受信任的 `@shikijs/rehype`（仅在 SSR 服务端执行、采用 Shiki CSS Variables 主题模式 + 有限白名单语言子集，避免在客户端加载 MB 级语法定义与 WASM）**。
     - 路径 2（后端富文本 HTML）：服务端先经 **`sanitize-html 2.19.0`** 按严格白名单剥离危险标签/事件/协议 ➔ 经 `unified` + `rehype-parse` + `rehype-sanitize`（二次 HAST 兜底）+ **`rehype-react 8.0.0`** 直接编译为标准 React 节点树（可在映射表里自动为 `<img>` 注入 `loading="lazy" decoding="async"`、为外部 `<a>` 注入 `target="_blank" rel="noopener noreferrer"`），**实现全站零 `dangerouslySetInnerHTML`**；若确因极少数历史复杂表格保留受控 HTML 挂载点，也必须唯一收敛至 `<SafeRichHtml>` 组件并由 ESLint 规则封禁全仓其他任何文件出现 `dangerouslySetInnerHTML`。
3. **配合 HTTP 安全响应头纵深加固**：SSR 入口层统一附带 `X-Content-Type-Options: nosniff`、`Referrer-Policy: strict-origin-when-cross-origin`、`X-Frame-Options: SAMEORIGIN` 与受控 `Content-Security-Policy`（禁止内联事件处理器，仅允许同源脚本与白名单外链媒体）。

### 3.3 克制动效、无障碍与线索表单体验守则

1. **官网克制动效与 `prefers-reduced-motion` 硬约束**：
   - 严禁为追求视觉花哨在首页堆叠重型 WebGL/Canvas 粒子、阻断滚轮的 Scroll-Jacking 或大面积首屏 Hero 延迟入场（直接恶化 Google Core Web Vitals 的 LCP 与 CLS 得分，拉低 SEO 排名）。
   - 全局根壳层强制包裹 **`<MotionConfig reducedMotion="user">`** 与 **`<LazyMotion features={domAnimation} strict>`**，业务组件一律使用轻量 `m.div`/`m.section`（而非全量 `motion.div`），将首屏动效负载从 `~34 KB gzip` 压缩至 **`~5–6 KB gzip`**；开启 `strict` 模式可在开发期静态捕获任何误引全量 `motion` 的回归。
   - 当操作系统开启「减弱动态效果」（`prefers-reduced-motion: reduce`）时，自动退化为温和透明度切换或零位移直出；常规按钮悬停、卡片微抬与导航下划线优先走纯 CSS `transition` 与 `@media (prefers-reduced-motion: reduce)`，把 `motion` 留给抽屉/手风琴展开、分步表单切换等真正受益于物理弹簧阻尼的交互。
   - 首屏关键 Hero 标题、主图与 CTA 按钮**禁止设置 `initial={{ opacity: 0 }}`**（防止 JS 水合前首屏白屏、直接损害 LCP 与无 JS 爬虫快照体验）。
2. **线索留资表单与防垃圾提交设计**：
   - 采用 `react-hook-form 7.94.0` + `@hookform/resolvers 7.1.2` + `zod 4.6.7`，表单字段原生绑定 `<label htmlFor>`、`aria-invalid`、`aria-describedby` 错误提示与 `autocomplete` 语义属性，满足 WCAG AA 键盘可达性。
   - 表单同时附带语义隐藏的 Honeypot 蜜罐字段与客户端最小填写耗时校验，提交经 SSR 同源接口透传至后端 `POST /portal/leads`（配合后端 IP/频次限流与可选轻量人机校验扩展槽），兼顾无摩擦转化率与防机器人灌水。

### 3.4 多语言前端路由策略与 `ext-i18n` 弱耦合建议

面向企业对外官网的国际化 SEO 要求，不同多语言承载策略差异显著：

| 多语言 URL 策略 | SEO 索引与 `hreflang` 友好度 | 多租户自定义域名兼容性 | CDN / 缓存碎片控制 | 综合评估 |
| :--- | :--- | :--- | :--- | :--- |
| **URL 路径前缀（默认语种无前缀 `/` 或显式 `/zh-CN/...` + 次语种 `/en-US/...`）** | ✅ **最佳**：每语种独立可抓取 URL，原生配 `<html lang>` + `<link rel="alternate" hreflang="...">` + `x-default` 与多语种 `<xhtml:link>` Sitemap | ✅ **完全零冲突**：任意租户自定义域名 `www.acme.com` 自动具备 `/en-US/...` 能力，无需额外申请通配符证书或 DNS 记录 | ✅ **极优**：CDN 仅按 URL + `Vary: Host` 缓存，零 `Accept-Language` 碎片 | **强烈推荐** |
| **仅 Cookie / `Accept-Language` 协商（同 URL 吐不同语言）** | ❌ **SEO 灾难**：搜索引擎爬虫对同一 URL 仅索引默认语种，其他语种页面无法独立收录与展示对应语言摘要 | ✅ 无域名冲突 | ❌ 必须加 `Vary: Accept-Language` 导致缓存命中率崩溃 | **严禁用于对外官网** |
| **独立语种二级域名（`en.example.com`）** | ✅ 良好 | ❌ **与多租户自定义域名严重冲突**：每个租户要维护 N 套域名解析与 TLS 证书，运维成本爆炸 | ✅ 良好 | **不适配多租户架构** |

- **与 `ext-i18n` 零强耦合的双态协同设计**：
  1. **纯内核态（`ext-i18n` 关闭或物理裁剪）**：门户仓内置精简静态 UI 词典（`zh-CN` / `en-US`）与默认语种配置，官网 100% 独立运行、零报错。
  2. **按需增强态（后端开启 `ext-i18n`）**：SSR 服务端按需调 `GET /public/ext/i18n/languages` 获取站点启用语种清单，调 `GET /public/ext/i18n/bundle?lang=<locale>`（携带 `X-Locale` 与 `If-None-Match` 复用强 `ETag`/`304`，并在 SSR 进程内按 `(host, locale)` 做短 TTL 合并缓存以规避后端 `120/60s` IP 限流）热覆写 UI 导航/按钮/页脚词条；而 CMS 栏目、文章、案例与产品详情的正文多语言翻译由门户内容数据模型按 `locale` 独立存储并随路径前缀精准渲染。

---

## 四、留待 `#451` 决策单拍板的显式问题清单

本实证调研已清查完毕 React 19 门户渲染生态、容器基线与安全防线的全部一手事实。以下 **6 项高反转成本架构决策点** 留待 `#451` 决策单结合后端模型调研（`#449`）与工作区/脱壳调研（`#450`）统筹拍板：

1. **门户 SSR 渲染框架最终定型：React Router v8 Framework Mode（Vite 8 SSR，主推荐） vs Next.js 16.5（App Router `standalone`，强备选）**
   - **决策权衡核心**：是优先坚持「全工作区 100% 统一 Vite 8 + `VITE_*`（零改 `contracts.md`）+ 透明无黑盒多租户中间件 + 离线 Vitest 全路由单测」（选择 **React Router v8 Framework Mode**，同步将本地开发机 Node 基线升至 `>=22.22.0`），还是优先换取「React 开源官网第一生态知名度 + RSC 零客户端内容包体 + 免手写生产 Server + 零升级兼容本机 `Node v22.19.0`」（选择 **Next.js 16.5**，同步在 `contracts.md` 为门户增列 `NEXT_PUBLIC_*` 例外并将异步页面测试交由 Playwright E2E）。
2. **多租户站点域名透传协议与本地/兜底解析规则**
   - **需拍板项**：① SSR 内网回源后端 `28100` 传递外网主机名的权威载体锁定为**专用请求头 `X-Portal-Host`** 还是**显式查询参数 `domain`**（本机实测已证绝不可依赖原生 `fetch` 覆写 `Host` 头）；② 开启多租户时，未绑定正式域名或本地 `localhost:28004` 开发态的兜底路由形态采用**路径前缀 `/s/:siteCode/**`** 还是**环境变量默认站点 + 查询参数预览**；③ 生产环境下未命中任何已绑定租户域名的未知 Host 是否一律硬返 `404`（禁泄漏租户 `0` 数据）。
3. **SSR 进程内短缓存与多租户缓存失效边界**
   - **需拍板项**：门户首期是仅采用「**SSR 进程内按 `(host, locale)` 隔离的 30~60s 短 TTL + Single-Flight 合并缓存** + 标准 HTTP `s-maxage=60, stale-while-revalidate=300` + `Vary: Host`」（零额外 Redis 依赖，对齐 `ADR-0012` 单应用边界，运营改文最长 60s 生效），还是额外引入「后端发布文章时向门户触发 Webhook 按标签即时失效（On-Demand Revalidation）」机制。
4. **门户 Node 22 非 root 运行容器基础镜像归属（`ADR-0012` 增补）**
   - **需拍板项**：生产 `Dockerfile` 运行阶段是直接参数化官方 `${BASE_IMAGE_REGISTRY}/library/node:22-alpine`（在 Dockerfile 内建非 root `uid 1001` 与 Node 原生 `fetch` `/healthz` 健康探测，零新增外部底座维护面），还是同步向外部 `deploy-templates` 仓库规划新底座 `ghcr.io/atengk/node-unprivileged:22-alpine`（如选后者须在 `scripts/customize/guards.mjs` `PROTECTED_BASE_IMAGE_REGEX` 同步纳管保护）。
5. **多语言 URL 前缀默认策略（是否隐藏默认语种前缀）**
   - **需拍板项**：在锁定「URL 路径前缀承载多语言」的前提下，默认语种（如 `zh-CN`）是采用**无前缀根路径（`/` 与 `/en-US/`）** 以兼顾单语种单官网开箱 URL 极简性，还是全语种统一显式前缀（`/zh-CN/` 与 `/en-US/`，并在根 `/` 做 `302` 协商跳转）；以及纯内核未启 `ext-i18n` 时门户是否仍默认保留内置双语切换入口。
6. **CMS 正文格式主载体与内容渲染范围**
   - **需拍板项**：后端 CMS 文章/产品/单页正文是锁定**「纯 Markdown 为主（默认走零 `rehype-raw` + 服务端 Shiki 管线）+ 可选白名单富文本 HTML（服务端 `sanitize-html 2.19` + `rehype-react` 零裸 `dangerouslySetInnerHTML`）」双模支持**，还是首期收敛为单一格式以进一步降低双管理端编辑器与门户渲染维护成本；同时确认技术代码高亮（`shiki 4.8.3`）是默认内置还是作为可选按需加载模块。

---

## 五、参考一手来源清单

- **React 19 门户渲染框架与构建官方真源**：
  - Next.js 16.x 官方文档（App Router、`output: 'standalone'`、`proxy.ts`、`cacheComponents`/`"use cache"`、Metadata/Sitemap/Robots、Vitest 与 Playwright 测试边界）：`https://nextjs.org/docs`
  - React Router v8 官方文档（Framework Mode、Vite Environment API、v8 `middleware`、`RouterContextProvider`、Resource Routes、`createRoutesStub`）：`https://reactrouter.com/`
  - TanStack Start & Router 官方文档（1.0 GA、Vite 8、Server Functions、Head SEO、Nitro 集成）：`https://tanstack.com/start/latest`、`https://nitro.build/`
  - Vite 8、Vitest 5、React Compiler 与 Playwright 官方文档：`https://vite.dev/`、`https://vitest.dev/`、`https://react.dev/learn/react-compiler`、`https://playwright.dev/`
- **UI、动效、表单与内容安全官方真源**：
  - Base UI（`@base-ui/react 1.10.0` SSR 与 Portal 叠层指南）：`https://base-ui.com/`
  - Tailwind CSS v4 与 Typography 插件：`https://tailwindcss.com/`
  - Motion（`motion 15.1.0` / `motion/react` `LazyMotion` 与 `MotionConfig`）：`https://motion.dev/`
  - React Hook Form / Resolvers / Zod v4：`https://react-hook-form.com/`、`https://zod.dev/`
  - Markdown / unified / rehype / Shiki / `sanitize-html`：`https://github.com/remarkjs/react-markdown`、`https://github.com/rehypejs/rehype-sanitize`、`https://shiki.style/`、`https://github.com/apostrophecms/sanitize-html`、`https://github.com/google/schema-dts`
- **实时注册表一手采样接口（`2026-12-31`）**：
  - npm 官方注册表元数据接口：`https://registry.npmjs.org/<package>`
  - npm 官方近 30 天下载量接口：`https://api.npmjs.org/downloads/point/last-month/<package>`
- **本工作区关联源码与规范真源**：
  - 既有 React 19 桌面端工程基线：[`../../../ateng-solid-desktop/package.json`](../../../ateng-solid-desktop/package.json)、[`../../../ateng-solid-desktop/vite.config.ts`](../../../ateng-solid-desktop/vite.config.ts)、[`../../../ateng-solid-desktop/tsconfig.json`](../../../ateng-solid-desktop/tsconfig.json)、[`../../../ateng-solid-desktop/eslint.config.mjs`](../../../ateng-solid-desktop/eslint.config.mjs)、[`../../../ateng-solid-desktop/vitest.config.ts`](../../../ateng-solid-desktop/vitest.config.ts)、[`../../../ateng-solid-desktop/src/styles/tokens.css`](../../../ateng-solid-desktop/src/styles/tokens.css)
  - 端口、容器与桌面架构 ADR：[`../../adr/0009-unified-low-conflict-port-scheme.md`](../../adr/0009-unified-low-conflict-port-scheme.md)、[`../../adr/0012-container-delivery-and-dual-registry-release.md`](../../adr/0012-container-delivery-and-dual-registry-release.md)、[`../../adr/0015-cross-platform-desktop-and-companion-architecture.md`](../../adr/0015-cross-platform-desktop-and-companion-architecture.md)
  - 跨端契约、容器编排与脱壳守卫：[`../../agents/contracts.md`](../../agents/contracts.md)、[`../../../ateng-solid-admin-web/deploy/docker/Dockerfile`](../../../ateng-solid-admin-web/deploy/docker/Dockerfile)、[`../../../deploy/compose/compose.yaml`](../../../deploy/compose/compose.yaml)、[`../../../scripts/customize/guards.mjs`](../../../scripts/customize/guards.mjs)
  - 后端代理配置与公开多语言端点源码：[`../../../ateng-solid-server/ateng-solid-bootstrap/src/main/resources/application.yml`](../../../ateng-solid-server/ateng-solid-bootstrap/src/main/resources/application.yml)、[`../../../ateng-solid-server/ateng-solid-ext-i18n/src/main/java/io/github/atengk/solid/ext/i18n/controller/I18nPublicController.java`](../../../ateng-solid-server/ateng-solid-ext-i18n/src/main/java/io/github/atengk/solid/ext/i18n/controller/I18nPublicController.java)
  - 第五阶段前置调研结构参照：[`./phase5-desktop-tauri-and-frontend-stack.md`](./phase5-desktop-tauri-and-frontend-stack.md)
