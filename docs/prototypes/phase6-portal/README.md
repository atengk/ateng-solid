# ateng-solid 第六阶段企业门户端高保真可交互原型套件 (`phase6-portal`)

- **关联路线图**：`atengk/ateng-solid#447`（第六阶段企业官网与内容门户端架构总蓝图路线图）· `atengk/ateng-solid#453`（门户端高保真可交互 HTML 原型套件）
- **设计基线**：延续全工作区 [Precision Slate & Cobalt 设计系统](../../specs/prd/design-system.md)（默认主色 `#1D4ED8` / `#3B82F6`、独立 CSS 变量前缀 `--solid-portal-*`、品牌换色围栏与统一三阶精密基座矢量主标 [ateng-solid-mark.svg](../../assets/brand/ateng-solid-mark.svg)），严格对齐 `#451`（React Router v8 SSR / 10 类受控首页区块 / 纯 Markdown 零裸 HTML 安全管线 / 默认无前缀双语 URL）与 `#452`（1:1 租户站点 / 12 表聚合 / 五层防刷留资 / 10 分钟只读 `ptk_` 草稿预览）。
- **运行方式**：单文件零外部依赖（Zero CDN），直接在任意现代浏览器双击打开 [index.html](./index.html) 即可离线体验全部页面与多态边界（同时支持 URL 查询参数如 `?route=contact&scheme=dark&site=yunsheng` 直达指定场景）。

---

## 1. 覆盖视图与核心交互走查清单

| 类别 | 覆盖面 | 原型中触发路径 | 验证设计要点 |
| :--- | :--- | :--- | :--- |
| **品牌首页（10 类受控区块）** | `hero`（含顶部公告条与零 `opacity: 0` 直出）、`stats`、`features`、`products_showcase`、`cases_showcase`、`logo_wall`、`testimonials`、`news_showcase`、`faq`（语义 `<details>` + 全部展开/收起）、`cta_banner` 及完整双备案页脚（ICP + 公网安备） | 默认入口 `/` 或顶栏 `首页` | 验证现代企业科技官网视觉层次、去模板化克制留白、1:1 对应 10 类后端受控区块与页脚合规备案 |
| **产品与解决方案闭环** | 分类筛选列表 + 详情页（结构化参数规格表、安全 Markdown 渲染、Shiki CSS 变量双主题代码块、关联案例与关联资料下载、预填产品跳转咨询） | 顶栏 `产品与方案` ➔ 任一卡片 ➔ `咨询此方案` / `下载资料` | 验证 `ext_portal_entry(PRODUCT)` 规格与跨实体的无缝转化流 |
| **客户案例闭环** | 行业筛选列表 + 详情页（3 项量化成效指标卡、挑战与落地叙事、采用方案跳转） | 顶栏 `客户案例` ➔ 任一案例卡片 | 验证量化背书与 `tabular-nums` 数字排版秩序 |
| **新闻公告与站内全文搜索** | `NEWS` / `NOTICE` 类型切换、关键词筛选、过滤空态可操作重置、详情与延伸阅读；跨实体站内全文检索（`/search`） | 顶栏 `新闻与公告` · 右上角搜索图标 | 验证官网公告与内部 `ext-notice` 语义隔离及搜索页强制 `private, no-store` + `noindex` |
| **帮助文档与公开下载中心** | 三栏文档中心（左多级树形目录、中安全 Markdown + 代码复制、右粘性 TOC 锚点 + 上下篇）与公开资料下载中心（分类筛选与异步累加下载计数） | 顶栏 `帮助文档` · `前往公开资料下载中心` | 验证开发者文档可读性、双主题代码高亮对比度与 `objectKey` 受控下载反馈 |
| **五层防刷商务留资页** | 持续可见标签、提示置顶、失焦延迟校验（`:user-invalid` + `aria-invalid` + 实时播报）、场景隔离 SVG 图形验证码（`scene="pl_0"` / `"pl_1001"`）、隐藏蜜罐、防重提交锁定、成功回执（含 Snowflake ID 与 SPI 通知反馈） | 顶栏 `预约方案演示` · 表单右上角 `演练验证码错` / `演练 429 限流` | 1:1 走查字段校验、错误码 `131012` 刷新、HTTP `429 Retry-After` 提示及提交成功回执 |
| **品牌自定义单页** | 关于我们（`/pages/about`）与隐私政策/服务条款（`/pages/privacy`） | 顶栏 `关于我们` · 页脚 `隐私政策与服务条款` | 验证 `ext_portal_entry(PAGE)` 单页路由与法律合规可读性 |
| **SSR / SEO 协议透视抽屉** | 实时展示当前路由的 HTTP 状态码、`X-Portal-Host`、租户解析、`Cache-Control` & `Vary: Host`、`<title>`、`canonical`、`hreflang` 及转义 `<` ➔ `\u003c` 后的 JSON-LD | 顶部仿真地址栏右侧 `SSR / SEO 透视` | 验证每条路由、草稿预览态、搜索页与停用拦截页的完整真 SEO 与防投毒协议头 |
| **多态调试矩阵（底部悬浮条）** | 视口（桌面 / 平板 820 / 手机 390 含移动导航抽屉）、主题（系统 / 浅色 / 深色）、双语（`/` vs `/en-US/`）、多租户 5 态（默认站 / 租户 A 独立域名动态换色 / `ptk_` 草稿预览条 / 停用租户 404 零回落拦截 / 后端关闭 503 静态兜底品牌页） | 底部悬浮 `原型多态调试栏`（支持一键收起） | 实证校验 `Runtime Site Brand` vs `Static Fallback Brand`、响应式零横向溢出与多租户 Fail-Closed 红线 |
