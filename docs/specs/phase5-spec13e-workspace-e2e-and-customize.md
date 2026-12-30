# 第五阶段详细实施规格 — Spec 13E：桌面端工作区纳管、全栈双态 E2E 验收、脚手架脱壳 `v1.5` 与全仓文档收口

> **文档状态**：`已拆单待实施`（追踪规格单：[`atengk/ateng-solid#437`](https://github.com/atengk/ateng-solid/issues/437)，子工单 `T1 ~ T8`：`#438`、`#439`、`#441 ~ #446` 均已就绪；依据 [`AGENTS.md`](../../AGENTS.md) 重型任务门禁；前置 [`Spec 13A`](./phase5-spec13a-kernel-and-extensions-sync.md) ~ [`Spec 13D`](./phase5-spec13d-desktop-extensions-and-native-print.md) 均已在 `dev` 分支完成工程交付与 1:1 文档收口；上游底座 `B90~B98` / `C26~C27` 正式发版与 `main` 锁版保持独立交接）。
>
> **上游蓝图、ADR 与领域真源**：
> - [第五阶段跨平台桌面端架构总蓝图](./phase5-desktop-blueprint.md)
> - [`Spec 13A`（内核多设备安全接缝与 6 项既有扩展增量联动）](./phase5-spec13a-kernel-and-extensions-sync.md) · [`Spec 13B`（新建双官方扩展 `ext-desktop` / `ext-workspace` 与管理端同步）](./phase5-spec13b-ext-desktop-and-ext-workspace.md) · [`Spec 13C`（`ateng-solid-desktop` 独立建仓与纯内核底盘）](./phase5-spec13c-desktop-repo-and-core-shell.md) · [`Spec 13D`（7 项扩展切片零耦合装配与原生 PDF 直打闭环）](./phase5-spec13d-desktop-extensions-and-native-print.md)
> - [`Spec 12D`（原生 App E2E 与脱壳 `v1.4` 范式）](./phase4-spec12d-e2e-and-customize.md) · [`scaffold-customization-spec.md`（脚手架脱壳定制规格）](./scaffold-customization-spec.md)
> - [`ADR-0008`（脚手架脱壳与架构形态裁剪）](../adr/0008-scaffold-customization-and-agent-handoff.md) · [`ADR-0009`（统一低冲突端口规划）](../adr/0009-unified-low-conflict-port-scheme.md) · [`ADR-0011`（根工作区双驱动 E2E 测试）](../adr/0011-workspace-dual-driven-e2e-testing.md) · [`ADR-0015`（跨平台桌面工作台架构决策）](../adr/0015-cross-platform-desktop-and-companion-architecture.md) · [`桌面子仓 ADR-0001`](../../ateng-solid-desktop/docs/adr/0001-rust-managed-gateway-scoped-vault-and-multi-window-runtime.md) · [`桌面子仓 ADR-0002`](../../ateng-solid-desktop/docs/adr/0002-zero-coupling-extension-runtime-and-native-spooler-printing.md)
> - [`e2e/CONTEXT.md`](../../e2e/CONTEXT.md) · [`ateng-solid-desktop/CONTEXT.md`](../../ateng-solid-desktop/CONTEXT.md) · [`contracts.md`](../agents/contracts.md) · [`documentation-specification.md`](../agents/documentation-specification.md) · [`工作区脚本、E2E 与脱壳 v1.5 一手调研`](./_research/phase5-desktop-workspace-and-customize-seams.md)

---

## 1. 范围收敛、领域词汇修订、克制 ADR 边界与明确非目标

### 1.1 本期交付范围（Spec 13E）

在 `Spec 13A ~ 13D` 全部完成代码与 1:1 文档收口的基础上，本期作为第五阶段收官规格，一次性闭环 **6 大板块**：

1. **Track 1 桌面仓最小源头收口与真 Bug 修复（`ateng-solid-desktop`）**：修复 `tokens.css` 与 `index.css` 品牌/表面色 CSS 变量错配；接入 `vite.config.ts` `transformIndexHtml` 单源同步 `index.html`；补齐 Rust `brand.rs` 展示名与 UA 常量并收口前后端分散硬编码；消除 5 处改 `storagePrefix`/`urlScheme` 必红的单测假阳性；统一 `ext_desktop.rs` 公钥双源读取（`tauri.conf.json` 优先 + `option_env!` 兜底）并补齐 `build-native.yml` 公钥与 Windows 签名环境变量透传；合并去重两份截屏 Capability 文件；拆分跨扩展合并单测并将 `check-ext-prune.mjs` 升级为按实际留存扩展自适应校验。
2. **工作区运维与全栈运行时脚本纳管（`scripts/workspace.sh` & `scripts/solid.sh`）**：在 `workspace.sh` 的 `get_repo_adapter_file()` 注册 `ateng-solid-desktop` ➔ `scripts/customize/adapters/desktop.mjs` 以打通六子仓单仓定制工具分发与防漂移门禁；重构 `scripts/solid.sh` 中 59 位置参数的 `invoke_server_for_mode_with_flags` 为 Bash 3.2 兼容的 `KEY=VALUE` 命名参数解析；新增双态混合 `desktop_*` 函数族（默认托管轻量 Vite `28003`、`--native` 前台 `pnpm tauri dev`、`build desktop [--frontend-only|--bundle]` 8 步离线门禁、Windows 缺 MSVC `link.exe` 精准诊断），并接入 3 档新增 `--suite` 参数映射。
3. **根仓 `e2e/` 30 档体系与零 GUI 桌面协议双态验收**：在不引入任何 OS GUI WebDriver（`tauri-driver`/`@wdio/tauri-service`）、不拉起 `28003` 且零新增外部 Mock 进程的前提下，将 `e2e/` 从 27 档升至 **30 档**（新增 `--suite ext-desktop`、`--suite ext-workspace` 与两切片聚合 `--suite desktop`）；通过 Slice 1（`@desktop-core`）+ Slice 2（`@desktop-collab`）及 4 份双标签单扩展内聚增量套件覆盖 `Spec 13A` + `Spec 13B` 全部后端与双轨管理端增量契约（含 Cloud `SA-SAME-TOKEN` `403` 零信任、HMAC-SHA256 `129010` 擦除闭环与 6 源并发聚合检索），同步补齐 `smoke.spec.ts` / `cloud-parity.spec.ts` 的 `ext=off` 纯内核守卫。
4. **脚手架脱壳引擎升级 `SCHEMA_VERSION = '1.5'` 与 `adapters/desktop.mjs`**：新增 `desktopVariant: 'desktop' | 'none'`、`single-desktop` 前置正交探测（排在 `single-admin-web` 之前）、旧清单 `<= 1.4` 隐式收敛（`DESKTOP_PRUNED_FOR_LEGACY_SCHEMA`）、四域强校验标识（放行单连字符 `desktopUrlScheme`、废除静态 `desktopUpdaterEndpoint`、`solid://` 内部事件划入刻意稳定边界）、7 项扩展 `desktop` 物理裁剪域与 3 组 `Spec 13A` 环境变量 Compose/清单同步 + `file`/`notice` `e2e.extraPaths` 补齐、`guards.mjs` 6 项 React/Rust 守卫修补（含 `DESKTOP_ANCHORS`）、`adapters/desktop.mjs` 与双模板联动（含 `renderDesktopAgentsMd` 与 Monorepo `desktop-ci`）、`--verify` 双段门禁、恢复既有 `REAL-EXT-1 ~ 47` 全绿并落地 **`REAL-EXT-48 ~ 50`** 真实副本脱壳回归。
5. **部署打包手册与全仓 1:1 文档一次性拉平**：新建 `ateng-solid-desktop/docs/deployment.md`（覆盖 Windows/macOS/Linux 构建、三档渐进签名与公证、本地忽略配置、图标刷新与非阻塞真机人工签收清单），并一次性 1:1 拉平全部子仓与根仓门面、Specs、Scripts、Customize、E2E、Skill 与 ADR 文档。
6. **真机与三档签名发布人工签收清单**：沉淀非阻塞的人工真机验收项，明确环境工具链边界与底座锁版独立交接界限。

### 1.2 领域词汇修订

- [`ateng-solid-desktop/CONTEXT.md`](../../ateng-solid-desktop/CONTEXT.md) 既有 15 项规范术语（连接配置、桌面终端身份、离线隔离库、离线受控工作态、纯内核常驻态、本机快捷锁屏、本地剪贴板历史、脱敏诊断包、设备防伪凭据、远程擦除闭环、传输与任务抽屉、本机原生直打、桌面站内路由分发、长文本冲突副本、专注免打扰）已完整覆盖第五阶段桌面业务域，**零新增**。
- [`e2e/CONTEXT.md`](../../e2e/CONTEXT.md) 保持纯领域词汇表形态（零框架实现细节），已微调 **「全端协同验证 (Cross-Client Collaborative Verification)」** 定义，使其同时涵盖“移动端消费界面、原生 App 或桌面工作台协议通道”。

### 1.3 克制 ADR 边界

本期属既有系统级架构决策的工程落地收口，**不新建 `ADR-0016`**，仅增量修订以下三份既有 ADR 及索引 [`docs/adr/README.md`](../adr/README.md)：

- [`ADR-0008`](../adr/0008-scaffold-customization-and-agent-handoff.md)：增量登记 `SCHEMA_VERSION = '1.5'`、`desktopVariant` / `single-desktop` 前置正交探测、旧清单 `<= 1.4` 隐式收敛、四域标识与 `solid://` 刻意稳定边界、7 项桌面扩展 `desktop` 域双向物理裁剪、`DESKTOP_ANCHORS` 与 `guards.mjs` 6 项 React/Rust 守卫修补、`--verify` 双段门禁及六子仓单仓工具分发。
- [`ADR-0011`](../adr/0011-workspace-dual-driven-e2e-testing.md)：增量登记 30 档体系、`--suite ext-desktop` / `--suite ext-workspace` / 两切片聚合 `--suite desktop` 零 GUI / 零 `28003` / 零外部 Mock 黑盒协议验收模型、4 项单扩展内聚增量双标签复用，以及保留 `--suite ext-sso-server` 默认 Fail-Closed 基线与 Slice 2 Opt-in 自定义 Scheme 动态 CORS 正反双态边界。
- [`ADR-0015`](../adr/0015-cross-platform-desktop-and-companion-architecture.md)：刷新 Phase 5 交付态，补充 `Spec 13E` 实证校准注记（CSS 语义色收口、Updater 公钥优先读 `tauri.conf.json`、废除静态 `desktopUpdaterEndpoint`、`solid://` 内部事件稳定性及 `REAL-EXT-48 ~ 50` 回归编号）。

### 1.4 明确非目标（Out of Scope）

1. **上游底座正式发版与 `main` 锁版独立交接**：`ateng-boot`（`B90~B98`）与 `ateng-cloud`（`C26~C27`）的正式发版、锁回正式版本号及合入 `main` 分支保持独立推进，不混入 `Spec 13E` 关单条件（`dev` 分支脱壳回归通过 `--allow-prerelease` 执行）。
2. **严禁直接修改外部底座仓库源码**：不在本期改动 `ateng-boot`、`ateng-cloud`、`ateng-ui` 源码。
3. **零改动后端业务语义与双轨管理端业务页**：`ateng-solid-server`、`ateng-solid-admin-web`、`ateng-solid-admin-web-vben` 已在 `Spec 13A`/`13B` 交付完毕，本期仅同步 `deploy/compose/` 3 组缺失的 `Spec 13A` 环境变量透传，不改写后端与双管理端业务代码。
4. **坚守零 OS GUI WebDriver 与零生产容器镜像红线**：严禁向根仓 `e2e/` 引入 `tauri-driver`、`@wdio/tauri-service` 或任何嵌入式测试插件；严禁向桌面端引入 `@atengk/*` / `radix-ui`；严禁向 `deploy/compose/` 增发桌面端生产 Docker 镜像。
5. **严禁向纯 Node 22 脱壳引擎引入图像缩放第三方依赖**：桌面原生多分辨率图标（`.ico`/`.icns`/多尺寸 PNG）保持单源槽位拷贝 + 引导下游执行 `pnpm tauri icon`。
6. **真机签名、公证、原生硬件外设与商店级安装体验不阻塞自动化关单**：统一归口第 7 章非阻塞人工签收清单与 `ateng-solid-desktop/docs/deployment.md`。

---

## 2. Track 1 桌面仓最小源头收口与真 Bug 修复（`ateng-solid-desktop`）

为确保 `adapters/desktop.mjs` 脱壳换标、换主色与物理裁剪任意组合扩展后，`pnpm typecheck && pnpm lint && pnpm test && pnpm build && pnpm check:ext-prune` 与 Rust 静态/单测 100% 无假阳性失败，前置完成 **7 项最小源头收口**（零新增依赖、零运行态行为漂移）：

### 2.1 修复 CSS 主题令牌错配并建立脱壳主色围栏
- **源码实证问题**：[`src/styles/tokens.css`](../../ateng-solid-desktop/src/styles/tokens.css) 定义的是 `--solid-desktop-primary*` 与 `--solid-desktop-{canvas,surface,rail,subtle}`，而 [`src/styles/index.css`](../../ateng-solid-desktop/src/styles/index.css)（`@theme inline`、`html/body/#root`、`dialog:modal`）及 3 处业务视图（`ExtNoticeInboxView.tsx`、`WorkflowFormSection.tsx`、`ExtWorkflowWorkbenchView.tsx`）引用了未定义的 `--solid-desktop-brand*` 与 `--solid-desktop-bg-*`，导致语义色与换主色实际悬空。
- **收口要求**：
  1. 在 `src/styles/tokens.css` 顶层建立对称的语义别名映射（覆盖默认、Dark 媒体查询、`[data-theme='light']`、`[data-theme='dark']`）：
     - `--solid-desktop-brand: var(--solid-desktop-primary);`
     - `--solid-desktop-brand-hover: var(--solid-desktop-primary-hover);`
     - `--solid-desktop-brand-soft: var(--solid-desktop-primary-soft);`
     - `--solid-desktop-brand-ink: var(--solid-desktop-primary-ink);`
     - `--solid-desktop-bg-canvas: var(--solid-desktop-canvas);`
     - `--solid-desktop-bg-surface: var(--solid-desktop-surface);`
     - `--solid-desktop-bg-rail: var(--solid-desktop-rail);`
     - `--solid-desktop-bg-subtle: var(--solid-desktop-subtle);`
  2. 在 `src/styles/tokens.css` 中使用显式注释围栏 `/* === BRAND_PRIMARY_TOKENS_START === */` ~ `/* === BRAND_PRIMARY_TOKENS_END === */` 包裹 6 个双态主色基线变量（`--solid-desktop-primary-{light,dark}`、`--solid-desktop-primary-hover-{light,dark}`、`--solid-desktop-primary-soft-{light,dark}`），供 `adapters/desktop.mjs` 单点精准改写并同步联动全站语义色与 `CaptureOverlayView.tsx` 选区高亮色（读取 `BRAND_CONFIG.primaryColorDark` 替代硬编码 `'#3b82f6'`）。

### 2.2 `vite.config.ts` `transformIndexHtml` 单源同步 `index.html`
- 在 [`vite.config.ts`](../../ateng-solid-desktop/vite.config.ts) 新增零依赖轻量插件，读取 [`src/core/config/brand.ts`](../../ateng-solid-desktop/src/core/config/brand.ts) 中的 `appTitle`（优先 `VITE_APP_TITLE`）、`storagePrefix` 与 `primaryColorLight`（及 `shortName` 首字母在非 `default` 模式下的 SVG 徽标），在构建与预览阶段自动注入 [`index.html`](../../ateng-solid-desktop/index.html) 的 `<title>`、防闪烁主题键 `${storagePrefix}:theme` 与内联 SVG Favicon 主色，消除 `index.html` 手工双维护与残留。

### 2.3 前后端品牌单源补全与分散硬编码收口
1. **Rust 品牌单源扩充（[`src-tauri/src/core/brand.rs`](../../ateng-solid-desktop/src-tauri/src/core/brand.rs)）**：新增 4 项集中常量（原厂值零行为漂移）：
   - `pub const APP_SHORT_NAME: &str = "Ateng Solid";`
   - `pub const APP_DISPLAY_NAME: &str = "Ateng Solid Desktop";`
   - `pub const APP_STORAGE_PREFIX: &str = "solid-desktop";`
   - `pub const APP_USER_AGENT_PRODUCT: &str = "AtengSolidDesktop";`（`gateway.rs` 3 处 `.user_agent(...)` 改为 `format!("{APP_USER_AGENT_PRODUCT}/{}", env!("CARGO_PKG_VERSION"))`，版本号自动跟随 `Cargo.toml`）；
   - 将分散在 `lib.rs`、`tray.rs`、`extension_hub.rs`、`commands.rs`（截屏窗标题 `format!("{APP_SHORT_NAME} Capture")`、MFA 恢复码标题）、`capture.rs`（macOS 录屏权限提示）、`ext_desktop.rs`（主机名缺省回退改用安全中性前缀 `format!("Desktop-{}", current_backend_os_type())`）与 `ext_document.rs`（默认打印任务名 `format!("{APP_SHORT_NAME} Document")`）中的硬编码全部收敛至 `brand.rs`。
2. **前端分散硬编码收口**：
   - `src/main.tsx`、`src/core/i18n/messages.ts`（`app.name` 与双语提示）、`src/core/views/SpotlightView.tsx`（`${BRAND_CONFIG.shortName} Spotlight`）、`src/core/views/settings/GeneralSettingsPanel.tsx`（开机自启提示引用 `BRAND_CONFIG.appTitle`）、`src/bridge/security.ts`（诊断包默认文件名 `${BRAND_CONFIG.storagePrefix}-diag-${stamp}.zip`）、`src/bridge/gateway.ts`（MFA 恢复码正文标题与导出文件名 `${BRAND_CONFIG.storagePrefix}-mfa-recovery-codes.txt`）全部改读 `BRAND_CONFIG`。
   - 保持 `src/bridge/events.ts` 与 `src-tauri/src/core/brand.rs` 中 16 个纯进程内事件名 `solid://*` 不变（划入刻意稳定边界）。

### 2.4 消除 5 处单测假阳性断言与冗余测试残留
- 将以下 5 处随 `storagePrefix` / `urlScheme` 改写必红的断言改为动态引用 `BRAND_CONFIG` 或 Rust `URL_SCHEME`：
  1. `test/core/shell-smoke.test.tsx`（2 处 `localStorage.getItem('${BRAND_CONFIG.storagePrefix}:theme')` 与 `expect(snapshot.urlScheme).toBe(BRAND_CONFIG.urlScheme)`）；
  2. `test/core/tray-spotlight-shortcuts-extensions.test.tsx`（3 处 `parseDeepLinkUri` 改用 `${BRAND_CONFIG.urlScheme}://...`）；
  3. `src-tauri/src/core/state.rs`（`extract_deep_link_from_args` 单测改用 `URL_SCHEME.to_ascii_uppercase()` 动态构造并清理示例 exe 硬编码）；
  4. `src-tauri/src/core/shortcuts.rs`（4 处 `parse_deep_link_route` 单测改用 `URL_SCHEME` 动态拼接 URI）；
  5. 同步清理测试夹具中不必要的原厂敏感字面量（如 Mock `ShellSnapshot` 默认引用 `BRAND_CONFIG.urlScheme`、Mock 诊断包与下载 URL 使用动态变量或中性示例域名 `downloads.example.com`），确保脱壳后 `guards.mjs` 残留扫描零误报。

### 2.5 Updater 公钥双源统一与 `build-native.yml` 双缺陷修复
1. **`src-tauri/src/modules/ext_desktop.rs`**：改造 `resolve_effective_updater_pubkey(app: &AppHandle)`（保留纯函数解析辅助以支撑离线单测）为**优先读取 `tauri.conf.json` 已加载配置中的 `plugins.updater.pubkey`**（经 `app.config().plugins.0.get("updater")` 提取非空字符串），未配置时再回落编译期环境变量 `option_env!("SOLID_DESKTOP_UPDATER_PUBKEY")`。由此通过 `adapters/desktop.mjs --desktop-updater-pubkey` 写入 `tauri.conf.json` 或在 CI 注入 Secret 均能生效，且两处均为空时平滑降级为浏览器安全下载。
2. **`.github/workflows/build-native.yml`**：
   - 在 Release Tag 与 CI Verification 两处 `tauri-apps/tauri-action@v1` 步骤同步透传可选 `SOLID_DESKTOP_UPDATER_PUBKEY: ${{ secrets.SOLID_DESKTOP_UPDATER_PUBKEY }}`，并在 Release Tag 步骤透传 Windows 签名环境变量（`WINDOWS_CERTIFICATE` / `WINDOWS_CERTIFICATE_PASSWORD`）。

### 2.6 合并去重截屏 Capability 文件
- 合并 [`src-tauri/capabilities/core-capture.json`](../../ateng-solid-desktop/src-tauri/capabilities/core-capture.json) 与 [`src-tauri/capabilities/capture-overlay.json`](../../ateng-solid-desktop/src-tauri/capabilities/capture-overlay.json) 为单一最小权限清单 **`src-tauri/capabilities/core-capture.json`**（保留 `core:default`、`core:window:allow-{hide,close,show,set-focus}`、`dialog:default`、`dialog:allow-save`，删除冗余 `capture-overlay.json`），消除对同一 `capture-overlay` 窗口的重复能力声明。

### 2.7 拆解跨扩展合并单测与 `check-ext-prune.mjs` 自适应升级
1. **单测按扩展 1:1 解耦**：将 `test/modules/ext-file-and-task-center.test.tsx` 拆分为独立的 **`test/modules/ext-file.test.tsx`**（归属 `file.desktop.extraPaths`）与 **`test/modules/ext-task-center.test.tsx`**（归属 `task-center.desktop.extraPaths`），各自保留覆盖右侧统一抽屉单开场景的完整断言；`test/modules/all-extensions-integration.test.tsx` 保留在上游全量仓覆盖 7 扩展总集成，并约定脱壳裁剪任一桌面扩展（即留存桌面扩展数 `< 7`）时由 `adapters/desktop.mjs` 自动删除该总测文件，杜绝 `tsconfig.json` 下死引用报错。
2. **`scripts/check-ext-prune.mjs` 自适应升级**：
   - 根据 `src/modules/` 下实际存在的 `ext-<kebab>` 目录动态推导出当前仓库实际留存的 `ACTIVE_EXTENSION_SPECS`（原厂 7 扩展全在时行为与原版 100% 等价）；
   - 仅校验 `ACTIVE_EXTENSION_SPECS` 对应的 5 处围栏、独立 `capabilities/ext-<kebab>.json` 与跨扩展零横向依赖；
   - 动态生成临时副本实剪矩阵：留存 `>= 1` 项扩展时始终验证 `pure-kernel (0 扩展)` 及当前留存集合内存在的典型单项组合（`file`/`task-center`/`workspace` 或首个留存扩展）；当仓库已物理裁剪为 0 扩展纯内核态时，自动跳过围栏/实剪段落并保留版本同步、四域坐标同步与禁用依赖黑名单校验。由此下游脱壳裁剪后 `.githooks/pre-commit` 与 CI 持续常绿。

---

## 3. 工作区运维与全栈脚本纳管（`scripts/workspace.sh` & `scripts/solid.sh`）

### 3.1 `scripts/workspace.sh` 补齐项
`Spec 13C` 已完成 `REPOS` 第 6 仓登记与 `check_toolchain()` 可选 `rustc`/`cargo` 巡检；本期补齐最后 1 处挂接：

| 位置 | 精确改动 |
| :--- | :--- |
| `get_repo_adapter_file()` | 追加 `ateng-solid-desktop) printf '%s\n' "scripts/customize/adapters/desktop.mjs" ;;`，正式将 `ateng-solid-desktop` 纳入 `sync-tools` / `check-tools` 六子仓单向分发与防漂移校验矩阵 |

### 3.2 `scripts/solid.sh` 59 参数编排重构（Bash 3.2 兼容 `KEY=VALUE`）
- **痛点与兼容性红线**：现行 `invoke_server_for_mode_with_flags` 接收 59 个位置参数并存在 8 处调用点（4 处传 4 参、4 处传满 59 参），继续追加桌面端扩展参数极易产生位置偏移 Bug；同时脚本须兼容 macOS 自带 Bash 3.2（禁用 `declare -A` 关联数组）。
- **重构契约**：
  - 函数签名收敛为：`invoke_server_for_mode_with_flags <target_mode> <subcmd> <captcha_val> <tenant_val> [KEY=VALUE ...]`；
  - 函数体开头将全部受管开关局部变量重置为空串，通过 `shift 4; for kv in "$@"; do case "$kv" in ... esac; done` 解析命名键值对（未识别键立即 `die` 报未知键名，杜绝静默拼写错误）；
  - 新增桌面协同与第五阶段扩展键名：
    - `ext_desktop=true|false`（`SOLID_EXT_DESKTOP_ENABLED` + `--ateng.solid.ext.desktop.enabled`）
    - `ext_workspace=true|false`（`SOLID_EXT_WORKSPACE_ENABLED` + `--ateng.solid.ext.workspace.enabled`）
    - `ext_sso_allowed_custom_schemes=<csv>`（`SOLID_EXT_SSO_SERVER_ALLOWED_CUSTOM_SCHEMES` + `--ateng.solid.ext.sso-server.allowed-custom-schemes`，Cloud 态同步注入 `gateway`/`auth`/`system` 三壳）
    - `cors_allowed_custom_schemes=<csv>`（`SOLID_CORS_ALLOWED_CUSTOM_SCHEMES`，单体透传 `--ateng.boot.web.cors.allowed-custom-schemes`，Cloud 网关透传 `--ateng.cloud.gateway.cors.allowed-custom-schemes`）
    - `ext_workflow_notice_enabled=true|false`（复核/显式开启 `ateng.solid.ext.workflow.notify.notice-enabled`）
  - 测后现场还原统一采用快照变量数组（`TEST_RESTORE_KV_FLAGS`）透传，彻底消灭 59 参重复手写调用点。

### 3.3 `scripts/solid.sh` 双态桌面目标 `desktop` 契约
新增独立混合函数族 `desktop_*`（位置紧接 `app_status` 之后），并同步在 [`scripts/customize/templates/runtime-and-deploy.mjs`](../../scripts/customize/templates/runtime-and-deploy.mjs) 的 `renderWorkspaceRuntimeSh` 中按 `id.keepDesktop` 1:1 对称生成与裁剪：

| 子命令 / 选项 | 精确行为契约与容错语义 |
| :--- | :--- |
| **目标与目录** | 目标归一化别名 `desktop \| tauri`，目录 `DESKTOP_DIR="$ROOT_DIR/ateng-solid-desktop"`，默认 Vite 端口 `28003` |
| **新增专属选项** | `--native` / `--tauri`（仅允许 `start desktop` / `restart desktop`）；`--bundle`（仅允许 `build desktop`）；`--frontend-only`（仅允许 `build desktop`，与 `--bundle` 互斥） |
| **`start desktop`** | **默认轻量化模式**：复用 PID/日志守护机制后台启动 Vite `28003`（支持 `--fg`、`--preview`、`--web-port`、`--web-args`、`--build`、`stop`/`restart`/`logs`，无 Rust 宿主机亦可浏览器预览）；<br>**原生窗口模式（`--native`）**：前置校验 `cargo`/`pnpm` 就绪、拒绝组合 `--fg`/`--preview`/`--web-port`、校验 `28003` 未被占用，前台直接执行 `pnpm tauri dev`（严禁 `nohup` 后台拉起原生 GUI 防孤儿窗口） |
| **`stop` / `restart` / `logs desktop`** | 完整纳管 Vite `28003` 后台进程（`$PID_DIR/desktop.pid` / `$LOG_DIR/desktop.log`）；`all` 目标保持既有低内存红线（`start all`/`build all` 不自动拉起 `desktop`；`stop all` 仅在 `desktop.pid` 存在时补停；`logs all` 仅在 `desktop.log` 存在时纳入聚合） |
| **`build desktop`** | **默认 8 步离线全量门禁**（与 `ateng-solid-desktop/AGENTS.md` 1:1 对齐）：`pnpm typecheck` ➔ `pnpm lint` ➔ `pnpm test` ➔ `pnpm build` ➔ `pnpm check:ext-prune` ➔ `cargo fmt --manifest-path src-tauri/Cargo.toml --all -- --check` ➔ `cargo clippy --manifest-path src-tauri/Cargo.toml --all-targets -- -D warnings` ➔ `cargo test --manifest-path src-tauri/Cargo.toml`；<br>传 **`--frontend-only`** 仅跑前 5 步；传 **`--bundle`** 在 8 步通过后追加 `pnpm tauri build`；缺 `cargo` 或 Windows 缺 MSVC `link.exe` 时明确报错并打印安装与 `--frontend-only` 指引 |
| **`check desktop` / `check all`** | 巡检 `package.json`、`src-tauri/Cargo.toml`、`src-tauri/tauri.conf.json`、`node >= 22`、`pnpm`、`node_modules`、`rustc`/`cargo`、端口 `28003` 与 `.env.local`；Windows 宿主额外探测 MSVC 链接器（`cl`/`link` 或 VS Build Tools `vswhere`），缺失时输出清晰中文补装指引；**`check all` 缺 `rustc`/`cargo` 或 Windows 缺 MSVC 仅输出 `WARN` 放行，`check desktop` 缺 `rustc`/`cargo` 硬拦截** |
| **`status desktop` / `status all`** | 同屏输出 Vite `28003` 监听状态（`[RUNNING]`/`[STOPPED]`/`[EXTERNAL]`）与 `[DESKTOP]` Rust 工具链就绪摘要及建议后端地址 `http://127.0.0.1:28100` |
| **`test desktop` 与 `--suite`** | `test desktop` 直接拒绝并打印子仓离线门禁与 `bash scripts/solid.sh test all --suite desktop` 协议验收入口；`--suite` 白名单扩展至 **30 档**（新增 `ext-desktop`、`ext-workspace`、`desktop`） |

---

## 4. 根仓 `e2e/` 30 档体系与零 GUI 桌面协议双态验收

### 4.1 30 档编排架构、双切片设计与标签隔离（`e2e/src/core/orchestration.ts`）

严守 [`ADR-0011`](../adr/0011-workspace-dual-driven-e2e-testing.md) 纯 Node 22 + Playwright 单引擎边界：**绝不引入 `tauri-driver`/`@wdio/tauri-service`，绝不启动桌面 GUI 窗口或 `28003`，零新增外部 Mock Server 进程**。

1. **`TestSuiteTier` 升至 30 档**：
   - 新增独立扩展档：`ext-desktop`（第 28 档，`tenant=true, captcha=false`）、`ext-workspace`（第 29 档，`tenant=true, captcha=false`）；
   - 新增聚合档：**`desktop`**（第 30 档，`tenant=true, captcha=false`，两切片顺序执行）。
2. **`all` 纯内核基线排除清单同步**：`buildAllCaptchaOffSteps` 的 `tenantOffInvert` 与 `tenantOnInvert` 追加 `@ext-desktop|@ext-workspace|@desktop-core|@desktop-collab`，确保默认 `--suite all` 持续 100% 隔离全部扩展与桌面用例。
3. **两切片 `--suite desktop` 与后端开关矩阵**：

| 切片 / 独立档 | Playwright Grep 标签 | 后端启用扩展与关键配置 | 覆盖核心套件文件 |
| :--- | :---: | :--- | :--- |
| **`--suite ext-desktop`** | `@ext-desktop` | `ext_desktop=true`（`tenant=true, captcha=false`） | `e2e/tests/e2e/ext-desktop.spec.ts` |
| **`--suite ext-workspace`** | `@ext-workspace` | `ext_workspace=true`（`tenant=true, captcha=false`） | `e2e/tests/e2e/ext-workspace.spec.ts` |
| **`--suite desktop` · Slice 1** | `@desktop-core` | `ext_desktop=true`、`ext_workspace=true`、`ext_auth_mfa=true`（`OPT_IN`） | `desktop-core-session.spec.ts`（`@desktop-core`）<br>`ext-desktop.spec.ts`（`@ext-desktop @desktop-core`）<br>`ext-workspace.spec.ts`（`@ext-workspace @desktop-core`） |
| **`--suite desktop` · Slice 2** | `@desktop-collab` | `ext_workspace=true`、`ext_file=true`、`ext_document=true`、`ext_notice=true`（`realtime=true`）、`ext_task_center=true`、`ext_workflow=true`（`notice_enabled=true`）、`ext_sso_server=true`、`ext_sso_allowed_custom_schemes=solid-desktop,tauri`、`cors_allowed_custom_schemes=solid-desktop,tauri` | `desktop-collab.spec.ts`（`@desktop-collab`）<br>`ext-file-desktop.spec.ts`（`@ext-file @desktop-collab`）<br>`ext-document-desktop.spec.ts`（`@ext-document @desktop-collab`）<br>`ext-notice-desktop.spec.ts`（`@ext-notice @desktop-collab`）<br>`ext-workflow-desktop.spec.ts`（`@ext-workflow @desktop-collab`） |

> **关键解耦与 Fail-Closed 双态设计**：
> - **保留 `--suite ext-sso-server` 默认 Fail-Closed 基线**：独立跑 `--suite ext-sso-server` 时不开启 `SOLID_EXT_SSO_SERVER_ALLOWED_CUSTOM_SCHEMES`，继续守卫默认拒止自定义 Scheme；Slice 2（`@desktop-collab`）显式开启 `solid-desktop,tauri` 验证 Opt-in 放行、`B97`/`C27` 动态 CORS 与单端登出末会话防误杀 SSO，实现正反双态兼顾。
> - **4 项单扩展内聚增量双标签复用**：`ext-{file,document,notice,workflow}-desktop.spec.ts` 同时标注 `@ext-<id>` 与 `@desktop-collab`，使单独回归既有 `--suite ext-{file,document,notice,workflow}` 时亦同步覆盖 `Spec 13A` 新增能力；其中 `ext-document-desktop.spec.ts` 直接通过 HTML 模板套打或上传极简合法 PDF 生成记录，**零依赖 Gotenberg Mock**。
> - **防误触登录/网关限流守则**：套件内测试用户登录尽量复用已签发令牌，外链提取码 5 次防爆破锁定（`110014`）使用独立 `shareCode` 隔离，单 IP 速率严格低于 `30 req/60s` 阈值；匿名防伪时间戳使用 `api.getServerClockMs()` 对齐防跨容器时钟偏移触发 `129012`。

### 4.2 `ext=off` 纯内核防回归增量（`smoke.spec.ts` & `cloud-parity.spec.ts`）
在 `e2e/src/core/` 新增 `ext-desktop-rules.ts` / `ext-workspace-rules.ts` 与通用 `ext=off` 断言助手，在 `smoke.spec.ts` 与 `cloud-parity.spec.ts` 补齐全部第五阶段新增端点的未开启态拒止验证：
- **匿名公开端点（单体 `404` / Cloud 网关 `404` 或路由拒止，且匿名不可得 `200`/`204`）**：
  - `GET /public/ext/desktop/updates/stable/windows/x86_64/1.0.0`
  - `POST /public/ext/desktop/devices/wipe-check`
  - `GET /public/ext/file/share/dummy1234567`
- **认证管理端点（单体 `404` / Cloud 缺 `satoken-admin` 返回 `401`、带有效令牌返回 `404`）**：
  - `GET /admin/ext/desktop/releases/page`、`GET /admin/ext/desktop/devices/my`
  - `POST /admin/ext/workspace/sync/pull`、`GET /admin/ext/workspace/directory/depts`、`GET /admin/ext/workspace/search?keyword=test`
  - `GET /admin/ext/notice/inbox/sync`、`GET /admin/ext/workflow/phrases`
- **双轨管理端页面拒止**：直访 `/ext/desktop/releases` 与 `/ext/desktop/devices` 均落 `404` 守卫；`/admin/auth/info` 的 `enabledExtensions` 不含 `desktop`/`workspace`。

### 4.3 `e2e/` 核心套件验收清单（单体 + Cloud 双态 + 双轨管理端 1:1）

1. **`desktop-core-session.spec.ts`（`@desktop-core`）**：
   - 补齐 `api-client.ts` `OnlineSessionItem.deviceId` 类型定义；
   - 请求头 Fail-Closed：`X-Client-Device=DESKTOP` 缺 `X-Device-Id` 或非法字符返回 `400`；非法 `X-Client-Device=FOO` 返回 `400`；
   - 多设备独立长会话与双管理端观测：同一测试员工同时持 `WEB`（`24h`）与 `DESKTOP`（`7d` + 合法 `X-Device-Id`）令牌并发在线互不互踢，断言 `DESKTOP` `expireIn` 显著长于 `WEB`；在双轨管理端 `/system/online` 按 `loginDevice=DESKTOP` 筛选可见目标设备与 `deviceId`；
   - 员工个人会话自管：`GET /admin/auth/profile/sessions` 当前会话置顶且返回 `loginDevice`/`deviceId`；`DELETE .../sessions/{currentSessionId}` 拦截自踢返 **`101007`**；下线另一端会话后仅目标端 `401` + Redis 踢人标记，另一端正常可用；越权下线他人会话返 `403`；
   - MFA 二阶段设备防篡改封存：开启 `OPT_IN` 个人 TOTP（复用既有纯 Node RFC 6238 算法）走 `DESKTOP` 一阶段登录封存 `deviceId`，验证二阶段留空头自动恢复 `DESKTOP` 会话、篡改不同 `X-Device-Id` 拦截返回 `400`；
   - Cloud 零信任直连防护：Cloud 态带 `satoken-admin` 绕过网关直击 `cloud-auth:28101` `GET /admin/auth/profile/sessions` 缺 `SA-SAME-TOKEN` 返 `403`。

2. **`ext-desktop.spec.ts`（`@ext-desktop @desktop-core`）**：
   - 双轨管理端 `68100 桌面版本发布`（`/ext/desktop/releases`）CRUD + 发布/草稿流转 + `platform_only` 隔离（非平台租户访问返 **`129013`**，非 HTTPS 下载地址返 **`129005`**，已发布禁直接删除返 **`129004`**）；
   - Tauri 原生更新契约（`fetchRaw`）：`GET /public/ext/desktop/updates/stable/windows/x86_64/0.1.0` 返回 HTTP `200` **裸 JSON**（绝不包 `Result<T>`，含 `version`/`notes`/`pub_date` RFC3339/`url`/`signature`），最新版本返回 HTTP **`204`** 无正文；`GET .../policy` 断言 `UP_TO_DATE` / `OPTIONAL` / `FORCE`（`current < minSupportedVersion`）；
   - 终端台账、`deviceSecret` 一次性下发与防伪远程擦除闭环：
     - 首次 `POST /admin/ext/desktop/devices/heartbeat` 建档并返回一次性 32B `deviceSecret`（二次心跳恒为 `null`；只读 DB 校验 `ext_desktop_device.device_secret_enc` 密文落库）；
     - 双轨管理端 `68200 桌面终端信任与擦除`（`/ext/desktop/devices`）点击「吊销」（`ACTIVE ➔ REVOKED`，强退会话 + 心跳返 **`129009`**）与「恢复信任」（`REVOKED ➔ ACTIVE`，清空旧密钥并促使下次心跳轮换新 `deviceSecret`，旧密钥签名返 **`129012`**）；
     - 双轨管理端触发「远程擦除」（`WIPE_PENDING`，立即强退目标 `deviceId` 会话，校验不可自擦当前设备 **`129008`**）；随后离职软删该测试员工（或停用测试租户）验证穿透擦除——使用 Node `crypto.createHmac('sha256', deviceSecret)` 计算规范 5 行原文标准 Base64 签名调用匿名 `POST /public/ext/desktop/devices/wipe-check` 命中 **`129010`**，验证 `WIPE_CHECK` 签名不可跨端点重放到 `wipe-ack`（`129012`）且相同 `nonce` 重放拒止（`129012`），最后以 `WIPE_ACK` 动作前缀回执 `POST /public/ext/desktop/devices/wipe-ack` 原子推进至 `WIPED` 并在管理端详情抽屉观测 `wiped_at`；
   - Cloud 零信任直连防护：直击 `cloud-system:28102` 匿名 `/public/ext/desktop/**` 与认证 `/admin/ext/desktop/**` 缺 `SA-SAME-TOKEN` 全部返 `403`。

3. **`ext-workspace.spec.ts`（`@ext-workspace @desktop-core`）**：
   - 3+1 表只读 DB 核验（`ext_ws_{note,todo,snippet,sync_cursor}`）与零管理菜单守卫；
   - `sync/push` + `sync/pull` 完整协议仲裁：
     - 同一员工双客户端模拟：便签（`NOTE`）基于过期 `baseVersion` 推送被拒返 **`CONFLICT`** + 远端最新 `serverRecord`（防静默覆盖）；待办（`TODO`）与片段（`SNIPPET`）删除生成墓碑后，旧时间或新时间的滞后 `UPSERT` 一律返 **`STALE_IGNORED`** + `serverDeleted=true`（墓碑优先防复活）；`sync/pull` 按单调无间隙 `syncSeq` 增量拉回活跃记录与删除墓碑；
   - 脱敏同事通讯录（`/directory/{depts,colleagues/page,colleagues/{userId}}`）：断言手机号/邮箱强脱敏零明文 PII，查不存在/跨租户同事返 **`130007`**；
   - 离职物理清理：删除临时测试员工后，只读 DB 断言其 4 张工作空间表记录全部物理清空；
   - `COLLEAGUE` + `WORKSPACE` 2 源检索基础断言 + Cloud 零信任直击 `cloud-system:28102` `/admin/ext/workspace/**` 返 `403`。

4. **`desktop-collab.spec.ts`（`@desktop-collab`）与 4 份双标签单扩展增量套件**：
   - **`desktop-collab.spec.ts`（`@desktop-collab`）**：
     1. **6 源虚拟线程并发聚合检索**：构造可命中记录后调用 `GET /admin/ext/workspace/search`，断言 `COLLEAGUE` / `NOTICE` / `WORKFLOW` / `FILE` / `DOCUMENT` / `WORKSPACE` 六类命中与权限隔离（无工作流/文档权限普通员工仅见合法子集且无报错）；
     2. **`ext-task-center ➔ ext-notice` 终态通知桥接**：发起用户异步导出任务至 `SUCCESS`，轮询断言操作人收件箱收到 `publishUserName="SYSTEM"`、`bizUrl="/ext/task-center?taskId=..."` 的定向站内信（取消任务不发噪音）；
     3. **`ext-sso-server` 自定义 Scheme + `B97`/`C27` 动态 CORS + 单端登出末会话防误杀 SSO**：创建 `PUBLIC` + `PKCE S256` 客户端注册 `redirectUri=solid-desktop://auth/callback` 与 `allowedOrigin=tauri://localhost`（同步验证 `CONFIDENTIAL` 注册自定义 Scheme 返 `122003`、未白名单/危险 Scheme 返 `122004`）；完成授权换票并断言 `OPTIONS`/`POST /oauth2/token` 带 `Origin: tauri://localhost` 命中动态 CORS 放行（非法 Origin `javascript://evil` 拒止）；双端（`WEB` + `DESKTOP`）同时在线时仅登出 `DESKTOP`，断言 SSO Refresh Token **未被误杀**，再登出最后一个 `WEB` 会话后 SSO 令牌家族被级联吊销。
   - **`ext-file-desktop.spec.ts`（`@ext-file @desktop-collab`）**：个人空间 `/admin/ext/file/my/**` 上传、断点续传查询 `/upload/session/{token}`（续签不延 TTL）、同作用域 SHA-256 秒传（`instantUploaded=true` 且独立 `objectKey`）与跨人防 Hash-Oracle 隔离；双管理端 `/ext/file`「外链分享」Tab 列表脱敏（`extractCode=null`）+ 撤销 + 公开两步匿名提取 `/public/ext/file/share/{code}` & `/access`（含提取码错 `110013`、独立短码 5 次错锁 `110014`、限次扣减 `110012`、撤销 `110011` 与 Cloud 直连 `403`）。
   - **`ext-document-desktop.spec.ts`（`@ext-document @desktop-collab`）**：双轨管理端模板抽屉「打印预设」配置（`A4`/`maxPrintCount=2`）与非法参数 **`124023`**；无 Gotenberg 依赖生成 PDF 记录后连续调 `POST /admin/ext/document/records/{id}/print-audit`，验证第 1 次 `alreadyPrintedBefore=false, printCount=1`、第 2 次 `alreadyPrintedBefore=true, printCount=2`、第 3 次触发原子硬限 **`124024`** 并在双管理端记录详情抽屉回显 `printCount`/`lastPrintedAt`。
   - **`ext-notice-desktop.spec.ts`（`@ext-notice @desktop-collab`）**：`/admin/ext/notice/inbox/sync` 元组游标分页与非法参数 **`111010`**；`/admin/ext/notice/preferences` 读写跨午夜免打扰时段、静默类型与非法配置 **`111011`**。
   - **`ext-workflow-desktop.spec.ts`（`@ext-workflow @desktop-collab`）**：`POST /admin/ext/workflow/tasks/batch-approve` 混合合法任务与含必填字段任务验证独立事务部分成功（`120026` 不回滚同批其他任务）及超 20 条上限 **`120027`**；`/admin/ext/workflow/phrases` 内置 + 自定义常用语 CRUD、越权 **`120028`** 与超 20 条上限 **`120029`**。

---

## 5. 脚手架脱壳引擎 `SCHEMA_VERSION = '1.5'` 与 `adapters/desktop.mjs` 规格

### 5.1 Schema `1.5` 契约、前置探测顺位与旧清单兼容

涉及 [`scripts/customize/schema.mjs`](../../scripts/customize/schema.mjs)、[`scripts/customize/derive.mjs`](../../scripts/customize/derive.mjs) 与 [`scripts/customize/index.mjs`](../../scripts/customize/index.mjs)：

1. **版本与五端非全空校验**：
   - `SCHEMA_VERSION = '1.5'`，`SUPPORTED_SCHEMA_VERSIONS = ['1.0', '1.1', '1.2', '1.3', '1.4', '1.5']`；
   - 新增 `VALID_DESKTOP_VARIANTS = ['desktop', 'none']`；五端（`serverMode`/`adminWebVariant`/`mpVariant`/`appVariant`/`desktopVariant`）不可全为 `'none'`；
   - 单仓互斥强校：既有 5 种单仓禁止 `desktopVariant === 'desktop'`；新增 `single-desktop` 上下文强制其余四端均为 `'none'` 且 `desktopVariant === 'desktop'`，**允许 `--extensions none`（纯内核常驻态）或任意桌面扩展子集**。
2. **`single-desktop` 前置正交探测顺位（`index.mjs#detectWorkspaceContext`）**：
   - `1. workspace`（新增 `desktopDir` / `hasDesktop`）➔ `2. single-server` ➔ `3. single-app` ➔ **`4. single-desktop`（判定 `src-tauri/tauri.conf.json` + `src-tauri/Cargo.toml` + `package.json`，强制排在 `single-admin-web` 之前）** ➔ `5. single-mp` ➔ `6. single-admin-web` ➔ `7. single-admin-web-vben`。
3. **旧清单（`1.0 ~ 1.4`）向后兼容收敛规则**（零击穿既有 `REAL-EXT-1 ~ 47`）：
   - 桌面端面向内部员工（`sys_user`），与 `member`/`mall` 扩展完全无关且零必选扩展强依赖；
   - 显式传入 `desktopVariant`（CLI `--desktop` / `--desktop-variant` 或 JSON 字段）：严格按显式值执行；
   - 未显式传入且消费 `schemaVersion <= '1.4'` 的历史清单：若工作区存在 `ateng-solid-desktop/`，自动收敛为 **`'none'`**（物理移除）并记录告警 **`DESKTOP_PRUNED_FOR_LEGACY_SCHEMA`**；
   - 未显式传入且未声明旧版本或声明 `'1.5'`：目录存在时默认保留 **`'desktop'`**（防非交互误删）；交互向导、`--init-config` 与 `project-customize` Skill 必问且默认推荐 **`'none'`**。

### 5.2 桌面端四域身份标识派生与硬校验

| 字段层级 | 键名 | CLI 参数 | 平台格式硬校验与 `full` 默认派生（以 `acme-erp` / `com.acme.erp` 为例） | `brand` 模式行为 |
| :--- | :--- | :--- | :--- | :--- |
| 顶层 | `desktopVariant` | `--desktop` / `--desktop-variant` | `'desktop' \| 'none'`（交互与 `--init-config` 默认 `'none'`） | 同左 |
| `overrides` | `desktopRepoName` | `--desktop-repo-name` | `SLUG_REGEX`（3~32 位小写 `kebab-case`）；默认 `<artifactPrefix>-desktop`（`acme-erp-desktop`） | 保持 `ateng-solid-desktop` |
| `overrides` | `desktopProductName` | `--desktop-title` | 1~64 非空字符，禁文件名非法字符 `<>:"/\|?*`；默认 `${brandShortName} 桌面端`（`Acme ERP 桌面端`） | 改写展示名称 |
| `overrides` | `desktopIdentifier` | `--desktop-id` | Reverse-DNS 2~5 段（每段 `^[a-z](?:[a-z0-9-]*[a-z0-9])?$`），**严禁 `_`**，禁 `com.tauri.*`/`com.example.*`/`io.github.atengk.*`；存在 `javaPackage` 时去 `_` 并在末段非 `desktop` 且 `<5` 段时追加 `.desktop`（`com.acme.erp.desktop`）；**无 `javaPackage`（`serverMode=none` 或 `single-desktop`）时强校必填 `--desktop-id`** | 保持 `io.github.atengk.solid.desktop` |
| `overrides` | `desktopRustLib` | `--desktop-rust-lib` | 严格 `snake_case`（`^[a-z][a-z0-9_]{1,63}$`），禁 `-` 与全部 Rust 保留关键字；默认 `${slugToSnake(desktopRepoName)}_lib`（`acme_erp_desktop_lib`） | 保持 `ateng_solid_desktop_lib` |
| `overrides` | `desktopUrlScheme` | `--desktop-scheme` | RFC 3986 单连字符 `^[a-z][a-z0-9-]{1,30}[a-z0-9]$`，禁 `--`、禁 `ateng-solid`/`solid-desktop`/`atengsolid` 及 23 项高危黑名单；默认 `${projectSlug}-desktop`（超 32 位截断并去尾 `-`） | 保持 `solid-desktop` |
| `overrides` | `desktopUpdaterPubkey` | `--desktop-updater-pubkey` | 可选 Ed25519 公钥文本（严禁接收私钥）；`full` 未传时清洗 `tauri.conf.json` `plugins.updater.pubkey` 为 `""`；**不设静态 `desktopUpdaterEndpoint` 参数**（端点由客户端按激活连接配置动态拼接） | 仅显式传入时更新 |
| 派生 | `desktopStoragePrefix` | — | `${storagePrefix}-desktop`（`acme-erp-desktop`） | 保持 `solid-desktop` |

### 5.3 `extensions-manifest.mjs` 7 项 `desktop` 裁剪域与关联漂移收口

1. **新增 `desktop` 目标域**：扩展 `ExtensionSpec`、`normalizeExtensionsManifest`、`collectExtensionExclusionPaths` 与 `pruneFrontendExtensionAssets`（支持 `'desktop'` 目标，其中 `rustMarkerBlocks` 复用 `stripJsMarkerBlocks` 剥离 `// === EXT:<ID>:START/END ===`，`tomlMarkerBlocks` 复用 `stripYamlMarkerBlocks` 剥离 `# === EXT:<ID>:START/END ===`）：

| 扩展 ID | 围栏标记 | `moduleDirs` | `extraPaths`（含独立 Capability 与单测） | 围栏载体文件（js + rust + toml） | `packageDependencies`（仅独占依赖） |
| :--- | :---: | :--- | :--- | :--- | :--- |
| **`desktop`** | `DESKTOP` | `src/modules/ext-desktop` | `src/bridge/ext-desktop.ts`、`src-tauri/src/modules/ext_desktop.rs`、`src-tauri/capabilities/ext-desktop.json`、`test/modules/ext-desktop.test.tsx` | `extension-wiring.ts`、`src/bridge/index.ts`、`modules/mod.rs`、`lib.rs`、`Cargo.toml` | `[]` |
| **`workspace`** | `WORKSPACE` | `src/modules/ext-workspace` | `src/bridge/ext-workspace.ts`、`src-tauri/src/modules/ext_workspace.rs`、`src-tauri/capabilities/ext-workspace.json`、`test/modules/ext-workspace.test.tsx` | 同上 5 处 | `@atlaskit/pragmatic-drag-and-drop`、`@tiptap/extension-link`、`@tiptap/extension-task-item`、`@tiptap/extension-task-list`、`@tiptap/react`、`@tiptap/starter-kit` |
| **`notice`** | `NOTICE` | `src/modules/ext-notice` | `src/bridge/ext-notice.ts`、`src-tauri/src/modules/ext_notice.rs`、`src-tauri/capabilities/ext-notice.json`、`test/modules/ext-notice.test.tsx` | 同上 5 处 | `[]` |
| **`workflow`** | `WORKFLOW` | `src/modules/ext-workflow` | `src/bridge/ext-workflow.ts`、`src-tauri/src/modules/ext_workflow.rs`、`src-tauri/capabilities/ext-workflow.json`、`test/modules/ext-workflow.test.tsx` | 同上 5 处 | `[]` |
| **`file`** | `FILE` | `src/modules/ext-file` | `src/bridge/ext-file.ts`、`src-tauri/src/modules/ext_file.rs`、`src-tauri/capabilities/ext-file.json`、`test/modules/ext-file.test.tsx` | 同上 5 处 | `[]` |
| **`document`** | `DOCUMENT` | `src/modules/ext-document` | `src/bridge/ext-document.ts`、`src-tauri/src/modules/ext_document.rs`、`src-tauri/capabilities/ext-document.json`、`test/modules/ext-document.test.tsx` | 同上 5 处 | `pdfjs-dist` |
| **`task-center`** | `TASK_CENTER` | `src/modules/ext-task-center` | `src/bridge/ext-task-center.ts`、`src-tauri/src/modules/ext_task_center.rs`、`src-tauri/capabilities/ext-task-center.json`、`test/modules/ext-task-center.test.tsx` | 同上 5 处 | `[]` |

2. **顺手补齐 2 项关联漂移**：
   - **Compose / `.env.example` / `runtime-and-deploy.mjs` / `manifest.compose.envVars` 透传**：补齐 `Spec 13A` 新增的 3 组变量——核心 `SOLID_CORS_ALLOWED_CUSTOM_SCHEMES`、`sso-server` 的 `SOLID_EXT_SSO_SERVER_ALLOWED_CUSTOM_SCHEMES`、`file` 的 `SOLID_EXT_FILE_SHARE_GW_REPLENISH` 与 `SOLID_EXT_FILE_SHARE_GW_BURST`；
   - **7 项关联扩展 `e2e.extraPaths` 全量对齐**：为 `desktop`、`workspace` 登记全部新建桌面 E2E 文件，为 `file`/`document`/`notice`/`workflow` 补齐 `ext-*-desktop.spec.ts` 以及 `file`/`notice` 缺失的历史 E2E 文件清单，确保 `--keep-e2e` 裁剪任意一项时零无效文件残留。

### 5.4 `scripts/customize/adapters/desktop.mjs` 脱壳与裁剪流程

1. **步骤 0（`full` 扩展物理裁剪与双锁文件策略）**：
   - 调用 `pruneFrontendExtensionAssets(desktopDir, prunedSpecs, 'desktop', ops)` 剥离未选扩展的目录、文件、Capability、5 处围栏与独占 npm 依赖；
   - 若 7 项桌面扩展未全量留存，物理删除 `test/modules/all-extensions-integration.test.tsx`；
   - **双锁文件策略**：`full` 模式删除过期 `src-tauri/Cargo.lock`（`brand` 保留）；仅当 `full` 模式因裁剪 `workspace` 或 `document` 实际修改了 `package.json` 依赖时才删除过期 `pnpm-lock.yaml`（并在 `nextSteps` 引导 `pnpm install` 重建），未变更依赖或 `brand` 模式原样保留 `pnpm-lock.yaml`。
2. **步骤 1（Tauri 宿主配置与 Rust 工程四域联动改写）**：
   - `src-tauri/tauri.conf.json`：结构化改写 `productName`、`identifier`、`mainBinaryName`（`full` 改 `desktopRepoName`）、3 个窗口 `title`、`plugins['deep-link'].desktop.schemes`（`full` 改 `[desktopUrlScheme]`）、`plugins.updater.pubkey`（`full` 写入覆写值或清洗为 `""`）；**严格保护 `build.devUrl: "http://localhost:28003"`、`build.frontendDist` 与 `csp`**；
   - `src-tauri/Cargo.toml`：`full` 改 `[package]` `name`/`description`/`repository`（`authors` 随 `--replace-author`）及 `[lib] name = "<desktopRustLib>"`；
   - `src-tauri/src/main.rs`：`full` 将 `ateng_solid_desktop_lib::run()` 替换为 `<desktopRustLib>::run()`；
   - `src-tauri/src/core/brand.rs`：同步改写 `APP_SHORT_NAME`、`APP_DISPLAY_NAME`、`APP_IDENTIFIER`、`APP_STORAGE_PREFIX`、`APP_USER_AGENT_PRODUCT`、`PREFERENCES_STORE_FILE`、`URL_SCHEME`、`TRAY_ICON_ID`（保持 `EVENT_* = "solid://..."` 16 项不变）；
   - `src-tauri/src/**/*.rs`：替换 `SOLID_` 环境变量前缀（如 `SOLID_DESKTOP_DEV_MEMORY_KEYRING`、`SOLID_DESKTOP_UPDATER_PUBKEY`）与可选作者署名。
3. **步骤 2（前端品牌单源、主色围栏与单源 Logo/图标槽位）**：
   - `src/core/config/brand.ts`：同步改写 `shortName`、`appTitle`、`identifier`、`storagePrefix`、`urlScheme`、`primaryColorLight`/`primaryColorDark`；传入 `--logo` 时拷贝至 `src/assets/brand/logo.<ext>`（同时拷贝一份至 `src-tauri/icons/source-logo.<ext>`，在 `nextSteps` 引导执行 `pnpm tauri icon src-tauri/icons/source-logo.<ext>`）、以静态 ES `import customBrandLogo from '@/assets/brand/logo.<ext>'` 注入 `customLogoSrc` 并设 `markMode: 'custom'`；未传 `--logo` 自动切 `markMode: 'monogram'`；
   - `src/styles/tokens.css`：通过 `BRAND_PRIMARY_TOKENS_START/END` 围栏按 `id.palette` 重写双态 6 枚主色（保持 `--solid-desktop-*` 变量名不动）；
   - `package.json`、`.env.example`/`.env.development`/`.env.production`、`scripts/release.sh`、`.cliff.toml`、`.github/workflows/{ci,build-native}.yml`：同步改写包名、描述、标题、仓库坐标与 `SOLID_*` 前缀；**严格保护 `.env.local`、`src-tauri/tauri.local.conf.json` 与 `LICENSE`**。
4. **步骤 3（下游 AI 上下文与治理文档双态切换）**：
   - 在 [`scripts/customize/templates/downstream-docs.mjs`](../../scripts/customize/templates/downstream-docs.mjs) 新增 `renderDesktopAgentsMd(id)` 与下游 `README.md` / `CONTEXT.md` / `llms.txt` / `docs/agents/{extension-guide,issue-tracker}.md` 渲染（支持 `--keep-upstream-docs`），彻底摘除上游仓坐标与 `-R atengk/ateng-solid` 指向。

### 5.5 `guards.mjs` 6 项修补、`fs-ops.mjs`、`root.mjs`、模板与 `--verify` 双段门禁

1. **[`guards.mjs`](../../scripts/customize/guards.mjs) 6 项必补修补**：
   - 新增 `DESKTOP_ANCHORS = ['react', '@base-ui/react', '@tauri-apps/api', 'tauri-build', 'tauri =']` 接入 `ALL_FOUNDATION_ANCHORS` 与 `captureFoundationSnapshot({ desktopDir, keepDesktop })`；
   - `CODE_AND_BUILD_EXTS` 补齐 `.tsx`、`.jsx`、`.rs`、`.toml`；
   - `stripExtensionAnchors` 将 `.rs` 并入 `stripJsMarkerBlocks`、`.toml` 并入 `stripYamlMarkerBlocks`；
   - `TEXT_SCAN_EXTS` 补齐 `.tsx`、`.jsx`、`.rs`、`.nsi`、`.wxs`、`.desktop`；`shouldScanTextFile` 与 `countAnchorsInDir` 忽略 `Cargo.lock`、`tauri.local.conf.json`、`/src-tauri/gen/` 与 `*.key`/`*.pem`/`*.p12`/`*.pfx`/`*.cer`/`*.mobileprovision`；
   - `checkPrereleaseFoundation` 补扫 `desktopDir/package.json`（`file:.yalc`/`file:../`/`link:`/`.tgz`）与 `desktopDir/src-tauri/Cargo.toml` 未注释行中的 `path = "../"`；
   - `scanResiduals` `fullChecks` 追加 `/ateng_solid_desktop(?:_lib)?\b/g`、`/(?<![-a-zA-Z0-9_])solid[-_]desktop(?![a-zA-Z0-9_])/g`、`/\batengsoliddesktop\b/g`（**精确放行 `solid://` 内部事件前缀与 `--solid-desktop-*` CSS 变量前缀**）。
2. **`fs-ops.mjs`、`adapters/root.mjs` 与模板联动**：
   - `fs-ops.mjs#cleanupCustomizerTools` 补 `desktopFinalDir`；
   - `adapters/root.mjs` 补 `!id.keepDesktop` 物理删仓、`REPOS`/`get_repo_adapter_file`（保序且不误改 `check_toolchain`）、`.gitignore`（Polyrepo 改名/删除、Monorepo 追加 `src-tauri/target/`、`src-tauri/gen/`、`tauri.local.conf.json`）、Monorepo 嵌套 `.git`/`.github`/`.githooks`/重复规约清理与目录重命名；**根仓 `deploy/compose/` 仅在“后端 + 至少一套 PC 管理端”同时保留时留存**；
   - `renderWorkspaceRuntimeSh` 按 `id.keepDesktop` 对称生成或裁净 `desktop_*` 与 30 档 `--suite` 帮助；
   - `renderMonorepoCiYaml` 在 `keepDesktop` 时生成 `desktop_changed` 与 `ubuntu-22.04` `desktop-ci`（装 WebKit2GTK 系统库 + 前端 5 步含 `check:ext-prune` + Rust `fmt`/`clippy`/`test`，默认不塞高成本 `windows-latest`/`macos-latest`）；
   - `renderMonorepoWorkspaceSh` 补可选 `rustc`/`cargo` 巡检。
3. **`--verify` 双段门禁与报告结构（`index.mjs`）**：
   - `report.stackProfile` 新增 `desktopVariant`，`report.derivedIdentity` 新增 `desktopRepoName`/`desktopProductName`/`desktopIdentifier`/`desktopRustLib`/`desktopUrlScheme`/`desktopStoragePrefix`，`report.verifyReport` 新增 **`desktopPassed`** 与 **`desktopRustPassed`**；
   - **前端校验段（全模式硬执行）**：在 `finalDesktopDir` 执行 `pnpm run typecheck && pnpm run lint && pnpm run test && pnpm run build && pnpm run check:ext-prune`（若因裁依赖删除了 `pnpm-lock.yaml` 则按需跳过未重装或仅在 `node_modules` 存在时执行）；
   - **Rust 校验段（按执行上下文分层处理）**：
     - 检测到 `cargo`：执行 `cargo fmt --manifest-path src-tauri/Cargo.toml --all -- --check`、`cargo clippy --manifest-path src-tauri/Cargo.toml --all-targets -- -D warnings`、`cargo test --manifest-path src-tauri/Cargo.toml`（因 `full` 已删过期 `Cargo.lock`，首跑不加 `--locked`；Windows 缺 MSVC `link.exe` 导致链接失败时报错并输出 Visual Studio C++ Build Tools 指引，绝不静默假绿）；
     - 宿主未安装 `cargo`：全栈 `workspace` 模式记录告警 **`VERIFY_DESKTOP_RUST_SKIPPED_NO_CARGO`**、`desktopRustPassed: null`（前端段通过时 `desktopPassed: true`）；`single-desktop` 单仓模式硬失败拦截（`desktopPassed: false`、`desktopRustPassed: false`）。

### 5.6 真实副本回归修复与新增 `REAL-EXT-48 ~ 50`

1. **先修拷贝过滤并恢复 `REAL-EXT-1 ~ 47` 全绿**：更新 `copyRealWorkspaceWithoutHeavyDirs` 与 `copyRealSingleRepoWithoutHeavyDirs` 跳过 `src-tauri/gen`、`tauri.local.conf.json`、`*.key`/`*.pem`/`*.p12`/`*.pfx`；随着 `desktop` 纳入 `root.mjs` 与旧清单 `<= 1.4` 隐式收敛生效，恢复既有 `REAL-EXT-1 ~ 47` 在含 `ateng-solid-desktop/` 真实工作区下的 100% 全绿。
2. **新增 3 组桌面真实副本回归（`REAL-EXT-48 ~ 50`）**：
   - **`REAL-EXT-48`（全工作区 `v1.5` 五态矩阵）**：`--dry-run --json` 核验 `schemaVersion: '1.5'` 与零写入；`polyrepo` 全端含 `--desktop desktop` + 自定义 `--primary-color` 断言四域标识一致、`tokens.css` 换色、`Cargo.lock` 清理、Updater 公钥清洗与 0 残留；旧 `v1.4` 清单触发 `DESKTOP_PRUNED_FOR_LEGACY_SCHEMA` 安全收敛；`monorepo` 生成 `desktop-ci`（`ubuntu-22.04`）与 `.gitignore` 规则；`brand` 模式保留原标识、`Cargo.lock` 与 `pnpm-lock.yaml`。
   - **`REAL-EXT-49`（`single-desktop` 独立单仓与自适应校验回归）**：精准识别为 `single-desktop`（非 `single-admin-web`）；覆盖 `--logo` 切 `custom`（含 `src-tauri/icons/source-logo.*`）与无图降级 `monogram`；单裁扩展（如仅留 `file` 或 `--extensions none` 纯内核）验证前端目录、Rust 模块、`Cargo.toml`/`lib.rs`/`extension-wiring.ts`/`bridge/index.ts` 围栏、独立 `capabilities/ext-*.json`、独占 npm 依赖及 `all-extensions-integration.test.tsx` 均零残留净除；实跑前端四合一 + `check:ext-prune`，在检测到 `cargo` 且未设 `SOLID_SKIP_RUST_VERIFY=1` 时自动实跑 `cargo fmt --check`（Linux/macOS 或具 MSVC 的 Windows 全跑 `cargo check`/`cargo test`，Windows 缺 MSVC `link.exe` 时自动降级并打印明确跳过原因不阻断 `node --test`）。
   - **`REAL-EXT-50`（桌面强校验与守卫专项）**：`single-desktop` 缺 `--desktop-id` 硬拦截；拦截 `com.example.*`/`com.tauri.*`/`io.github.atengk.*`/带 `_` 的 `desktopIdentifier`、带 `-` 或 Rust 关键字的 `desktopRustLib`、含 `ateng-solid`/`solid-desktop`/黑名单的 `desktopUrlScheme`；注入 `src-tauri/Cargo.toml` 未注释 `path = "../local-crate"` 触发退出码 `3` 拦截及 `--allow-prerelease` 放行；验证 `copyRealWorkspaceWithoutHeavyDirs` 过滤规则。

---

## 6. 4 条测试接缝与全量验收矩阵

| 测试接缝 | 层级与职责 | 核心覆盖范围 | 标准验收命令 |
| :--- | :---: | :--- | :--- |
| **1. 根仓黑盒 E2E（30 档 · 零 GUI · 零外部 Mock）** | 最高层 · 全栈双态 | 30 档编排单测、`ext=off` 增量守卫（`smoke`/`cloud`）、`--suite ext-desktop`、`--suite ext-workspace`、`--suite desktop`（Slice 1 `@desktop-core` + Slice 2 `@desktop-collab`）单/微服务双态闭环 | `pnpm --dir e2e run typecheck && pnpm --dir e2e run test:unit`<br>`bash scripts/solid.sh test all --mode monolith --suite desktop`<br>`bash scripts/solid.sh test all --mode cloud --suite desktop`<br>`bash scripts/solid.sh test all --mode monolith --suite smoke`<br>`bash scripts/solid.sh test all --mode cloud --suite cloud` |
| **2. `ateng-solid-desktop` 离线门禁与双态真裁剪** | 子仓闭环 | Track 1 源头收口后的前端 5 步（含自适应 `check:ext-prune`）与 Rust `fmt`/`clippy`/`test`（Windows 本机若缺 MSVC `link.exe`，本地执行前端 5 步 + `cargo fmt --check`，Rust 编译与单测由推送后 CI `ubuntu-22.04` `rust-verify` 验真，或在补装 MSVC 后本地实跑） | `bash scripts/solid.sh build desktop`（缺 MSVC 宿主：`bash scripts/solid.sh build desktop --frontend-only` + `cargo fmt --manifest-path ateng-solid-desktop/src-tauri/Cargo.toml --all -- --check`） |
| **3. 脚手架脱壳 CLI 黑盒与真实副本全回归** | 最高层 · 零 Rust 硬依赖 | `schema`/`derive`/`guards`/`extensions-pruning` 全量单测、既有 `REAL-EXT-1 ~ 47` 恢复全绿、新增 `REAL-EXT-48 ~ 50`（含自适应 Rust 实跑与 `SOLID_SKIP_RUST_VERIFY=1`） | `node --test scripts/customize/tests/*.test.mjs` |
| **4. 工作区脚本语法与六仓规约/工具防漂移** | 静态治理门禁 | `workspace.sh`、`solid.sh`、`release.sh` 语法与防漂移校验（`check-rules` + `check-tools` 六仓全绿） | `bash -n scripts/workspace.sh scripts/solid.sh ateng-solid-desktop/scripts/release.sh`<br>`bash scripts/workspace.sh check-rules && bash scripts/workspace.sh check-tools` |

---

## 7. 真机、三档签名与原生体验人工签收清单（非阻塞人工验收）

自动化离线门禁与黑盒协议验收闭环后，依赖真实图形桌面、开发者签名证书与物理外设的项目按以下清单人工签收（不阻塞 `Spec 13E` 工程关单；详细操作手册同步沉淀于 `T8` 新建的 `ateng-solid-desktop/docs/deployment.md`）：

- [ ] **三档渐进式签名打包与自动更新自重启**：验证一档（纯开源无证书构建降级浏览器下载）、二档（配置 `TAURI_SIGNING_PRIVATE_KEY` + 公钥产出带 `.sig` 签名包并完成真实 Ed25519 验签下载与自重启）及三档（macOS Developer ID + Notarization 公证、Windows Azure Trusted Signing / OV-EV 签名零系统拦截弹窗）。
- [ ] **Windows & macOS 安装卸载、托盘与多屏高 DPI**：验证 Windows NSIS `.exe`、macOS `.dmg`（Apple Silicon + Intel）与 Linux `.AppImage`/`.deb` 安装卸载；核验主窗关闭收至托盘、42px 无边框标题栏与 macOS Overlay 真交通灯、多屏不同缩放比下主窗位置恢复防白闪与 `Spotlight`/`tray-popover` 锚点定位。
- [ ] **系统级全局热键、截屏标注与 macOS 权限引导**：验证默认全局热键（`Alt/Option+Space`、`+Shift+A`、`+Shift+V`）与自定义重绑冲突提示；验证 Windows `wgc` 高 DPI 截屏与 macOS `屏幕录制` 权限引导跳转及标注复制/另存/一键快传出链。
- [ ] **本机原生 PDF 直打与真实出纸核验**：在真实本机打印机（或系统虚拟 PDF 打印机）上验证 macOS/Linux CUPS `lpstat`/`lp` 与 Windows WinRT `Windows.Data.Pdf` + GDI 零外挂出纸、纸张/方向/份数预设生效及 `maxPrintCount` 硬上限防超打。
- [ ] **钥匙串持久化、离线 PIN 锁屏防窥与远程擦除实机复核**：验证重启后 OS Keyring 自动恢复会话与 6 位 PIN 离线解锁、锁屏态系统通知标题正文脱敏、以及管理员在 Web 后台触发远程擦除后客户端自动销毁离线隔离库并退回登录页。

---

## 8. 全仓 1:1 文档一次性拉平收口清单（归属 `T8`）

1. **新建 [`ateng-solid-desktop/docs/deployment.md`](../../ateng-solid-desktop/docs/deployment.md)**：Windows/macOS/Linux 编译前置（含 Windows VS C++ Build Tools `link.exe` 指引）、本地忽略配置（`.env.local`/`tauri.local.conf.json`）、三档渐进签名与 Secrets 配置表（含 `TAURI_SIGNING_PRIVATE_KEY` 与公钥双源说明）、`pnpm tauri icon` 多分辨率图标刷新指引及第 7 章真机签收清单。
2. **桌面子仓文档同步**：[`ateng-solid-desktop/README.md`](../../ateng-solid-desktop/README.md)（补充 `docs/deployment.md`、白标单仓脱壳与 `solid.sh` 入口）、[`ateng-solid-desktop/llms.txt`](../../ateng-solid-desktop/llms.txt)、[`ateng-solid-desktop/docs/specs/README.md`](../../ateng-solid-desktop/docs/specs/README.md)。
3. **脱壳与脚本体系文档同步**：[`docs/specs/scaffold-customization-spec.md`](./scaffold-customization-spec.md)（升至 `v1.5`）、[`scripts/customize/README.md`](../../scripts/customize/README.md)、[`scripts/README.md`](../../scripts/README.md)（升至 6 子仓 + `desktop` 双态目标 + 30 档 `--suite` + `v1.5`）、[`.agents/skills/project-customize/SKILL.md`](../../.agents/skills/project-customize/SKILL.md)（补齐 `desktopVariant` 推荐 `'none'`、四域标识校验与 `pnpm tauri icon` 引导）。
4. **测试与根仓全景文档拉平**：[`e2e/README.md`](../../e2e/README.md)（30 档体系与零 GUI `--suite desktop` 双切片说明）、[`README.md`](../../README.md)、[`AGENTS.md`](../../AGENTS.md)、[`CONTEXT-MAP.md`](../../CONTEXT-MAP.md)、[`llms.txt`](../../llms.txt)、[`docs/specs/README.md`](./README.md)、[`docs/specs/phase5-desktop-blueprint.md`](./phase5-desktop-blueprint.md) 以及三份既有 ADR（[`ADR-0008`](../adr/0008-scaffold-customization-and-agent-handoff.md) / [`ADR-0011`](../adr/0011-workspace-dual-driven-e2e-testing.md) / [`ADR-0015`](../adr/0015-cross-platform-desktop-and-companion-architecture.md)）交付态回写。

---

## 9. 有序实施工单拆解（`T1 ~ T8` · 追踪父单 [`#437`](https://github.com/atengk/ateng-solid/issues/437)）

| 工单 | Issue | 状态 | 归属 | 前置依赖 | 范围与核心交付物 | 完成验收标准 |
| :---: | :---: | :---: | :---: | :---: | :--- | :--- |
| **`T1`** | [`#438`](https://github.com/atengk/ateng-solid/issues/438) | 已完成 | `[desktop]` | — | **Track 1 桌面仓最小源头收口与真 Bug 修复**：修复 `tokens.css` 与 `index.css` 语义色变量错配并加主色围栏；`vite.config.ts` `transformIndexHtml` 同步 `index.html`；扩充 `brand.rs` 收口分散硬编码与全量测试假阳性；`ext_desktop.rs` 优先读 `tauri.conf.json` 公钥 + 补齐 `build-native.yml` 公钥与 Windows 签名环境变量透传；合并 `core-capture.json`；拆 `ext-file`/`ext-task-center` 单测并升级 `check-ext-prune.mjs` 自适应留存扩展 | 桌面仓前端 5 步离线门禁（含 `check:ext-prune`）与 Rust `fmt`/`clippy`/`test`（CI/本机）全绿，零运行态行为漂移 |
| **`T2`** | [`#439`](https://github.com/atengk/ateng-solid/issues/439) | 待实施 | `[fullstack]` | — | **全栈运行时脚本命名键值对重构与双态混合 `desktop` 目标纳管**：重构 `solid.sh` `invoke_server_for_mode_with_flags` 为 Bash 3.2 兼容 `KEY=VALUE` 命名参数并补齐 5 项新参数；新增 `desktop_*` 双态函数族（默认 Vite `28003` / `--native` / `build desktop [--frontend-only\|--bundle]` / Windows MSVC 诊断）与 30 档 `--suite` 白名单 | `bash -n scripts/solid.sh`、`solid.sh check desktop` / `status desktop` 与既有 27 档测试编排零回归 |
| **`T3`** | [`#441`](https://github.com/atengk/ateng-solid/issues/441) | 待实施 | `[fullstack]` | `#439` | **根仓 `e2e/` 30 档基建、`ext=off` 防回归与 `ext-desktop` / `ext-workspace` 双态闭环**：扩展 `orchestration.ts`（30 档 + `all` 排除）与 `api-client.ts`（`OnlineSessionItem.deviceId`）；新增 `ext-desktop-rules.ts` / `ext-workspace-rules.ts` 并补齐 `smoke`/`cloud-parity` `ext=off` 守卫；落地 `ext-desktop.spec.ts` 与 `ext-workspace.spec.ts` 单体/Cloud 双态 + 双轨管理端闭环 | `e2e` `typecheck` + `test:unit` 全绿；`--suite smoke`/`cloud`/`ext-desktop`/`ext-workspace` 双态通过 |
| **`T4`** | [`#442`](https://github.com/atengk/ateng-solid/issues/442) | 待实施 | `[fullstack]` | `#441` | **根仓 `e2e/` `--suite desktop` 双切片与 4 项双标签增量套件闭环**：落地 `desktop-core-session.spec.ts`（`@desktop-core`：多设备 `7d/24h`、`online` 双端筛选、`/profile/sessions`、MFA 防篡改封存与 Cloud `403`）、`desktop-collab.spec.ts`（`@desktop-collab`：6 源并发检索、任务通知桥接、Opt-in 自定义 Scheme SSO + `B97`/`C27` CORS + 末会话防误杀）及 4 份双标签单扩展增量套件（`ext-{file,document,notice,workflow}-desktop.spec.ts`） | `solid.sh test all --mode monolith --suite desktop` 与 `--mode cloud --suite desktop` 全绿；`--suite ext-sso-server` 保持默认 Fail-Closed |
| **`T5`** | [`#443`](https://github.com/atengk/ateng-solid/issues/443) | 待实施 | `[fullstack]` | `#438`、`#442` | **脚手架脱壳引擎升级 `SCHEMA_VERSION = '1.5'`、清单补齐与 6 项守卫修补**：升级 `schema.mjs` / `derive.mjs`（含旧清单 `<= 1.4` 隐式收敛与四域标识强校验）；升级 `extensions-manifest.mjs`（7 项 `desktop` 域 + 3 组 Compose 环境变量透传 + `desktop`/`workspace`/`file`/`notice` `e2e.extraPaths`）与 `deploy/compose/` 3 组环境变量透传；补齐 `guards.mjs` 6 项 React/Rust 守卫 | 脱壳基础单测（`schema`/`derive`/`guards`/`protection-and-yaml`）全绿，双红线与未锁版拦截精准生效 |
| **`T6`** | [`#444`](https://github.com/atengk/ateng-solid/issues/444) | 待实施 | `[fullstack]` | `#443` | **落地 `adapters/desktop.mjs`、主调度与双模板联动及六仓工具分发**：实现 `adapters/desktop.mjs`（含双锁文件策略、单源 Logo/图标槽位、`all-extensions-integration` 条件清理与 `solid://` 保留）；升级 `index.mjs`（`single-desktop` 前置探测、`--verify` 双段门禁）与 `fs-ops.mjs`；联动 `adapters/root.mjs`、`runtime-and-deploy.mjs`（`desktop_*` + Compose 3 组环境变量）与 `downstream-docs.mjs`（`renderDesktopAgentsMd` + Monorepo `desktop-ci`）；在 `workspace.sh` 登记 `desktop.mjs` 并执行 `sync-tools` 六仓分发 | `workspace.sh sync-tools && workspace.sh check-tools` 六子仓全绿，`--dry-run --json` 报告精确无残留 |
| **`T7`** | [`#445`](https://github.com/atengk/ateng-solid/issues/445) | 待实施 | `[fullstack]` | `#444` | **真实副本脱壳回归全绿恢复与 `REAL-EXT-48 ~ 50` 落地**：升级 `copyRealWorkspaceWithoutHeavyDirs` 过滤桌面生成物与私有凭据；恢复 `REAL-EXT-1 ~ 47` 全绿；新增 `REAL-EXT-48`（全工作区 `v1.5` 五态 + 旧清单收敛）、`REAL-EXT-49`（`single-desktop` + 单裁扩展 + 自适应 Rust 实跑）与 `REAL-EXT-50`（强校验与未锁版守卫） | `node --test scripts/customize/tests/*.test.mjs` 全量通过 |
| **`T8`** | [`#446`](https://github.com/atengk/ateng-solid/issues/446) | 待实施 | `[fullstack]` | `#445` | **新建 `ateng-solid-desktop/docs/deployment.md` 并一次性拉平第五阶段全仓 1:1 文档**：按第 8 章清单落盘桌面部署签收手册并同步拉平桌面仓、根仓、Scripts、Customize、E2E、Skill、Specs 与 3 份 ADR 交付状态，明确上游底座锁版独立交接 | `workspace.sh check-rules && workspace.sh check-tools` 全绿；所有改动文档零本地路径/盘符/明文凭据/临时回指词 |
