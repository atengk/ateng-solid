# 第三阶段详细实施规格 — Spec 11C：移动端小程序独立建仓与小程序/H5 闭环 (`ateng-solid-mp`)

> **文档状态**：`已完成工程实施与 1:1 文档收口（T0 ~ T5 代码、40 项 /app/** 契约、全站 19 页、五步质量门禁含 9 组离线 Vitest 单测与 < 1.8MB 主包体积守卫、子仓 ADR-0001 与双仓文档均已通过并落地，正式解锁下游 Spec 11D；单体/Cloud 双态 H5 手工联调与微信开发者工具实机验证待联调窗口或 Spec 11D 闭环）`（依据 [`AGENTS.md`](../../AGENTS.md) 重型任务门禁）。
>
> **上游蓝图与决策真源**：[第三阶段总蓝图](./phase3-mobile-mini-program-blueprint.md) · [`Spec 11A`（安全接缝与会员底座）](./phase3-spec11a-security-seam-and-member.md) · [`Spec 11B`（精简示范精品商城）](./phase3-spec11b-mall.md) · [`admin-web-vben-spec.md`（治理同步参考基线）](./admin-web-vben-spec.md) · [`design-system.md`（品牌视觉令牌参考）](./prd/design-system.md) · [`ADR-0013`（移动端小程序与 C 端双层扩展架构）](../adr/0013-mobile-mini-program-and-c-end-extension-architecture.md) · [`ADR-0004`（底座零补丁与前端豁免边界）](../adr/0004-foundation-driven-framework-coevolution.md) · [`ADR-0008`（脚手架脱壳与引用计数裁剪）](../adr/0008-scaffold-customization-and-agent-handoff.md) · [`ADR-0009`（统一低冲突端口规范）](../adr/0009-unified-low-conflict-port-scheme.md) · [`contracts.md`](../agents/contracts.md) · [`documentation-specification.md`](../agents/documentation-specification.md) · [`issue-tracker.md`](../agents/issue-tracker.md) · [`domain.md`](../agents/domain.md)

---

## 1. 范围收敛、领域词汇表、克制 ADR 规划与明确非目标

### 1.1 本期交付范围（Spec 11C）

1. **独立建仓与上游基线 Detach 裁剪（M0）**：
   - 创建公开 GitHub 仓库 `atengk/ateng-solid-mp`（`main` 只读发布 + `dev` 日常开发双分支），检出至工作区同级 `ateng-solid-mp/`（已由根 `.gitignore` 忽略）；
   - 基于 `skiyee/unibest@base`（快照 `8277fab1`，`v4.4.1`，MIT）执行 Detach 裁剪，仅保留 **`mp-weixin`（一等公民）+ `h5`（开发预览与下游 E2E 载体）**；接入最新稳定版 **`@wot-ui/ui@^2.6.0`**（Wot UI v2，MIT）+ `sass@^1.98.0` + `UnoCSS` + `Pinia`；
   - 对齐 [`admin-web-vben-spec.md`](./admin-web-vben-spec.md) 同步开源治理文件、`LICENSE`（Apache-2.0）+ `NOTICE`（上游 MIT 声明）、`.githooks/`（禁 `@atengk/*` 与 `main` 分支本地路径依赖）、`.github/workflows/ci.yml` 五步质量门禁（`typecheck && lint && test && build:h5 && build:mp-weixin && check:size`）与主包 `< 1.8MB` 体积守卫。
2. **根工作区工具链纳管**：
   - 将 `ateng-solid-mp` 登记至 [`scripts/workspace.sh`](../../scripts/workspace.sh) `REPOS`（自动分发 4 份公共规约，利用现有 `get_repo_adapter_file` 空值跳过机制暂不触发定制工具漂移报错）；
   - 在 [`scripts/solid.sh`](../../scripts/solid.sh) 中新增可选目标 `mp`（默认端口 `28002`，支持 `start/stop/restart/status/logs/build/check` 与 `--preview`），保持 `solid.sh start` 缺省仅启动 `server + admin-web`；
   - 在 [`docs/agents/issue-tracker.md`](../agents/issue-tracker.md) 增补 `[mp]` 工单归属前缀。
3. **C 端完整闭环工程交付**：
   - 集中品牌令牌单源 `src/config/brand.ts`、极薄双端条件编译层 `src/utils/platform.ts`、原生 `uni.request` / `uni.uploadFile` 极薄传输层 `src/api/request.ts`、1:1 手写 40 项 `/app/**` 强类型 API（`member.ts` 12 端点 + `mall.ts` 28 端点）；
   - `tenant` / `auth` / `cart` 三大核心 Store、基于 `tabBar.custom: true` + `wd-tabbar` 的双态动态 TabBar（`mallEnabled=true` 4 Tab / `mallEnabled=false` 2 Tab）；
   - 全站 **19 个页面**：主包 5 页（`home`、`category`、`cart`、`mine`、`auth/login`）+ `pages-member` 分包 3 页（`profile`、`tenant-switch`、`about`）+ `pages-mall` 分包 11 页（`product/{list,detail}`、`address/{list,edit}`、`order/{confirm,pay-result,list,detail}`、`after-sale/{list,apply,detail}`）；
   - 6 组离线 Vitest 单测（`happy-dom` + Mock `uni`）、单体与 Cloud 网关双态联调验真、1:1 子仓文档沉淀与 `EXT:MALL` 裁剪围栏预埋。

### 1.2 统一领域词汇表（下游 `ateng-solid-mp/CONTEXT.md` 真源）

> 严格保持纯词汇表形态（零框架实现细节），与 `Spec 11A` / `Spec 11B` 术语保持全局一致。

- **会员（Member）**：面向外部消费端（小程序、H5 及未来原生 App）的租户内独立消费者档案，与内部后台操作员账号彻底物理隔离。_避免混用_：用户、客户、后台账号。
- **游客态（Guest Mode）**：尚未建立会员登录态的浏览身份，允许访问公开首页、分类与商品详情，触及加购、下单或个人中心时引导登录并原路返回。_避免混用_：未认证态、匿名账号。
- **启动引导配置（Boot Config）**：应用进入或切换门店时拉取的公开能力清单，决定当前生效门店、可用登录方式以及是否开启商城功能。_避免混用_：初始化参数、全局字典。
- **门店上下文（Store Context）**：消费端面向最终用户展示的商家或门店归属标识（底层通信映射租户 ID）；消费端全程隐藏管理后台式的租户编码输入框。_避免混用_：租户编码输入框、跨租户观察态。
- **独立小程序态（`STANDALONE`）**：归属单一门店的专属终端应用模式，打开即锁定对应门店，不支持跨门店切换。_避免混用_：私有应用、专属通道。
- **平台聚合态（`PLATFORM_AGGREGATED`）**：平台方统一发布的聚合入口应用模式，允许在门店清单开放时无感切换不同启用门店，但各门店会员档案与交易记录依然完全隔离。_避免混用_：全局会员池、共享会员。
- **单活会话切店清态（Single-Active Store Session）**：消费端同一时刻仅维护当前门店的一份登录态；主动切换或扫码进入其他门店时退出并清空上一门店登录态与购物车缓存。_避免混用_：多租户并发令牌槽位、静默跨店续期。
- **纯会员壳态 / 商城闭环态（`mallEnabled`）**：同一小程序工程基于引导配置动态切换的两种产品形态——开启商城时展示完整浏览、购物车与订单入口，关闭商城时收敛为仅含会员首页与个人中心的纯净门户。_避免混用_：静态菜单权限、空商城报错页。
- **直购结算（`DIRECT_BUY`）**：从商品详情页跳过购物车、直接携带指定规格与数量发起的结算下单路径，不影响购物车内已有商品。_避免混用_：快捷支付、免密下单。
- **购物车结算（`CART`）**：基于购物车中当前已勾选且有效商品发起的结算下单路径，成单时同步移除对应已结算商品。_避免混用_：合并下单、批量采购单。
- **结构化详情块（Detail Block）**：由纯文字段落与图片引用组成的有序商品详情内容，拒绝嵌合网页富文本以确保移动端原生排版与内容安全。_避免混用_：HTML 富文本、网页正文。
- **整单售后（Whole-Order After-Sale）**：以整笔订单为粒度的退款或退货退款申请（涵盖仅退款与退货退款两类），同一订单在同一时刻至多存在一条处理中售后单。_避免混用_：部分退款、换货工单。

### 1.3 子仓克制 ADR 规划

仅在新建仓库落盘 **1 篇子仓级 ADR**：`ateng-solid-mp/docs/adr/0001-custom-tabbar-and-thin-native-transport.md`（同时满足“难以逆转、缺上下文令人费解、存在真实权衡”三项门槛），集中记录三项架构抉择：

1. 采用 `tabBar.custom: true` + `wd-tabbar` 自定义底栏替代微信小程序原生 TabBar，以同时支持 `mallEnabled` 动态 4/2 Tab 收敛、实时购物车角标、Cobalt 视觉统一与单裁商城无残留退化；
2. 剔除 `unibest` 默认内置的 `alova` 与 `z-paging`，改用原生 `uni.request` / `uni.uploadFile` 极薄传输层与原生下拉刷新/触底分页，规避黑盒请求拦截冲突并保持离线单测轻量透明；
3. 在平台聚合态与 H5 切店场景采用“单活会话 + 切店清态”而非前端多租户多 Token 槽位缓存，消除跨门店会话串号与购物车/订单闪现风险。

### 1.4 明确非目标（Out of Scope）

1. **多端范围锁死**：不兼容 `APP-PLUS`、支付宝、抖音、百度、QQ、快手、小红书或鸿蒙等非 `mp-weixin` / `h5` 平台。
2. **容器交付边界**：不向根仓 `deploy/compose/` 增发 H5 生产 Docker 镜像与双仓镜像流水线（仅源码交付并保留 `build:h5` 静态产物构建）。
3. **裁剪适配器与 E2E 归属**：不在本规格内编写 `scripts/customize/adapters/mp.mjs` 脱壳适配器和根仓 Playwright `e2e/` 手机视口用例（均归属下游 `Spec 11D`；本规格仅预埋 `EXT:MALL` 裁剪围栏与稳定语义定位锚点）。
4. **视觉与多语言范围**：首期仅交付浅色模式（Light Only，保留 CSS 变量扩展口），不做暗黑模式切换开关；不引入 `vue-i18n` 多语言框架。
5. **跨仓隔离红线**：严禁引入任何 `@atengk/*` 依赖、严禁与 `ateng-solid-admin-web` / `ateng-solid-admin-web-vben` 共享前端源码、严禁修改外部底座（`ateng-boot` / `ateng-cloud` / `ateng-ui`）或后端 `/app/**` 接口源码。

---

## 2. 仓级社区治理、上游 Detach 裁剪与工作区集成

### 2.1 仓级社区与治理文件同步矩阵

| 目标文件 (`ateng-solid-mp/`) | 参考基线 | 同步与适配细则 |
| :--- | :--- | :--- |
| `CODE_OF_CONDUCT.md` | [`ateng-solid-admin-web-vben/CODE_OF_CONDUCT.md`](../../ateng-solid-admin-web-vben/CODE_OF_CONDUCT.md) | 同步 Contributor Covenant 2.1 中文行为准则 |
| `CONTRIBUTING.md` | 同上 | 对齐 `main`（只读发布）+ `dev`（开发）双分支、五步质量门禁、`Conventional Commits` 与 `scripts/{commit,release}.sh`，仓库名指向 `ateng-solid-mp` |
| `SECURITY.md` | 同上 | 对齐私有安全漏洞报告流程，Advisories 链接指向 `atengk/ateng-solid-mp` |
| `LICENSE` | 同上 | **Apache License 2.0**（`Copyright 2026 Ateng (atengk)`） |
| `NOTICE` | `skiyee/unibest` + `wot-ui/wot-ui` MIT `LICENSE` | **必须新增**：完整保留上游 `skiyee/unibest`（快照 `8277fab1`）与 `@wot-ui/ui`（`^2.6.0`）MIT 版权与许可声明，满足 Apache-2.0 Section 4(d) 与 MIT 归属要求 |
| `CONTEXT.md` | 本文第 1.2 节 | 单上下文纯词汇表，严禁写入接口路径、框架细节或实现方案 |
| `llms.txt` | `llmstxt.org` 规范 | 纯相对路径 `./...` 索引 `README.md`、`AGENTS.md`、`CONTEXT.md`、`docs/adr/`、`docs/agents/`、`docs/specs/`，**严禁硬编码依赖版本号** |
| `AGENTS.md` | 兄弟仓 `AGENTS.md` | 声明 `ADR-0013` 前端底座豁免、禁 `@atengk/*`、仅 `mp-weixin` + `h5`、禁 `APP-PLUS`、`EXT:MALL` 围栏规则与按需必读表 |
| `README.md` | [`documentation-specification.md`](../agents/documentation-specification.md) | `T0` 建立职责与启动占位，`T5` 验证全绿后按五维模板 1:1 逆向沉淀 |
| `.cliff.toml` · `scripts/{commit,release}.sh` | 兄弟仓同名脚本 | 适配 `mp` 仓门禁与 Changelog 生成 |
| `.githooks/{commit-msg,pre-commit,pre-push}` | [`ateng-solid-admin-web-vben/.githooks/pre-push`](../../ateng-solid-admin-web-vben/.githooks/pre-push) | 校验 Commit 规范；全分支拦截误引入 `@atengk/*`；`main` / `release/*` / `v*` 拦截残留 `file:.yalc/`、`file:../`、`link:`、`yalc:`、`.tgz` |
| `.github/` 模板与工作流 | [`ateng-solid-admin-web-vben/.github/workflows/ci.yml`](../../ateng-solid-admin-web-vben/.github/workflows/ci.yml) | 同步 PR 标题校验、文档改动短路、`dependency-boundary-guard`（禁 `@atengk/*` 与 `main` 脏路径），`quality-gate` 执行 `pnpm install --frozen-lockfile && pnpm typecheck && pnpm lint && pnpm test && pnpm build:h5 && pnpm build:mp-weixin && pnpm check:size` |
| `docs/agents/` | 根仓 `docs/agents/` | 4 份公共规约由 `bash scripts/workspace.sh sync-rules` 单向同步；`issue-tracker.md` 收口 `-R atengk/ateng-solid` `[mp]` 前缀；同步 `domain.md` 与 `triage-labels.md` |
| `docs/adr/` · `docs/specs/` | 子仓内部文档 | 落盘 `docs/adr/README.md`、`0001-custom-tabbar-and-thin-native-transport.md` 与 `docs/specs/` 索引 |

### 2.2 `skiyee/unibest@base`（`8277fab1`）精确裁剪清单与 `@wot-ui/ui` v2 接入

- **上游选型依据**：原 `feige996/unibest` 仓库已迁移至 `skiyee/unibest`（MIT），主维护分支 `base`（快照 `8277fab1`，`v4.4.1`）具备最新 Vite/UniApp/UnoCSS/Vitest 基座；旧 `base-wot-ui` 分支已停滞且仍绑定停维的 v1 `wot-design-uni`，故以 `base` 分支执行 Detach 快照并独立接入 **`@wot-ui/ui@^2.6.0`**（MIT）。
- **`@wot-ui/ui` v2 标准接入配置**：
  1. 安装 `@wot-ui/ui@^2.6.0` 与 `sass@^1.98.0`；
  2. `vite.config.ts` 配置 `css.preprocessorOptions.scss: { api: 'modern-compiler', silenceDeprecations: ['legacy-js-api'] }`；
  3. `pages.config.ts` 配置 `easycom`: `{ autoscan: true, custom: { '^wd-(.*)': '@wot-ui/ui/components/wd-$1/wd-$1.vue' } }`；
  4. `tsconfig.json` `compilerOptions.types` 注入 `@dcloudio/types`、`miniprogram-api-typings` 与 `@wot-ui/ui/global`；
  5. 若使用 `@uni-helper/vite-plugin-uni-components`，同步配置 `WotResolver` 确保 H5 与小程序双端按需样式解析一致。
- **强制剔除目录与依赖清单**：
  - **非目标平台依赖**：`@dcloudio/uni-app-plus`、`@dcloudio/uni-app-harmony`、`@dcloudio/uni-mp-alipay`、`@dcloudio/uni-mp-baidu`、`@dcloudio/uni-mp-harmony`、`@dcloudio/uni-mp-jd`、`@dcloudio/uni-mp-kuaishou`、`@dcloudio/uni-mp-lark`、`@dcloudio/uni-mp-qq`、`@dcloudio/uni-mp-toutiao`、`@dcloudio/uni-mp-xhs`、`@dcloudio/uni-quickapp-webview`；
  - **冗余库与工具**：`alova`、`@alova/adapter-uniapp`、`@alova/shared`、`vue-i18n`、`z-paging`、`openapi-ts-request`、`husky`、`lint-staged`、`@changesets/cli`；
  - **上游演示与多余目录**：`mock/`、`src/http/`、`src/service/` 演示文件、`.husky/`、`scripts/upload-weixin.js`（及无关 `dev:app*`/`dev:mp-alipay`/`build:app*` 等冗余脚本）。

### 2.3 目标目录树、插件链与 `EXT:MALL` 裁剪围栏

保留三项核心工程插件：`@uni-helper/vite-plugin-uni-pages`（`pages.config.ts` 自动生成 `pages.json` 并声明 `subPackages: ['src/pages-member', 'src/pages-mall']`）、`@uni-helper/vite-plugin-uni-manifest`（`manifest.config.ts` 仅保留 `h5` + `mp-weixin`，H5 采用 `hash` 路由模式防静态部署 `try_files` 404 及 `/app` 代理路径冲突）以及 `@uni-ku/root`（`src/App.ku.vue` 在全页根节点统一挂载 `wd-toast`、`wd-dialog` 与 `SolidTabbar`，解决微信小程序 `App.vue` 无法承载全局浮层的限制）。

```text
ateng-solid-mp/
├── .github/                      # CI 五步门禁 + 主包体积守卫 + 模板
├── .githooks/                    # commit-msg / pre-commit / pre-push
├── docs/
│   ├── adr/
│   │   ├── README.md
│   │   └── 0001-custom-tabbar-and-thin-native-transport.md
│   ├── agents/                   # 4 份根仓单向同步规约 + issue-tracker / domain / triage-labels
│   └── specs/
├── scripts/
│   ├── commit.sh
│   ├── release.sh
│   └── check-mp-size.mjs         # 校验 dist/build/mp-weixin 主包体积 < 1.8MB
├── src/
│   ├── api/
│   │   ├── types.ts              # Result<T> / PageQuery / PageResult<T> / AppApiError
│   │   ├── request.ts            # 原生 uni.request / uploadFile 极薄传输层 + 双端 URL 解析
│   │   ├── member.ts             # /app/auth/** (7) + /app/member/** (5) 强类型手写契约
│   │   └── mall.ts               # /app/mall/** (28) 强类型手写契约（可随 ext-mall 整体删除）
│   ├── components/
│   │   ├── BootFallbackView.vue  # 101005 / 127005 / 127006 / 127008 / 127023 全屏兜底态
│   │   ├── SolidBrandMark.vue    # 三阶精密基座 SVG 矢量品牌标
│   │   └── EmptyState.vue        # 统一空状态与重试操作卡
│   ├── config/
│   │   └── brand.ts              # 品牌单源、Cobalt/朱红令牌与 Wot UI CSS 变量映射
│   ├── stores/
│   │   ├── tenant.ts             # boot-config、scene 解码、单活切店清态
│   │   ├── auth.ts               # satoken-app、登录回跳、401/127002 单飞清理
│   │   └── cart.ts               # 购物车同步与 TabBar 角标计数（可随 ext-mall 整体删除）
│   ├── tabbar/
│   │   ├── config.ts             # tabBar.custom: true 配置与 EXT:MALL 围栏
│   │   └── SolidTabbar.vue       # 基于 wd-tabbar 的 4/2 Tab 动态底栏 + 安全区适配
│   ├── utils/
│   │   ├── platform.ts           # 唯一条件编译层：getMiniProgramAppId / loginByWechat / requestWechatPay / chooseWechatAddress
│   │   ├── format.ts             # formatMoney / formatCountdown / maskPhone / maskText
│   │   ├── scene.ts              # 小程序 scene (t/p/c) 与 H5 query 解析器
│   │   └── sku.ts                # MULTI/SINGLE 规格矩阵可售组合计算（可随 ext-mall 整体删除）
│   ├── pages/                    # 【主包】仅 5 页，严控主包体积 < 1.8MB
│   │   ├── home/index.vue        # 首页（mallEnabled=true 商城首页；false 纯会员门户欢迎卡）
│   │   ├── category/index.vue    # 两级分类导航（可随 ext-mall 整体删除）
│   │   ├── cart/index.vue        # 购物车（可随 ext-mall 整体删除）
│   │   ├── mine/index.vue        # 个人中心（订单入口受 mallEnabled 与 EXT:MALL 围栏控制）
│   │   └── auth/login.vue        # 四态登录页（协议勾选 + 微信一键/静默 + 短信 + 非生产 H5 Mock）
│   ├── pages-member/             # 【分包 1：行业中立会员分包（3 页）】
│   │   ├── profile/index.vue     # 资料编辑、头像上传、微信/短信绑号
│   │   ├── tenant-switch/index.vue # 门店搜索选择器（仅多租户聚合态且公开清单开启时可达）
│   │   └── about/index.vue       # 用户协议 / 隐私政策 / 品牌信息
│   ├── pages-mall/               # 【分包 2：精简示范商城分包（11 页，可整体裁剪）】
│   │   ├── data/
│   │   │   └── pca-regions.ts    # 轻量化国标省市区三级行政区划数据（仅随分包加载，主包零增重）
│   │   ├── product/
│   │   │   ├── list.vue          # 商品搜索、分类筛选与 4 态排序分页
│   │   │   └── detail.vue        # 商品详情、纯结构化图文块、实时 SKU 矩阵弹层
│   │   ├── address/
│   │   │   ├── list.vue          # 收货地址列表（支持 ?select=1 结算选址回传）
│   │   │   └── edit.vue          # 新增/编辑地址（wd-cascader 三级联动 + 小程序微信一键导入）
│   │   ├── order/
│   │   │   ├── confirm.vue       # 结算确认（preview + 并发地址 + clientOrderToken + expectedPayAmount）
│   │   │   ├── pay-result.vue    # 双态收银台（微信 JSAPI 轮询 / H5 Mock 沙箱）与结果页
│   │   │   ├── list.vue          # 订单列表（5 状态 Tab + 待付倒计时）
│   │   │   └── detail.vue        # 订单详情（不可变快照、物流复制、取消/收货/售后入口）
│   │   └── after-sale/
│   │       ├── list.vue          # 售后单列表
│   │       ├── apply.vue         # 发起整单售后（最多 6 张私有凭证上传，仅提交 evidenceKeys）
│   │       └── detail.vue        # 售后进度、商家退货说明、回填退货物流与撤销
│   ├── static/                   # 极精简本地静态图标/占位图
│   ├── styles/
│   │   └── main.scss             # Wot UI CSS 变量映射、安全区与 tabular-nums 基础类
│   ├── App.ku.vue                # @uni-ku/root 全局根壳（挂载 wd-toast / wd-dialog / SolidTabbar）
│   ├── App.vue                   # 全局 onLaunch/onShow 解析 scene 与启动 boot-config
│   └── main.ts                   # Vue 3 + Pinia（含持久化）入口
├── __tests__/                    # 6 组离线 Vitest 单测与 Mock uni 夹具
├── .env.example
├── .env.development              # VITE_PORT=28002, VITE_PROXY_TARGET=http://127.0.0.1:28100, VITE_WX_APPID=
├── AGENTS.md
├── CODE_OF_CONDUCT.md
├── CONTEXT.md
├── CONTRIBUTING.md
├── LICENSE                       # Apache-2.0
├── llms.txt
├── manifest.config.ts            # 仅保留 h5 + mp-weixin
├── NOTICE                        # unibest + Wot UI v2 MIT 归属声明
├── package.json
├── pages.config.ts               # easycom ^wd-(.*) + custom tabBar + subPackages
├── README.md
├── SECURITY.md
├── tsconfig.json                 # strict: true + @wot-ui/ui/global
├── uno.config.ts                 # @uni-helper/unocss-preset-uni
├── vite.config.ts                # 同源保留 Host 代理 /app 与 /storage/local/download
└── vitest.config.ts              # happy-dom + 离线 Mock uni 初始化
```

**`EXT:MALL` 裁剪围栏清单（为下游 `Spec 11D` `adapters/mp.mjs` 预埋）**：

- **段级围栏（`// === EXT:MALL:START ===` ~ `// === EXT:MALL:END ===`）**：`pages.config.ts`（`category`/`cart` 主包页与 `pages-mall` 分包声明）、`src/tabbar/config.ts`（分类与购物车 Tab 项）、`src/pages/home/index.vue`（商城首页渲染分支与依赖导入）、`src/pages/mine/index.vue`（订单状态快捷栏、收货地址与售后记录入口）。
- **整文件/整目录可删范围**：`src/api/mall.ts`、`src/stores/cart.ts`、`src/utils/sku.ts`、`src/pages/category/`、`src/pages/cart/`、`src/pages-mall/`。

### 2.4 统一 `package.json` 脚本、`vite.config.ts` 代理与零凭据 `.env.*`

| 脚本名 | 对应命令 | 用途 |
| :--- | :--- | :--- |
| `dev` / `dev:h5` | `uni` | 启动 H5 开发服务（`28002`，代理 `/app` 与 `/storage/local/download`） |
| `dev:mp-weixin` | `uni -p mp-weixin` | 监听编译微信小程序产物至 `dist/dev/mp-weixin` |
| `preview` | `vite preview --outDir dist/build/h5 --port 28002 --host` | 预览生产 H5 静态构建产物（供 `solid.sh start mp --preview` 与下游 E2E 消费） |
| `typecheck` | `vue-tsc --noEmit` | 全量 TypeScript 严格模式类型检查 |
| `lint` | `eslint .` | ESLint 9 代码风格与 Vue 规范检查 |
| `test` | `vitest run` | 运行 6 组离线单元测试 |
| `build:h5` | `uni build` | 输出 H5 静态产物至 `dist/build/h5` |
| `build:mp-weixin` | `uni build -p mp-weixin` | 输出微信小程序产物至 `dist/build/mp-weixin` |
| `check:size` | `node ./scripts/check-mp-size.mjs` | 递归统计主包体积（剔除 `pages-member/` 与 `pages-mall/`），超 `1.8MB`（`1_887_436` 字节）直接非零退出 |
| `build` | `pnpm build:h5 && pnpm build:mp-weixin && pnpm check:size` | 组合构建与主包体积校验 |

- **`vite.config.ts` 代理规范**：复刻 [`ateng-solid-admin-web/vite.config.ts`](../../ateng-solid-admin-web/vite.config.ts) 的 `shouldChangeProxyOrigin(target)` 策略——指向 `127.0.0.1` / `localhost` / `::1` 时保留原始 Host 头避免本地联调触发单体/网关 CORS `403`；`server.proxy` 与 `preview.proxy` 均对称代理：
  - `'/app'` ➔ `target: env.VITE_PROXY_TARGET || 'http://127.0.0.1:28100'`，`timeout: 60_000`，`proxyTimeout: 60_000`；
  - `'/storage/local/download'` ➔ `target: env.VITE_PROXY_TARGET || 'http://127.0.0.1:28100'`，`timeout: 60_000`，`proxyTimeout: 60_000`。
- **零凭据环境变量模板（`.env.development` 与 `.env.example` 同构，本机覆写仅入 `.gitignore` 忽略的 `.env.local`）**：
  - `VITE_PORT=28002`
  - `VITE_PROXY_TARGET=http://127.0.0.1:28100`
  - `VITE_API_BASE_URL=http://127.0.0.1:28100`（仅微信小程序端直连拼接；H5 端保持相对路径走同源代理，不拼接后端域名）
  - `VITE_WX_APPID=`（必须留空占位，严禁提交真实小程序 AppID）
  - `VITE_APP_TITLE=Ateng Solid 精品商城`

### 2.5 根工作区脚本与文档集成规范

1. **[`.gitignore`](../../.gitignore)**：已预留 `/ateng-solid-mp/`，保持现状零修改。
2. **[`scripts/workspace.sh`](../../scripts/workspace.sh)**：在 `REPOS` 数组追加 `"ateng-solid-mp|https://github.com/atengk/ateng-solid-mp.git"`；`get_repo_adapter_file` 维持返回空字符串，在 `Spec 11D` 实现 `scripts/customize/adapters/mp.mjs` 前 `sync-tools`/`check-tools` 自动安全跳过不报错。
3. **[`scripts/solid.sh`](../../scripts/solid.sh)**：
   - 新增 `MP_DIR="$ROOT_DIR/ateng-solid-mp"` 与可选目标 `mp`（兼容别名 `mini-program`）；
   - 对等支持 `start`、`stop`、`restart`、`status`、`logs`、`build`、`check` 及 `--preview`、`--port`、`--web-args`；
   - PID / Meta 隔离至 `tmp/run/mp.{pid,meta}`，日志隔离至 `logs/mp.log`，默认端口按 `MP_DIR/.env.{local,development}` `VITE_PORT` 或 `28002` 解析；
   - `build --with-tests mp` 串联执行 `pnpm typecheck && pnpm lint && pnpm test && pnpm build`；
   - `solid.sh start`（目标 `all`）缺省维持仅启动 `server + admin-web`，不额外增加默认本地内存开销。
4. **[`docs/agents/issue-tracker.md`](../agents/issue-tracker.md)**：在实现工单标题前缀列表中增补 `[mp]`（代码落地于独立仓库 `ateng-solid-mp`）。

---

## 3. 视觉令牌、平台适配边界、传输层与核心状态机

### 3.1 品牌单源与移动消费端视觉令牌（`src/config/brand.ts`）

延续 [`design-system.md`](./prd/design-system.md) `Cobalt` 品牌基因，面向 C 端消费体验收敛为**净白精品浅色规范（首期 Light Only，保留 CSS 变量扩展口）**：

| 语义角色 | 令牌 / CSS 变量 | 取值 | 使用约束 |
| :--- | :--- | :--- | :--- |
| 品牌主色 | `primary` / `--wot-color-theme` | `#1D4ED8` | 主操作按钮、激活 Tab、选中边框、链接 |
| 主色按压 | `primaryHover` | `#1E40AF` | 按钮按压反馈态 |
| 主色浅底 | `primarySoft` | `#EFF6FF` | 选中规格底色、门店切换胶囊底、会员标签底 |
| 页面画布 | `bgCanvas` | `#F6F7F9` | 页面全局背景底色 |
| 卡片容器 | `bgSurface` | `#FFFFFF` | 圆角 `12px`，`1px solid rgba(15, 23, 42, 0.08)`，默认零重投影 |
| 价格/实付高亮 | `price` | `#DC2626` | 售价、实付额、角标红点，强制 `font-variant-numeric: tabular-nums` |
| 成功 / 警示 | `success` / `warning` | `#047857` / `#92400E` | 支付成功、已完成 / 待支付倒计时、异常提示 |
| 正文 / 次要文本 | `textPrimary` / `textSecondary` | `#0F172A` / `#475569` | 满足 WCAG `>= 4.5:1` 文本对比度 |
| 品牌主标 | `SolidBrandMark.vue` | 三阶精密基座 SVG | 复用根仓 [`ateng-solid-mark.svg`](../assets/brand/ateng-solid-mark.svg) |

### 3.2 极薄双端条件编译层（`src/utils/platform.ts`）

全仓除 `platform.ts` 与 `request.ts` 内的 URL 拼装判定外，**业务页面与 Store 严禁散落 `#ifdef MP-WEIXIN` / `#ifdef H5`**：

- `getMiniProgramAppId(): string`：微信小程序调用 `uni.getAccountInfoSync()?.miniProgram?.appId`（非生产允许 `import.meta.env.VITE_WX_APPID` 兜底）；H5 返回空字符串。
- `loginByWechat(): Promise<string>`：微信小程序调用 `uni.login({ provider: 'weixin' })` 返回 `jsCode`；H5 直接抛出明确不支持错误。
- `requestWechatPay(jsapiParamsJson: string): Promise<void>`：微信小程序解析后端 JSON 签名参数后调用 `uni.requestPayment`；H5 直接抛出明确不支持错误。
- `chooseWechatAddress(): Promise<WechatAddressResult | null>`：微信小程序调用 `uni.chooseAddress` 映射为 `{ receiverName, receiverPhone, provinceName, cityName, districtName, detailAddress }`（用户取消返回 `null`）；H5 返回 `null` 并标识不支持。

### 3.3 统一传输层、双端 URL 解析与错误码分层兜底矩阵（`src/api/request.ts`）

```mermaid
flowchart TD
    REQ["页面 / Store 发起 request() 或 uploadFile()"] --> HEAD["注入裸 satoken-app / X-Tenant-Id / X-Mp-App-Id / X-Trace-Id"]
    HEAD --> URL["resolveApiUrl(): H5 保持相对路径 / MP-WEIXIN 拼 VITE_API_BASE_URL"]
    URL --> RES{"HTTP 与 Result.code 校验"}
    RES -->|"200 且 code=200"| OK["解包返回 data"]
    RES -->|"401 或 127002"| AUTH["单飞清会话+购物车 -> 记录回跳 -> 跳登录页"]
    RES -->|"101005"| TENANT["单飞清会话+购物车 -> 全屏“门店暂不可用”兜底视图"]
    RES -->|"127005/127006/127008/127023"| BOOT["全屏“服务暂不可用”兜底视图（禁无限重跳）"]
    RES -->|"128001"| MALL_OFF["重拉 boot-config -> 动态降级为 2 Tab 纯会员态"]
    RES -->|"其余业务错"| ERR["抛出 AppApiError{code,msg,traceId,data} 保留 traceId"]
```

- **请求头规范**：
  - `satoken-app`：仅当本地存在 `tokenValue` 时注入**裸 Token**（严禁拼接 `Bearer `）；
  - `X-Tenant-Id`：取 `tenantStore.effectiveTenantId || '0'`；
  - `X-Mp-App-Id`：仅在 `getMiniProgramAppId()` 非空时注入；
  - `X-Trace-Id`：每次请求生成短 UUID 字符串，保留后端响应 `Result.traceId` 写入 `AppApiError`。
- **双端地址解析（`resolveApiUrl` / `resolveMediaUrl`）**：
  - `http://` 或 `https://` 外链及 OSS/S3 预签名直链原样透传；
  - H5 端相对路径（`/app/**`、`/storage/local/download?...`）保持相对路径走同源 Vite 代理；
  - 微信小程序端自动前置拼接去除末尾斜杠的 `import.meta.env.VITE_API_BASE_URL`。
- **上传封装（`uploadFile<T>`）**：复用相同请求头注入与 `Result<T>` JSON 解析及错码分发，支撑 `POST /app/member/avatar` 与 `POST /app/mall/after-sales/evidence/upload`。
- **完整错误码分层处置矩阵**：

| 状态码 / 业务码 | 语义 | 前端统一处置 |
| :---: | :--- | :--- |
| HTTP `401` / `code = 401` | 未登录或令牌失效 | 单飞清空 `satoken-app` + `profile` + `cart`，记录回跳路径（过滤 `/pages/auth/login` 防嵌套）并跳转登录页 |
| `127002` | 会员账号已被停用 | 同 `401` 单飞清理并跳转登录页，弹出 `msg` 提示联系客服 |
| `101005` | 租户停用、过期或单租户非法 `X-Tenant-Id` | 单飞清空会话与购物车，切换全屏 **`BootFallbackView`（门店暂不可用）**，**严禁跳登录死循环**；若 `publicTenantListEnabled` 则呈现「切换其他门店」按钮 |
| `127005` / `127006` / `127008` / `127023` | 应用未登记/停用/串租户/未授 `member` 套餐 | 启动期进入全屏 **`BootFallbackView`（服务暂不可用）**，展示脱敏提示与「重新加载」（及聚合态可选切店） |
| `128001` | 目标租户未开通 `mall` 套餐 | 自动触发重拉 `boot-config`，动态收敛回 2 Tab 纯会员态并提示“当前门店未开通商城服务” |
| `127003` | 手机号已被同门店其他会员绑定 | 表单内联或 Toast 提示“该手机号已被当前门店其他会员绑定，无法合并” |
| `128023` | 下单期商品价格已变动 | 弹窗提示价格变更，自动重拉 `orders/preview` 并刷新新 `clientOrderToken` |
| `128024` | 重复提交订单 | 拦截并提示“订单正在处理中，请勿重复提交” |
| `128025` | 订单已超时关闭 | 弹出提示并重新拉取订单详情刷新为 `CLOSED` 态 |

### 3.4 核心 Store 状态机与双态动态 TabBar

1. **`src/stores/tenant.ts`**：
   - 状态：`bootConfig`、`effectiveTenantId`（持久化，默认 `'0'`）、`tenantName`、`clientMode`（`'STANDALONE' | 'PLATFORM_AGGREGATED' | ''`）、`mallEnabled`、`bootStatus`（`'idle' | 'loading' | 'ready' | 'error'`）、`bootError`、`pendingEntryTarget`（记录扫码/深链目标商品 `spuId` 或分类 `categoryId`）；
   - **`parseEntrySceneAndQuery`（`src/utils/scene.ts`）**：统一在 `App.vue` `onLaunch` / `onShow` 解码微信小程序 `scene`（URL 解码后按 `&` 拆分，锁定短键 **`t`** = `tenantId`、**`p`** = `spuId`、**`c`** = `categoryId`，严控在微信 32 字符上限内），同时兼容 H5 `location.search` 与路由 `query` 的 `tenantId` / `spuId` / `categoryId`；
   - **`bootstrap(options)`**：若入参携带新 `tenantId` 且与当前已登录会话租户不一致，静默执行清旧态并切入新 `tenantId`；随后请求 `GET /app/auth/boot-config`，同步更新 `effectiveTenantId`、`mallEnabled` 与 `bootStatus`；
   - **`switchStore(targetTenantId, { confirmWhenLoggedIn })`**：落实**单活会话 + 切店清态**——主动切店且当前已登录时先弹窗确认“切换门店将退出当前门店登录态”，确认后尽力调用 `POST /app/auth/logout`（失败不阻断清理），再清空 `authStore` 与 `cartStore`、更新 `effectiveTenantId` 并重新执行 `bootstrap()`，最后回到 `/pages/home/index`。
2. **`src/stores/auth.ts`**：
   - 持久化 `tokenValue`、`expireAt`，内存持有 `profile: MemberProfileVO | null` 与 `redirectTarget: { path: string; isTabBar: boolean } | null`；
   - `ensureLogin(target)`：未登录时记录 `redirectTarget`（若目标为登录页则跳过覆盖）并跳转 `/pages/auth/login`，返回 `false` 阻断后续受保护动作；
   - `applyLoginResult(vo)`：写入 `tokenValue` 与 `expireAt`，拉取 `GET /app/member/profile`（`tenantStore.mallEnabled` 为 `true` 时并发刷新 `cartStore.fetchCart()`），随后按 `redirectTarget.isTabBar` 执行 `uni.switchTab` 或 `uni.redirectTo`（无目标时默认 `switchTab('/pages/home/index')`）；
   - `logout(remote = true)`：可选调用 `POST /app/auth/logout`，单飞清空本地会话与 `cartStore`。
3. **`src/stores/cart.ts`**（随 `ext-mall` 可整文件删除）：
   - 仅当 `tenantStore.mallEnabled && authStore.isLoggedIn` 时请求 `/app/mall/cart`；未登录或纯会员态自动归零 `items = []`、`totalQty = 0`；提供 `fetchCart`、`addItem`、`updateItem`、`toggleSelectAll`、`deleteItems` 与 `clear()`。
4. **`src/tabbar/SolidTabbar.vue` + `src/App.ku.vue`**：
   - `pages.config.ts` 配置 `tabBar.custom: true`（维持原生 `switchTab` 页面栈与缓存行为）；
   - `SolidTabbar` 依据 `tenantStore.mallEnabled` 动态渲染 4 Tab（首页 / 分类 / 购物车[实时徽标 `cartStore.totalQty`] / 我的）或 2 Tab（首页 / 我的）；点击统一走 `uni.switchTab` 并完整预留 `env(safe-area-inset-bottom)` 安全区；
   - `App.ku.vue` 在页面外层统一挂载 `<wd-toast />`、`<wd-dialog />` 与按路由白名单显隐的 `<SolidTabbar />`。

---

## 4. `/app/**` 1:1 强类型手写 API 契约明细（全量 40 端点）

> **全局类型铁律**：所有雪花主外键 ID 与 `tenantId` 一律声明为 `string`；后端 `BigDecimal` 金额经 `formatMoney()` 以定点字符串解析格式化（输出如 `¥128.00`，严禁浮点精度误差与科学计数法）；所有数组、树与分页结果兜底 `[]`。

### 4.1 `src/api/types.ts`

- `Result<T>`: `{ code: number; msg: string; data: T; timestamp: number; success: boolean; traceId?: string }`
- `PageQuery`: `{ current?: number; size?: number; sorts?: Array<{ property: string; direction: 'ASC' | 'DESC' }> }`
- `PageResult<T>`: `{ records: T[]; total: number; size: number; current: number; pages: number }`
- `AppApiError extends Error`: `{ code: number; msg: string; traceId?: string; data?: unknown; httpStatus?: number }`

### 4.2 `src/api/member.ts`（12 端点，1:1 对齐 `Spec 11A`）

| 方法与路径 | 鉴权 | 请求类型与核心字段 | 响应 `data` 类型与核心字段 |
| :--- | :---: | :--- | :--- |
| `GET /app/auth/boot-config` | 匿名 | Header `X-Mp-App-Id` / query `appId?`、`X-Tenant-Id` | `MemberBootConfigDTO`: `{ tenantEnabled, effectiveTenantId, tenantName, clientMode, wechatMpEnabled, smsLoginEnabled, mallEnabled, mockLoginEnabled, publicTenantListEnabled }` |
| `GET /app/auth/tenants` | 匿名 | query `keyword?` | `TenantSummaryDTO[]`: `{ tenantId, tenantCode, tenantName }[]` |
| `POST /app/auth/wx-mp/login` | 匿名 | `{ jsCode, phoneCode?, appId? }` | `MemberLoginVO`: `{ tokenName, tokenValue, expireIn, memberId, memberNo, nickname, avatarUrl?, phoneBound, isNewMember }` |
| `POST /app/auth/sms/send` | 匿名 | `{ phone, scene?: 'LOGIN' \| 'BIND_PHONE' }` | `{ cooldownSeconds, expireSeconds }` |
| `POST /app/auth/sms/login` | 匿名 | `{ phone, code, deviceType?: 'H5' \| 'MP-WEIXIN' }` | `MemberLoginVO` |
| `POST /app/auth/mock/login` | 匿名 | `{ phone?, nickname?, openId?, appId? }`（均可选） | `MemberLoginVO` |
| `POST /app/auth/logout` | 登录 | Header `satoken-app` | `void` |
| `GET /app/member/profile` | 登录 | — | `MemberProfileVO`: `{ memberId, memberNo, nickname, avatarUrl?, gender?, phoneMasked?, phoneBound, registerChannel, createTime }` |
| `PUT /app/member/profile` | 登录 | `{ nickname?, gender?, avatarUrl? }` | `MemberProfileVO` |
| `POST /app/member/avatar` | 登录 | `multipart/form-data` `file`（`<= 2MB`） | `{ avatarKey, avatarUrl }` |
| `POST /app/member/bind-wx-phone` | 登录 | `{ phoneCode, appId? }` | `MemberProfileVO` |
| `POST /app/member/bind-phone` | 登录 | `{ phone, code }` | `MemberProfileVO` |

### 4.3 `src/api/mall.ts`（28 端点，1:1 对齐 `Spec 11B`）

#### A. 公开只读浏览（5 端点，匿名/登录共用）

| 方法与路径 | 请求类型与核心字段 | 响应 `data` 类型与核心字段 |
| :--- | :--- | :--- |
| `GET /app/mall/public/home` | Header `X-Tenant-Id` | `{ banners: MallPublicBannerVO[], featuredCategories: MallPublicCategoryTreeVO[], recommendedProducts: MallPublicProductCardVO[] }` |
| `GET /app/mall/public/categories/tree` | — | `MallPublicCategoryTreeVO[]`: `{ id, parentId, categoryName, iconUrl?, sort, children[] }[]` |
| `GET /app/mall/public/products/page` | `PageQuery & { keyword?, categoryId?, sort?: 'DEFAULT' \| 'SALES_DESC' \| 'PRICE_ASC' \| 'PRICE_DESC' }` | `PageResult<MallPublicProductCardVO>`: `{ id, spuCode, spuName, subtitle?, categoryId, coverUrl, minPrice, maxPrice, salesCount, isRecommended }` |
| `GET /app/mall/public/products/{id}` | path `id` | `MallPublicProductDetailVO`: `{ id, spuCode, spuName, subtitle?, categoryId, specMode: 'SINGLE' \| 'MULTI', specSchema: { name, values[] }[], coverUrl, sliderImages[], detailBlocks: { type: 'TEXT' \| 'IMAGE', content?, imageKey?, imageUrl?, caption? }[], minPrice, maxPrice, totalStock, salesCount, skus: MallPublicSkuVO[] }` |
| `GET /app/mall/public/products/{id}/skus` | path `id` | `MallPublicSkuVO[]`: `{ id, skuCode, specLabel, specValues: { name, value }[], price, marketPrice?, stock, soldCount, imageUrl?, status }[]` |

#### B. 购物车（4 端点，需 `satoken-app`）

| 方法与路径 | 请求类型与核心字段 | 响应 `data` 类型 |
| :--- | :--- | :--- |
| `GET /app/mall/cart` | — | `MallCartVO`: `{ items: MallCartItemVO[], selectedAmount, selectedQty, totalQty, allSelected }`（`MallCartItemVO` 含 `id, spuId, skuId, spuName, specLabel, imageUrl, price, marketPrice?, stock, qty, selected, subtotal, invalid, invalidReason?`） |
| `POST /app/mall/cart/items` | `{ skuId, qty }` | `MallCartVO` |
| `PUT /app/mall/cart/items` | `{ skuId?, qty?, selected?, selectAll? }` | `MallCartVO` |
| `DELETE /app/mall/cart/items` | `{ skuIds: string[] }` | `MallCartVO` |

#### C. 收货地址（5 端点，需 `satoken-app`）

| 方法与路径 | 请求类型与核心字段 | 响应 `data` 类型 |
| :--- | :--- | :--- |
| `GET /app/mall/addresses` | — | `MallAddressVO[]`: `{ id, receiverName, receiverPhone, provinceName, provinceCode?, cityName, cityCode?, districtName, districtCode?, detailAddress, isDefault }` |
| `POST /app/mall/addresses` | `MallAddressSaveRequest`（省市区名称必填、行政编码可选、`isDefault?: 0 \| 1`） | `MallAddressVO` |
| `PUT /app/mall/addresses/{id}` | `MallAddressSaveRequest` | `MallAddressVO` |
| `PUT /app/mall/addresses/{id}/default` | path `id` | `MallAddressVO` |
| `DELETE /app/mall/addresses/{id}` | path `id` | `void` |

#### D. 订单与支付（8 端点，需 `satoken-app`）

| 方法与路径 | 请求类型与核心字段 | 响应 `data` 类型与核心字段 |
| :--- | :--- | :--- |
| `POST /app/mall/orders/preview` | `{ source: 'CART' \| 'DIRECT_BUY', skuId?, qty? }` | `{ source, items: MallOrderItemVO[], goodsAmount, freightAmount, payAmount, totalQty, payAvailable, mockPayEnabled }` |
| `POST /app/mall/orders` | `{ source, skuId?, qty?, addressId, expectedPayAmount?, clientOrderToken?, buyerRemark? }` | `MallOrderVO`: `{ id, orderNo, status, afterSaleStatus ('NONE' \| 'IN_PROGRESS' \| 'REFUNDED'), goodsAmount, freightAmount, payAmount, receiverName, receiverPhone, receiverRegion, receiverAddress, buyerRemark?, payOrderNo?, payChannel?, payTime?, expireTime, shipCompany?, shipNo?, shipTime?, receiveTime?, closeTime?, closeReason?, createTime, payAvailable, mockPayEnabled, items: MallOrderItemVO[], latestAfterSale?: MallOrderAfterSaleSummaryVO }` |
| `GET /app/mall/orders/page` | `PageQuery & { status? }` | `PageResult<MallOrderVO>` |
| `GET /app/mall/orders/{orderNo}` | path `orderNo` | `MallOrderVO` |
| `POST /app/mall/orders/{orderNo}/cancel` | path `orderNo` | `MallOrderVO` |
| `POST /app/mall/orders/{orderNo}/confirm-receive` | path `orderNo` | `MallOrderVO` |
| `POST /app/mall/orders/{orderNo}/pay` | `{ channel, tradeScene?, appId?, returnUrl? }` | `PayUnifiedOrderResult`: `{ available, payOrderNo?, channel?, tradeScene?, merchantCode?, status?, amount?, qrCode?, payUrl?, formHtml?, orderString?, prepayId?, jsapiParamsJson?, appParamsJson?, expireTime? }` |
| `POST /app/mall/orders/{orderNo}/mock-pay` | `{ reason? }`（可选） | `MallMockPayResultVO`: `{ orderNo, payOrderNo, confirmed, orderStatus, payStatus, message? }` |

#### E. 售后与私有凭证（6 端点，需 `satoken-app`）

| 方法与路径 | 请求类型与核心字段 | 响应 `data` 类型与核心字段 |
| :--- | :--- | :--- |
| `POST /app/mall/after-sales/evidence/upload` | `multipart/form-data` `file`（`<= 5MB`） | `{ objectKey, url }` |
| `POST /app/mall/after-sales` | `{ orderNo, afterSaleType: 'REFUND_ONLY' \| 'RETURN_REFUND', reason, description?, evidenceKeys: string[] }` | `MallAfterSaleVO`: `{ id, afterSaleNo, orderId, orderNo, afterSaleType, status, refundAmount, reason, description?, evidenceKeys[], evidenceUrls[], returnInstructions?, returnCompany?, returnNo?, auditRemark?, auditTime?, payRefundNo?, refundFailReason?, refundTime?, createTime, updateTime, items[] }` |
| `GET /app/mall/after-sales/page` | `PageQuery & { status?, afterSaleType? }` | `PageResult<MallAfterSaleVO>` |
| `GET /app/mall/after-sales/{afterSaleNo}` | path `afterSaleNo` | `MallAfterSaleVO` |
| `POST /app/mall/after-sales/{afterSaleNo}/return-logistics` | `{ returnCompany, returnNo }` | `MallAfterSaleVO` |
| `POST /app/mall/after-sales/{afterSaleNo}/cancel` | path `afterSaleNo` | `MallAfterSaleVO` |

---

## 5. 全站 19 页架构、交互细节与 E2E 语义锚点规范

### 5.1 全站 19 页路由总表

| 所属包 | 页面路径 | 鉴权 | `EXT:MALL` 裁剪 | 核心职责 |
| :--- | :--- | :---: | :---: | :--- |
| 主包 | `pages/home/index` | 游客 | 围栏降级 | 门店切换胶囊、轮播/推荐/分类（纯会员态渲染欢迎门户卡） |
| 主包 | `pages/category/index` | 游客 | 整体可删 | 两级联动商品分类树浏览 |
| 主包 | `pages/cart/index` | 登录引导 | 整体可删 | 购物车有效/失效分组、勾选汇总与去结算 |
| 主包 | `pages/mine/index` | 游客 | 局部围栏 | 会员卡、订单状态入口（商城态）、功能导航 |
| 主包 | `pages/auth/login` | 公开 | 保留 | 四态登录页（协议勾选 + 微信 + 短信 + 非生产 H5 Mock） |
| `pages-member` | `pages-member/profile/index` | 登录 | 保留 | 头像上传、昵称性别编辑、微信/短信绑号 |
| `pages-member` | `pages-member/tenant-switch/index` | 公开 | 保留 | 门店搜索与单活会话切店确认 |
| `pages-member` | `pages-member/about/index` | 公开 | 保留 | 用户协议 / 隐私政策 / 品牌信息 |
| `pages-mall` | `pages-mall/product/list` | 游客 | 整体可删 | 关键字搜索、分类筛选、4 态排序分页 |
| `pages-mall` | `pages-mall/product/detail` | 游客 | 整体可删 | 轮播图、纯结构化详情块、实时 SKU 矩阵与加购/直购 |
| `pages-mall` | `pages-mall/address/list` | 登录 | 整体可删 | 地址管理列表与 `?select=1` 选址回传 |
| `pages-mall` | `pages-mall/address/edit` | 登录 | 整体可删 | 新增/编辑地址（分包三级 `wd-cascader` + 微信导入） |
| `pages-mall` | `pages-mall/order/confirm` | 登录 | 整体可删 | 结算确认、防跳价、防重令牌提交 |
| `pages-mall` | `pages-mall/order/pay-result` | 登录 | 整体可删 | 倒计时收银台（微信 `JSAPI` 轮询 / H5 Mock）与结果页 |
| `pages-mall` | `pages-mall/order/list` | 登录 | 整体可删 | 5 状态 Tab 订单列表与快捷操作 |
| `pages-mall` | `pages-mall/order/detail` | 登录 | 整体可删 | 订单快照、物流复制、取消/收货/售后入口 |
| `pages-mall` | `pages-mall/after-sale/list` | 登录 | 整体可删 | 售后申请记录列表 |
| `pages-mall` | `pages-mall/after-sale/apply` | 登录 | 整体可删 | 整单售后申请与最多 6 张私有凭证上传 |
| `pages-mall` | `pages-mall/after-sale/detail` | 登录 | 整体可删 | 进度追踪、审核意见、退货物流回填与撤销 |

### 5.2 主包与行业中立会员分包规格

- **`pages/auth/login.vue`**：底部设《用户协议》《隐私政策》勾选框（点击分别跳 `pages-member/about/index?tab=terms|privacy`），未勾选触发明确提示。按 `bootConfig` 动态呈现登录方式：
  - **微信小程序端**：`wechatMpEnabled` 开启时主按钮提供「微信手机号一键登录」（`<button open-type="getPhoneNumber">` 同时获取 `jsCode` 与 `phoneCode`），次按钮提供「微信静默快捷登录」（仅 `jsCode`）；`smsLoginEnabled` 开启时并列展示短信验证码登录 Tab；
  - **H5 端**：`smsLoginEnabled` 开启时呈现 11 位手机号 + `60s` 冷却倒计时短信登录表单；`mockLoginEnabled` 开启时（仅非生产）显式渲染「演示模拟登录（仅非生产）」卡片，支持**一键默认演示登录**与可折叠的**自定义手机号/昵称输入**。
- **`pages/home/index.vue`**：仅当 `tenantEnabled && clientMode !== 'STANDALONE' && publicTenantListEnabled` 时在顶栏显示门店切换胶囊；`mallEnabled === true` 渲染搜索入口、轮播（严格仅放行 `PRODUCT`/`CATEGORY`/`NONE` 白名单跳转）、精选分类网格与推荐商品双列卡片；`mallEnabled === false` 渲染纯净会员门户欢迎卡（品牌标识 + 门店名称 + 会员快捷入口），**零请求任何 `/app/mall/**` 接口**。
- **`pages/mine/index.vue`**：头部展示会员头像/昵称/脱敏手机号（游客态点击跳转登录）；`EXT:MALL` 围栏内的订单快捷入口栏仅在 `mallEnabled === true` 显示（待付款/待发货/待收货/售后）；功能菜单包含个人资料、收货地址（商城态）、售后记录（商城态）、切换门店（多租户聚合且公开清单开启时显示）、关于我们、退出登录。
- **`pages-member/profile/index.vue`**：上传头像（`POST /app/member/avatar`）成功后**直接用响应的 `{ avatarUrl }` 刷新本地 `profile`**（后端已在上传事务内直接落库，不重复调 `PUT /app/member/profile`）；昵称与性别通过 `PUT /app/member/profile` 保存；绑号/换绑按端提供微信一键绑号（`bind-wx-phone`）与短信绑号（`scene: 'BIND_PHONE'` ➔ `bind-phone`），遇 `127003` 明确提示禁止合并。
- **`pages-member/tenant-switch/index.vue`**：支持关键字检索 `GET /app/auth/tenants`，高亮当前门店，点击非当前门店触发 `tenantStore.switchStore(id, { confirmWhenLoggedIn: true })`。

### 5.3 商城浏览与购物车规格

- **`pages/category/index.vue`**：左一级分类栏 + 右二级分类网格，点击跳 `pages-mall/product/list?categoryId=...`。
- **`pages-mall/product/list.vue`**：顶部搜索框 + 4 态排序栏（综合 `DEFAULT`、销量 `SALES_DESC`、价格升序 `PRICE_ASC`、价格降序 `PRICE_DESC`）+ 原生 `onPullDownRefresh` / `onReachBottom` 分页加载。
- **`pages-mall/product/detail.vue`**：
  - 轮播图 + 价格区间（`minPrice ~ maxPrice`）+ 销量快照；
  - `detailBlocks` **纯结构化渲染**（`TEXT` 渲染普通文本段、`IMAGE` 渲染 `<image mode="widthFix">` + 可选 `caption`，**严禁使用 `rich-text` 或 `v-html`**）；
  - 点击「选择规格 / 加入购物车 / 立即购买」弹起规格弹层前调用 `GET /app/mall/public/products/{id}/skus` 刷新实时价格与库存；`SINGLE` 自动选中默认 SKU；`MULTI` 依据 `specSchema` 与可售 SKU 矩阵实时置灰无货或缺失组合；数量步进器限制 `1 ~ min(stock, 99)`；
  - 游客点击加购或直购先调用 `authStore.ensureLogin(...)` 登录后原路回跳；直购通过 `?source=DIRECT_BUY&skuId=...&qty=...` 进入结算页，确保 H5 刷新不丢上下文。
- **`pages/cart/index.vue`**：未登录态展示登录引导卡；登录后拆分为有效商品区（勾选、步进器调量、左滑或按钮删除）与失效商品区（展示 `invalidReason` 与「清空失效商品」）；底栏全选 + 实算 `selectedAmount` + 「去结算」跳 `pages-mall/order/confirm?source=CART`。

### 5.4 收货地址、结算收银、订单与整单售后闭环规格

- **`pages-mall/address/{list,edit}.vue`**：列表支持默认标签、设为默认、编辑、删除与 `?select=1` 结算选址回传；编辑页使用 `pages-mall/data/pca-regions.ts` 内置三级行政区划数据 + `wd-cascader`（主包零增重、MP/H5 交互 100% 一致），微信小程序端额外在表单顶部渲染「一键导入微信收货地址」按钮（调用 `chooseWechatAddress()` 回填表单）。
- **`pages-mall/order/confirm.vue`**：并发拉取 `POST /app/mall/orders/preview` 与 `GET /app/mall/addresses`（默认选中 `isDefault === 1` 或首条地址）；页面初始化生成 UUID `clientOrderToken` 并透传 `expectedPayAmount: preview.payAmount`；遇 `128023` 跳价弹窗提示并自动重拉 `preview` 与刷新新 `clientOrderToken`；下单成功后刷新 `cartStore` 并用 `uni.redirectTo` 进入 `pages-mall/order/pay-result?orderNo=...` 防回退重提。
- **`pages-mall/order/pay-result.vue`**：
  - 拉取 `GET /app/mall/orders/{orderNo}` 展示应付金额与 `expireTime` 倒计时；`payAvailable === false` 时渲染友好降级卡片；
  - **微信小程序端**：调用 `POST /app/mall/orders/{orderNo}/pay`（`channel: 'WECHAT_PAY'`、`tradeScene: 'JSAPI'`）解析 `jsapiParamsJson` 并调起 `requestWechatPay()`；支付完成后轮询 `GET /app/mall/orders/{orderNo}`（最多 **6 次、间隔 `1.5s`**）等待异步回调收敛为 `PENDING_SHIP`（非生产 `mockPayEnabled === true` 时提供次级「模拟支付」按钮）；
  - **H5 端**：`mockPayEnabled === true` 时渲染「沙箱模拟收银台」卡片，点击直调 `POST /app/mall/orders/{orderNo}/mock-pay`（后端自动创建 `MOCK` 单并穿透真实 HMAC 回调），确认后立即切换「支付成功」结果视图并附查看订单 / 返回首页按钮。
- **`pages-mall/order/{list,detail}.vue`**：列表含 5 状态 Tab（全部 / 待付款 / 待发货 / 待收货 / 已完成）；待付款展示剩余倒计时、取消订单（二次确认）与去支付；已发货展示物流公司/单号一键复制与确认收货（二次确认）；详情页按主态与正交 `afterSaleStatus` 控制「申请售后」/「查看售后进度」入口。
- **`pages-mall/after-sale/{list,apply,detail}.vue`**：
  - 申请页按关联订单主态自动锁定类型（`PENDING_SHIP` ➔ `REFUND_ONLY`，`SHIPPED` / `COMPLETED` ➔ `RETURN_REFUND`）；提供快捷原因选择 + 补充说明 + 私有凭证上传（最多 6 张、`<= 5MB`，提交请求严格携带 **`evidenceKeys`** 数组而非临时 `url`）；
  - 详情页展示 `evidenceUrls` 大图预览、`auditRemark`、`returnInstructions`（商家退货收件信息）、`refundFailReason`（退款失败原因）；当 `afterSaleType === 'RETURN_REFUND' && status === 'APPROVED'` 时渲染退货物流公司/单号回填及更新表单；处于 `APPLIED` 或 `RETURN_REFUND && APPROVED` 时提供「撤销申请」二次确认按钮。

### 5.5 面向 `Spec 11D` E2E 的语义定位锚点约定

在关键交互元素上统一保留稳定 `data-testid` 属性与明确中文动作文案，便于下游 `Spec 11D` Playwright 手机视口（`390×844`）无脆弱选择器直连验收：

- 认证与门店：`auth-tab-sms`、`auth-mock-card`、`auth-mock-submit`、`auth-agreement-checkbox`、`home-store-switch`、`tenant-switch-item-{tenantId}`；
- 浏览与购物车：`home-product-card-{spuId}`、`detail-spec-option-{value}`、`detail-add-cart`、`detail-buy-now`、`cart-checkout-btn`；
- 交易与售后：`confirm-submit-order`、`pay-mock-confirm`、`order-cancel-btn`、`order-confirm-receive-btn`、`after-sale-apply-submit`、`after-sale-return-submit`、`after-sale-cancel-btn`。

---

## 6. 五步质量门禁、主包体积守卫与离线 Vitest 验收矩阵

### 6.1 全量质量门禁与主包体积校验

```bash
pnpm typecheck && pnpm lint && pnpm test && pnpm build:h5 && pnpm build:mp-weixin && pnpm check:size
```

`scripts/check-mp-size.mjs` 递归累加 `dist/build/mp-weixin` 下全部文件大小，排除分包目录 `pages-member/` 与 `pages-mall/` 后校验主包总字节数 **`< 1,887,436`（`1.8MB`）**，为微信小程序 `2MB` 平台硬上限预留充足缓冲空间。

### 6.2 离线 Vitest 核心单测矩阵（`happy-dom` + 公共 Mock `uni` 夹具，实际落盘 9 组）

| 测试文件 | 必验断言覆盖 |
| :--- | :--- |
| `__tests__/brand.spec.ts` | 品牌令牌单源 `BRAND_CONFIG`、`WOT_THEME_VARS` 与命名空间存储键前缀 |
| `__tests__/request.spec.ts` | 注入裸 `satoken-app`（禁 `Bearer `）、`X-Tenant-Id`、`X-Mp-App-Id`、`X-Trace-Id`；H5 保持相对路径、MP-WEIXIN 拼接 `VITE_API_BASE_URL`；`401`/`127002` 单飞清态跳登录防嵌套；`101005` 切兜底视图不循环跳登录；`128001` 重拉 `boot-config` 降级 |
| `__tests__/tenant.spec.ts` | 解析小程序 `scene`（`t`/`p`/`c`）与 H5 查询参数；`switchStore` 单活会话清态（主动切店先退旧态再更新 `effectiveTenantId`）；`bootConfig` 错码 `127005`/`127006`/`127008`/`127023` 进入 `error` 状态 |
| `__tests__/auth.spec.ts` | `ensureLogin` 记录 `{ path, isTabBar }` 并过滤登录页防嵌套；`applyLoginResult` 并发拉资料与购物车（`mallEnabled=false` 跳过购物车）并按 `isTabBar` 分流回跳 |
| `__tests__/sku-selector.spec.ts` | `SINGLE` 自动选中默认 SKU；`MULTI` 规格组合缺失或库存为 `0` 时实时置灰禁用；选中完整组合后返回正确价格、库存与 `skuId` |
| `__tests__/money-and-time.spec.ts` | `formatMoney` 定点格式化（大额、零元、小数位补齐、禁科学计数法与浮点毛刺）；`formatCountdown` 剩余时分秒与已过期边界 |
| `__tests__/cart-and-tabbar.spec.ts` | `mallEnabled=true` 渲染 4 Tab 且显示购物车徽标、`mallEnabled=false` 动态收敛为 2 Tab 且归零购物车；有效/失效分组计数准确 |
| `__tests__/checkout-and-pay.spec.ts` | 三级区划反查编码、默认地址挑选与选址回传；防跳价 `128023` 重拉、防重 `128024` 拦截、微信 `JSAPI` 6×1.5s 轮询与 H5 Mock 沙箱支付 |
| `__tests__/fulfillment-and-after-sale.spec.ts` | 订单分页/取消/收货与售后全链路契约标准化、`IN_PROGRESS` 禁止确认收货、售后类型自动锁定、6 张 `<= 5MB` 私有凭证与仅提交相对 `evidenceKeys`、退货物流与撤销状态门禁 |

### 6.3 本地联调与双态验真清单

1. **单体（`bootstrap :28100`）与 Cloud 网关（`cloud-gateway :28100`）双态 H5（`:28002`）验真**：游客首页浏览 ➔ 无感切门店 ➔ `mallEnabled=false` 2 Tab 降级 ➔ Mock 登录与回跳 ➔ 加购/直购结算 ➔ `128023` 跳价重拉 ➔ `MOCK` 支付回调收口 ➔ 后台发货 ➔ 确认收货 / 售后仅退款与退货退款回填 ➔ 停用租户 `101005` 兜底态。
2. **微信产物验真**：`pnpm build:mp-weixin && pnpm check:size` 通过且导入微信开发者工具无编译报错与主包超限警告。

---

## 7. 实施工单拆解（`T0 ~ T5`，统一挂靠 `-R atengk/ateng-solid`，前缀 `[mp]`）

| 工单 | 依赖 | 范围与核心交付物 | 完成验收标准 |
| :---: | :---: | :--- | :--- |
| **`T0`** | — | **建仓、Detach 裁剪、治理门禁与根工作区纳管**：创建 `atengk/ateng-solid-mp`（`main`+`dev`），基于 `skiyee/unibest@base`（`8277fab1`）裁剪冗余平台/库并接入 `@wot-ui/ui@^2.6.0`；同步 `LICENSE`/`NOTICE`/治理文档/`.githooks/`/`.github/workflows/ci.yml`/`scripts/check-mp-size.mjs`；更新根仓 `workspace.sh`、`solid.sh mp` 与 `issue-tracker.md` | 空壳仓库五步门禁与 `check:size` 在 `dev` 首次跑绿；`workspace.sh check-rules` 正常且 `solid.sh check mp` 可识别目标 |
| **`T1`** | `T0` | **基础设施、40 端点契约、核心 Store 与双态 TabBar**：落地 `brand.ts`、`platform.ts`、`request.ts`（含上传与错码分层矩阵）、`types.ts`/`member.ts`/`mall.ts`、`tenant`/`auth`/`cart` 三 Store、`scene.ts`/`format.ts`/`sku.ts`、`App.ku.vue`、`SolidTabbar.vue` 与 `BootFallbackView.vue` | `typecheck` 通过，请求头注入、双端 URL 解析与错码拦截链路完整闭合 |
| **`T2`** | `T1` | **认证中心、会员分包与纯会员首页降级态**：交付 `pages/auth/login.vue`（四态登录与协议勾选）、`pages/mine/index.vue`、`pages-member/{profile,tenant-switch,about}.vue` 与 `pages/home/index.vue` 的 `mallEnabled=false` 纯会员门户分支 | 微信/短信/Mock 登录回跳、头像直传即刷新、绑号冲突 `127003` 与单活切店清态完备 |
| **`T3`** | `T1`,`T2` | **商城浏览与购物车核心页**：交付 `home` 商城渲染态、`pages/category/index.vue`、`pages/cart/index.vue`、`pages-mall/product/{list,detail}.vue`（结构化详情块 + 实时 SKU 矩阵弹层），补齐 `EXT:MALL` 围栏与 `data-testid` | 游客浏览、4 态排序、无 HTML 渲染、SKU 缺货置灰、加购/直购跳结算参数完整 |
| **`T4`** | `T3` | **地址、结算收银、订单与整单售后闭环**：交付 `pages-mall/address/{list,edit}.vue`（分包三级 `wd-cascader` + 微信导入）、`order/{confirm,pay-result,list,detail}.vue`、`after-sale/{list,apply,detail}.vue` | 防跳价重拉、`clientOrderToken` 防重、微信 `JSAPI` 轮询/H5 Mock 收银、物流复制、两类售后与私有凭证 `evidenceKeys` 提交全闭环 |
| **`T5`** | `T4` | **离线单测、双态联调与 1:1 文档收口**：补齐 6 组 Vitest 离线单测并跑通完整门禁；联调单体 + Cloud 网关双态验证核心链路与主包体积；1:1 逆向沉淀子仓 `README.md`/`AGENTS.md`/`CONTEXT.md`/`llms.txt` 与 `docs/adr/0001-custom-tabbar-and-thin-native-transport.md` 并更新根仓状态索引 | 全量门禁全绿、主包 `< 1.8MB`、双态联调通过，正式解锁下游 `Spec 11D`（`e2e/` 手机视口验收与 `adapters/mp.mjs` 裁剪收口） |
