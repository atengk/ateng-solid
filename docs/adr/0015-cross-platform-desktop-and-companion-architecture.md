# ADR-0015: 跨平台桌面工作台架构 (`ateng-solid-desktop`)、Tauri v2 + React 19 选型与多模块协同决策

- **状态**：`Accepted`（**全期工程交付与全仓 1:1 文档收口已完成**——架构蓝图、高保真交互原型套件、3 项上游纯通用底座议题 `B97`/`B98`/`C27` 及 [`Spec 13A`](../specs/phase5-spec13a-kernel-and-extensions-sync.md) ~ [`Spec 13E`](../specs/phase5-spec13e-workspace-e2e-and-customize.md)（[`#437`](https://github.com/atengk/ateng-solid/issues/437) / `T1 ~ T8`）均已在 `dev` 分支完成闭环交付；三平台打包签名与真机签收见 [`ateng-solid-desktop/docs/deployment.md`](../../ateng-solid-desktop/docs/deployment.md)，上游底座 `B90~B98`/`C26~C27` 正式发版与 `main` 锁版独立交接）
- **日期**：`2026-12-29`（修订：`2026-12-30`）
- **作者**：`Ateng`
- **关联模块**：`ateng-solid` 根工作区、[`ateng-solid-desktop`](../../ateng-solid-desktop/CONTEXT.md)、[`ateng-solid-server`](../../ateng-solid-server/CONTEXT-MAP.md)、[`ateng-solid-admin-web`](../../ateng-solid-admin-web/CONTEXT.md)、[`ateng-solid-admin-web-vben`](../../ateng-solid-admin-web-vben/README.md)、[`e2e`](../../e2e/README.md)（[`第五阶段架构蓝图`](../specs/phase5-desktop-blueprint.md) · [`Spec 13E`](../specs/phase5-spec13e-workspace-e2e-and-customize.md) · [`高保真桌面原型`](../prototypes/phase5-desktop/README.md) · [`ADR-0001`](./0001-polyrepo-workspace-and-contract-sync.md) · [`ADR-0004`](./0004-foundation-driven-framework-coevolution.md) · [`ADR-0005`](./0005-kernel-plus-pluggable-extensions.md) · [`ADR-0008`](./0008-scaffold-customization-and-agent-handoff.md) · [`ADR-0009`](./0009-unified-low-conflict-port-scheme.md) · [`ADR-0010`](./0010-dual-admin-web-vben-architecture.md) · [`ADR-0011`](./0011-workspace-dual-driven-e2e-testing.md) · [`ADR-0012`](./0012-container-delivery-and-dual-registry-release.md) · [`ADR-0014`](./0014-cross-platform-native-app-architecture.md)）

---

## 1. 背景与决策驱动

完成双轨 PC 管理后台与双端移动消费矩阵（`mp` + `app`）后，`ateng-solid` 启动第五阶段跨平台桌面端 **`ateng-solid-desktop`** 规划。经三路一线实证调研（[`Tauri v2 与渲染层调研`](../specs/_research/phase5-desktop-tauri-and-frontend-stack.md) · [`后端核心与多模块接缝调研`](../specs/_research/phase5-desktop-backend-and-foundation-seams.md) · [`工作区脚本、E2E 与脱壳 v1.5 调研`](../specs/_research/phase5-desktop-workspace-and-customize-seams.md)）与高保真交互原型验证，建仓前须锁定七项高反转成本的系统级架构决策：

1. **产品定位防同质内卷**：若将桌面端做成全量后台 CRUD 套壳，只会沦为维护第三套管理后台；必须确立发挥桌面系统原生能力的差异化定位，并允许桌面高频办公场景反向牵引后端补齐多个高价值企业模块。
2. **原生壳与渲染层战略抉择**：须在 Tauri v2 vs Electron（已于 `ADR-0014` 排除 Flutter Desktop）以及 Vue 3.5 vs React 19（明确彻底脱离 `ateng-ui`）之间做出长期选型，同时兼顾常驻托盘内存、原生安全模型与开源社区生态覆盖。
3. **CORS 阻断与 SSE 实时信道实证制约**：一手源码审计证实 `ateng-boot-web` 与 `ateng-cloud-gateway` 均硬编码仅放行 `http`/`https` Origin（直接 `403` 阻断 `tauri://localhost`），且 `ext-notice` 实为 SSE（原生 `EventSource` 无法携带 `satoken-admin` Header）；必须从传输层架构彻底根治而非弱化生产 CORS。
4. **本地存储隔离、离线同步与远程安全擦除**：多环境/多租户切换、离线便签/待办双向同步冲突与离职/丢机远程擦除若无清晰物理分库与防伪协议，极易导致数据串库或静默丢字。
5. **后端多模块演进与 Cloud 精简三壳约束**：在剩余 22 席菜单号段（`68000~89999`）与 71 席错误码段（`129000~199999`）空间内，须平衡功能丰满度、双轨管理端同步维护成本、Cloud 精简三壳守卫与 `ADR-0004` 底座零补丁红线。
6. **端口、双速 CI、零 GUI 测试与脱壳 `v1.5` 工程治理**：Tauri v2 强依赖固定 `devUrl`、无 macOS 官方 WebDriver、且含 Node + Rust 双工具链与四域标识约束，须在建仓前锁定全生命周期工程规范。

---

## 2. 核心决策（七大架构支柱）

### 2.1 产品定位与功能差异化边界

- **B 端企业员工桌面效率工作台（Employee Desktop Companion）**：面向内部员工（`sys_user`），复用 `/admin/**` + `satoken-admin`（借 `deviceType = DESKTOP` 隔离多设备会话），永久排除 `ext-ai`、全量管理后台 CRUD（含流程画布设计器）、重型 IM 音视频、C 端消费域（`ext-member`/`ext-mall`）及强行业耦合硬件串口。
- **纯内核 6 项常驻底盘 + 7 项零耦合扩展切片**：
  - 纯内核零扩展亦可独立运行：多环境 `Connection Profiles`、多态企业登录 + 6 位本机 PIN 离线锁屏（不引入原生生物识别桥接插件）+ 员工个人在线设备自管、自定义无边框标题栏/托盘常驻/三态主题双语、全局 `Spotlight` 命令面板与直达 Web 后台、纯本地截屏选区标注（`xcap 0.11`）、纯本地零上云剪贴板历史（`rusqlite` FTS5）；
  - 7 项扩展切片（`ext-desktop` / `ext-workspace` / `ext-notice` / `ext-workflow` / `ext-file` / `ext-document` / `ext-task-center`）之间零强制横向依赖，主窗口左侧 64px 导航轨在全扩展（7 项）与纯内核（3 项）间平滑收敛。
- **高风险原生能力深度锁定**：截屏标注在 Windows（`wgc` + DPI 换算）与 macOS（`tauri-plugin-macos-permissions` 录屏权限引导）作为一等公民完整落地，Linux Wayland 尽力降级；PDF 本机打印采用自有 Rust 层薄封装零外挂方案（macOS/Linux 直调内置 CUPS `lpstat`/`lp`，Windows 调 WinRT `Windows.Data.Pdf` + GDI Spooler），淘汰需外装 Ghostscript 的 `printers` 与极低活跃度社区插件。

### 2.2 Tauri v2 + React 19 技术选型与前端底座豁免

- **原生壳与目标平台**：锁定 **Tauri v2**（稳定线 `tauri 2.13.x`，`tauri-action@v1`），交付锁定 **Windows（x64）+ macOS（Apple Silicon / Intel）双一等公民**、**Linux（AppImage / deb）源码兼容与 CI 可构建**。
- **前端渲染框架终审锁定 React 19**：选定 **React 19**（`ateng-solid` 首个官方 React 端一等样板）+ **`shadcn/ui` v4（唯一锁定 `@base-ui/react`，严禁混用 `radix-ui`）** + `babel-plugin-react-compiler` + `tailwindcss v4`（独立前缀 `--solid-desktop-*`）+ `typescript ~6.0.3` + `HashRouter` + `zustand` + `@tanstack/react-query` + `cmdk` + `@tiptap/react` + `@atlaskit/pragmatic-drag-and-drop` + `pdfjs-dist`；通过 `src/bridge/events.ts` 唯一 `useTauriEvent` Hook 与 ESLint `no-restricted-imports` 根治 `React.StrictMode` 双挂载监听泄漏与裸调 IPC。
- **显式豁免 [`ADR-0004`](./0004-foundation-driven-framework-coevolution.md) 前端底座门禁**：`ateng-solid-desktop` 永久不引入 `ateng-ui`（`@atengk/*`），参照 `ADR-0010` / `ADR-0013` / `ADR-0014` 豁免前端 `ateng-ui` 试金石与 `yalc` 门禁（仍 100% 遵守跨端契约、编码注释与 1:1 文档保真规范）。

### 2.3 Rust 统一网络/SSE、多窗口模型与三层本地存储隔离

- **Rust 统一 HTTP/SSE 传输引擎**：原生运行态下全部业务 REST、大文件分片与 `ext-notice` SSE 长连接统一走 Rust 侧 `tauri-plugin-http`（显式启用 **`rustls-tls-native-roots` + `system-proxy`** 兼容企业内网自签 CA 与代理），彻底规避 `tauri://localhost` CORS 约束并保持后端 `prod` CORS 零松动；由 Rust 后台单点托管 SSE 长连接并向各存活窗口广播轻量化事件。
- **单 Bundle 4 类窗口 + Rust 单一状态真源**：单前端产物以多入口 Hash 路由驱动 `main`（`visible: false` 恢复几何防白闪）、`spotlight`（预热 Hide/Show、排除 `window-state`）、`tray-popover`（预热贴靠托盘锚点）与 `capture-overlay`（按需创建、用毕销毁）；全部共享态以 Rust `tauri::State` + SQLite 为唯一真源，经 `solid://state-changed` 跨窗广播。
- **三层本地存储物理隔离**：① **`keyring 4.2`** 仅存短凭据与 6 位 PIN 哈希（弃用重型 `stronghold`）；② **Rust 直调 `rusqlite 0.44`（`bundled` + WAL + FTS5）** 按 `(serverProfileId, tenantId, userId)` 物理分库（弃用前端拼 SQL 的 `tauri-plugin-sql`，支持 `129010` 一键物理销毁）；③ **`tauri-plugin-store 2.5`** 仅存非敏偏好。
- **对称无环分层与最小权限 Capability**：前端 `src/bridge/` ➔ `src/core/` ➔ `src/modules/ext-<id>/` ➔ `src/app/extension-wiring.ts` 与 Rust `src-tauri/src/{core,modules}/` 对称分层；Capability 按「窗口 × 扩展」拆分为独立 `capabilities/core-*.json` 与 `capabilities/ext-<id>.json`。

### 2.4 后端多模块协同演进、离线冲突与远程擦除闭环

- **内核多设备安全接缝**：新增 `X-Client-Device` / `X-Device-Id`（严禁复用 `X-App-Id` / `X-App-Key`），借 `sa-token.dynamic-active-timeout` 签发可配 `7d / 24h` 桌面长会话；MFA 二阶段透传设备信息；`ProfileController` 新增员工本人在线设备列表与精准下线；修正 `AuthService#logout` 仅在无剩余活跃会话时级联吊销 OAuth2 令牌家族。
- **新建双官方可插拔扩展（均挂 `cloud-system`、严守 `ADR-0005` 双层开关）**：
  - **`ateng-solid-ext-desktop`**（`68000~68999` / `129000~129999` / Flyway `280`）：平台统一发版（`platform_only = 1`、Tauri Updater 公开端点 `204`/`200` JSON）+ 租户隔离终端信任台账 + 防伪设备签名核验 `129010` 远程擦除与 `wipe-ack` 审计回执；
  - **`ateng-solid-ext-workspace`**（`69000~69999` / `130000~130999` / Flyway `290`）：`isTenantPackageGated = false`（经 `Spec 13B` 校准以保障全租户员工开箱可用），3+1 张强个人隔离表（`ext_ws_{note,todo,snippet}` 与单调游标表 `ext_ws_sync_cursor`）支持双向增量同步（轻量条目 LWW 墓碑优先、长文本便签冲突自动保留本机冲突副本）+ `system-api` 全员只读脱敏同事卡 + `common` `SolidGlobalSearchProvider` SPI 零 ES 6 源并发聚合检索。
- **既有扩展深度演进与联动**：`ext-file` 补断点续传查询/续签、同租户 `storage.copy` SHA-256 秒传、`ext_file_share` 受控外链（`/public/ext/file/share/**`）与 `/admin/ext/file/my/**` 个人快传库；`ext-document` 补打印预设与防重打印审计回执；联动补齐 `ext-notice` 游标/免打扰、`ext-task-center` 完成通知桥、`ext-workflow` 无表单快捷批量审批与 `ext-sso-server` 受控 `allow-custom-scheme-redirect`。
- **Cloud 三壳不变与双管理端最小同步**：2 条公开路径族全量纳入网关 `anonymous-only-paths` + 限流 + 三处路由同步；双轨管理端（`admin-web` / `admin-web-vben`）仅 1:1 同步 4 处精简治理面（在线会话设备筛选、`ext-desktop` 2 页、`ext-file` 外链 Tab、`ext-document` 打印预设折叠区）。

### 2.5 上游底座精准收敛（3 项纯通用增强，不阻塞前期联调）

严守 [`ADR-0004`](./0004-foundation-driven-framework-coevolution.md) 仅提报 3 项小而美的纯通用议题（`ateng-ui` 零改，已登记 [`foundation-enhancements-checklist.md`](../specs/foundation-enhancements-checklist.md)）：
1. **`B97`**（[`atengk/ateng-boot#1296`](https://github.com/atengk/ateng-boot/issues/1296)）：`ateng-boot-web` `CorsProperties` Opt-in `allowedCustomSchemes` + 永久危险协议黑名单；
2. **`B98`**（[`atengk/ateng-boot#1297`](https://github.com/atengk/ateng-boot/issues/1297)）：`ateng-boot-satoken` `OnlineUser` / `OnlineUserQuery` 增量暴露可选 `deviceId`；
3. **`C27`**（[`atengk/ateng-cloud#228`](https://github.com/atengk/ateng-cloud/issues/228)）：`ateng-cloud-gateway` `GatewayCorsPolicy` 对称 Opt-in `allowedCustomSchemes`。
三项均不阻塞 `Spec 13A ~ 13D` 实施，与既有 `B90~B96`/`C26` 本地快照在上游 `dev` 合流后一次递进发版锁版。

### 2.6 端口、工作区脚本、双速 CI 与四层测试分工

- **`ADR-0009` 端口分配**：正式划拨 **`28003`** 予 `ateng-solid-desktop` Vite Dev Server（`strictPort: true`，开发期同源 `/admin` 代理至 `28100`），`28004 ~ 28099` 完整预留后续端。
- **三大脚本纳管**：`workspace.sh` 登记第 6 仓与非阻断 Rust 巡检；子仓 `release.sh` 改用宿主 Node 22+ 同步三源版本并离线刷新 `Cargo.lock`；`solid.sh` 新增 `desktop_*` 双态承载并重构 59 参数编排函数为命名键值对透传。
- **双速 CI 与三档签名**：`ubuntu-22.04` PR 快速门禁 + 条件触发三端打包（`windows-latest` NSIS / `macos-latest` 双架构 / `ubuntu-22.04` AppImage），零生产容器镜像；同一 CI 按 Secrets 自动切换「纯开源无证书 / 社区 Ed25519 自签更新 / 企业生产签名+公证」三档。
- **四层测试分工**：子仓前端 Vitest（`@tauri-apps/api/mocks`）+ 子仓 Rust `cargo test` + 根仓 `e2e/` 零 GUI 协议套件（`--suite desktop` / `--suite ext-desktop` / `--suite ext-workspace` + `ext=off`）+ 非阻塞真机人工签收清单。

### 2.7 脚手架白标脱壳升级 (`SCHEMA_VERSION = '1.5'`)

引入 `desktopVariant` / `single-desktop`（**探测顺位强制排在 `single-admin-web` 之前**）、旧清单 `<= 1.4` 隐式收敛（`DESKTOP_PRUNED_FOR_LEGACY_SCHEMA`）、四域强校验标识与 `full` 模式双锁文件清理、22 项扩展双向 `desktop` 裁剪域（整删独立 `capabilities/ext-<id>.json`）、`guards.mjs` 6 项 React/Rust 守卫补齐（含 `DESKTOP_ANCHORS`）、`--verify` 双段门禁（全栈缺 `cargo` 告警放行、`single-desktop` 硬拦截）及 `REAL-EXT-48 ~ 50` 真实副本回归。

---

## 3. 备选方案与权衡

| 备选方案 | 放弃原因 |
| :--- | :--- |
| **将桌面端做成全量管理后台 CRUD 套壳** | 与 `admin-web` / `admin-web-vben` 高度同质内卷，变成维护第三套后台 CRUD，无法体现桌面端原生系统价值 |
| **选用 Electron 作为桌面原生壳** | 包体约 100MB+ 且常驻托盘与多浮窗内存占用高达 250~500MB+，不如 Tauri v2 轻量安全契合常驻效率工作台定位 |
| **选用 Vue 3.5 或引入 `ateng-ui`** | `ateng-ui` 面向 Web PC 管理台设计，不契合现代原生桌面质感；React 19 在 `shadcn/ui` + `cmdk` 桌面效率风上游生态更具优势，同时为 `ateng-solid` 补齐首个官方 React 端样板 |
| **另起 `/desktop/**` + `satoken-desktop` 独立认证体系** | 会迫使所有既有企业扩展（`ext-notice`/`workflow`/`file`/`document`/`task-center`）做双份鉴权适配；复用 `/admin/**` + Sa-Token `deviceType = DESKTOP` 零重复且更安全 |
| **使用 `tauri-plugin-stronghold` 与 `tauri-plugin-sql`** | `stronghold` 需要主密码且体量重、生态小；`tauri-plugin-sql` 让前端直拼 SQL 且 FTS5/WAL 不可控；Rust 封装 `keyring 4.2` + `rusqlite 0.44` 分库更安全简洁 |
| **使用 `printers` crate 或 `tauri-plugin-printer`** | `printers` 光栅化 PDF 强依赖宿主机外装 Ghostscript；`tauri-plugin-printer` 90 天下载极低存在供应链风险；自有 Rust 薄封装 CUPS + WinRT `Windows.Data.Pdf`/GDI 零外挂且长期可控 |
| **在根仓 `e2e/` 接入 `tauri-driver` 或 `@wdio/tauri-service`** | `tauri-driver` 不支持 macOS，嵌入式 WebDriver 插件需向桌面二进制注入测试后门并违背 `ADR-0011` 单引擎红线 |

---

## 4. 对上下游与既有 ADR 的影响

- **[`ADR-0004`](./0004-foundation-driven-framework-coevolution.md)**：追加 `2026-12-29` 桌面端演进注记，明确 `ateng-solid-desktop` 显式豁免前端 `ateng-ui` / `yalc` 门禁，后端坚守 `B97` / `B98` / `C27` 下沉与 `main` 锁版。
- **[`ADR-0008`](./0008-scaffold-customization-and-agent-handoff.md)**：追加第五阶段脱壳升级至 `SCHEMA_VERSION = '1.5'` 规划演进说明（随 `Spec 13E` 落地）。
- **[`ADR-0009`](./0009-unified-low-conflict-port-scheme.md)**：正式划拨 **`28003`** 予 `ateng-solid-desktop` Vite Dev Server，剩余前端预留号段收口为 `28004 ~ 28099`。
- **[`docs/agents/contracts.md`](../agents/contracts.md)**：增补桌面多设备标准请求头、菜单种子与业务错误码配额（`68000~69999` / `129000~130999`）、2 条公开路径前缀与 `28003` 端口速查，经 `workspace.sh sync-rules` 同步全仓。
- **[`CONTEXT-MAP.md`](../../CONTEXT-MAP.md)** 与 **[`docs/specs/README.md`](../specs/README.md)**：刷新 `ateng-solid-desktop` 正式定位、蓝图、原型与下游 `Spec 13A ~ 13E` 入口。

---

## 5. 演进与实证校准注记

### `2026-12-30`（[`Spec 13C`](../specs/phase5-spec13c-desktop-repo-and-core-shell.md) / `#421` 实证校准）
1. **自定义 URL Scheme 统一锁定 `solid-desktop`**：消除前期蓝图（`solid-desktop://`）与脱壳调研草稿（`atengsoliddesktop`）间的命名分歧，桌面仓存储前缀与自定义协议统一锁定 **`solid-desktop`**，后续 `Spec 13E` 脱壳 `v1.5` 正则同步放行单连字符。
2. **桌面认证范围与后端实证对齐**：经审计 `ateng-solid-server` 真实源码，当前仅闭环 `password` / `sms` / `email` / `social` / `mfa` 五类 `AuthGrantHandler`，`ext-sso-server`（对外 IdP）尚无 OIDC 换取 `satoken-admin` 端点，双轨管理端 `SocialCallbackView` 亦未实现桌面协议票据中继。因此 `Spec 13C` 严格零改后端与管理端，1:1 聚焦已闭环的 **账密 + `ext-auth-otp` + `ext-auth-mfa`（含强制首绑离线二维码）+ `solid-desktop://` 单实例深链骨架**，不在客户端落盘伪 SSO/社交登录按钮；若后续需打通浏览器免密中继或 OIDC 换票，另立独立服务端/管理端小增强单再挂载至预留深链槽位。
3. **凭据零入 WebView 的 Rust 托管网关深化**：明确所有 `/admin/**` 与 `/public/**` 经 Rust Command 统一发出并由 Rust 校验站内相对路径与激活连接配置基址、`satoken-admin` 永远不进入 WebView JS 内存（具体仓内权衡下沉至子仓 `ateng-solid-desktop/docs/adr/0001-...`）。
4. **Spotlight 零 Radix 原语收口**：`Spec 13C` 实测 `cmdk` 强传递依赖 `@radix-ui/react-dialog` 等 16 个 `@radix-ui/*` 子包，违反本仓锁文件零 `radix-ui` 红线；遂采用自研零 Radix 原生 ARIA `combobox` + `listbox` 命令面板承载 `Spotlight`，在保持全套键盘与中文 IME 防误触体验的同时 100% 守住 `@base-ui/react` 单一无头原语红线。

### `2026-12-30`（[`Spec 13E`](../specs/phase5-spec13e-workspace-e2e-and-customize.md) 收口实证校准与交付完成）
1. **CSS 语义色收口与构建 HTML 单源同步**：修复 `tokens.css` 与 `index.css` 语义色变量映射偏差，并接入 `vite.config.ts` `transformIndexHtml` 将 `BRAND_CONFIG` 同步注入 `index.html`，统一前端与 Rust `brand.rs` 单源品牌契约。
2. **Updater 公钥双源统一与静态端点废除**：鉴于 `ADR-0002` 已将更新端点改为按激活连接配置与通道运行期动态构造，脱壳 `v1.5` 正式废除已无实际载体的静态 `--desktop-updater-endpoint` 参数，仅保留可选 `--desktop-updater-pubkey`；同时 `ext_desktop.rs` 升级为优先读取 `tauri.conf.json` `plugins.updater.pubkey` 并兼容回落编译期 `SOLID_DESKTOP_UPDATER_PUBKEY`。
3. **`solid://*` 纯进程内事件划入刻意稳定边界**：桌面端 16 个跨窗广播事件名 `solid://*` 对操作系统、用户与网络完全不可见，参照 `--solid-desktop-*` 与 `sys_*` 划入 `ADR-0008` 刻意稳定边界，脱壳 `v1.5` 仅改写四域标识、品牌文案与主色令牌，不重写进程内事件协议。
4. **真实副本脱壳回归编号校准与部署手册落盘**：因 `Spec 13B` 已占用至 `REAL-EXT-47`，第五阶段桌面脱壳真实副本回归正式定序并落地为 **`REAL-EXT-48 ~ 50`**，在 Windows 缺 MSVC `link.exe` 宿主机下保留自适应降级诊断（绝不静默假绿）；同期落盘 [`ateng-solid-desktop/docs/deployment.md`](../../ateng-solid-desktop/docs/deployment.md) 承载三平台构建、三档渐进签名与 5 项非阻塞真机人工签收清单。
