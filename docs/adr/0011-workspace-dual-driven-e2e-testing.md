# ADR-0011: 根工作区独立双驱动 E2E 结合测试架构

- **状态**：`Accepted`（`2026-12-25` 落地 `mp` H5 协同与离线替身；`2026-12-28` 落地 `--suite app` 第 27 档；`2026-12-30` 落地 30 档体系与零 GUI `--suite desktop`；`2027-01-01` 随 [`Spec 14D`](../specs/phase6-spec14d-workspace-e2e-and-customize.md) 工程交付收口正式落地 **32 档体系**（34 单测 / 50 E2E），覆盖零启 `28004` 的 `--suite ext-portal` 与默认 `preview + PORTAL_CACHE_TTL_MS=0` 实启 `28004` 的双切片聚合 `--suite portal` 及 `ext=off` 纯内核防回归）
- **日期**：`2026-12-01`（修订：`2027-01-01`）
- **作者**：`Ateng`
- **关联模块**：`ateng-solid` 根工作区、`e2e/`（[`e2e/CONTEXT.md`](../../e2e/CONTEXT.md)）、[`scripts/solid.sh`](../../scripts/solid.sh)、[`ateng-solid-server`](../../ateng-solid-server/CONTEXT-MAP.md)、[`ateng-solid-admin-web`](../../ateng-solid-admin-web/CONTEXT.md)、[`ateng-solid-admin-web-vben`](../../ateng-solid-admin-web-vben/CONTEXT.md)、[`ateng-solid-mp`](../../ateng-solid-mp/CONTEXT.md)、[`ateng-solid-app`](../../ateng-solid-app/CONTEXT.md)、[`ateng-solid-desktop`](../../ateng-solid-desktop/CONTEXT.md)、[`ateng-solid-portal-web`](../../ateng-solid-portal-web/CONTEXT.md)（[`ADR-0001`](./0001-polyrepo-workspace-and-contract-sync.md) · [`ADR-0003`](./0003-tenant-toggle-auth-boundary-and-seed-strategy.md) · [`ADR-0010`](./0010-dual-admin-web-vben-architecture.md) · [`ADR-0013`](./0013-mobile-mini-program-and-c-end-extension-architecture.md) · [`ADR-0014`](./0014-cross-platform-native-app-architecture.md) · [`ADR-0015`](./0015-cross-platform-desktop-and-companion-architecture.md) · [`ADR-0016`](./0016-enterprise-portal-react-ssr-and-cms-architecture.md) · [`Spec 11D`](../specs/phase3-spec11d-e2e-and-customize.md) · [`Spec 12D`](../specs/phase4-spec12d-e2e-and-customize.md) · [`Spec 13E`](../specs/phase5-spec13e-workspace-e2e-and-customize.md) · [`Spec 14D`](../specs/phase6-spec14d-workspace-e2e-and-customize.md)）

---

## 1. 背景与痛点

`ateng-solid` 各子仓已具备高覆盖率的离线测试（后端 3 层单测/H2/MockMvc/ArchUnit 与前端 Vitest），但离线单测无法覆盖真实全栈协同场景：
1. 跨端运行时契约一致性（真实 HTTP 请求头 `satoken-admin`/`X-Tenant-Id`/`X-Trace-Id`、错误码透传、`Result<T>` 与 Blob 双态下载、表单明文与列表脱敏）；
2. 真实中间件与异步副作用（MySQL/PostgreSQL `@FieldEncrypt` 落库密文、`Redis` 两级缓存驱逐与在线强退、S3 头像上传清理、Dubbo 跨壳异步 `sys_oper_log`/`sys_login_log` 落库）；
3. 多维排列组合验证（单体 `bootstrap` vs. `cloud` 三壳、自研 `admin-web` vs. `admin-web-vben`、`tenant.enabled=false` vs. `true`）。

若在 3 个独立子仓分别建设接口与 UI 测试，不仅无法协同启停和切换租户开关，还会在双管理端间产生大量重复的业务断言、测试造数与清理逻辑；而若将测试源码混入任一前端仓，又会触发跨前端耦合认知混淆。

---

## 2. 核心决策

1. **根仓独立黑盒测试上下文（`e2e/`）**：
   - 在根工作区建立独立工程 `e2e/`（零子仓源码依赖），作为纯外部消费方同时面向浏览器 DOM、`/admin/**` 接口与只读 DB/Redis 观测探针执行**双驱动闭环验证**；
   - 不打破 [`ADR-0001`](./0001-polyrepo-workspace-and-contract-sync.md) 仓库隔离与 [`ADR-0010`](./0010-dual-admin-web-vben-architecture.md) 双前端零共享源码红线。
2. **单引擎全栈闭环技术栈**：
   - 统一采用 **Node 22 + `@playwright/test`（TypeScript）+ 数据库轻量探针 + `ioredis`**，在单个用例内打通“UI 交互 ➔ 网络请求/响应断言 ➔ `APIRequestContext` 并发与越权直调 ➔ DB/Redis 副作用核验”。
3. **环境变量验证码开关与专项正反测**：
   - 在 `ateng-solid-bootstrap` 补齐 `ateng.solid.auth.captcha-enabled: ${SOLID_AUTH_CAPTCHA_ENABLED:true}`（默认保持 `true` 不改生产安全语义），允许批量业务测试以 `SOLID_AUTH_CAPTCHA_ENABLED=false` 高速稳定执行，同时保留 `captcha-enabled=true` 专项验证图形生成、刷新与 `101001` 拦截。
4. **双轨编排与按需矩阵门禁**：
   - `e2e/` 支持直连当前已运行服务秒跑单矩阵；同时扩展 [`scripts/solid.sh`](../../scripts/solid.sh) `test` 子命令按需自动切换单体/微服务及多租户开关并在测后还原现场；
   - 严格遵循 `AGENTS.md` 日常开发不强制跑耗时全量门禁红线，全矩阵结合测试定位为按需/发布前回归验证，而非每次改动强制阻塞。
5. **移动端全端协同验证、离线协议替身与非 `prod` 秒级超时覆写（`2026-12-25` 新增）**：
   - 保持 `playwright.config.ts` 双管理端 Project，在测试夹具按需派生 `390×844` 手机视口上下文直连 `ateng-solid-mp` H5（`28002`），在同一用例内串联后台运营配置与前端消费闭环；
   - 通过本地回环零依赖离线协议替身（微信开放接口等，经 `api-base-url` 注入）实现零公网与零真实商户密钥的全链路验收，严禁在业务代码开设绕过协议的后门；
   - 为在严守数据库探针只读边界下真实黑盒验收订单超时自动关单回库，延续验证码开关同构范式，在 `ext-mall` 增设默认关闭且 `prod` 启动期物理熔断的秒级超时覆写配置（`order-expire-seconds-override`），长周期 `7 天自动确认收货` 仍交由后端 `Clock` 离线单测守卫。
6. **原生 App 后端协议协同验收、聚合离线社交替身与零模拟器边界（`2026-12-28` 新增）**：
   - 根仓 `e2e/` 严守纯 Node 22 + Playwright 轻量化单引擎，**绝不引入 Appium、Android Emulator 或 macOS iOS Simulator**；原生界面交互、Widget 状态机与真机能力完全归口 `ateng-solid-app` 子仓（`test/` 离线单测、`test/live/` 真连契约冒烟与真机人工签收清单）；
   - 通过独立双标签套件（`ext-member-app.spec.ts` / `ext-mall-app.spec.ts`）与第 27 档聚合 `--suite app`，在不拉起 `ateng-solid-mp:28002` 与 `wechat-mp-mock-server.ts` 的前提下，串联双轨管理端 UI + `/app/**` 原生协议直调（带 `X-Client-App-Id`/`X-Client-Channel`/`X-App-Platform`）+ 单一聚合本地回环离线社交替身（同时托管微信开放平台与 Sign in with Apple，零公网与零真实密钥）+ `ALIPAY + APP` 临时 RSA-2048 零公网加签与 `time_expire` 格式核验；
   - 依托后端既有非 `prod` 参数 `ateng.solid.ext.member.account-delete-reauth-window=5s`，在严守只读观测边界下真实黑盒验收纯三方未绑手机超窗 `127027` 拦截与重登注销闭环。
7. **跨平台桌面工作台协议协同验收、30 档体系与零 OS GUI 驱动边界（`2026-12-30` 新增）**：
   - 根仓 `e2e/` 严守纯 Node 22 + Playwright 单引擎边界，**绝不引入 `tauri-driver` 或 `@wdio/tauri-service` 嵌入式驱动插件，绝不启动桌面原生窗口或 `28003`，亦不新增外部 Mock 进程**；桌面端前端交互、Rust 原生逻辑与真机硬件外设归口 `ateng-solid-desktop` 子仓离线单测、双速 CI 与非阻塞真机人工签收清单；
   - `e2e/` 升至 **30 档**，新增 `--suite ext-desktop`、`--suite ext-workspace` 与两切片聚合 **`--suite desktop`**（Slice 1 `@desktop-core` 验证 `DESKTOP` 长会话、个人会话自管、MFA 设备防篡改、`ext-desktop` Tauri `204`/`200` 裸 JSON 与防伪 `129010` 擦除闭环、`ext-workspace` 双向冲突/墓碑同步与离职清理；Slice 2 `@desktop-collab` 验证 6 源并发聚合检索、任务终态通知桥接、Opt-in 自定义 Scheme SSO + `B97`/`C27` 动态 CORS + 末会话防误杀 SSO，以及 4 项单扩展内聚增量双标签套件 `ext-{file,document,notice,workflow}-desktop.spec.ts`）；
8. **企业门户真 SSR 与离线多租户双驱动验收（`2027-01-01` 随 [`Spec 14D`](../specs/phase6-spec14d-workspace-e2e-and-customize.md) 正式落地）**：
   - 复刻 `mp` 实启本地 Web 范式，在 `e2e/` 新增 `portalWebUrl`（默认 `http://localhost:28004`）、`solid.sh` 新增 `ensure_test_portal_web_running()`（默认 `E2E_PORTAL_RUN_MODE=preview` 执行预构建生产 SSR 启动并注入 `PORTAL_CACHE_TTL_MS=0` 消除缓存窗口，支持切 `dev`）与 `createPortalPage` 夹具（向 `127.0.0.1:28004` 注入 `X-Forwarded-Host` 绕开回环围栏，零外部 DNS 与零改 `/etc/hosts` 离线验多租户）；
   - `e2e/` 正式升至 **32 档**（**34 个离线单测** / **50 个 E2E 套件**），新增 `--suite ext-portal`（`@ext-portal`，**零启动 `28004`**，专注后端 `ext-portal` 与双轨管理端 6 视图治理、`PT2S` 秒级调度覆写及经 `RedisProbe` 读取 `pl_{tenantId}` 真验证码的五层留资防刷）与双切片聚合 **`--suite portal`**（Slice 1 `@portal-core` 实启 `28004` 覆盖裸 HTTP 真 SSR/Meta/OG/转义 JSON-LD/`sitemap.xml`/`robots.txt`、双管理端发文秒级可见、`ptk_` 草稿预览、浏览器真验证码留资与下载、离线 `X-Forwarded-Host` 多租户隔离/停用拦截/未知域名中性 `404` 零反射与双态零信任等效；Slice 2 `@portal-collab` 联开 `ext-notice`/`ext-message`/`ext-audit-diff`/`ext-i18n` 并复用既有群机器人 Mock 验证全部 4 项零耦合 SPI 弱联动），同步在 `smoke.spec.ts`/`cloud-parity.spec.ts` 补齐 `ext=off` 纯内核防回归守卫。

---

## 3. 备选方案与权衡

| 备选方案 | 放弃原因 |
| :--- | :--- |
| **分散在 3 个子仓各自维护 E2E 与接口结合测试** | 单仓 CI 虽可独立触发，但业务断言、多租户构造与清理、双前端等效对照及 Cloud/单体编排在三处重复维护，跨端协同成本高 |
| **Java RestAssured + TypeScript Playwright 双语言拆分** | API 与 UI 测试割裂为两套上下文，无法在同一用例中自然串联“UI 触发 ➔ HTTP 抓包/越权直调 ➔ DB/Redis 即时断言” |
| **所有用例强制全程开启图形验证码并依赖 OCR/外挂识别** | 图形识别易受噪点与字体波动影响导致回归抖动；补充环境变量开关并保留专项正反测兼具确定性与覆盖度 |

---

## 4. 后果与影响

- **优点**：双前端共享业务与契约验证矩阵，Cloud/单体与多租户双态可通过统一入口回归，且子仓源码完全零侵入。
- **代价**：根仓新增 `e2e/` 独立 `package.json` 依赖与测试运行目录，需在根 `.gitignore` 忽略 `e2e/node_modules/`、`e2e/test-results/`、`e2e/playwright-report/` 与 `e2e/.env*.local`；本地非沙箱环境跑测需严格恪守 `e2e_` 前缀隔离与超管保护守卫。
