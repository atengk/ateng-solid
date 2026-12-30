# 第五阶段：跨平台桌面端 (`ateng-solid-desktop` · Tauri v2) 与多模块协同架构总蓝图 (Phase 5 Blueprint)

> **阶段定位**：`Blueprint ➔ Spec ➔ Ticket`（依据 [`AGENTS.md`](../../AGENTS.md) 重型任务门禁）。本文档为 `ateng-solid` 第五阶段跨平台原生桌面端 **`ateng-solid-desktop`**（Tauri v2 Rust 原生壳 + React 19，Windows + macOS 双一等公民、Linux 源码兼容与 CI 可构建）及由桌面原生场景反向牵引的后端多模块协同增强的架构总蓝图唯一真源（当前状态：**全期工程交付与全仓 1:1 文档收口已完成**——架构蓝图、[`ADR-0015`](../adr/0015-cross-platform-desktop-and-companion-architecture.md)、[高保真交互原型套件](../prototypes/phase5-desktop/README.md)、3 项上游纯通用底座议题（`B97`/`B98`/`C27`）及 [`Spec 13A`](./phase5-spec13a-kernel-and-extensions-sync.md) ~ [`Spec 13E`](./phase5-spec13e-workspace-e2e-and-customize.md)（[`#437`](https://github.com/atengk/ateng-solid/issues/437) / `T1 ~ T8`）均已在 `dev` 分支完成闭环交付，三平台打包签名与真机签收见 [`ateng-solid-desktop/docs/deployment.md`](../../ateng-solid-desktop/docs/deployment.md)，上游底座 `B90~B98`/`C26~C27` 正式发版与 `main` 锁版独立交接）。
>
> **一手调研证据、交互原型与架构决策真源**：[`ADR-0015`](../adr/0015-cross-platform-desktop-and-companion-architecture.md) · [`ADR-0004`](../adr/0004-foundation-driven-framework-coevolution.md) · [`ADR-0005`](../adr/0005-kernel-plus-pluggable-extensions.md) · [`ADR-0008`](../adr/0008-scaffold-customization-and-agent-handoff.md) · [`ADR-0009`](../adr/0009-unified-low-conflict-port-scheme.md) · [`ADR-0011`](../adr/0011-workspace-dual-driven-e2e-testing.md) · [`ADR-0012`](../adr/0012-container-delivery-and-dual-registry-release.md) · [`contracts.md`](../agents/contracts.md) · [`foundation-enhancements-checklist.md`](./foundation-enhancements-checklist.md) · [`Tauri v2 与渲染层调研`](./_research/phase5-desktop-tauri-and-frontend-stack.md) · [`后端核心与多模块接缝调研`](./_research/phase5-desktop-backend-and-foundation-seams.md) · [`工作区脚本、E2E 与脱壳 v1.5 调研`](./_research/phase5-desktop-workspace-and-customize-seams.md) · [`第五阶段高保真可交互 HTML 原型`](../prototypes/phase5-desktop/index.html)

---

## 1. 战略定位、原则与显式裁出范围

### 1.1 第五阶段目标全景

在 `ateng-solid` 既有双轨 PC 管理后台（`ateng-solid-admin-web` / `ateng-solid-admin-web-vben`）覆盖全量 B 端治理 CRUD、双端移动消费矩阵（`ateng-solid-mp` / `ateng-solid-app`）覆盖 C 端会员与精品商城的基础上，第五阶段横向拓展官方跨平台桌面独立子仓 **`ateng-solid-desktop`**，并由高频桌面原生办公场景反向牵引后端多模块演进，实现四项核心价值：

1. **避免同质内卷，确立差异化「企业员工桌面效率工作台（Employee Desktop Companion）」定位**：面向企业内部员工（`sys_user`），不做第三套后台 CRUD，聚焦浏览器弱、桌面原生强的高频办公体验（系统托盘常驻、全局快捷键 `Spotlight` 命令面板、原生系统通知气泡与专注免打扰、全局截屏选区标注、零上云本地剪贴板历史、Local-First 离线便签/待办与零外挂本机 PDF 原生直打）。
2. **引入 `ateng-solid` 首个官方 React 19 一等样板**：采用 **Tauri v2（Rust 原生壳）+ React 19 + `shadcn/ui` v4（唯一无头原语 `@base-ui/react`）+ TailwindCSS v4 + `cmdk`**，彻底脱离 Web 后台组件库 `ateng-ui`，直吃现代原生桌面效率风上游生态，并拓宽框架对 React 社区开发者的覆盖面。
3. **不局限于“看后端下菜”，后端立体多模块协同演进**：以「**2 个新建官方扩展（`ext-desktop`、`ext-workspace`）+ 2 个既有扩展深度演进（`ext-file`、`ext-document`）+ 4 项精准联动补齐（`ext-notice`、`ext-task-center`、`ext-workflow`、`ext-sso-server`）+ 内核 `DESKTOP` 多设备安全接缝**」形成完整 B 端企业协同底座，同时坚守 Cloud 精简三壳（`gateway`/`auth`/`system`）与 `ADR-0004` 底座零补丁红线。
4. **一次性规划闭环，纳入全生命周期工程治理与脱壳 `v1.5`**：从纯内核零扩展降级形态到 7 项扩展全量点亮，从三档渐进式代码签名/自动更新到根仓零 GUI 依赖的 `--suite desktop` 双态协议验收与白标脱壳 `SCHEMA_VERSION = '1.5'`，均一次性纳入 `Spec 13A ~ 13E` 闭环交付，不留半成品“二期”。

### 1.2 六条不可妥协架构红线

1. **人员域复用与会话隔离**：桌面端面向内部员工（`sys_user`），复用 `/admin/**` + `satoken-admin` 契约，通过白名单请求头 `X-Client-Device=DESKTOP` + `X-Device-Id` 在 Sa-Token 侧隔离独立长会话（默认 `7d / 24h` 可配），实现与 Web 端互不互踢、在线会话按设备筛选与精准单端强退，且单端退出不误杀其他活跃会话关联的 SSO 令牌家族。
2. **前后端不对称底座治理（[`ADR-0015`](../adr/0015-cross-platform-desktop-and-companion-architecture.md)）**：`ateng-solid-desktop` 永久不引入 `ateng-ui`（`@atengk/*`），显式豁免 [`ADR-0004`](../adr/0004-foundation-driven-framework-coevolution.md) 前端底座试金石与 `yalc` 门禁；后端继续 100% 严守零补丁红线，3 项通用底座增强（`B97` / `B98` / `C27`）严格下沉至 `ateng-boot` / `ateng-cloud`，`main` 合入与发版前锁回正式版。
3. **Rust 统一网络传输与三层本地存储物理隔离**：Tauri 原生运行态下全部 REST、文件分片与 `ext-notice` SSE 长连接统一经 Rust 原生 HTTP 客户端（启 `rustls-tls-native-roots` + `system-proxy`）直连后端，天然绕开 `tauri://localhost` WebView CORS 限制并保持后端生产 CORS Fail-Closed 零松动；本地持久化严格分离为 **`keyring 4.2`**（高敏凭据）+ **Rust `rusqlite 0.44`**（按 `(serverProfileId, tenantId, userId)` 物理分库的 Local-First 数据与 FTS5 索引）+ **`tauri-plugin-store 2.5`**（非敏偏好）。
4. **纯内核独立可运行 + 7 项扩展零强制耦合裁剪**：后端未开启任何可选扩展或执行 `--extensions none` 物理裁剪后，桌面端仍可独立闭环运行 6 项常驻底盘能力；7 项桌面扩展切片（`ext-desktop` / `ext-workspace` / `ext-notice` / `ext-workflow` / `ext-file` / `ext-document` / `ext-task-center`）之间零强制横向依赖，前端单点 `extension-wiring.ts` 与独立 `src-tauri/capabilities/ext-<id>.json` 支持任意组合零残留物理裁剪。
5. **Cloud 精简三壳不动与零密钥入库**：新增双扩展与增强能力全部归口 `bootstrap` 与 `ateng-solid-cloud/{gateway,auth,system}` 三壳（`cloud-gateway` 零业务/零 DB、`cloud-auth` 零 DB/零存储、含库扩展统一挂 `cloud-system`）；桌面端签名私钥、Apple 公证凭据、Windows 签名证书与本地调试配置（`.env.local` / `tauri.local.conf.json`）绝对零入库。
6. **严禁同质内卷与零跨端共享前端包**：组织架构/RBAC/租户/字典/参数/流程画布设计器等全量后台治理永久保留在 `admin-web` / `admin-web-vben`，桌面端仅提供带上下文直达链接；前端各端之间零私有共享源码包。

### 1.3 明确永久裁出范围（Out of Scope）

- **AI 知识库与企业助手（`ext-ai`）**：已明确排除，不接入桌面端工作台。
- **全量管理后台 CRUD 治理页面与流程画布设计器**：保留于 `ateng-solid-admin-web` 与 `ateng-solid-admin-web-vben`，桌面端仅做一键直达。
- **操作系统原生生物识别桥接插件（Touch ID / Windows Hello）**：避免跨 OS 原生桥接差异与未签名包干扰，离线锁屏统一采用三端一致的本机 6 位快捷 PIN。
- **OIDC RFC 8252 回环动态端口底座改造**：桌面企业 SSO 锁定自定义 Scheme（`solid-desktop://auth/callback`，底座已原生支持 `allow-custom-scheme-redirect`），不额外扩展回环随机端口回调。
- **OS GUI 桌面自动化驱动（`tauri-driver` / `@wdio/tauri-service` 嵌入式插件）**：不纳入根仓 `e2e/` 与生产包，坚守纯 Node 22 + Playwright 零后门协议验收与非阻塞真机人工签收边界。
- **剪贴板历史自动上云同步**：严格仅存本机 `rusqlite` FTS5，绝不自动同步至云端防敏感信息泄密。
- **重型企业即时通讯（IM）与音视频会议、C 端消费域（`ext-member` / `ext-mall`）、强行业耦合垂直外设驱动（POS 钱箱/工业串口/地磅）、Flutter Desktop / Electron 备选壳及生产 Docker 容器镜像发版**。

---

## 2. 全栈拓扑、领域术语与多端隔离架构

```mermaid
flowchart LR
    subgraph Clients["多端消费与治理层（零共享前端源码包）"]
        DESKTOP["ateng-solid-desktop (Win / macOS / Linux)\nTauri v2 Rust 壳 + React 19 + @base-ui/react\nDev :28003 · 生产走 Rust 原生 HTTP/SSE"]
        ADMIN["双轨管理端\nadmin-web (:28000) / admin-web-vben (:28001)"]
    end

    subgraph GW["ateng-solid-cloud-gateway (:28100 · 零 DB)"]
        GW_ADMIN["/admin/** (satoken-admin)\n透传 X-Client-Device / X-Device-Id / X-App-*"]
        GW_PUB["/public/ext/desktop/** & /public/ext/file/share/**\nanonymous-only-paths + 限流 + 排除加解密验签"]
        GW_SSO["/.well-known/** & /oauth2/**\nPKCE S256 + solid-desktop:// 自定义 Scheme"]
    end

    subgraph AuthShell["bootstrap 单体 / cloud-auth (:28101 · 零 DB 零存储)"]
        AUTH["ateng-solid-auth + ext-auth-{otp,mfa,social} + ext-sso-server-auth\nDESKTOP 7d/24h 会话 · 个人在线设备自管 · 单端登出防误杀 SSO"]
    end

    subgraph SysShell["bootstrap 单体 / cloud-system (:28102 · 精简三壳)"]
        EXT_DT["ext-desktop (新建 · 68000 / 129000 / Flyway 280)\nTauri 签名更新清单 + 终端台账 + 129010 防伪远程擦除"]
        EXT_WS["ext-workspace (新建 · 69000 / 130000 / Flyway 290)\nLocal-First 3 表同步 + 脱敏同事卡 + SolidGlobalSearchProvider SPI"]
        EXT_ENH["既有企业扩展深度演进与联动\next-file (续传/秒传/外链/个人库) · ext-document (打印预设/审计)\next-notice (SSE+游标) · ext-workflow (批量同意) · ext-task-center (终态推送桥)"]
    end

    DESKTOP -->|"Rust HTTP/SSE (/admin/**, /public/ext/desktop/**)"| GW_ADMIN
    DESKTOP -->|"公开检查更新 / 擦除回执"| GW_PUB
    DESKTOP -->|"系统浏览器 SSO 深链 (solid-desktop://)"| GW_SSO
    ADMIN -->|"双轨 1:1 治理面 (4 处最小增量)"| GW_ADMIN

    GW_ADMIN --> AUTH
    GW_ADMIN --> EXT_DT
    GW_ADMIN --> EXT_WS
    GW_ADMIN --> EXT_ENH
    GW_PUB --> EXT_DT
    GW_PUB --> EXT_ENH
    GW_SSO --> AUTH

    EXT_WS -.->|"SPI: SolidGlobalSearchProvider"| EXT_ENH
    EXT_ENH -.->|"SPI: NoticeSendService"| EXT_ENH
```

### 2.1 核心领域术语（沉淀至 `ateng-solid-desktop/CONTEXT.md`）

- **连接配置（Connection Profile）**：一组命名的服务端连接上下文（环境名称、后端 Base URL、可选配套 Web 管理后台地址、工作租户与登录态索引），支持多环境一键切换并触发本地存储上下文隔离。
- **桌面终端身份（Desktop Device Identity）**：本机持久化生成的唯一 `X-Device-Id`（`<= 64` 安全字符）与 OS/版本摘要，用于在 Sa-Token 侧绑定 `deviceType = DESKTOP` 独立长会话，并与 `ext_desktop_device` 信任台账及防伪擦除凭据 1:1 关联。
- **离线隔离库（Scoped Local Vault）**：按 **`(serverProfileId, tenantId, userId)`** 物理分库隔离的本机 `rusqlite`（WAL + FTS5）数据库实例，确保切环境/切租户/换账号天然零串数据，并在触发 `129010` 远程擦除时可一键物理销毁。
- **长文本冲突副本（Conflict Copy）**：Local-First 离线同步时针对 Markdown 便签的零数据丢失保护策略——服务端乐观锁 `version` 检测到并发修改冲突后拒绝覆写并返回远端版本，桌面端自动将本机未提交稿另存为「`原标题（冲突副本 YYYY-MM-DD HH:mm）`」。
- **远程擦除闭环（Remote Wipe Loop）**：管理员吊销终端并勾选远程擦除后，服务端立即强退该 `deviceId` 会话并标记 `wipe_required = true`；桌面端心跳或遇 `401` 后凭本机 Keychain 中的防伪设备签名核验并收到专属错码 **`129010`（`DESKTOP_DEVICE_WIPE_REQUIRED`）**，自动清空 Keychain 凭据、物理销毁对应离线隔离库及缓存附件，回执 `POST /public/ext/desktop/devices/wipe-ack` 后退回登录页。

---

## 3. 桌面端产品全景、交互规范与零耦合裁剪矩阵

> 已完成离线可交互高保真原型定稿与 6 态视觉核验：[docs/prototypes/phase5-desktop/index.html](../prototypes/phase5-desktop/index.html)（走查手册：[README.md](../prototypes/phase5-desktop/README.md)）。

### 3.1 纯内核零扩展底盘（6 项常驻能力）

当后端仅运行核心 `auth` + `system`（全部可选扩展关闭或物理裁剪）时，桌面端自动收敛为纯净高效的 3 项常驻主导航轨（聚焦 / 剪贴板历史 / 设置），并完整闭环以下 6 项底盘能力：

1. **多环境连接管理（Connection Profiles）**：配置/切换开发、预发、生产多套环境与配套 Web 后台地址、健康探活及跨租户非阻塞提示条；
2. **多形态企业登录与安全守护**：直连 `/admin/auth/login`（随 `login-config` 动态支持账号密码 + `ext-auth-otp` 短信/邮箱验证码 + `ext-auth-mfa` 二阶段与强制首绑离线二维码）+ 预留 `solid-desktop://` 单实例深链路由骨架（`Spec 13C` 实证校准：URL Scheme 统一锁定 `solid-desktop`；`ext-sso-server` OIDC 换取 `satoken-admin` 与双管理端社交票据中继待另开独立小增强单后再按需点亮，不在 `Spec 13C` 放置未打通的伪按钮）；OS Keychain 无感续期与 Rust 托管网关凭据零入 WebView；手动/闲置自动锁屏与**本机 6 位快捷 PIN 离线解锁**；员工本人在线终端列表与精准单端下线；
3. **原生窗口壳与系统托盘**：42px 自定义无边框标题栏（兼容 macOS 交通灯与 Windows 右侧窗口键）、64px 左侧极简导航轨、托盘常驻与贴靠弹层（`tray-popover`）、单实例锁、开机自启、`--solid-desktop-*` 浅/深/跟随系统三态主题与 `zh-CN`/`en-US` 轻量双语；
4. **全局快捷键命令面板（`Spotlight`）**：跨应用随时呼出，支持切换环境/租户、快捷原生动作、本地快捷书签与一键带上下文直达 Web 后台路由；
5. **纯本地截屏与选区标注（`xcap 0.11` + `capture-overlay`）**：冻结屏幕、框选、矩形/箭头/马赛克/文字标注，直接复制进系统剪贴板或另存 PNG（开启 `ext-file` 时自动增亮「一键快传并复制外链」动作；Windows 启 `wgc` + DPI 缩放换算，macOS 配 `tauri-plugin-macos-permissions` 录屏权限引导，Linux Wayland 尽力降级提示）；
6. **纯本地剪贴板历史管理器（零上云防泄密）**：Rust 后台监控文本/代码/图片历史，存入本机 `rusqlite` FTS5 毫秒检索与置顶收藏，提供隐私豁免暂停开关与一键清空，**严禁自动同步至云端**。

### 3.2 主导航 7 视图、托盘弹层、快捷键与零耦合扩展矩阵

| 导航位 / 扩展切片 | 归属扩展 | 核心交互体验与本地/服务端分工 | 单独裁剪 / 停用行为 |
| :--- | :---: | :--- | :--- |
| **1. 今日聚焦** | 纯内核常驻 | 纯内核展示环境/分库状态、原生快捷动作与 Web 后台书签；扩展点亮后动态聚合待办审批卡、未读通知摘要、今日待办与快传/打印入口 | 始终保留，自动隐藏未启用扩展的聚合卡片 |
| **2. 收件箱** | `ext-notice` | Rust 单点 SSE 长连接推送 + 断线 `sincePublishTime`/`Last-Event-ID` 补拉 + 专注免打扰（普通静默入箱、紧急穿透弹窗）+ 点击气泡唤醒主窗直达详情 | 隐藏导航与托盘动态，关闭 SSE 长连接 |
| **3. 审批速办** | `ext-workflow` | 左列表右详情双栏（待办/已办/抄送/我发起的）+ 托盘角标聚合 + 附件经 `opener` 本机默认软件直开 + 无必填表单快捷批量同意 + 常用审批语；**流程画布设计器一键跳 Web 后台** | 隐藏导航与审批计数，不阻塞 `ext-notice` |
| **4. 效率空间** | `ext-workspace` | 4 子签融合：Tiptap Markdown 便签（FTS5 秒搜 + 冲突自动保留本机副本）、待办看板（拖拽 + 截止提醒）、常用文本片段（Snippets）与全员只读脱敏同事通讯录；同步点亮 `Spotlight` 服务端聚合检索 | 整块隐藏，命令面板退化为纯内核动作/书签/剪贴板检索 |
| **5. 快传与外链** | `ext-file` | 本地文件/文件夹拖拽上传（500MB 分片断点续传 + 同租户 SHA-256 秒传）、截屏快传库及受控外链管理（短码/提取码/过期/限次/随时撤销） | 隐藏导航与截屏快传按钮，截屏仍保留复制/另存本地 |
| **6. 文档与打印** | `ext-document` | 企业套打模板、PDF 六步治理（水印/个人印章等）、`pdfjs-dist` 预览 + **Rust 薄封装零外挂选打印机直打**（macOS/Linux CUPS `lpstat`/`lp`、Windows `Windows.Data.Pdf` + GDI Spooler）并回传打印审计计数 | 隐藏导航与原生打印工具箱 |
| **7. 剪贴板历史** | 纯内核常驻 | 本机 `rusqlite` FTS5 文本/代码/图片检索、置顶与隐私暂停（严禁上云） | 始终保留 |
| **顶栏更新 & 设备** | `ext-desktop` | 顶栏签名更新微标（Ed25519 验签 + 静默/引导更新）、设备心跳上报与 `129010` 远程擦除自动销毁本地隔离库 | 隐藏更新微标与终端信任台账，保留纯内核设置 |
| **传输与任务抽屉** | `ext-file` + `ext-task-center` | 统一汇聚大文件上传/断点续传队列与异步导入导出任务进度，完成后原生弹窗并支持「在文件管理器中定位」 | 单裁其一时留另一项，双裁时抽屉自动隐藏 |

- **默认快捷键体系（系统级零高频冲突 + 设置页全量自定义 + 注册冲突优雅提示）**：
  - 全局系统热键：命令面板 `Option+Space`（macOS）/ `Alt+Space`（Win/Linux）；截屏标注 `Option+Shift+A` / `Alt+Shift+A`；本地剪贴板 `Option+Shift+V` / `Alt+Shift+V`；
  - 窗口内快捷键：命令面板 `Cmd/Ctrl+K`、主导航切换 `Cmd/Ctrl+1~7`、快速锁屏 `Cmd/Ctrl+Shift+L`、设置 `Cmd/Ctrl+,`、新建便签/待办 `Cmd/Ctrl+N`、列表快速浏览与确认 `J`/`K`/`Enter`。

---

## 4. Tauri v2 + React 19 客户端工程架构 (`ateng-solid-desktop`)

### 4.1 锁定工具链与 React 19 前端基线

| 分层 | 锁定选型与版本基线 | 核心工程约束与避坑铁律 |
| :--- | :--- | :--- |
| **原生壳与 Rust 基线** | `tauri 2.13.x` / `tauri-build 2.8.x` / `@tauri-apps/cli 2.13.x` / `@tauri-apps/api 2.13.x`（MSRV `>= 1.94`）；CI 采用 `tauri-apps/tauri-action@v1` | 严禁选用 v3 Alpha；**Windows 本地编译前置**：开发机需补装 Visual Studio C++ Build Tools（提供 `link.exe`）；`tauri-plugin-single-instance` 为纯 Rust 插件且必须排首个 `.plugin(...)` |
| **前端框架与编译链** | **React 19**（`react 19.3.x`）+ `vite 8.x` + `@vitejs/plugin-react` + **`babel-plugin-react-compiler`** + **`typescript ~6.0.3`** + `tailwindcss v4`（`@tailwindcss/vite` + `@theme inline`） | 锁定 `typescript ~6.0.3` 避开 `typescript-eslint` 与 TS 7 断层；永久不引入 `ateng-ui`；CSS 变量统一前缀 `--solid-desktop-*` |
| **UI 原语与交互套件** | **`shadcn/ui` v4**（唯一锁定 **`@base-ui/react`**，严禁混用 `radix-ui`）+ `cmdk` + `react-router`（`HashRouter`）+ `zustand` + `@tanstack/react-query` + `@tanstack/react-{virtual,table}` + `@tiptap/react` + `@atlaskit/pragmatic-drag-and-drop` + `pdfjs-dist` + `lucide-react` + `sonner` | 零路由/IPC 代码生成；封装唯一 `src/bridge/events.ts` `useTauriEvent` Hook（内置 `cancelled` 异步清理守卫防 `React.StrictMode` 双挂载重复监听），ESLint `no-restricted-imports` 严禁业务层裸调 `invoke`/`listen` |
| **Rust 核心原生产物** | `tauri-plugin-http`（启 **`rustls-tls-native-roots` + `system-proxy`**）+ **`keyring 4.2`** + **`rusqlite 0.44`（`bundled` + WAL + FTS5）** + `tauri-plugin-store 2.5` + `tauri-plugin-log` + **`xcap 0.11`** + `tauri-plugin-macos-permissions` + 自有 Rust 薄打印层（CUPS / WinRT `Windows.Data.Pdf`+GDI） | 弃用重型 `stronghold` 与前端拼 SQL 的 `tauri-plugin-sql`；弃用需外装 Ghostscript 的 `printers` 与极低下载量社区打印插件；日志落盘强脱敏 `satoken-admin`/密码并支持一键导出脱敏诊断包 |

### 4.2 多窗口拓扑、Rust 单一状态真源与对称无环分层

- **单前端 Bundle + 多入口 Hash 路由 + 4 类窗口生命周期**：
  1. `main`（主工作台窗）：初始 `visible: false`，经 `tauri-plugin-window-state` 静默恢复多屏坐标后首帧 `show()` 防白闪；Win/macOS 关闭默认收至托盘，Linux 无托盘环境降级退出/提示；
  2. `spotlight`（全局命令面板浮窗）：`visible: false` 预热驻留，失焦/`Esc` 仅 `hide()`，排除出 `window-state`，唤出时按鼠标所在屏动态居中；
  3. `tray-popover`（系统托盘弹层）：预热 Hide/Show，经 `tauri-plugin-positioner` 贴靠托盘锚点（macOS 单色图标设 `icon_as_template(true)`）；
  4. `capture-overlay`（截屏选区标注窗）：按需在目标显示器动态创建，用毕立即销毁，平时零内存占用。
- **Rust 单一状态真源与单点 SSE**：认证态、Profile、工作租户、三态主题/双语与 Local-First 数据统一以 Rust `tauri::State` + `rusqlite` 为唯一真源，变更经 `app.emit("solid://state-changed", ...)` 广播同步各存活窗口；`ext-notice` SSE 由 Rust 后台单点托管，杜绝多窗重复建连。
- **前后端对称无环分层与最小权限 Capability**：
  - 前端：`src/bridge/`（强类型 IPC & HTTP/SSE & `useTauriEvent`，错码映射 `DesktopError`）➔ `src/core/`（Profile/认证/Tokens/`shadcn/ui`/窗壳/Spotlight/纯内核工具）➔ `src/modules/ext-<id>/`（7 项零横向依赖扩展切片）➔ `src/app/extension-wiring.ts`（单点 `// === EXT:<ID>:START/END ===` 围栏 + 运行态 `enabledExtensions` 双重门控）；
  - Rust 壳：`src-tauri/src/{core,modules}/` 对称分层 + 按「窗口 × 扩展」物理拆分 `capabilities/core-{main,spotlight,tray}.json` 与 `capabilities/ext-<id>.json`（命令面板零文件写权限，且完美适配脱壳整文件删除）。

---

## 5. 后端多模块协同增强、Cloud 三壳防线与上游底座台账

### 5.1 后端增量全景矩阵（内核最小接缝 + 2 新建扩展 + 2 深度演进 + 4 轻联动）

| 层次与模块 | 归属壳与配额 | 核心契约与安全边界 |
| :--- | :--- | :--- |
| **内核多设备安全接缝**（`common` / `auth` / `system-api`） | `bootstrap` + `cloud-auth` + `cloud-system` | ① 标准化桌面请求头 `X-Client-Device`（白名单归一 `WEB`/`DESKTOP`）、`X-Device-Id`（`<=64` 安全校验）及复用 `X-App-Platform`/`X-App-Version`（严禁复用 `X-App-Id`/`X-App-Key`）；<br>② 经 `sa-token.dynamic-active-timeout` 签发可配桌面独立长会话（默认 `7d / 24h`），MFA 二阶段封存透传设备信息；<br>③ `OnlineSessionQuery` 透传 `loginDevice`；`ProfileController` 新增本人在线会话自管（`GET /admin/auth/profile/sessions`、`DELETE .../sessions/{sessionId}`）；<br>④ 修正 `AuthService#logout` 仅在无剩余活跃会话或全端强退时才触发 `SsoAuthPostLogoutHook` 防误杀 SSO；<br>⑤ `common` 新增纯 Java `SolidGlobalSearchProvider` SPI，`system-api` 补齐全员只读脱敏同事卡片契约 |
| **新建扩展 ①：`ateng-solid-ext-desktop`** | 挂 `cloud-system`<br>菜单 `68000~68999`<br>错码 `129000~129999`<br>Flyway `280` | ① `isTenantPackageGated = false`；双库 2 表：`ext_desktop_release`（平台统一发版 `platform_only = 1`、多平台/架构/`stable`/`beta` 通道、Ed25519 签名、强制最低版本）与 `ext_desktop_device`（`tenant_id BIGINT` 行级隔离终端台账、心跳、信任态、`wipe_required`）；<br>② 公开更新接口 `GET /public/ext/desktop/updates/{channel}/{target}/{arch}/{currentVersion}`（`@Anonymous`，对齐 Tauri Updater `204` / `200` JSON）；<br>③ 远程擦除闭环：强退 `deviceId` + 防伪设备签名核验返 **`129010`** + `POST /public/ext/desktop/devices/wipe-ack` 留痕审计 |
| **新建扩展 ②：`ateng-solid-ext-workspace`** | 挂 `cloud-system`<br>预留菜单 `69000~69999`<br>错码 `130000~130999`<br>Flyway `290` | ① `isTenantPackageGated = false`（经 `Spec 13B` / `后端 ADR-0031` 校准：因零 `sys_menu` 种子，设为非套餐门控以保障全租户员工开箱可用），纯员工自服务零后台重 CRUD 菜单；<br>② 3+1 表强个人隔离（`tenant_id BIGINT` + `owner_user_id BIGINT` + `client_uid` 幂等键 + `sync_seq` + `BaseFullEntity` 乐观锁 `version` + 逻辑墓碑）：`ext_ws_note`、`ext_ws_todo`、`ext_ws_snippet` 及内部个人单调游标表 `ext_ws_sync_cursor`；<br>③ `POST /admin/ext/workspace/sync/{pull,push}` 双向增量同步（轻量条目时间戳 LWW 且墓碑优先、长文本便签冲突拒绝返远端由客户端生成冲突副本）；<br>④ 暴露全员只读同事通讯录 `/admin/ext/workspace/directory/**` 与 `GET /admin/ext/workspace/search` 6 源（含 `COLLEAGUE`）虚拟线程限时并发聚合检索（零 ES 强依赖） |
| **深度演进 ③：`ext-file`** | 复用既有模块与号段<br>Flyway `V1.0.1` | ① `GET /admin/ext/file/upload/session/{uploadToken}` 断点续传查询与分片预签名续签；<br>② 新增 `content_sha256` 列，仅在**同租户内**命中已完结且尺寸一致文件时经 `storage.copy` 生成独立对象键秒传；<br>③ 新增 `ext_file_share` 表与公开提取端点 `/public/ext/file/share/**`（短码/提取码哈希/过期/限次/撤销 + 限流防爆破）；<br>④ 新增 `/admin/ext/file/my/**` 个人快传与截屏空间（`@SaCheckLogin` 强锁本人记录） |
| **深度演进 ④：`ext-document`** | 复用既有模块与号段<br>Flyway `V1.0.1` | `ext_doc_template` 补 `print_preset_json`（纸张/方向/边距/默认份数）；`ext_doc_record` 补 `print_count`/`last_printed_at` 与 `POST /admin/ext/document/records/{id}/print-audit` 打印防重审计回执 |
| **精准联动 ⑤：`ext-notice` / `ext-task-center` / `ext-workflow` / `ext-sso-server`** | 复用既有模块与号段 | `ext-notice` 补 `sincePublishTime` / `afterNoticeId` 增量游标与跨端免打扰偏好；`ext-task-center` 增 `TaskNoticeBridgeListener` 桥接完成通知；`ext-workflow` 补无必填表单快捷批量同意 `POST .../tasks/batch-approve` 与常用审批语；`ext-sso-server` 透传底座 `allow-custom-scheme-redirect`（强锁 `PUBLIC` + PKCE `S256` + 非危险 Scheme） |

- **Cloud 精简三壳与网关防线**：零新增微服务进程；新增的 2 条公开路径族（`/public/ext/desktop/**` 与 `/public/ext/file/share/**`）全量纳入网关 `anonymous-only-paths`（剥离伪造内部头 + 签发 `Same-Token`）、排除加解密/验签、挂载 IP 限流与 `prod` Fail-Fast 守卫，同步更新三处网关路由真源（`cloud-gateway/application.yml`、`deploy/nacos/ateng-solid-cloud-gateway.yaml`、`deploy/nacos/gateway-routes.json`）。
- **双轨管理端 1:1 最小同步（仅 4 处治理面）**：① 在线会话页增加 `loginDevice` 筛选列；② `ext-desktop` 新增「桌面版本发布」（`platform_only`）与「桌面终端信任与远程擦除」2 页；③ `ext-file` 增量挂接「外链分享」Tab；④ `ext-document` 模板表单增量挂接「打印预设」折叠区（`ext-workspace` 零后台管理页）。

### 5.2 上游底座通用增强台账（仅 3 项已闭环并刷新本地 `-SNAPSHOT` 验真就绪，`ateng-ui` 零改造）

严格遵循 [`ADR-0004`](../adr/0004-foundation-driven-framework-coevolution.md) 与 [`foundation-first-gate.md`](../agents/foundation-first-gate.md)，以下 3 项纯通用增强均已在 `atengk/ateng-boot`（`dev` @ `588a016c`）与 `atengk/ateng-cloud`（`dev` @ `d185224`）闭环关单，并已于隔离归档副本无痕刷新至本地 `1.2.3-SNAPSHOT` / `1.2.1-SNAPSHOT` 且经 `javap` 字节码验真就绪，同步登记至 [`foundation-enhancements-checklist.md`](./foundation-enhancements-checklist.md)（合入 `main` 前与 `B90~B96`/`C26` 合流一次递进发版锁版）：

| 编号 | 目标底座与模块 | 上游 Issue | 通用能力与向后兼容设计摘要 |
| :---: | :--- | :---: | :--- |
| **`B97`** | `ateng-boot` / `ateng-boot-web` | [`#1296`](https://github.com/atengk/ateng-boot/issues/1296) | `WebProperties.CorsProperties` 与 `DefaultCorsOriginProvider` 新增 Opt-in `allowedCustomSchemes`（默认空集合 Fail-Closed，永久黑名单阻断 `javascript`/`data`/`file`/`blob`/`vbscript`/`about`/`mailto`），支持按配置放行合法桌面/混合壳 Origin Scheme |
| **`B98`** | `ateng-boot` / `ateng-boot-satoken` | [`#1297`](https://github.com/atengk/ateng-boot/issues/1297) | `OnlineUser` 与 `OnlineUserQuery` 增量暴露可选 `deviceId`（直映 `SaTerminalInfo#getDeviceId()`），100% 向后兼容，支撑在线会话与终端设备台账 1:1 精确绑定 |
| **`C27`** | `ateng-cloud` / `ateng-cloud-gateway` | [`#228`](https://github.com/atengk/ateng-cloud/issues/228) | 与 `B97` 对称，`AtengGatewayCorsProperties` 与 `GatewayCorsPolicy` 新增 Opt-in `allowedCustomSchemes` 及永久危险协议黑名单，实现单体与 Cloud 动态 CORS 行为 100% 一致 |

---

## 6. 质量门禁、双速 CI/签名分发、四层测试与白标脱壳 `v1.5`

### 6.1 端口规约、工作区脚本与跨平台双速 CI

- **`ADR-0009` 端口分配**：正式划拨 **`28003`** 予 `ateng-solid-desktop` Vite Dev Server（`strictPort: true` 对齐 `tauri dev` `build.devUrl`，开发期同源 `/admin` 代理至 `28100`；`28004 ~ 28099` 完整留予后续 `portal-web` 等端）。
- **工作区三大脚本纳管**：
  - `scripts/workspace.sh`：登记第 6 仓 `ateng-solid-desktop`，同步规则、单仓白标工具与非阻断 `rustc`/`cargo` 巡检；子仓 ESLint 与边界检查排除 `scripts/customize/**`；
  - `ateng-solid-desktop/scripts/release.sh`：弃用非内置 `cargo set-version`，用宿主 Node 22+ 原子同步 `package.json`、`src-tauri/tauri.conf.json`、`src-tauri/Cargo.toml`，有 `cargo` 时离线执行 `cargo update --workspace --offline` 刷新 `Cargo.lock`；
  - `scripts/solid.sh`：维持 `start all`/`build all` 低内存基线；新增 `desktop_*` 双态函数族（`start desktop` 默认托管轻量 Vite `28003`，`--native` 前台 `pnpm tauri dev`；`build desktop` 默认前端四合一 + Rust `fmt`/`clippy`/`test`，支持 `--frontend-only` 与 `--bundle`；`check all` 缺 `cargo` 仅告警放行，`check desktop` 缺则硬拦）；落地新扩展套件前顺手重构 `invoke_server_for_mode_with_flags`（59 位置参数 ➔ 命名环境变量/键值对透传）。
- **双速 GitHub Actions CI 与三档渐进式签名/更新（零生产 Docker 镜像）**：
  - **快速门禁（每次 Push/PR，`ubuntu-22.04`）**：前端四合一 + `cargo fmt --check` + `cargo clippy --all-targets -- -D warnings` + `cargo test`（装 `libwebkit2gtk-4.1-dev` + `Swatinem/rust-cache@v2`）；
  - **全平台原生构建（Tag / `main` / 改 `src-tauri/**` / 手动触发）**：`windows-latest`（NSIS `.exe`）、`macos-latest`（`aarch64` + `x86_64` `.dmg`/`.app.tar.gz`）、`ubuntu-22.04`（低 GLIBC 2.35 `.AppImage`/`.deb`），统一由 `tauri-apps/tauri-action@v1` 驱动；
  - **三档按 Secrets 自动分级签名**：① 零 Secrets（纯开源无证书构建，关闭 Updater）；② 仅配免费 Ed25519 `TAURI_SIGNING_PRIVATE_KEY`（社区自签 `latest.json` 热更新）；③ 补齐 Apple 公证 + Windows Azure Trusted Signing / OV-EV（三端生产级零弹窗闭环）。

### 6.2 四层跨仓测试分工（坚守零 OS GUI WebDriver 红线）

1. **L1 子仓前端离线单测**：Vitest + `happy-dom` + `@tauri-apps/api/mocks`（`mockIPC`/`mockWindows`/`clearMocks`）；
2. **L2 子仓 Rust 离线单测**：`cargo fmt`/`clippy`/`cargo test`（`tauri::test::mock_builder` + `rusqlite` 内存库 + 安全边界单测）；
3. **L3 根仓 `e2e/` 全栈双态黑盒协议验收**：严守纯 Node 22 + Playwright 单引擎（绝不引入 `tauri-driver` 或 `@wdio/tauri-service`），零启动桌面 GUI / `28003`，新增 `--suite ext-desktop`、`--suite ext-workspace` 与聚合 **`--suite desktop`** 并补齐 6 项既有扩展增量与 `ext=off` 纯内核回归门禁；
4. **L4 非阻塞人工真机签收清单（`ateng-solid-desktop/docs/deployment.md`）**：覆盖 Windows/macOS 真机安装、签名与公证、托盘/全局热键/高 DPI、macOS 录屏权限与截屏标注、本机 CUPS/GDI 真机打纸、Keychain 持久化与自动更新自重启。

### 6.3 脚手架白标脱壳升级 (`SCHEMA_VERSION = '1.4' ➔ '1.5'`)

- **探测顺位与旧清单兼容**：新增 `desktopVariant`（`desktop`/`none`）与 `single-desktop` 拓扑，**强制将 `single-desktop`（判定 `src-tauri/tauri.conf.json` + `src-tauri/Cargo.toml`）探测排在 `single-admin-web` 之前**；未传 `desktopVariant` 且消费 `schemaVersion <= '1.4'` 旧清单时隐式收敛为 `'none'`（告警 `DESKTOP_PRUNED_FOR_LEGACY_SCHEMA`，零击穿 `REAL-EXT-1 ~ 45`），声明 `'1.5'` 或无旧版本且目录存在时默认保留 `'desktop'`。
- **四域强校验标识与安全清洗**：`desktopRepoName`（`kebab-case`）、`desktopIdentifier`（Reverse-DNS 2~5 段禁 `_` 与 `com.tauri.*`/`com.example.*`/`io.github.atengk.*`，无 `javaPackage` 必填 `--desktop-id`）、`desktopRustLib`（严格 `snake_case` + 禁 Rust 关键字，联动改写 `Cargo.toml [lib]` 与 `main.rs`）及 `desktopUrlScheme`（独立于移动 App 防同机冲突）；`full` 模式删过期 `Cargo.lock` 并清洗 `plugins.updater.{endpoints,pubkey}` 为中性占位（引导 `pnpm tauri icon`）；`brand` 模式保留原标识与 `Cargo.lock`。
- **22 项扩展裁剪、`guards.mjs` 6 项补齐与 `--verify` 双段门禁**：`extensions-manifest.mjs` 纳入 `ext-desktop` / `ext-workspace` 并新增 `desktop` 域（`extraPaths` 整删独立 `capabilities/ext-<id>.json`，`.rs`/`.tsx` 共用 `stripJsMarkerBlocks`，`.toml` 复用 `stripYamlMarkerBlocks`）；`guards.mjs` 新增 **`DESKTOP_ANCHORS`**（`react`、`@base-ui/react`、`@tauri-apps/api`、`tauri-build`、`tauri =`）及 6 项 Rust/TOML/TSX 守卫修补；`--verify` 前端四合一全模式硬执行，Rust 校验段全栈缺 `cargo` 告警放行、`single-desktop` 硬拦截；配套 **`REAL-EXT-48 ~ 50`** 真实副本脱壳回归。

---

## 7. 下游分阶段实施路线图 (`Spec 13A ~ 13E`)

遵循「**内核与既有扩展增强 ➔ 新建双官方扩展 ➔ 桌面仓建仓与纯内核底盘 ➔ 7 项原生切片全量装配 ➔ 工作区脚本、E2E 与脱壳 `v1.5` 收口**」五波顺位推进，一次性完整交付：

| 实施阶段 | 下游详规 | 前置准入门禁 | 核心交付物与里程碑验收标准 |
| :---: | :--- | :--- | :--- |
| **底座协同（已完成本地验真）** | 底座增强 (`B97` / `B98` / `C27`) | **已完成（`dev` 闭环并刷新本地 `1.2.3-SNAPSHOT` / `1.2.1-SNAPSHOT` 验真就绪）** | [`#1296`](https://github.com/atengk/ateng-boot/issues/1296)（`b9307bb5`）、[`#1297`](https://github.com/atengk/ateng-boot/issues/1297)（`588a016c`）与 [`#228`](https://github.com/atengk/ateng-cloud/issues/228)（`d185224`）均已闭环并无痕刷新本地快照，合入 `main` 前与 `B90~B96`/`C26` 合流一次递进发版锁版 |
| **Phase 5-A（已完成交付）** | **[`Spec 13A`](./phase5-spec13a-kernel-and-extensions-sync.md)**：内核多设备安全接缝、既有 6 项扩展增量联动与双轨管理端同步 | **已完成（[`#402`](https://github.com/atengk/ateng-solid/issues/402) 闭环）** | `auth`/`common` 桌面 `7d/24h` 会话、员工会话自管、单端登出防误杀 SSO、`SolidGlobalSearchProvider` SPI 与 `system-api` 同事卡；`ext-file` 断点/秒传/外链/个人库、`ext-document` 打印预设/审计、`ext-notice` 游标/免打扰、`ext-task-center` 通知桥、`ext-workflow` 批量同意、`ext-sso-server` 自定义 Scheme；双管理端同步 3 处治理面 |
| **Phase 5-B（已完成交付）** | **`Spec 13B`**：新建双官方扩展 `ext-desktop` 与 `ext-workspace` 及 Cloud 三壳/管理端同步 | **已完成（`#412` / `#413 ~ #420` 闭环）** | 落地 `ateng-solid-ext-desktop`（`68000`/`129000`/Flyway `280`、签名更新清单、终端台账与 `129010` 擦除闭环）+ 双管理端 2 治理页；落地 `ateng-solid-ext-workspace`（`69000`/`130000`/Flyway `290`、3+1 表个人隔离同步、通讯录与 6 源并发聚合检索）；Cloud 网关三源路由、操作日志脱敏、ArchUnit 规则 41~43、Compose 围栏与 22 项脱壳清册前瞻登记 |
| **Phase 5-C（已完成交付）** | **[`Spec 13C`](./phase5-spec13c-desktop-repo-and-core-shell.md)**：`ateng-solid-desktop` 独立建仓与 Tauri v2 + React 19 纯内核底盘（6 项常驻） | **已完成（[`#421`](https://github.com/atengk/ateng-solid/issues/421) / `#422 ~ #427` 闭环）** | 创建 `atengk/ateng-solid-desktop`（`main`+`dev`、Apache 2.0、四域坐标与统一 Scheme `solid-desktop`、双速 CI + 三档签名、根仓 `workspace.sh` 最小挂接）；落地 React 19 + `@base-ui/react`（零 Radix 原语）+ React Compiler + `typescript ~6.0.3` + Rust 全托管 HTTP 网关（凭据零入 WebView + 11 项 `/admin/**` 契约 + `401` 单飞 `on_unauthorized_hook`）+ `keyring`/`rusqlite` 三维哈希隔离库/`store` + 6 位 PBKDF2 离线 PIN 锁与断网冷启 + 4 类窗口（macOS Overlay 真交通灯）+ `extension-wiring` 8 类零假占位槽位 + 纯内核 6 项常驻闭环（含低功耗零上云剪贴板历史、`xcap` 二进制直传截屏标注与一键脱敏诊断包） |
| **Phase 5-D（已完成交付）** | **[`Spec 13D`](./phase5-spec13d-desktop-extensions-and-native-print.md)**：`ateng-solid-desktop` 7 项扩展切片零耦合装配与原生 PDF 直打闭环 | **已完成（[`#428`](https://github.com/atengk/ateng-solid/issues/428) / `#429 ~ #436` 闭环）**；配套子仓 `ADR-0002` 与 `CONTEXT.md` 15 词真源 | 底盘零耦合扩展运行时升级（`ExtensionRuntimeHub` 跨窗广播、命名空间 `vault_ext_migrations`、三重门控 `EXT:<ID>` × `enabledExtensions` × `requiredPermissions`、统一右侧抽屉宿主槽、`dispatchBizUrl` 站内路由器与临时副本双态实剪守卫）；零横向耦合装配 7 项切片（`ext-desktop` 三维防伪擦除与双轨更新、`ext-workspace` 隔离库 4 表 + FTS5/Tiptap 规范 Markdown 与冲突副本/Pragmatic DnD 看板与 60s 到期提醒/片段/通讯录/`Spotlight` 6 源聚合、`ext-notice` Rust 单点 SSE/游标补拉/`111009` 降级/跨午夜 DND 与锁屏脱敏、`ext-workflow` 审批速办双栏与隔离库附件直开、`ext-file` Rust 500 MB 续传与截屏一键出 7 天外链、`ext-document` 套打/`pdfjs-dist` 预览/轻量水印盖章 + CUPS/Windows WinRT+GDI 零外挂直打与前置 `print-audit` 准入、`ext-task-center` 统一抽屉异步任务与下载定位）及全量离线三层单测 |
| **Phase 5-E（已完成交付）** | **[`Spec 13E`](./phase5-spec13e-workspace-e2e-and-customize.md)**：桌面端工作区纳管、全栈双态 E2E 验收、脚手架脱壳 `v1.5` 与全仓文档收口 | **已完成（[`#437`](https://github.com/atengk/ateng-solid/issues/437) / `#438`、`#439`、`#441 ~ #446` 全量闭环）** | Track 1 桌面仓最小源头收口与真 Bug 修复；`workspace.sh` 六仓工具分发与 `solid.sh` 59 参改 Bash 3.2 兼容 `KEY=VALUE` + `desktop_*` 双态目标；根仓 `e2e/` 升至 30 档（`ext-desktop`/`ext-workspace` + 两切片零 GUI/零外部 Mock `--suite desktop` + 4 项双标签内聚增量 + `ext=off` 守卫）；脱壳升级 `SCHEMA_VERSION = '1.5'`（`single-desktop` 前置探测、旧清单 `<= 1.4` 隐式收敛、四域标识与 `solid://` 稳定边界、双锁文件清理、7 项扩展 `desktop` 域、`guards.mjs` 6 项修补、`adapters/desktop.mjs`、`--verify` 双段门禁、`REAL-EXT-1 ~ 50` 真实副本脱壳回归）；产出 [`ateng-solid-desktop/docs/deployment.md`](../../ateng-solid-desktop/docs/deployment.md) 真机签收清单并拉平全仓 1:1 文档（上游底座 `B90~B98`/`C26~C27` 正式发版与 `main` 锁版独立交接） |
