# 第五阶段：跨平台桌面端 (`ateng-solid-desktop` · Tauri v2) 工程基线、原生插件生态与 Vue 3.5 vs React 19 渲染层一手调研报告

- **调研基准日**：`2026-12-29`
- **对应议题**：`ateng-solid` #393（`wayfinder:research`，隶属第五阶段总路线图 #392）
- **目标子仓定位**：`ateng-solid-desktop`（Polyrepo 独立子仓，采用 **Tauri v2 Rust 原生壳**，面向企业内部员工 `sys_user` 的 **B 端桌面效率工作台**；**Windows x64 + macOS Apple Silicon / Intel 双一等公民**，**Linux AppImage / deb 源码兼容与 CI 可构建**；永久不引入 `ateng-ui` / `@atengk/*`、已明确排除 `ext-ai`；延续全工作区 `Precision Slate & Cobalt` `#1D4ED8` 视觉基因与现代原生效率风）。
- **一手证据采集来源**：
  1. **本机实测 CLI 与系统注册表/工具链探测**：`rustc`、`cargo`、`rustup`、`node`、`pnpm`、`vswhere`、Windows SDK、`WebView2` 系统注册表及独立 Rust 最小可执行文件编译链接实测；
  2. **官方包注册表实时接口采集（`2026-12-29`）**：`crates.io` 官方 REST API（`https://crates.io/api/v1/crates/<name>`，采集稳定版本、发布日期、MSRV、Feature 标志与近期下载量）、`registry.npmjs.org` 与 `api.npmjs.org`（采集最新版本、发布日期、`peerDependencies`/`engines` 与 30 天下载量）；
  3. **上游官方仓库与文档真源**：`tauri-apps/tauri`、`tauri-apps/plugins-workspace` 各插件 `README.md`、`tauri-apps/tauri-action`、`tauri-apps/create-tauri-app`、`rust-lang/rust`、`open-source-cooperative/keyring-rs`、`nashaofu/xcap`、`talesluna/rust-printers`、`alfianlensundev/tauri-plugin-printer` 以及 `https://v2.tauri.app` 官方文档；
  4. **本工作区既有仓真源**：`../../adr/README.md`、`../../../ateng-solid-admin-web/package.json`、`../../../ateng-solid-admin-web-vben/package.json`、`../../../ateng-solid-mp/package.json`、`./phase4-app-flutter-stack-and-ecosystem.md`。

---

## 核心调研结论摘要

1. **本机工具链就绪度明确，存在一处硬阻塞（MSVC 链接器缺失）**：本机（Windows 11 `10.0.26300` x64）已预装 **Node `v22.19.0`、pnpm `11.21.0`、Rust `1.98.1`（`stable-x86_64-pc-windows-msvc`，含 `clippy`/`rustfmt`/`rust-analyzer`）、Microsoft Edge WebView2 Runtime `159.0.4402.78` 及 Windows SDK `10.0.26100.0`**，Rust 版本完全满足 Tauri v2 全家桶最高 MSRV `1.94`。但本机**未安装 Visual Studio C++ Build Tools**（`vswhere` 返回空、`cl.exe` 与 `link.exe` 均缺失），实测 `rustc` 链接直接报错 `linker 'link.exe' not found`。在补装 MSVC 工具集前，本机无法执行任何含 proc-macro/`build.rs` 的 `cargo check`/`clippy`/`test` 或 Windows 本地打包，仅能运行前端静态检查与 Vitest 单测；跨平台原生构建与 macOS/Linux 验证必须依托 GitHub Actions。
2. **Tauri v2 稳定线已高度成熟，注意锁定 v2 稳定线与 TypeScript `~6.0.3`**：上游稳定基线为 **`tauri 2.13.1` / `tauri-build 2.8.1` / `@tauri-apps/cli 2.13.1` / `@tauri-apps/api 2.13.0`**（Tauri 3.0 尚处 `3.0.0-alpha.7` 早期预览，不可选型），官方发布动作 `tauri-apps/tauri-action` 已稳定至 **`v1`（`action-v1.0.1`）**。前端工具链需特别规避一项版本冲突：`typescript` 最新 `latest` 已升至 **`7.1.2`**，但 `typescript-eslint 8.79.0` 的 `peerDependencies` 仍硬限制 `typescript >=4.8.4 <6.1.0`，故脚手架须锁定 **`typescript ~6.0.3`**（兼容 `vite 8.4.6`、`vitest 5.1.2`、`tailwindcss 4.3.5`）。
3. **核心原生插件三端矩阵清晰，五项高风险原生能力须避坑选型**：
   - 全部 18 个 Tauri 官方桌面插件在 `plugins-workspace` 中均声明支持 Windows / macOS / Linux（注：`tauri-plugin-single-instance` 为纯 Rust 插件，npm 上无 `@tauri-apps/plugin-single-instance` 包，且必须排在首个 `.plugin(...)` 位置）。
   - **安全凭据**：推荐 **`keyring 4.2.0`**（OS 原生 Keychain/Credential Manager，v4 默认 feature `v1` 已捆绑三端原生存储，零主密码摩擦）替代极重且低频的 `tauri-plugin-stronghold 2.4.0`（近期下载仅 8.4 万 vs `keyring` 2,607 万），Linux 无 Secret Service 守护进程时做受控降级。
   - **Local-First 本地数据**：若需离线便签/待办/剪贴板历史 + FTS5 全文检索，强烈推荐 **Rust 侧直调 `rusqlite 0.44.0`（`bundled` + WAL + FTS5）** 封装语义化 Command，规避 `tauri-plugin-sql 2.7.0`（基于 `sqlx`）在前端拼原生 SQL、连接池 PRAGMA 漂移与 FTS5 编译开关不确定的问题。
   - **企业内网 HTTP**：`tauri-plugin-http 2.10.0` 默认 `rustls-tls` 仅带内置根证书，企业内网自签 CA / HTTPS 代理环境须显式开启 **`rustls-tls-native-roots`** 或 **`native-tls`**。
   - **截屏与原生打印**：截屏锁定 **`xcap 0.11.0`**（原 `screenshots 0.8.10` 已停更近三年）+ 透明覆盖窗前端 Canvas 标注 + `tauri-plugin-macos-permissions 2.4.0` 录屏权限检查；打印方面，`printers 2.3.0` 光栅化 PDF 需宿主机外装 Ghostscript（企业终端不可接受），`tauri-plugin-printer 2.1.0` 虽走 OS 原生 `Windows.Data.Pdf`+GDI / macOS `PDFKit`+CUPS 但 90 天仅 331 次下载（供应链风险高），推荐「普通凭证走 WebView `window.print()` / 系统默认 PDF 阅读器 + 若纳入静默选打印机直打则在 Rust 侧薄封装 macOS CUPS `lp`/`lpstat` 与 Windows `Windows.Data.Pdf`+GDI」。
4. **Vue 3.5 vs React 19 深度权衡结论**：两条技术栈在 Tauri v2 + Tailwind CSS v4 + TypeScript Strict + TanStack（Query/Virtual/Table）+ Tiptap + PDF.js 底层能力上均已完整闭环，无硬功能短板。
   - **工程一致性与多窗口轻量性首推 Vue 3.5（+ `reka-ui 2.13.1` / `shadcn-vue 2.9.0` + `pinia 4.1.1` + `@vueuse/core 15.1.0`）**：与 `ateng-solid` 既有 3 个前端仓（`admin-web` / `admin-web-vben` / `mp`）100% 共享 Vue 3 + Pinia + Vitest 心智，Vue 3.5 响应式内存更轻、无 `React.StrictMode` 双挂载引发的 Tauri `listen()` 监听泄漏风险、`reka-ui` 单原语层无分裂，唯一短板是 `shadcn-vue` 社区块体量远小于 React 原版（30 天下载 63 万 vs 8,107 万）。
   - **桌面效率风一手生态与多栈样板战略备选 React 19（+ `shadcn 4.24.1` [`@base-ui/react 1.10.0` 或 `radix-ui 1.10.1`] + `cmdk 1.1.1` + `zustand 5.1.1`）**：上游 Linear/Raycast 风格组件块与 `cmdk` 命令面板零转译直用，并可为 `ateng-solid` 补齐首个官方 React 端样板；代价是引入第二套前端维护体系、在纯本地 WebView 中无 RSC 收益且需规范 `StrictMode` 下的异步事件清理。
5. **离线分层测试与双速 CI 路径成熟可控**：前端采用 `Vitest 5.1.2` + `@tauri-apps/api/mocks`（`mockIPC`/`mockWindows`/`clearMocks`），Rust 侧采用 `cargo fmt` + `cargo clippy` + `cargo test`（配合 `tauri::test::mock_builder` + `rusqlite` `:memory:` 内存库），可在无 GUI、无公网环境下跑通全部单测。跨平台 GUI E2E 已因 **`@wdio/tauri-service 2.0.0` + `tauri-plugin-wdio-webdriver 2.0.0`** 嵌入式 WebDriver 首次原生打通 macOS（但仅建议通过 `#[cfg(all(debug_assertions, feature = "webdriver"))]` 隔离，并注意其要求 Node `>=22.23.4`）。GitHub Actions 推荐 **双速流水线**：日常 PR 跑低成本静态/单测检查；Release/Tag/手动触发跑全平台打包矩阵（Linux 优先 `ubuntu-22.04` 规避 AppImage GLIBC 漂移，配 `Swatinem/rust-cache@v2` 与 `tauri-apps/tauri-action@v1` 自动生成多端 `latest.json`）。

---

## 一、本机开发环境实测与上游 Tauri v2 工程基线

### 1.1 本机开发宿主实测与上游基线对照

下表汇总 `2026-12-29` 本机终端与系统注册表一手实测结果（已脱敏本地路径），并与上游官方稳定基线对照：

| 检查项 | 本机实测状态 | 上游最新稳定版（`2026-12-29`） | 工程影响与就绪评估 |
| :--- | :--- | :--- | :--- |
| **宿主操作系统** | Windows 11 (`NT 10.0.26300.0`, `AMD64`) | Windows 10/11、macOS、Linux | 无法在本地编译或签名 macOS `.app`/`.dmg` 与 Linux `.AppImage`/`.deb`，须依托 GitHub Actions |
| **Rust 编译器 / Cargo** | **`rustc 1.98.1`** (`2026-09-01`)<br>**`cargo 1.98.1`** (`2026-08-05`)<br>**`rustup 1.29.1`** (`2026-08-13`) | **`1.101.0`** (`2026-12-24`) | 默认工具链 `stable-x86_64-pc-windows-msvc`，已装组件 `clippy`、`rustfmt`、`rust-analyzer`、`rust-src`；**高于 Tauri v2 全部稳定插件最高 MSRV `1.94`** |
| **Rust 已装 Targets** | `x86_64-pc-windows-msvc`<br>`x86_64-apple-darwin`<br>`x86_64-unknown-linux-gnu` | 桌面端核心：Windows x64、macOS arm64+x64、Linux x64 | 仅装 `rust-std` target 无法在 Windows 直接交叉链接 macOS/Linux 原生 WebView 动态库（依赖 Apple SDK / WebKitGTK） |
| **Tauri CLI** | 未全局安装 `cargo-tauri` | `@tauri-apps/cli 2.13.1` / `tauri-cli 2.13.1` | **最佳实践**：无需强求全局安装 `cargo-tauri`，直接锁定在子仓 `devDependencies` 中通过 `pnpm tauri <cmd>` 调用，确保团队与 CI 版本一致 |
| **Node.js / pnpm** | **`Node v22.19.0`**<br>**`pnpm 11.21.0`** | Node 22 LTS / 24 LTS<br>pnpm 11.x / 12.x | 满足全工作区 `node >=22.0.0`、`pnpm >=11.0.0` 与 Vite 8 / Vitest 5 要求；**唯一小差距**：`@wdio/tauri-service 2.0.0` 要求 Node `>=22.23.4`（详见第 3.2 节） |
| **Microsoft Edge WebView2** | **已系统级预装 `159.0.4402.78`**（`WOW6432Node` 注册表核实） | Windows 11 系统自带 Evergreen Runtime | 运行期 WebView2 已就绪，无需额外打包离线固定版 WebView2 运行时（大幅减小安装包体积） |
| **Windows SDK** | **已安装 `10.0.26100.0`**（`Include` 与 `Lib` 目录核实） | Windows 11 SDK (`10.0.22621+` / `26100`) | 满足 Win32 / WinRT 头文件与链接库要求 |
| **Visual Studio / MSVC Build Tools** | ❌ **缺失**（`vswhere -all -products *` 返回 `[]`；`cl.exe`/`link.exe`/`msbuild.exe` 均不存在；实测 `rustc` 链接报 `error: linker 'link.exe' not found`） | Visual Studio 2022/2026 Build Tools（勾选「使用 C++ 的桌面开发」MSVC v143+） | **硬阻塞项**：缺失 `link.exe` 导致本机**无法**编译链接任何 Rust 可执行文件、proc-macro 或 `build.rs`（含 `cargo check`/`clippy`/`test`）。后续进入编码阶段前，Windows 开发者必须补装 MSVC Build Tools（约 3~5GB）；另 NSIS (`makensis.exe`) / WiX (`candle.exe`/`wix.exe`) 无需手动预装，Tauri CLI 打包时会自动按需下载缓存 |

### 1.2 Tauri v2 上游核心包与工具链版本基线

> 下表全部版本号、发布日期、MSRV 与下载量均实测采自 `crates.io` 与 `registry.npmjs.org`（采集日：`2026-12-29`）。

| 组件 / 包名 | 生态 | 最新稳定版（发布日） | MSRV / 引擎约束 | 近期下载量 | 架构选型与锁版说明 |
| :--- | :---: | :--- | :--- | :---: | :--- |
| **`tauri`** | Rust | **`2.13.1`** (`2026-12-12`) | `rustc >= 1.92` | 2,702 万（90d） | 锁定 `2.13.x` 稳定线；上游已出现 `3.0.0-alpha.7`，严禁在脚手架引入 v3 Alpha |
| **`tauri-build`** | Rust | **`2.8.1`** (`2026-12-12`) | `rustc >= 1.92` | 2,740 万（90d） | 编译期生成 Capabilities schema 与资源绑定，与 `tauri` 主版本同步锁定 |
| **`@tauri-apps/api`** | npm | **`2.13.0`** (`2026-11-28`) | — | 2,440 万（30d） | 含 `core` (`invoke`/`Channel`)、`event`、`window`、`webviewWindow`、`tray`、`menu`、`mocks` |
| **`@tauri-apps/cli`** | npm | **`2.13.1`** (`2026-12-12`) | — | 2,320 万（30d） | 置入 `devDependencies`，统一 `pnpm tauri dev/build/signer` 入口 |
| **`tauri-driver`** | Rust | **`2.2.0`** (`2026-11-28`) | `rustc >= 1.92` | 58 万（90d） | 仅支持 Windows (`msedgedriver`) 与 Linux (`WebKitWebDriver`)，**不支持 macOS** |
| **`tray-icon`** | Rust | **`0.29.0`** (`2026-12-23`) | `rustc >= 1.92` | 2,972 万（90d） | Tauri `tray-icon` feature 底层 crate，原生跨 Windows / macOS / Linux |
| **`tauri-specta`**（可选） | Rust | 稳定 `1.0.2` / v2 为 **`2.0.0-rc.30`** | — | 140 万（90d） | Tauri v2 端到端类型生成目前长期停留在 RC 阶段；脚手架首期建议手写精简强类型 IPC 契约层以减少宏复杂度与版本耦合 |
| **`tauri-apps/tauri-action`** | GitHub Action | **`action-v1.0.1`** (`2026-12-17`) | GitHub Runners | — | `v1` 稳定分支已正式替代旧 `v0`，支持 Tauri v2 多平台打包、签名与自动合成 `latest.json` |

> **关键版本兼容预警（`typescript` 与 `eslint`）**：
> `2026-12-29` 实测 `typescript` 的 `latest` 已发布至 **`7.1.2`**，但 **`typescript-eslint 8.79.0`** 与 **`@typescript-eslint/parser 8.79.0`** 的 `peerDependencies` 仍明确约束 `"typescript": ">=4.8.4 <6.1.0"`。因此 `ateng-solid-desktop` 建仓时严禁无约束安装 `typescript@latest`，应锁定 **`typescript ~6.0.3`**（`6.0.x` 最新稳定版，同时完美兼容 `vite 8.4.6`、`vitest 5.1.2`、`vue-tsc 3.4.5`、`pinia 4.1.1` 与 `eslint 10.17.0`）。

### 1.3 Tauri v2 官方插件跨平台支持矩阵与核心坑点

> 下表平台矩阵核实自 `https://github.com/tauri-apps/plugins-workspace` 各插件官方 `README.md`，版本号与 MSRV 采自 `crates.io` 与 `registry.npmjs.org`（`2026-12-29`）。

| 插件能力域 | Rust Crate 版本（MSRV） | JS 包版本（`@tauri-apps/...`） | Win / macOS / Linux | 核心实证坑点与本仓接入要点 |
| :--- | :--- | :--- | :---: | :--- |
| **自动更新** | `tauri-plugin-updater` **`2.14.1`** (`1.90`) | `plugin-updater` **`2.14.1`** | ✅ / ✅ / ✅ | ① Windows NSIS 支持 per-user 无 UAC 静默更新；MSI per-machine 会弹 UAC 且自定义安装目录偶发升级循环；② macOS 走 `.app.tar.gz`+`.sig`，未签名公证更新后会被 Gatekeeper 拦截；③ Linux AppImage 支持自替换，`.deb` 需 `pkexec`/`sudo` 无法无感静默；④ 依赖 `TAURI_SIGNING_PRIVATE_KEY` 验签（**更新公钥写死在 `tauri.conf.json`，私钥绝不入库**） |
| **本地 SQLite** | `tauri-plugin-sql` **`2.7.0`** (`1.94`) | `plugin-sql` **`2.7.0`** | ✅ / ✅ / ✅ | 基于 `sqlx 0.9.x` 连接池（`features = ["sqlite"]`）；前端直写 SQL 字符串不利于权限收敛，且连接池难以保证全局 WAL/busy_timeout 与 `FTS5` 扩展可用。**Local-First 复杂读写建议由 Rust 直调 `rusqlite 0.44.0` 替代**（详见 1.4.B） |
| **轻量 KV 配置** | `tauri-plugin-store` **`2.5.1`** (`1.90`) | `plugin-store` **`2.5.1`** | ✅ / ✅ / ✅ | 落盘明文 JSON 文件，适合非敏感偏好（主题、语言、最近租户、快捷键映射、窗口布局配置）；**严禁用于存放 `satoken-admin` 等高敏凭据**；注意多窗口并发写同一 store 时通过统一 Rust 命令或防抖落盘防覆盖 |
| **系统通知** | `tauri-plugin-notification` **`2.8.1`** (`1.90`) | `plugin-notification` **`2.8.1`** | ✅ / ✅ / ✅ | **Windows AUMID 经典坑**：裸跑未安装的 `target/release/*.exe` 发通知时，Windows 通知中心会回退显示「Windows PowerShell」甚至静默丢弃，必须通过 NSIS/MSI 安装包写入带 `AppUserModelID` 的开始菜单快捷方式方可正常展示应用名与图标；macOS 首次发送须授权通知权限 |
| **全局快捷键** | `tauri-plugin-global-shortcut` **`2.4.1`** (`1.90`) | `plugin-global-shortcut` **`2.4.1`** | ✅ / ✅ / ⚠️ | Windows 与 macOS 原生可用（注意避开系统保留键如 `Win+L`/`Cmd+Space`，建议首启可自定义且注册失败时优雅提示冲突）；**Linux Wayland 硬限制**：Wayland 安全模型隔离全局按键监听，原生 Wayland 下常注册失败，须捕获错误降级或提示走 XWayland / 托盘唤醒 |
| **单实例锁** | `tauri-plugin-single-instance` **`2.5.5`** (`1.90`) | **无 npm 包（纯 Rust）** | ✅ / ✅ / ✅ | **关键细节**：① npm 上不存在 `@tauri-apps/plugin-single-instance`（实测 404）；② 必须作为 `tauri::Builder` 的**首个 `.plugin(...)`** 注册，并在回调中聚焦唤醒已有主窗口；③ 启用 `features = ["deep-link"]` 可在 Windows/Linux 自动把二次拉起的自定义协议 URL 转发给主实例 |
| **开机自启** | `tauri-plugin-autostart` **`2.7.0`** (`1.90`) | `plugin-autostart` **`2.7.0`** | ✅ / ✅ / ⚠️ | Windows 写当前用户注册表 `Run` 项；macOS 支持 `MacosLauncher::LaunchAgent` / `AppleScript`；Linux 写 `~/.config/autostart/*.desktop`，**坑点**：若用户移动 AppImage 路径，`.desktop` 指向失效路径；最小化 WM 无会话管理时可能过早启动无 `$DISPLAY` |
| **深度链接** | `tauri-plugin-deep-link` **`2.6.3`** (`1.90`) | `plugin-deep-link` **`2.6.3`** | ✅ / ✅ / ✅ | 自定义协议（如 `ateng-solid://...`）用于从浏览器/邮件/钉钉飞书一键拉起桌面审批或文档详情；**macOS 坑点**：`tauri dev` 模式下未注册 `.app` Bundle `Info.plist`，自定义 Scheme 仅在打包后的 `.app` 中可靠生效；Windows/Linux 需配合 `single-instance` 的 `deep-link` feature 防止多开 |
| **原生文件弹窗** | `tauri-plugin-dialog` **`2.9.0`** (`1.94`) | `plugin-dialog` **`2.9.0`** | ✅ / ✅ / ✅ | 原生文件/目录选择与消息确认框；返回路径会自动授予临时的 `fs` 读写作用域，降低静态 `fs` 权限暴露面 |
| **本地文件系统** | `tauri-plugin-fs` **`2.8.0`** (`1.94`) | `plugin-fs` **`2.8.0`** | ✅ / ✅ / ✅ | 严格受 Tauri v2 `capabilities/*.json` 路径作用域白名单管控（如 `$APPDATA/**`、`$DOWNLOAD/**`、`$TEMP/**`），严禁放开全盘 `**` 权限 |
| **外部应用打开** | `tauri-plugin-opener` **`2.7.3`** (`1.90`) | `plugin-opener` **`2.7.3`** | ✅ / ✅ / ✅ | Tauri v2 官方替代旧 `shell.open` 的标准插件，用于调用系统默认浏览器跳转 `admin-web` 后台管理页、用系统应用打开下载的附件或在资源管理器/Finder 中定位文件（`revealItemInDir`） |
| **窗口几何记忆** | `tauri-plugin-window-state` **`2.5.1`** (`1.94`) | `plugin-window-state` **`2.5.1`** | ✅ / ✅ / ✅ | **闪烁避坑**：若窗口默认 `visible: true`，启动后会先以默认尺寸绘制再跳变至记忆位置产生白闪；正确姿势为 `tauri.conf.json` 设 `"visible": false`，待恢复坐标完成后由启动钩子或前端首帧就绪调用 `show()`；另命令面板/托盘弹层等辅助窗应在 `StateFlags` / 窗口过滤中排除持久化 |
| **系统剪贴板** | `tauri-plugin-clipboard-manager` **`2.5.0`** (`1.90`) | `plugin-clipboard-manager` **`2.5.0`** | ✅ / ✅ / ✅ | 支持读写纯文本、HTML 与原生 RGBA 图像（`writeImage`/`readImage`），天然支撑截屏标注后一键复制进剪贴板与剪贴板历史；注意跨平台监测剪贴板变化需在 Rust 后台轮询或监听 OS 剪贴板序列号（非插件内置事件） |
| **系统与进程信息** | `tauri-plugin-os` **`2.4.0`** (`1.90`)<br>`tauri-plugin-process` **`2.4.0`** (`1.90`) | `plugin-os` **`2.4.0`**<br>`plugin-process` **`2.4.0`** | ✅ / ✅ / ✅ | 读取平台/架构/版本（用于区分 `Cmd`/`Ctrl` 键位提示、上报 `DESKTOP` 设备摘要）与更新后执行 `relaunch()` / 安全退出 `exit(0)` |
| **原生 HTTP 客户端** | `tauri-plugin-http` **`2.10.0`** (`1.94`) | `plugin-http` **`2.10.0`** | ✅ / ✅ / ✅ | 底层走 Rust `reqwest`，**天然绕过 WebView CORS 限制**且支持细粒度代理配置；**企业内网必配坑点**：默认 features 为 `["rustls-tls", "http2", "charset", "system-proxy", "cookies"]`，`rustls-tls` 仅信任内置 WebPKI 根证书，面对企业自签 CA 或内网 HTTPS 审计代理会握手失败，**必须显式开启 `rustls-tls-native-roots`（或 `native-tls`）** 以继承 OS 信任根证书存储 |
| **窗口定位与日志** | `tauri-plugin-positioner` **`2.4.0`** (`1.90`)<br>`tauri-plugin-log` **`2.10.2`** (`1.90`) | `plugin-positioner` **`2.4.0`**<br>`plugin-log` **`2.10.2`** | ✅ / ✅ / ✅ | `positioner` 支持将托盘弹层精准贴靠 `TrayCenter`/`TrayBottomCenter`（需启用 `tray-icon` feature）；`log` 统一落盘滚动诊断日志至系统日志目录，便于员工一键导出排障包 |
| **加密保险库（对比）** | `tauri-plugin-stronghold` **`2.4.0`** (`1.90`) | `plugin-stronghold` **`2.4.0`** | ✅ / ✅ / ✅ | 基于 IOTA Stronghold，需主密码或密钥派生解锁；在企业办公桌面端体验与体积开销均不如 OS Keychain（详见 1.4.A，**不推荐作为默认 Token 存储**） |

### 1.4 五大高风险原生能力深度实证专题

#### A. 安全凭据存储：`keyring 4.2.0` vs `tauri-plugin-stronghold 2.4.0`

| 对比维度 | **`keyring 4.2.0`**（推荐） | `tauri-plugin-stronghold 2.4.0` |
| :--- | :--- | :--- |
| **发布与活跃度** | `2026-08-29` · MSRV `1.88` · **90 天下载 2,607 万** | `2026-09-26` · MSRV `1.90` · 90 天下载 8.4 万 |
| **底层机制** | 直接调用 OS 原生凭据库：Windows Credential Manager (DPAPI)、macOS Keychain、Linux Secret Service (`zbus`) | IOTA Stronghold 独立加密快照文件（Argon2 派生 + 内存隔离区） |
| **Cargo Features 实测** | v4 默认 feature `default = ["v1"]`，**已默认捆绑** `windows-native-keyring-store`、`apple-native-keyring-store/keychain`、`zbus-secret-service-keyring-store` | 官方 Tauri 插件，但引入大量加密/快照依赖，显著增加冷编译时间与二进制体积 |
| **用户体验（UX）** | **无感透明解锁**：员工登录后重启工作台直接读取 `satoken-admin` 续期，无需二次输入主密码 | **需要主密码或外部托管派生密钥**；若将派生密钥硬编码或明文存盘则丧失安全意义 |
| **主要坑点与防线** | ① **macOS 未签名开发包**每次重编二进制签名变化会触发系统 Keychain 授权弹窗（正式签名的发布包无此问题）；② **Linux 无桌面 Secret Service 守护进程**（无 GNOME Keyring / KWallet）时会返回错误，须在封装层 `match` 报错并优雅降级至进程内存态或提示用户；③ 仅存放短凭据（Token/加密主密钥），不存大对象 | 适合存储加密钱包私钥、多组高敏离线保险箱等需用户主动输主密码的场景，用于普通 B 端员工登录态属于过度设计 |

- **选型裁决**：在 Rust 侧通过自定义安全模块封装 **`keyring 4.2.0`**（对外仅暴露语义化的 `auth_save_token` / `auth_load_token` / `auth_clear_token` Command，服务名绑定脚手架 `BrandConfig` 标识防白标冲突），严禁向前端暴露通用读写任意系统 Keychain 条目的接口。

#### B. Local-First 本地数据：`tauri-plugin-sql 2.7.0` vs Rust 直调 `rusqlite 0.44.0`

| 对比维度 | `tauri-plugin-sql 2.7.0` (`sqlx 0.9.x`) | **Rust 直调 `rusqlite 0.44.0`**（推荐） |
| :--- | :--- | :--- |
| **发布与生态规模** | `2026-11-30` · MSRV `1.94` · 90 天下载 34.7 万 | `2026-12-10` · MSRV `1.89` · **90 天下载 9,599 万** |
| **架构安全边界** | 前端 TS 持有原生 SQL 字符串并跨 IPC 下发，权限边界较宽，业务逻辑与表结构耦合于前端 | 表结构迁移、事务控制与查询逻辑 100% 收敛在 Rust 数据层，前端仅调用强类型语义 Command（如 `notes_search`、`clipboard_list`） |
| **WAL 并发与 FTS5 全文检索** | `sqlx` 连接池对每条连接的 `PRAGMA journal_mode=WAL`、`busy_timeout` 控制不够直观；跨平台构建时 SQLite `FTS5` 扩展开关不受控，存在 `no such module: fts5` 风险 | 启用 `features = ["bundled"]` 从源码编译统一版本 SQLite（默认内建 `FTS5` 与 JSON1），启动时单点执行 `PRAGMA journal_mode=WAL; PRAGMA synchronous=NORMAL; PRAGMA busy_timeout=5000;` 绝对可控 |
| **多窗口并发与离线单测** | 跨窗口多前端各自调用 `Database.load` 易引发锁竞争；前端测试仍需 Mock 整套 SQL 字符串 | 单一 Rust 托管 `DbState` 统一串行化写事务（读/写分离或 `Mutex<Connection>`）；`cargo test` 直接使用 `Connection::open_in_memory()` 实现毫秒级 100% 真实 SQL 离线单测 |

- **选型裁决**：若桌面端包含本地便签、离线待办缓存、剪贴板历史检索等 Local-First 模块，**推荐 Rust 侧直调 `rusqlite 0.44.0`（`bundled`）**（配合轻量迁移脚本），仅在纯 KV 轻量偏好配置上使用 `tauri-plugin-store 2.5.1`。

#### C. 系统托盘（`TrayIconBuilder`）跨平台实证差异

Tauri v2 废弃了 v1 的 `Builder::system_tray`，统一采用 `tauri::tray::TrayIconBuilder`（需开启 `tauri` 的 `tray-icon` 与 `image-png`/`image-ico` feature，底层为 `tray-icon 0.29.0`）：
- **Windows**：左键点击通常用于立即唤出/隐藏主窗或托盘快捷弹层，右键弹出原生上下文菜单（`show_menu_on_left_click(false)`）；需提供高清 `.ico` 或多倍率 RGBA 图标防高 DPI 模糊。
- **macOS**：菜单栏习惯为点击弹出菜单或贴靠状态栏的 Popover 面板；**视觉规范关键点**：须提供单色 Template 图标并设置 `.icon_as_template(true)`，使其自动随 macOS 浅色/深色壁纸与菜单栏反色自适应；建议配置 `.autosave_name(...)` 让系统记忆用户拖拽排序后的状态栏位置。
- **Linux**：依赖 `libappindicator3-dev` / `libayatana-appindicator3-dev`（StatusNotifierItem 协议）；部分 GNOME 桌面默认未安装 AppIndicator 扩展时托盘图标不可见，因此**Linux 端关闭主窗口默认不得静默最小化到无图标后台**（需先检测或提供「最小化到托盘」开关，默认关闭主窗即退出或显式提示）。

#### D. 系统级截屏与选区标注可行方案

实测 Rust 截屏生态可见明显代际更替：旧包 `screenshots 0.8.10` 自 `2024-03-01` 起已停更近三年，原作者已全面转向继任者 **`xcap 0.11.0`**（`2026-12-22` 发布，90 天下载 `183 万`）。

- **推荐实现架构（「Rust 原生抓屏 + 透明全屏覆盖窗 + 前端 Canvas 标注」）**：
  1. 员工触发全局截屏快捷键 ➔ Rust 调用 `xcap::Monitor::all()` 捕获目标显示器全屏物理像素图（或按鼠标所在屏幕 `Monitor::from_point`），编码为内存 PNG/RGBA 并通过自定义协议或字节流传递；
  2. Rust 在对应显示器物理坐标创建一个**无边框、置顶、全屏、不可进入任务栏的覆盖窗**（`decorations: false`, `always_on_top: true`, `skip_taskbar: true`），背景铺设刚才冻结的静态截屏帧（瞬间“定格屏幕”，防止动态内容闪烁）；
  3. 前端在覆盖窗内用 `<canvas>`（2D Canvas 或轻量 Konva/原生矢量层）完成框选裁剪、矩形/箭头/马赛克/文字标注；
  4. 员工确认后直接经 `tauri-plugin-clipboard-manager` 写入系统剪贴板、经 `tauri-plugin-fs`/`dialog` 另存为 PNG，或一键上传至后端附件/工单接口。
- **三大跨平台硬边界（来源：`nashaofu/xcap` 官方 README 与 OS 规范）**：
  - **Windows DPI 坐标换算**：`xcap` 返回物理像素尺寸，WebView DOM 事件为逻辑像素，选区裁剪坐标必须乘以 `window.scaleFactor()`；Windows 10/11 建议开启 `xcap` 的 `wgc` feature（Windows Graphics Capture）提升多屏 HDR 兼容性。
  - **macOS 录屏权限强制门禁**：macOS 10.15+（及 macOS 15 Sequoia 周期性复审机制）无「屏幕录制」权限时 `xcap` 只能截出空桌面/纯壁纸。须在截屏前通过 **`tauri-plugin-macos-permissions 2.4.0`**（`2026-12-21`）检测 `checkScreenRecordingPermission()`，未授权时引导跳转系统设置并提示重启应用生效。
  - **Linux Wayland 降级边界**：`xcap` 官方 README 明确标注 Linux X11 为 `✅`、Linux Wayland 为 `⛔`（GNOME/KDE 可走 compositor API，其余 Wayland 合成器须走 XDG Desktop Portal 弹窗让用户手动授权选屏）。因此在 Linux Wayland 环境下截屏标注能力定义为**尽力降级**（非一等公民承诺）。

#### E. 本机打印机枚举与 PDF 原生打印方案对比

Tauri v2 核心不内置打印模块。经实证排查 4 条技术路线，结论如下：

| 方案 | 版本与活跃度（`2026-12-29`） | 工作机制 | 核心优点 | 硬伤 / 避坑警示 |
| :--- | :--- | :--- | :--- | :--- |
| **WebView `window.print()` + 系统默认 PDF 阅读器** | Tauri 内置 + `tauri-plugin-opener 2.7.3` | HTML 凭证走 `window.print()` 唤起 OS 原生打印预览；服务端 PDF 落临时文件交 `opener` 调用系统默认阅读器打印 | 零额外 Rust 依赖、三端 100% 稳定、支持用户可视化选打印机/双面/缩放 | 无法实现“应用内枚举打印机下拉框 + 一键静默直打 PDF”（不适合高频批量打单/凭证静默出纸） |
| **社区插件 `tauri-plugin-printer`** | `2.1.0` (`2026-12-24`) · **90 天仅 331 次下载** | Windows 走 `Windows.Data.Pdf` + Win32 GDI + Print Spooler；macOS 走 `PDFKit` + CUPS；零外挂二进制 | 技术路线正确（零 Ghostscript/Pdfium 体积税），支持列打印机/查能力/打 PDF/管队列 | **极早期单人维护（90 天 331 次下载）**，社区验证度极低，存在断更或供应链风险；不支持 Linux |
| **Rust `printers` crate** | `2.3.0` (`2026-02-06`) · 90 天下载 4.66 万 | 封装 Unix CUPS 与 Windows WinSpooler 枚举与发任务 | 枚举打印机列表轻量稳定 | **一手 README 实证硬伤**：对非原生支持 PDF Direct Print 的普通 GDI 打印机光栅化 PDF 时，**强依赖宿主机外部安装并配置在 PATH 中的 Ghostscript (`gswin64c.exe`/`gs`)**，B 端员工电脑无法预置 |
| **内嵌 `pdfium-render` + OS Spooler** | `0.9.8` (`2026-12-19`) · 90 天下载 263 万 | 捆绑 Chromium Pdfium 动态库渲染 PDF 页面为位图后送 GDI/CUPS | 渲染保真度最高、跨三端一致 | 需按平台与架构随包分发 `pdfium.dll`/`libpdfium.dylib`/`libpdfium.so`（约 5~8MB）并自行维护上游预编译二进制同步与 LGPL/Apache 依赖声明 |

- **综合落地建议**：
  - **基础形态（零依赖风险）**：审批单/业务单据优先使用专用打印视图 + `@media print` + `window.print()`，外部 PDF 文件提供应用内 `pdfjs-dist` 预览 + 「调用系统打印/打开」按钮。
  - **进阶形态（若下游功能盘点确认纳入“选择本机打印机 + 静默/一键打印 PDF”）**：借鉴 `tauri-plugin-printer` 的 OS 原生无外挂路线，**在自有 Rust 模块中编写薄打印适配层**（不强绑低下载量第三方插件）：
    - **macOS / Linux**：直接调用系统内置 CUPS（`lpstat -p -d` 枚举打印机，`lp -d <printer> -n <copies> <pdf_path>` 原生投递 PDF，CUPS 内置 PDF 过滤管线，零外部依赖）；
    - **Windows**：通过官方 `windows` crate 调用 WinRT `Windows.Data.Pdf.PdfDocument` 将 PDF 页光栅化为内存位图，经 Win32 GDI `StartDoc`/`StartPage`/`StretchDIBits` 直送指定打印机 Spooler（系统自带 Win10/11 运行时，零 Ghostscript、零 Pdfium 体积增量）。

---

## 二、Vue 3.5 vs React 19 桌面渲染层深度客观对比（永久豁免 `ateng-ui`）

> 顶层基线已锁定 `ateng-solid-desktop` **永久不引入 `ateng-ui`（`@atengk/*`）**，目标视觉基因为 **Linear / Raycast 风格的现代桌面原生效率风**（`Precision Slate & Cobalt` `#1D4ED8` + 自定义无边框标题栏 + 深浅色自适应 + 键盘优先）。以下对两条完整现代栈进行一手实证横向对比。

### 2.1 两条现代桌面效率风完整推荐技术栈与实测生态体量

> 全部版本、发布日期与 30 天下载量均实测采自 `registry.npmjs.org` 与 `api.npmjs.org`（`2026-12-29`）。

| 技术分层 | Vue 3.5 现代桌面栈（实测版本 · 30d 下载） | React 19 现代桌面栈（实测版本 · 30d 下载） | 共享构建与样式底层（实测版本） |
| :--- | :--- | :--- | :--- |
| **核心框架** | `vue 3.5.48` (`2026-12-18` · **1.19 亿**) | `react 19.3.1` + `react-dom 19.3.1` (`2026-10-14` · **12.44 亿**) | `vite 8.4.6` (`2026-12-24`)<br>`typescript ~6.0.3` (ESLint 兼容锁定) |
| **Vite 编译插件** | `@vitejs/plugin-vue 6.1.2` (`2026-12-18`) | `@vitejs/plugin-react 6.4.0` (`2026-12-22`，支持 `oxc` 与 `babel-plugin-react-compiler 1.0.0`) | `tailwindcss 4.3.5`<br>`@tailwindcss/vite 4.3.5` |
| **Headless 原语 + Copy-Own UI** | **`reka-ui 2.13.1`** (`2026-12-26` · **1,562 万**)<br>**`shadcn-vue 2.9.0`** (`2026-10-28` · **63 万**) | **`shadcn 4.24.1`** (`2026-12-04` · **8,107 万**)<br>原语二选一：**`@base-ui/react 1.10.0`** (`2026-12-18` · **1.50 亿**，CLI 默认) 或 **`radix-ui 1.10.1`** (`2026-12-27` · **1.33 亿**) | 均采用 Tailwind v4 CSS-first `@theme inline` + `clsx` + `tailwind-merge` + `class-variance-authority` |
| **全局命令面板** | `shadcn-vue` Command（基于 `reka-ui` Listbox/Combobox）+ 可选中文拼音/模糊匹配 | **`cmdk 1.1.1`** (`2025-03-14` · **2.20 亿**) 包装为 `shadcn/ui` Command | 两者在中文拼音/首字母检索时均需自定义过滤函数 |
| **状态管理与服务端缓存** | `pinia 4.1.1` (`2026-12-16` · **3,346 万**)<br>`@tanstack/vue-query 5.109.0` (`2026-12-27` · **587 万**) | `zustand 5.1.1` (`2026-12-22` · **4.31 亿**)<br>`@tanstack/react-query 5.109.0` (`2026-12-27` · **4.14 亿**) | 客户端本地态与远端查询缓存职责分离 |
| **路由** | `vue-router 5.7.7` (`2026-12-24`) | `react-router 8.5.5` (`2026-12-16`) 或 `@tanstack/react-router 1.172.1` (`2026-12-23`) | Hash 路由适配 Tauri 多窗口单 Bundle 复用 |
| **快捷键与工具集** | **`@vueuse/core 15.1.0`** (`2026-11-23` · **9,234 万**，内置 `useMagicKeys` 等全家桶) | `react-hotkeys-hook 5.4.0` (`2026-11-09`) / `tinykeys 4.0.1` (`2026-09-25`) | 配合 Rust `tauri-plugin-global-shortcut` 分管应用内/系统级快捷键 |
| **图标 / 轻提示 / 动效** | `lucide-vue-next 1.0.0` (`2026-03-23`)<br>`vue-sonner 2.1.0` · `motion-v 2.15.0` | `lucide-react 1.96.0` (`2026-12-23`)<br>`sonner 2.0.8` · `motion 15.0.3` | 视觉风格高度一致（线性 1.5px 描边图标 + 克制动效） |
| **虚拟列表 / 表格** | `@tanstack/vue-virtual 3.14.5` (**3,219 万**)<br>`@tanstack/vue-table 9.3.8` | `@tanstack/react-virtual 3.15.5` (**2.07 亿**)<br>`@tanstack/react-table 9.3.8` | TanStack 底层 headless 内核完全同源同步发版 |
| **富文本 / Markdown 便签** | `@tiptap/vue-3 3.35.3` (`2026-12-18` · **1,323 万**) | `@tiptap/react 3.35.3` (`2026-12-18` · **1.49 亿**) | 均基于 ProseMirror，Markdown 快捷输入与协作扩展一致 |
| **拖拽排序 / 跨区交互** | `@atlaskit/pragmatic-drag-and-drop 4.0.2` (**1,603 万**) 或 `vue-draggable-plus 0.6.1` (**210 万**) | `@atlaskit/pragmatic-drag-and-drop 4.0.2` (**1,603 万**) 或 `@dnd-kit/react 0.5.4` (**1,385 万**；注 `@dnd-kit/core 6.3.1` 停留在 `2024-12`) | **跨框架现代首选 `pragmatic-drag-and-drop`**（原生 HTML5 DnD，天然兼容外部文件拖入与极小体积） |
| **PDF 预览** | `pdfjs-dist 6.5.438` (`2026-11-01`) | `pdfjs-dist 6.5.438` (`2026-11-01`) | 纯 JS/Canvas 核心，双方无生态差距 |
| **单测与类型检查** | `vitest 5.1.2` + `@vue/test-utils 2.6.0` + `happy-dom 21.0.4` + `vue-tsc 3.4.5` | `vitest 5.1.2` + `@testing-library/react 16.3.3` + `happy-dom 21.0.4` + 原生 `tsc --noEmit` | 共享 `@tauri-apps/api/mocks` IPC 离线模拟体系 |

### 2.2 八大核心维度深度客观对比矩阵

| 评估维度 | Vue 3.5 + Reka UI / shadcn-vue | React 19 + shadcn/ui + cmdk | 客观优劣与实证判定 |
| :--- | :--- | :--- | :--- |
| **1. 运行时体积与多窗口内存** | 核心运行库 ~18–22 KB (min+gzip)；Vue 3.5 重构响应式系统后内部内存占用降低约 56%，细粒度依赖追踪减少长驻窗口 GC 压力 | 核心运行库 ~32–40 KB (min+gzip)；纯本地 WebView 无法利用 React Server Components (RSC)；React Compiler 1.0 已消除大部分手动 `useMemo` 样板，但 Fiber 树基线堆略高 | **Vue 3.5 小幅胜出**。需客观指出：Tauri 多窗口的最大内存开销是 OS WebView 实例本身（约 30–80MB/窗），框架差异属于次要量级，单 Bundle 路由 + Hide/Show 复用才是降内存的关键 |
| **2. 命令面板与键盘优先体系** | `shadcn-vue` 基于 `reka-ui` Listbox/Combobox 封装 Command，配合 `@vueuse/core` `useMagicKeys` 一站式管理焦点与组合键 | `cmdk 1.1.1` 为 Linear/Raycast 范式事实标准，原生自带模糊评分、分组与无障碍键盘导航，配合 `react-hotkeys-hook` / `tinykeys` | **React 19 略胜**（`cmdk` 原生打磨度极高）；但面向中文企业办公（拼音/首字母/工单号/多实体聚合），两侧最终均需自写统一搜索索引与结果排序逻辑，差距显著收敛 |
| **3. 桌面组件生态与参考模板密度** | `reka-ui` 单源统一无分裂，API 贴合 Vue 模板习惯；但 `shadcn-vue` 30d 下载（63 万）仅约上游 React `shadcn`（8,107 万）的 1/128，前沿桌面 Block 和 `lucide-vue-next` 发版略滞后 | `shadcn/ui` v4 处于绝对上游主导地位（30d 下载 8,107 万），Tauri v2 开源现代桌面参考项目与 Linear 风格社区组件块绝大多数以 React 首发；需在 Base UI 与 Radix UI 间二选一锁死避免混用 | **React 19 显著胜出**。若追求高频拿来即用的前沿桌面 UI Block，React 是上游真源 |
| **4. 复杂交互生态（拖拽/虚拟列表/PDF/Markdown）** | TanStack Virtual/Table/Query、Tiptap v3、PDF.js、Pragmatic DnD 均提供一等官方同步包 | TanStack Virtual/Table/Query、Tiptap v3、PDF.js、Pragmatic DnD 均提供官方同步包；旧 `@dnd-kit/core` 停更而 `@dnd-kit/react 0.5.x` 尚在演进 | **基本平手**。桌面效率工作台的核心硬核交互件几乎全由框架无关或双端同步的底层库承担 |
| **5. Tauri 异步事件与生命周期避坑** | `onMounted` / `onUnmounted` 生命周期语义单一稳定，注册 Tauri `listen()`/`onDragDropEvent()` 不存在开发态双挂载竞态 | `React.StrictMode` 在开发态对 `useEffect` 强制执行「挂载→卸载→再挂载」，若未写好异步 `let cancelled = false; const unlisten = await listen(...)` 防呆守卫，**极易导致重复监听触发两次 Toast/弹窗或句柄泄漏** | **Vue 3.5 更省心**；React 需在工程基线中封装专用 `useTauriEvent` Hook 统一兜底 |
| **6. TypeScript 静态检查与 AI Agent 编码体验** | 需额外维护 `vue-tsc 3.4.5` 与 `.vue` SFC 模板编译器（`vue-eslint-parser`）；但在 `ateng-solid` 仓库中已有成熟范式 | 原生 `tsc --noEmit` 直检 `.tsx`，零额外 SFC 编译桥接层，TSX 组合函数与泛型高阶组件对 AI Agent 静态推导极为顺畅 | **React 19 在编译链纯度上略优**，Vue 3.5 胜在模板与样式视觉可读性直观 |
| **7. 离线单测体验** | `Vitest` + `@vue/test-utils` + `@tauri-apps/api/mocks`，与 `admin-web`/`mp` 现有单测基础设施 100% 同构 | `Vitest` + `@testing-library/react` + `@tauri-apps/api/mocks`，测试行为导向、生态资料极丰富 | **平手**，两者在 Vitest + `happy-dom` + `mockIPC` 下均能毫秒级离线执行 |
| **8. `ateng-solid` 全端工作区战略权衡** | 现有 `admin-web`、`admin-web-vben`、`mp` 全为 Vue 3 + TS Strict + Pinia + Vitest；继续用 Vue 3.5 **零跨仓心智切换成本**，单人/小团队及开源维护者维护全栈压力最低 | 成为 `ateng-solid` 全端体系中**首个 React 19 官方端**，显著拓展对 React 开发者群体的开源吸引力，并为未来 `portal-web` 储备 React 工程模板；但永久增加一套前端 Lint/Test/Hook 规范维护面 | **核心战略分岔点**：取决于工作区优先级是「极致统一低维护税」还是「多生态版图覆盖」 |

### 2.3 Tauri v2 多窗口架构共性最佳实践（框架无关）

无论渲染层选定 Vue 3.5 还是 React 19，面向「主工作台窗口 + 全局命令面板浮窗 + 托盘快捷弹层」的多窗口设计均须遵循以下经一手验证的 Tauri v2 工程范式：

1. **单前端 Bundle + 多入口 Hash 路由复用**：避免为每个小浮窗单独打包多套重复的框架与 Tailwind 产物；统一构建单一前端包，在 `tauri.conf.json` 或动态构建窗口时分别指向 `index.html#/main`、`index.html#/spotlight`、`index.html#/tray-popover`（配合路由级懒加载，浮窗仅挂载极简子路由树，冷启动耗时压至 50ms 内）。
2. **辅助窗常驻 Hide/Show 生命周期（禁反复销毁重建）**：命令面板浮窗与托盘弹层在应用 `.setup()` 中以 `"visible": false` 预创建或首次触发后驻留，失焦（`WindowEvent::Focused(false)`）或按 `Esc` 时仅执行 `.hide()` 而非销毁，响应全局快捷键与托盘点击可达到原生应用级的瞬时呼出体验。
3. **防首帧闪烁与几何记忆隔离**：主窗在 `tauri.conf.json` 中初始设为 `"visible": false`，由 `tauri-plugin-window-state` 静默恢复多屏坐标/尺寸后再显式 `show()`；命令面板与托盘弹层禁止纳入 `window-state` 持久化，始终在唤出瞬间按当前鼠标所在屏幕中心或 `tauri-plugin-positioner` 托盘锚点动态定位。
4. **跨窗口状态同步单一真源在 Rust**：各 WebView 窗口拥有独立 JS 内存堆，Pinia / Zustand 实例无法跨窗口直通。**唯一可靠真源应放在 Rust 托管状态（`tauri::State` + SQLite）**：任一窗口变更认证态、租户切换、主题模式或待办数据时，调用 Rust Command 落态，再由 Rust 通过 `app.emit("solid://state-changed", payload)` 或 `emit_to("main", ...)` 广播轻量化事件通知其他存活窗口刷新本地 Store / 使 TanStack Query 缓存失效。

### 2.4 渲染层客观选型建议（供下游 Grilling #396 拍板）

- **默认首选（工程稳健与全仓统一导向）：Vue 3.5（`vue 3.5.48` + `reka-ui 2.13.1` + `shadcn-vue 2.9.0` + `tailwindcss 4.3.5` + `pinia 4.1.1` + `@vueuse/core 15.1.0` + `@tanstack/vue-query` / `vue-virtual` + `@tiptap/vue-3`）**
  - **适用前提**：以降低 `ateng-solid` 六子仓长期演进与白标维护心智为最高优先级，最大化复用既有 Vue 3 + Pinia + Vitest 团队与 AI Agent 经验，同时依靠 `reka-ui` + `shadcn-vue` + 自定义 `Precision Slate & Cobalt` Tokens 完全达成 Linear/Raycast 现代桌面质感，彻底不引入 `ateng-ui`。
- **战略备选（桌面生态极致红利与首个 React 样板导向）：React 19（`react 19.3.1` + `shadcn 4.24.1` [锁定 `radix-ui 1.10.1` 或 `@base-ui/react 1.10.0` 其一] + `cmdk 1.1.1` + `tailwindcss 4.3.5` + `zustand 5.1.1` + `@tanstack/react-query` / `react-virtual` + `@tiptap/react`）**
  - **适用前提**：明确希望借助桌面端为 `ateng-solid` 开源体系补齐首个 React 19 一等样板、直接复用上游最丰富的 `shadcn/ui` + `cmdk` 桌面交互资产，并愿意接受工作区并行维护 Vue + React 两套前端规范以及封装 `StrictMode` 安全的 Tauri 事件监听层。

---

## 三、离线自动化测试与跨平台 GitHub Actions CI/CD 路径

### 3.1 离线分层测试与静态质量门禁（零公网、零 GUI 依赖）

面向 `ateng-solid`「离线可测 + 推送前全量门禁」治理约束，Tauri v2 桌面端建议建立**前后端双轨离线四层验证金字塔**：

| 层级 | 执行命令 | 工具与隔离机制 | 验证覆盖范围 | 运行环境要求 |
| :--- | :--- | :--- | :--- | :--- |
| **L1 前端静态门禁** | `pnpm typecheck && pnpm lint` | `vue-tsc --noEmit`（或 `tsc --noEmit`）+ `eslint 10.17.0` + `typescript-eslint 8.79.0` | TypeScript Strict 类型契约、规则合规、禁止直接裸调未封装 `invoke` | 纯 Node，本机与任意 CI 秒级通过 |
| **L2 前端离线单测** | `pnpm test` (`vitest run`) | **`vitest 5.1.2` + `happy-dom 21.0.4` + `@tauri-apps/api/mocks`** | 业务 Store、API 请求适配器、命令面板检索过滤、窗口交互组件；通过 `mockIPC(handler, { shouldMockEvents: true })` 模拟 Rust Command 与事件广播，`mockWindows('main', 'spotlight')` 模拟多窗口，`afterEach(() => clearMocks())` 强制清桩防用例串扰 | 纯 Node，**零 WebView、零 Rust、零网络** |
| **L3 Rust 静态与核心单测** | `cargo fmt --check`<br>`cargo clippy --all-targets -- -D warnings`<br>`cargo test` | Rust 工具链 + **`tauri` `test` feature（`tauri::test::mock_builder` + `MockRuntime`）** + `rusqlite` `:memory:` 内存库 | ① 纯业务逻辑（配置解析、同步冲突合并、安全路径校验）；② `rusqlite` SQL 迁移与 FTS5 全文检索真实执行；③ 使用 `tauri::test::mock_builder()` 与 `tauri::test::get_ipc_response()` 在无原生 WebView 条件下端到端校验 `#[tauri::command]` 序列化、参数校验与状态流转 | 需本机已装 MSVC（Windows）或 CI Runner；**Linux `cargo test` 采用 `MockRuntime` 时无需启动图形界面**（注：编译链接 `tauri` 仍需系统装好 `libwebkit2gtk-4.1-dev` 动态库头文件） |
| **L4 后端真连契约验证（可选）** | 根仓 `e2e/` 复用本地后端 `127.0.0.1:28100` | 复用既有 `ADR-0011` 根仓 `e2e/` 测试架构 | 验证桌面端消费 `/admin/**` + `satoken-admin`（`deviceType = DESKTOP`）登录、踢人互不干扰、业务增删改查及离线协议替身闭环，不强求 CI 启动真桌面窗口 | 本地或 `ubuntu-latest` 集成流水线 |

### 3.2 桌面端 WebDriver / UI 端到端自动化边界

1. **历史痛点已迎来关键转折**：
   - Tauri 官方传统 **`tauri-driver 2.2.0`** 基于外部 OS WebDriver（Windows `msedgedriver`、Linux `WebKitWebDriver`），由于 Apple 从未在桌面端提供针对 `WKWebView` 的 `safaridriver`，**`tauri-driver` 长期不支持 macOS**。
   - **2026 年最新突破**：WebdriverIO 官方与社区已发布 **`@wdio/tauri-service 2.0.0`**（`2026-12-19`，30d 下载 `65.7 万`）+ **`tauri-plugin-wdio-webdriver 2.0.0`**（crates.io 近期下载 `58.2 万`），采用**应用内嵌 W3C WebDriver 服务（`driverProvider: 'embedded'`）** 绕过缺失的外部原生驱动，**首次原生打通 Windows + macOS + Linux 三端真实 WebView 自动化测试**。
2. **引入边界与安全红线**：
   - **严格隔离生产包**：`tauri-plugin-wdio-webdriver` 会监听本地 HTTP 自动化端口，**必须声明为 `optional = true` 并通过 `#[cfg(all(debug_assertions, feature = "webdriver"))]` 门控**，严禁打入正式发布包。
   - **Node 版本约束**：实测 `@wdio/tauri-service 2.0.0` 的 `engines.node` 为 `>=22.23.4 <23 || >=24.22.1 <25 || >=26.12.1`（本机当前 `v22.19.0` 略低，CI 用 `node-version: 22` 会拉取最新 22.x 满足）。
   - **CI 成本与定位建议**：桌面真窗口 WebDriver 测试在 Linux 需套壳 **`xvfb-run -a`**（macOS `macos-latest` 与 Windows `windows-latest` 自带图形用户会话可直接跑），但因单次编译调试包 + 启动 WebView 耗时与 macOS 10× 计费较高，**建议定位为可按需触发的 Release / 冒烟 E2E 能力（或归口根仓 `e2e/` 独立切片），不作为每次小改提交的阻塞门禁**。

### 3.3 GitHub Actions 跨平台构建、缓存与签名发布路径

#### A. 运行器矩阵、Linux 依赖与缓存最佳实践

| 平台目标 | 推荐 GitHub Runner | 关键系统依赖与打包参数 | 实证坑点与缓存加速策略 |
| :--- | :--- | :--- | :--- |
| **Windows (x64)** | `windows-latest` | 预装 MSVC、Windows SDK 与 WebView2，无需 `choco` 补装；产物推荐 **NSIS (`.exe`)**（主推，支持无 UAC 自动更新）+ 可选 MSI | 用 `Swatinem/rust-cache@v2` 配 `workspaces: './src-tauri -> target'` + `pnpm/action-setup` + `actions/setup-node` `cache: 'pnpm'`，冷编译约 6–10 分钟，命中缓存可压至 2–3 分钟 |
| **macOS (Apple Silicon + Intel)** | `macos-latest`（ARM64 宿主机） | 分别加装 Rust target `aarch64-apple-darwin` 与 `x86_64-apple-darwin`，支持分别产出双架构 `.dmg` + `.app.tar.gz` 或通用包 `--target universal-apple-darwin` | **成本控制关键**：macOS Runner 计费倍率约为 Linux 的 **10×**。日常 PR 仅在改动 `src-tauri/**`、推送 `main`/Tag 或手动 `workflow_dispatch` 时触发全量打包，避免每次前端文档/样式 PR 空耗 macOS 配额 |
| **Linux (x64 AppImage / deb)** | **`ubuntu-22.04`**（优于 `ubuntu-24.04`） | Tauri v2 强制使用 **WebKit2GTK 4.1 (`libsoup3`)**，必须安装：<br>`libwebkit2gtk-4.1-dev libappindicator3-dev librsvg2-dev patchelf xdg-utils build-essential curl wget file libssl-dev` | **Runner 版本避坑**：虽然 `ubuntu-24.04` 也提供 `libwebkit2gtk-4.1-dev`，但 **`ubuntu-22.04` 拥有更低基线的 GLIBC（2.35 vs 2.39）**，打出的 `.AppImage` 可向前兼容 Ubuntu 22.04/24.04、Debian 12、Fedora 等更广泛 Linux 发行版，且规避 `linuxdeploy` 在新版系统库上的剥离兼容问题 |

#### B. 无签名构建、自签自动更新与商业签名/公证三档形态对比

开源脚手架与企业私有交付在证书成本上诉求截然不同，CI 流水线应通过环境变量存在性自动平滑切换三档形态（由 `tauri-apps/tauri-action@v1` 统一驱动）：

| 发布档位 | 所需凭据与成本 | Windows 行为（SmartScreen / SAC） | macOS 行为（Gatekeeper / Notarization） | 自动更新（`latest.json`）能力 | 适用场景 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **纯开源无证书 CI 构建** | **零外部密钥**（仅 `GITHUB_TOKEN`） | 弹出蓝色 SmartScreen「Windows 已保护你的电脑」，可点「更多信息 → 仍要运行」绕过（Win11 开启 Smart App Control 严格模式会拦截） | 经浏览器下载后带 `com.apple.quarantine` 隔离属性，**Gatekeeper 直接报「已损坏/无法验证开发者」拦截**，需用户手动在终端执行 `xattr -rd com.apple.quarantine` 或右键/系统设置放行 | 关闭（不设 `TAURI_SIGNING_PRIVATE_KEY`，`createUpdaterArtifacts: false`） | 开源仓库日常 PR 验证、开发预览包（Artifact 下载）、无证书社区开发者本地自构建 |
| **社区免费自签更新密钥（无商业代码签名）** | 仅需免费生成的一对 Tauri Ed25519 更新密钥（`TAURI_SIGNING_PRIVATE_KEY` 存 GitHub Secrets，公钥入 `tauri.conf.json`） | 首次安装仍弹 SmartScreen；**安装后应用内增量更新经 Ed25519 验签可闭环**（NSIS per-user 生效） | 首次手动放行安装后，**注意：未做 Apple 代码签名的 `.app` 在热更新替换后可能再次触发 Gatekeeper 拦截或导致 Keychain 重复授权** | **Windows / Linux AppImage 可用**，macOS 体验受限 | 开源社区内测、内网受控分发（配企业 MDM/白名单信任） |
| **企业生产级正式签名 + macOS 公证** | ① Apple Developer 账号（\$99/年）：`APPLE_CERTIFICATE` (`.p12` Base64)、`APPLE_CERTIFICATE_PASSWORD`、`APPLE_SIGNING_IDENTITY`、`APPLE_ID`、`APPLE_PASSWORD`（App 专用密码）、`APPLE_TEAM_ID`；<br>② Windows 签名：推荐 **Azure Trusted Signing**（云原生免实体 HSM 加密狗，通过 `signCommand` 接入）或传统 OV/EV 云 HSM 证书；<br>③ Tauri 更新私钥 | 经 Authenticode 签名；随装机量积累或提交微软恶意软件分析后彻底消除 SmartScreen 警告，兼容 Win11 Smart App Control | Tauri CLI 自动调用 `codesign` 签名 + `notarytool` 异步上传 Apple 公证服务 + `stapler` 离线装订票据，**Gatekeeper 零弹窗丝滑双击安装与无感静默更新** | **三端完整生产级闭环**（`tauri-action@v1` 自动上传 `.nsis.zip`/`.exe`、`.app.tar.gz`、`.AppImage`、`.sig` 并合成单一 `latest.json`） | 企业正式对外/对内规模化生产分发 |

---

## 四、给下游决策议题（#396 / #397 等）的关键输入与待决项

本实证调研已扫清 Tauri v2 工程与生态层面的核心不确定性，向下游架构决策交接以下 5 项明确输入：

1. **渲染框架拍板输入（交 #396）**：已呈现 **Vue 3.5（首选：全仓统一 + 轻量稳定）** vs **React 19（备选：上游 `shadcn/ui`+`cmdk` 生态红利 + 首个 React 样板）** 的完整事实矩阵，待在 Grilling 中结合维护策略最终拍板。
2. **数据与安全基线收敛输入（交 #396 / #397）**：建议直接锁定 **`keyring 4.2.0`** 作为高敏登录凭据存储、**Rust `rusqlite 0.44.0` (`bundled` + WAL + FTS5)** 作为 Local-First 本地数据库、**`tauri-plugin-http 2.10.0`（开启 `rustls-tls-native-roots`）** 作为企业内网安全 HTTP 通道、**`tauri-plugin-store 2.5.1`** 作为轻量非敏配置存储。
3. **截屏与原生打印纳入深度决策点（交 #394 / #396）**：
   - 截屏标注（`xcap 0.11.0` + 透明覆盖窗 Canvas + `tauri-plugin-macos-permissions 2.4.0`）在 Windows + macOS 均已证实完全可行，Linux Wayland 降级处理；
   - 打印能力需明确是否仅需「WebView `window.print()` + 系统打开 PDF」基础档，或纳入「Rust 薄封装 macOS CUPS + Windows `Windows.Data.Pdf`/GDI 静默选打印机直打 PDF」进阶档（避免引入低活跃度 `tauri-plugin-printer` 或依赖外装 Ghostscript 的 `printers`）。
4. **本地编译环境前置提示**：Windows 开发机在真正启动 `ateng-solid-desktop` 建仓编码前，需补装 **Visual Studio Build Tools（MSVC C++ 工具集）** 以提供 `link.exe`；若未来引入 `@wdio/tauri-service 2.0.0`，本地 Node 需从 `v22.19.0` 升级至 `>=22.23.4`（或仅在 CI 执行）。
5. **开源分发与签名边界收敛（交 #396 / 蓝图收口）**：脚手架默认提供渐进式 CI 工作流模板——未配置商业 Secrets 时自动执行无证书开源构建确保绿灯跑通，填入对应 Secrets 后自动激活 Ed25519 更新签名与 Apple 公证 / Windows 代码签名，兼顾零商业证书的开源社区与企业规模化生产签发。

---

## 五、参考一手来源清单

- **Tauri v2 官方文档与仓库**：
  - 官方文档首页与插件指南：`https://v2.tauri.app/plugin/`
  - 系统托盘 `TrayIconBuilder` 文档：`https://v2.tauri.app/learn/system-tray/`
  - 前端 `mockIPC` 与 Rust `MockRuntime` 测试文档：`https://v2.tauri.app/develop/tests/`
  - WebDriver 与 WebdriverIO 端到端测试文档：`https://v2.tauri.app/develop/tests/webdriver/`
  - 分发、代码签名（Windows / macOS Notarization）与自动更新：`https://v2.tauri.app/distribute/`
  - 核心仓库与插件真源：`https://github.com/tauri-apps/tauri`、`https://github.com/tauri-apps/plugins-workspace`、`https://github.com/tauri-apps/tauri-action`、`https://github.com/tauri-apps/create-tauri-app`
- **Rust 原生生态一手真源（`crates.io` 与官方仓库）**：
  - `tauri` (`2.13.1`) / `tauri-build` (`2.8.1`) / `tray-icon` (`0.29.0`)：`https://crates.io/crates/tauri`
  - `keyring` (`4.2.0`)：`https://github.com/open-source-cooperative/keyring-rs`
  - `rusqlite` (`0.44.0`)：`https://github.com/rusqlite/rusqlite`
  - `xcap` (`0.11.0`) / 已停更 `screenshots` (`0.8.10`)：`https://github.com/nashaofu/xcap`
  - `tauri-plugin-macos-permissions` (`2.4.0`)：`https://github.com/ayangweb/tauri-plugin-macos-permissions`
  - `printers` (`2.3.0`)：`https://github.com/talesluna/rust-printers`
  - `tauri-plugin-printer` (`2.1.0`)：`https://github.com/alfianlensundev/tauri-plugin-printer`
  - `pdfium-render` (`0.9.8`)：`https://github.com/ajrcarey/pdfium-render`
  - `tauri-plugin-wdio-webdriver` (`2.0.0`)：`https://crates.io/crates/tauri-plugin-wdio-webdriver`
- **前端渲染与测试生态一手真源（`npmjs.org` 与官方文档）**：
  - Vue 生态：`https://vuejs.org/`、`https://reka-ui.com/`、`https://www.shadcn-vue.com/`、`https://pinia.vuejs.org/`、`https://vueuse.org/`
  - React 生态：`https://react.dev/`、`https://ui.shadcn.com/`、`https://base-ui.com/`、`https://www.radix-ui.com/`、`https://cmdk.paco.me/`、`https://zustand.docs.pmnd.rs/`
  - 共享生态：`https://tailwindcss.com/`、`https://vite.dev/`、`https://vitest.dev/`、`https://tanstack.com/`、`https://tiptap.dev/`、`https://atlassian.design/components/pragmatic-drag-and-drop/`、`https://webdriver.io/`
- **本工作区关联真源**：
  - 工作区架构决策索引：[`../adr/README.md`](../adr/README.md)
  - 前置移动端一手调研参照：[`./phase4-app-flutter-stack-and-ecosystem.md`](./phase4-app-flutter-stack-and-ecosystem.md)
  - 既有前端子仓依赖基线：[`../../../ateng-solid-admin-web/package.json`](../../../ateng-solid-admin-web/package.json)、[`../../../ateng-solid-admin-web-vben/package.json`](../../../ateng-solid-admin-web-vben/package.json)、[`../../../ateng-solid-mp/package.json`](../../../ateng-solid-mp/package.json)
