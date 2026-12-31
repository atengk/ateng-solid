# 第六阶段详细实施规格 — Spec 14B：`ateng-solid-portal-web` 独立建仓、React Router v8 SSR 安全底盘与容器/CI 基线

> **文档状态**：`规格定稿，已拆单就绪`（追踪规格单：[`atengk/ateng-solid#464`](https://github.com/atengk/ateng-solid/issues/464)，垂直切片子工单 `T1 ~ T5`：`#465 ~ #469`，全部标注 `ready-for-agent`；依据 [`AGENTS.md`](../../AGENTS.md) 重型任务门禁，由 [`第六阶段架构总蓝图`](./phase6-portal-blueprint.md) 与 [`ADR-0016`](../adr/0016-enterprise-portal-react-ssr-and-cms-architecture.md) 向下展开；前置 [`Spec 14A`](./phase6-spec14a-ext-portal-and-admin.md) 后端 `ateng-solid-ext-portal` 全部 12 项公开契约与双轨管理端均已完成闭环，三大底座 `ateng-boot 1.3.0` / `ateng-cloud 1.3.0` / `ateng-ui 1.3.0` 零底座改造阻塞，本机工具链 `Node v22.24.0` + `pnpm 11.21.0` 已就绪）。
>
> **上游蓝图、ADR 与一手真源**：
> - [第六阶段企业官网与内容门户架构总蓝图](./phase6-portal-blueprint.md)
> - [根仓 `ADR-0016`（企业官网门户 React SSR 选型、废止 `satoken-portal` 与单扩展协同决策）](../adr/0016-enterprise-portal-react-ssr-and-cms-architecture.md) · [`ADR-0004`（前端底座豁免边界）](../adr/0004-foundation-driven-framework-coevolution.md) · [`ADR-0009`（统一低冲突端口规范 · 划拨 `28004`）](../adr/0009-unified-low-conflict-port-scheme.md) · [`ADR-0012`（容器交付与双仓发布规范）](../adr/0012-container-delivery-and-dual-registry-release.md)
> - [第六阶段 `Spec 14A`：后端单一扩展 `ateng-solid-ext-portal` 与双轨管理端治理面](./phase6-spec14a-ext-portal-and-admin.md)
> - [跨端通信协议与数据契约规范](../agents/contracts.md) · [编码规范与架构拆解准则](../agents/coding-standards.md) · [文档 1:1 保真与模块规范](../agents/documentation-specification.md) · [领域文档维护规范](../agents/domain.md)
> - [第六阶段门户高保真交互原型套件](../prototypes/phase6-portal/README.md) · [React 19 SSR 与 UI/安全生态一手调研](./_research/phase6-portal-react-ssr-and-ui-stack.md) · [工作区脚本、容器交付、E2E 与脱壳 `v1.6` 一手调研](./_research/phase6-portal-workspace-and-customize-seams.md)
> - 拟随建仓落盘的子仓领域真源：`ateng-solid-portal-web/CONTEXT.md` · `ateng-solid-portal-web/docs/adr/0001-unified-express-ssr-runtime-and-safe-hast-pipeline.md`

---

## 1. 问题陈述 (Problem Statement)

在 [`Spec 14A`](./phase6-spec14a-ext-portal-and-admin.md) 完成后端单一官方扩展 `ateng-solid-ext-portal`（12 表双库对称、12 项纯公开匿名 `/portal/**` 契约、实时双门控多租户站点解析、五层留资防刷与双轨管理端 6 视图治理面）交付后，面向外部访客、潜在客户与搜索引擎的企业官网门户仍缺少独立前端仓库与真 SSR 安全运行底盘，具体表现为五项明确缺口：

1. **缺少独立门户仓库、工程治理基线与生产容器交付能力**：工作区尚未建立 `atengk/ateng-solid-portal-web` 独立子仓、Node `>=22.22.0` + React 19 / React Router v8 SSR 工程骨架、四条生态与内容安全静态禁令、对称 `.githooks`、零副作用发版脚本以及符合 [`ADR-0012`](../adr/0012-container-delivery-and-dual-registry-release.md) 的单进程非 root Node 22 容器与双工作流 CI/Release 流水线。
2. **缺少三态同源的边缘代理、代理信任边界与多租户互斥防串站解析**：若开发态与生产态拆为两套 Server 与代理实现，极易在 `/healthz`、安全响应头与伪造头清洗上发生漂移；同时门户节点既直面公网流量又作为后端上游客户端，若缺少收紧的 `PORTAL_TRUST_PROXY` 边界、方法/路径白名单与入站鉴权头剥离，将面临伪造主机头串站、留资 IP 限流绕过与后台凭据误透传风险。此外，已落地的后端 `PortalSiteResolver` 在多租户模式下先查域名再查站点编码，若访客通过已绑域名叠加兜底编码路由访问且 SSR 同时发送域名与站点编码，将引发跨租户内容与缓存键错位。
3. **缺少防投毒三维双模缓存与静默降级多语言弱联动**：公网突发流量直接裸打后端公开读接口极易触发单容器 IP 限流；反之若缓存策略无法兼顾生产抗突发（30s TTL + `304` 续期）与开发/验收零脏读（条件回源直穿），或错误缓存了停用租户/维护态/草稿预览响应，又会破坏安全门控与发布即时性。同时，门户须在后端关闭或慢响应 `ext-i18n` 时零阻塞独立运行。
4. **缺少全仓零裸 HTML 注入的安全内容管线与不破缓存的防闪烁动态主题**：React Router v8 属于非 RSC 模型，`loader` 须向客户端传递可序列化数据；若直接采用 `dangerouslySetInnerHTML` 或把 Markdown 解析器与 Shiki WASM 下发浏览器，既扩大客户端体积又引入 XSS 风险。同时，多租户动态主色与访客手动浅深色切换必须同时满足“零 FOUC 闪烁”“流式 SSR 兼容严格 CSP `nonce`”与“绝不在 SSR 读访客 Cookie 污染 CDN 公共缓存”三项约束。
5. **缺少面向 `Spec 14C` 全量业务闭环的共享页壳、全量类型契约与分层降级体系**：在承接 10 类首页结构化区块与全量业务路由之前，需要一次性定型跨 4 种路径作用域复用的多语种路由底盘、对齐 `Spec 14A` 全量 12 项公开端点的强类型契约、响应式站点页壳以及严格隔离跨租户信息泄漏的 `404`/`403`/`503` 分层降级页面。

---

## 2. 整体方案 (Solution)

独立创建公开仓库 `atengk/ateng-solid-portal-web`（默认端口 `28004`，容器内端口 `8080`，Node `>=22.22.0` + pnpm `>=11.0.0`，Apache License 2.0，依据 [`ADR-0016`](../adr/0016-enterprise-portal-react-ssr-and-cms-architecture.md) 永久豁免 `ateng-ui` 并与 `ateng-solid-desktop` 保持跨端零私有前端共享包），一次性交付四块高内聚底盘资产：

1. **独立建仓、全生命周期治理、单进程非 root 容器与双工作流 CI/Release**：
   - 建立 `main`（只读发布）+ `dev`（日常开发）双分支与完整开源社区治理套件；仅将第 7 仓追加至根仓 [`scripts/workspace.sh`](../../scripts/workspace.sh) `REPOS` 数组并执行 `sync-rules` 单向同步公共规约；
   - 确立 ESLint 10 四条硬禁令（禁 `@atengk/*`、禁 `radix-ui`、全仓零例外禁 `dangerouslySetInnerHTML`、禁客户端导入 `*.server` 或 `server/**`）与对称 `.githooks/{commit-msg,pre-commit,pre-push}`、零副作用 Node 改写 `scripts/release.sh`；
   - 预编译独立纯 ESM 服务端入口 `build/server-entry.mjs`，配合 `pnpm deploy --prod` 交付基于参数化官方 `${BASE_IMAGE_REGISTRY}/library/node:22-alpine` 的非 root（UID `1001`）零开发依赖生产镜像（`NODE_OPTIONS=--max-old-space-size=256`、Node 原生 `fetch` 探活 `/healthz`）、子仓 `deploy/compose/` 以及 `ci.yml`（四合一 + `docker-smoke` 验 `/healthz` 与 UID `1001`）+ `release.yml`（6 阶段双仓双架构 + `crane v0.22.1` 同步 ACR）。
2. **统一单入口 Express 5 薄 Server、`Scoped Portal Proxy` 与互斥 `Site Host Key` 路由底盘**：
   - 单一 `server/index.ts`（Express 5 + `@react-router/express` + `compression` + `isbot`）统一承载 `dev`（Vite `middlewareMode`）与 `start`/容器生产态，三态共享 `/healthz`、`/assets/*` 不可变缓存、每请求 16 字节 CSPRNG `cspNonce` 安全头、优雅关停与 `Scoped Portal Proxy`；
   - `PORTAL_TRUST_PROXY` 默认收紧为 `loopback`；`Scoped Portal Proxy` 仅放行 `GET`/`HEAD` 访问 `/portal/**`、`/public/ext/i18n/**`、`/storage/local/download` 及 `POST` 访问 `/portal/leads`（上限 `64KB`），转发前强剥离入站伪造主机头与鉴权/Cookie 头；
   - 锁定 `Site Host Key` 互斥不变量（`host:<normalizedHost>` 仅发 `X-Portal-Host`，`site:<siteCode>` 刻意不发 `X-Portal-Host` 仅发 `X-Portal-Site-Code`）与 4 态共享 `Route Scope`（`/`、`/:locale/**`、`/s/:siteCode/**`、`/s/:siteCode/:locale/**`），命中站点 `defaultLocale` 前缀执行 `301` 永久归一重定向。
3. **三维双模进程缓存、12 项公开契约、全错码降级矩阵与 `ext-i18n` 静默弱联动**：
   - `(siteHostKey, locale, cacheKey)` 有上限 LRU（`1000`）+ Promise Single-Flight 合并缓存：生产默认 `30s` TTL + 过期携 `If-None-Match` 复用后端 `304`，开发/验收支持 `PORTAL_CACHE_TTL_MS=0` 条件回源零脏读；写请求、`?previewToken`、`/search` 与全部错误响应永不缓存；
   - `app/api/` 一次性对齐 `Spec 14A` 全部 12 项公开接口强类型契约，并将后端统一返回 HTTP `200` + `Result.code` 确定性映射为 SSR `200`/`404`（严格区分中性静态防泄漏页与站点壳缺页）/`403`（预览失效）/`503`（维护态与后端离线静态兜底页）；`ext-i18n` 设 `1.5s` 超时与 `60s` 负缓存，仅覆写 `portal.*` 词条并静默回落内置双语词典。
4. **`Safe Content Pipeline`、防闪烁动态主题、响应式站点页壳与仓内领域真源**：
   - 服务端独占 `512KB` 容量护栏 ➔ `rehype-sanitize` 严格清洗 ➔ TOC 提取 ➔ 进程单例 CSS 变量双主题 Shiki（20 门语言，未知降级 `plaintext`）➔ `SHA-256` 256 篇 LRU 缓存 ➔ 输出精简 `SafeHastRoot` + `toc[]`；客户端 `<SafeMarkdownView>` 纯 `React.createElement` 递归渲染并做二次标签/协议/`--shiki-*` 样式校验，零 `dangerouslySetInnerHTML`、零客户端 Shiki WASM；
   - 服务端首屏 `<meta name="color-scheme">` 仅读站点 `defaultColorMode`（零读访客 Cookie 防 CDN 串缓存），访客本地偏好由带 `cspNonce` 的首绘前脚本同步；运行态主色 `#RRGGBB` 经纯函数 HSL 算法派生浅/深色阶注入 `<html style>`；
   - 交付完整响应式站点页壳（Header/两级导航/语种与三态主题切换/Base UI 移动抽屉/预览提示条槽/双备案 Footer 骨架/首页联调验证页/全套降级页），不预装 `Spec 14C` 业务独占依赖，并随建仓沉淀子仓 `CONTEXT.md` 与 `ADR-0001`。

---

## 3. 用户故事 (User Stories)

### 3.1 外部访客与搜索引擎爬虫
1. 作为通过企业独立域名访问官网的外部访客，我希望首屏即获得完整服务端渲染的 HTML、站点品牌配色与导航结构且浏览器零水合告警，以便获得极速稳定的首次访问体验。
2. 作为搜索引擎爬虫或社媒卡片抓取器，我希望不执行客户端 JS 即可获取完整首屏正文、精准 HTTP 状态码以及 `Cache-Control` 与 `Vary: Host` 协议头，以便页面被高效准确索引。
3. 作为双语访客，我希望默认语种路径简洁无前缀、次语种位于规范语种前缀下，切换语种时自动保留当前页面路径上下文，以便顺畅跨语言浏览。
4. 作为从旧链接误访带默认语种前缀地址的访客或爬虫，我希望服务端自动返回 `301` 永久重定向至无前缀规范路径（保留查询串），以便统一入口并避免分散 SEO 权重。
5. 作为访问站点未启用语种路径的访客，我希望收到明确的 `404` 与 `noindex` 响应，以便不浏览到混杂错乱语种的页面。
6. 作为访问已绑定独立域名下无效路径或已下线文章的访客，我希望看到保留该站点页头页脚的 `404` 页面与回首页入口，以便在站内优雅恢复导航。
7. 作为访问未绑定未知域名或已停用/退订套餐租户域名的访客，我希望收到严格的中性静态 `404` 页面且不暴露平台默认站 `0` 或他站任何品牌、导航与备案信息，以便守住多租户隔离边界。
8. 作为在官网维护窗口期访问的外部访客，我希望看到清晰的「站点维护中」`503` 页面与合理重试时间提示，以便了解维护状态而非面对空白异常页。
9. 作为在后端 `ext-portal` 关闭或上游短暂不可用期间访问的外部访客，我希望页面优雅降级为携带静态兜底品牌的 `503` 提示页并提供刷新重试操作，以便维持体面的品牌形象。
10. 作为习惯手动切换浅色或深色主题的访客，我希望刷新页面无首帧闪烁且偏好在本地持久生效，同时不会污染 CDN 公共缓存中其他访客看到的默认主题。
11. 作为手机和平板访客，我希望通过符合 WCAG 键盘与焦点管理标准的 Base UI 移动导航抽屉流畅展开两级菜单与切换语种/主题，以便小屏浏览零横向溢出。
12. 作为阅读含复杂代码块与表格内容的访客，我希望在浅深双态下均获得高对比度代码高亮且浏览器免下载庞大语法解析库，遇到未收录编程语言时亦平稳降级纯文本不崩页。

### 3.2 官网运营管理员与租户预览者
13. 作为在后台配置了专属品牌主色与暗色 Logo 的多租户管理员，我希望无需重新构建门户镜像即可让官网在浅深双态下自动呈现协调派生的新品牌色阶与标识。
14. 作为尚未绑定正式域名的租户管理员或本地联调人员，我希望通过 `/s/:siteCode/**`（及叠加次语种路径）预览指定租户站点，并默认附带 `noindex` 防止临时地址分散主域名权重。
15. 作为使用后台 10 分钟只读 `ptk_` 预览令牌核稿的运营人员，我希望页面顶部显现醒目预览横幅、实时绕过一切缓存反复刷新可见最新修改，且预览令牌绝不落入 Cookie 或本地存储。
16. 作为打开已过期或目标不匹配预览链接的运营人员，我希望收到清晰的 `403` 预览失效引导页，并能一键清除 `previewToken` 参数直达线上正式页面。

### 3.3 安全运维、研发与下游定制者
17. 作为平台安全运维人员，我希望门户入口默认仅信任回环代理，受控同源代理严控方法与路径白名单、限流资请求体为 `64KB`、剥离入站伪造主机头与后台会话凭据，且已绑域名叠加 `/s/:siteCode` 绝不触发跨租户串站，以便全面封闭 XSS、缓存投毒与限流绕过风险。
18. 作为应对官网突发流量的系统运维人员，我希望 SSR 三维合并缓存与后端 `ETag`/`304` 协商将高频回源压缩数个数量级，且 `ext-i18n` 关闭或慢响应时自动短超时静默回退静态词典，以便保障高并发稳态运行。
19. 作为负责容器化交付的运维工程师，我希望门户以单进程非 root（UID `1001`）Node 22 轻量镜像交付、零携带开发依赖、监听 `8080` 映射 `28004`、内置零外部依赖 `/healthz` 存活探针并支持 GHCR + 阿里云 ACR 双架构发布，以便无缝纳入 `ADR-0012` 交付体系。
20. 作为下游 `Spec 14C` 研发与长期维护者，我希望在 `Spec 14B` 结束即具备全量 12 项公开接口强类型契约、无死依赖底盘、ESLint 四条硬禁令、对称 `.githooks`、离线高速测试接缝及子仓 `CONTEXT.md` 与 `ADR-0001`，以便零重构叠加全量业务闭环。
21. 作为脚手架下游白标定制开发者，我希望静态兜底品牌配置与 `--solid-portal-*` 换色围栏单源清晰、服务端机密变量与 `VITE_*` 公开变量物理隔离、构建目录与脚本端口对齐工作区调度习惯，以便 `Spec 14D` 平滑升级白标脱壳 `v1.6`。

---

## 4. 实施决策 (Implementation Decisions)

### 4.1 独立仓库基线、治理守卫与最小工作区挂接
1. **独立仓库与工程标识**：
   - 创建公开 GitHub 仓库 `atengk/ateng-solid-portal-web`（`main` 只读发布 + `dev` 日常开发），检出至工作区同级 `ateng-solid-portal-web/`（已由根 `.gitignore` 忽略），采用 **Apache License 2.0**（`Copyright 2026 Ateng (atengk)`），配齐社区治理套件（`CODE_OF_CONDUCT.md`、`CONTRIBUTING.md`、`SECURITY.md`、`.cliff.toml`、`README.md`、`AGENTS.md`、`CONTEXT.md`、`llms.txt`、`docs/adr/`、`docs/agents/`）；
   - 引擎基线：`engines.node >= 22.22.0`、`engines.pnpm >= 11.0.0`、`packageManager: pnpm@11.21.0`；默认端口锁定 **`28004`**（容器内 `8080`），显式豁免 [`ADR-0004`](../adr/0004-foundation-driven-framework-coevolution.md) 前端 `ateng-ui` 与 `yalc` 门禁。
2. **根仓最小挂接**：
   - 本期仅在根仓 [`scripts/workspace.sh`](../../scripts/workspace.sh) `REPOS` 追加第 7 仓 `ateng-solid-portal-web|https://github.com/atengk/ateng-solid-portal-web.git` 并执行 `bash scripts/workspace.sh sync-rules`，同步 4 份公共规约至子仓 `docs/agents/`；`get_repo_adapter_file`（`adapters/portal-web.mjs`）、`solid.sh`、根仓 Compose `profiles: ["portal"]` 与 32 档 E2E 全部留归 `Spec 14D`。
3. **ESLint 10 四条硬禁令与对称 `.githooks`**：
   - `eslint.config.mjs` 显式忽略 `build/**`、`.react-router/**`、`coverage/**`、`node_modules/**`、`scripts/customize/**`，强制执行四条 `error` 级禁令：
     1. 禁入 `@atengk/*`（永久不引入 Vue 生态 `ateng-ui`）；
     2. 禁入 `radix-ui` / `@radix-ui/*`（唯一无头原语锁定 `@base-ui/react`）；
     3. 全仓禁绝 `dangerouslySetInnerHTML`（JSX 属性 `no-restricted-syntax` 报错，零白名单例外文件）；
     4. 禁客户端代码（非 `*.server.{ts,tsx}` 且非 `server/**`）导入 `*.server` 或 `server/**` 模块。
   - `.githooks/{commit-msg,pre-commit,pre-push}` 对称守卫：校验 Conventional Commits、拦截 `@atengk/*` 与 `radix-ui`、拦截 `.env.local` / `.env.*.local` / `*.key` / `*.pem` / `*.p12` / `*.pfx` 入库，并在 `main` / `release/*` / `v*` 拦截 `package.json` & `pnpm-lock.yaml` 残留 `file:.yalc/`、`file:../`、`link:`、`.tgz`（全部排除 `scripts/customize/**`）。
4. **零副作用 `scripts/release.sh` 与精简依赖分期**：
   - `scripts/release.sh` 复用根仓标准防呆框架，在 `custom_bump_version()` 中通过宿主 Node 仅精准改写 `package.json` `version` 字段（保持原缩进与 LF 换行），避免 `npm version` 触发非预期生命周期脚本或换行符抖动；`scripts/commit.sh` 直接复用根仓标准版。
   - `Spec 14B` 锁版安装底盘真实消费的依赖：`react@^19.3.1`、`react-dom@^19.3.1`、`react-router@^8.5.5`、`@react-router/{dev,node,express}@^8.5.5`、`vite@^8.4.6`、`@vitejs/plugin-react`、`@rolldown/plugin-babel`、`babel-plugin-react-compiler`、`typescript@~6.0.3`、`express@^5.3.0`、`compression`、`isbot@^5.2.11`、`tailwindcss@^4.3.5`、`@tailwindcss/vite@^4.3.5`、`@tailwindcss/typography@^0.5.20`、`@base-ui/react@^1.10.0`、`lucide-react`、`sonner`、`clsx`、`tailwind-merge`、`class-variance-authority`、`unified`、`remark-parse`、`remark-gfm`、`remark-rehype`、`rehype-slug`、`rehype-autolink-headings`、`rehype-sanitize`、`shiki@^4.8.3`、`@shikijs/rehype@^4.8.3`、`eslint@^10.17.0`、`typescript-eslint@^8.79.0`、`vitest@^5.1.2`、`@testing-library/react`、`@testing-library/jest-dom`、`happy-dom`、`tsx`；`Spec 14C` 专属依赖（`motion`、`react-hook-form`、`@hookform/resolvers`、`zod`、`schema-dts`）推迟至 `Spec 14C` 引入。

### 4.2 统一单入口 Express 5 薄 Server、构建产物与 `Scoped Portal Proxy`
1. **三态同源单入口服务与纯 ESM 预编译**：
   - `server/index.ts` 通过 `createPortalApp(options)` 工厂同时承载开发态（挂载 `vite.createServer({ server: { middlewareMode: true } })` 动态加载 React Router 服务端构建）与生产态（托管 `build/client` 静态资源与 `build/server/index.js`），三态共用一套中间件、代理与安全头管线，并监听 `SIGTERM`/`SIGINT` 优雅关停；
   - `package.json` 脚本锁定：`dev`（`tsx watch server/index.ts`）、`build`（`react-router build && node scripts/build-server.mjs`，利用 Vite 内置打包器将 `server/index.ts` 预编译为无开发依赖的纯 ESM `build/server-entry.mjs`）、`start`（`NODE_ENV=production node build/server-entry.mjs`）、`preview`（兼容 `solid.sh --preview`，调用生产入口并支持 `--port`/`-p` 覆盖）、`typecheck`（`react-router typegen && tsc --noEmit`）、`lint`（`eslint .`）、`test`（`vitest run`）。
2. **服务端环境变量契约（严禁加 `VITE_` 前缀暴露给客户端）**：
   - 监听端口：`CLI --port/-p` ➔ `PORT` ➔ `VITE_PORT` ➔ `28004`（容器内默认 `8080`）；监听主机：`HOST`/`HOSTNAME`（本地默认 `127.0.0.1`，容器默认 `0.0.0.0`）；
   - 上游后端基址：`API_UPSTREAM` ➔ `PORTAL_API_UPSTREAM` ➔ `VITE_PROXY_TARGET`（仅本地开发回退）➔ `http://127.0.0.1:28100`；
   - 代理与超时/缓存：`PORTAL_TRUST_PROXY`（默认 `loopback`，支持 Express `trust proxy` 语义如跳数 `1`、`loopback, linklocal, uniquelocal` 或指定 CIDR）、`PORTAL_CACHE_TTL_MS`（`production` 默认 `30000`，`development` 默认 `0`）、`PORTAL_CACHE_MAX_ENTRIES`（默认 `1000`）、`PORTAL_UPSTREAM_TIMEOUT_MS`（默认 `5000`）、`PORTAL_I18N_TIMEOUT_MS`（默认 `1500`）、`PORTAL_PUBLIC_ORIGIN`（可选静态公网兜底基址，默认空）。
3. **健康检查、静态资源缓存与爬虫全量流式 SSR**：
   - `GET /healthz`：纯进程存活探针，返回 `200 text/plain` `ok\n` + `Cache-Control: no-store` + `X-Content-Type-Options: nosniff`，**严禁探测上游后端或数据库**；
   - `/assets/*`：生产态下发 `Cache-Control: public, max-age=31536000, immutable`，文件缺失直返 `404` 不落入 SSR；
   - `entry.server.tsx` 集成 `isbot`：对爬虫 UA 等待 React `onAllReady` 后一次性输出完整 HTML，对普通浏览器走 `onShellReady` 流式传输并透传每请求 `cspNonce`。
4. **`Scoped Portal Proxy` 最小白名单与头净化**：
   - **方法 × 路径白名单**：仅允许 `GET`/`HEAD` 访问 `/portal/**`、`/public/ext/i18n/**`、`/storage/local/download`，仅允许 `POST` 访问 `/portal/leads`（请求体硬上限 `64KB`，超限返 `413`）；任何其他路径（如 `/admin/**`、`/app/**`、`/open/**`）或非法方法直接拦截返 `404`/`405`；
   - **入站头强制剥离**：转发至 `${API_UPSTREAM}` 前强制删除客户端传入的 `X-Portal-Host`、`satoken-admin`、`satoken-app`、`X-Tenant-Id`、`Authorization`、`Cookie` 与 hop-by-hop 头；
   - **服务端可信注入与互斥规则**：依据 `PORTAL_TRUST_PROXY` 裁决结果附加规范化 `X-Forwarded-For`（将真实对端 IP 追加链尾）并透传 `If-None-Match`、`X-Trace-Id`、`X-Locale`；当请求未携带合法 `X-Portal-Site-Code`（或 `?siteCode=`）时按服务端解析外网主机名注入 `X-Portal-Host`，当携带合法 `X-Portal-Site-Code`（如 `/s/:siteCode` 页面的留资或验证码交互）时**刻意不注入 `X-Portal-Host`**，保证与 SSR 回源互斥语义 100% 一致。

### 4.3 `Site Host Key` 互斥解析、共享 4 态 `Route Scope` 与双语路由规范
1. **`Site Host Key` 二选一互斥解析（`host.server.ts`）**：
   - 主机名归一化严格对齐后端 `PortalUrlAndDomainValidator.normalizeIncomingHost`（取逗号首项、去空白、转小写、剥离合法纯数字端口与尾点、拒绝 `/`/`\`/`?`/`#`/`@`/控制字符/IPv6 方括号/`>253` 字符）；站点编码归一化严格校验 `^[a-z0-9][a-z0-9_-]{1,31}$`；
   - **域名模式（`host:<normalizedHost>`）**：所有非 `/s/:siteCode/**` 路由仅构造 `X-Portal-Host: <normalizedHost>`，不发 `X-Portal-Site-Code`；
   - **兜底编码模式（`site:<siteCode>`）**：所有 `/s/:siteCode/**` 路由**刻意省略 `X-Portal-Host`**，仅发 `X-Portal-Site-Code: <siteCode>`，彻底消除已绑定域名叠加 `/s/:siteCode` 路径时被后端优先按域名命中造成的跨租户内容与缓存键错位，并在生产关闭 `allow-site-code-fallback` 时由后端可靠硬返 `131001`（SSR `404`）。
2. **共享 4 态 `Route Scope` 与动态默认语种 `301` 归一**：
   - `app/routes.ts` 由单一业务子路由定义清单统一生成 4 种路径作用域——`/`（默认语种）、`/:locale/**`（次语种，参数段按严格 BCP-47 模式如 `^[a-z]{2,3}-[A-Z]{2}$` 判定，绝不与 `/products` 等业务根段冲突）、`/s/:siteCode/**`（兜底默认语种）与 `/s/:siteCode/:locale/**`（兜底次语种），所有 `Spec 14C` 业务路由仅需在共享子路由清单追加一次即自动覆盖全部 4 态；
   - 提供纯函数 `portalHref(scope, targetPath, options?)` 统一拼装站内导航、语种切换与面包屑链接，自动继承当前 `siteCode` 与非默认 `locale` 前缀（自动跳过外部 `http://`/`https://` 链接）；
   - 当请求路径显式携带的 `:locale` 与站点 `bootstrap.defaultLocale`（不区分大小写）相等时，SSR 立即返回 **`301` 永久重定向**至无语种前缀的规范路径（保留合法查询串，防止双 URL 分散主域名权重）；当 `:locale` 不在 `enabledLocales` 内（后端返 `131004`）时返回 `404` + `noindex`。

### 4.4 三维双模进程缓存、12 项公开契约、全错码降级矩阵与 `ext-i18n` 弱联动
1. **三维 LRU + Single-Flight + `ETag`/`304` 双模缓存（`cache.server.ts`）**：
   - 缓存键强制为三维元组序列化 `siteHostKey + "|" + locale + "|" + cacheKey`，默认容量上限 `PORTAL_CACHE_MAX_ENTRIES = 1000`（LRU 淘汰），每个条目存储 `{ data, etag, freshUntil }`；同键并发穿透统一经 `inFlight` Promise Map 做 Single-Flight 合并，消除缓存击穿惊群；
   - **`PORTAL_CACHE_TTL_MS > 0`（生产默认 `30000`）**：`now < freshUntil` 直接零回源命中内存；过期后携带条目保存的 `etag` 发 `If-None-Match` 条件回源，后端返回 HTTP `304` 时直接复用内存 `data` 并续期 `freshUntil`；
   - **`PORTAL_CACHE_TTL_MS === 0`（开发默认与 E2E 验收态）**：跳过免回源窗口，每次经 Single-Flight 携带已有 `etag` 发 `If-None-Match` 条件回源（后端未变更毫秒级返 `304`，一旦发文、改品牌或停用租户立即生效，兼顾零脏读与协议验收）；
   - **严格禁缓存集合**：所有非 `GET` 写请求、任何携带 `?previewToken` 的请求、`/search` 检索端点以及所有业务错误（`131001~131024`/`404`）或网络/`5xx` 异常均**严禁写入缓存**。
2. **12 项公开 `/portal/**` 契约层与全错码 ➔ SSR 状态矩阵（`app/api/`）**：
   - 对照已落地 [`Spec 14A`](./phase6-spec14a-ext-portal-and-admin.md) 一次性完成 12 项公开端点的 TS 契约声明（`/portal/bootstrap`、`/portal/home`、`/portal/pages/:slug`、`/portal/entries`、`/portal/entries/:entryType/:slug`、`/portal/docs/tree`、`/portal/downloads`、`/portal/downloads/:id/url`、`/portal/search`、`/portal/sitemap-data`、`/portal/captcha`、`POST /portal/leads`），遵循 [`contracts.md`](../agents/contracts.md)（雪花主键全 `string`、空集合保底 `[]`、统一解包 `Result<T>` 并将 `Result.code !== 200` 转为强类型 `PortalApiError`）；
   - 全场景 SSR HTTP 状态码、降级页壳与缓存/爬虫响应头锁定如下：

| 场景 / 后端 `Result.code` | SSR HTTP | 渲染页壳与防跨租户泄漏规则 | `Cache-Control` / `Vary` / `X-Robots-Tag` / `Retry-After` |
| :--- | :---: | :--- | :--- |
| 正常公开页（非 `/search`、非预览） | `200` | `Runtime Site Brand` 完整页壳 | `public, s-maxage=60, stale-while-revalidate=300` · `Vary: Host`（`/s/:siteCode/**` 追加 `X-Robots-Tag: noindex, nofollow`） |
| 有效 `?previewToken=ptk_...` | `200` | `Runtime Site Brand` + 顶部预览横幅（令牌仅从 URL 读，严禁存 Cookie/Storage） | `private, no-store` · `X-Robots-Tag: noindex, nofollow` |
| `131001`（站点未绑/不存在）或 `131003`（租户停用/过期/未授套餐） | `404` | **中性静态 `404` 页（严禁渲染租户 `0` 品牌、导航或备案，杜绝跨租户泄漏）** | `private, no-store` · `X-Robots-Tag: noindex, nofollow` |
| `131010` / `131019`（条目/资料缺失）或有效站点下未匹配子路径 | `404` | 套用当前站点 `Runtime Site Brand` 页壳展示 `404` + 回首页入口；`131004`（未启用语种，无 `bootstrap`）落中性 `404` | `private, no-store` · `X-Robots-Tag: noindex, nofollow` |
| `131018`（草稿预览令牌无效/过期/目标不匹配） | `403` | 预览失效引导页（提示返回管理端重新签发 + 一键移除 `previewToken` 访问线上版按钮） | `private, no-store` · `X-Robots-Tag: noindex, nofollow` |
| `131002`（站点维护下线） | `503` | `Static Fallback Brand`「站点维护中」专属页 | `private, no-store` · `Retry-After: 300` · `X-Robots-Tag: noindex, nofollow` |
| `/portal/bootstrap` 返 `code: 404`（`ext-portal` 关闭）或上游超时/`5xx`/断连 | `503` | `Static Fallback Brand` 服务暂不可用兜底页（对齐已签收原型 503 态，附重试按钮） | `private, no-store` · `Retry-After: 60` · `X-Robots-Tag: noindex, nofollow` |

3. **`ext-i18n` 静默弱联动（`app/lib/i18n.ts` & `i18n.server.ts`）**：
   - 仓内内置精简静态 `zh-CN` / `en-US` UI 词典，无后端 `ext-i18n` 时 100% 独立运行；
   - 服务端按平台共享键 `("platform-i18n", locale, "bundle")` 调用 `GET /public/ext/i18n/bundle?lang=<locale>`（复用 `ETag`/`304`），设 `1500ms` 硬超时；若返回 `code: 404`（未开启）或超时/报错，写入 **`60s` 负缓存**并静默回落内置静态词典；合并覆写时**仅接受 `portal.*` 前缀键**，防止误覆写系统后台词条。

### 4.5 `Safe Content Pipeline`、CSP `nonce`、防闪烁动态主题与站点页壳
1. **`Safe Content Pipeline`（`markdown.server.ts` + `<SafeMarkdownView>`）**：
   - 服务端 `compileMarkdownToSafeHast(markdown)` 严格按序执行：
     1. **512KB 容量护栏**：字节数超过 `512 * 1024` 拒绝进入 AST 编译，返回安全纯文本截断告警节点；
     2. **编译与前置清洗**：`unified` ➔ `remark-parse` ➔ `remark-gfm` ➔ `remark-rehype({ allowDangerousHtml: false })` ➔ `rehype-slug` ➔ `rehype-autolink-headings` ➔ **`rehype-sanitize`**（基于 `defaultSchema` 进一步封禁 `script`/`iframe`/`object`/`embed`/`form`/`input`/`svg`/`math`/`style`/`link`/`meta` 与所有事件处理器，URL 协议仅白名单 `http:`/`https:`/`mailto:`/`tel:` 与站内 `/...` 且禁 `//`）；
     3. **TOC 提取与服务端 Shiki 高亮**：从清洗后 HAST 提取 `h2`/`h3`/`h4` 的 `{ id, text, depth }[]` 目录大纲；交由进程级单例懒加载的 `shiki`（CSS Variables 主题映射到 `--solid-portal-code-*`，内置 20 门高频语言：`bash`/`sh`/`shell`/`ts`/`tsx`/`js`/`jsx`/`json`/`yaml`/`yml`/`java`/`sql`/`xml`/`html`/`css`/`dockerfile`/`nginx`/`markdown`/`diff`/`http`，未命中语言静默降级 `plaintext` 绝不抛错）；
     4. **裁剪序列化与摘要缓存**：剥离位置信息与注释节点，输出精简 JSON `SafeHastRoot` + `toc[]`，按 `SHA-256(markdown)` 做上限 `256` 篇的 LRU 缓存复用。
   - 客户端 `<SafeMarkdownView ast={safeHast} />`（纯 React 递归 `React.createElement`，零第三方 Markdown/Shiki 运行时依赖、全仓零 `dangerouslySetInnerHTML`）：
     - 纵深二次校验标签白名单、安全链接协议及 Shiki 内联样式（仅放行值指向 `var(--shiki-[a-z0-9-]+)` 或安全关键字的 `color`/`backgroundColor`/`fontStyle`/`fontWeight`/`textDecoration`）；
     - 外部 `<a>` 自动附加 `target="_blank" rel="noopener noreferrer"`，`<img>` 自动附加 `loading="lazy" decoding="async"`，`<pre>` 外层包轻量化代码块标题与一键复制按钮槽位。
2. **每请求 `cspNonce`、零 SSR Cookie 防闪烁与运行态动态主色**：
   - `server/index.ts` 每请求生成 16 字节 CSPRNG `cspNonce`（Base64），注入 React Router 加载上下文与 `renderToPipeableStream(..., { nonce })`，传递至 `<Scripts nonce={cspNonce} />` 与静态防闪烁 `<script nonce={cspNonce}>`；
   - 生产安全响应头锁定：`X-Content-Type-Options: nosniff`、`X-Frame-Options: SAMEORIGIN`、`Referrer-Policy: strict-origin-when-cross-origin`、`Content-Security-Policy: default-src 'self'; script-src 'self' 'nonce-<cspNonce>'; style-src 'self' 'unsafe-inline'; img-src 'self' data: https:; font-src 'self' data:; connect-src 'self'; frame-ancestors 'self'; base-uri 'self'; object-src 'none'; form-action 'self'`（开发态按需追加 Vite HMR WebSocket 放行）；
   - **零 SSR Cookie 防闪烁**：SSR 输出的 `<meta name="color-scheme">` 仅依据站点 `bootstrap.defaultColorMode`（不读访客 Cookie，保障 CDN `Vary: Host` 公共缓存零污染）；访客通过页壳主题切换器写入 `localStorage`（`${BRAND_CONFIG.storagePrefix}:color-mode`），首绘前由带 `cspNonce` 的极简静态脚本同步更新 `<meta name="color-scheme">` 与 `html[data-theme]` 消除闪烁；
   - **双层品牌与 HSL 主色派生**：`app/config/brand.ts` 持有 `Static Fallback Brand` 单源，`app/styles/tokens.css` 沿用 `--solid-portal-*` 与 `/* === BRAND_PRIMARY_TOKENS_START/END === */` 脱壳换色围栏；服务端 `buildRuntimeBrandStyle(themePrimaryColor)` 二次校验 `#RRGGBB` 并通过确定性 HSL 算法派生浅/深双态主色、悬停、浅底与边框色阶（深色主色自动提亮保障暗底对比度 ≥ 4.5:1），通过 `<html style={runtimeBrandVars}>` 无裸 HTML 注入。
3. **响应式站点页壳（对标已签收原型）**：
   - 交付 `PortalShell`：顶部吸顶 Header（三阶精密基座默认矢量标 / 动态 `logoUrl` + `darkLogoUrl` 切换、两级导航菜单与下拉、语种切换器、浅/深/系统三态主题切换、`@base-ui/react` 无障碍移动抽屉）、顶部草稿预览提示条槽、Footer 双备案合规骨架（ICP 与公网安备占位绑定）、首页底盘联调验证路由（展示实时引导品牌、多语种导航与 `SafeMarkdownView` 示例验证块）以及完整 `404`/`403`/`503` 降级页组件。

### 4.6 单进程非 root Node 22 容器与双工作流 CI / Release
- **`deploy/docker/Dockerfile`（对齐 `ADR-0012`）**：
  - 多阶段构建：Builder 阶段基于 `${BASE_IMAGE_REGISTRY}/library/node:22-alpine` 装 `pnpm@${PNPM_VERSION}` ➔ `pnpm install --frozen-lockfile` ➔ `pnpm run build` ➔ `pnpm deploy --prod /prod` 剥离全部 devDependencies；
  - 运行阶段基于 `${BASE_IMAGE_REGISTRY}/library/node:22-alpine`，建非 root 用户与组 `portal`（UID/GID **`1001`**），设置 `NODE_ENV=production`、`PORT=8080`、`HOSTNAME=0.0.0.0`、`NODE_OPTIONS=--max-old-space-size=256`、`API_UPSTREAM=http://127.0.0.1:28100`，以 `--chown=1001:1001` 拷贝 `/prod` 与 `build/`，切换 `USER 1001`、`EXPOSE 8080`，`HEALTHCHECK` 仅用 Node 原生 `fetch('http://127.0.0.1:8080/healthz')`（零 `curl`/`wget` 依赖），`CMD ["node", "build/server-entry.mjs"]`。
- **子仓 `deploy/compose/{compose.yaml,.env.example}`**：单应用交付边界，映射 `${APP_PORT:-28004}:8080`、`extra_hosts: ["host.docker.internal:host-gateway"]`、`API_UPSTREAM=${API_UPSTREAM:-http://host.docker.internal:28100}`、`PORTAL_TRUST_PROXY=${PORTAL_TRUST_PROXY:-loopback}`、`init: true`。
- **双工作流 `.github/workflows/{ci,release}.yml`**：
  - `ci.yml`：`validate-pr-title` ➔ `detect-changes` ➔ `foundation-lock-guard`（`main` 拦截本地联调依赖）➔ `quality-gate`（Node 22 + pnpm 四合一、`bash -n scripts/*.sh .githooks/*`、生态隔离扫描排除 `scripts/customize`）➔ **`docker-smoke`**（构建镜像 ➔ 启动容器 ➔ 轮询 `http://127.0.0.1:8080/healthz` 断言 `200 ok` 且验证容器内进程 UID 为 `1001`）➔ `all-checks-passed`；
  - `release.yml`：完整 6 阶段（`gate-test` ➔ `build-artifacts` 归档 `pnpm deploy --prod` + `build/` 独立部署包 `ateng-solid-portal-web-<tag>.tar.gz` 与 `checksums.txt` ➔ `publish-release` ➔ `publish-docker` 推 GHCR `linux/amd64,linux/arm64` 且 `provenance: false`/`sbom: false` ➔ `mirror-acr-images` 经 SHA-256 校验 `crane v0.22.1` 按 Digest 同步阿里云 ACR ➔ `deploy-server` 非阻断执行 `${DEPLOY_DIR}/deploy.sh update portal-web`）。

---

## 5. 测试决策 (Testing Decisions)

遵循「**只测外部可观测契约、不测内部实现细节、尽量收敛至最少最高层测试接缝**」原则，复用 `ateng-solid-desktop`（Vitest 5 + `happy-dom` + `@testing-library/react`）与 `ateng-solid-admin-web`（CI 容器验证）既有测试先例，锁定三处最高层接缝（全程零真实后端、零数据库、零公网依赖）：

1. **接缝一（主接缝 · 最高层进程内 HTTP / SSR 闭环）**：在 Vitest Node 环境下直接实例化真实 `createPortalApp()`（真实 Express 5 中间件、`Scoped Portal Proxy`、安全头、React Router SSR 渲染、三维缓存与 API 客户端），仅在最外缘以轻量 `node:http` 回环假上游服务模拟 `${API_UPSTREAM}`：
   - 验证 `/healthz`、`cspNonce` 每请求唯一性与 CSP/安全响应头；
   - 验证 `Scoped Portal Proxy` 白名单放行（`GET`/`HEAD` 三前缀、`POST /portal/leads`）、非法路径/方法拦截、`64KB` 请求体拦截、入站 `X-Portal-Host`/`satoken-admin`/`satoken-app`/`X-Tenant-Id`/`Authorization`/`Cookie` 全量剥离及 `PORTAL_TRUST_PROXY=loopback` 对授信/非授信来源的裁决；
   - 验证 `Site Host Key` `host:` 与 `site:` 严格互斥（已绑域名访问 `/s/other` 绝不发 `X-Portal-Host`）、4 态 `Route Scope` 与 `defaultLocale` 前缀 `301` 归一、未启用语种 `131004` 返回 `404`；
   - 验证三维 LRU 跨租户隔离、并发 Promise Single-Flight 合并、TTL 过期携 `If-None-Match` 复用后端 `304`、`PORTAL_CACHE_TTL_MS=0` 条件回源直穿、写请求/`?previewToken`/错误响应零缓存，以及 `ext-i18n` `1.5s` 超时与 `code: 404` `60s` 负缓存静默回落；
   - 验证全错误码矩阵（正常 `200` + `Vary: Host` + HSL 动态主色注入、预览态 `200` + `private, no-store`、`131001`/`131003` 中性 `404` 零租户 `0` 泄漏、`131010`/`131019` 站点壳 `404`、`131018` `403` 预览失效、`131002` `503` 维护页、`ext-portal` 关闭或上游故障 `503` 静态兜底页）。
2. **接缝二（内容安全管线与页壳浏览器交互接缝）**：在 Vitest `happy-dom` + `@testing-library/react` 环境下测试 `compileMarkdownToSafeHast` + `<SafeMarkdownView>` 端到端 DOM 输出与 React Router `createRoutesStub` 页壳交互：
   - 验证典型 XSS 载荷（`<script>`、`<img onerror>`、`javascript:`/`data:`/`//`、裸 `<svg>`、`<iframe>`）零可执行节点、`512KB` 超限安全降级、20 门语言 Shiki CSS 变量高亮与未知语言降级 `plaintext`、TOC 提取、外链 `rel="noopener noreferrer"` 与图片 `loading="lazy"`；
   - 验证两级导航展开、语种切换保留路径上下文、三态主题切换同步更新 `<meta name="color-scheme">` / `html[data-theme]` / `localStorage`、Base UI 移动抽屉无障碍开合与 `403` 预览失效页一键退出预览交互。
3. **接缝三（静态治理与非 root 容器冒烟接缝）**：
   - 验证四合一门禁（`pnpm typecheck && pnpm lint && pnpm test && pnpm build`）、ESLint 4 条硬禁令违例拦截、`.githooks` 与 `scripts/release.sh --dry-run` 语法；
   - 在 CI `docker-smoke`（及本地可用 Docker 时）验证 `deploy/docker/Dockerfile` 构建产出的镜像启动后 `/healthz` 返回 `200 ok`、运行进程 UID 为 `1001` 且零携带开发依赖。

---

## 6. 明确非目标 (Out of Scope)

1. **不在本期交付 `Spec 14C` 全量门户业务视图与 SEO 资源路由**：不实现 10 类首页结构化区块渲染器、产品/案例/新闻/文档/下载/自定义单页/站内搜索/五层防刷商务留资页、动态 `sitemap.xml`/`robots.txt`/JSON-LD，也不预装业务独占依赖（`motion`、`react-hook-form`、`@hookform/resolvers`、`zod`、`schema-dts`）。
2. **不在本期交付 `Spec 14D` 全工作区编排、E2E 与脱壳 `v1.6` 升级**：不修改 `scripts/solid.sh`、根仓 `deploy/compose/` `profiles: ["portal"]`、根仓 32 档 Playwright `e2e/` 与 `scripts/customize/` `SCHEMA_VERSION = '1.6'` 适配器。
3. **不在本期修改后端扩展或三大上游底座源码**：`Spec 14A` 与 `v1.3.0` 底座已全量满足需求。
4. **永久裁出项严禁引入**：不引入 `ext-ai`、`satoken-portal`、`ext-member` 登录耦合、`ateng-ui`（`@atengk/*`）、`radix-ui`、裸富文本 HTML、跨端共享私有前端包或前端强绑共享 Redis。

---

## 7. 仓内领域词汇表与 `ADR-0001` 草案（随建仓落盘）

### 7.1 拟随建仓沉淀的 `ateng-solid-portal-web/CONTEXT.md`（纯词汇表、零实现细节）

- **站点主机标识 (Site Host Key)**：SSR 入口按严格互斥双态确立的站点归属键——普通域名访问为 `host:<normalizedHost>`、兜底编码路由访问为 `site:<siteCode>`，唯一用于后端站点解析与三维进程缓存隔离。_Avoid_: 公网信任裸 `X-Tenant-Id`、同时混发已绑域名与站点编码导致串站。
- **路由作用域 (Route Scope)**：由可选兜底站点编码前缀与可选次语种前缀组合而成的四态路径上下文（根路径、次语种路径、兜底编码路径、兜底叠加次语种路径），全站站内链接与重定向须统一基于当前作用域生成。_Avoid_: 硬编码绝对根路径忽略多语种或兜底前缀、四套业务路由重复复制。
- **受控同源代理 (Scoped Portal Proxy)**：门户服务端内置的最小权限白名单转发层，仅放行公开只读门户资源与单点留资提交，转发前强制剥离浏览器伪造主机头与鉴权凭据。_Avoid_: 全路径透传管理端或会员端接口、向浏览器暴露内网后端地址。
- **安全内容管线 (Safe Content Pipeline)**：服务端独占执行的规范 Markdown 清洗、目录提取、语法高亮与安全结构化输出链，保障浏览器端零裸 HTML 注入与零重型高亮库下载。_Avoid_: 使用 `dangerouslySetInnerHTML`、开启裸 HTML 透传解析或在浏览器端运行完整语法高亮器。
- **结构化区块 (Portal Section Block)**：隶属 10 类受控白名单的声明式首页内容单元，支持排序、显隐与多语种装配，遇未知类型静默忽略。_Avoid_: 自由坐标低代码画布或内联裸 HTML 片段。
- **静态兜底品牌 vs 运行态站点品牌 (Static Fallback Brand vs Runtime Site Brand)**：前者是随脚手架脱壳单源维护的静态默认名称、色阶与标识，用于后端不可用或站点维护时的降级兜底；后者是运行期按当前站点实时拉取的多租户品牌、导航、备案与派生主色。_Avoid_: 在未知域名或停用租户拦截页错误回落展示平台默认站点品牌。

### 7.2 拟随建仓沉淀的 `ateng-solid-portal-web/docs/adr/0001-unified-express-ssr-runtime-and-safe-hast-pipeline.md`

仅记录三项同时满足“高反转成本 + 缺上下文令人费解 + 存在真实权衡”的子仓级架构决策：
1. **单一 Express 5 入口统一承接开发态与生产态 + 预编译纯 ESM 入口**：放弃“开发态走框架内置开发服务器、生产态另写 Express”的双轨分叉，根治 `/healthz`、`Scoped Portal Proxy` 与安全头漂移，并通过构建期预编译入口确保生产镜像零开发依赖；
2. **`Site Host Key` 互斥双态 + 三维 `ETag`/`304` 双模缓存**：针对后端先查域名后查编码的实证行为，强制 `host:`/`site:` 互斥消除串站盲区；以 `PORTAL_CACHE_TTL_MS` 统一生产 `30s` 抗突发与开发/验收 `0ms` 条件回源零脏读两类场景；
3. **`SafeHastRoot` 序列化 AST 替代 `dangerouslySetInnerHTML`**：针对 React Router v8 无 RSC 跨边界序列化约束，通过服务端输出精简安全 AST 树与客户端纯 `React.createElement` 二次白名单渲染，同时兑现全仓零裸 HTML 注入与零客户端 Shiki WASM 体积。

---

### 7.3 已发布垂直切片工单拓扑（`T1 ~ T5`，父单 `#464`）

- **`T1`（`#465` · `[fullstack]` · 无阻塞可立即开工）**：独立建仓 `ateng-solid-portal-web`（`main`+`dev`、Apache 2.0 社区套件、Node `>=22.22.0`、`28004`、零死依赖清单、零副作用 `release.sh` 与 `commit.sh`），完成根仓 `workspace.sh` 第 7 仓最小挂接与 `sync-rules`（同步登记 `issue-tracker.md` `[portal-web]` 归属前缀）；交付单一 Express 5 薄 Server（`dev` Vite `middlewareMode` + `build` 纯 ESM 预编译入口 + `/healthz` + `/assets/*` 不可变缓存 + 每请求 `cspNonce` 安全头 + `isbot` 流式 SSR）与最小根路由、`--solid-portal-*` 令牌围栏、ESLint 四条硬禁令、对称 `.githooks` 及首批真实 Express 冒烟单测。
- **`T2`（`#466` · `[portal-web]` · `Blocked by #465`，可与 `T3` 并行）**：落地 `PORTAL_TRUST_PROXY=loopback` 与方法 × 路径最小白名单 `Scoped Portal Proxy`（含 `64KB` 请求体上限与入站伪造/鉴权头全量剥离）、`Site Host Key` `host:`/`site:` 严格互斥解析、共享 4 态 `Route Scope` / `portalHref()` / `defaultLocale` `301` 归一与未启用语种 `404`、12 项 `/portal/**` 强类型契约、三维 LRU + Single-Flight + `ETag`/`304` 双模缓存（`30s` / `0ms`）、`ext-i18n` `1.5s` 超时/`60s` 负缓存静默回落，及接缝一进程内真实 Express 对接回环假上游全链路验收。
- **`T3`（`#467` · `[portal-web]` · `Blocked by #465`，可与 `T2` 并行）**：落地服务端 `Safe Content Pipeline`（`512KB` 护栏 + `rehype-sanitize` 严格白名单 + TOC 提取 + 进程单例 20 语言 CSS 变量 Shiki + `SHA-256` 256 篇 LRU ➔ `SafeHastRoot`）与客户端 `<SafeMarkdownView>` 纯 `React.createElement` 递归组件（标签/协议/`--shiki-*` 样式二次校验、外链安全属性、图片懒加载、代码复制槽位），全仓零 `dangerouslySetInnerHTML`，配套接缝二全量 XSS/协议/超限/未知语言离线 DOM 验收。
- **`T4`（`#468` · `[portal-web]` · `Blocked by #466, #467`）**：落地不破 CDN 公共缓存的防闪烁三态主题（零 SSR Cookie + `cspNonce` 首绘前脚本）、HSL 运行态动态主色派生（暗底对比度 ≥ 4.5:1）、完整响应式站点页壳（Header 两级导航/语种与三态主题切换/Base UI 移动抽屉/预览提示条槽/双备案 Footer）、整合实时引导与 `<SafeMarkdownView>` 的底盘首页联调视图、全错码 `404`（中性零泄漏 vs 站点壳）/`403`（预览失效一键退出）/`503`（维护态 vs 静态兜底页）降级矩阵，补齐接缝一错误矩阵与接缝二 `createRoutesStub` 交互测试。
- **`T5`（`#469` · `[portal-web]` · `Blocked by #468`）**：落地 `ADR-0012` 非 root（UID `1001`）Node 22 多阶段 `Dockerfile`（`pnpm deploy --prod` 零 devDep + Node 原生 `fetch` `/healthz`）与子仓 `deploy/compose/`（`28004:8080`）、`ci.yml`（四合一 + `docker-smoke` 验 `/healthz` 与 UID `1001`）与 6 阶段 `release.yml`（独立部署包、GHCR 双架构、`crane v0.22.1` 同步 ACR、非阻断更新钩子），沉淀子仓 `CONTEXT.md`（6 词）、`ADR-0001`（3 项决策）、`README.md`/`AGENTS.md`/`llms.txt` 并完成接缝三全量收口验真。

> **验证门禁纪律**：遵循工作区验证时机规定，日常增量编码仅运行受影响模块最小验证，全部工单收口准备推送前统一执行全量验证门禁。
