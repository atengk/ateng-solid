# 第三阶段详细实施规格 — Spec 11D：移动端全栈双态 E2E 验收、脚手架脱壳 v1.3 裁剪收口与全仓文档同步

> **文档状态**：`已完成工程交付与全仓文档收口（追踪父单：#342；子工单 T1 ~ T8 #343 ~ #350 均已闭环；上游底座 B90/B91/C26 正式发版与 main 锁版独立推进，微信开发者工具真机验收见第 6 章人工签收清单）`（依据 [`AGENTS.md`](../../AGENTS.md) 重型任务门禁）。
>
> **上游蓝图与决策真源**：[第三阶段总蓝图](./phase3-mobile-mini-program-blueprint.md) · [`Spec 11A`（安全接缝与会员底座）](./phase3-spec11a-security-seam-and-member.md) · [`Spec 11B`（精简示范精品商城）](./phase3-spec11b-mall.md) · [`Spec 11C`（移动端小程序独立建仓）](./phase3-spec11c-mp.md) · [`scaffold-customization-spec.md`（脚手架脱壳规格）](./scaffold-customization-spec.md) · [`ADR-0008`（脚手架脱壳与架构形态裁剪）](../adr/0008-scaffold-customization-and-agent-handoff.md) · [`ADR-0011`（根工作区双驱动 E2E 测试）](../adr/0011-workspace-dual-driven-e2e-testing.md) · [`ADR-0013`（移动端小程序与 C 端双层扩展架构）](../adr/0013-mobile-mini-program-and-c-end-extension-architecture.md) · [`e2e/CONTEXT.md`](../../e2e/CONTEXT.md) · [`ateng-solid-mp/CONTEXT.md`](../../ateng-solid-mp/CONTEXT.md) · [`contracts.md`](../agents/contracts.md) · [`documentation-specification.md`](../agents/documentation-specification.md)

---

## 1. 范围收敛、领域词汇增量、克制 ADR 修订与明确非目标

### 1.1 本期交付范围（Spec 11D）

在 `Spec 11A`（安全接缝与 `ext-member`）、`Spec 11B`（`ext-mall` 与弱耦合支付闭环）与 `Spec 11C`（`ateng-solid-mp` 建仓、全站 19 页与五步门禁）均已完成工程交付的基础上，本期作为第三阶段收官规格，聚焦打通 **全端自动化验收、白标脱壳适配与全仓文档一次性拉平** 五大块：

1. **后端 `ext-mall` 非生产秒级超时覆写接缝**：在保持生产默认 `30` 分钟且数据库探针严格只读的前提下，增补默认关闭、生产启动期 Fail-Fast 物理熔断的秒级超时覆写配置，使实时 E2E 可黑盒验证读写侧惰性过期与定时扫表自动关单回库。
2. **`ateng-solid-mp` 最小源头收口（Track 1）**：消除首页 `EXT:MALL` 围栏外孤立 `v-else` 编译陷阱；收口分散的 7 处品牌主色硬编码并补齐 `SolidBrandMark.vue` 无图降级（`monogram` / `custom`）及 `brand.spec.ts` 动态断言；拆分纯会员底栏单测与商城购物车单测；修复 `.cliff.toml` 与 `.github/` 4 处从 VBen 复制残留的模板文案。
3. **根仓 `e2e/` 手机视口全端协同验收**：保持双管理端 Project 架构并在测试夹具内按需派生 `390×844` 手机视口上下文；新增本地回环离线微信协议替身 `wechat-mp-mock-server.ts` 与 `ext-member`、`ext-mall`、`mp` 三档 `--suite`；覆盖 `ext=off` 纯内核零回归、单体与 Cloud 三壳双态等效以及双轨管理端 × H5 全链路交易/售后闭环（同步闭环 `Spec 11C` 遗留的双态 H5 手工联调项）。
4. **脚手架脱壳引擎升级 `SCHEMA_VERSION = '1.3'` 与 `adapters/mp.mjs`**：新增 `mpVariant: 'mp' | 'none'`、显式强依赖拦截与旧清单隐式兼容自动收敛、`single-mp` 单仓探测（优先于 `single-admin-web`）、`extensions-manifest.mjs` `mp` 资产域与 `e2e.extraPaths`、无图首字母徽标降级、`--mp-appid` 仅写 `.env.local` 零凭据落盘、`guards.mjs` 底座快照与 `solid-mp` 残留扫描、`workspace.sh` 单仓分发、`root.mjs`/模板联动与 `--verify` 五步门禁，以及真实工作区拷贝全维度回归。
5. **全仓 1:1 文档一次性拉平与微信真机人工签收清单**：同步拉平滞后的脱壳规格、定制引擎 README、引导 Skill、`e2e/README.md`、`ateng-solid-mp/README.md` 及根仓索引文档，并附非阻塞微信开发者工具真机人工签收清单。

### 1.2 领域词汇增量（落盘 `e2e/CONTEXT.md`）

严格延续纯词汇表形态（零框架实现细节），在 [`e2e/CONTEXT.md`](../../e2e/CONTEXT.md) 增量沉淀 2 个核心概念；移动端消费业务术语继续统一沿用 [`ateng-solid-mp/CONTEXT.md`](../../ateng-solid-mp/CONTEXT.md) 既有的 12 项规范术语（会员、游客态、启动引导配置、门店上下文、独立小程序态、平台聚合态、单活会话切店清态、纯会员壳态 / 商城闭环态、直购结算、购物车结算、结构化详情块、整单售后）：

- **全端协同验证 (Cross-Client Collaborative Verification)**：同时驱动 PC 管理后台与移动端消费界面，在同一业务场景内验证后台运营配置与前端消费状态实时联动的验收模式。_避免混用_：单端接口造数替代消费端真实渲染、脱离管理端独立跑消费端冒烟。
- **离线协议替身 (Offline Protocol Stub)**：在本地回环托管、遵循外部三方开放接口协议的可控模拟服务，用于零公网与零真实商户或应用密钥的全链路验收。_避免混用_：业务代码测试后门、联调直连生产或外部沙箱接口。

### 1.3 克制 ADR 边界

本规格的 `mpVariant` / `SCHEMA_VERSION = '1.3'` 与手机视口全端协同、离线协议替身及非生产秒级超时覆写，均属既有系统级架构决策的自然演进，**不新建 `ADR-0014`**；改为增量修订以下三份既有 ADR：

- [`ADR-0008`](../adr/0008-scaffold-customization-and-agent-handoff.md)：增补 `SCHEMA_VERSION = '1.3'`、`mpVariant` 形态裁剪、`single-mp` 单仓独立脱壳、`adapters/mp.mjs` 零凭据与单裁商城边界、隐式旧清单兼容收敛及 `MP_ANCHORS` / `solid-mp` 守卫。
- [`ADR-0011`](../adr/0011-workspace-dual-driven-e2e-testing.md)：增补 `ateng-solid-mp` 手机视口（`390×844`）全端协同验证、本地回环离线协议替身与非 `prod` 受控秒级超时覆写（`prod` 启动期物理熔断、坚守 DB 观测探针只读边界）。
- [`ADR-0013`](../adr/0013-mobile-mini-program-and-c-end-extension-architecture.md)：刷新状态注记至 `Spec 11A ~ 11C` 已完成交付、`Spec 11D` 详规已定稿就绪。

### 1.4 明确非目标（Out of Scope）

1. **上游底座发版与 `main` 分支锁版不混入本期**：`ateng-boot`（`1.2.3-SNAPSHOT`：`B90`/`B91`）与 `ateng-cloud`（`1.2.1-SNAPSHOT`：`C26`）的正式发版、锁回正式版本号及合入 `main` 分支，独立安排在第三阶段（`Spec 11A ~ 11D`）全部关单后统一执行；本期全部工程实施与脱壳回归均在 `dev` 分支完成（脱壳回归按需传入 `--allow-prerelease`）。
2. **严禁直接修改外部底座仓库源码**：不在本期改动 `ateng-boot`、`ateng-cloud`、`ateng-ui` 源码。
3. **坚守 `e2e/` 数据库观测探针只读边界**：严禁向 `db-probe.ts` 添加写库方法或允许测试直接回拨 `ext_mall_order.expire_time` / `ship_time` 绕过业务约束。
4. **不新增 H5 生产 Docker 镜像与容器编排服务**：延续 `ADR-0013` 边界，根仓 `deploy/compose/` 仅在后端与任一 PC 管理端同时保留时留存聚合编排，纯「后端 + 小程序」场景直接使用 `<slug>-server/deploy/compose/`。
5. **长周期调度不进入实时 E2E 等待**：`7 天自动确认收货` 属跨天定时任务，维持由后端可注入 `Clock` 的离线单测守卫，不在实时 E2E 中等待或开设回拨写库后门。
6. **微信开发者工具真机扫码与真实商户微信支付不阻塞自动化关单**：二者依赖本机 GUI 工具与真实商户资质，统一沉淀于第 6 章人工签收清单。

---

## 2. 后端极小配置接缝与 `ateng-solid-mp` 最小源头收口（Track 1）

### 2.1 `ext-mall` 非生产秒级超时覆写接缝

为使实时全栈 E2E 在零违背数据库只读探针前提下真实闭环「读写侧惰性过期（`128025`）」与「后台扫表先查后关 + 库存原子回补」，仅引入最小受控非生产覆写接缝：

| 目标类 | 变更内容与边界约束 |
| :--- | :--- |
| `SolidExtMallProperties` | 新增 `private int orderExpireSecondsOverride = 0;`（默认 `0` 表示关闭，继续沿用既有 `orderExpireMinutes` `[5, 1440]` 语义）；`setOrderExpireSecondsOverride(int)` 对 `<= 0` 归一为 `0`，对 `> 0` 强制夹紧至 **`[5, 3600]`** 秒，防止极端值造成瞬间过期或超长挂起 |
| `ExtMallStartupAndProdGuard` | 在 `validate()` 的 `isProdProfileActive(environment)` 分支新增硬熔断：若 `properties.getOrderExpireSecondsOverride() > 0`，立即抛出 `IllegalStateException("生产环境启用 ext-mall 严禁配置 order-expire-seconds-override")`，与 `mock-pay-enabled` / `allow-mock-in-prod` 保持同等级生产物理锁死 |
| `MallOrderService` | 创建订单计算 `expireTime` 时判断：`orderExpireSecondsOverride > 0 ? now.plusSeconds(overrideSeconds) : now.plusMinutes(expireMinutes)`；其余展示与关单状态机零改动 |
| 生产与示例 YAML | `bootstrap`、`cloud-system`、`deploy/nacos/ateng-solid-cloud-system.yaml` 保持零默认开启值（维持属性默认 `0`，仅由 E2E 编排通过 `--ateng.solid.ext.mall.order-expire-seconds-override=25` 动态注入） |
| 离线单测守卫 | 在 `ExtMallAutoConfigurationAndContractTest` 与守卫单测补齐 4 类断言：`0`/负数归零、正数夹紧 `[5, 3600]`、非 `prod` 覆写 `expireTime` 按秒生效、`prod` Profile 启用覆写启动 Fail-Fast 拦截 |

### 2.2 `ateng-solid-mp` 四项最小源头收口

为确保 `adapters/mp.mjs` 脱壳与单裁商城后源码编译与单测 100% 洁净通过，前置完成四项最小源头整理：

1. **消除 `src/pages/home/index.vue` 孤立 `v-else` 模板陷阱**：
   - 现状：`<!-- === EXT:MALL:END === -->` 紧接 `<view v-else class="flex flex-col gap-4">`，按围栏直接剥离会导致 Vue 编译报错（`v-else has no adjacent v-if`）。
   - 收口：将纯会员门户分支改为独立 `<view v-if="!tenantStore.mallEnabled" class="flex flex-col gap-4">`；单裁商城剥除围栏块后，可同步或直接使用无条件纯会员分支，保证任何裁剪态下零编译错误且零请求 `/app/mall/**`。
2. **品牌主色硬编码收口、无图视觉降级与动态品牌单测**：
   - 将分散在 `src/pages/auth/login.vue`、`src/pages/home/index.vue`、`src/pages/cart/index.vue`、`src/pages-member/profile/index.vue`、`src/pages-mall/product/detail.vue`、`src/pages-mall/address/list.vue` 与 `src/pages-mall/data/fulfillment-flow.ts` 共 **7 处** `#1D4ED8` 硬编码统一收敛为 `var(--solid-mp-primary)` 或读取 `BRAND_CONFIG.primary`；
   - 在 `src/config/brand.ts` 参照 `admin-web` 扩展 `BrandMarkMode = 'default' | 'monogram' | 'custom'`、`markMode: 'default'`、`customLogoUrl: ''` 与 `resolveBrandMonogram(shortName)`（取品牌短名首字符，英文字母转大写，空值兜底 `'A'`）；
   - 升级 `src/components/SolidBrandMark.vue` 默认消费 `BRAND_CONFIG`（动态主色与 `aria-label`），按 `markMode` 分支渲染：`'default'` 渲染三阶精密基座、`'monogram'` 渲染主色圆角首字母几何徽标、`'custom'` 渲染 `<image :src="BRAND_CONFIG.customLogoUrl" mode="aspectFit" />`；
   - 改造 `__tests__/brand.spec.ts` 改为基于 `BRAND_CONFIG` 动态断言色值映射、`WOT_THEME_VARS` 与 `brandStorageKey` 契约，彻底消除脱壳换色/换存储前缀后的假阳性报错。
3. **拆分纯会员与商城单元测试**：
   - 将原有 `__tests__/cart-and-tabbar.spec.ts` 拆分为两份职责单一的套件：
     - **`__tests__/tabbar.spec.ts`**（行业中立，单裁商城后完整保留并全绿）：校验 `getVisibleTabBarItems` 商城开启/关闭动态收敛与路由辅助函数；
     - **`__tests__/cart.spec.ts`**（商城专属，随 `mall` 裁剪一并物理删除）：校验购物车 `mallEnabled && isLoggedIn` 双门控、有效/失效分组与角标同步。
4. **清理 4 处 VBen 模板复制残留**：
   - 修正 `ateng-solid-mp/.cliff.toml`、`.github/ISSUE_TEMPLATE/config.yml`、`.github/PULL_REQUEST_TEMPLATE.md` 与 `.github/dependabot.yml` 中残留的 `ateng-solid-admin-web-vben`、`[admin-web-vben]` 及 `VBen 原生能力` 文案，统一对齐 `ateng-solid-mp` 与 `[mp]`。

---

## 3. 根仓 `e2e/` 移动端全栈双态闭环架构与编排规范

### 3.1 配置、夹具、新增三档 `--suite` 与编排脚本

1. **运行时配置扩展（`e2e/src/core/config.ts` & `e2e/.env.example`）**：
   - 新增 `mpWebUrl`（读取 `E2E_MP_WEB_URL`，默认 `http://localhost:28002`），纳入 `assertSafeTargetUrl` 本地安全护栏检查；
   - 新增可选环境变量 `E2E_WECHAT_MP_MOCK_URL`（由 `scripts/solid.sh` 自动托管拉起并注入，支持外部预设跳过自启）。
2. **手机视口协同夹具（`e2e/src/fixtures/test-fixtures.ts`）**：
   - `e2e/playwright.config.ts` 保持既有 `admin-web`（`28000`）与 `admin-web-vben`（`28001`）双 Project 不变，避免破坏既有桌面端全量回归语义与增加无谓的第 3 次后端/桌面重跑；
   - 在 `test-fixtures.ts` 新增 `createMpPage(options?)` 工具夹具：每次按需创建隔离的 `BrowserContext`（固定 `viewport: { width: 390, height: 844 }`、`isMobile: true`、`hasTouch: true`、`baseURL: e2eConfig.mpWebUrl`，支持按用例覆写 `query`/初始状态），自动对新建 `Page` 挂载 `invariants.attachToPage` 零异常追踪器，并登记 LIFO 逆序释放清理，天然在单用例内完成「双轨管理端 ⇄ 手机视口 H5」全端协同验证。
3. **编排规划与切片路由（`e2e/src/core/orchestration.ts`）**：
   - `TestSuiteTier` 新增 **`ext-member`**、**`ext-mall`**、**`mp`** 三档（共计 26 档）：
     - `ext-member`：单步 `@ext-member`（要求 `tenant=true`、`captcha=false`）；
     - `ext-mall`：单步 `@ext-mall`（要求 `tenant=true`、`captcha=false`）；
     - `mp`：聚合双步——先执行 `ext-member` 切片，再切换后端参数执行 `ext-mall` 切片（独立按需重启，测后统一还原）；
   - `--suite all` 的 `grepInvert` 追加 `@ext-member|@ext-mall`，守卫纯内核 `ext=off` 基线零干扰；
   - 同步在 `e2e/src/core/orchestration.ts` 单测与 `e2e/tests/unit/orchestration.spec.ts` 覆盖新增 3 档规划及禁 `--captcha true` 约束。
4. **`scripts/solid.sh test` 编排联动**：
   - 仅当 `--suite` 为 `ext-member`、`ext-mall` 或 `mp` 时：
     - 调用 `ensure_test_mp_running` 检查或以 `dev` 模式按需拉起 `ateng-solid-mp` H5（监听 `28002`），测后在 `cleanup_test_server_state` 统一按原状态停止或保留；
     - 在 `ext-member` 与 `mp`（执行 `ext-member` 切片期）拉起本地回环微信协议替身 `wechat-mp-mock-server.ts` 并注入 `E2E_WECHAT_MP_MOCK_URL`；
   - `invoke_server_for_mode_with_flags` 参数注入规范（**非目标扩展继续显式注入 `false`，Cloud 态必须同时向 `cloud-auth` 与 `cloud-system` 注入完整 `SOLID_EXT_MEMBER_*` 参数**）：
     - `ext-member` 切片：`SOLID_EXT_MEMBER_ENABLED=true`、`SOLID_EXT_MEMBER_MOCK_LOGIN_ENABLED=true`、`SOLID_EXT_MEMBER_ALLOW_MOCK_IN_PROD=false`、`SOLID_EXT_MEMBER_ALLOW_PUBLIC_TENANT_LIST=true`、`SOLID_EXT_MEMBER_SMS_ENABLED=true`、`SOLID_EXT_MEMBER_SMS_DEV_LOG_ONLY=true`、`--ateng.boot.wechat.mp.api-base-url=${TEST_WECHAT_MP_MOCK_URL}`；
     - `ext-mall` 切片：同步开启 `ext-member`（`mock-login=true`、`allow-public-tenant-list=true`、`sms=true`、`dev-log-only=true`）、`SOLID_EXT_PAY_ENABLED=true`（`allow-mock-in-prod=false`、`SOLID_EXT_PAY_PUBLIC_NOTIFY_BASE_URL=http://127.0.0.1:28100`）、`SOLID_EXT_MALL_ENABLED=true`、`SOLID_EXT_MALL_MOCK_PAY_ENABLED=true`、`SOLID_EXT_MALL_ALLOW_MOCK_IN_PROD=false`、`--ateng.solid.ext.mall.order-expire-seconds-override=25`、`--ateng.solid.ext.mall.scheduler.fixed-delay-ms=5000`。

### 3.2 本地离线微信协议替身（`e2e/src/mocks/wechat-mp-mock-server.ts`）

完全复用既有 `e2e/src/mocks/` 零外依赖纯 Node `node:http` 范式（导出 `startWechatMpMockServer` + `WechatMpMockClient` + CLI 入口，绑定 `127.0.0.1:0` 随机端口 + `--ready-file` 原子写就绪文件）：

| 协议路径 / 控制面 | 默认响应行为 | 可控异常/故障注入模式（`/__mock/mode`） |
| :--- | :--- | :--- |
| `GET /__mock/health` · `POST /__mock/{mode,reset}` · `GET /__mock/requests` | 就绪探测、模式切换、请求留痕查询与清空 | 支持按用例隔离重置计数与模式 |
| `POST /cgi-bin/stable_token` | 返回 `{"access_token":"mock_tok_<seq>","expires_in":7200}` | `token-invalid-once`：首次业务调用触发 `40001`，验证底座 `ateng-boot-wechat-mp` 自动强刷并重试 1 次成功 |
| `GET /sns/jscode2session` | 按 `js_code` 返回确定性 `openid` / `unionid` / `session_key`（零明文日志泄漏） | `code-invalid`：返回 `{"errcode":40029,"errmsg":"invalid code"}` |
| `POST /wxa/business/getuserphonenumber` | 校验请求体 `code`，返回 `phone_info` 且 `watermark.appid` 与配置客户端一致 | `phone-appid-mismatch`：返回不匹配 `watermark.appid`，验证后端抛出 `127014` |
| `POST /wxa/getwxacodeunlimit` | 返回合法 PNG 魔数二进制流（`89 50 4E 47 ...`，`image/png`） | `qrcode-error`：返回 JSON `{"errcode":41030,"errmsg":"invalid page"}`，验证后端 JSON 错误嗅探并转译 `127016` |

### 3.3 `ext=off` 纯内核零回归增量（`smoke.spec.ts` & `cloud-parity.spec.ts`）

- 新增共享动作函数（位于 `e2e/src/pages/admin-actions.ts` 或对应 `ext-{member,mall}-actions.ts`）：
  - `verifyMemberExtOffEndpointsRejected`：覆盖 `/app/auth/boot-config`、`/app/auth/tenants`、`/app/auth/mock/login`、`/app/member/profile`、`/admin/ext/member/users/page`、`/admin/ext/member/clients/page`（单体校验未挂载拒止；Cloud 网关态校验受保护路径匿名直返 `401`）；
  - `verifyMemberExtOffPagesNotFound`：双管理端直访 `/ext/member/users` 与 `/ext/member/clients` 均落 `404 · 页面不存在`；
  - `verifyMallExtOffEndpointsRejected`：覆盖 `/app/mall/public/home`、`/app/mall/cart`、`/app/mall/orders/page`、`/admin/ext/mall/banners/page`、`/admin/ext/mall/categories/tree`、`/admin/ext/mall/products/page`、`/admin/ext/mall/orders/page`、`/admin/ext/mall/after-sales/page`（Cloud 网关受保护路径匿名 `401`）；
  - `verifyMallExtOffPagesNotFound`：双管理端直访 `/ext/mall/{banners,categories,products,orders,after-sales}` 均落 `404`。
- 在 `smoke.spec.ts` 与 `cloud-parity.spec.ts` 同步挂入上述 4 组守卫，延续既有 18 项扩展零回归标准。

### 3.4 `@ext-member` 全端双态闭环清单（`e2e/tests/e2e/ext-member.spec.ts`）

单用例同时兼容 `--mode monolith` 与 `--mode cloud`（`targetVariant` 隔离前缀，支持双管理端 Project）：

1. **Cloud 零信任与 `C26`/`B91` 边界（Cloud 态触发）**：`assertCloudInternalShellsReady` 后直击 `cloud-auth` 与 `cloud-system` 缺 `SA-SAME-TOKEN` 返 `403`；验证 `/app/auth/boot-config` 携带非法格式 `X-Tenant-Id` 返回 `400`（`C26`）；验证已登录会员伪造他店 `X-Tenant-Id` 被网关强制锁死为归属租户。
2. **三租户套餐门控与物理表核验**：只读 DB 探针确认 `ext_member_{user,identity,client}` 3 张表存在；构造 `e2e_mem_on`（授 `member` 不授 `mall`）、`e2e_mem_b`（授 `member` 用于切店）与 `e2e_mem_off`（未授 `member`），验证 `e2e_mem_off` 调 `boot-config` 抛 `127023`。
3. **双轨管理端 2 页（`66100` / `66200`）**：
   - 在 `66200 终端应用配置` 通过 UI 新建微信小程序客户端（验证 `app_secret` 仅写不回显、只读 DB 确认密文存储、留空编辑不覆盖原私钥）；
   - 触发探活测试（联动离线微信替身 `token-invalid-once` 模式验证 `40001` 强刷重试成功）；
   - 触发小程序码生成（核验 `image/png` 字节流与魔数，切 `qrcode-error` 负测 `127016`）；
   - 在 `66100 会员管理` 验证按手机号精确检索、查看详情、启停会员（停用后 C 端请求返 `127002`）与强制踢下线。
4. **手机视口 H5（`390×844`）与四态认证闭环**：
   - `boot-config` 返回 `mallEnabled: false` 时，核验底部自定义 `SolidTabbar` 仅渲染 **2 Tab**（首页 / 我的）且零发出 `/app/mall/**` 请求；
   - 勾选协议后走「一键演示登录」完成 Mock 登录与非登录页原路回跳；
   - 走短信验证码登录：触发 `POST /app/auth/sms/send`，经只读 Redis 探针读取 `member:sms:login:{tenantId}:{phone}`（带全局前缀）核销登录，验证 `satoken-app` 键存在且 `activeTimeout = -1` 跨网关存活；
   - 经 API 走微信 `POST /app/auth/wx-mp/login` 验证 `jscode2session` + `getuserphonenumber` 建档、`phone-appid-mismatch` 负测 `127014`，并验证同门店已绑手机号再次绑定触发 `127003`；
   - 个人资料页编辑昵称与上传合法 PNG 头像（`<= 2MB`），核验上传响应直接刷新预览与非 PNG 魔数拒止；
   - 聚合态点击 `home-store-switch` 切至 `e2e_mem_b` 完成二次确认并验证单活会话清态（退出旧态、更新 `effectiveTenantId`）；
   - 管理端停用 `e2e_mem_b` 后，在途 C 端请求触发 `101005` 并展示全屏 `BootFallbackView`（「门店暂不可用」），严禁跳登录死循环。

### 3.5 `@ext-mall` 全端双态闭环清单（`e2e/tests/e2e/ext-mall.spec.ts`）

后端联开 `ext-member + ext-mall + ext-pay` + `mock-login` + `mock-pay` + `order-expire-seconds-override=25` + `scheduler.fixed-delay-ms=5000`；前置构造 `e2e_mall_on`（双授 `member + mall`）与 `e2e_mall_only_mem`（仅授 `member`），并为 `e2e_mall_on` 经 `POST /admin/ext/pay/merchants` 创建默认启用的 `MOCK` 支付商户（含随机生成 `mockSecret`）：

1. **Cloud 零信任与 9 表物理核验**：Cloud 态直击内部壳缺 `SA-SAME-TOKEN` 返 `403`；只读 DB 核验 `ext_mall_{banner,category,spu,sku,cart_item,address,order,order_item,after_sale}` 9 张表全部存在。
2. **双轨管理端 5 页运营准备（`67100 ~ 67500`）**：通过 UI/API 在 `e2e_mall_on` 创建启用轮播、两级分类、单规格与多规格 SPU/SKU（含公开素材上传与纯结构化 `TEXT`/`IMAGE` 详情块，禁 HTML），在首页与商品列表可见。
3. **手机视口 H5（`390×844`）游客浏览、回跳与加购结算**：
   - 游客态打开商城首页（确认 4 Tab、零 `v-html`），进入商品详情页核验结构化详情块渲染与无货 SKU 实时置灰；
   - 点击 `detail-add-cart` / `detail-buy-now` 拦截跳登录，完成 Mock 登录原路回跳；
   - 走购物车增改删与收货地址 CRUD（只读 DB 验证 `ext_mall_address.receiver_phone` 密文落库）；
   - 验证结算确认防跳价（`128023`：改价后提交旧 `expectedPayAmount` 被拒并刷新 `preview` 与新令牌）、防重提交（`128024`：并发重放同一 `clientOrderToken`）、以及并发下单库存原子扣减防超卖；
   - 手机视口 H5 提交订单进入 `pay-result`，点击 `pay-mock-confirm` 确认沙箱模拟支付（穿透 `ext-pay` HMAC 验签回调与 `REQUIRES_NEW` 独立事务监听器），断言订单主状态推进至 `PENDING_SHIP` 且只读 DB 核验不可变 `ext_mall_order_item` 快照与地址快照；
   - 验证买家主动取消未付单并原子回补 SKU 库存。
4. **单切片 `25s` 超时关单双通道专项（零写库探针）**：
   - 并发通过 API 创建两笔未支付测试单 **订单 A** 与 **订单 B**（记录下单前/后 SKU 库存快照）；
   - 真实等待约 `26s`（刚越过 `25s` 覆写到期线）：立即对 **订单 A** 调用详情读取/支付接口，断言触发读写侧实时惰性过期（`CLOSED` / `128025`）且 SKU 库存回补；
   - 对 **订单 B** 不调用详情读取，继续等待 `1~2` 轮 `5s` 后台扫表（最长约 `12s`），轮询只读 DB 断言状态自动推进为 `CLOSED` 且 SKU 库存完整回补。
5. **履约、两类整单售后、越权与降级闭环**：
   - 待发货订单申请 `REFUND_ONLY` 仅退款 ➔ 管理端审核同意触发 `MOCK` 原路退款 ➔ 断言售后 `REFUNDED`、主单 `CLOSED` + `after_sale_status = REFUNDED` 且 **SKU 库存自动回补**；
   - 另一已支付订单由管理端 `67400` UI 填写物流发货推进 `SHIPPED` ➔ 买家上传私有凭证图片（仅提交 `evidenceKeys`）申请 `RETURN_REFUND` 退货退款 ➔ 验证在途售后拦截确认收货（`128026`）➔ 管理端审核通过 ➔ 买家 H5 回填退货物流 ➔ 管理端确认收货触发原路退款 ➔ 断言退款成功且 **SKU 库存不自动回补**；
   - 第三笔已发货订单走买家确认收货推进 `COMPLETED`；
   - 用另一会员会话访问上述订单/售后单校验 IDOR 越权拦截；
   - 切入仅授 `member` 的 `e2e_mall_only_mem` 租户直调商城接口验证触发 `128001` 自动降级为 2 Tab 纯会员态。

---

## 4. 脚手架脱壳定制引擎 `SCHEMA_VERSION = '1.3'` 与 `adapters/mp.mjs` 规格（Track 2）

### 4.1 Schema `1.3` 契约、向后兼容与单仓探测（`schema.mjs` / `derive.mjs` / `index.mjs`）

- **版本号**：`SCHEMA_VERSION = '1.3'`，`SUPPORTED_SCHEMA_VERSIONS = ['1.0', '1.1', '1.2', '1.3']`。
- **新增字段与 CLI 参数**：

| 字段层级 | 键名 | CLI 参数 | 取值 / 校验 / 派生默认值 |
| :--- | :--- | :--- | :--- |
| 顶层 | `mpVariant` | `--mp <mp\|none>` / `--mp-variant` | `'mp' \| 'none'`；交互向导、`--init-config` 与 `project-customize` Skill 必问且默认推荐 **`'none'`** |
| `overrides` | `mpRepoName` | `--mp-repo-name` | 默认 `<artifactPrefix>-mp`（校验 slug 格式与保留标识冲突） |
| `overrides` | `mpAppTitle` | `--mp-title` | 可选；未传时按是否保留 `mall` 智能派生——保留 `mall` 为 **`${brandShortName} 商城`**，单裁 `mall` 为 **`${brandShortName}`** |
| `overrides` | `mpAppId` | `--mp-appid` | 可选；非空时强制校验 `^wx[0-9a-f]{16}$`，**严格仅写入 `.gitignore` 忽略的 `ateng-solid-mp/.env.local`** |

- **显式拦截 vs 隐式兼容收敛（100% 保护 `v1.2` 旧清单与 `REAL-EXT-*` 回归）**：
  1. 工作区全 `none` 校验扩展为：`serverMode === 'none' && adminWebVariant === 'none' && mpVariant === 'none'`（支持纯「后端 + 小程序」与纯「小程序」形态）。
  2. **显式传入 `--mp mp`（或清单显式 `mpVariant: 'mp'`）**：当 `serverMode !== 'none'` 且 `extensions` 未包含 `member` 时，**直接前置报错拦截**，严禁产出 `/app/**` 全 `404` 的坏工程。
  3. **未显式传入 `mpVariant`（含消费 `1.0 ~ 1.2` 旧清单及非交互缺省）**：
     - 若工作区不存在 `ateng-solid-mp/` 目录 ➔ 视为 `'none'`；
     - 若工作区存在 `ateng-solid-mp/` 且（`serverMode === 'none'` 或 `extensions` 包含 `member`，含默认 `'all'`）➔ 默认 `'mp'` 防误删；
     - 若工作区存在 `ateng-solid-mp/` 且 `serverMode !== 'none'` 且用户**显式排除了 `member`**（例如 `--extensions none` 或 `--extensions file`）➔ 自动收敛为 `'none'`（物理移除 `ateng-solid-mp/`）并记录告警 `MP_AUTO_PRUNED_WITHOUT_MEMBER`，确保既有旧清单与真实仓拷贝单测零破坏。
- **单仓独立探测修复（`detectWorkspaceContext`）**：
  - 新增 **`single-mp`** 模式，判定特征：`fs.existsSync(manifest.config.ts) || fs.existsSync(pages.config.ts)` 或 `package.json` 包含 `@dcloudio/uni-mp-weixin`；
  - **探测顺序硬约束**：`single-mp` **必须排在 `single-admin-web` 之前**（二者均同时存在 `package.json` 与 `src/config/brand.ts`）；
  - `single-mp` 校验规则：强制 `serverMode === 'none'`、`adminWebVariant === 'none'`、`mpVariant === 'mp'`，且 `extensions` 必须包含 `member`（允许 `--extensions member` 单裁商城，拦截 `--extensions none`）。

### 4.2 `extensions-manifest.mjs` 新增 `mp` 资产域与 `e2e.extraPaths`

1. 扩展 `ExtensionSpec` 结构新增 `mp: { moduleDirs, extraPaths, jsMarkerBlocks, htmlMarkerBlocks }`，同步更新 `normalizeExtensionsManifest`、`collectExtensionExclusionPaths`（支持 `'mp'` 作用域）与 `pruneFrontendExtensionAssets`（支持 `targetKey = 'mp'`，其中 `htmlMarkerBlocks` 复用既有 `stripXmlMarkerBlocks` 剥离 `<!-- === EXT:MALL:START/END === -->`）。
2. 为 **`mall`** 完整登记 `mp` 裁剪项：
   - **7 个段级围栏文件**：`vite.config.ts`（JS）、`pages.config.ts`（JS）、`scripts/ensure-base-files.mjs`（JS）、`src/tabbar/config.ts`（JS）、`src/App.vue`（JS）、`src/pages/home/index.vue`（JS + HTML）、`src/pages/mine/index.vue`（JS + HTML）；
   - **整目录/整文件删除项**：`src/api/mall.ts`、`src/stores/cart.ts`、`src/utils/sku.ts`、`src/pages/category`、`src/pages/cart`、`src/pages-mall`、`__tests__/cart.spec.ts`、`__tests__/sku-selector.spec.ts`、`__tests__/checkout-and-pay.spec.ts`、`__tests__/fulfillment-and-after-sale.spec.ts`；
   - **自动生成缓存清理项**：`src/pages.json`、`src/manifest.json`、`src/types/uni-pages.d.ts`（防止 `ensure-base-files.mjs` 因旧生成文件非空跳过重写而残留已删页面）。
3. 为 **`member`** 与 **`mall`** 补充各自新增的 `e2e.extraPaths`（离线微信协议替身及对应 `clients/`、`core/`、`pages/`、`tests/e2e/`、`tests/unit/` 文件）。

### 4.3 `scripts/customize/adapters/mp.mjs` 脱壳与单裁商城流程

1. **步骤 0（`full` 扩展裁剪）**：若未选中 `mall`，执行 `pruneFrontendExtensionAssets(mpDir, prunedSpecs, 'mp', ops)`，并删除残留的 `src/pages.json`、`src/manifest.json`、`src/types/uni-pages.d.ts`。
2. **步骤 1（品牌与标识重写）**：
   - 更新 `src/config/brand.ts`：`shortName`、`appTitle: id.mpAppTitle`、`storagePrefix: '${id.storagePrefix}-mp'`、派生主色阶（`primary`/`primaryHover`/`primarySoft`）、`markMode: customLogo ? 'custom' : 'monogram'`、`customLogoUrl`；
   - 更新 `src/styles/main.scss`（同步主色三变量，保留 `--solid-mp-*` 变量名不动）、`pages.config.ts`、`uno.config.ts`、`manifest.config.ts`、`scripts/ensure-base-files.mjs`、`package.json`（包名与描述）、`.env.{example,development,production}`（`VITE_APP_TITLE`、`VITE_PORT`、`VITE_PROXY_TARGET`、`VITE_API_BASE_URL`，**严禁向受跟踪文件写入真实 `VITE_WX_APPID`**）；
   - `full` 模式下同步更新测试夹具内写死的旧存储键或仓库名引用（若存在）。
3. **步骤 2（无图视觉降级 / 自定义图标）**：未传 `--logo` 时按新主色与首字母重绘 `public/favicon.svg` 与 `src/static/favicon.svg`；传入自定义图标时拷贝落盘并写入 `customLogoUrl`。
4. **步骤 3（`--mp-appid` 零凭据落盘）**：仅当显式传入非空 `overrides.mpAppId` 时，读取/创建 `.gitignore` 忽略的 `ateng-solid-mp/.env.local`，就地更新或追加 `VITE_WX_APPID=<mpAppId>` 并完整保留其他本机变量不动。
5. **步骤 4（治理文件与下游 AI 文档）**：完整保护 `LICENSE` 与 `NOTICE`（上游 `skiyee/unibest` 与 `@wot-ui/ui` MIT 归属声明）；`full` 模式下替换 `.github/`、`.cliff.toml`、`SECURITY.md`、`CONTRIBUTING.md` 仓库与产物坐标，并经 `templates/downstream-docs.mjs` 生成下游二开态 `AGENTS.md`、`README.md`、`CONTEXT.md`、`llms.txt` 与 `docs/agents/{extension-guide,issue-tracker}.md`（清理原厂 `docs/{adr,specs}` 或按 `--keep-upstream-docs` 移入 `docs/upstream-reference/`）。

### 4.4 `guards.mjs`、`root.mjs`、模板、`workspace.sh` 与 `--verify` 联动

- **`guards.mjs`**：
  - 新增 `MP_ANCHORS = ['@wot-ui/ui', '@dcloudio/uni-app']` 纳入 `captureFoundationSnapshot`（跳过待裁 `mp` 路径）与 `verifyFoundationIntegrity`；
  - `checkPrereleaseFoundation` 同步扫描 `mpDir/package.json` 拦截 `file:.yalc/` / `file:../` / `link:` / `.tgz`；
  - `scanResiduals` 在 `full` 模式增加 `solid-mp` 命名空间残留检测（精准豁免 `--solid-mp-` 内部 CSS 变量前缀，延续 `ADR-0008` 刻意不动样式变量前缀边界），并确保 `NOTICE` 与 `LICENSE` 免扫。
- **`scripts/workspace.sh`**：在 `get_repo_adapter_file()` 补齐 `ateng-solid-mp) printf '%s\n' "scripts/customize/adapters/mp.mjs" ;;`，通过 `bash scripts/workspace.sh sync-tools` 将单仓定制引擎分发至 `ateng-solid-mp/scripts/`。
- **`adapters/root.mjs` 与 `templates/`**：
  - `keepMp=false` 时物理删除 `ateng-solid-mp/`；`keepMp=true` 时支持 `polyrepo` 目录重命名为 `<mpRepoName>`、更新 `workspace.sh` `REPOS` 与适配器映射、精确维护 `.gitignore`；
  - `renderWorkspaceRuntimeSh` 按 `keepMp` 决定在生成的 `scripts/<slug>.sh` 中完整保留或彻底裁净 `mp` 目标与 `28002` 编排；
  - `renderMonorepoCiYaml` 在 `keepMp=true` 时生成按 `<mpRepoName>/**` 路径触发的小程序五步门禁 Job（含 `check:size`），`monorepo` 清理 `mp` 嵌套 `.git`/`.github`/`.githooks`/重复公共规约；
  - 根聚合 `deploy/compose/` 维持仅当 `keepServer && (keepAdminWeb || keepAdminWebVben)` 时保留（`ADR-0013`）。
- **`index.mjs` `--verify` 与报告字段**：`report.stackProfile` 新增 `mpVariant`、`report.derivedIdentity` 新增 `mpRepoName`/`mpAppTitle`、`report.verifyReport` 新增 `mpPassed`；开启 `--verify` 且 `keepMp` 时执行 `pnpm typecheck && pnpm lint && pnpm test && pnpm build`（含 `check:size`）。

---

## 5. 测试接缝与全量验收矩阵

坚持**只测外部行为不耦合实现细节、最高层黑盒优先、最少新建接缝**原则，全部验证收敛于 4 条接缝：

| 测试接缝 | 层级与属性 | 核心被测范围与先例对齐 | 标准验收命令 |
| :--- | :---: | :--- | :--- |
| **1. 全栈黑盒双驱动 + 离线微信协议替身** | 最高层 · 复用既有 | `e2e/` 手机视口 `390×844` × 双轨管理端 × 单体/Cloud 双态闭环（`ext=off`、`ext-member`、`ext-mall`、`mp`）；对齐 `ext-pay.spec.ts` / `cloud-parity.spec.ts` / `gotenberg-mock-server.ts` 先例 | `bash scripts/solid.sh test all --mode monolith --suite mp`<br>`bash scripts/solid.sh test all --mode cloud --suite mp`<br>`bash scripts/solid.sh test all --mode monolith --suite smoke`<br>`bash scripts/solid.sh test all --mode cloud --suite cloud` |
| **2. 非 `prod` 超时秒级覆写接缝** | 极小新增接缝 | 后端 `SolidExtMallProperties` 夹紧 `[5, 3600]`、`ExtMallStartupAndProdGuard` `prod` 物理熔断、`MallOrderService` 按秒计算 `expireTime`；对齐既有 `ExtMallAutoConfigurationAndContractTest` | `mvn test -pl ateng-solid-ext-mall -B -nsu`（在 `ateng-solid-server/` 执行） |
| **3. 脱壳 CLI 黑盒与真实工作区拷贝** | 最高层 · 复用既有 | `runCli` + 原生 `node --test`，覆盖全端含 `mp`、`single-mp`、单裁 `mall`（对真实裁剪拷贝跑 `typecheck` + `test` + `build`）、旧 `v1.2` 清单隐式兼容、`--mp-appid` 仅写 `.env.local`、`monorepo` 与双红线守卫；对齐 `extensions-pruning.test.mjs` `REAL-EXT-*` 先例 | `node --test scripts/customize/tests/*.test.mjs` |
| **4. 静态门禁、纯规则与小程序离线 Vitest** | 复用既有 | `e2e` 类型检查与离线 Vitest（编排规划、微信替身状态机、纯规则）；`ateng-solid-mp` 源头收口五步门禁（含拆分 `tabbar.spec.ts` 与动态 `brand.spec.ts`）；工作区防漂移 | `pnpm --dir e2e run typecheck && pnpm --dir e2e run test:unit`<br>`pnpm --dir ateng-solid-mp run typecheck && pnpm --dir ateng-solid-mp run lint && pnpm --dir ateng-solid-mp run test && pnpm --dir ateng-solid-mp run build`<br>`bash scripts/workspace.sh check-rules && bash scripts/workspace.sh check-tools` |

---

## 6. 微信开发者工具真机人工签收清单（非阻塞人工验收）

自动化 H5 手机视口 E2E 闭环完成后，微信生态独有的宿主与商户资质能力按以下清单人工签收（不阻塞 `Spec 11D` 工程关单）：

- [ ] 将 `ateng-solid-mp/dist/build/mp-weixin` 导入微信开发者工具，确认零编译报错、零 `@atengk/*` 或非微信依赖警告且主包体积 `< 1.8 MiB`。
- [ ] 配置真实测试小程序 `AppID`（仅写 `.env.local`）与合法请求域名，真机验证 `wx.login` 与 `getPhoneNumber` 一键手机号登录授权（含 `watermark.appid` 校验通过）。
- [ ] 在测试商户号就绪环境下，真机拉起 `uni.requestPayment` 微信 `JSAPI` 支付并确认 `6×1.5s` 轮询收敛至 `PENDING_SHIP`。
- [ ] 真机扫描带短键 `scene`（`t`/`p`/`c`）的小程序码，验证自动无感进店、直达目标商品/分类及跨门店单活会话切店清态。
- [ ] 真机验证收货地址页 `uni.chooseAddress` 微信一键导入与分包三级省市区联动回填。
- [ ] 在 iOS 与 Android 真机（含刘海屏/全面屏底部手势条）抽检 `SolidTabbar` 安全区、商品详图加载与弱网重试提示体验。

---

## 7. 全仓 1:1 文档同步收口清单

在 `T8`（[`#350`](https://github.com/atengk/ateng-solid/issues/350)）收口阶段一次性拉平全部滞后或新增文档：

- [`docs/specs/scaffold-customization-spec.md`](./scaffold-customization-spec.md)：从 `v1.1` 拉平至 `v1.2 + v1.3`（补齐声明式扩展裁剪、共享底座引用计数、`mpVariant`、`single-mp` 与零凭据 `mpAppId` 规范）。
- [`scripts/customize/README.md`](../../scripts/customize/README.md)：将官方扩展表与说明从旧版拉齐至全量 **20 项官方扩展** + **4 项 `SHARED_FOUNDATION_ASSETS`** + `mp` 适配矩阵。
- [`.agents/skills/project-customize/SKILL.md`](../../.agents/skills/project-customize/SKILL.md)：补齐是否保留移动端小程序（默认推荐 `none`）、`member`/`mall` 强依赖提示、`mpAppTitle` 与 `mpAppId` 零凭据交互指引。
- [`e2e/README.md`](../../e2e/README.md)：补齐 `ext-member`、`ext-mall`、`mp` 三档 `--suite`、`wechat-mp-mock-server.ts`、`390×844` 手机视口协同与 `ext=off` 新防线说明。
- [`ateng-solid-mp/README.md`](../../ateng-solid-mp/README.md)：补全 `src/App.vue` 围栏位置记录、更新 `brand.spec.ts` / `tabbar.spec.ts` / `cart.spec.ts` 矩阵与 `SolidBrandMark` 无图降级说明，同步刷新验证水位（标注双态 H5 自动化 E2E 已闭环、微信真机见签收清单）。
- 根仓门面与索引：`README.md`、`CONTEXT-MAP.md`、`llms.txt`、`docs/specs/README.md`、`docs/specs/phase3-mobile-mini-program-blueprint.md` 与 `ADR-0008`/`0011`/`0013` 状态回写。

---

## 8. 有序实施工单拆解（`T1 ~ T8` · 追踪父单 [`#342`](https://github.com/atengk/ateng-solid/issues/342)）

所有实施工单均已完成工程交付与文档收口（挂接原生 `--parent 342`；说明：按 `/implement-fast` 快速交付模式完成静态、语法、类型检查、只读干跑抽检及防漂移扫描，全量实跑验证可按第 5 章命令按需触发；上游底座 `B90`/`B91`/`C26` 正式发版与 `main` 锁版在第三阶段关单后独立推进）：

| 工单 | Issue | 状态 | 归属 | 前置依赖 | 范围与核心交付物 | 完成验收标准 |
| :---: | :---: | :---: | :---: | :---: | :--- | :--- |
| **`T1`** | [`#343`](https://github.com/atengk/ateng-solid/issues/343) | 已完成 | `[server]` | — | **后端 `ext-mall` 非生产秒级超时覆写接缝与生产启动期熔断守卫**：落地 `orderExpireSecondsOverride`（默认 `0`、负数归零、正数夹紧 `[5, 3600]` 秒）、按秒计算过期时间、`prod` Profile 物理熔断与离线单测 | 后端 `ext-mall` 离线单测就绪，默认及示例配置零开启 |
| **`T2`** | [`#344`](https://github.com/atengk/ateng-solid/issues/344) | 已完成 | `[mp]` | — | **`ateng-solid-mp` 脱壳前最小源头收口与单测拆分**：消除首页商城围栏后孤立 `v-else`、收口 7 处品牌主色硬编码、升级 `SolidBrandMark` 三态降级与动态 `brand.spec.ts`、拆分 `tabbar.spec.ts` 与 `cart.spec.ts`、修复 4 处 VBen 模板文案残留 | `ateng-solid-mp` 五步质量门禁与 `< 1.8 MiB` 主包体积守卫就绪 |
| **`T3`** | [`#345`](https://github.com/atengk/ateng-solid/issues/345) | 已完成 | `[fullstack]` | — | **`e2e/` 手机视口协同基座、离线微信协议替身与 `solid.sh` 三档编排**：扩展 `config.ts` / `.env.example` / `test-fixtures.ts`（`390×844` 按需触控页面）、新建 `wechat-mp-mock-server.ts`（4 类协议 + 故障注入控制面）、扩展 `orchestration.ts`（`ext-member`/`ext-mall`/`mp` 三档及 `--suite all` 排除）与 `scripts/solid.sh`（按需启停 H5 与微信替身、Cloud 双壳同注 `SOLID_EXT_MEMBER_*`） | `e2e` 类型检查、离线单测与 `bash -n scripts/solid.sh` 对齐收口 |
| **`T4`** | [`#346`](https://github.com/atengk/ateng-solid/issues/346) | 已完成 | `[fullstack]` | `#344`、`#345` | **`ext=off` 纯内核守卫增量与 `@ext-member` 双态全端协同闭环**：在 `smoke.spec.ts` 与 `cloud-parity.spec.ts` 补齐 `member` 与 `mall` 拒止（含网关匿名 `401`）及双端管理路由 `404` 守卫；落地会员客户端、动作适配器、规则单测与 `ext-member.spec.ts` | `--suite smoke`、`--suite cloud`、`--suite ext-member` 套件落地收口 |
| **`T5`** | [`#347`](https://github.com/atengk/ateng-solid/issues/347) | 已完成 | `[fullstack]` | `#343`、`#346` | **`@ext-mall` 双态全端协同交易售后闭环与聚合 `--suite mp` 验收**：落地商城客户端、动作适配器、规则单测与 `ext-mall.spec.ts`（双授套餐 + 默认 `MOCK` 商户、防跳价/防重/并发扣库、Mock 支付回调、25s 惰性+扫表超时关单回库、两类整单售后、`128026`、`128001` 降级、IDOR 与 9 表只读核验） | `--suite ext-mall` 与聚合 `--suite mp` 套件落地收口 |
| **`T6`** | [`#348`](https://github.com/atengk/ateng-solid/issues/348) | 已完成 | `[fullstack]` | `#344` | **脚手架脱壳引擎升级 `SCHEMA_VERSION = '1.3'`、落地 `adapters/mp.mjs` 与单仓同步分发**：更新 `schema.mjs`、`derive.mjs`、`extensions-manifest.mjs`（`mp` 域）、新建 `adapters/mp.mjs`、升级 `guards.mjs`、`root.mjs`、`templates/`、`index.mjs`（`single-mp` 优先探测、隐式兼容收敛、`--mp-appid` 仅写 `.env.local`、`--verify` 五步门禁）并在 `workspace.sh` 注册 `sync-tools` 分发 | `check-tools` 通过、`--dry-run --json` 校验准确并分发至 4 子仓 |
| **`T7`** | [`#349`](https://github.com/atengk/ateng-solid/issues/349) | 已完成 | `[fullstack]` | `#347`、`#348` | **补齐 `member`/`mall` 脱壳 `e2e` 清册与真实工作区拷贝全维度回归**：补齐扩展清单 E2E 删除路径（12 项）；在真实工作区拷贝回归覆盖全端含 `mp`、`single-mp`、单裁 `mall` 可运行、旧 `v1.2` 隐式兼容、`--mp-appid` 零凭据落盘与双红线守卫 | 回归用例与 `e2e` 类型检查、`--dry-run --json` 删除清册核验通过 |
| **`T8`** | [`#350`](https://github.com/atengk/ateng-solid/issues/350) | 已完成 | `[fullstack]` | `#349` | **完成第三阶段 `Spec 11D` 全仓 1:1 文档一次性拉平收口**：按第 7 章清单拉平脱壳规格、定制手册、引导 Skill、`e2e/README.md`、`ateng-solid-mp/README.md` 及根仓门面/索引/ADR 状态，明确上游底座发版与锁版独立交接 | `check-rules` / `check-tools` 通过，改动文档零本地路径/盘符/明文凭据/临时回指词 |
