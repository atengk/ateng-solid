# 第六阶段详细实施规格 — Spec 14A：后端单一扩展 (`ateng-solid-ext-portal`)、Cloud 三壳防线与双轨管理端 1:1 六视图治理面

> **文档状态**：`规格定稿，已拆单就绪`（追踪规格单：[`atengk/ateng-solid#456`](https://github.com/atengk/ateng-solid/issues/456)，垂直切片子工单 `T1 ~ T6`：`#457`、`#459 ~ #463`；依据 [`AGENTS.md`](../../AGENTS.md) 重型任务门禁，由 [`第六阶段架构总蓝图`](./phase6-portal-blueprint.md) 与 [`ADR-0016`](../adr/0016-enterprise-portal-react-ssr-and-cms-architecture.md) 向下展开，并已同步沉淀后端 [`ADR-0032`](../../ateng-solid-server/docs/adr/0032-ext-portal-multi-tenant-cms-and-anti-spam-architecture.md)；上游三大底座 `ateng-boot 1.3.0` / `ateng-cloud 1.3.0` / `ateng-ui 1.3.0` 已正式锁版且**零底座改造阻塞**，可直接按依赖拓扑推进编码）。
>
> **上游蓝图、ADR 与一手真源**：
> - [第六阶段企业官网与内容门户架构总蓝图](./phase6-portal-blueprint.md)
> - [根仓 `ADR-0016`（企业官网门户 React SSR 选型、废止 `satoken-portal` 与单扩展协同决策）](../adr/0016-enterprise-portal-react-ssr-and-cms-architecture.md)
> - [后端 `ADR-0032`（`ext-portal` 多租户实时双门控、12 表双层多语模型、流式上传分流与五层留资防刷决策）](../../ateng-solid-server/docs/adr/0032-ext-portal-multi-tenant-cms-and-anti-spam-architecture.md)
> - [跨端通信协议与数据契约规范](../agents/contracts.md) · [底层基础设施待增强清单](./foundation-enhancements-checklist.md) · [第六阶段门户高保真交互原型](../prototypes/phase6-portal/README.md) · [后端公开门户与可扩展领域接缝一手源码调研](./_research/phase6-portal-backend-and-foundation-seams.md)

---

## 1. 问题陈述 (Problem Statement)

第六阶段需要为 `ateng-solid` 补齐对外企业官网、多租户 CMS 内容发布与商务留资闭环。在进入独立门户仓 `ateng-solid-portal-web` 建仓与真 SSR 开发前，后端服务与双轨管理端存在四项必须率先冻结并高质量落地的工程闭环：

1. **缺少多租户防串站、双实时门控的纯公开匿名 `/portal/**` 内容服务内核**：
   - `ateng-solid` 已彻底废止第三套 `satoken-portal` 账号体系，`/portal/**` 坚守 100% 纯公开匿名访问；
   - 单体模式下 `AtengSaTokenInterceptor` 命中 `@Anonymous` 仍会执行 `syncContextIfLoggedIn`，存在管理员同域登录态串染 `TenantContextHolder` 的隐蔽风险，且 `TenantAvailabilityInterceptor` 不拦截 `/portal/**`；
   - 外部 SSR 节点经 Node 22 原生 `fetch()` 内网回源会静默覆写 HTTP `Host` 头，需要基于授信代理边界的 `X-Portal-Host` / `X-Portal-Site-Code` 零反射提取链，并对已绑定租户每次实时校验纯 L2 租户可用性与租户套餐授权（`isTenantPackageGated = true`），杜绝停用或退订租户的官网被缓存放行或串回平台默认站 `0`。
2. **缺少精炼 12 表双库对称 CMS 聚合模型与安全正文/媒体治理闭环**：
   - 门户需统一承接站点全局配置、多域名与导航树、10 类受控首页结构化区块、品牌单页/产品方案/客户案例/新闻资讯/企业公告/帮助文档 6 类内容、公开资料下载与商机留资线索，同时守住单扩展零外部强依赖（零强绑 `ext-file`/`ext-job-local`/`ext-notice`/`ext-i18n`，永久排除 `ext-ai`）与 MySQL 8.x + PostgreSQL 双库对称迁移红线；
   - `bootstrap` 与 `cloud-system` 全局 `spring.servlet.multipart.max-file-size` 锁死为 `5MB`，须在不放大内核全局 Multipart 防 OOM 基线的前提下，优雅承接公开图片与 `50MB` 公开白皮书/手册上传，同时永久封禁裸 `.svg` 上传并杜绝临时预签名 URL 落盘；
   - 需要明确主表 `extra_json` 与翻译子表 `extra_i18n_json` 的多语分层、次语种缺译严格过滤与未启用语种 `404` 拦截、单行发布流转与 10 分钟可重复刷新 `ptk_` 草稿预览令牌、以及每 60s 定时发布与异步浏览/下载计数刷库。
3. **缺少五层纵深匿名留资防刷、场景隔离验证码与零耦合弱联动触达**：
   - 公开留资入口严禁复用 `/admin/auth/captcha`（避免跨壳耦联 `cloud-auth`、跨接口重放及登录开关误伤），必须基于 `CaptchaTemplate(scene)` 实现按租户站点物理隔离的图形验证码，叠加网关写路由限流、应用层多维 IP + 联系方式摘要防轰炸、蜜罐静默假成功、`@Idempotent` 防抖、确定性加密与脱敏导出，并在 `afterCommit` 后无编译耦合弱联动 `NoticeSendService`、`MessageSendService` 与 `AuditDiffService`。
4. **缺少双轨管理端 1:1 六视图运营后台、Cloud 网关三源防线与架构守卫**：
   - `ateng-solid-admin-web` 与 `ateng-solid-admin-web-vben` 须在零前端源码共享前提下 1:1 交付 6 个自发现运营视图（含纯 Markdown 编辑能力对齐与后台写接口 `@XssIgnore` 防护），并在 Cloud 网关三源配置、操作日志脱敏清单、`prod` Fail-Fast 守卫、`ArchitectureGuardTest` 规则 44 ~ 47、`ResultCodeSegmentTest` 与脱壳前置围栏中完成全量对齐。

---

## 2. 整体方案 (Solution)

坚守 Cloud 精简三壳（`gateway` / `auth` / `system`，不增壳、不介入 `cloud-auth`、零新增 Dubbo 契约）、单一高内聚官方扩展直挂 `bootstrap` 与 `cloud-system`、零跨扩展编译耦合、三大底座 `v1.3.0` 零改造及双轨前端零共享源码红线，一次性交付三个协同工作面：

1. **新建单一官方扩展 `ateng-solid-ext-portal`（Flyway `300` · 12 表 · 菜单 `70000~70605` · 错误码 `131001~131024`）**：
   - **安全解析与站点治理**：`PortalSiteResolver` 按物理对端授信边界执行 `X-Portal-Host ➔ X-Forwarded-Host 首项 ➔ Host` 提取与受控 `X-Portal-Site-Code` / `?siteCode=` 兜底，完全忽略入站 `TenantContextHolder`，每次实时校验 `RemoteTenantService.isTenantAvailable` + `RemoteExtensionService.resolveTenantGrantedExtensions("portal")` 后方以 `runWithTenant` 执行；维护 `ext_portal_site` 在线/维护双态、平台租户 `0` Flyway 最小默认站点骨架 + 非平台租户后台懒初始化、主域名原子切换与存在他域禁删守卫；
   - **12 表双库对称与双层多语模型**：8 张无软删表（站点、站点多语、域名映射、导航树、区块、区块多语、内容多语、留资跟进审计日志）+ 4 张逻辑删除主表（分类、统一 6 类内容、公开下载、留资线索）；主表 `extra_json` 存语种无关结构化关联，译表 `extra_i18n_json` 存本地化扩展结构，短文本多语统一 `*_i18n_json`；内容次语种缺译严格过滤，未启用语种硬返 `404`，页壳与区块缺译优雅回退 `default_locale`；
   - **发布、预览、搜索与缓存计数引擎**：`ext_portal_entry` 单行四态流转（`DRAFT ➔ SCHEDULED ➔ PUBLISHED ➔ OFFLINE`），`ext_portal_page_block` 持 `status(DRAFT|PUBLISHED)` + `enabled(0|1)` 及 10 类白名单强结构/URL 安全协议校验；10 分钟可重复刷新 `ptk_` 只读预览令牌覆盖 `HOME` 与 `ENTRY`；强 `ETag`/`304` + `afterCommit` L2 刷写 + Redis Pub/Sub 集群清 L1；每 60s 租户门控定时发布扫表、双库 ANSI `LIKE ESCAPE '!'` 聚合检索（含内部 `PortalSearchEngine` 扩展口）及每 60s Redis/内存异步浏览与下载计数批写；
   - **双轨媒体/资料安全上传与五层留资防刷**：公开图片收敛至 `5MB` 走标准 `MultipartFile`，公开下载资料 `50MB` 走 `PUT application/octet-stream` 原始有界流 + 临时文件魔数校验直传存储（零放大全局 `5MB` Multipart、永久禁传 `.svg`、仅存 `objectKey`）；留资采用 `GET /portal/captcha`（`scene = "pl_" + siteTenantId`）、网关写路由限流、`@RateLimiters` + `contact_hash` 防轰炸、蜜罐静默假成功、`@Idempotent` 防抖、手机/邮箱至少一项确定性加密、`@FieldSensitive`/`@ExcelSensitive` 同步流式导出，并经 `common/spi` 零耦合弱联动 `NoticeSendService`、`MessageSendService` 与 `AuditDiffService`。
2. **Cloud 网关三源防线、配置围栏、操作日志脱敏、`prod` 守卫与架构守卫**：
   - 在 `cloud-gateway/application.yml`、`deploy/nacos/ateng-solid-cloud-gateway.yaml` 与 `deploy/nacos/gateway-routes.json` 同步 3 条 `# === EXT:PORTAL_CFG:START/END ===` 路由（公开写/验证码 `order:-10`、公开读 `order:0`、管理端 `60s` 超时）及三处安全白名单（`/portal/**` 全量进 `anonymous-only-paths`、`crypto.exclude-paths`、`sign.exclude-paths`，严禁进 `allow-header-paths`）；
   - 三壳 `operate-log.default-exclude-params` 追加 `captchaCode`、`websiteTrap`、`previewToken`；配置 `ExtPortalProdFailFastGuard` 4 项生产熔断；增补 `ArchitectureGuardTest` 规则 44 ~ 47 与 `ResultCodeSegmentTest` 精确 24 项守卫，并预留脱壳前置围栏。
3. **双轨管理端 1:1 六视图治理面（零共享前端源码）**：
   - 在 `ateng-solid-admin-web/src/modules/ext-portal/`（增装已正式发版锁定的 `@atengk/editor-vue@^1.3.0`，锁定 `v-model:markdown`）与 `ateng-solid-admin-web-vben/apps/web-solid/src/modules/ext-portal/`（零新增 npm 依赖，基于内置 `markdown-it` + `dompurify` + `@tailwindcss/typography` 封装双栏同步预览 Markdown 编辑器）1:1 交付 6 个自发现管理页面。

---

## 3. 用户故事 (User Stories)

### 3.1 平台与租户官网运营管理员（双轨管理端治理者）
1. 作为单租户部署下的平台管理员，我希望开启 `ateng.solid.ext.portal.enabled=true` 后系统经 Flyway `300` 自动初始化平台默认站点骨架，无需手工建表或绑定域名即可立即在后台配置品牌与发布内容，且门户 `/` 开箱可访。
2. 作为多租户 SaaS 业务租户管理员（当所属租户套餐包含 `portal` 扩展时），我希望首次进入「门户管理 ➔ 站点配置」时系统自动为本租户懒初始化独立站点（`site_code` 默认对齐 `tenant_code` 并支持合规修改），且我只能管理本租户的域名、导航、区块、内容、文档、资料与留资线索。
3. 作为站点管理员，我希望为一个站点绑定多个独立域名并显式指定唯一权威主域名（自动同步站点 `primary_domain`），当我尝试在仍存在其他绑定域名时直接删除当前主域名，系统必须阻止并提示我先切换主域名，以避免静默改变对外 Canonical URL 导致搜索引擎降权。
4. 作为站点管理员，我希望维护页头与页脚两棵最多 2 级的导航菜单树，自定义每个导航节点的多语种名称与目标路径，并在需要大版本改版时一键将站点切换至「维护下线」状态对外暂停访问，同时不影响我在后台继续编辑和草稿预览。
5. 作为官网运营人员，我希望在「首页编排」页对 10 类白名单结构化区块进行一维排序、显隐切换、草稿/发布状态管控与多语种属性配置，并一键生成 10 分钟有效的只读 `ptk_` 预览链接——预览期间我多次修改区块内容只需直接刷新预览页即可看到最新效果，且绝不向门户端暴露我的后台登录 Token。
6. 作为内容编辑人员，我希望在「内容管理」页通过分 Tab 统一维护产品方案、客户案例、新闻资讯、企业公告与品牌单页，用纯净 Markdown 编辑器撰写各语种正文并上传本地图片（系统自动阻断裸 `.svg` 并仅持久化 `objectKey`），同时在同一表单中配置产品的本地化规格参数表、案例的客户名与量化成果指标、以及关联案例/产品/资料下载。
7. 作为内容编辑人员，我希望将草稿文章设置为定时发布（`SCHEDULED`），到点后 60 秒内自动上线并触发缓存与 Sitemap 刷新；若我修改了一篇已发布文章，保存后即刻生效且通过 `site_version` 刷新 `ETag`。
8. 作为技术文档工程师（可独立授予 `ext:portal:doc:*` 权限而不授予首页/产品修改权），我希望在「帮助文档」页左侧管理多级文档树分类、右侧使用 Markdown 编辑器维护各语种文档与同级排序，并随时生成单篇草稿预览链接核对代码块与排版。
9. 作为市场资料管理员，我希望在「资料下载」页直接上传最大 `50MB` 的 PDF/Office/ZIP 白皮书与架构手册并填写多语种简介，查看实时同步回写的公开下载计数，并在替换或删除资料后由系统自动清理冗余物理对象。
10. 作为销售主管，我希望在站点配置中经脱敏在职员工选择器配置新留资站内信接收人及可选外部消息模板，在「留资线索」页查看列表脱敏/详情明文（或按完整手机号/邮箱精确检索）的商机台账、指派本租户在职跟进人、记录不可篡改的跟进状态与时间线日志，并一键导出带 `@ExcelSensitive` 脱敏保护的 Excel 线索表。

### 3.2 外部访客、潜在客户与搜索引擎爬虫（`/portal/**` 公开消费端）
11. 作为外部访客或 SSR 服务端，我希望请求 `/portal/home` 与 `/portal/entries/{type}/{slug}` 时一次拿到内嵌好的精选卡片、关联案例/产品/下载与文档上下篇摘要，并享受强 `ETag`/`304` 协商缓存与零数据库写锁的高速响应。
12. 作为英文站访客或搜索引擎爬虫，当我访问站点已启用的 `/en-US/...` 路径时，我希望列表与搜索只返回具备英文译文的纯净内容、访问缺译文章或未启用语种时严格收到 `404`（不混入中文正文导致 SEO 重复惩罚），而页头页脚与首页未翻译区块自动优雅回退默认语种保持页面结构完整。
13. 作为潜在客户，我希望在商务留资页只需填写姓名、公司、手机号与邮箱至少一项以及场景隔离 SVG 图形验证码即可顺利提交咨询并收到雪花流水号回执；若验证码填错或过期收到清晰错码 `131012` 刷新重试，若连点提交受 `@Idempotent` 保护不重复建单。
14. 作为下载公开白皮书的访客，我希望点击下载时通过 `/portal/downloads/{id}/url` 获取稳定 CDN 直链或 30 分钟 `attachment` 预签名地址（兼容本地存储同源代理）并看到真实更新的下载统计，且同一 IP 短时间重复点击不会被刷爆统计数字。
15. 作为访问已停用租户、已退订门户套餐租户或未绑定未知域名的访客，系统必须立即硬拦截返回 `404`（站点不可用或未绑定），绝不静默回落展示平台默认租户 `0` 的官网造成跨租户串站。

### 3.3 安全运维、架构师与前端维护者
16. 作为安全运维人员，我希望 `/portal/**` 在 Cloud 网关严格进入 `anonymous-only-paths`、排除加解密与验签、拆分读/写双级限流，且严禁开放匿名 `X-Tenant-Id`；爬虫填中蜜罐字段时收到静默假成功不污染数据库与通知渠道；敏感入参不落操作日志；生产环境启动时若多租户缺 Redis、`public-base-url` 非 HTTPS 或验证码组件缺失立即 Fail-Fast 阻断启动。
17. 作为架构师与双轨前端维护者，我希望 `ext-portal` 严守跨扩展零依赖、非 Web 包零 `jakarta.servlet`、`@Anonymous` 边界守卫与 `131001~131024` 错码独占守卫；自研端与 VBen 端 1:1 交付 6 个运营视图、零共享前端源码且全量配置包裹 `EXT:PORTAL_CFG` 围栏便于 `Spec 14D` 无残留裁剪。

---

## 4. 实施决策 (Implementation Decisions)

### 4.1 模块装配、配置属性、`prod` Fail-Fast 守卫与配额基线

- **Maven 模块**：新建单模块 `ateng-solid-ext-portal`（双态同源装配，挂入 `ateng-solid-bootstrap` 与 `ateng-solid-cloud-system`，不挂 `ateng-solid-cloud-auth`，零新增 Dubbo 契约；仅依赖 `ateng-solid-common`、`ateng-solid-system-api` 与既有 `ateng-boot 1.3.0` 组件）。
- **包根路径**：`io.github.atengk.solid.ext.portal`（清晰子包：`config`、`properties`、`enums`、`entity`、`mapper`、`request`、`vo`、`controller`、`service`、`support`、`cache`、`job`、`search`、`excel`）。
- **单开关零装配**：主配置类 `ExtPortalAutoConfiguration` 标注 `@ConditionalOnProperty(prefix = "ateng.solid.ext.portal", name = "enabled", havingValue = "true")`（默认 `false`），关闭时零 Bean、零路由、零定时任务、零 Flyway 迁移与零菜单暴露。
- **扩展描述符（`SolidExtensionDescriptor`）**：
  - `extensionId = "portal"`
  - `exposeBeforeLogin = false`
  - `isMonolithOnlyForFrontend = false`
  - `isTenantPackageGated = true`（非平台租户需在租户套餐内勾选门户菜单权限方可治理及公开展示）
- **Flyway 迁移配额**：
  - 顺位：`ExtensionFlywayConventions.DEFAULT_MODULE_ORDER + 200`（即 **`300`**）；
  - 历史表：`flyway_schema_history_ext_portal`；
  - 双库对称路径：`db/migration/ext_portal/{mysql,postgresql}/V1.0.0__ext_portal_init.sql`；
  - 多租户拦截策略：12 张物理表**全部携带 `tenant_id BIGINT NOT NULL DEFAULT 0`**，**不向 `TenantIgnoreTableProvider` 注册任何豁免表**；所有跨租户域名反查、`siteCode` 反查、定时发布扫表均显式经 `TenantContextHolder.runWithoutTenant(...)` 隔离边界执行。
- **强类型配置属性（`SolidExtPortalProperties`，前缀 `ateng.solid.ext.portal`，严禁 `@Value` / `@RefreshScope`）**：
  - `boolean enabled = false`（主开关）
  - `boolean allowSiteCodeFallback = false`（默认关闭，`application-dev.yml` / `application-test.yml` 覆写为 `true`，供本地开发与 `/s/:siteCode` 兜底；`prod` 默认 `false`）
  - `boolean allowLocalTestDomains = false`（默认关闭，`application-dev.yml` / `application-test.yml` 覆写为 `true`，放行 `.test` / `.local` 等 RFC 保留测试后缀便于离线多租户 E2E）
  - `String publicBaseUrl = ""`（可选公开对象存储/CDN 基址，如 `https://cdn.example.com`；空值或 `storage.type=local` 时自动降级预签名）
  - `Duration previewTokenTtl = Duration.ofMinutes(10)`（`ptk_` 草稿预览令牌有效期）
  - `Duration domainCacheL1Ttl = Duration.ofSeconds(30)` / `Duration domainCacheL2Ttl = Duration.ofMinutes(10)` / `Duration negativeCacheTtl = Duration.ofSeconds(60)`
  - `Duration snapshotCacheL2Ttl = Duration.ofMinutes(15)`
  - `Duration schedulePublishInterval = Duration.ofSeconds(60)` / `Duration counterFlushInterval = Duration.ofSeconds(60)`
  - `MediaProperties media`：`long imageMaxSizeBytes = 5 * 1024 * 1024`（`5MB`，对齐全局 Multipart）；`long downloadMaxSizeBytes = 50 * 1024 * 1024`（`50MB`，走原始二进制流）；`Duration imagePresignTtl = Duration.ofHours(2)`；`Duration downloadPresignTtl = Duration.ofMinutes(30)`；`Duration downloadCountDedupTtl = Duration.ofSeconds(60)`
  - `LeadProperties lead`：`boolean enabled = true`；`boolean captchaEnabled = true`；`int contactHashHourlyLimit = 3`；`int ipShortWindowSeconds = 60` / `int ipShortWindowLimit = 3`；`int ipLongWindowSeconds = 3600` / `int ipLongWindowLimit = 20`；`int exportMaxRows = 10_000`
- **`prod` 启动 Fail-Fast 守卫（`ExtPortalProdFailFastGuard`）**：
  当 `ateng.solid.ext.portal.enabled=true` 且激活 `prod` Profile 时启动即校验：
  1. 若开启多租户（`ateng.solid.tenant.enabled=true`），强制 `StringRedisTemplate` 可用（保障纯 L2 `TenantStatusCache` 实时截断、`ptk_` 跨实例共享、集群 Pub/Sub 与分布式防刷一致）；
  2. 若配置了非空 `publicBaseUrl`，强制校验为合法 `https://` 绝对 URL（无查询串/片段、不以 `/` 结尾），且**严禁与 `ateng.boot.storage.type=local` 并存**（本地盘无公网桶域名，避免拼出失效直链）；
  3. 若 `lead.enabled=true` 且 `lead.captchaEnabled=true`，强制校验 `CaptchaTemplate` 已装配可用；
  4. `allowLocalTestDomains` 在 `prod` 强制必须为 `false`；同时当 `storage.type=local` 且未配 `publicBaseUrl` 时打印显式 `WARN` 提示（允许中小单机站降级预签名运行，但提示生产集群需切换共享对象存储）。

---

### 4.2 12 张双库对称物理表契约与确定性菜单种子（Flyway `300`）

遵循 [`contracts.md`](../agents/contracts.md) 建表规范：全部主键 `id BIGINT`（雪花 ID）、全部含 `tenant_id BIGINT NOT NULL DEFAULT 0`、全部 0/1 开关列实体统一 `Integer`（MySQL `TINYINT` / PostgreSQL `SMALLINT`）、索引统一携带表简名前缀 `uk_ep_*` / `idx_ep_*` 防 H2 全局冲突、JSON 文本双库统一 `TEXT`、Markdown 长正文 MySQL 用 `MEDIUMTEXT` / PostgreSQL 用 `TEXT`。

#### 4.2.1 8 张无软删表（配置、映射、翻译从表与只追加审计日志）

| 序号 | 表名 | 继承基类 | 核心列与业务约束 | 唯一键与检索索引 |
| :-: | :--- | :--- | :--- | :--- |
| 1 | `ext_portal_site` | `BaseFullEntity` + `TenantAware<Long>` | `id`、`tenant_id`、`site_code VARCHAR(32) NOT NULL`（全局唯一，默认对齐 `tenant_code`，正则 `^[a-z0-9][a-z0-9_-]{1,31}$`）、`primary_domain VARCHAR(255) NULL`（权威主域名冗余快照）、`status TINYINT/SMALLINT NOT NULL DEFAULT 1`（`1=ONLINE` / `0=MAINTENANCE`）、`default_locale VARCHAR(16) NOT NULL DEFAULT 'zh-CN'`、`enabled_locales_json TEXT NOT NULL`（默认 `["zh-CN","en-US"]`）、`theme_primary_color VARCHAR(16) NULL`（`#RRGGBB`）、`default_color_mode VARCHAR(16) NOT NULL DEFAULT 'system'`（`system`/`light`/`dark`）、`logo_key VARCHAR(512) NULL`、`dark_logo_key VARCHAR(512) NULL`、`favicon_key VARCHAR(512) NULL`、`icp_number VARCHAR(128) NULL`、`icp_url VARCHAR(255) NULL`、`police_number VARCHAR(128) NULL`、`police_url VARCHAR(255) NULL`、`contact_email VARCHAR(128) NULL`、`contact_phone VARCHAR(64) NULL`、`social_links_json TEXT NULL`、`lead_notify_user_ids_json TEXT NULL`、`lead_message_template_code VARCHAR(64) NULL`、`lead_message_receivers_json TEXT NULL`、`site_version BIGINT NOT NULL DEFAULT 1`（缓存与 `ETag` 乐观版本号） | `uk_ep_site_tenant (tenant_id)`<br>`uk_ep_site_code (site_code)` |
| 2 | `ext_portal_site_i18n` | `BaseFullEntity` + `TenantAware<Long>` | `id`、`tenant_id`、`site_id BIGINT NOT NULL`、`locale_code VARCHAR(16) NOT NULL`、`site_name VARCHAR(128) NOT NULL`、`site_tagline VARCHAR(255) NULL`、`slogan VARCHAR(255) NULL`、`seo_title_suffix VARCHAR(128) NULL`、`seo_description VARCHAR(512) NULL`、`seo_keywords VARCHAR(512) NULL`、`contact_address VARCHAR(255) NULL`、`copyright_text VARCHAR(255) NULL`、`footer_summary VARCHAR(512) NULL` | `uk_ep_site_i18n_pair (site_id, locale_code)`<br>`idx_ep_site_i18n_tenant (tenant_id, site_id)` |
| 3 | `ext_portal_site_domain` | `BaseFullEntity` + `TenantAware<Long>` | `id`、`tenant_id`、`site_id BIGINT NOT NULL`、`domain VARCHAR(255) NOT NULL`（小写标准 FQDN，物理删除即时解绑重绑）、`is_primary TINYINT/SMALLINT NOT NULL DEFAULT 0`（每站点至多 1 条为 `1`）、`status TINYINT/SMALLINT NOT NULL DEFAULT 1`（`1=ENABLED` / `0=DISABLED`）、`remark VARCHAR(255) NULL` | `uk_ep_dom_domain (domain)`<br>`idx_ep_dom_tenant_site (tenant_id, site_id, is_primary)` |
| 4 | `ext_portal_nav` | `BaseFullEntity` + `TenantAware<Long>` | `id`、`tenant_id`、`site_id BIGINT NOT NULL`、`position VARCHAR(16) NOT NULL`（`HEADER` / `FOOTER`）、`parent_id BIGINT NOT NULL DEFAULT 0`（限最多 2 级：根 `0` + 1 级子节点）、`title_i18n_json TEXT NOT NULL`（短多语 JSON）、`link_type VARCHAR(16) NOT NULL DEFAULT 'INTERNAL'`（`INTERNAL` / `EXTERNAL` / `GROUP`）、`link_url VARCHAR(512) NULL`、`open_new_tab TINYINT/SMALLINT NOT NULL DEFAULT 0`、`sort INT NOT NULL DEFAULT 0`、`visible TINYINT/SMALLINT NOT NULL DEFAULT 1` | `idx_ep_nav_site_pos (tenant_id, site_id, position, parent_id, sort)` |
| 5 | `ext_portal_page_block` | `BaseFullEntity` + `TenantAware<Long>` | `id`、`tenant_id`、`site_id BIGINT NOT NULL`、`page_key VARCHAR(32) NOT NULL DEFAULT 'HOME'`、`block_type VARCHAR(32) NOT NULL`（10 类白名单）、`block_code VARCHAR(64) NOT NULL`、`status VARCHAR(16) NOT NULL DEFAULT 'DRAFT'`（`DRAFT` / `PUBLISHED`）、`enabled TINYINT/SMALLINT NOT NULL DEFAULT 1`、`sort INT NOT NULL DEFAULT 0`、`config_json TEXT NOT NULL`（语种无关结构配置，如展示模式、手选条目 ID、列数、配图 `objectKey`，`<= 64KB`） | `uk_ep_blk_code (tenant_id, site_id, page_key, block_code)`<br>`idx_ep_blk_order (tenant_id, site_id, page_key, status, enabled, sort)` |
| 6 | `ext_portal_page_block_i18n` | `BaseFullEntity` + `TenantAware<Long>` | `id`、`tenant_id`、`block_id BIGINT NOT NULL`、`locale_code VARCHAR(16) NOT NULL`、`title VARCHAR(255) NULL`、`subtitle VARCHAR(512) NULL`、`content_json TEXT NOT NULL`（多语区块文案、指标项、CTA、FAQ、证言数组等，`<= 64KB`） | `uk_ep_blk_i18n_pair (block_id, locale_code)`<br>`idx_ep_blk_i18n_tenant (tenant_id, block_id)` |
| 7 | `ext_portal_entry_i18n` | `BaseFullEntity` + `TenantAware<Long>` | `id`、`tenant_id`、`entry_id BIGINT NOT NULL`、`locale_code VARCHAR(16) NOT NULL`、`title VARCHAR(255) NOT NULL`、`summary VARCHAR(1000) NULL`、`content_md MEDIUMTEXT/TEXT NOT NULL`（规范纯 Markdown 权威正文，上限 `512KB`）、`extra_i18n_json TEXT NULL`（强本地化扩展结构：产品 `specs`、案例 `companyName` 与 `metrics`、新闻 `tags` 与 `sourceName`）、`seo_title VARCHAR(255) NULL`、`seo_description VARCHAR(512) NULL`、`seo_keywords VARCHAR(512) NULL` | `uk_ep_ent_i18n_pair (entry_id, locale_code)`<br>`idx_ep_ent_i18n_tenant_loc (tenant_id, locale_code, entry_id)` |
| 8 | `ext_portal_lead_log` | 只追加审计列（`id`/`tenant_id`/`create_by`/`create_time`） | `id`、`tenant_id`、`lead_id BIGINT NOT NULL`、`action_type VARCHAR(24) NOT NULL`（`CREATE` / `STATUS_CHANGE` / `ASSIGN` / `FOLLOW_NOTE`）、`from_status VARCHAR(16) NULL`、`to_status VARCHAR(16) NULL`、`operator_user_id BIGINT NULL`、`operator_name VARCHAR(64) NULL`、`content VARCHAR(1000) NOT NULL`（只追加不可编辑删除） | `idx_ep_llog_lead (tenant_id, lead_id, create_time)` |

#### 4.2.2 4 张逻辑删除业务主表（继承 `BaseLogicEntity` + `TenantAware<Long>`，`deleted BIGINT NOT NULL DEFAULT 0`）

| 序号 | 表名 | 核心列与业务约束 | 唯一键与检索索引 |
| :-: | :--- | :--- | :--- |
| 9 | `ext_portal_category` | `id`、`tenant_id`、`entry_type VARCHAR(16) NOT NULL`（`PRODUCT`/`CASE`/`NEWS`/`NOTICE`/`DOC`/`DOWNLOAD`）、`parent_id BIGINT NOT NULL DEFAULT 0`（`DOC` 支持多级目录树，其余默认 `0`）、`code VARCHAR(64) NOT NULL`（正则 `^[a-z0-9][a-z0-9_-]{0,63}$`）、`name_i18n_json TEXT NOT NULL`、`desc_i18n_json TEXT NULL`、`sort INT NOT NULL DEFAULT 0`、`status TINYINT/SMALLINT NOT NULL DEFAULT 1`（`1=ENABLED`/`0=DISABLED`）、`deleted` | `uk_ep_cat_code_del (tenant_id, entry_type, code, deleted)`<br>`idx_ep_cat_tree (tenant_id, entry_type, parent_id, sort)` |
| 10 | `ext_portal_entry` | `id`、`tenant_id`、`entry_type VARCHAR(16) NOT NULL`（`PAGE`/`PRODUCT`/`CASE`/`NEWS`/`NOTICE`/`DOC`）、`category_id BIGINT NULL`、`slug VARCHAR(128) NOT NULL`（正则 `^[a-z0-9][a-z0-9-]{0,127}$`）、`cover_key VARCHAR(512) NULL`（公开图片 `objectKey` 或 HTTPS 外链）、`status VARCHAR(16) NOT NULL DEFAULT 'DRAFT'`（`DRAFT`/`SCHEDULED`/`PUBLISHED`/`OFFLINE`）、`publish_time DATETIME/TIMESTAMP NULL`（计划或实际发布时间）、`is_pinned TINYINT/SMALLINT NOT NULL DEFAULT 0`、`is_featured TINYINT/SMALLINT NOT NULL DEFAULT 0`、`sort INT NOT NULL DEFAULT 0`、`view_count BIGINT NOT NULL DEFAULT 0`、`extra_json TEXT NULL`（语种无关结构化扩展：`relatedCaseIds`/`relatedProductIds`/`relatedDownloadIds`/外链 URL 等）、`deleted` | `uk_ep_ent_slug_del (tenant_id, entry_type, slug, deleted)`<br>`idx_ep_ent_list (tenant_id, entry_type, status, is_pinned, sort, publish_time)`<br>`idx_ep_ent_sched (status, publish_time)`<br>`idx_ep_ent_cat (tenant_id, category_id, status)` |
| 11 | `ext_portal_download` | `id`、`tenant_id`、`category_id BIGINT NULL`（对应 `entry_type='DOWNLOAD'` 分类）、`title_i18n_json TEXT NOT NULL`、`summary_i18n_json TEXT NULL`、`cover_key VARCHAR(512) NULL`、`file_key VARCHAR(512) NOT NULL`（`public/{tenantId}/portal/downloads/...` 或无临时签名 HTTPS 外链）、`file_name VARCHAR(255) NOT NULL`、`file_ext VARCHAR(16) NOT NULL`（`pdf`/`docx`/`xlsx`/`pptx`/`zip`）、`file_size BIGINT NOT NULL DEFAULT 0`、`version_label VARCHAR(32) NULL`、`status TINYINT/SMALLINT NOT NULL DEFAULT 1`（`1=PUBLISHED`/`0=OFFLINE`）、`sort INT NOT NULL DEFAULT 0`、`download_count BIGINT NOT NULL DEFAULT 0`、`deleted` | `idx_ep_dl_list (tenant_id, status, category_id, sort)` |
| 12 | `ext_portal_lead` | `id`、`tenant_id`、`lead_type VARCHAR(16) NOT NULL DEFAULT 'DEMO'`（`DEMO`/`LICENSE`/`CUSTOM`/`OTHER`）、`product_entry_id BIGINT NULL`、`product_slug VARCHAR(128) NULL`、`contact_name VARCHAR(64) NOT NULL`、`company_name VARCHAR(128) NOT NULL`、`phone VARCHAR(255) NULL`（`@FieldEncrypt(deterministic = true)`）、`email VARCHAR(255) NULL`（`@FieldEncrypt(deterministic = true)`）、`contact_hash VARCHAR(64) NOT NULL`（归一化手机/邮箱 SHA-256，供同目标防轰炸频控）、`requirement VARCHAR(2000) NULL`、`source_page VARCHAR(255) NULL`、`source_locale VARCHAR(16) NULL`、`utm_source VARCHAR(64) NULL`、`utm_medium VARCHAR(64) NULL`、`utm_campaign VARCHAR(64) NULL`、`client_ip VARCHAR(64) NULL`、`status VARCHAR(16) NOT NULL DEFAULT 'NEW'`（`NEW`/`FOLLOWING`/`CONVERTED`/`INVALID`）、`assignee_user_id BIGINT NULL`、`assignee_name VARCHAR(64) NULL`、`last_follow_time DATETIME/TIMESTAMP NULL`、`deleted` | `idx_ep_lead_status (tenant_id, status, create_time)`<br>`idx_ep_lead_hash (tenant_id, contact_hash, create_time)`<br>`idx_ep_lead_assignee (tenant_id, assignee_user_id, status)` |

#### 4.2.3 平台默认租户 `0` 最小骨架种子（Flyway `V1.0.0` 幂等写入）
- 仅为 `tenant_id = 0` 幂等预置 1 条 `ext_portal_site`（`id = 700001`、`site_code = '000000'`、`status = 1`、`default_locale = 'zh-CN'`、`enabled_locales_json = '["zh-CN","en-US"]'`）、2 条 `ext_portal_site_i18n`（`zh-CN` / `en-US` 默认品牌标题与标语）及 2 条最小演示首页区块（`hero`、`cta_banner`，`status = 'PUBLISHED'`），确保单租户默认关闭多租户且开启 `ext-portal` 时，访问 `/` 与 `/portal/bootstrap` 开箱即返回 `200` 有效内容而非空页或 `404`。
- 非平台业务租户（`tenant_id != 0`）不预插站点行，首次进入后台「站点配置」自动幂等懒初始化（按 `tenant_id` 唯一键防并发竞态冲突）。

#### 4.2.4 确定性 `sys_menu` 菜单与三段式权限种子（`70000 ~ 70605`，全部 `platform_only = 0`）
严格遵循 [`contracts.md §4.3`](../agents/contracts.md#L82-L87) `path=/ext/portal/*`、`component=ext/portal/*/index`、`perms=ext:portal:*` 三前缀联合规则，全部幂等 `INSERT ... SELECT ... WHERE NOT EXISTS`：

| ID | 父 ID | 类型 | 标题 | 路由 Path / 组件 | 权限码 (`perms`) |
| :-: | :-: | :-: | :--- | :--- | :--- |
| `70000` | `0` | `M` | 门户管理 | `/ext/portal`（重定向 `/ext/portal/site`，图标 `Globe`） | `NULL` |
| `70100` | `70000` | `C` | 站点配置 | `/ext/portal/site` · `ext/portal/site/index` | `ext:portal:site:view` |
| `70101` ~ `70104` | `70100` | `F` | 站点查看/编辑、域名管理、导航管理 | — | `ext:portal:site:view`、`ext:portal:site:update`、`ext:portal:domain:manage`、`ext:portal:nav:manage` |
| `70200` | `70000` | `C` | 首页编排 | `/ext/portal/blocks` · `ext/portal/blocks/index` | `ext:portal:block:list` |
| `70201` ~ `70206` | `70200` | `F` | 区块查询/新增/编辑/发布/删除、生成草稿预览 | — | `ext:portal:block:{list,create,update,publish,delete}`、`ext:portal:preview:create` |
| `70300` | `70000` | `C` | 内容管理 | `/ext/portal/entries` · `ext/portal/entries/index` | `ext:portal:entry:list` |
| `70301` ~ `70306` | `70300` | `F` | 内容查询/新增/编辑/发布/删除、分类管理 | — | `ext:portal:entry:{list,create,update,publish,delete}`、`ext:portal:category:manage` |
| `70400` | `70000` | `C` | 帮助文档 | `/ext/portal/docs` · `ext/portal/docs/index` | `ext:portal:doc:list` |
| `70401` ~ `70405` | `70400` | `F` | 文档查询/新增/编辑/发布/删除 | — | `ext:portal:doc:{list,create,update,publish,delete}` |
| `70500` | `70000` | `C` | 资料下载 | `/ext/portal/downloads` · `ext/portal/downloads/index` | `ext:portal:download:list` |
| `70501` ~ `70504` | `70500` | `F` | 资料查询/新增/编辑/删除 | — | `ext:portal:download:{list,create,update,delete}` |
| `70600` | `70000` | `C` | 留资线索 | `/ext/portal/leads` · `ext/portal/leads/index` | `ext:portal:lead:list` |
| `70601` ~ `70605` | `70600` | `F` | 线索查询/详情/跟进分配/删除/导出 | — | `ext:portal:lead:{list,detail,follow,delete,export}` |

*(共 37 条确定性种子，全部位于 `70000 ~ 70605` 内；媒体上传端点受任意写入权限 OR 放行，草稿预览端点受 `ext:portal:preview:create` 或内容/文档编辑权限 OR 放行，留资选人端点 `/admin/ext/portal/recipients` 受 `ext:portal:site:update` 或 `ext:portal:lead:follow` OR 放行。)*

---

### 4.3 多租户安全站点解析链、双实时门控与域名不变量

1. **可信主机名与兜底码提取（Web 边界 `PortalHostExtractor`）**：
   - 仅在 Web Controller 边界提取 `PortalRequestContext(normalizedHost, siteCode, explicitLocale, previewToken, clientIp)`，严禁将 `HttpServletRequest` 传入 Service/Support 包（受 ArchUnit 规则 45 守护）；
   - 当物理对端 IP（`request.getRemoteAddr()`）命中 `ateng.boot.web.trusted-proxies`（含回环地址及配置的网关/反代/SSR 网桥 CIDR）时，按 **`X-Portal-Host` ➔ `X-Forwarded-Host` 逗号首项 ➔ `Host`** 顺序取主机名；否则仅取原生 `Host`；
   - 主机名归一化：去空白、转小写 `Locale.ROOT`、剥离 `:port`（兼容 IPv6 方括号检测并拒绝）与尾点 `.`，拒绝含控制字符、空白或 `/` 的非法值；
   - 兜底站点码取自 `X-Portal-Site-Code` 请求头或 `?siteCode=` 查询参数，仅在域名未命中且 `allowSiteCodeFallback = true` 时启用，且严格校验正则 `^[a-z0-9][a-z0-9_-]{1,31}$`。
2. **`PortalSiteResolver` 解析与双实时门控**：
   - **完全忽略入站 `TenantContextHolder`**（规避单体 `@Anonymous` 登录态串染）；
   - `ateng.solid.tenant.enabled == false`（默认单租户）：直接锁定 `siteTenantId = 0L`，读取平台默认站点；
   - `ateng.solid.tenant.enabled == true`（多租户多站点）：
     1. 若携带合法 `normalizedHost`，先查域名缓存 `portal:domain:{normalizedHost}`（L1 30s + L2 10m + 负缓存 60s），未命中经 `TenantContextHolder.runWithoutTenant` 查询 `ext_portal_site_domain`（仅限 `status = 1`）；
     2. 若域名未命中且 `allowSiteCodeFallback == true` 且携带 `siteCode`，经 `TenantContextHolder.runWithoutTenant` 按 `ext_portal_site.site_code` 精确反查（同时支持 `site_code` 对齐 `tenant_code`）；
     3. 均未命中则直接抛 `131001`（HTTP `404`，绝不回落租户 `0`）；
     4. 对非平台租户（`siteTenantId != 0`）**每次实时校验**（严禁缓存在门户 L1）：
        - `remoteTenantService.isTenantAvailable(siteTenantId)` 为 `false` ➔ 抛 `131003`（HTTP `404`）；
        - `remoteExtensionService.resolveTenantGrantedExtensions(siteTenantId, List.of("portal"))` 不含 `"portal"` ➔ 抛 `131003`（HTTP `404`）；
     5. 检查站点自身 `status == 0`（维护下线）：若未携带归属该站点的有效 `previewToken`，抛 `131002`（HTTP `503` 维护态）；
     6. 解析目标语种：优先取显式 `?locale=` / `X-Locale`，若显式值不在 `enabled_locales_json` 内直接抛 `131004`（HTTP `404`）；未显式指定则取 `site.default_locale`；
     7. 后续全部业务查询与写入强制在 `TenantContextHolder.runWithTenant(String.valueOf(siteTenantId), ...)` 栈帧内执行。
3. **域名绑定与主域名原子不变量**：
   - 入库域名严格校验 RFC 1035/1123 FQDN（至少两段、总长 `<= 253`、每标签 `1~63` 字符、禁通配符 `*`/协议/端口/路径/纯 IP/`localhost`）；`.test`/`.local` 后缀仅当 `allowLocalTestDomains = true` 时放行，否则抛 `131005`；
   - 站点绑定首个域名自动设 `is_primary = 1` 并回写 `ext_portal_site.primary_domain`；切换主域名在单事务内原子翻转原主/新主、更新 `primary_domain` 并递增 `site_version`；
   - 删除域名时，若目标为当前主域名且站点下还存在其他域名，拒绝删除并抛 `131006`；若为最后一条域名则物理删除并将 `primary_domain` 置空 + 递增 `site_version`；
   - 每次域名增删改在 `afterCommit` 清理 L2 域名缓存并经 Redis Pub/Sub 广播全集群清 L1（无 Redis 退化清本机 L1）。

---

### 4.4 公开 `/portal/**` 12 端点精确契约、预览、缓存与异步引擎

全部公开方法位于 `PortalPublicController` / `PortalLeadPublicController`，方法级强制标注 `@Anonymous`：

| 序号 | 方法与路径 | 核心查询/请求参数 | 响应载荷与缓存/安全头策略 |
| :-: | :--- | :--- | :--- |
| 1 | `GET /portal/bootstrap` | `?locale=`、`?siteCode=`、`?previewToken=` | 返回 `PortalBootstrapVO`：站点品牌（名称/标语/Logo/暗色 Logo/Favicon/主题色/默认配色模式）、`primaryDomain`、`siteCode`、`defaultLocale`、`enabledLocales`、`currentLocale`、备案号与外链、联系方式与社媒、页头/页脚 2 级导航树、`leadEnabled`、`leadCaptchaEnabled`、`siteVersion`、`previewMode`。正常态强 `ETag`/`304` + `Cache-Control: public, max-age=60, stale-while-revalidate=300` + `Vary: Host, X-Portal-Host, X-Portal-Site-Code, X-Locale`；预览态 `Cache-Control: private, no-store` |
| 2 | `GET /portal/home` | `?locale=`、`?siteCode=`、`?previewToken=` | 返回 `PortalHomeVO`：`siteVersion`、`previewMode`、`blocks: List<PortalHomeBlockVO>`（按 `sort` 升序；正常态仅返回 `PUBLISHED && enabled=1`，`HOME` 预览态额外包含 `DRAFT && enabled=1`；区块缺译回退 `default_locale`；服务端对 `products_showcase`/`cases_showcase`/`news_showcase` 直接内嵌装配好的精选条目摘要卡片列表，消除 SSR 瀑布流请求）。缓存头同上 |
| 3 | `GET /portal/pages/{slug}` | `?locale=`、`?siteCode=`、`?previewToken=` | 品牌自定义单页（等价 `entryType=PAGE`），返回 `PortalEntryDetailVO`（含 Markdown 正文、SEO 元数据、更新时间；缺译返回 `404`；`ENTRY` 预览令牌可绕过未发布态）。缓存头同上 |
| 4 | `GET /portal/entries` | `entryType`（支持单个或逗号组合如 `NEWS,NOTICE`）、`categoryId`/`categoryCode`、`featured`、`keyword`、`locale`、`current`、`size`（上限 `50`） | 返回 `PageResult<PortalEntryCardVO>`（仅已发布且含目标语种译文，置顶优先 + `sort` + `publishTime DESC`，含已解析封面图 URL、分类名与本地化扩展摘要）。强 `ETag`/`304`（含查询条件哈希 + `siteVersion`） |
| 5 | `GET /portal/entries/{entryType}/{slug}` | `?locale=`、`?siteCode=`、`?previewToken=` | 返回 `PortalEntryDetailVO`：主属性、规范 Markdown 正文、本地化 `extraI18n`（产品规格/案例指标/标签）、已装配的关联案例/关联产品/关联下载摘要、同分类/同类型上下篇与延伸阅读、`viewCount`。正常访问触发异步阅读数 `+1`（不破缓存）；`ENTRY` 预览态强制 `private, no-store` 且不计阅读数 |
| 6 | `GET /portal/docs/tree` | `?locale=`、`?siteCode=` | 返回 `List<PortalDocTreeNodeVO>`：多级文档分类树 + 各分类下已发布且含目标语种译文的文档轻量节点（`id`/`slug`/`title`/`sort`），支撑三栏帮助文档左树与上下篇定位。强 `ETag`/`304` |
| 7 | `GET /portal/downloads` | `categoryId`/`categoryCode`、`keyword`、`locale`、`current`、`size` | 返回 `PageResult<PortalDownloadVO>`（仅 `status=1`，含多语标题/摘要、文件扩展名/大小、版本标签、封面图 URL 与当前下载数）。强 `ETag`/`304` |
| 8 | `GET /portal/downloads/{id}/url` | `?siteCode=` | 返回 `Result<PortalDownloadUrlVO>`（`{ id, url, fileName, fileExt, fileSize, downloadCount, presigned, expiresInSeconds }`，非 HTTP `302`）；配 `public-base-url` 返回 CDN 直链，否则签发 30m `attachment` 预签名地址；叠加 60s 单 IP 同资源去重计数异步累加。`Cache-Control: private, no-store` |
| 9 | `GET /portal/search` | `keyword`（`1~64` 字符）、`entryType`（可选限定范围）、`locale`、`current`、`size`（上限 `50`） | 跨 **`PRODUCT` / `CASE` / `NEWS` / `NOTICE` / `DOC`** 5 类聚合检索，默认走双库 ANSI `LIKE #{pattern} ESCAPE '!'`（底层抽象 `PortalSearchEngine` 接口便于扩展全文索引），强制 `Cache-Control: private, no-store` |
| 10 | `GET /portal/sitemap-data` | `?siteCode=` | 返回 `PortalSitemapDataVO`：`primaryDomain`、`defaultLocale`、`enabledLocales`、各已发布条目精简元组 `{ entryType, slug, availableLocales[], updateTime }`（零反射入站 Host，仅用 `primaryDomain`）。强 `ETag`/`304` |
| 11 | `GET /portal/captcha` | `?siteCode=` | 校验 `lead.enabled && lead.captchaEnabled` 后，调用 `captchaTemplate.generate("pl_" + siteTenantId)` 返回 `{ captchaKey, imageBase64, expireSeconds }`（与后台登录 `captcha:<key>` 及跨租户站点 100% Redis 物理隔离）。`Cache-Control: private, no-store` |
| 12 | `POST /portal/leads` | JSON 体：`leadType`、`productSlug`、`contactName`、`companyName`、`phone`、`email`、`requirement`、`sourcePage`、`sourceLocale`、`utmSource`/`utmMedium`/`utmCampaign`、`websiteTrap`、`captchaKey`、`captchaCode` | 标注 `@RateLimiters`（短窗 `3次/60s` + 长窗 `20次/3600s` 按 IP）+ `@Idempotent(prefix = "portal:lead:", timeout = 10)`；若 `websiteTrap` 非空直接返回静默假成功 `{ leadId: 雪花伪ID, createdAt }`（不落库、不发通知）；否则校验手机与邮箱至少填一项（双填均校验格式）、校验 `contact_hash` 同目标 `3次/小时` 防轰炸、校验 `scene="pl_"+siteTenantId` 验证码（失败抛 `131012` 并自动焚毁）；确定性加密落库 + 写首条 `ext_portal_lead_log(CREATE)`，`afterCommit` 异步弱联动 `NoticeSendService` 与 `MessageSendService`。`Cache-Control: private, no-store` |

- **定时发布引擎（`ExtPortalSchedulePublishJob`）**：每 `60s` 运行，经可选 Redisson 短锁防集群重复扫表（无 Redis 单机直接执行），跨租户分批扫描 `status='SCHEDULED' AND publish_time <= now`（每批 `100` 条），按 `tenantId` 分组前置校验 `isTenantAvailable(tenantId)` 与套餐 `portal` 授权（停用/失权租户跳过不发布），通过条件 CAS `UPDATE ... SET status='PUBLISHED' WHERE id=? AND status='SCHEDULED'` 推进发布，批尾按租户递增一次 `site_version` 并触发 `afterCommit` L2 刷写 + Pub/Sub 清 L1。
- **异步计数刷库引擎（`ExtPortalCounterFlushJob`）**：有 Redis 时走 `HINCRBY portal:counter:entry:{tenantId}` / `portal:counter:download:{tenantId}`，每 `60s` 经原子提取/加锁分批 `UPDATE ... SET view_count = view_count + #{delta}` 回写 DB；单机无 Redis 自动退化为有界 `ConcurrentHashMap` 累加器定时刷库（应用关闭 `@PreDestroy` 尽量兜底刷一次）。

---

### 4.5 管理端 `/admin/ext/portal/**` 契约、双轨上传、强校验与弱联动 SPI

全部管理端控制器方法严禁标注 `@Anonymous`，严格使用当前工作租户（支持平台超管受控切换视角），且涉及 Markdown 与 JSON 写请求的方法统一标注 `@XssIgnore`：

1. **站点配置、域名与导航（`PortalSiteAdminController`）**：
   - `GET /admin/ext/portal/site`（首次进入非平台租户自动懒初始化站点）、`PUT /admin/ext/portal/site`（`@XssIgnore`，更新基础品牌、多语种、备案、留资触达配置，递增 `site_version` 并记录 `AuditDiffService` `PORTAL_SITE`）；
   - `GET /admin/ext/portal/domains`、`POST /admin/ext/portal/domains`、`PUT /admin/ext/portal/domains/{id}/primary`、`PUT /admin/ext/portal/domains/{id}/status`、`DELETE /admin/ext/portal/domains/{id}`（严守主域名防误删不变量，记录 `AuditDiffService` `PORTAL_DOMAIN`，`afterCommit` 刷 L2 + Pub/Sub 清 L1）；
   - `GET /admin/ext/portal/navs`（按 `HEADER`/`FOOTER` 返回 2 级树）、`POST /admin/ext/portal/navs`、`PUT /admin/ext/portal/navs/{id}`、`PUT /admin/ext/portal/navs/reorder`、`DELETE /admin/ext/portal/navs/{id}`（删父前校无子、层级 `<= 2`、URL 协议白名单，递增 `site_version`）。
2. **首页 10 类受控区块与草稿预览令牌（`PortalBlockAdminController`）**：
   - `GET /admin/ext/portal/blocks`、`GET /admin/ext/portal/blocks/{id}`、`POST /admin/ext/portal/blocks`（`@XssIgnore`）、`PUT /admin/ext/portal/blocks/{id}`（`@XssIgnore`）、`PUT /admin/ext/portal/blocks/{id}/publish`、`PUT /admin/ext/portal/blocks/{id}/enabled`、`PUT /admin/ext/portal/blocks/reorder`、`DELETE /admin/ext/portal/blocks/{id}`（物理删同步清 `page_block_i18n`，记录 `AuditDiffService` `PORTAL_BLOCK`）；
   - **10 类区块强校验器（`PortalBlockSchemaValidator`）**：严格限定 `blockType ∈ {hero, stats, features, products_showcase, cases_showcase, logo_wall, testimonials, news_showcase, faq, cta_banner}`，限制 `config_json` 与单语种 `content_json` 各 `<= 64KB`，校验核心必填键与数组上限（`stats <= 6`、`features <= 12`、`logo_wall <= 36`、`testimonials <= 12`、`faq <= 30`），并对全站所有 URL 字段强制协议白名单（站内相对路径 `/...` 禁 `//` 或 `https://`/`http://`，媒体仅本租户 `objectKey` 或无签名参数 `https://`，永久封禁 `javascript:`/`data:`/`vbscript:`）；
   - `POST /admin/ext/portal/preview-token`：入参 `{ targetType: "HOME" | "ENTRY", targetId?: string }`，签发 10 分钟高熵只读令牌 `ptk_<32字节Base64URL>`（绑定 `tenantId + targetType + targetId`，有效期内可重复刷新，返回 `{ previewToken, expireAt, suggestedPath }`）。
3. **分类与统一 6 类内容 / 帮助文档（`PortalCategoryAdminController`、`PortalEntryAdminController`、`PortalDocAdminController`）**：
   - 分类：`GET /admin/ext/portal/categories`（按 `entryType` 支持平铺或树形返回）、`POST`、`PUT /{id}`、`DELETE /{id}`（删除前校验无子分类且无关联未删条目/下载，否则抛 `131008`）；
   - 统一内容（承接 `PAGE`/`PRODUCT`/`CASE`/`NEWS`/`NOTICE`，权限 `ext:portal:entry:*`）：`GET /admin/ext/portal/entries/page`、`GET /{id}`（返回主表 + 全语种译文列表）、`POST`（`@XssIgnore`）、`PUT /{id}`（`@XssIgnore`）、`PUT /{id}/publish`（立即发布或设 `SCHEDULED` 定时发布，校验定时时间晚于当前时间）、`PUT /{id}/offline`、`DELETE /{ids}`；记录发布/定时/下线/删除至 `AuditDiffService` `PORTAL_ENTRY`；
   - 帮助文档独立边界控制器（固定 `entryType = DOC`，权限 `ext:portal:doc:*`，与内容管理共用领域服务）：`GET /admin/ext/portal/docs/tree`、`GET /admin/ext/portal/docs/{id}`、`POST /admin/ext/portal/docs`（`@XssIgnore`）、`PUT /admin/ext/portal/docs/{id}`（`@XssIgnore`）、`PUT /admin/ext/portal/docs/{id}/publish`、`PUT /admin/ext/portal/docs/{id}/offline`、`DELETE /admin/ext/portal/docs/{id}`。
4. **双轨媒体与公开资料上传下载管理（`PortalMediaAdminController`、`PortalDownloadAdminController`）**：
   - **公开图片上传（上限 `5MB`，标准 Multipart）**：`POST /admin/ext/portal/media/upload`（`MultipartFile file` + `folder ∈ {site, block, entry, doc, download}`），独立 `StorageGuard` 严格魔数校验仅放行 `jpg/jpeg/png/webp/gif/ico`（**永久封禁 `.svg`**，误传抛 `131020`），写入 `public/{tenantId}/portal/media/{folder}/{uuid}.{ext}`（`publicRead = true`），返回 `{ objectKey, previewUrl, fileSize, mimeType }`；
   - **公开资料原始流直传（上限 `50MB`，零放大全局 Multipart）**：`PUT /admin/ext/portal/downloads/upload`（`consumes = MediaType.APPLICATION_OCTET_STREAM_VALUE`，查询参数 `fileName`，校验 `Content-Length` 与有界流限长 `<= 50MB`），流式落受控临时文件 ➔ 独立 `StorageGuard` 严格魔数校验白名单 `pdf/docx/xlsx/pptx/zip` ➔ `StorageOperations.upload` 写入 `public/{tenantId}/portal/downloads/{uuid}.{ext}`（`publicRead = true`）➔ `finally` 删除临时文件，返回 `{ objectKey, fileName, fileExt, fileSize, previewUrl }`；
   - **资料台账 CRUD**：`GET /admin/ext/portal/downloads/page`、`GET /{id}`、`POST`、`PUT /{id}`、`PUT /{id}/status`、`DELETE /{ids}`（更新替换文件或软删记录后 `afterCommit` 异步清理本租户不再被引用的旧对象键）。
5. **留资线索、脱敏选人与 Fesod 导出（`PortalLeadAdminController`）**：
   - `GET /admin/ext/portal/leads/page`（支持按状态、线索类型、跟进人、时间区间、公司/姓名模糊匹配，及按完整手机号/邮箱经确定性加密精确匹配；列表出参 `phone`/`email` 经 `@FieldSensitive` 脱敏）；
   - `GET /admin/ext/portal/leads/{id}`（详情按 `ADR-0007` 返回明文手机/邮箱 + 完整 `logs: List<PortalLeadLogVO>` 跟进时间线）；
   - `POST /admin/ext/portal/leads/{id}/follow`（更新状态流转、指派跟进人前经 `RemoteRecipientService` 校验属于当前租户且在职正常、只追加写入 `ext_portal_lead_log`）；
   - `DELETE /admin/ext/portal/leads/{ids}`；
   - `GET /admin/ext/portal/leads/export`（Fesod 流式导出，导出列标注 `@ExcelSensitive` 脱敏，硬上限 `10,000` 行）；
   - `GET /admin/ext/portal/recipients`（委托 `RemoteRecipientService` 查询本租户在职正常员工精简选项供站点留资接收人与线索跟进人选择，零直查 `sys_user` 表）。
6. **三项零编译耦合弱联动 SPI（均经 `ObjectProvider<*>` 注入并自带 `Noop` 退避）**：
   - `NoticeSendService`：新留资提交 `afterCommit` 后向 `site.lead_notify_user_ids_json` 列表推送站内信（体裁 `MESSAGE`，含线索摘要与直达 `/ext/portal/leads` 跳转链接）；
   - `MessageSendService`：当站点配置了 `lead_message_template_code` 与接收目标时，调用 `sendAfterCommit` 推送邮件/企微/钉钉/飞书告警；
   - `AuditDiffService`：记录 `PORTAL_SITE`、`PORTAL_DOMAIN`、`PORTAL_BLOCK`、`PORTAL_ENTRY` 4 类核心治理动作的前后字段级 Diff。

---

### 4.6 业务错误码精确清单（`ExtPortalResultCode`，独占段 `131000 ~ 131999`，精确 24 项）

| 错误码 | 枚举名 | HTTP 状态 | 业务语义 |
| :---: | :--- | :---: | :--- |
| `131001` | `PORTAL_SITE_NOT_FOUND` | 404 | 门户站点不存在或域名未绑定 |
| `131002` | `PORTAL_SITE_MAINTENANCE` | 503 | 门户站点处于维护下线状态 |
| `131003` | `PORTAL_TENANT_UNAVAILABLE` | 404 | 站点所属租户已停用、过期或未授权门户套餐 |
| `131004` | `PORTAL_LOCALE_NOT_ENABLED` | 404 | 请求语种未在当前站点启用 |
| `131005` | `PORTAL_DOMAIN_INVALID_OR_OCCUPIED` | 400 | 域名格式非法、命中禁绑规则或已被其他站点占用 |
| `131006` | `PORTAL_PRIMARY_DOMAIN_DELETE_FORBIDDEN` | 400 | 站点存在其他已绑域名时禁止直接删除主域名 |
| `131007` | `PORTAL_BLOCK_SCHEMA_INVALID` | 400 | 首页区块类型不在白名单内或结构/容量校验未通过 |
| `131008` | `PORTAL_CATEGORY_IN_USE` | 400 | 分类存在子分类或关联未删内容/下载资源禁止删除 |
| `131009` | `PORTAL_ENTRY_SLUG_DUPLICATE` | 409 | 同类型下内容 Slug 已存在 |
| `131010` | `PORTAL_ENTRY_NOT_FOUND` | 404 | 内容条目不存在、未发布或缺少目标语种译文 |
| `131011` | `PORTAL_ENTRY_PUBLISH_STATE_INVALID` | 400 | 定时发布时间不晚于当前时间或状态不允许该流转 |
| **`131012`** | **`PORTAL_LEAD_CAPTCHA_INVALID`** | **400** | **留资图形验证码错误或已失效（与已签收原型严格锁定一致）** |
| `131013` | `PORTAL_LEAD_DISABLED` | 403 | 门户商务留资功能已关闭 |
| `131014` | `PORTAL_LEAD_CONTACT_REQUIRED` | 400 | 联系电话与企业邮箱不可同时为空 |
| `131015` | `PORTAL_LEAD_CONTACT_RATE_LIMITED` | 429 | 同一联系方式短时间内提交过于频繁 |
| `131016` | `PORTAL_LEAD_STATE_INVALID` | 400 | 留资线索不存在或跟进状态流转非法 |
| `131017` | `PORTAL_LEAD_ASSIGNEE_INVALID` | 400 | 所选跟进人或通知接收人不在当前租户或已停用 |
| `131018` | `PORTAL_PREVIEW_TOKEN_INVALID` | 403 | 草稿预览令牌无效、已过期或与目标不匹配 |
| `131019` | `PORTAL_DOWNLOAD_NOT_FOUND` | 404 | 公开资料不存在或已下线 |
| `131020` | `PORTAL_MEDIA_TYPE_NOT_ALLOWED` | 400 | 上传文件类型不在白名单内或触发裸 SVG / 魔数拦截 |
| `131021` | `PORTAL_MEDIA_SIZE_EXCEEDED` | 400 | 上传图片超过 `5MB` 或公开资料超过 `50MB` 上限 |
| `131022` | `PORTAL_URL_POLICY_VIOLATED` | 400 | 链接协议非法（禁 `javascript:`/`data:`/`//`）或禁止持久化临时预签名地址 |
| `131023` | `PORTAL_NAV_CONSTRAINT_VIOLATED` | 400 | 导航节点存在子节点禁止删除或超出 2 级层级上限 |
| `131024` | `PORTAL_SITE_CODE_INVALID_OR_DUPLICATE` | 400 | 站点编码格式非法或已被其他站点占用 |

---

### 4.7 Cloud 三壳网关三源防线、配置围栏、脱敏清单与架构守卫

1. **三壳配置与操作日志脱敏**：
   - `ateng-solid-bootstrap/src/main/resources/application{,-dev,-test,-local.example}.yml`、`ateng-solid-cloud-system/src/main/resources/application{,-local.example}.yml` 及 `deploy/nacos/ateng-solid-cloud-system.yaml` 均在 `# === EXT:PORTAL_CFG:START/END ===` 围栏内声明 `ateng.solid.ext.portal.*` 默认基线（`SOLID_EXT_PORTAL_ENABLED:false`；`dev`/`test` 激活 `allow-site-code-fallback: true` 与 `allow-local-test-domains: true`）；
   - `bootstrap`、`cloud-auth`、`cloud-system` 三壳 `operate-log.default-exclude-params` 追加 `captchaCode`、`websiteTrap`、`previewToken`（原有 `phone`/`email` 已在脱敏基线内）；
   - 根仓 `deploy/compose/{compose.yaml,compose.cloud.yaml,.env.example}` 同步预置 `EXT:PORTAL_COMPOSE` 后端环境变量开关围栏（`portal-web` 容器服务编排与 `profiles: ["portal"]` 留归 `Spec 14D`）。
2. **Cloud 网关三源路由同步**（`cloud-gateway/application.yml`、`deploy/nacos/ateng-solid-cloud-gateway.yaml`、`deploy/nacos/gateway-routes.json`，全部包裹 `# === EXT:PORTAL_CFG:START/END ===`）：
   - `solid-ext-portal-public-write`：`uri: lb://ateng-solid-cloud-system`、`order: -10`、`Path=/portal/leads/**,/portal/captcha`、`response-timeout: 15000`、`RequestRateLimiter(key-resolver: "#{@ipKeyResolver}", replenishRate: 5, burstCapacity: 15)`；
   - `solid-ext-portal-public-read`：`uri: lb://ateng-solid-cloud-system`、`order: 0`、`Path=/portal/**`、`response-timeout: 15000`、`RequestRateLimiter(key-resolver: "#{@ipKeyResolver}", replenishRate: 60, burstCapacity: 120)`；
   - `solid-ext-portal-admin`：`uri: lb://ateng-solid-cloud-system`、`order: 0`、`Path=/admin/ext/portal/**`、`response-timeout: 60000`（承接 `50MB` 公开资料原始流直传）；
   - 三处安全白名单同步追加 `/portal/**`（包裹 `# === EXT:PORTAL_CFG:START/END ===`）：
     - `sa-token.anonymous-only-paths`（清洗误带 `satoken-admin`/`satoken-app` 并签发内部 `Same-Token`）；
     - `crypto.exclude-paths`；
     - `sign.exclude-paths`；
   - **安全禁令**：严禁将 `/portal/**` 加入网关 `tenant.allow-header-paths` 或下游 `allow-anonymous-header-paths`。
3. **静态架构守卫与错码锁**：
   - `ArchitectureGuardTest` 接续新增 **规则 44 ~ 47**：
     - **规则 44**：`io.github.atengk.solid.ext.portal..` 严禁依赖其他任何 `io.github.atengk.solid.ext.*` 包；
     - **规则 45**：`ext-portal` 非 Web 边界包（`service`/`support`/`mapper`/`job`/`cache`/`search`/`excel`）严禁依赖 `jakarta.servlet..`；
     - **规则 46**：所有映射 `/portal/**` 的控制器方法必须显式标注 `@Anonymous`，所有映射 `/admin/ext/portal/**` 的控制器类与方法严禁标注 `@Anonymous`；
     - **规则 47**：`ext-portal` 公开读取与留资服务类严禁直接调用 `TenantContextHolder.getTenantId()`（强制统一经 `PortalSiteResolver` 解析并以 `runWithTenant` 隔离）；
   - `ResultCodeSegmentTest` 增补 `ExtPortalResultCode` 独占校验：码段 `131000 ~ 131999` 零外部占用、枚举精确 24 项零越界碰撞。

---

### 4.8 双轨管理端 1:1 六视图治理面（零共享前端源码）

在 `ateng-solid-admin-web/src/modules/ext-portal/` 与 `ateng-solid-admin-web-vben/apps/web-solid/src/modules/ext-portal/` 各自新增自发现模块（零修改内核布局与路由框架，两套前端间零私有共享源码）：

- **纯 Markdown 编辑器双端对齐**：
  - `ateng-solid-admin-web`：在 `package.json` 增装已正式发版锁定的 **`@atengk/editor-vue@^1.3.0`**，封装 `PortalMarkdownEditor.vue` 锁定 `v-model:markdown`、源码视图切换、表格/代码块支持及内置图片粘贴拖拽上传直连 `POST /admin/ext/portal/media/upload`（`5MB` 前端前置校验 + 拦截 `.svg`）；
  - `ateng-solid-admin-web-vben`：零新增外部 npm 依赖，基于 Monorepo 已内置的 `markdown-it` + `dompurify` + `@tailwindcss/typography` 封装 `portal-markdown-editor.vue` 双栏同步实时预览 Markdown 编辑器（含快捷工具栏、图片按钮/粘贴直传 `POST /admin/ext/portal/media/upload`、暗黑模式自适应）。
- **双端统一上传组件**：
  - `PortalMediaUploader`（图片上传走 `POST /admin/ext/portal/media/upload`，仅持久化 `objectKey`，展示 `previewUrl`）；
  - `PortalDownloadUploader`（公开资料直传走 `PUT /admin/ext/portal/downloads/upload`，原始二进制 `application/octet-stream` + `fileName` 查询参数，前端前置校验 `50MB` 与 `pdf/docx/xlsx/pptx/zip` 白名单）。
- **1:1 六大治理视图（全部按 `ext:portal:*` 细粒度权限门控按钮与操作）**：
  1. **站点配置（`ext/portal/site/index`，`70100`）**：分「基础品牌与多语」「备案与留资触达」「独立域名绑定」「页头/页脚导航树」四标签页；支持站点上线/维护切换、动态主色选择、Logo/Favicon 上传、留资接收人多选（调 `/admin/ext/portal/recipients`）、域名绑定/设为主域名/解绑（主域名在存在他域时禁删并给清晰提示）、2 级导航树增删改排。
  2. **首页编排（`ext/portal/blocks/index`，`70200`）**：左侧/主区一维区块列表（展示 10 类 `blockType` 语义徽标、草稿/已发布状态、显隐开关、上移/下移/排序保存、快速发布与删除），点击打开右侧强类型表单抽屉按 `blockType` 动态渲染对应配置项（含多语种标签页切换）；顶部提供「一键草稿预览」调用 `POST /admin/ext/portal/preview-token(HOME)` 复制/展示预览令牌与路径。
  3. **内容管理（`ext/portal/entries/index`，`70300`）**：顶部 5 业务类型 Tab（产品方案 / 客户案例 / 新闻资讯 / 企业公告 / 品牌单页）+ 右上角「分类管理抽屉」；主表支持按分类/状态/推荐/置顶/关键词筛选；编辑抽屉支持多语种切换编辑（标题/摘要/SEO/`PortalMarkdownEditor` 正文）与按内容类型动态展示的扩展字段（产品本地化规格表 + 关联案例/下载多选；案例客户名 + 量化指标卡 + 关联产品；新闻/公告标签与来源），支持即时发布、定时发布时间选择、下线与一键生成单篇 `ptk_` 草稿预览。
  4. **帮助文档（`ext/portal/docs/index`，`70400`）**：左右分栏布局——左栏多级文档目录树（增删改排目录节点 + 展示各目录下文档列表），右栏直接承载选中文档的多语种信息、排序、发布/下线/定时操作、`PortalMarkdownEditor` 编辑与一键草稿预览。
  5. **资料下载（`ext/portal/downloads/index`，`70500`）**：分类筛选 + 资料台账表（封面、多语标题、文件类型/体积、版本标签、实时下载数、上下线状态）；新增/编辑弹窗集成 `PortalDownloadUploader` `50MB` 原始流直传。
  6. **留资线索（`ext/portal/leads/index`，`70600`）**：筛选栏（状态、线索类型、跟进人、公司/姓名、完整手机号或邮箱精确检索、提交时间段）；列表展示 `@FieldSensitive` 脱敏手机/邮箱与状态语义徽标；支持导出脱敏 Excel（Fesod Blob 双态嗅探）、点击打开详情抽屉查看明文联系方式与只追加跟进时间线，并在抽屉内指派跟进人、切换状态与新增跟进备注。

---

## 5. 测试决策 (Testing Decisions)

严格聚焦公开接口契约与外显可观测行为，分三层高信噪比测试接缝落地离线自动化验证：

1. **接缝一（主接缝）：后端单体 HTTP MockMvc 与双库 Flyway 集成测试（`ateng-solid-bootstrap`）**
   - `ExtPortalLifecycleAndSiteSecurityIntegrationTest`：验证单开关关闭零装配、MySQL/PostgreSQL 双库 Flyway `300` 迁移（12 表 + 平台默认站 `0` 骨架 + `70000~70605` 37 条幂等种子）、非平台租户首次进后台懒初始化、单体 `@Anonymous` 登录态串染免疫（管理员已登录态访问 `/portal/**` 绝不串租户）、可信代理 `X-Portal-Host` / `X-Portal-Site-Code` 优先级与非授信忽略转发头、停用租户实时拦截 `131003`、套餐摘除 `portal` 实时拦截 `131003`、未知域名 `131001` 零回落租户 `0`、站点维护态 `131002` 与主域名存在他域禁删 `131006`、以及 `ExtPortalProdFailFastGuard` 4 项生产熔断正反双态；
   - `ExtPortalCmsPreviewAndSearchIntegrationTest`：验证 10 类区块强校验与 URL 安全白名单（拦截 `javascript:`/`data:`/`//`/预签名 URL）、双层 `extra_json`/`extra_i18n_json` 存储与详情内嵌关联零瀑布流、次语种缺译严格过滤（列表隐藏、详情 `404`）与未启用语种 `131004`、页壳/区块缺译回退默认语种、`ptk_` 令牌覆盖 `HOME`/`ENTRY` 且 10 分钟内可重复刷新并强制 `private, no-store`、定时发布每 60s 租户门控 CAS 推进与递增 `site_version`、强 `ETag`/`304` 与变更刷新、双库 ANSI `LIKE ESCAPE '!'` 5 类聚合检索、以及 `AuditDiffService` 4 域弱联动；
   - `ExtPortalMediaDownloadAndLeadAntiSpamIntegrationTest`：验证图片 `5MB` Multipart 校验与裸 `.svg` 拦截 `131020`、公开资料 `50MB` `application/octet-stream` 有界原始流魔数校验直传、`/portal/downloads/{id}/url` 30m 预签名降级与 60s 同 IP 去重异步计数刷库、留资五层防刷（`scene="pl_"+tenantId` 验证码隔离与错码 `131012`、手机/邮箱至少一项、蜜罐静默假成功不落库不发通知、`contact_hash` 同目标小时频控 `131015`、`@Idempotent` 防抖、确定性加密精确检索与列表 `@FieldSensitive` 脱敏、详情明文、跟进人同租户校验 `131017`、Fesod `@ExcelSensitive` 导出、以及 `NoticeSendService`/`MessageSendService` 弱联动与 `Noop` 退避）。
2. **接缝二：Cloud 网关/系统壳、配置三源与静态架构守卫测试**
   - 新增 `CloudGatewayExtPortalContractTest`、`CloudGatewayExtPortalRouteIntegrationTest`（验证读写分离限流路由、管理端 `60s` 超时、`anonymous-only-paths` 剥离 `satoken-admin` + 签发 `Same-Token`、严禁开放匿名 `X-Tenant-Id`、以及 `crypto`/`sign` 排除与 `304` 透传）与 `CloudSystemExtPortalEnabledIntegrationTest`；
   - 同步扩充 `GatewayYamlBaselineTest`、`CloudConfigTemplatesContractTest`（三源路由与三壳操作日志脱敏清单校验）、`ArchitectureGuardTest`（规则 44 ~ 47 + 违例样本自检）与 `ResultCodeSegmentTest`（锁定 `131000~131999` 精确 24 项零碰撞）。
3. **接缝三：双轨管理端离线 Vitest 单测（仅桩化 HTTP 契约层）**
   - `ateng-solid-admin-web`：新增 `extPortalViews.spec.ts` 覆盖 6 视图核心渲染、权限按钮显隐、主域名防误删提示、10 类区块抽屉校验、Markdown 编辑器图片 `.svg` 拦截、资料 `50MB` 原始流上传与线索跟进/导出交互，并更新 `extensionArchitecture.spec.ts`；
   - `ateng-solid-admin-web-vben`：新增 `ext-portal.spec.ts` 1:1 对称覆盖 6 视图契约、`markdown-it` 双栏编辑器安全渲染与交互。

---

## 6. 明确非目标 (Out of Scope)

1. **不在本期创建 `ateng-solid-portal-web` 独立前端仓库或编写 React Router v8 SSR 代码**：归属 `Spec 14B` 与 `Spec 14C`。
2. **不在本期修改任何上游底座仓库（`ateng-boot` / `ateng-cloud` / `ateng-ui`）源码**：已实证 `v1.3.0` 正式版 100% 满足全部能力。
3. **不在本期引入 `ext-ai`、第三套 `satoken-portal` 账号体系、C 端 `ext-member` 登录态、自由画布建站器或开放式评论论坛**：均为第六阶段永久裁出项。
4. **不在本期落地根仓黑盒 `e2e/` `--suite ext-portal` / `--suite portal`、Compose `profiles: ["portal"]` 门户服务编排与脚手架脱壳 `SCHEMA_VERSION = '1.6'` 升级**：归属 `Spec 14D`（本期仅在后端与双轨管理端留齐标准 `EXT:PORTAL_CFG` 围栏）。

---

## 7. 领域词汇表草案与垂直切片工单规划

### 7.1 拟随 `ateng-solid-ext-portal` 模块落盘的领域词汇表（后续同步沉淀至 `ateng-solid-ext-portal/CONTEXT.md`）

- **门户站点 (Portal Site)**：与单个租户 1:1 绑定的独立对外官网配置聚合（`ext_portal_site`），持有全局唯一 `site_code`、在线/维护状态机与缓存乐观版本号 `site_version`。_Avoid_: 租户系统参数（`sys_config`）、多站多实例混绑。
- **权威主域名 (Primary Domain)**：站点域名表（`ext_portal_site_domain`）中标记 `is_primary = 1` 并冗余同步至站点表的规范 FQDN，作为对外 Canonical URL 与 Sitemap 绝对链接的唯一真源。_Avoid_: 直接反射入站 `Host` / `X-Forwarded-Host` 拼装绝对链接。
- **站点主机标识 (Site Host Key)**：在 Web 边界经授信代理校验并规范化提取的外网域名（`X-Portal-Host`）或受控兜底站点码（`X-Portal-Site-Code`），仅作站点反查与缓存隔离键。_Avoid_: 公网信任匿名 `X-Tenant-Id`。
- **结构化区块 (Portal Section Block)**：隶属 10 类受控白名单、持 `DRAFT`/`PUBLISHED` 状态与 `enabled` 显隐开关的首页声明式内容单元，按语言无关配置与多语种文案双表存储。_Avoid_: 自由坐标低代码画布、裸 HTML 片段。
- **门户内容条目 (Portal Entry)**：统一承载 `PAGE`、`PRODUCT`、`CASE`、`NEWS`、`NOTICE`、`DOC` 六类公开内容的领域聚合，主表管发布生命周期与语言无关关联（`extra_json`），译表管规范 Markdown 正文与本地化扩展结构（`extra_i18n_json`）。_Avoid_: 复用内部 `ext-notice` 充当官网公告、存储裸富文本 HTML。
- **草稿预览令牌 (Preview Token)**：管理端签发的 10 分钟高熵只读令牌（`ptk_`），绑定 `tenantId + targetType(HOME|ENTRY) + targetId` 且有效期内允许重复刷新，用于免暴露 `satoken-admin` 预览未发布内容与草稿区块。_Avoid_: 向公开门户传递后台会话 Token。
- **场景隔离留资验证码 (Scoped Lead Captcha)**：基于底座 `CaptchaTemplate` 并传入 `scene = "pl_" + siteTenantId` 的图形验证码，在 Redis 键空间同时物理隔离后台登录验证码与不同租户站点。_Avoid_: 复用 `/admin/auth/captcha` 或空 `scene`。
- **商机留资 (Portal Lead)**：外部匿名访客经五层防刷校验后提交的加密商务咨询记录及其不可篡改的只追加跟进时间线（`ext_portal_lead_log`）。_Avoid_: 明文落库手机号/邮箱、可编辑删改的历史跟进记录。

### 7.2 已发布垂直切片工单拓扑（`T1 ~ T6`，父单 `#456`）

- **`T1`（`#457` · `[server]` · 无阻塞可立即开工）**：落地 `ateng-solid-ext-portal` 模块骨架、双库 Flyway `300` 12 表 + 默认站 `0` 骨架 + `70000~70605` 37 条种子、`131001~131024` 错码与 `ResultCodeSegmentTest`、`prod` 4 项熔断、授信代理主机名提取与双实时租户/套餐门控、`5MB` 公共图片上传（禁裸 `.svg`）与 URL 解析器、站点/域名（主域原子切换与禁误删）/2 级导航治理、`AuditDiff` 弱联动与公开 `/portal/bootstrap` 强 `ETag`/`304`，配套 `CONTEXT.md` 与单体全链路集成测试。
- **`T2`（`#459` · `[server]` · `Blocked by #457`）**：落地 10 类受控首页区块强校验与全站 URL 白名单、分类与多级文档树、统一 6 类内容（双层 `extra_json`/`extra_i18n_json` + 独立 `ext:portal:doc:*` 权限 + `@XssIgnore` + `AuditDiff` 弱联动）、10 分钟可重复刷新 `ptk_` 草稿预览、公开 7 项内容/首页/搜索/Sitemap 端点（零瀑布流、缺译严滤、未启语种 `404`）、60s 租户门控定时发布与异步阅读计数刷库及单体集成测试。
- **`T3`（`#460` · `[server]` · `Blocked by #459`）**：落地 `50MB` 公开资料 `application/octet-stream` 原始有界流魔数校验直传、台账与旧对象异步清理、公开资料列表与 `/portal/downloads/{id}/url`（30m 预签名降级 + 60s 同 IP 去重计数）、`GET /portal/captcha`（`scene="pl_"+siteTenantId` 错码 `131012`）与 `POST /portal/leads` 五层防刷（蜜罐静默假成功、手机/邮箱至少一项确定性加密、`contact_hash` 频控、`@Idempotent`）、留资脱敏台账/明文详情/在职选人/不可篡改跟进日志/Fesod `@ExcelSensitive` 导出及 `Notice`/`Message` 弱联动与单体集成测试。
- **`T4`（`#461` · `[server]` · `Blocked by #460`）**：同步 Cloud 网关三源 3 条路由与三处安全白名单（`anonymous-only-paths` + `crypto`/`sign` 排除，禁匿名 `X-Tenant-Id`）、三壳操作日志脱敏（`captchaCode`/`websiteTrap`/`previewToken`）、根仓 Compose 后端开关围栏、`ArchitectureGuardTest` 规则 44 ~ 47 及 Cloud 网关/系统壳集成测试。
- **`T5`（`#462` · `[admin-web]` · `Blocked by #460`）**：增装 `@atengk/editor-vue@^1.3.0`，落地自研管理端 `src/modules/ext-portal/` 全部 6 视图、双轨媒体/50MB 原始流上传与离线 Vitest 视图及架构单测。
- **`T6`（`#463` · `[admin-web-vben]` · `Blocked by #460`）**：零新增外部 npm 依赖封装 `markdown-it` + `dompurify` 双栏编辑器，1:1 落地 VBen 管理端 `apps/web-solid/src/modules/ext-portal/` 全部 6 视图、双轨上传与离线 Vitest 视图单测。

> **验证门禁纪律**：遵循工作区验证时机规定，日常增量编码仅运行受影响模块最小验证，全部工单收口准备推送前统一执行全量验证门禁。
