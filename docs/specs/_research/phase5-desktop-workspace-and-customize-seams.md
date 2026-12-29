# Phase 5 · Tauri v2 跨平台桌面端 (`ateng-solid-desktop`) 工作区脚本、E2E 边界与脚手架脱壳 `v1.5` 一手源码调研报告

- **调研基准日**：`2026-12-29`
- **对应议题**：[`ateng-solid#395`](https://github.com/atengk/ateng-solid/issues/395)（归属 Wayfinder 总路线图 [`#392`](https://github.com/atengk/ateng-solid/issues/392)，`wayfinder:research`）
- **核查仓库基线**：
  - `ateng-solid`（根工作区）：`dev` @ `a755528`
  - `ateng-solid-server`（后端 CORS / 会话 / SSO 协议核查）：`dev` @ `4a52c5d`
  - `ateng-solid-admin-web`（前端构建与品牌真源参考）：`dev` @ `6bf34c4`
  - `ateng-solid-mp`（第三阶段子仓脚本与发布钩子参考）：`dev` @ `c92dd93`
  - `ateng-solid-app`（第四阶段非 Web 原生端与双速 CI 参考）：`dev` @ `8fbc4ba`
- **一手审计源码与官方文档范围**：
  - 根工作区运维与发版脚本：[`scripts/workspace.sh`](../../../scripts/workspace.sh)、[`scripts/solid.sh`](../../../scripts/solid.sh)、[`scripts/release.sh`](../../../scripts/release.sh)、[`scripts/README.md`](../../../scripts/README.md)、[`.gitignore`](../../../.gitignore)、[`.github/workflows/ci.yml`](../../../.github/workflows/ci.yml)
  - 端口与 E2E 架构真源：[`docs/adr/0009-unified-low-conflict-port-scheme.md`](../../adr/0009-unified-low-conflict-port-scheme.md)、[`docs/adr/0011-workspace-dual-driven-e2e-testing.md`](../../adr/0011-workspace-dual-driven-e2e-testing.md)、[`docs/adr/0014-cross-platform-native-app-architecture.md`](../../adr/0014-cross-platform-native-app-architecture.md)、[`docs/specs/phase4-spec12d-e2e-and-customize.md`](../phase4-spec12d-e2e-and-customize.md)
  - 根仓黑盒测试体系：[`e2e/README.md`](../../../e2e/README.md)、[`e2e/package.json`](../../../e2e/package.json)、[`e2e/playwright.config.ts`](../../../e2e/playwright.config.ts)、[`e2e/src/core/config.ts`](../../../e2e/src/core/config.ts)、[`e2e/src/core/orchestration.ts`](../../../e2e/src/core/orchestration.ts)、[`e2e/src/fixtures/test-fixtures.ts`](../../../e2e/src/fixtures/test-fixtures.ts)、[`e2e/tests/e2e/ext-member-app.spec.ts`](../../../e2e/tests/e2e/ext-member-app.spec.ts)、[`e2e/tests/e2e/ext-mall-app.spec.ts`](../../../e2e/tests/e2e/ext-mall-app.spec.ts)、[`e2e/tests/e2e/ext-sso-server.spec.ts`](../../../e2e/tests/e2e/ext-sso-server.spec.ts)
  - 脚手架白标脱壳引擎 `v1.4`：[`scripts/customize.sh`](../../../scripts/customize.sh)、[`scripts/customize/README.md`](../../../scripts/customize/README.md)、[`scripts/customize/{index,schema,derive,extensions-manifest,guards,fs-ops}.mjs`](../../../scripts/customize/index.mjs)、[`scripts/customize/adapters/{root,app,mp,admin-web}.mjs`](../../../scripts/customize/adapters/root.mjs)、[`scripts/customize/templates/{downstream-docs,runtime-and-deploy}.mjs`](../../../scripts/customize/templates/downstream-docs.mjs)、[`scripts/customize/tests/extensions-pruning.test.mjs`](../../../scripts/customize/tests/extensions-pruning.test.mjs)、[`docs/specs/scaffold-customization-spec.md`](../scaffold-customization-spec.md)、[`.agents/skills/project-customize/SKILL.md`](../../../.agents/skills/project-customize/SKILL.md)
  - Tauri v2 官方规范文档：`https://v2.tauri.app/`（`tauri.conf.json` Schema、Testing/Mocking 与 WebDriver 平台限制、Updater 与 Deep-Link 插件配置）

---

## 核心调研结论摘要

1. **多仓治理脚本 `workspace.sh` 接入成本极低，但子仓 `release.sh` 需解决 Tauri 三源版本号同步与 `cargo set-version` 非内置痛点**：
   - 根 [`.gitignore`](../../../.gitignore) 第 6 行已预埋 `/ateng-solid-desktop/`；[`scripts/workspace.sh`](../../../scripts/workspace.sh) 仅需在 `REPOS`（`#L34-L40`）、`get_repo_adapter_file()`（`#L269-L278`）与 `check_toolchain()`（`#L133-L180`，非阻断巡检 `rustc` / `cargo`）追加三处挂接即可完整覆盖 6 仓生命周期。
   - 既有 `scripts/release.sh#L32` 注释示例中的 `cargo set-version` 依赖第三方 `cargo-edit` 插件而非 Cargo 原生内置命令；`ateng-solid-desktop/scripts/release.sh` 的 `custom_bump_version` 需用宿主已有 Node 22+ 原子同步 `package.json`、`src-tauri/tauri.conf.json`、`src-tauri/Cargo.toml`，并在检测到 `cargo` 时离线刷新 `src-tauri/Cargo.lock` 根包版本。
2. **`ADR-0009` 推荐将 `28003` 分配给 `ateng-solid-desktop` Vite Dev Server（`strictPort: true`），同时保持后端生产 CORS Fail-Closed 零松动**：
   - Tauri v2 开发态（`tauri dev`）强依赖固定端口的本地 `build.devUrl`，与直连 `28100` 的原生移动 App 本质不同；依据 `ADR-0009` 按落地顺位连续紧凑分配原则，划出 **`28003`** 作为 `ateng-solid-desktop` 默认开发端口，剩余 `28004 ~ 28099`（96 端口）完整留给未来 `portal-web` 等端。
   - 实证核查后端开发 CORS（`ateng-solid-cloud-gateway/src/main/resources/application-dev.yml#L25-L27` 仅放行 `28000`，生产态双模式均 Fail-Closed）：桌面端开发期在 Vite `28003` 上配置 `/admin` 同源代理指向 `28100`，生产打包后经 Rust 侧原生 HTTP（`@tauri-apps/plugin-http` / `reqwest`）直连后端，彻底绕开 `tauri://localhost` / `http://tauri.localhost` 的 WebView CORS 约束且零需弱化后端 `prod` CORS 配置；OIDC PKCE 环回回调应使用 OS 动态端口 `127.0.0.1:0`（RFC 8252），不额外占用 `280xx` 静态端口。
3. **`scripts/solid.sh` 应为 `desktop` 引入独立混合函数族 `desktop_*`（默认托管 Vite `28003` + 显式 `--native` 前台拉起 `tauri dev` + `build desktop [--bundle]` 分层构建）**：
   - 维持 `start all` / `build all` 仅拉起低内存 `server + admin-web` 的既有红线；默认 `start desktop` 托管轻量化前端 Vite `28003`（支持无 Rust 宿主机快速预览与 `stop`/`logs` 闭环），加 `--native` 时前台执行 `pnpm tauri dev` 拉起原生窗口；`build desktop` 默认执行前端四合一 + Rust 静态分析与单测，显式 `--bundle` 才执行 `pnpm tauri build` 原生安装包构建；`check all` 下缺失 `rustc`/`cargo` 仅告警放行，`check desktop` 缺失则明确拦截。
4. **测试体系坚守“零 OS GUI WebDriver 依赖”的三层自动化 + 非阻塞真机签收边界**：
   - Tauri v2 官方 `tauri-driver` 仅支持 Windows 与 Linux，**macOS WKWebView 无官方原生 WebDriver**；向根仓 `e2e/` 引入 OS GUI 驱动或嵌入式测试插件会违背 `ADR-0011` 纯 Node 22 + Playwright 无后门架构。
   - 锁定清晰分层：① 子仓 Vitest + `@tauri-apps/api/mocks`（`mockIPC`/`mockWindows`）做毫秒级离线前端单测；② 子仓 `cargo fmt`/`clippy`/`cargo test` 做离线 Rust 原生逻辑单测 + 双速 CI；③ 根仓 `e2e/` 复刻 `--suite app` 范式，新增零 GUI 依赖的聚合 `--suite desktop` 与新扩展独立 `--suite ext-*`，黑盒闭环验证员工 `DESKTOP` 多设备会话隔离、OIDC PKCE 公开客户端流、Tauri Updater 标准清单协议（`200` JSON / `204 No Content`）及桌面牵引的新增后端扩展；④ 签名、公证、托盘、全局快捷键与自动更新自重启归口 `docs/deployment.md` 非阻塞人工真机签收清单。
5. **脚手架脱壳引擎 `v1.4 ➔ v1.5` 存在 4 处高危接缝与 6 项 `guards.mjs` Rust/Tauri 盲区必须在编码前锁定**：
   - **高危探测顺位冲突**：Tauri 桌面仓同时包含根目录 `package.json` 与 `src/config/brand.ts`，`index.mjs#L148` 的 `single-admin-web` 探测会误抢 `single-desktop`！必须将 `single-desktop`（判定 `src-tauri/tauri.conf.json` + `src-tauri/Cargo.toml`）置于 `single-admin-web` 之前。
   - **旧清单 `v1.0 ~ v1.4` 兼容差异**：桌面端面向内部员工（`sys_user`）而非 C 端会员，不应照搬 `mp`/`app` 强绑 `member` 扩展的逻辑；须为未显式传 `desktopVariant` 的 `schemaVersion <= '1.4'` 旧清单确立安全隐式收敛策略，避免击穿既有 `REAL-EXT-1 ~ 45` 回归套件。
   - **四域标识与 `Cargo.toml [lib] name` 联动**：Tauri `identifier` 严禁下划线 `_`（防 macOS Bundle ID 失败）且禁 `com.tauri.*`/`com.example.*`；Rust `[lib] name` 必须严格 `snake_case` 且须与 `src-tauri/src/main.rs` 入口调用（`<crate_lib>::run()`）同步改写；`full` 模式删除过期 `src-tauri/Cargo.lock` 并清除上游 Updater 端点与公钥，严禁保留指向 `atengk/ateng-solid-desktop` 的自动更新源。
   - **`guards.mjs` 6 项盲区**：当前 `CODE_AND_BUILD_EXTS` 缺 `.rs`/`.toml`/`.tsx`，`stripExtensionAnchors` 缺 `.rs`（`// === EXT:* ===`）与 `.toml`（`# === EXT:* ===`），`TEXT_SCAN_EXTS` 缺 `.rs`/`.tsx`/`.nsi`/`.wxs`/`.desktop`，`shouldScanTextFile` 缺 `Cargo.lock`/`tauri.local.conf.json`/`src-tauri/gen/**` 豁免，`checkPrereleaseFoundation` 缺 `Cargo.toml` `path = "../` 联调拦截，均须同步补齐。

---

## 一、工作区运维、发版脚本与端口规约接缝审计

### 1.1 `scripts/workspace.sh` 与根 `.gitignore` 精确改动点

核查 [`scripts/workspace.sh`](../../../scripts/workspace.sh)（共 573 行）、[`.gitignore`](../../../.gitignore)（共 42 行）与 [`.github/workflows/ci.yml`](../../../.github/workflows/ci.yml)（共 195 行），根工作区的多仓治理架构已高度标准化，纳管 `ateng-solid-desktop` 改动集中在 4 处显式锚点：

| 文件与精确行号 | 现行实现实况 | 纳管 `ateng-solid-desktop` 精确改动 |
| :--- | :--- | :--- |
| `.gitignore#L6` | 已预埋 `/ateng-solid-desktop/` | 根仓原厂态零改动（但脱壳引擎 `adapters/root.mjs#L199` 需把 `desktop` 从占位删除正则中移出，按 `id.keepDesktop` 保留/改名） |
| `scripts/workspace.sh#L34-L40` | `REPOS` 数组登记 5 子仓（`server`/`admin-web`/`admin-web-vben`/`mp`/`app`） | 追加 `"ateng-solid-desktop\|https://github.com/atengk/ateng-solid-desktop.git"`；`status`/`init`/`sync`/`checkout`/`sync-rules`/`check-rules` 零额外代码自动生效 |
| `scripts/workspace.sh#L133-L180` | `check_toolchain()` 巡检 Java/Maven/Node/pnpm，并于 `#L164-L179` 对 `ateng-solid-app` 做可选 `flutter`/`dart` 非阻断巡检 | 对称追加 `if [[ -d "$ROOT_DIR/ateng-solid-desktop" ]]; then ...` 检测 `rustc --version` 与 `cargo --version`；**未安装 Rust 工具链时仅输出 `log_warn` 不报错退出**，避免阻塞纯 Java / Web 开发者执行 `workspace.sh init` |
| `scripts/workspace.sh#L269-L278` | `get_repo_adapter_file()` 映射 5 子仓白标适配器，未知仓默认返回空串跳过 | 随 `adapters/desktop.mjs` 落盘追加 `ateng-solid-desktop) printf '%s\n' "scripts/customize/adapters/desktop.mjs" ;;`；`sync-tools` 自动将 8 份 `CUSTOMIZE_COMMON_FILES`（`#L258-L267`）与 `desktop.mjs` 单向同步至 `ateng-solid-desktop/scripts/` |
| `.github/workflows/ci.yml#L103, L113` | 根仓 CI 传 `--allow-missing` 执行 `check-rules` 与 `check-tools` | 零改动自动兼容独立根仓 CI 运行 |
| `scripts/README.md#L11-L14, L32-L38, L53, L70, L101-L123, L153` | 现行文档记录 5 子仓、`v1.4` 与 27 档 `--suite` | 随第五阶段收口拉平为 6 子仓、`v1.5` 与最新 `--suite` 档数 |

> **子仓工具豁免红线（对齐 `ateng-solid-mp` 与 `ateng-solid-app`）**：由于 `sync-tools` 同步进 `ateng-solid-desktop/scripts/customize/` 的公共内核文件包含跨端保护模式（如 `@atengk/*`、`ateng-boot`、`ateng-solid-*`），建仓时必须在 `ateng-solid-desktop` 的 ESLint/Biome 忽略配置中排除 `scripts/customize/**`，并在子仓 CI 生态边界扫描命令中显式加 `--exclude-dir=customize`（参照 [`ateng-solid-app/.github/workflows/ci.yml`](../../../ateng-solid-app/.github/workflows/ci.yml) `#L103`）。

---

### 1.2 `scripts/release.sh` 与 Tauri v2 三源版本号联动审计

核查 [`scripts/release.sh`](../../../scripts/release.sh)（共 394 行）及子仓副本 [`ateng-solid-mp/scripts/release.sh`](../../../ateng-solid-mp/scripts/release.sh)（`#L20-L39`）与 [`ateng-solid-app/scripts/release.sh`](../../../ateng-solid-app/scripts/release.sh)（`#L20-L39`）：

1. **既有发版框架机制**：主干 `main` 校验 ➔ 工作区洁净度校验 ➔ 5 秒超时远端滞后拦截 ➔ SemVer 校验 ➔ 调用顶部 `custom_bump_version "$RAW_VERSION"` 钩子 ➔ 若钩子产生了工作区变更自动 `git commit -m "chore(release): bump version to $TARGET_VERSION"`（`#L338-L345`）➔ 原子打标推送并自带失败回滚本地 Tag（`#L356-L379`）。
2. **实证发现的 Tauri/Rust 专属隐患**：
   - 根模板 `scripts/release.sh#L32` 注释写的是 `# cargo set-version "$RAW_VERSION"`，但 **`cargo set-version` 并非标准 Rust/Cargo 内置命令**（需要额外 `cargo install cargo-edit`），直接启用会导致未装插件的开发者发版中断；
   - Tauri v2 项目同时存在 **3 处版本号真源 + 1 份锁文件**：
     - `package.json`（前端构建与界面展示版本号）
     - `src-tauri/tauri.conf.json`（桌面应用安装包元数据与 Tauri Updater 版本比较核心真源；尽管 Tauri 官方允许省略或引用 `../package.json`，显式锁定纯 SemVer 字符串更利于静态审计、脱壳改写与无歧义校验）
     - `src-tauri/Cargo.toml`（Rust crate `[package] version`）
     - `src-tauri/Cargo.lock`（修改 `Cargo.toml` 根包版本后若不刷新 `Cargo.lock`，后续 CI 若跑 `cargo test --locked` 会直接报错 `the lock file needs to be updated but --locked was passed`）
3. **精准落地方案**：在 `ateng-solid-desktop/scripts/release.sh` 的 `custom_bump_version()` 中，使用全栈已保证存在的 `node`（零额外依赖）同步精确更新 `package.json`、`src-tauri/tauri.conf.json` 与 `src-tauri/Cargo.toml` 根 `[package]` 节的 `version` 字段；若检测到宿主有 `cargo` 命令，紧接着执行 `cargo update --workspace --offline --manifest-path src-tauri/Cargo.toml` 仅刷新锁文件中的根包版本（不触网升级三方 crate）。

---

### 1.3 `ADR-0009` 端口分配评估与 Tauri CORS / 代理边界

核查 [`docs/adr/0009-unified-low-conflict-port-scheme.md`](../../adr/0009-unified-low-conflict-port-scheme.md)（共 65 行）及后端开发态 CORS 源码（[`ateng-solid-bootstrap/src/main/resources/application-dev.yml`](../../../ateng-solid-server/ateng-solid-bootstrap/src/main/resources/application-dev.yml) `#L48-L54` 与 [`ateng-solid-cloud-gateway/src/main/resources/application-dev.yml`](../../../ateng-solid-server/ateng-solid-cloud/ateng-solid-cloud-gateway/src/main/resources/application-dev.yml) `#L21-L41`）：

1. **现行端口台账实况**：
   - `28000`：`ateng-solid-admin-web`（`dev` & `preview`）
   - `28001`：`ateng-solid-admin-web-vben`（`dev` & `preview`）
   - `28002`：`ateng-solid-mp`（H5 预览与 E2E）
   - `ateng-solid-app`：无本地 Web Dev Server，明确不占用号段（`ADR-0009#L54`）
   - `28003 ~ 28099`：前端开发平面剩余预留号段（97 个可用端口）
   - `28100`：后端统一入口（单体 `bootstrap` 与 Cloud `gateway` 对称复用），管理口 `29100`；`cloud-auth` `28101`/`29101`、`cloud-system` `28102`/`29102`/`30102`
2. **为什么 `ateng-solid-desktop` 必须分配独立固定端口，且推荐选定 **`28003`**（而非跳号 `28004`）**：
   - **Tauri v2 开发机理硬要求**：Tauri v2 桌面端执行 `tauri dev` 时，原生 WebView 窗口强制通过 `src-tauri/tauri.conf.json` 的 `build.devUrl` 加载前端热更新页面；同时 `vite.config.ts` 须设置 `server.strictPort: true`（防止端口被占时 Vite 静默漂移至下一端口导致 Tauri 壳连不上 `devUrl` 白屏）；
   - **与未来 `portal-web` 零冲突且号段无空洞**：`ADR-0009`（`#L52-L54`）一贯遵循“**按端实际落地顺序紧凑分配、无本地 Dev Server 则跳过**”原则。桌面端为第五阶段正式立项端，领用 **`28003`** 后，`28004 ~ 28099` 仍有 96 个连续预留端口完整留予 `portal-web` 等远期规划端；远好于人为留空 `28003` 给尚未立项的端而造成文档与脚本端口序数断层；
   - **避开 Tauri 默认口 `1420`**：使用 `28003` 远离 Tauri 官方脚手架默认 `1420`，支持多 Tauri 项目并行零撞口；
   - **OIDC PKCE 环回回调不额外占用静态端口**：如桌面端通过系统浏览器对接 `ext-sso-server` OIDC Authorization Code + PKCE 流程，Rust 侧应遵循 RFC 8252 Section 7.3 绑定 `127.0.0.1:0` 动态空闲端口接收回调（或在深链方案下走自定义协议 `<scheme>://auth/callback`），**绝不在 `280xx` 号段为回调再额外占用固定端口**。
3. **开发期代理与生产期原生 HTTP 通信的 CORS 双态闭环（关键实证发现）**：
   - 经核查源码：`bootstrap/application-dev.yml#L50` 设了 `allow-localhost: true`，但 **`cloud-gateway/application-dev.yml#L25-L27` 仅放行 `http://localhost:${SOLID_DEV_WEB_PORT:28000}` 与 `http://127.0.0.1:${SOLID_DEV_WEB_PORT:28000}`**，且双模式 `application-prod.yml` 均严格维持 Fail-Closed（`${SOLID_CORS_ALLOWED_ORIGINS:}`）；
   - Tauri v2 生产打包后，WebView 的文档 Origin 在 Windows WebView2 为 `http://tauri.localhost`（或 `https://tauri.localhost`），在 macOS WKWebView / Linux WebKitGTK 为 `tauri://localhost`。若生产代码直接调用浏览器 `window.fetch` 跨源访问后端，将迫使所有下游企业把 `tauri://localhost` 与 `http://tauri.localhost` 写入服务端生产 CORS 白名单，违背最小信任原则；
   - **收敛结论**：
     - **开发期纯浏览器预览 / Vite 联调（`http://localhost:28003`）**：沿用 `admin-web`/`vben`/`mp` 一致范式，在 `vite.config.ts` 中将 `/admin`（及按需 `/public`、WS/SSE）同源代理至 `VITE_PROXY_TARGET`（默认 `http://127.0.0.1:28100`），单体与 Cloud 网关均零需改动 CORS 白名单；
     - **Tauri 原生壳运行态（`tauri dev` 原生窗口与生产安装包）**：HTTP 传输层通过平台门面收口，优先经 Rust 侧 `@tauri-apps/plugin-http`（`reqwest`）或自定义 Tauri IPC Command 发起 `/admin/**` 请求（与 Flutter Dio 直连 `28100` 同构），**彻底规避 WebView CORS 限制并保持后端生产 CORS Fail-Closed 零松动**，同时一并支持代理配置、流式/大文件断点传输与离线请求拦截。

---

### 1.4 `scripts/solid.sh` 承载 Tauri 双态目标设计审计

核查 [`scripts/solid.sh`](../../../scripts/solid.sh)（共 4062 行）与对称模板 [`scripts/customize/templates/runtime-and-deploy.mjs`](../../../scripts/customize/templates/runtime-and-deploy.mjs)（`renderWorkspaceRuntimeSh` `#L1335-L2085`）：

- 现有脚本中两类前端目标抽象界限分明：
  - `web_*` 函数族（`#L711-L1339`）：面向 `admin-web`（`28000`）、`admin-web-vben`（`28001`）、`mp`（`28002`），依赖纯 Node/pnpm + Vite 端口监听 + `PID_DIR/<key>.pid` 后台守护与 `LOG_DIR/<key>.log`；
  - `app_*` 函数族（`#L1345-L1465`）：面向 `ateng-solid-app`，非 Web 静态原生端，拒绝 `start`/`stop`/`restart`/`logs`/`test`，仅开放 `check app`、`build app [--apk]`、`status app`，且 `check all` 缺失 Flutter SDK 时仅 `WARN` 放行（`#L1770-L1773`）。

`ateng-solid-desktop` 兼具 **Node/Vite Dev Server（端口 `28003`）** 与 **Rust/Tauri 原生窗口壳** 双重特性。对比两种承载模式：

| 维度 | 双态分层混合模型（推荐） | 纯原生静态拒绝模型（照搬 `app_*`） |
| :--- | :--- | :--- |
| **`start desktop`** | **默认托管 Vite `28003`**（走后台 PID + `logs/desktop.log`，支持 `--fg`/`--preview`/`--web-port`/`stop`/`restart`/`logs`，无 Rust 工具链也可浏览器预研 UI）；**显式传 `--native`（别名 `--tauri`）时前台执行 `pnpm tauri dev`**（校验 `cargo` 就绪且 `28003` 未被占用，严禁 `nohup` 后台拉起原生 GUI 窗口防超时误杀与孤儿进程） | 直接拒绝 `start desktop`，仅打印进入子目录手敲 `pnpm tauri dev` 引导 |
| **`build desktop`** | **默认执行离线全量门禁**：前端 `pnpm typecheck && pnpm lint && pnpm test && pnpm build` + Rust `cargo fmt --check && cargo clippy --all-targets -- -D warnings && cargo test`（缺失 `cargo` 时明确报错并提示可加 `--frontend-only` 仅验前端）；**显式传 `--bundle` 时追加 `pnpm tauri build`** 生成当前 OS 原生安装包 | 同左（均需支持默认离线门禁 + 可选 `--bundle` 打包） |
| **`check desktop` / `check all`** | 巡检 `package.json`、`src-tauri/Cargo.toml`、`src-tauri/tauri.conf.json`、`node >= 22`、`pnpm`、`node_modules`、`rustc`/`cargo`、端口 `28003` 与 `.env.local`；**`check all` 下缺 `rustc`/`cargo` 仅输出 `WARN` 跳过不置失败**，单独 `check desktop` 缺 `rustc`/`cargo` 返回非零错误并给出 `rustup` 指引 | 同左 |
| **`status desktop` / `status all`** | 同屏展示 Vite `28003` 运行态（`[RUNNING]`/`[STOPPED]`/`[EXTERNAL]`）与 Rust 工具链状态（`[DESKTOP]` `rustc`/`cargo` 版本 + 建议后端地址 `http://127.0.0.1:28100`） | 仅输出 `[NATIVE]` 工具链就绪摘要，无法感知 `28003` 是否被外部 `tauri dev` 占用 |
| **`all` 目标影响** | `start all` / `build all` **100% 保持现行低内存基线（仅操作 `server + $OPT_WEB_VARIANT`）**；`stop all` 仅在 `$PID_DIR/desktop.pid` 存在时补停；`logs all` 仅在 `$LOG_DIR/desktop.log` 存在时纳入聚合 | 同左 |

**`scripts/solid.sh` 精确挂接点清册**：
1. 路径变量（`#L32-L38`）：新增 `DESKTOP_DIR="$ROOT_DIR/ateng-solid-desktop"`；
2. 选项解析与校验（`#L68-L75, L367-L370, L3789-L3860, L3944-L3947`）：
   - `normalize_target` 与 `parse_args` 追加目标别名 `desktop|tauri`；
   - 新增布尔选项 `OPT_NATIVE=false`（`--native` / `--tauri`，仅允许组合 `start desktop` / `restart desktop`）、`OPT_BUNDLE=false`（`--bundle`，对称 `--apk`，仅允许组合 `build desktop`）、`OPT_FRONTEND_ONLY=false`（`--frontend-only`，仅允许组合 `build desktop` 供无 Rust 宿主验证前端）；
   - `validate_runtime_args#L469-L489` 将 `desktop` 纳入 Vite 参数冲突校验（防 `--port` 透传冲突）；
3. 新增 `desktop_*` 函数族（位置紧接 `app_status#L1465` 之后）：`ensure_desktop_repo`、`desktop_check`、`desktop_build`、`desktop_status`、`desktop_start`（分流默认 Vite 托管与 `--native` 前台 `pnpm tauri dev`）、`desktop_stop`、`desktop_logs`；
4. `cmd_start`/`cmd_stop`/`cmd_restart`/`cmd_status`/`cmd_logs`/`cmd_build`/`cmd_check`/`cmd_test`（`#L1605-L1788, L3615-L3622`）全部补齐 `desktop)` 分支（其中 `cmd_test` 遇到 `TARGET == "desktop"` 时拒绝并提示桌面端离线单测与 `bash scripts/solid.sh test all --suite desktop` 协议套件入口）；
5. 同步更新 [`scripts/customize/templates/runtime-and-deploy.mjs`](../../../scripts/customize/templates/runtime-and-deploy.mjs) 的 `renderWorkspaceRuntimeSh`（`#L1335-L2085`），确保下游脱壳按 `id.keepDesktop` 1:1 保留或彻底裁净全部 `desktop` 相关代码。

---

## 二、E2E 验证边界与跨仓测试分工审计

### 2.1 根仓 `e2e/` 架构实况与 Tauri WebDriver 平台硬约束

经审计 [`e2e/README.md`](../../../e2e/README.md)、[`e2e/package.json`](../../../e2e/package.json)、[`e2e/playwright.config.ts`](../../../e2e/playwright.config.ts)（`#L16-L57`）、[`e2e/src/core/orchestration.ts`](../../../e2e/src/core/orchestration.ts)（`#L12-L39, L187-L628`）与 [`docs/adr/0011-workspace-dual-driven-e2e-testing.md`](../../adr/0011-workspace-dual-driven-e2e-testing.md)（`#L21-L41`）：

1. **现行 `e2e/` 已沉淀的成熟协议测试基石**：
   - 纯 Node 22 + `@playwright/test` + Vitest + 只读 `db-probe.ts`（MySQL/PG）+ `redis-probe.ts`（`ioredis`）单引擎，现涵盖 **27 档 `--suite`、39 份 E2E 套件与 31 份 Vitest 离线单测**；
   - 已具备可直接复用的三类核心验证资产：
     - **零 H5/零模拟器协议套件范式**：[`ext-member-app.spec.ts`](../../../e2e/tests/e2e/ext-member-app.spec.ts) 与 [`ext-mall-app.spec.ts`](../../../e2e/tests/e2e/ext-mall-app.spec.ts)（通过 `--suite app` 串联双轨管理端 UI + `APIRequestContext` 协议直调 + 离线回环替身 + 只读 DB/Redis 探针，零依赖 `28002` 或模拟器）；
     - **OIDC + PKCE 与动态 CORS 协议验证范式**：[`ext-sso-server.spec.ts`](../../../e2e/tests/e2e/ext-sso-server.spec.ts)（已内置 `generatePkceS256Pair`、`verifyRs256JwtWithJwks`、`installLoopbackCallbackInterceptor` 环回截获、Refresh Token 轮转与撤权强退）；
     - **在线会话与强退观测范式**：[`auth-security.spec.ts`](../../../e2e/tests/e2e/auth-security.spec.ts)（已验证 `sessionId` 不透明句柄、防自踢 `101007` 与强退写 Redis `"-5"`，且后端 `OnlineSessionVO.java#L66` 与 `OnlineSessionService.java#L229` 已具备 `loginDevice` 字段回传通路）。
2. **为什么根仓 `e2e/` 严禁引入 Tauri 原生 GUI / WebDriver 驱动**：
   - **官方平台限制**：Tauri v2 官方测试文档明确指出，`tauri-driver` 仅支持 Windows（依赖 `msedgedriver`）与 Linux（依赖 `WebKitWebDriver`），**macOS WKWebView 无官方系统级桌面 WebDriver**；虽存在 WebdriverIO `@wdio/tauri-service` 嵌入式驱动插件方案，但其要求向被测桌面二进制注入 `tauri-plugin-wdio-webdriver` 测试插件并引入第二套异构测试引擎，直接违反 `ADR-0011`“零服务端/客户端测试后门、纯 Node 22 + Playwright 单引擎”红线；
   - **脆弱性与成本失衡**：OS 级托盘图标、全局快捷键、原生文件对话框、系统级通知、多屏高 DPI 与自动更新重启无法在无头 Linux CI 稳定断言，且每次运行前均需完整编译 Rust 二进制。

---

### 2.2 四层跨仓测试与签收分工矩阵

| 层级 | 归属仓库 | 运行引擎与前置条件 | 精确覆盖范围 | CI 与执行时机 |
| :--- | :--- | :--- | :--- | :--- |
| **第 1 层：前端离线单元/组件测试** | `ateng-solid-desktop` | Vitest + **`@tauri-apps/api/mocks`**（`mockIPC` / `mockWindows` / `clearMocks`）；仅需 Node 22+ / pnpm，零 Rust 与后端依赖 | 品牌单源与深浅色令牌、自定义标题栏/命令面板快捷键、HTTP 适配器（`satoken-admin` / `X-Tenant-Id` / `deviceType=DESKTOP` / 错误码映射）、本地 SQLite 与离线草稿状态机、跨窗口事件同步、可选扩展 `EXT:*` 裁剪双态 | 子仓每次 Push / PR 在 `ubuntu-latest` 必跑；`solid.sh build desktop` 必跑 |
| **第 2 层：Rust 原生单测与静态门禁** | `ateng-solid-desktop` | `cargo fmt --check` + `cargo clippy --all-targets -- -D warnings` + `cargo test`；需 Rust stable，零 GUI 弹窗与零后端依赖 | Tauri Command 核心业务逻辑、SQLite 迁移与本地持久化、系统密钥链抽象桩、Deep Link URL 解析与防注入校验、OIDC PKCE `S256` 环回接收器与 `state` 校验、Updater 版本比对/Minisign 验签逻辑、本地路径穿越防御 | 子仓每次 Push / PR 在 `ubuntu-latest` 必跑；`windows-latest` / `macos-latest` 按路径/主干/发版触发原生安装包编译（双速 CI） |
| **第 3 层：根仓全栈双态协议黑盒验收** | `ateng-solid/e2e/` | 纯 Node 22 + Playwright（双管理端 Project + `APIRequestContext` + 只读 DB/Redis 探针 + 本地回环 Mock）；**零 Tauri GUI 驱动、零启动桌面窗口** | ① 员工 `WEB` vs `DESKTOP` 多设备会话并发、在线列表 `loginDevice` 区分、定向强退桌面不踢 Web 与改密全踢；② OIDC Public Client + PKCE `S256` 环回授权、Refresh Token 轮转与个人中心撤权；③ 桌面跨平台版本发布管理端 CRUD + Tauri Updater 清单协议（`200` `{version,notes,pub_date,url,signature}` 与 `204 No Content`）；④ 桌面牵引的新增后端官方扩展全生命周期（单体 + Cloud 零信任 + 双管理端）；⑤ `ext=off` 纯内核零回归门禁 | 按需 & 推送/发版前通过 `bash scripts/solid.sh test all --mode <monolith\|cloud> --suite desktop`（及新增 `--suite ext-*`）执行；根仓 CI 跑 `typecheck` + `test:unit` |
| **第 4 层：非阻塞人工真机签收清单** | `ateng-solid-desktop/docs/deployment.md` | Windows x64 + macOS（Apple Silicon / Intel）真实图形桌面 | NSIS/MSI 与 DMG 安装卸载、Authenticode 与 macOS Developer ID 签名/Notarization 公证、系统托盘与全局快捷键、无边框标题栏/macOS 交通灯与高 DPI 多屏、TCC 权限弹窗（如录屏/辅助功能）、系统钥匙串持久化、Deep Link 冷/热启单实例唤起、真实 Minisign 自动更新下载与自重启闭环 | 发版与交付前人工签收（不阻塞日常自动化 CI 与工程关单） |

### 2.3 根仓 `e2e/` 与 `scripts/solid.sh test` 精确拓展接缝

1. **新增套件与分层标签规划（`e2e/src/core/orchestration.ts`）**：
   - 在 `TestSuiteTier`（`#L12-L39`）为桌面端牵引的每一项新增后端官方扩展追加独立档位 `--suite ext-<name>`，并新增聚合档位 **`--suite desktop`**（第 28+ 档，对称 `--suite app` `#L597-L614`）；
   - `buildAllCaptchaOffSteps`（`#L187-L206`）的 `grepInvert` 同步追加新增 `@ext-*` 与 `@desktop-*` 标签，确保默认 `--suite all` 继续严守纯内核 `ext=off` 零干扰基线；
   - **切片与标签解耦**：桌面端增量协议用例（如 `desktop-session-and-updater.spec.ts`、`ext-<new>-desktop.spec.ts`）采用双标签设计（如 `@desktop-core` / `@ext-<name> @desktop-<name>`），全程**零调用桌面 GUI、零启动 `28003`**（纯前端 UI 逻辑由第 1 层 Vitest + `mockIPC` 守卫），保持与 `--suite app` 同等的执行速度与稳定性。
2. **新增核心协议测试点详述**：
   - **多设备会话（`deviceType = DESKTOP`）**：在 `e2e/src/clients/api-client.ts` 扩展登录请求可选 `deviceType`（或桌面端约定头/参数），验证同一员工同时持有 `WEB` 与 `DESKTOP` 两个独立 `satoken-admin` 令牌：互不互踢、在双管理端「在线会话」页面可见不同设备标识、定向强退桌面 `sessionId` 后仅桌面令牌失效（`401` + Redis 踢人标记 `"-5"`）而 Web 端操作正常、员工改密或被管理员停用后双端令牌同时失效；
   - **OIDC PKCE 桌面公有客户端流**：复用 `e2e/src/core/ext-sso-server-rules.ts` 与 `ext-sso-server-actions.ts` 既有工具，验证无客户端密钥的桌面公开客户端携带 `code_challenge_method=S256` 完成授权、拒绝降级 `plain` 或缺失 `code_verifier`、验证环回动态端口（若后端开启 RFC 8252 动态端口校验）与 Refresh Token 轮转防重放；
   - **Tauri Updater 清单契约**：双轨管理端新建/发布/停用桌面跨平台版本（覆盖 `windows-x86_64`、`darwin-aarch64`、`darwin-x86_64`、`linux-x86_64`），使用 `APIRequestContext` 请求更新检查端点，断言低版本返回 HTTP `200` 且响应体严格满足 Tauri v2 Updater JSON Schema（`version`、`notes`、`pub_date` RFC 3339、`url`、`signature`），最新或更高版本返回 HTTP `204` 无正文，未知平台或未发布草稿安全退让；
   - **`ext=off` 纯内核零回归增量**：在 `e2e/src/core/extension-off-rules.ts`、`smoke.spec.ts` 与 `cloud-parity.spec.ts` 中为桌面端牵引的每一项新增后端扩展同步补齐未开启态 API 拒止（单体 `404` / Cloud 网关匿名 `401`）与双管理端菜单/路由 `404` 断言。
3. **`scripts/solid.sh` 参数编排联动注意事项（现存工程痛点提醒）**：
   - 审计 `scripts/solid.sh#L3536` 与 `#L3768-L3773` 发现，`invoke_server_for_mode_with_flags` 目前已累积传递 **59 个位置参数**！第五阶段若为桌面端新增后端扩展再继续追加位置参数，极易出现参数错位 Bug（如某切片少传一个空串导致后续全部偏移）。
   - **强烈建议的顺手架构改良**：在第五阶段接入 `--suite desktop` 与新扩展开关前，将 `invoke_server_for_mode_with_flags` 的扩展开关改为通过集中声明的环境变量数组或命名 `KEY=VALUE` 映射注入，彻底消除长位置参数链的脆弱性。

---

## 三、脚手架白标脱壳引擎（`v1.4 ➔ v1.5`）精确改造审计

### 3.1 `SCHEMA_VERSION = '1.5'` 输入契约、正交探测与旧清单兼容

逐行审计 [`scripts/customize/schema.mjs`](../../../scripts/customize/schema.mjs)（1060 行）、[`scripts/customize/derive.mjs`](../../../scripts/customize/derive.mjs)（464 行）与 [`scripts/customize/index.mjs`](../../../scripts/customize/index.mjs)（1257 行），升级 `v1.5` 需覆盖以下精确改造点：

1. **常量与五端拓扑校验（`schema.mjs#L12-L19, L628-L731`）**：
   - `SCHEMA_VERSION = '1.5'`，`SUPPORTED_SCHEMA_VERSIONS = ['1.0', '1.1', '1.2', '1.3', '1.4', '1.5']`；
   - 新增 `VALID_DESKTOP_VARIANTS = ['desktop', 'none']`；
   - 五端非全空校验（`#L628-L636`）：`serverMode`、`adminWebVariant`、`mpVariant`、`appVariant`、`desktopVariant` 不得同时为 `'none'`；
   - 单仓互斥强校（`#L659-L730`）：既有 5 种单仓（`single-server`/`single-admin-web`/`single-admin-web-vben`/`single-mp`/`single-app`）均禁止指定 `desktopVariant === 'desktop'`；新增 `single-desktop` 上下文强制其余四端均为 `'none'` 且 `desktopVariant === 'desktop'`。
2. **`single-desktop` 正交探测顺位（关键防误判修补，`index.mjs#L33-L197`）**：
   - 核查现行 `detectWorkspaceContext(cwd)` 探测顺位：
     1. `workspace`（`#L36-L66`）：新增 `desktopSub = path.join(abs, 'ateng-solid-desktop')`、`desktopDir` 与 `hasDesktop`；
     2. `single-server`（`#L69-L88`：`pom.xml`）；
     3. `single-app`（`#L91-L114`：`pubspec.yaml` 含 `sdk: flutter`）；
     4. **`single-desktop`（必须插入于此，严禁排在 `single-admin-web` 之后！）**：判定 `fs.existsSync(path.join(abs, 'src-tauri', 'tauri.conf.json')) && fs.existsSync(path.join(abs, 'src-tauri', 'Cargo.toml'))`（辅以 `package.json` 存在性校验）；
     5. `single-mp`（`#L117-L145`：`manifest.config.ts`/`pages.config.ts`/`@dcloudio/uni-mp-weixin`）；
     6. `single-admin-web`（`#L148-L162`：`package.json` + `src/config/brand.ts`）——**因为 `ateng-solid-desktop` 同样在前端根目录持有 `package.json` 与 `src/config/brand.ts`，若 `single-desktop` 排在 `#L148` 之后会被错误识别为 `single-admin-web`！**
     7. `single-admin-web-vben`（`#L165-L182`）。
3. **旧清单（`1.0 ~ 1.4`）隐式兼容策略与 B 端扩展解耦差异**：
   - **与 C 端 `mp`/`app` 的本质差异**：`mpVariant` 与 `appVariant` 强依赖 `member` 扩展（`schema.mjs#L588-L658`）；而 `ateng-solid-desktop` 面向企业内部员工（`sys_user`），复用核心 `/admin/**` + `satoken-admin` 体系，**与 `member`/`mall` 扩展完全无关**。
   - **兼容性分场景收敛规则**（保障既有 `REAL-EXT-1 ~ 45` 零击穿）：
     - 若蓝图决定桌面端**强依赖某项桌面专属后端扩展**（例如拆分独立核心扩展 `ext-desktop`）：对称复用 `mp`/`app` 规则——显式 `--desktop desktop` 且含后端时强校选中该扩展；未显式传入且排除了该扩展时自动收敛为 `'none'` 并输出告警 `DESKTOP_AUTO_PRUNED_WITHOUT_<EXT>`；
     - 若蓝图决定桌面端**可基于纯 `/admin/**` 内核独立运行（零必选扩展强依赖）**：
       - **显式传 `desktopVariant`**（CLI `--desktop` 或 JSON 字段）：严格按显式值执行；
       - **未显式传 `desktopVariant` 且消费 `schemaVersion` 为 `'1.0' ~ '1.4'` 的历史清单**：默认隐式收敛为 `'none'`（记录告警 `DESKTOP_PRUNED_FOR_LEGACY_SCHEMA`），防止旧清单在检出 `ateng-solid-desktop/` 后意外多留一仓并破坏既有测试预期；
       - **未显式传 `desktopVariant` 且未声明旧版本或声明 `'1.5'`**：工作区存在 `ateng-solid-desktop/` 目录时默认保留 `'desktop'`（与非交互默认 `serverMode='both'`、`adminWebVariant='both'` 防误删哲学一致）；
       - **交互向导（`promptInteractive#L429-L446`）、`--init-config`（`generateExampleConfig#L1000-L1060`）与 `project-customize` Skill**：统一显式询问且默认推荐 `'none'`（按需勾选）。

---

### 3.2 桌面端四域身份标识派生、字符集规则与配置文件改写全清册

对比第四阶段 Flutter 的三域字符集冲突，Tauri v2（Node/Vite + Rust/Cargo + OS Bundle）存在独有的 **四域标识规范矩阵**，实证梳理如下：

| 标识域与 JSON/CLI 键名 | 载体文件 | 平台硬性格式规则 | `full` 默认派生公式（以 `acme-erp` / `com.acme.erp` 为例） | `brand` 模式行为 |
| :--- | :--- | :--- | :--- | :--- |
| **仓库与二进制名** (`desktopRepoName` / `--desktop-repo-name`) | 目录名、`package.json` `name`、`src-tauri/Cargo.toml` `[package] name`、`tauri.conf.json` `mainBinaryName`、`.cliff.toml` | `SLUG_REGEX`（3~32 位小写 `kebab-case`，禁 `--` 与保留标识；纯 ASCII 保障 Linux `.deb`/AppImage 与 macOS 可执行文件名无乱码） | `overrides.desktopRepoName \|\| '<artifactPrefix>-desktop'`（`acme-erp-desktop`） | 保持 `ateng-solid-desktop` |
| **应用展示名称** (`desktopProductName` / `--desktop-title`) | `tauri.conf.json` `productName` & `app.windows[].title`、`index.html` `<title>`、`src/config/brand.ts` `appTitle`、Windows 安装目录与 macOS `.app` 展示名 | 1~64 字符非空，支持中文/空格，需规避 Windows/macOS 文件名非法字符（`<>:"/\|?*`） | `overrides.desktopProductName \|\| '${brandShortName} 桌面端'`（`Acme ERP 桌面端`） | 改写展示名称 |
| **Tauri Bundle `identifier`** (`desktopIdentifier` / `--desktop-id`) | `src-tauri/tauri.conf.json` `identifier`、macOS Bundle ID、Windows WebView2 数据目录、应用数据路径（`app_data_dir`） | **Reverse-DNS，2~5 段，仅允许 ASCII 字母数字与单连字符 `-`（每段 `^[a-z](?:[a-z0-9-]*[a-z0-9])?$`）**；**严禁下划线 `_`**（防 macOS 签名/公证异常）、**严禁 `com.tauri.*` / `com.example.*` / `io.github.atengk.*`** | 复用 `javaPackage` 去 `_` 归一化，末段非 `desktop` 且段数 `< 5` 时追加 `.desktop`（`com.acme.erp.desktop`）；**无 `javaPackage`（`serverMode=none` 或 `single-desktop`）时强校验必填 `--desktop-id`** | 保持 `io.github.atengk.solid.desktop` |
| **Rust Crate Library 名** (`desktopRustLib` / `--desktop-rust-lib`) | `src-tauri/Cargo.toml` `[lib] name`、`src-tauri/src/main.rs` 入口调用 `<lib>::run()` | **严格 `snake_case`**（`^[a-z][a-z0-9_]{1,63}$`），**严禁连字符 `-`**，**严禁 Rust 保留关键字**（`as`/`async`/`crate`/`dyn`/`fn`/`impl`/`loop`/`match`/`mod`/`mut`/`pub`/`ref`/`self`/`struct`/`trait`/`type`/`unsafe`/`use`/`where` 等） | `${slugToSnake(desktopRepoName)}_lib`（`acme_erp_desktop_lib`） | 保持 `ateng_solid_desktop_lib` |
| **深链 URL Scheme** (`desktopUrlScheme` / `--desktop-scheme`) | `src-tauri/tauri.conf.json` `plugins.deep-link.desktop.schemes`、前端 `src/config/brand.ts`、Rust 深链解析模块 | `^[a-z][a-z0-9]{2,31}$`（紧凑小写字母数字），`full` 模式禁含 `atengsolid`；建议独立于移动 `appUrlScheme`（追加 `desktop` 或可独立覆写）防开发期同机语义冲突 | `overrides.desktopUrlScheme \|\| '${projectSlug.replaceAll("-", "")}desktop'`（校验长度上限截断或提示） | 保持 `atengsoliddesktop` |
| **本地存储前缀** (`desktopStoragePrefix`) | WebView `localStorage` 键前缀、Rust SQLite 库文件名、系统钥匙串 Service 名 | 跟随 `storagePrefix` 派生 | `${storagePrefix}-desktop`（`acme-erp-desktop`） | 保持 `solid-desktop` |
| **Updater 端点与公钥占位** (`desktopUpdaterEndpoint` / `desktopUpdaterPubkey`) | `src-tauri/tauri.conf.json` `plugins.updater.{endpoints,pubkey}` | 可选；若未传则在 `full` 模式下强制清洗为安全占位（`endpoints: ["https://releases.example.com/{{target}}/{{arch}}/{{current_version}}"]`、`pubkey: ""`），**严禁残留指向 `atengk/ateng-solid-desktop` 的更新源**；严禁通过引擎接收任何私钥 | 显式覆写或中性占位 | 保留或仅按显式覆写更新 |

#### `scripts/customize/adapters/desktop.mjs` 配置文件改写全清册

| 文件域 | 目标文件路径（相对 `ateng-solid-desktop/`） | 精准脱壳改写行为与安全保护边界 |
| :--- | :--- | :--- |
| **Tauri 宿主配置** | `src-tauri/tauri.conf.json` | JSON 结构化改写（或精准字段替换）：`productName`、`identifier`、`mainBinaryName`（`full` 改 `desktopRepoName`）、`app.windows[*].title`、`plugins.deep-link.desktop.schemes`、`plugins.updater.{endpoints,pubkey}`、`bundle.shortDescription`；**保留 `build.devUrl: "http://localhost:28003"` 与 `build.frontendDist`** 不被误改 |
| **Tauri 权限能力清单** | `src-tauri/capabilities/*.json` | 仅清理未选扩展对应的独立 `ext-<id>.json` 文件并替换注释/自定义 URL Scope 占位；**绝对保护 Tauri 内置权限名**（`core:default`、`updater:default`、`deep-link:default`、`http:default`、`sql:default`、`store:default`、`notification:default`、`dialog:default`、`process:allow-restart`、`global-shortcut:*` 等） |
| **Rust 构建清单与锁** | `src-tauri/Cargo.toml`、`src-tauri/Cargo.lock` | `full` 模式改写 `[package]` 节的 `name`、`description`、`repository`、`authors`（随 `--replace-author` 控制）及 `[lib] name`；剥离未选扩展的 `# === EXT:<MARKER>:START/END ===` 依赖围栏；**`full` 模式删除过期 `src-tauri/Cargo.lock`**（对齐 `adapters/app.mjs#L199-L201` 清理 `pubspec.lock`，在 `nextSteps` 引导 `cargo generate-lockfile` / `cargo test` 重建）；`brand` 模式保留 `Cargo.lock` |
| **Rust 源码域** | `src-tauri/src/main.rs`、`src-tauri/src/brand.rs`、`src-tauri/src/**/*.rs` | `main.rs` 将 `ateng_solid_desktop_lib::run()` 替换为 `<desktopRustLib>::run()`；`brand.rs`（推荐设立 Rust 侧品牌单源模块）同步更新默认 `APP_IDENTIFIER`、`STORAGE_PREFIX`、`URL_SCHEME`、`KEYCHAIN_SERVICE`；全量 `.rs` 替换 `SOLID_*` 环境变量前缀与可选作者署名；剥离未选扩展 `// === EXT:<MARKER>:START/END ===` 命令注册围栏 |
| **前端包与环境** | `package.json`、`.env.example`、`.env.development`、`.env.production`、`index.html` | `full` 改 `package.json` `name`/`description`/`repository`，替换 `SOLID_*` 环境变量前缀；更新 `index.html` `<title>` 与 Favicon；**严格保护被 `.gitignore` 忽略的 `.env.local` 与 `src-tauri/tauri.local.conf.json`** |
| **前端品牌单源与视觉** | `src/config/brand.ts`、`src/styles/tokens.css`、Logo / 图标槽位 | 对齐 `adapters/admin-web.mjs` 与 `adapters/app.mjs`：`brand.ts` 更新 `shortName`、`appTitle`、`storagePrefix`、`urlScheme`、`markMode`（有 `--logo` 拷贝至 `src/assets/brand/logo.<ext>` 及可选 `src-tauri/icons/source-logo.<ext>` 并切 `custom`，无图自动切 `monogram`）；`tokens.css` 保持 CSS 变量名不动，仅由 `id.palette` 重写 Light/Dark 品牌主色阶；**零内置位图光栅化依赖**，`nextSteps` 引导下游一键执行 `pnpm tauri icon <logo.png>` 刷新 `.ico`/`.icns`/多分辨率 PNG |
| **治理与下游 AI 文档** | `.github/`、`.cliff.toml`、`SECURITY.md`、`CONTRIBUTING.md`、`scripts/{release,commit}.sh`、`docs/deployment.md`、`AGENTS.md`、`README.md`、`CONTEXT.md`、`llms.txt`、`docs/agents/*` | 保护 `LICENSE`（与可能存在的 `NOTICE`）与本地证书/私钥（`*.key`/`*.pfx`/`*.p12`/`tauri.local.conf.json`）；`full` 模式经 `templates/downstream-docs.mjs` 切换下游二开态文档（新增 `renderDesktopAgentsMd(id)`）并支持 `--keep-upstream-docs` |

---

### 3.3 桌面牵引的后端扩展与桌面端 `EXT:*` 双向裁剪协同

核查 [`scripts/customize/extensions-manifest.mjs`](../../../scripts/customize/extensions-manifest.mjs)（3740 行）：

1. **后端新增官方扩展接入（零改引用计数算法）**：
   - 第五阶段由桌面端反向牵引新增的后端官方扩展，直接按既有 `ExtensionSpec` 契约追加至 `OFFICIAL_EXTENSIONS`（`#L258`），涵盖 `server`（Maven 模块、POM 围栏、YAML/Java 围栏、Cloud 网关路由与匿名放行路径）、`adminWeb`/`adminWebVben`（治理页目录与围栏）、`compose`（`.env.example` 与 Compose 围栏）与 `e2e`（`extraPaths`）；
   - 若新扩展复用已有共享基础设施（如 `ateng-boot-realtime`、`ateng-boot-sms`/`mail`、`ateng-boot-document`），仅需把新扩展 ID 追加进 `SHARED_FOUNDATION_ASSETS`（`#L92-L251`）对应项的 `owners` 数组，现有 `resolvePrunedSharedAssets`（`#L2970-L2984`）引用计数逻辑自动生效。
2. **新增 `desktop` 资产声明域（无缝复用既有 3 套围栏剥离原语）**：
   - 在 `ExtensionSpec`（`#L55-L60`）、`normalizeExtensionsManifest`（`#L2601-L2734`）、`collectExtensionExclusionPaths`（`#L3022-L3026`）与 `pruneFrontendExtensionAssets`（`#L3618-L3740`）新增 `desktop` 目标键：
     ```js
     desktop: {
       moduleDirs: [],         // 前端模块目录（src/modules/ext-xxx）与 Rust 模块目录（src-tauri/src/modules/ext_xxx）
       extraPaths: [],         // 附带单测/Rust 文件 + 独立 Tauri 权限文件（src-tauri/capabilities/ext-xxx.json）
       jsMarkerBlocks: [],     // 前端 .ts/.tsx/.vue（复用 stripJsMarkerBlocks）
       rustMarkerBlocks: [],   // Rust .rs 命令注册与插件初始化（// === EXT:<MARKER>:START/END ===，直接并入 stripJsMarkerBlocks！）
       htmlMarkerBlocks: [],   // 可选 Vue 模板围栏（复用 stripXmlMarkerBlocks）
       tomlMarkerBlocks: [],   // src-tauri/Cargo.toml 扩展专属 crate 依赖（# === EXT:<MARKER>:START/END ===，直接并入 stripYamlMarkerBlocks！）
       packageDependencies: [],// 前端 package.json 扩展专属 npm 依赖（复用 removePackageDependencies）
       packageScripts: [],     // 扩展专属 npm script（复用 removePackageScripts）
     }
     ```
   - **关键工程设计建议——独立 Capability 文件避开 JSON 无注释痛点**：JSON 规范不支持注释，因此 `src-tauri/capabilities/main.json` 无法放置 `// === EXT:* ===` 围栏；Tauri v2 原生支持在 `src-tauri/capabilities/` 下拆放多个独立 `.json` 文件，故应约定**基础核心权限放 `main.json`，每个可选扩展专属原生权限单独落盘 `src-tauri/capabilities/ext-<id>.json`**，脱壳裁剪时直接借 `desktop.extraPaths` 整文件物理删除，干净零残留！
3. **三类组合裁剪联动行为**：
   - **单裁某扩展、保留 `desktop`**：`pruneFrontendExtensionAssets(..., 'desktop', ...)` 同步清理桌面端前端目录、Rust 模块目录、`Cargo.toml` 围栏依赖、`lib.rs` 命令注册围栏与独立 `capabilities/ext-<id>.json`，后端与管理端同步净除该扩展，其余桌面能力零受影响；
   - **全裁所有扩展（`--extensions none`）、保留 `desktop`**：桌面端自动收敛为消费 `/admin/**` 纯内核的工作台骨架（多设备会话、托盘、快捷命令面板、通知/后台跳转等）；如蓝图决定某扩展为桌面必选前提，则在 `schema.mjs` 前置校验强拦；
   - **全裁桌面端（`--desktop none`）、保留后端新增扩展**：物理删除 `ateng-solid-desktop/`，后端新增扩展及其双管理端治理页继续完整保留运行，支持纯 Web 管理端独立消费。

---

### 3.4 `guards.mjs`、`fs-ops.mjs`、根调度与 `--verify` 需补齐的 6 项硬缺口

逐行审计 [`scripts/customize/guards.mjs`](../../../scripts/customize/guards.mjs)（605 行）、[`scripts/customize/fs-ops.mjs`](../../../scripts/customize/fs-ops.mjs)（628 行）、[`scripts/customize/adapters/root.mjs`](../../../scripts/customize/adapters/root.mjs)（701 行）与 [`scripts/customize/templates/downstream-docs.mjs`](../../../scripts/customize/templates/downstream-docs.mjs)（1023 行），升级 `v1.5` 必须补齐以下 6 项守卫与工程缺口：

| 序号 | 源码锚点 | 现行 `v1.4` 盲区 | 升级 `v1.5` 精确修补 |
| :---: | :--- | :--- | :--- |
| **1** | `guards.mjs#L22-L35, L384-L454` | 仅有 `SERVER_*`/`ADMIN_WEB_*`/`MP_ANCHORS`/`APP_ANCHORS`，无桌面端锚点 | 新增 `DESKTOP_ANCHORS = ['@tauri-apps/api', 'tauri-build', 'tauri =']`（最终以蓝图锁定前端框架与核心 crate 核准），接入 `ALL_FOUNDATION_ANCHORS` 与 `captureFoundationSnapshot({ desktopDir, keepDesktop })` |
| **2** | `guards.mjs#L39-L54` | `CODE_AND_BUILD_EXTS` 缺少 `.rs`、`.toml`（以及若选 React 19 所需的 `.tsx`/`.jsx`） | 补齐 `.rs`、`.toml`、`.tsx`、`.jsx`，否则 `DESKTOP_ANCHORS` 无法统计 `Cargo.toml` 与 Rust 源码引用完整性 |
| **3** | `guards.mjs#L276-L308` | `stripExtensionAnchors` 中 `# === EXT:* ===` 分支缺 `.toml`，`// === EXT:* ===` 分支缺 `.rs` | `.toml` 并入 `#L281`（`stripYamlMarkerBlocks`），`.rs` 并入 `#L286-L297`（`stripJsMarkerBlocks`），防止裁剪桌面端扩展时触发底座快照误报下降 |
| **4** | `guards.mjs#L56-L100, L478-L514` | `TEXT_SCAN_EXTS` 缺 `.rs`/`.tsx`/`.jsx`/`.nsi`/`.wxs`/`.desktop`；`shouldScanTextFile` 未豁免 `Cargo.lock`、`tauri.local.conf.json` 与 `/src-tauri/gen/` | 补齐原生桌面扫描扩展名；将 `Cargo.lock`、`tauri.local.conf.json` 加入忽略文件集，并在 `shouldScanTextFile` 与 `countAnchorsInDir` 跳过 `/src-tauri/gen/`（Tauri 自动生成 schema）与 `*.key`/`*.pfx`/`*.p12` |
| **5** | `guards.mjs#L149-L267, L550-L570` | `checkPrereleaseFoundation` 未扫桌面仓；`scanResiduals` 未扫桌面标识残留 | 新增 `keepDesktop && targets.desktopDir` 联调拦截：同时检查 `package.json`（`file:.yalc/`/`file:../`/`link:`/`.tgz`）与 `src-tauri/Cargo.toml` 未注释行中的 `path\s*=\s*["']\.\./`；`fullChecks` 追加 `/ateng_solid_desktop(?:_lib)?\b/g`、`/(?<![-a-zA-Z0-9_])solid[-_]desktop(?![a-zA-Z0-9_])/g`、`/\batengsoliddesktop\b/g` |
| **6** | `fs-ops.mjs#L585-L628` · `adapters/root.mjs#L83-L201, L467-L700` · `downstream-docs.mjs#L695-L1022` | `cleanupCustomizerTools`、`adapters/root.mjs`、Monorepo CI 与 `workspace.sh` 模板仅涵盖 5 子仓 | ① `cleanupCustomizerTools` 补 `desktopFinalDir`；② `root.mjs` 补 `!id.keepDesktop` 物理删仓、`REPOS`/`get_repo_adapter_file`、`.gitignore`（Polyrepo 改名/Monorepo 加 `src-tauri/target/`、`src-tauri/gen/`、`tauri.local.conf.json`）、`rootReplacements` 与目录重命名；③ `renderMonorepoCiYaml` 在 `keepDesktop` 时生成 `desktop_changed` + `ubuntu-latest` `desktop-ci`（前端四合一 + Rust `fmt`/`clippy`/`test`，默认不硬塞高成本 `macos-latest`/`windows-latest`）；④ `renderMonorepoWorkspaceSh` 补可选 `rustc`/`cargo` 检测 |

> **顺手核实的 `target/` 忽略兼容性**：`guards.mjs#L321, L529` 与 `fs-ops.mjs#L203` 的 `ignoreDirs` 已包含 `'target'`，恰好天然同时跳过 Maven `target/` 与 Cargo `src-tauri/target/`；但仍需在 `countAnchorsInDir`、`shouldScanTextFile` 与 `copyRealWorkspaceWithoutHeavyDirs`（`extensions-pruning.test.mjs#L1399-L1445`）精确排除 `/src-tauri/gen/`，避免 Tauri 编译生成的 JSON Schema 触发扫描噪音。

#### `--verify` 双工具链自适应降级 vs 单仓硬校验策略（`index.mjs#L594-L694`）

对照 `index.mjs#L644-L691` 对 `app` 的成熟实现，Tauri 桌面仓持有 **Node/pnpm + Rust/Cargo 双工具链**，`runVerification` 应采取双段分治而非粗糙一刀切：

1. **前端校验段（全模式硬执行）**：脱壳引擎本身运行在 Node 22+ 上，只要保留 `desktop` 且开启 `--verify`，始终在 `finalDesktopDir` 执行 `pnpm run typecheck && pnpm run lint && pnpm run test && pnpm run build`（任一步失败即置 `verifyReport.desktopPassed = false`）；
2. **Rust 校验段（按执行上下文分层处理）**：
   - 探测 `cargo --version` 就绪：追加执行 `cargo fmt --check`、`cargo clippy --all-targets -- -D warnings`、`cargo test`（在 `src-tauri/` 目录执行，因 `full` 模式已删除过期 `Cargo.lock`，首跑不加 `--locked` 允许重建锁文件）；
   - **宿主未安装 `cargo` 时**：
     - **全栈 `workspace` 模式**：前端段通过后不阻断整仓验证，记录告警 `VERIFY_DESKTOP_RUST_SKIPPED_NO_CARGO`，并在 `verifyReport` 中通过独立字段 `desktopRustPassed: null`（同时 `desktopPassed: true` 或 `null` 明确标注仅完成前端段验证）清晰呈现；
     - **`single-desktop` 单仓模式**：**硬失败拦截**（`verifyReport.desktopPassed = false`，`errors` 报错“桌面端单仓校验失败：未检测到 cargo / Rust 工具链”），杜绝单仓开发者在缺失原生工具链的情况下误信验证通过。

---

### 3.5 `v1.5` 真实副本脱壳回归用例设计（`REAL-EXT-46 ~ 48`）

对齐 [`scripts/customize/tests/extensions-pruning.test.mjs`](../../../scripts/customize/tests/extensions-pruning.test.mjs) 既有的 `REAL-EXT-43 ~ 45`（`#L12118-L12929`），规划 3 组端到端真实工作区拷贝回归：

1. **先修拷贝过滤器**：更新 `copyRealWorkspaceWithoutHeavyDirs`（`#L1399-L1445`）与 `copyRealSingleRepoWithoutHeavyDirs`，跳过 `src-tauri/gen`（`target`、`node_modules`、`dist` 已跳过）以及 `tauri.local.conf.json`、`*.key`、`*.pfx`、`*.p12`；
2. **`REAL-EXT-46`（全工作区 `v1.5` 五态矩阵）**：
   - `--dry-run --json` 核验 `schemaVersion: '1.5'`、新增扩展的 `e2e.extraPaths` 删除清册及零磁盘写入；
   - 全端 `polyrepo` 保留 `--desktop desktop` + 自定义 `--primary-color`：断言 `ateng-solid-desktop` 重命名为 `<slug>-desktop`、`tauri.conf.json`/`Cargo.toml`/`main.rs`/`brand.ts` 标识一致、`Cargo.lock` 已清理、Updater 不含上游 URL、双红线守卫 0 残留；
   - 旧 `v1.4` 清单向后兼容用例：验证未传 `desktopVariant` 时按既定兼容策略安全收敛且不误伤既有端；
   - `monorepo` 聚合含 `--desktop desktop`：断言生成 `desktop-ci` 作业且不含高成本 `macos-latest`，根 `.gitignore` 含 `src-tauri/target/` 与 `src-tauri/gen/`；
   - `brand` 换标保留 `--desktop desktop`：断言仅改展示名/主色，完整保留原 `identifier`、`ateng_solid_desktop_lib` 与 `Cargo.lock`。
3. **`REAL-EXT-47`（`single-desktop` 独立单仓回归）**：
   - 核验单仓上下文精准识别为 `single-desktop`（而非误判为 `single-admin-web`）；
   - 覆盖 `--logo` 拷贝切换 `custom` 与无图降级 `monogram`、显式 `--desktop-id`/`--desktop-scheme`/`--desktop-updater-endpoint`；
   - 单裁某桌面关联扩展后，验证前端目录、Rust 模块目录、`Cargo.toml` 围栏依赖、`lib.rs` 注册围栏与独立 `capabilities/ext-*.json` 全部零残留净除；
   - 自适应实跑校验：本机检测到 `cargo` 且未设 `SOLID_SKIP_RUST_VERIFY=1` 时，对真实脱壳裁剪副本执行前端检查与 `cargo check`/`cargo test`。
4. **`REAL-EXT-48`（桌面端强校验与守卫专项）**：
   - `single-desktop` 缺失 `--desktop-id`（无 `javaPackage`）硬拦截；
   - 拦截 `com.example.*`、`com.tauri.*`、`io.github.atengk.*`、带下划线 `_` 的 `identifier`、带连字符 `-` 或 Rust 关键字的 `desktopRustLib`、含 `atengsolid` 的 `desktopUrlScheme`；
   - `src-tauri/Cargo.toml` 注入未注释 `path = "../local-crate"` 触发退出码 `3` 未锁版拦截及 `--allow-prerelease` 放行；
   - 验证 `copyRealWorkspaceWithoutHeavyDirs` 精准过滤 `src-tauri/target`、`src-tauri/gen`、`tauri.local.conf.json` 与 `*.pfx`/`*.key`。

---

## 四、待上游蓝图与 Grilling 拍板的接缝决策清单

本调研已完成全部一线源码实证，以下 4 项跨模块边界建议直接输入后续 Grilling 与架构总蓝图（[`#400`](https://github.com/atengk/ateng-solid/issues/400)）锁定拍板：

1. **`solid.sh start desktop` 的默认语义**：采用推荐的「默认托管 Vite `28003` 轻量化后台 + 显式 `--native` 前台拉起 `pnpm tauri dev`」，还是采用「效仿 `app_*` 直接拒绝 `start desktop` 并引导进子目录手敲 `pnpm tauri dev`」？
2. **桌面端与新增后端官方扩展的强/弱依赖关系**：`ateng-solid-desktop` 是允许在 `--extensions none` 纯 `/admin/**` 内核下独立脱壳运行，还是强依赖某项桌面专属后端扩展（从而决定 `v1.5` 旧清单隐式收敛走“按 `schemaVersion <= 1.4` 默认裁净”还是“按缺失必选扩展自动收敛”）？
3. **前端渲染层选型对 `guards.mjs` 与 `extensions-manifest.mjs` 的微调**：若蓝图锁定 Vue 3.5，继续沿用 `.vue` + `htmlMarkerBlocks` 与现有团队一致的 Vitest 栈；若锁定 React 19，则 `guards.mjs` 必补 `.tsx`/`.jsx` 且 `desktop` 扩展清单无需 `htmlMarkerBlocks`，`DESKTOP_ANCHORS` 亦随最终前端框架定稿。
4. **`scripts/solid.sh` 长位置参数重构时机**：是否在落地 `--suite desktop` 与新扩展开关前，同步将 `invoke_server_for_mode_with_flags` 的 59 个位置参数重构为环境变量/命名键值对透传，消除扩展递增时的错位风险？
