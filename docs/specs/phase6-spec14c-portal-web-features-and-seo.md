# 第六阶段详细实施规格 — Spec 14C：`ateng-solid-portal-web` 全量门户业务闭环、零反射真 SEO 与双端联调纠偏

> **文档状态**：`规格定稿，已拆单就绪`（追踪规格单：[`atengk/ateng-solid#470`](https://github.com/atengk/ateng-solid/issues/470)，垂直切片子工单 `T1 ~ T6`：`#471 ~ #476`，全部标注 `ready-for-agent`；依据 [`AGENTS.md`](../../AGENTS.md) 重型任务门禁，由 [`第六阶段架构总蓝图`](./phase6-portal-blueprint.md) 与 [`ADR-0016`](../adr/0016-enterprise-portal-react-ssr-and-cms-architecture.md) 向下展开；前置 [`Spec 14A`](./phase6-spec14a-ext-portal-and-admin.md) 后端单一扩展 12 项公开契约与 [`Spec 14B`](./phase6-spec14b-portal-web-repo-and-ssr-chassis.md) 门户 SSR 安全底盘均已闭环，上游三大底座 `ateng-boot 1.3.0` / `ateng-cloud 1.3.0` / `ateng-ui 1.3.0` 零改造阻塞）。
>
> **上游蓝图、ADR 与子仓领域真源**：
> - [第六阶段企业官网与内容门户架构总蓝图](./phase6-portal-blueprint.md)
> - [根仓 `ADR-0016`（企业官网门户 React SSR 选型、废止 `satoken-portal` 与单扩展协同决策）](../adr/0016-enterprise-portal-react-ssr-and-cms-architecture.md) · [后端 `ADR-0032`（`ext-portal` 多租户实时双门控、12 表双层多语模型、流式上传分流与五层留资防刷决策）](../../ateng-solid-server/docs/adr/0032-ext-portal-multi-tenant-cms-and-anti-spam-architecture.md)
> - [第六阶段 `Spec 14A`：后端单一扩展 `ateng-solid-ext-portal` 与双轨管理端治理面](./phase6-spec14a-ext-portal-and-admin.md) · [第六阶段 `Spec 14B`：`ateng-solid-portal-web` 独立建仓与 SSR 安全底盘](./phase6-spec14b-portal-web-repo-and-ssr-chassis.md)
> - [门户子仓 `CONTEXT.md`（7 项核心领域术语）](../../ateng-solid-portal-web/CONTEXT.md) · [门户子仓 `ADR-0001`（统一 Express 5 入口、互斥缓存与 SafeHast 管线）](../../ateng-solid-portal-web/docs/adr/0001-unified-express-ssr-runtime-and-safe-hast-pipeline.md) · [门户子仓 `ADR-0002`（零反射 SEO 收敛矩阵、代理直连交互流与新闻/公告双类型路由探测）](../../ateng-solid-portal-web/docs/adr/0002-seo-zero-reflection-proxy-interactions-and-dual-news-routing.md)
> - [第六阶段门户高保真交互原型套件](../prototypes/phase6-portal/README.md) · [跨端通信协议与数据契约规范](../agents/contracts.md) · [编码规范与架构拆解准则](../agents/coding-standards.md) · [文档 1:1 保真与模块规范](../agents/documentation-specification.md)

---

## 1. 问题陈述 (Problem Statement)

在后端单一可插拔扩展 `ateng-solid-ext-portal` 与门户独立仓库 `ateng-solid-portal-web` 的 React Router v8 SSR 安全底盘先后闭环后，对外企业官网与多租户内容门户仍未形成可供外部访客、潜在客户、搜索引擎与双轨管理端运营者直接使用的完整业务闭环，主要存在五项明确缺口：

1. **缺少对外完整的官网首页与全业务内容浏览闭环**：门户当前仅具备首页联调验证视图与页壳骨架，尚未落地 10 类受控结构化区块（`Portal Section Block`）、产品与解决方案、客户案例、新闻资讯与企业公告、三栏帮助文档中心、公开资料下载中心、跨 5 类内容站内全文检索以及品牌自定义单页，且新开箱站点在导航未配置时顶栏缺少直达各核心栏目的默认入口。
2. **缺少零反射真 SEO、结构化数据与动态站点地图/爬虫协议闭环**：对外动态 CMS 官网尚缺统一的路由级元数据生成体系（标题后缀、Open Graph、Twitter Card、基于权威公网基址（`Canonical Public Origin`）的规范链接与多语种 `hreflang`/`x-default`、分路由转义 JSON-LD），以及动态 `/sitemap.xml` 与 `/robots.txt` 资源路由，无法安全稳定承接搜索引擎收录与多域名防重复权重保护。
3. **缺少匿名访客转化与大文件安全下载闭环**：访客尚无法在门户发起商务咨询/试用留资（含 URL 意向产品预填、手机或邮箱至少一项必填与国际号码兼容、客户端按需懒拉场景隔离验证码、隐藏蜜罐、双形态 `429` 与防重错码处置及雪花流水号回执）；同时既有 `Scoped Portal Proxy` 采用整包缓冲转发响应，在生产容器 `256MB` 堆内存预算下存在多人并发下载 `50MB` 本地存储公开资料引发 OOM 的隐患。
4. **存在底盘与特殊路由边界缺口**：新闻资讯（`NEWS`）与企业公告（`NOTICE`）共享洁净路径时在草稿预览态易被后端存在性防探测逻辑误判为 `403`；帮助文档根路径尚缺首篇跳转与维护态预览容错；页壳样式表缺部分语义色映射，且携带 `previewToken` 触发默认语种归一重定向时存在被误缓存为公共 `301` 的风险。
5. **双轨管理端中 VBen 端存在真联调级契约漂移**：自研管理端已与后端 1:1 对齐，但 VBen 管理端的门户辅助常量（权限码、错误码）及首页区块/内容编辑抽屉存在字段名、关联键名与后端强校验契约不一致的问题，直接阻断双轨管理端与门户端的端到端联调验收。

---

## 2. 整体方案 (Solution)

严守零改动后端 12 项公开契约、零改动上游三大底座、全仓零 `dangerouslySetInnerHTML`、零 `@atengk/*` / `radix-ui` 与跨端零私有前端共享包红线，在 `ateng-solid-portal-web` 一次性交付全量业务页面、零反射真 SEO、流式代理与页壳加固，并在 `ateng-solid-admin-web-vben` 同步完成门户运营模块契约纠偏，形成五块协同闭环：

1. **底盘安全加固、动效与页壳开箱升级**：
   - 将 `Scoped Portal Proxy` 响应转发升级为 Node 原生流式管道透传（零整包堆缓冲，并对本地存储下载流放宽至 `60s` 超时），彻底消除 `50MB` 公开资料并发下载内存风险；
   - 补齐样式语义色令牌映射；当请求携带 `previewToken` 触发默认语种前缀归一重定向时改返 `302` + `Cache-Control: private, no-store` 防止预览令牌进入公共缓存；
   - 按分期约定增装克制动效、表单校验与结构化 SEO 类型依赖，根壳统一包裹用户减动效配置、严格精简动效加载器与全局轻提示容器，严守首屏 Hero 零 `opacity: 0`；
   - 升级站点页壳（`PortalShell`）：桌面顶栏与移动抽屉补齐站内搜索图标与受 `leadEnabled` 门控的预约演示按钮；当运行态站点未配置页头/页脚导航时自动回退精简内置标准导航，一旦后台配置任意导航项即 100% 切换为后台导航树。
2. **10 类受控首页区块与全量业务路由闭环（统一挂接 4 态 `Route Scope`）**：
   - 在共享子路由清单一次性登记全量业务路由，自动覆盖 `/`、`/:locale/**`、`/s/:siteCode/**`、`/s/:siteCode/:locale/**` 四态作用域；
   - 完整交付 10 类受控结构化区块渲染器（未知 `blockType` 静默忽略，支持 `hero` 有图双栏/无图居中且禁硬编码框架示意图、可选公告胶囊、`features` 静态线性图标白名单、`logo_wall` 纯铭牌与图片混排、`faq` 原生 `<details>` 与「全部展开/收起」双向同步）；
   - 1:1 对齐已签收原型交付产品方案、客户案例、新闻公告、帮助文档、公开下载、站内检索、商务留资与品牌自定义单页 8 大业务域：列表页以零改后端方案并行复用三维缓存拉取无筛选快照构建稳定分类胶囊；`/news/:slug` 合并承载 `NEWS` 与 `NOTICE` 并处理草稿预览态安全回探；`/docs` 自动 `302` 跳转首篇（空树呈空态）并在预览态对目录树接口容错降级；`/search` 与 `/contact` 强制输出 `private, no-store`（搜索页附 `noindex, nofollow`）。
3. **浏览器同源代理直连交互流（留资五层防刷与局部计数下载）**：
   - 封装轻量浏览器同源客户端直调 `Scoped Portal Proxy`（在 `/s/:siteCode/**` 作用域自动附 `X-Portal-Site-Code` 守住 `Site Host Key` 互斥不变量），不经 React Router 路由 `action` 二次中转；
   - 商务留资页严格对齐后端真源（手机与邮箱至少填一项、兼容国际 E.164 号码、4 类咨询类型、URL 参数预填、语义隐藏蜜罐、客户端按需懒拉与点击刷新验证码、双形态 `429 Retry-After` 与 `40003`/`131012`/`131013`/`131015` 精确反馈及雪花流水号回执）；
   - 资料下载与产品关联资料点击后同页签链触发真实下载并局部刷新最新 `downloadCount`。
4. **权威公网基址零反射真 SEO、JSON-LD 与动态站点地图/爬虫协议**：
   - 统一通过纯同构 SEO 生成器与 React Router 原生 `meta()` 输出全站 `<title>`、`description`/`keywords`、Open Graph / Twitter Card、基于权威公网基址（`Canonical Public Origin`）的 Canonical 与 `hreflang`/`x-default`，以及框架原生自动转义 `<` ➔ `\u003c` 的分路由 `script:ld+json`；
   - 在顶层优先注册 `/sitemap.xml` 与 `/robots.txt` 资源路由，执行严格的零反射收敛矩阵（有权威主域且匹配时开放收录并输出 7 个静态入口与精确多语种已发布条目；未绑主域或副域名默认输出 `Disallow: /` 防止分散主域名权重）。
5. **双轨管理端 VBen 门户模块契约纠偏与本地实启联调收口**：
   - 完整校齐 VBen 端门户模块的权限码（对齐 `70000~70605` 种子）、错误码（对齐 `131001~131024`）以及区块/内容抽屉提交与回显字段，使双轨管理端与后端、门户端达成 1:1 真实可用联调闭环。

---

## 3. 用户故事 (User Stories)

### 3.1 外部访客（首页与内容浏览）
1. 作为访问企业官网首页的外部访客，我希望首屏 Hero 零延迟静态直出（无 `opacity: 0` 隐身阻塞），并在后台配置了主图时看到双栏高优加载画面、未配置主图时看到克制居中的网格排版，以便获得极速稳定的首次浏览体验。
2. 作为访问官网首页的外部访客，我希望按后台配置顺序浏览 10 类受控结构化区块（首屏主视觉、量化指标带、核心能力网格、产品橱窗、案例橱窗、客户 Logo 墙、客户证言、新闻公告精选、常见问题手风琴与行动转化横幅），且即使后台未来扩展了未识别区块类型也不会导致页面崩溃。
3. 作为浏览首页常见问题的访客，我希望通过原生无障碍手风琴展开或收起单条问答，并能一键「全部展开 / 全部收起」，以便快速查阅高频疑问。
4. 作为访问刚开箱初始化、尚未手工配置导航树站点的访客，我希望顶栏与页脚自动提供直达产品、案例、新闻、文档、下载与联系页面的标准入口，而不是只能停留在首页。
5. 作为浏览产品与解决方案列表的访客，我希望按分类胶囊筛选产品且在选中某一分类后其余分类胶囊保持稳定不消失，并支持分页翻阅与筛选空态一键重置，以便高效对比不同方案。
6. 作为查看产品详情页的访客，我希望一屏内看到本地化规格参数表、安全渲染的图文与代码高亮正文、关联客户案例、关联公开资料即时下载入口，并可点击「咨询此方案」携带当前产品标识跳转留资页自动预填，以便完成从认知到询盘的无缝转化。
7. 作为浏览客户案例列表与详情的访客，我希望按分类/行业筛选标杆案例，在卡片上先浏览核心量化成效，进入详情后看到客户名称、所属行业、顶部量化成果大卡、挑战与方案正文以及关联采用产品回链，以便评估方案真实价值。
8. 作为浏览新闻与公告频道的访客，我希望一键在「全部」「新闻资讯」「企业公告」之间切换，并叠加分类与关键词筛选，在卡片上清晰辨识新闻/公告徽章、置顶标记、发布日期与标签，以便迅速获取企业动态。
9. 作为通过统一链接访问新闻或企业公告详情页的访客，我希望无论文章属于新闻资讯还是企业公告都能通过洁净的 `/news/:slug` 地址直达全文、查看来源/作者/阅读数及上下篇延伸阅读，以便顺畅阅读与分享。
10. 作为访问帮助文档中心的开发者，我希望访问 `/docs` 时自动跳转至首篇文档直接进入三栏阅读器（左多级目录树含未分类文档分组、中安全正文与可复制双态代码块及上下篇、右粘性本页目录 TOC），在小屏设备则通过无障碍抽屉切换文档目录，以便高效查阅技术手册。
11. 作为访问空白帮助文档中心的访客，我希望看到清晰的空态引导与前往下载中心或首页的出口，而不是遭遇报错页。
12. 作为访问公开资料下载中心的访客，我希望按分类或关键词检索白皮书与技术手册，查看文件格式、大小、版本标签与等宽下载次数，点击下载后在当前页安全触发文件下载并立即看到最新下载计数与轻提示，同时多人并发下载大体积本地文件也不会拖垮服务。
13. 作为使用站内全文检索的访客，我希望从顶栏搜索入口进入 `/search` 跨产品、案例、新闻、公告、文档 5 类内容检索，按类型标签页收敛结果、在纯文本摘录中看到安全高亮的命中关键词，并在无结果时一键重置查询。
14. 作为阅读关于我们或隐私政策等品牌自定义单页的访客，我希望通过 `/pages/:slug` 获得清爽易读的单栏排版与目录锚点，以便了解企业背景与合规条款。

### 3.2 商务咨询潜在客户（留资与防刷）
15. 作为从产品详情页或广告落地页点击咨询的潜在客户，我希望留资页自动预填意向产品、咨询类型、来源页面、当前语种与 UTM 追踪参数，以便减少重复输入。
16. 作为国内或海外双语潜在客户，我希望只需填写姓名、企业名以及手机号或企业邮箱中的至少一项（且手机号支持国内号码与国际 E.164 格式）即可提交咨询，并在失焦时获得温和及时的无障碍校验反馈与错项自动聚焦。
17. 作为提交留资表单的潜在客户，我希望图形验证码在页面交互时按需加载并支持点击图片或按钮即时刷新；若验证码输错收到清晰提示并自动换图重填，若触发频控或防重提交看到可读的重试倒计时或冷却提示，提交成功后获得包含雪花流水号与提交时间的正式回执卡。
18. 作为访问已关闭留资功能站点的访客，我希望在 `/contact` 看到清晰的「当前暂未开放线上留资」状态说明与企业直连联系方式，而非提交后才报错。

### 3.3 搜索引擎爬虫与社交卡片抓取器（真 SEO 与多租户合规）
19. 作为搜索引擎爬虫或社媒卡片抓取器，我希望无需执行客户端脚本即可从任意公开路由首屏 HTML 获取完整语义正文、精准 `<title>`、`description`、Open Graph / Twitter Card 与有效转义后的 JSON-LD 结构化数据，以便准确索引与呈现分享卡片。
20. 作为抓取多语种企业官网的搜索引擎爬虫，我希望在绑定权威主域名的正式站上获取指向权威公网基址的 `<link rel="canonical">`、仅覆盖实际存在译文语种的 `<link rel="alternate" hreflang>` 与 `x-default`，以及包含静态业务入口与全部已发布多语种条目的 `/sitemap.xml`。
21. 作为抓取未绑定正式主域名站点、副域名或 `/s/:siteCode/**` 兜底地址的搜索引擎爬虫，我希望 `/robots.txt` 默认返回禁止抓取指令且页面不输出编造的回环或反射主机 Canonical，从而避免分散主域名 SEO 权重或发生主机头投毒。
22. 作为抓取 `/search` 检索页、`/contact` 留资页或携带 `?previewToken` 预览链接的爬虫或缓存代理，我希望响应强制携带 `Cache-Control: private, no-store`（搜索页与预览页及兜底路径附 `X-Robots-Tag: noindex, nofollow`），确保不被公共 CDN 缓存或索引。

### 3.4 官网运营管理员与双轨管理端用户
23. 作为在后台生成草稿预览链接并访问门户的运营人员，我希望无论是首页草稿、普通文章、产品、案例、单页、企业公告还是帮助文档草稿，直接粘贴后台生成的建议预览路径（即使包含默认语种前缀或站点正处于维护下线态）都能平滑进入带顶部提示条的预览模式，且预览重定向绝不进入公共缓存。
24. 作为使用 VBen 管理端治理门户的普通运营角色（非超级管理员），我希望拥有对应 `70000~70605` 细粒度权限后能正常看到并操作所有门户功能按钮，编辑保存 10 类首页区块（含 CTA 按钮与橱窗配置）与 6 类内容条目（含关联产品/案例/下载及本地化规格/指标）时完全符合后端校验规则并可一键直达门户预览验证。

### 3.5 平台安全与研发维护者
25. 作为安全与工程维护者，我希望全站新增的所有区块、业务页面、高亮摘录与 JSON-LD 渲染继续 100% 坚守全仓零 `dangerouslySetInnerHTML`、零 `@atengk/*`、零 `radix-ui` 与零客户端导入服务端模块四条静态禁令，且所有动效组件强制经严格精简加载器按需加载以守住首屏性能预算。

---

## 4. 实施决策 (Implementation Decisions)

### 4.1 底盘安全加固、依赖增量与页壳升级
1. **`Scoped Portal Proxy` 流式透传加固**：
   - 将受控同源代理响应转发由整包内存缓冲升级为基于 Web Stream ➔ Node Readable 的零缓冲流式管道透传（妥善处理客户端中断销毁与异常收敛），并对 `/storage/local/download` 单独配置 `60s` 流式超时，保障 `256MB` 堆上限容器可平稳并发转发 `50MB` 公开资料。
2. **预览重定向与语义令牌修补**：
   - 当共享路由作用域布局命中站点默认语种前缀规范化重定向且查询串携带 `previewToken` 时，返回 `302` + `Cache-Control: private, no-store`（无 `previewToken` 仍保持 `301` + `Vary: Host`），彻底杜绝预览令牌被 CDN 缓存；
   - 补齐样式主题映射中缺失的悬停与语义状态色变量（`hover`、`success`/`success-soft`、`warning`/`warning-soft`、`danger`/`danger-soft`），确保预览提示条、徽章、表单校验与回执卡片色彩在浅深双态下均准确生效。
3. **分期依赖与克制动效约束**：
   - 按 `Spec 14B` 分期边界增装 `motion`、`react-hook-form`、`@hookform/resolvers`、`zod`（v4）与 `schema-dts`（仅开发/类型期，零运行时体积）；
   - 在根布局客户端挂载 `<MotionConfig reducedMotion="user">`、`<LazyMotion features={domAnimation} strict>` 与 `sonner` `<Toaster />`；全站严禁引入全量 `motion.*`，仅允许在非首屏克制入场、抽屉或回执反馈使用 `m.*`，首屏 Hero 严禁设置 `initial={{ opacity: 0 }}`。
4. **`PortalShell` 页壳业务化与开箱导航回退**：
   - 桌面顶栏右侧工具区与移动抽屉统一补齐「站内搜索」入口图标（跳转当前作用域 `/search`）及受 `bootstrap.leadEnabled` 门控的「预约演示 / 联系咨询」主按钮（跳转当前作用域 `/contact`）；
   - 当 `bootstrap.headerNavs` 为空数组时，自动渲染由内置双语词典与 `ext-i18n` 驱动的精简标准导航（首页、产品与方案、客户案例、新闻与公告、帮助文档、资料下载），全部经 `portalHref()` 生成作用域感知链接；一旦后台配置了任意页头导航项，立即 100% 切换为后台树；
   - 当 `bootstrap.footerNavs` 为空数组时，页脚仅回退展示确定存在的上述业务根路由链接组（不硬链尚未在数据库创建的 `/pages/*` 单页以免产生死链），后台配置任意页脚导航后立即切换为后台树。

### 4.2 10 类受控结构化区块（`Portal Section Block`）渲染契约
- 首页路由 `loader` 经既有的三维缓存客户端调用 `GET /portal/home` 渲染全部返回区块，按 `sort` 顺序呈现，遇到不在 10 类白名单内的 `blockType` 静默忽略不报错；首页零区块时渲染简洁的运行态站点欢迎引导卡。
- 10 类区块严格遵循后端强校验契约与自研管理端结构，并对合理的可选扩展字段保持宽容读取（所有 URL 与图片链接在渲染前均过安全协议校验，外链自动附加 `target="_blank" rel="noopener noreferrer"`）：
  1. `hero`：静态直出零 `opacity: 0`；可选顶部 `content.announcement`（`{ badge?, text, href? }`）胶囊条；主/副标题、主/次 CTA；有 `config.backgroundImageUrl` 时走双栏布局（主图 `loading="eager"` + `fetchPriority="high"` 保 LCP），无配图时走克制居中单栏网格底纹排版，**严禁硬编码任何 `ateng-solid` 专属架构示意图或框架文案**；
  2. `stats`：按 `config.columns`（钳位 `2~6`，默认 `4`/`3` 响应式）渲染等宽数字（`tabular-nums`）指标带，展示 `value` + 可选 `suffix`、`label` 与可选 `description`；
  3. `features`：按 `config.columns` 渲染能力网格，将 `icon` 映射至受控静态线性图标白名单（兼容 `lucide:` 前缀，未命中或缺失回退默认线性图标，严禁全量动态导入破坏 Tree-shaking），可选卡片跳转 `href`；
  4. `products_showcase` / `cases_showcase` / `news_showcase`：直接消费后端内嵌的 `embeddedItems`（零二次瀑布流请求），区块头附可选 `content.moreCta`（缺省回退至对应频道根路由），卡片视觉分别复用产品、案例与新闻公告通道卡片组件；
  5. `logo_wall`：支持含 `logoUrl` 的单色克制图片格与仅填 `name` 的纯排版铭牌格混排，带 `url` 时安全校验后支持外链点击，在 `prefers-reduced-motion` 下保持完全静止；
  6. `testimonials`：3 列引用卡片，展示 `quote`、`author` 及可选 `role` / `company`；
  7. `faq`：基于原生语义 `<details>/<summary>` 实现（首条默认展开），区块头提供「全部展开 / 全部收起」切换按钮并与各项原生 `toggle` 状态双向同步；同时由首页 `meta()` 自动为可见 FAQ 项生成 `FAQPage` JSON-LD；
  8. `cta_banner`：高对比深岩背景横幅卡片（可选背景图叠层），展示主/副标题与 `primaryCta` / 可选 `secondaryCta`。

### 4.3 4 态共享业务路由、零改后端分类聚合与容错边界
在共享子路由构建清单中一次性登记以下业务路由，自动映射到 4 种 `Route Scope`（`/`、`/:locale/**`、`/s/:siteCode/**`、`/s/:siteCode/:locale/**`）：

| 内层路由 | 后端消费端点 | 核心交互、缓存与容错边界 |
| :--- | :--- | :--- |
| `/`（首页） | `GET /portal/home` | 10 类区块编排 + `HOME` 草稿预览支持；正常公开缓存 |
| `/products` | `GET /portal/entries(PRODUCT)` | 分类胶囊（并行 `size=50` 无筛选读请求，命中三维缓存 + `ETag`/`304` 去重提取，选中某分类时不丢失其他分类按钮）+ 关键词筛选 + 分页 + 可操作空态重置 |
| `/products/:slug` | `GET /portal/entries/PRODUCT/:slug` | 规格参数表（读取 `extraI18n.specs`，兼容 `label ?? name ?? key`）+ 安全 Markdown + 关联案例卡 + 关联资料即时下载 + 「咨询此方案」带 `?product=:slug` 跳转 `/contact` + 上下篇；支持 `ENTRY` 预览 |
| `/cases` | `GET /portal/entries(CASE)` | 分类/行业胶囊（同上缓存聚合）+ 分页 + 卡片展示行业/客户名与前 2 项量化指标 |
| `/cases/:slug` | `GET /portal/entries/CASE/:slug` | 客户名（兼容 `extraI18n.clientName ?? companyName`）、所属行业、顶部量化成效大卡（`extraI18n.metrics`）+ 安全 Markdown + 关联产品方案回链 + 上下篇；支持 `ENTRY` 预览 |
| `/news` | `GET /portal/entries(NEWS,NOTICE \| NEWS \| NOTICE)` | 类型切换（全部 / 新闻资讯 / 企业公告）+ 分类胶囊（缓存聚合）+ 关键词筛选 + 分页 + 徽章与置顶标识 + 可操作空态重置 |
| `/news/:slug` | `GET /portal/entries/{NEWS\|NOTICE}/:slug` | 洁净统一规范路径；支持 `?type=NOTICE` 优先提示，默认先查 `NEWS`，遇 `131010` 或**携带 `previewToken` 预览态下遇 `131018`** 时自动回探 `NOTICE`，两次均失败再抛出站点壳 `404` 或预览失效 `403`（详见子仓 [`ADR-0002`](../../ateng-solid-portal-web/docs/adr/0002-seo-zero-reflection-proxy-interactions-and-dual-news-routing.md)）；展示来源/作者/发布日期/阅读数/标签 + 安全 Markdown + 上下篇 |
| `/docs` | `GET /portal/docs/tree` | 命中非空文档树时在当前 `Route Scope` 下 `302` 跳转至首篇文档（深度优先遍历首篇）；空树时呈现友好空态引导页与下载中心入口 |
| `/docs/:slug` | `GET /portal/docs/tree` + `GET /portal/entries/DOC/:slug` | 三栏阅读器（左多级目录树兼容后端合成 `general` 未分类节点 + 移动端 Base UI 抽屉 + 下载中心引流卡；中安全 Markdown + 代码复制 + 上下篇；右粘性 TOC 锚点与当前节高亮）；携带 `previewToken` 时捕获 `getDocTree()` 异常降级为空树（保障站点维护态预览草稿文档不白屏） |
| `/downloads` | `GET /portal/downloads` + 客户端 `GET /portal/downloads/:id/url` | 分类胶囊（并行 `size=50` 缓存提取）+ 关键词筛选 + 分页；卡片展示扩展名/体积/版本/`tabular-nums` 下载数；点击下载走同源代理签链并在当前页安全触发下载，即时局部刷新最新 `downloadCount` 与轻提示 |
| `/search` | `GET /portal/search` | 5 类聚合检索（全部 / `PRODUCT` / `CASE` / `NEWS` / `NOTICE` / `DOC`），查询参数 `?q=` / `?type=` / `?page=`；纯文本 `snippet` 使用纯 React 安全切片高亮命中词（零 `dangerouslySetInnerHTML`）；支持空词引导态与零命中重置态；路由 `headers()` 强制 `Cache-Control: private, no-store` + `X-Robots-Tag: noindex, nofollow` |
| `/contact` | 客户端 `GET /portal/captcha` + `POST /portal/leads`（列表选品可选复用 `entries(PRODUCT)`） | 路由 `headers()` 强制 `Cache-Control: private, no-store`；支持 `leadEnabled=false` 友好关闭提示态；详见第 4.4 节 |
| `/pages/:slug` | `GET /portal/pages/:slug` | 单栏品牌单页（安全 Markdown + 可选页内 TOC 锚点），支持 `ENTRY` 草稿预览 |

- **内容详情与列表错误归一化**：任意子路由捕获业务错码 `131010`/`131019` 时抛出站点壳 `404`（保留当前站点 `Runtime Site Brand` 页壳 + `private, no-store` + `noindex`），捕获 `131018` 时抛出 `403` 预览失效页（保留一键移除 `previewToken` 直达正式版能力）。

### 4.4 商务留资与资料下载的浏览器同源代理交互流
- **轻量浏览器同源客户端**：统一通过 `Scoped Portal Proxy` 调用 `/portal/captcha`、`POST /portal/leads` 与 `/portal/downloads/:id/url`，自动解包后端统一 `Result<T>`，并在当前路由处于 `/s/:siteCode/**` 时显式携带 `X-Portal-Site-Code` 请求头（遵循 `Site Host Key` 互斥规则，不伪造 `X-Portal-Host`）。
- **商务留资页（`/contact`）校验与防刷闭环（严格对齐后端真源）**：
  - **上下文自动预填**：读取 `?product=` 预填意向产品、`?type=`（白名单 `DEMO`/`LICENSE`/`CUSTOM`/`OTHER`）预填咨询类型、`utm_source`/`utm_medium`/`utm_campaign` 自动带入，并自动填充 `sourcePage` 与 `sourceLocale`；
  - **Zod v4 同构校验**：`contactName`（必填 `<=64`）、`companyName`（必填 `<=128`）、`phone`（可选 `<=32`，非空匹配 `^\+?[0-9][0-9\-]{5,18}[0-9]$`）与 `email`（可选 `<=128`，非空严校邮箱）**至少填写一项**、`requirement`（可选 `<=2000`）；启用 `leadCaptchaEnabled` 时 `captchaCode` 必填；
  - **无障碍与防重体验**：持续可见 `<label>`、提示置顶、失焦后延迟展示错误（`:user-invalid` + `aria-invalid` + `aria-describedby` + `aria-live` 实时播报 + 校验失败自动聚焦首个错项）；语义隐藏蜜罐字段 `websiteTrap`（`tabIndex={-1}`、`aria-hidden="true"`、`autoComplete="off"`）；提交中锁定提交按钮；
  - **验证码客户端懒拉与刷新**：仅在浏览器挂载且 `leadEnabled && leadCaptchaEnabled` 时按需请求 `GET /portal/captcha`（不在 SSR 阶段预拉，防止爬虫空耗限流与 Redis）；后端 `imageBase64` 已含 `data:image/...;base64,` Data URI 前缀，客户端直接做安全前缀校验渲染，禁止重复拼接；支持点击图片或刷新按钮换图；
  - **全量错码与双形态限流处置**：
    - `131012`（验证码错/过期）：清空验证码输入、自动刷新图形验证码并提示重填；
    - `131013`（留资已关闭）：切换至关闭态提示；
    - `131014`（联系方式校验失败）：高亮手机/邮箱提示；
    - `131015`（同联系方式小时级频控）与 **双形态 `429`（应用层 HTTP `200` + `Result.code=429` + `Retry-After` 以及 Cloud 网关 HTTP `429`）**：解析 `Retry-After` 展示可读冷却提示与倒计时；
    - `40003`（`@Idempotent` 10 秒防重提交）：提示「提交正在处理中，请稍候片刻」；
    - HTTP `413`（超 `64KB` 请求体上限）：提示精简需求说明；
  - **提交成功回执**：切换至成功回执卡片，清晰展示雪花流水号（`leadId`）、提交时间、站点标识以及「继续提交新咨询」「返回首页」操作。

### 4.5 权威公网基址（`Canonical Public Origin`）零反射真 SEO 与 Resource Routes
1. **权威公网基址推导（严禁反射入站 `Host` / `X-Forwarded-Host`）**：
   - 唯一按 `bootstrap.primaryDomain`（格式化为 `https://<primaryDomain>`）➔ 运行期配置 `PORTAL_PUBLIC_ORIGIN` 推导；两者均空则为 `null`。
2. **统一 SEO 元数据与 JSON-LD 生成器**：
   - 所有业务路由通过 React Router 原生 `meta()` 统一输出：
     - `<title>`：`{seoTitle || pageTitle} - {seoTitleSuffix || siteName}`（首页采用 `{siteName} - {seoTitleSuffix || siteTagline}`）；
     - `<meta name="description">`、可选 `<meta name="keywords">`、`og:title`/`og:description`/`og:type`/`og:url`/`og:image`/`og:locale`/`og:site_name`、`twitter:card`；
     - 具备权威公网基址且非 `/s/:siteCode/**`、非 `/search` 时输出 `<link rel="canonical">` 与全量有效语种 `<link rel="alternate" hrefLang>` + `x-default`（默认语种无前缀，次语种带前缀）；缺失权威基址时省略绝对规范链；
     - `/search`、`/s/:siteCode/**` 与草稿预览态输出 `<meta name="robots" content="noindex, nofollow">`；
     - **分路由 JSON-LD（经 `schema-dts` 强类型构造，通过 React Router 原生 `script:ld+json` 自动转义 `<`/`>`/`&`/`\u2028`/`\u2029`，全仓零 `dangerouslySetInnerHTML`）**：
       - 首页：`Organization` + `WebSite`（含指向当前语种 `/search?q={search_term_string}` 的 `SearchAction`），若存在启用且非空的 `faq` 区块再自动追加 `FAQPage`；
       - 产品详情：`SoftwareApplication` + `BreadcrumbList`；
       - 案例详情：`Article` + `BreadcrumbList`；
       - 新闻/公告详情：`NewsArticle` + `BreadcrumbList`；
       - 帮助文档详情：`TechArticle` + `BreadcrumbList`；
       - 品牌自定义单页：`WebPage` + `BreadcrumbList`；
       - 产品/案例/新闻/下载列表页：`CollectionPage` + `BreadcrumbList`；
       - 留资页 `/contact`：`ContactPage` + `BreadcrumbList`；
       - 搜索页 `/search`：不输出索引型 JSON-LD。
3. **顶层 Resource Routes（注册优先级严格置于动态 `:locale` 之前）**：
   - **`GET /sitemap.xml`**：经 `GET /portal/sitemap-data` 拉取站点权威主域、启用语种与全部 6 类已发布条目（含每条精确 `availableLocales`）；具备权威公网基址时输出标准 XML Sitemap（含 `xmlns:xhtml`，覆盖 7 个静态入口 `/`、`/products`、`/cases`、`/news`、`/docs`、`/downloads`、`/contact` 及全部已发布条目对应语种路径，`<lastmod>` 格式化为 ISO 日期），下发 `public, s-maxage=300, stale-while-revalidate=600` + `Vary: Host`；无权威公网基址时返回 `200 application/xml` 空 `<urlset/>` + `Cache-Control: private, no-store`；遇 `131001`/`131003` 返 `404`，遇 `131002` 或上游不可用返 `503`。
   - **`GET /robots.txt`**：经 `GET /portal/bootstrap` 确认站点状态与权威主域；始终声明禁止抓取 `/search`、`/s/`、`/portal/`、`/public/`、`/storage/`、`/admin/`、`/app/`；仅当具备权威公网基址且入站主机匹配 `primaryDomain`（或显式配置 `PORTAL_PUBLIC_ORIGIN` 且未配站点主域的单站部署）时开放公开路径并附加 `Sitemap: <origin>/sitemap.xml`（下发 `public, s-maxage=300` + `Vary: Host`）；当站点未绑定主域、以副域名访问或走兜底编码访问时，统一输出 `User-agent: *\nDisallow: /` + `Cache-Control: private, no-store` 防止分散主域名权重；遇站点不可用/维护分别按 `404`/`503` 响应。

### 4.6 双轨管理端 VBen 门户模块契约纠偏（联调前置）
在不引入任何跨前端共享源码包的前提下，将 `ateng-solid-admin-web-vben` 门户模块 1:1 校齐后端 `Spec 14A` 与自研管理端真源：
1. **权限码常量（`PORTAL_PERMS`）**：全面对齐 Flyway `70000~70605` 种子与后端 `@SaCheckPermission`（含 `ext:portal:site:update`、`ext:portal:domain:manage`、`ext:portal:nav:manage`、`ext:portal:block:{create,update,delete}`、`ext:portal:preview:create`、`ext:portal:entry:{create,update,delete}`、`ext:portal:category:manage`、`ext:portal:doc:{create,update,delete}`、`ext:portal:download:{create,update,delete}`、`ext:portal:lead:delete`），同步修正全部 6 个视图中的权限引用；
2. **错误码常量（`PORTAL_ERROR_CODES`）**：严格对齐后端 `ExtPortalResultCode` `131001 ~ 131024`（特别是 `131007` 区块校验、`131012` 验证码、`131018` 预览令牌、`131020`/`131021` 媒体、`131022` URL 策略、`131023` 导航约束、`131024` 站点编码）；
3. **首页区块表单抽屉**：CTA 链接键校回 `href`（不再写 `url`）；橱窗配置校回 `config.mode`（`AUTO`/`MANUAL`）、`config.limit`、`config.itemIds` 与 `content.moreCta`；背景图校回 `config.backgroundImageKey`；保持与自研端与后端 `PortalBlockSchemaValidator` 100% 一致；
4. **内容条目表单抽屉**：补齐产品 `extra.relatedCaseIds`/`relatedDownloadIds` 与案例 `extra.relatedProductIds` 跨语种关联选择；补齐本地化 `extraI18n` 对称结构（产品 `specs: [{label, value}]`、案例 `clientName`/`industry`/`metrics: [{label, value}]`、新闻公告 `source`/`author`/`tags`），同步更新 `ext-portal.spec.ts` 离线断言。

---

## 5. 测试决策 (Testing Decisions)

遵循「只测外部可观测契约、不测内部实现细节、复用既有最高层离线接缝」原则，复用两仓既有 3 处高信噪比接缝完成全量自动化覆盖（全程零真实数据库、零公网依赖）：

1. **接缝一（主接缝 · `ateng-solid-portal-web` 进程内真实 Express 5 + 全路由 SSR HTTP 闭环）**：
   - 复用 `Spec 14B` 既有接缝一，将全部新增业务路由与 `/sitemap.xml`、`/robots.txt` 资源路由装入进程内真实 `ServerBuild`，对接最外缘轻量 `node:http` 回环假上游：
     - 验证 10 类首页受控区块渲染、未知 `blockType` 静默忽略、首屏 Hero 零 `opacity: 0`、无配图不含硬编码框架文本、`HOME` 草稿预览放行草稿区块；
     - 验证产品/案例/新闻/文档/下载/搜索/留资/自定义单页在 4 态 `Route Scope` 下的完整 SSR HTML、分类胶囊稳定提取（选中分类时仍完整渲染其他分类）、`/news/:slug` 双类型回探（含预览态收到 `131018` 后成功回探 `NOTICE` 与真过期返回 `403`）、`/docs` `302` 跳转首篇（空树呈空态）及 `/docs/:slug` 预览态目录树失败降级；
     - 验证缓存与爬虫头契约：`/search` 与 `/contact` 强制 `private, no-store`（`/search` 附 `X-Robots-Tag: noindex, nofollow`）、携带 `previewToken` 命中默认语种前缀返 `302` + `private, no-store`、条目缺失 `131010` 渲染当前站点壳 `404`；
     - 验证真 SEO 与逃逸安全：各路由 `<title>`/OG/Twitter Card/Canonical/`hreflang`/`x-default`、无权威基址不输出 Canonical 与 `127.0.0.1`、含 `</script><script>alert(1)</script>` 恶意标题在 `script:ld+json` 中被安全转义为 `\u003c`、`/sitemap.xml`（有主域输出 7 静态入口 + 精确 `availableLocales` 条目、无主域空 `<urlset/>`）与 `/robots.txt`（主域放行带 `Sitemap:`、副域/未绑域返回 `Disallow: /`、站点异常返回 `404`/`503`）；
     - 验证 `Scoped Portal Proxy` 流式转发（大载荷分块流式透传与 `Content-Disposition` 保留、互斥 `X-Portal-Site-Code` 透传）。
2. **接缝二（`ateng-solid-portal-web` `happy-dom` + `@testing-library/react` + `createRoutesStub` 浏览器交互接缝）**：
   - 复用 `Spec 14B` 既有接缝二，仅在浏览器 `fetch` 边界桩化同源代理响应：
     - 验证 `faq` 原生 `<details>` 与「全部展开/收起」双向联动、`features` 静态图标回退、`logo_wall` 混排与外链安全属性；
     - 验证 `PortalShell` 空导航开箱回退内置标准导航、后台配置后切回后台导航、搜索入口与受 `leadEnabled` 门控的联系按钮；
     - 验证 `/contact` 完整闭环：`?product=`/`?type=`/`utm_*` 预填、Zod v4 手机/邮箱至少一项 + 国际 E.164 校验、隐藏蜜罐 `websiteTrap`、验证码客户端懒拉与点击刷新（不重复拼接 Data URI）、`131012` 自动换图、双形态 `429 Retry-After`（HTTP `200` + `code=429` 与 HTTP `429`）及 `40003`/`131013`/`131015` 交互反馈、提交成功雪花流水号回执；
     - 验证下载按钮签链触发与局部刷新 `downloadCount`、搜索页纯 React 安全关键词切片高亮（零 `dangerouslySetInnerHTML`）、文档移动目录抽屉开合与 TOC 锚点跳转。
3. **接缝三（静态治理门禁 + `admin-web-vben` 既有离线视图单测接缝）**：
   - `ateng-solid-portal-web`：验证 ESLint 四条硬禁令零违例、`<LazyMotion strict>` 无全量 `motion` 误引，以及推送前四合一门禁（`pnpm typecheck && pnpm lint && pnpm test && pnpm build`）；
   - `ateng-solid-admin-web-vben`：扩充既有 `ext-portal.spec.ts`（仅桩化 `requestClient`），验证校齐后的 `PORTAL_PERMS`、`PORTAL_ERROR_CODES`、6 视图权限门控与区块/内容抽屉提交载荷 1:1 对齐后端契约。

---

## 6. 明确非目标 (Out of Scope)

1. **不在本期修改后端 `ateng-solid-ext-portal` 或三大上游底座（`ateng-boot` / `ateng-cloud` / `ateng-ui`）源码**：继续坚守 12 项公开契约零改动与底座 `v1.3.0` 零改造。
2. **不在本期落地 `Spec 14D` 全工作区编排、32 档黑盒 E2E 与脱壳 `v1.6`**：不修改 `scripts/solid.sh`、根仓 `deploy/compose/` `profiles: ["portal"]`、根仓 `e2e/` Playwright 套件与 `scripts/customize/` 脱壳引擎，也不在门户子仓额外引入 Playwright。
3. **不在本期引入永久裁出项**：严禁引入 `ext-ai`、`satoken-portal`、C 端 `ext-member` 登录态、自由画布建站器、开放式评论论坛、裸富文本 HTML 或跨端私有共享前端源码包。

---

## 7. 补充说明与双端联调核验清单 (Further Notes)

### 7.1 已沉淀的子仓领域文档
- 门户子仓词汇表：[`ateng-solid-portal-web/CONTEXT.md`](../../ateng-solid-portal-web/CONTEXT.md)（共 7 项核心术语，已增量补录「权威公网基址（Canonical Public Origin）」）；
- 门户子仓架构决策：[`ateng-solid-portal-web/docs/adr/0002-seo-zero-reflection-proxy-interactions-and-dual-news-routing.md`](../../ateng-solid-portal-web/docs/adr/0002-seo-zero-reflection-proxy-interactions-and-dual-news-routing.md)（已同步索引至 [`ateng-solid-portal-web/docs/adr/README.md`](../../ateng-solid-portal-web/docs/adr/README.md)）。

### 7.2 已发布垂直切片工单拓扑（`T1 ~ T6`，父单 `#470`）

- **`T1`（`#471` · `[admin-web-vben]` · 无阻塞可立即开工）**：VBen 端 `ext-portal` 权限码（`70000~70605`）、错误码（`131001~131024`）、6 视图权限绑定与区块/内容抽屉契约 1:1 纠偏及 `ext-portal.spec.ts` 回归；
- **`T2`（`#472` · `[portal-web]` · 无阻塞可与 `T1` 并行）**：底盘加固（流式 `Scoped Portal Proxy` + `60s` 下载超时、语义色令牌、`previewToken` `302` 防缓存）、分期依赖与动效根壳、`PortalShell` 搜索/联系入口及空导航回退、轻量浏览器同源代理客户端、统一 SEO 生成器（`schema-dts` + 原生 `script:ld+json`）与 `/sitemap.xml` / `/robots.txt` 资源路由；
- **`T3`（`#473` · `[portal-web]` · `Blocked by #472`，可与 `T4`/`T5` 并行）**：10 类受控首页结构化区块渲染器与正式官网首页替换（含首页 `Organization`/`WebSite`/`FAQPage` JSON-LD 与 `HOME` 预览）+ 接缝一/二离线测试；
- **`T4`（`#474` · `[portal-web]` · `Blocked by #472`，可与 `T3`/`T5` 并行）**：产品方案、客户案例、新闻公告（含双类型预览回探）、品牌自定义单页与站内全文搜索 5 大频道闭环 + 接缝一/二离线测试；
- **`T5`（`#475` · `[portal-web]` · `Blocked by #472`，可与 `T3`/`T4` 并行）**：三栏帮助文档中心（含 `/docs` `302` 与预览降级）、公开资料下载中心（流式同源签链与局部刷新计数）与五层防刷商务留资页 `/contact` + 接缝一/二离线测试；
- **`T6`（`#476` · `[fullstack]` · `Blocked by #471, #473, #474, #475`）**：本地「后端 + 双轨管理端 + 门户端」实启联调核验、双仓静态安全与四合一门禁终验及子仓 `README.md` / `AGENTS.md` / `llms.txt` 1:1 文档收口。

### 7.3 收口阶段本地双端实启人工联调核验清单（自动化 E2E 归 `Spec 14D`）
1. 启动单体后端（`ateng.solid.ext.portal.enabled=true`）、自研 `admin-web`（`28000`）、VBen `admin-web-vben`（`28001`）与 `ateng-solid-portal-web`（`28004`）；
2. 分别在自研与 VBen 管理端完成站点品牌与导航配置、首页 10 类区块编排发布、产品/案例/新闻/公告/单页/帮助文档创建与发布、以及 `50MB` 以内白皮书上传，确认门户端秒级呈现且零控制台/水合告警；
3. 分别测试首页草稿、普通文章草稿、企业公告草稿与帮助文档草稿的 `ptk_` 预览路径（含站点维护态），确认预览提示条、无缓存头及退出预览回正式版闭环正常；
4. 在门户 `/contact` 完成验证码加载、故意输错触发 `131012` 自动换图、正常提交拿到雪花流水号回执，并在双轨管理端「留资线索」核验脱敏列表、明文详情与跟进日志；
5. 验证 `/downloads` 点击下载本地存储资料正常落盘且计数累加，核验裸 HTTP 抓取 `/`、`/products/:slug`、`/sitemap.xml` 与 `/robots.txt` 的真 SSR HTML、转义 JSON-LD 与零反射策略头。

> **验证门禁纪律**：遵循工作区验证时机规定，日常增量编码仅运行受影响模块最小验证，全部工单收口准备推送前统一执行全量验证门禁。
