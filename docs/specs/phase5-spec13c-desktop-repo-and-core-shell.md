# 第五阶段详细实施规格 — Spec 13C：`ateng-solid-desktop` 独立建仓与 Tauri v2 + React 19 纯内核底盘（6 项常驻）

> **文档状态**：`已完成工程交付与 1:1 文档收口`（追踪规格单：[`atengk/ateng-solid#421`](https://github.com/atengk/ateng-solid/issues/421)，子工单 `#422 ~ #427` 已全部在 `dev` 交付闭环；前置 [`Spec 13A`](./phase5-spec13a-kernel-and-extensions-sync.md) 与 [`Spec 13B`](./phase5-spec13b-ext-desktop-and-ext-workspace.md) 后端多设备安全接缝、个人在线设备自管及双官方扩展均已在 `dev` 闭环落地，上游底座 `B97` / `B98` / `C27` 本地 `-SNAPSHOT` 已验真就绪）。
>
> **上游蓝图、ADR 与领域真源**：
> - [第五阶段跨平台桌面端架构总蓝图](./phase5-desktop-blueprint.md)
> - [`ADR-0015`（跨平台桌面工作台架构、Tauri v2 + React 19 选型与多模块协同决策）](../adr/0015-cross-platform-desktop-and-companion-architecture.md) · [`ADR-0004`（前端底座豁免边界）](../adr/0004-foundation-driven-framework-coevolution.md) · [`ADR-0009`（统一低冲突端口规范 · 分配 `28003`）](../adr/0009-unified-low-conflict-port-scheme.md)
> - [跨端通信协议与数据契约规范](../agents/contracts.md) · [编码规范与架构拆解准则](../agents/coding-standards.md) · [文档 1:1 保真与模块规范](../agents/documentation-specification.md) · [Issue 跟踪器与工单协作规范](../agents/issue-tracker.md)
> - [第五阶段桌面端高保真可交互原型套件](../prototypes/phase5-desktop/README.md) · [Tauri v2 与渲染层一手调研](./_research/phase5-desktop-tauri-and-frontend-stack.md) · [工作区脚本、E2E 与脱壳 `v1.5` 调研](./_research/phase5-desktop-workspace-and-customize-seams.md)
> - 子仓拟随建仓落盘决策与词典：`ateng-solid-desktop/CONTEXT.md` · `ateng-solid-desktop/docs/adr/0001-rust-managed-gateway-scoped-vault-and-multi-window-runtime.md`

---

## 1. 问题陈述 (Problem Statement)

随着 [`Spec 13A`](./phase5-spec13a-kernel-and-extensions-sync.md)（内核 `DESKTOP` 多设备长会话、员工在线设备自管与既有 6 项企业扩展联动）与 [`Spec 13B`](./phase5-spec13b-ext-desktop-and-ext-workspace.md)（`ext-desktop`、`ext-workspace` 双官方扩展与双轨管理端治理面）在后端完成闭环，第五阶段面向企业内部员工（`sys_user`）的官方跨平台桌面效率工作台仍缺少独立原生客户端仓库与纯内核常驻底盘，具体表现为五类明确缺口：

1. **缺少独立 Tauri v2 + React 19 桌面子仓与双速工程治理基线**：工作区尚无 `atengk/ateng-solid-desktop` 独立仓库、四域无冲突工程标识、双速 GitHub Actions CI（日常低成本 Linux 静态/单测门禁 + 条件触发三端打包与三档渐进式签名/更新模板）、本地 `.githooks` 防护以及根工作区公共规约同步挂接。
2. **缺少零 CORS 摩擦且凭据零暴露给 WebView 的桌面网络与多环境认证底座**：员工需在开发、预发与生产多套后端环境间高效切换，并复用 `/admin/**` + `satoken-admin` 获得 `DESKTOP` 独立长会话（默认 `7d / 24h`）与账密 / OTP / MFA 全流程；若由 WebView 直接发请求并持有明文长效令牌，既会遭遇 `tauri://localhost` CORS 阻断与通配 HTTP 权限暴露，又会在多窗口间放大凭据同步与 XSS 泄露风险。
3. **缺少多环境、多租户、多账号物理分库隔离与离线防窥保护**：桌面工作台须支持重启断网时依托上次身份快照进入离线受控工作态，在切换服务端环境或账号时绝对避免数据串库，在离席时提供离线可用的 6 位本机快捷 PIN 锁屏，并为后续 `ext-desktop` 远程擦除（`129010`）预留一键物理粉碎隔离库的能力。
4. **缺少发挥操作系统原生价值的高频纯内核办公体验**：在后端未开启任何可选扩展（纯内核零扩展态）时，员工仍需拥有贴合 Windows 与 macOS 原生习惯的无边框窗口壳、系统托盘常驻与贴靠弹层、跨应用 `Spotlight` 全局命令面板、低功耗且零上云防泄密的本地剪贴板历史、多屏高 DPI 安全的全局截屏选区标注以及一键导出脱敏诊断排障包。
5. **缺少面向 7 项扩展的零假占位声明式装配底座**：若不在建仓期一次性定型前后端对称无环分层、声明式扩展槽位与按「窗口 × 扩展」拆分的最小权限 Capability，后续 `Spec 13D` 装配 7 项扩展切片与 `Spec 13E` 升级脱壳 `v1.5` 物理裁剪时将产生大量返工与残留。

---

## 2. 整体方案 (Solution)

独立创建公开仓库 `atengk/ateng-solid-desktop`（Windows x64 + macOS Apple Silicon / Intel 双一等公民，Linux 源码兼容与 CI 可构建；永久不引入 `ateng-ui` 并显式豁免前端 `yalc` 门禁，占用开发端口 `28003`），一次性交付全生命周期工程治理、纯内核 6 项常驻底盘与零重构扩展装配底座：

1. **独立建仓、四域坐标、治理守卫与双速 CI**：
   - 锁定四域无冲突默认工程坐标与统一自定义 URL Scheme `solid-desktop`；建立 `main`（只读发布）+ `dev`（日常开发）双分支、Apache 2.0 开源治理套件、Node 22+ 三源版本号原子同步脚本、幂等扩展围栏守卫脚本、`.githooks` 对称守卫与双速 GitHub Actions（日常 PR 走 1× 成本 `ubuntu-22.04` 快速门禁，三端打包与三档签名按条件触发）；同步将新仓加入根仓 [`scripts/workspace.sh`](../../scripts/workspace.sh) 的 `REPOS` 数组（脱壳适配器留空至 `Spec 13E`）。
2. **Rust 全托管 HTTP 网关与 11 项 `/admin/**` 契约 1:1 对接**：
   - Tauri 原生运行态下，所有业务 HTTP 请求由前端传站内相对路径交由 Rust 单例 `reqwest::Client`（启 `rustls-tls-native-roots` + `system-proxy`）校验并拼接当前激活连接配置基址发出，自动从 Rust 内存/`keyring` 注入 `satoken-admin` 及 `X-Client-Device=DESKTOP` / `X-Device-Id` / `X-Tenant-Id` / `X-App-Platform` / `X-App-Version` / `X-Trace-Id` / `Accept-Language`，**前端 JS 内存永远不接触明文 `satoken-admin`**；
   - 1:1 消费已闭环的账密（图形验证码 + 多租户编码 + `101004` 锁定倒计时）+ `ext-auth-otp`（`sms`/`email` + `112005` 冷却）+ `ext-auth-mfa` 二阶段（6 位 TOTP / 恢复码 + 强制首绑本地离线渲染 `otpauth://` SVG 二维码与 8 组恢复码敏感复制跳过剪贴板历史）+ 个人摘要、自助改密与个人在线终端精准下线；预留 `solid-desktop://` 单实例深链路由骨架与 `401` 单飞 `on_unauthorized_hook`（默认保留未来 `ext-desktop` 设备防伪密钥）；纯浏览器 `28003` 预览态经传输桥优雅降级至 Vite 同源 `/admin` 代理。
3. **连接配置、三层物理隔离存储与本机 6 位离线 PIN 锁屏**：
   - 每套连接配置（Connection Profile）在 `keyring 4.2` 持有独立会话槽位以支持多环境秒切；Rust 直调 `rusqlite 0.44`（`bundled` + WAL + FTS5）按 `(profileId, ownerTenantId, userId)` 哈希物理分目录隔离，支撑断网冷启动进入离线受控工作态及未来 `129010` 一键物理粉碎；Linux 缺失 Secret Service 守护进程时 Fail-Closed 降级纯进程内存态（严禁明文落盘）；
   - 本机 6 位快捷 PIN 锁屏默认关闭、按账号自主开启，采用 16 字节随机盐 + `PBKDF2-HMAC-SHA256`（100,000 轮）存 `keyring`，支持闲置自动锁屏、手动热键锁屏及连错 5 次清本机令牌与 PIN 退回登录页（保留离线隔离库）。
4. **单 Bundle 四类原生窗口、跨平台标题栏/托盘与纯内核 6 项常驻闭环**：
   - 单前端产物多入口 Hash 路由驱动 `main`（`visible: false` + `window-state` 防白闪；macOS 原生 Overlay 交通灯 + 左侧 `76px` 安全距，Win/Linux 42px 自定义无边框标题栏）、`spotlight`（预热 Hide/Show）、`tray-popover`（预热贴靠托盘锚点）与 `capture-overlay`（按需动态建毁），Rust 托管状态作为唯一真源经 `solid://state-changed` 广播同步全部存活窗口；
   - 交付纯内核 3 项常驻主导航（今日聚焦 / 本地剪贴板历史 / 设置）与全套高频原生能力：系统托盘交互、3 组全局热键（冲突状态可视与设置页录制改绑）、轻量静态双语（`zh-CN`/`en-US`/跟随系统）与三态 `--solid-desktop-*` Cobalt 主题、低功耗零上云本地剪贴板历史（OS 变更序号监控、`trigram` FTS5 + 1~2 字符 `LIKE` 混合检索、图片落盘 `clipboard_blobs/`、500 条非置顶 FIFO 淘汰）、当前鼠标所在屏 `xcap 0.11` 冻结帧二进制直传与 4 工具选区标注、Web 后台安全直达书签（禁 URL 传令牌）以及一键导出脱敏诊断包（`.zip`）。
5. **零假占位声明式扩展装配底座（面向 `Spec 13D` 零重构）**：
   - 确立前后端对称无环分层与单点 `extension-wiring` 8 类声明槽位及 `EXT:<ID>` 围栏；本期不创建任何假占位页，重型扩展独占库（`@tiptap/react`、`@atlaskit/pragmatic-drag-and-drop`、`pdfjs-dist`）后置至 `Spec 13D`，通过离线单测注入测试切片验真 `0 ⇄ 7` 扩展任意组合动态收敛。

---

## 3. 用户故事 (User Stories)

### 3.1 企业内部员工（桌面效率工作台日常使用者）
1. 作为企业内部员工，我希望在首次启动桌面端时通过清晰的环境连接配置（填写后端地址、可选配套 Web 后台地址与默认租户编码并一键探测连接）快速连入公司服务端，以便零手工改配置文件即可上线使用。
2. 作为同时在开发、预发与生产多套环境办公的研发或运维人员，我希望维护多条命名连接配置并在顶栏一键切换环境，切换至已登录过的环境时直接恢复会话并切换至对应的本地离线隔离库，切换至未登录环境时平滑进入登录页，以便高效并行排查且绝不串数据。
3. 作为连接企业内网 HTTPS（自签 CA）或需走公司系统代理的内部员工，我希望桌面端自动继承操作系统根证书与系统代理设置，并在确实需要连接受信内网明文 HTTP 服务时可显式勾选允许且看到安全警示，以便开箱适配复杂企业内网。
4. 作为内部员工，我希望使用账号密码（按服务端配置自动展示图形验证码、租户编码输入与 `101004` 锁定倒计时）登录桌面端，并自动签发与浏览器互不顶号的 `DESKTOP` 独立长会话（默认 `7d / 24h`），以便多端并行办公免于频繁重登。
5. 作为所属企业开启了短信或邮箱验证码登录的员工，我希望登录页依据 `login-config` 自动显现对应 OTP 入口，支持发送验证码、展示脱敏目标与 `112005` 冷却倒计时并一键登录，以便免记密码快速接入。
6. 作为开启了 MFA 多因素认证的员工，我希望在输入账密后平滑进入二阶段 6 位 TOTP 或一次性恢复码核验，全程锁定桌面终端身份不降级为普通 Web 会话；若触发强制首绑，我希望应用完全离线本地渲染 `otpauth://` 二维码供认证器扫码，并在首绑完成后一次性展示 8 组恢复码、支持另存 `.txt` 或一键复制（且该复制绝不被记入本地剪贴板历史），以便兼顾安全与便捷。
7. 作为使用初始或重置密码登录的员工，我希望在收到服务端 `passwordNeedsChange` 提示时能在桌面设置页直接完成自助改密，改密成功后本机自动清理会话并退回登录页，以便即时消除弱口令风险。
8. 作为注重账号安全的内部员工，我希望在设置页查看本人所有活跃在线终端（区分 PC 网页端与桌面工作台及终端指纹）并精准下线不再使用的其他设备（同时阻止误踢当前设备），以便自主管控个人会话。
9. 作为经常短暂离席的员工，我希望按需在设置页为当前账号开启 6 位本机快捷 PIN 锁屏并设置闲置自动锁屏时长（5 / 15 / 30 分钟），随时用 `Cmd/Ctrl+Shift+L` 立即锁屏、断网离线也可解锁；若他人连续输错 5 次 PIN，系统自动清空本机登录令牌退回登录页但保留我的本地离线隔离库，以便防窥且不丢本地数据。
10. 作为差旅或弱网环境下的员工，我希望重启桌面端时若服务端暂不可达但本机仍持有未过期会话，能凭上次身份快照进入离线受控工作态并在顶部看到明确离线提示，照常翻阅剪贴板历史与截屏标注，待网络恢复后自动静默校验会话有效性，以便离线办公不中断。
11. 作为 macOS 与 Windows 双平台员工，我希望在 macOS 上保留系统原生交通灯与平滑圆角，在 Windows 上拥有贴合系统的 42px 自定义无边框标题栏，重启应用时自动静默恢复上次多屏窗口坐标与尺寸且不出现白闪，以便获得真正原生桌面质感。
12. 作为习惯将效率工具常驻后台的员工，我希望点击关闭按钮默认收起至系统托盘（可在设置中改为关闭即退出，Linux 端默认直接退出防无图标孤儿进程），左键点击托盘弹出贴靠锚点的快捷弹层，右键呼出原生菜单，以便随时零延迟唤醒。
13. 作为键盘流重度用户，我希望在任意外部应用中按下 `Option/Alt+Space` 瞬时在鼠标所在屏幕居中呼出全局命令面板（`Spotlight`），支持方向键、回车、中文输入法防误触与 `Esc` 隐藏，快速执行原生动作、切换环境、检索本地剪贴板历史或一键直达 Web 后台常用路由，以便双手不离键盘完成高频操作。
14. 作为需要频繁粘贴代码、命令或审批话术的员工，我希望桌面端在后台低功耗自动记录本机文本、代码与图片剪贴历史，支持按类型筛选、中文连续子串秒搜、置顶防淘汰、一键隐私暂停与清空历史，并严格确保所有剪贴记录仅存于当前账号本地隔离库、绝不上云，以便高效复用又杜绝泄密。
15. 作为需要快速反馈问题或留存凭证的员工，我希望按下 `Option/Alt+Shift+A` 立即冻结当前鼠标所在屏幕并进入无卡顿选区标注窗，使用矩形框、箭头、马赛克打码与文字标注（含颜色粗细与撤销），直接回车复制进系统剪贴板或另存 PNG，且在 macOS 缺少录屏权限时收到一键跳转系统设置的清晰引导，以便替代第三方截屏软件完成日常沟通。
16. 作为需要偶尔进入管理后台维护组织架构或流程设计器的员工，我希望通过左侧底栏「Web 后台」按钮或首页/命令面板书签（支持内置默认与自定义增删书签）调用系统浏览器直达对应页面，且系统绝不在 URL 中拼接登录令牌，以便兼顾便捷跳转与浏览器历史安全。
17. 作为需要切换视觉外观或语言环境的员工，我希望在设置页自由切换浅色/深色/跟随系统三态 Cobalt 主题与中文/英文/跟随系统双语，且变更即时同步至主窗口、命令面板与托盘弹层全部存活窗口，以便各窗口视觉始终统一。
18. 作为遇到快捷键与其他软件冲突的员工，我希望在设置页直观查看每条全局快捷键的系统注册状态（已注册 / 冲突 / Wayland 不支持），支持现场录制改绑与一键恢复默认，以便零阻塞化解热键冲突。
19. 作为遇到网络或终端异常需向技术支持求助的员工，我希望通过设置页或命令面板一键导出脱敏诊断包（`.zip`），自动打包本机滚动日志与环境摘要并剥离所有令牌、密码、Cookie 与签名，以便安全高效协同排障。

### 3.2 平台安全、前端/客户端研发与开源维护者
20. 作为应用安全负责人，我希望 `satoken-admin` 令牌永远不进入 WebView JS 内存，所有后端请求由 Rust 校验站内相对路径并限定当前激活环境基址发出，Tauri Capability 零通配 `http://**` 放行，且 Linux 无系统密钥环守护进程时 Fail-Closed 降级进程内存态绝不明文写盘，以便守住桌面长会话防线。
21. 作为后续 `Spec 13D`（7 项扩展装配）的开发者，我希望 `Spec 13C` 一次性铺平 `extension-wiring` 8 类扩展槽位、按「窗口 × 扩展」拆分的 Capability 目录结构、Rust `401` 单飞 `on_unauthorized_hook`（不误清 `ext-desktop` 设备防伪凭据）以及稳定的 `X-Device-Id` 持久化策略（遇 `129011` 可手动重置），以便 `Spec 13D` 零重构逐项挂载 7 项扩展。
22. 作为负责跨端视觉验收或暂未安装本地 Rust/MSVC 工具链的前端开发者，我希望执行纯 Vite 开发预览（端口 `28003`）时前端能自动通过同源 `/admin` 代理真实联调登录与纯内核界面，并在触及原生能力时友好提示而不白屏崩溃，以便低门槛协同研发。
23. 作为开源项目维护者与企业下游定制者，我希望 `atengk/ateng-solid-desktop` 建仓即具备双速 GitHub Actions CI（PR 低成本 Linux 门禁 + 条件触发三端打包与三档自动分级签名）、`.githooks` 禁用依赖与零凭据守卫、三源版本号原子同步发版脚本及根工作区公共规约单向同步校验，以便全生命周期工程治理一步到位。

---

## 4. 实施决策 (Implementation Decisions)

### 4.1 独立建仓、四域坐标、治理守卫与双速 CI
1. **公开仓库与四域无冲突默认工程坐标**：
   - 创建公开 GitHub 仓库 `atengk/ateng-solid-desktop`（`main` 只读发布 + `dev` 日常开发），检出至工作区同级 `ateng-solid-desktop/`（已由根 `.gitignore` 忽略），采用 **Apache License 2.0**（`Copyright 2026 Ateng (atengk)`），配齐社区治理套件（`CODE_OF_CONDUCT.md`、`CONTRIBUTING.md`、`SECURITY.md`、`.cliff.toml`、`README.md`、`AGENTS.md`、`CONTEXT.md`、`llms.txt`、`docs/adr/`、`docs/agents/`）；
   - 四域工程标识锁定：仓库与主二进制名 `ateng-solid-desktop`、Tauri Bundle `identifier` `io.github.atengk.solid.desktop`、Rust Library 名 `ateng_solid_desktop_lib`、存储前缀与自定义 URL Scheme 统一锁定 **`solid-desktop`**（`solid-desktop://`，消除早期调研草稿与蓝图间的命名分歧，严格符合 RFC 3986 及 `Spec 13A` 白名单规范）；开发端口锁定 **`28003`**（`strictPort: true` 对齐 [`ADR-0009`](../adr/0009-unified-low-conflict-port-scheme.md)）。
2. **三源版本号发版脚本与本地 `.githooks`**：
   - `scripts/release.sh` 基于宿主 Node 22+ 原子同步 `package.json`、`src-tauri/tauri.conf.json` 与 `src-tauri/Cargo.toml` 根 `[package] version`，检测到 `cargo` 时追加 `cargo update --workspace --offline` 仅刷新 `Cargo.lock` 根包版本（不依赖第三方 `cargo-edit`）；
   - `.githooks/{commit-msg,pre-commit,pre-push}` 对称守卫：Conventional Commits 格式；禁用依赖黑名单（严禁引入 `@atengk/*`、`radix-ui`、`tauri-plugin-sql`、`tauri-plugin-stronghold`、`printers`、`tauri-plugin-printer`、`tauri-driver`、`@wdio/tauri-service`、`tauri-plugin-wdio-webdriver`）；零敏感文件入库（拦截 `.env.local`、`tauri.local.conf.json`、`*.key`、`*.p12`、`*.pfx`）；发布主干 `main`/`release/*`/`v*` 拦截 `Cargo.toml` 残留 `path = "../"` 本地路径依赖（全部扫描显式排除 `scripts/customize/**`）；
   - 内置幂等裁剪守卫脚本 `scripts/check-ext-prune.mjs`：在 `Spec 13C` 验证纯内核 `EXT:*` 围栏纯净无误删，并在 `Spec 13D` 扩展为 7 项切片双态临时副本裁剪验真。
3. **双速 GitHub Actions CI（两份独立工作流）**：
   - **快速门禁工作流（`.github/workflows/ci.yml`，每次 Push / PR，`ubuntu-22.04` 1× 成本）**：`validate-pr-title` ➔ `detect-changes` ➔ `boundary-guard`（禁用依赖/敏感文件/主干本地路径）➔ `frontend-verify`（`pnpm typecheck && pnpm lint && pnpm test && pnpm build` + `check-ext-prune`）➔ `rust-verify`（安装 `libwebkit2gtk-4.1-dev` 等最小 WebKit2GTK 4.1 依赖 + `Swatinem/rust-cache@v2` 执行 `cargo fmt --check && cargo clippy --all-targets -- -D warnings && cargo test`）➔ `all-checks-passed`；
   - **全平台原生打包工作流（`.github/workflows/build-native.yml`，10× macOS 成本保护：仅 `main` / `v*` Tag / PR 触及 `src-tauri/**` / 手动 `workflow_dispatch` 触发）**：矩阵覆盖 `windows-latest`（NSIS `.exe`）、`macos-latest`（`aarch64` + `x86_64` `.dmg` / `.app.tar.gz`）、`ubuntu-22.04`（低 GLIBC 2.35 `.AppImage` / `.deb`），统一由 `tauri-apps/tauri-action@v1` 按 Secrets 存在性自动分级切换三档签名（零 Secrets 纯开源无证书构建 ➔ 仅配 `TAURI_SIGNING_PRIVATE_KEY` 社区 Ed25519 自签更新 ➔ 补齐 Apple 公证与 Windows 商业代码签名）；
   - **本机 Windows MSVC 缺失时的推进纪律**：本机未补装 Visual Studio C++ Build Tools（`link.exe`）前，本地执行完整前端静态/单测/构建验证，Rust 静态与单测交由远端 `ci.yml` `rust-verify` 闭环验真；本机补装 MSVC 后即时无缝切回本地全验与 `pnpm tauri dev`。

### 4.2 前端技术栈、无环分层、`extension-wiring` 槽位与浏览器降级
1. **锁定纯内核技术基线（零死依赖分期）**：
   - 前端：`react 19.3.x` + `vite 8.x` + `@vitejs/plugin-react` + `babel-plugin-react-compiler` + `typescript ~6.0.3`（规避 `typescript-eslint` 与 TS 7 断层）+ `tailwindcss v4`（`@tailwindcss/vite`，独立 CSS 变量前缀 `--solid-desktop-*`）+ `shadcn/ui` v4（**唯一锁定 `@base-ui/react`，严禁混用 `radix-ui`**）+ `cmdk` + `react-router`（`HashRouter`）+ `zustand` + `@tanstack/react-query` + `@tanstack/react-virtual` + `lucide-react` + `sonner` + 轻量纯前端离线 SVG 二维码库（用于 MFA 首绑 `otpauth://` 本地渲染）；
   - 仅由 `Spec 13D` 扩展消费的重型前端库（`@tiptap/react`、`@atlaskit/pragmatic-drag-and-drop`、`pdfjs-dist`）**后置至 `Spec 13D`** 随对应切片按需引入，保持 `Spec 13C` 产物轻量零死依赖；
   - Rust 原生壳：`tauri 2.13.x` / `tauri-build 2.8.x` / `@tauri-apps/cli 2.13.x` / `@tauri-apps/api 2.13.x`（`tauri-plugin-single-instance` 带 `deep-link` feature 必须注册在首个 `.plugin(...)`）；搭配 `reqwest`（启 `rustls-tls-native-roots` + `system-proxy`）、`keyring 4.2`、`rusqlite 0.44`（`bundled` + WAL + FTS5）、`pbkdf2`/`hmac`/`sha2`（兼供 `Spec 13D` 防伪签名复用）、`zip`（脱敏诊断包）、`xcap 0.11`（Windows 启 `wgc`）、`tauri-plugin-macos-permissions` 及必需 Tauri 官方桌面插件（`store`、`log`、`autostart`、`deep-link`、`dialog`、`fs`、`opener`、`window-state`、`clipboard-manager`、`notification`、`global-shortcut`、`os`、`process`、`positioner`）。
2. **前后端对称无环分层与事件清理守卫**：
   - 前端依赖严格单向无环：`bridge`（唯一 IPC / HTTP / 事件适配层，内建含 `cancelled` 异步清理守卫的 `useTauriEvent` Hook 根治 `React.StrictMode` 双挂载重复监听；ESLint `no-restricted-imports` 严禁业务代码直接导入 `@tauri-apps/api` 或各插件 `invoke`/`listen`，排除 `scripts/customize/**`）➔ `core`（品牌单源、Cobalt Tokens、`@base-ui/react` UI 原语、连接配置、认证、锁屏、窗口壳、Spotlight、剪贴板历史、截屏标注、设置与诊断）➔ `modules/ext-<id>`（7 项扩展零横向耦合目录）➔ `app/extension-wiring`；
   - Rust 壳对称划分为 `core`（网关、凭据、隔离库、状态广播、窗口/托盘/热键、剪贴板、截屏、诊断）与 `modules`（预留 7 项扩展模块挂点）；Tauri Capabilities 按「窗口 × 扩展」物理拆分 `core-main.json`、`core-spotlight.json`、`core-tray.json`、`core-capture.json` 与未来的 `ext-<id>.json`（`spotlight` 与 `tray-popover` 零文件系统写权限）。
3. **单点 `extension-wiring` 8 类声明槽位（零假占位页）**：
   - 在 `extension-wiring` 一次性定义面向 7 项扩展（`desktop`、`workspace`、`notice`、`workflow`、`file`、`document`、`task-center`）的 8 类只读注册槽位与 `// === EXT:<ID>:START/END ===` 围栏：① 主导航轨项；② 今日聚焦聚合卡片；③ Spotlight 检索分组提供者；④ 系统托盘未读计数与动态槽；⑤ 顶栏微标与右侧抽屉（更新胶囊、免打扰状态联动、传输与任务抽屉）；⑥ 截屏标注底部动作槽；⑦ 设置页扩展分组；⑧ 登录/登出/切环境生命周期清理钩子；
   - 每个槽位同时受「编译期围栏注册」与「运行期 `AdminProfileVO.enabledExtensions` 列表」双重门控；`Spec 13C` 运行态不创建任何假占位页，左侧 64px 导航轨干净收敛为 **3 项常驻入口（聚焦 / 剪贴板历史 / 设置）** + 底部「Web 后台」外链按钮。
4. **纯浏览器 `28003` 预览降级**：
   - `bridge` 启动时探测是否存在 Tauri 原生运行时（`__TAURI_INTERNALS__`）；在纯浏览器 `http://localhost:28003` 开发预览态下，自动切换至基于 Vite 同源 `/admin` 代理的 `fetch` 适配器，使登录、Profile、聚焦、设置与在线会话等核心界面可真实联调本地 `28100` 后端；触及截屏、系统托盘、全局热键、原生 Keychain 或本地 SQLite 等桌面专属能力时，返回结构化能力不可用态并展示温和中文引导而非抛出未捕获异常。

### 4.3 Rust 全托管 HTTP 网关、11 项 `/admin/**` 契约与 `401` 单飞状态机
1. **Rust 全托管网关与凭据零入 WebView 不变量**：
   - 前端调用受控 Rust API 代理 Command 时**仅允许传入站内相对路径**（强制 `/` 开头，严禁 `//`、`..`、协议前缀或绝对外部 URL），由 Rust 校验后拼接当前激活 Profile 的 `apiBaseUrl` 发出；
   - Rust 单例 `reqwest::Client` 自动注入标准管理端与桌面多设备头：`satoken-admin`（仅登录态从 Rust 内存/Keyring 注入裸 Token，**严禁任何 Command 向前端返回原始 `satoken-admin`**）、`X-Client-Device: DESKTOP`、`X-Device-Id`、`X-Tenant-Id`（登录态始终取归属租户 `ownerTenantId`）、`X-App-Platform`（`WINDOWS`/`MACOS`/`LINUX`）、`X-App-Version`、`X-Trace-Id`、`Accept-Language`（`zh-CN`/`en-US`）；
   - 统一解包后端 `Result<T>` 信封为强类型结果或 `DesktopApiError { kind: "Network" | "Http" | "Business" | "Unauthorized" | "Cancelled", code?, msg, traceId?, httpStatus?, details? }`（完整透传 `101004` 的 `{ lockType, remainSeconds }` 与 `112005` 的 `{ retryAfterSeconds }` 供前端倒计时消费）；
   - **`401` 单飞与 `Spec 13D` 远程擦除接缝**：Rust 侧维护单飞锁，多窗口并发遇 HTTP `401` 或业务码 `401` 时仅触发 1 次清态——清除当前 Profile 的内存与 Keychain `satoken-admin`、关闭当前隔离库连接、执行扩展清态钩子并广播 `solid://session-expired` 退回登录页；同时预留 `on_unauthorized_hook` 异步钩子位，**默认不清除该 Profile 未来归属 `ext-desktop` 的 `deviceRecordId` / `deviceSecret`**，保障 `Spec 13D` 可在 `401` 后凭防伪签名可靠完成 `wipe-check -> 129010`。
2. **1:1 消费后端 11 项已闭环 `/admin/**` 契约（零改后端/管理端）**：

| 域 | 方法与路径 | 鉴权 | 桌面端核心消费行为 |
| :--- | :--- | :---: | :--- |
| **登录前置** | `GET /admin/auth/login-config` | 匿名 | 连接探活与登录表单动态装配（`tenantEnabled`、`captchaEnabled`、`enabledGrantTypes`、`auth-otp` 与 `auth-mfa` 元数据） |
| **图形验证码** | `GET /admin/auth/captcha` | 匿名 | 当 `captchaEnabled=true` 时拉取 `captchaKey` 与 `imageBase64` 渲染并支持点击刷新 |
| **OTP 发码** | `POST /admin/ext/auth-otp/send` | 匿名 | 当 `enabledGrantTypes` 含 `sms`/`email` 时发码（含可选图形验证码与 `tenantCode`），处理 `112005` 冷却秒数 |
| **多态登录** | `POST /admin/auth/login` | 匿名 | 统一携带 `X-Client-Device=DESKTOP` + `X-Device-Id`；支持 `password`、`sms`/`email`（`extras: { target, code }`）与二阶段 `mfa`（`extras: { challengeToken, method, code }`）；登录成功后由 Rust 直接截留 `tokenValue` 写入 Keyring 而不返还前端，仅向前端返回会话摘要与 MFA 一次性恢复码 |
| **MFA 首绑初始化** | `POST /admin/ext/auth-mfa/setup/init` | 匿名 | 接收 `mfaSetupRequired=true` 的 `challengeToken`，获取 `secret`、`otpauthUri`、`digits`、`period`，本地离线渲染 SVG 二维码与手工密钥 |
| **主动注销** | `POST /admin/auth/logout` | 登录 | 注销当前桌面长会话（后端末会话护栏不误杀 Web 端 SSO），随后清理当前 Profile 本地 Token、重置 PIN 锁态并关闭当前 Vault |
| **身份与能力水合** | `GET /admin/auth/info` | 登录 | 获取 `AdminProfileVO`（含雪花 `string` 主键 `userId`/`tenantId`、`enabledExtensions`、`passwordNeedsChange`），持久化非敏身份快照支撑断网冷启 |
| **个人资料摘要** | `GET /admin/auth/profile` | 登录 | 设置页展示个人部门、岗位、角色与归属租户信息（头像与详细资料编辑一键跳 Web 后台） |
| **自助改密** | `PUT /admin/auth/password` | 登录 | 设置页修改登录密码，成功后立即触发本地清态退回登录页（与后端全端强退一致） |
| **个人在线终端** | `GET /admin/auth/profile/sessions` | 登录 | 设置页展示本人所有活跃会话（`WEB` / `DESKTOP`、`deviceId`、`clientIp`、`loginTime`、`currentSession`） |
| **单端精准下线** | `DELETE /admin/auth/profile/sessions/{sessionId}` | 登录 | 精准下线其他设备会话，前端禁用当前设备按钮并对 `101007` 做兜底提示 |

3. **预留深链骨架与 MFA 恢复码安全边界**：
   - Rust 侧注册 `solid-desktop://` 单实例深链转发（Windows/Linux 经 `single-instance` `deep-link` feature，macOS 经 `tauri-plugin-deep-link` 事件），支持站内安全导航路由（如 `solid-desktop://open?view=...`）并预留 `solid-desktop://auth/...` 回调处理器槽位，**不在本期渲染无法换出 `satoken-admin` 的伪 SSO/社交登录按钮**；
   - MFA 强制首绑完成弹出 8 组 `mfaRecoveryCodes` 时，提供「另存 `.txt`（`dialog`）」与「一键复制」——后者强制调用专用 Rust Command `clipboard_write_sensitive`，写入系统剪贴板的同时向监控线程登记一次性内容哈希豁免，确保恢复码绝不落盘本地剪贴板历史。

### 4.4 连接配置、三层物理隔离存储、`Scoped Local Vault` 与 6 位离线 PIN 锁屏
1. **连接配置（Connection Profile）与多租户边界**：
   - 每条 Profile 含 `id`、`name`、`apiBaseUrl`、`webAdminUrl?`、`defaultTenantCode?`、`allowInsecureHttp`（默认 `false`）、`lastLoginSummary?`，持久化于 `tauri-plugin-store`；
   - 首启无配置时：开发构建自动预置本地联调环境（`http://127.0.0.1:28100` / `http://localhost:28000`），生产构建若 `BrandConfig` 预设了默认企业基址则预置之，否则展示首次连接配置引导卡（输入基址并探活 `/admin/auth/login-config` 后进入登录）；生产构建下默认要求 `https://` 或回环 `http://127.0.0.1|localhost`，仅用户显式勾选「允许受信内网 HTTP」才放行明文局域网地址并常驻警示微标；
   - 每套 Profile 在 Keyring 中拥有独立会话槽位，支持顶栏一键切换环境并自动切至目标隔离库；桌面端作为个人效率工作台，严格对齐后端个人接口免疫观察态设计，不提供超管跨租户观察态下拉，仅在登录页按 `tenantEnabled` 展示 `tenantCode` 并在非默认租户 `"0"` 时于顶部显示归属租户标识条。
2. **三层存储隔离、`X-Device-Id` 与 Keyring 降级红线**：
   - **层 ① `keyring 4.2`（高敏凭据）**：Service 名绑定白标 `desktopIdentifier`，按 `profileId` 存储 `satoken-admin`、按 `(profileId, ownerTenantId, userId)` 存储 6 位 PIN 盐与哈希（并预留 `ext-desktop` 设备防伪凭据槽位）；Linux 缺失 Secret Service 守护进程时 **Fail-Closed 降级至纯进程内存态**（顶部提示重启失效、禁用 PIN 持久锁，严禁明文写盘）；仅在 `#[cfg(debug_assertions)]` 编译态支持显式环境变量 `SOLID_DESKTOP_DEV_MEMORY_KEYRING=1` 走内存桩缓解 macOS 未签名开发重编弹框，Release 二进制物理不含此代码路径；
   - **层 ② Rust `rusqlite 0.44` 离线隔离库（Scoped Local Vault）**：每个登录态按 `$APPDATA/vaults/<sha256(profileId + "\0" + ownerTenantId + "\0" + userId)[..16]>/` 物理分目录，内含 `vault.db`（启动即设 `journal_mode=WAL`、`synchronous=NORMAL`、`busy_timeout=5000`、`foreign_keys=ON` 及版本化迁移表 `vault_migrations`）、`clipboard_blobs/` 与 `temp/`；未来 `129010` 擦除只需关闭连接并递归删除该目录即可 100% 物理粉碎；
   - **层 ③ `tauri-plugin-store 2.5`（非敏偏好与终端指纹）**：保存 Profile 列表、主题/双语、快捷键映射、Web 自定义书签、关闭行为偏好及持久化终端指纹 `X-Device-Id`（首启生成固定格式 `dt-<os>-<uuid_hex32>`，严格满足 `^[a-zA-Z0-9._:-]{8,64}$`；常规登出与远程擦除保持不变以兼容 `Spec 13B` 管理员恢复信任，遇 `129011` 时在登录页提供「重置本机终端指纹」逃生按钮）。
3. **本机 6 位快捷 PIN 锁屏与断网冷启动离线工作态**：
   - PIN 锁屏默认关闭，已登录员工可在设置页为当前账号开启/修改/关闭，并配置闲置自动锁屏时长（关闭 / 5 / 15 / 30 分钟，默认 15 分钟）；
   - PIN 派生采用 16 字节 CSPRNG 随机盐 + **`PBKDF2-HMAC-SHA256`（100,000 轮）**，校验采用恒定时间比对；连续输错 **5 次**自动清空当前 Profile 的 `satoken-admin` 与该账号 PIN 哈希并退回登录页（**保留离线隔离库**，本人重登后完整恢复）；
   - 冷启动检测到当前 Profile 存在本地会话快照且 Keyring 持有令牌但后端网络不可达时，允许凭最近缓存的 `AdminProfileVO` 快照进入**离线受控工作态**（顶栏非阻塞离线提示条，纯本地剪贴板历史、截屏标注与未来离线便签照常可用），网络恢复或用户点「立即重试」时自动静默校验 `GET /admin/auth/info`（若已失效走 `401` 单飞退登）。

### 4.5 四类窗口、跨平台标题栏/托盘、全局快捷键与视觉双语
1. **单前端 Bundle 多入口 Hash 路由四窗拓扑**：
   - `main`（主工作台窗，`#/main`）：配置 `visible: false`，经 `tauri-plugin-window-state` 静默恢复多屏几何后再首帧 `show()` 防白闪；macOS 启用 `titleBarStyle: "Overlay"` + `hiddenTitle: true` 保留真交通灯并在标题栏左侧预留 `76px` 安全区，Windows/Linux 采用 `decorations: false` + 42px 自定义无边框标题栏（`data-tauri-drag-region` + 原生风格窗口控制键）；Win/macOS 点关闭默认隐藏至托盘（设置可切关闭即退出），Linux 默认关闭即退出；
   - `spotlight`（全局命令面板窗，`#/spotlight`）：`visible: false` 预热常驻、排除 `window-state`，唤出时按当前鼠标所在显示器动态居中，失焦或按 `Esc` 仅 `hide()`；聚合纯内核快捷原生动作、环境切换、Web 书签、本地剪贴板历史及 `extension-wiring` 扩展检索槽位，完整处理中文 IME 组合态防误触；
   - `tray-popover`（系统托盘贴靠弹层，`#/tray-popover`）：`visible: false` 预热常驻、排除 `window-state`，左键点击托盘图标时经 `tauri-plugin-positioner` 贴靠锚点弹出（macOS 托盘启用单色模板图标 `.icon_as_template(true)`，Windows 额外支持双击托盘直唤 `main`），右键托盘弹原生系统菜单（打开主窗口、设置、退出）；
   - `capture-overlay`（截屏选区标注窗，`#/capture-overlay`）：按需在目标显示器全屏动态创建（`decorations: false`、`always_on_top: true`、`skip_taskbar: true`），确认或取消后立即销毁并释放 Rust 帧内存；
   - 全部共享状态（激活 Profile、认证态、锁屏态、在线/离线态、主题、双语、热键注册表、剪贴板监控开关）以 Rust `tauri::State` 为唯一真源，变更经 `solid://state-changed` 事件实时同步至所有存活窗口。
2. **全局与窗口快捷键、视觉令牌与轻量双语**：
   - 全局热键默认：`Option/Alt+Space`（Spotlight）、`Option/Alt+Shift+A`（截屏标注）、`Option/Alt+Shift+V`（呼出主窗并聚焦剪贴板历史）；启动逐条非阻断注册并记录 `registered | conflict | unsupported`（Linux Wayland 标 `unsupported`），设置页支持按键录制改绑、冲突预检与一键恢复默认；
   - 窗口内快捷键：`Cmd/Ctrl+K`（Spotlight）、`Cmd/Ctrl+1~7`（主导航切换，按实际可见项映射）、`Cmd/Ctrl+Shift+L`（锁屏）、`Cmd/Ctrl+,`（设置）、`J`/`K`/`Enter`（列表快速导航）；
   - 视觉延续 [Precision Slate & Cobalt 设计系统](./prd/design-system.md)（Light 主色 `#1D4ED8` / 画布 `#F6F7F9`；Dark 主色 `#3B82F6` / 画布 `#0B0F17`），支持浅色/深色/跟随系统三态与 `BrandConfig` 品牌单源（`SolidBrandMark` 零依赖 SVG 三态无图降级）；内置轻量静态双语词典（`zh-CN` / `en-US` / 跟随系统，零重型运行时 i18n 依赖）。

### 4.6 纯本地剪贴板历史、全局截屏选区标注、Web 书签与脱敏诊断包
1. **纯本地剪贴板历史（零上云，核心 Vault Schema）**：
   - 监控引擎在 Rust 后台低功耗运行：Windows 检测 `GetClipboardSequenceNumber`、macOS 检测 `NSPasteboard.changeCount`、Linux 兜底 `800ms` 轮询；仅序号递增且非未登录/非锁屏/非手动暂停/非敏感自写入豁免态时读取剪贴板并计算 SHA-256；
   - 文本/代码上限 `256 KB`（自动识别代码形态或纯文本），图片以 SHA-256 命名落盘至同 Vault `clipboard_blobs/<sha256>.png`（单图上限 `10 MB`）；相同内容哈希命中时仅更新 `updated_at` 置前不重复插行；非置顶记录默认上限 **500 条**，超限按时间 FIFO 淘汰并同步删除不再被引用的孤儿图片文件（置顶项豁免淘汰）；
   - 隔离库核心表结构（纯本地，绝不上云）：

```sql
CREATE TABLE clipboard_items (
  id           TEXT PRIMARY KEY,
  kind         TEXT NOT NULL CHECK (kind IN ('text', 'code', 'image')),
  content_hash TEXT NOT NULL UNIQUE,
  title        TEXT NOT NULL,
  text_content TEXT,
  blob_path    TEXT,
  image_width  INTEGER,
  image_height INTEGER,
  byte_size    INTEGER NOT NULL DEFAULT 0,
  pinned       INTEGER NOT NULL DEFAULT 0,
  created_at   INTEGER NOT NULL,
  updated_at   INTEGER NOT NULL
);

CREATE VIRTUAL TABLE clipboard_items_fts USING fts5(
  title,
  text_content,
  content='clipboard_items',
  content_rowid='rowid',
  tokenize='trigram'
);
```

   - 检索路由：关键词长度 `>= 3` 字符走 FTS5 `trigram` 毫秒级子串检索（天然支持连续中文与代码片段），`1 ~ 2` 字符短查询自动回退参数化 `LIKE ... ESCAPE '!'`；支持类型筛选（全部/文本/代码/图片）、一键回写系统剪贴板、置顶/取消置顶、单条删除、一键暂停记录（隐私豁免）与一键清空全部历史（同步清空 `clipboard_blobs/`）。
2. **全局截屏与选区标注（`xcap 0.11` + 二进制直传）**：
   - 触发前在 macOS 经 `tauri-plugin-macos-permissions` 校验录屏权限（未授则弹窗引导打开系统设置并提示授权后重启生效），在 Linux Wayland 遇采集受限时展示明确降级提示；
   - 按当前鼠标所在屏幕单屏抓帧（Windows 启用 `wgc` 并透传显示器逻辑/物理 `scaleFactor`），冻结帧字节暂存 Rust `CaptureSessionState`（一次性 `captureId`），经 Tauri v2 原生 **`tauri::ipc::Response` 二进制字节流**直传覆盖窗 Canvas 绘制（零磁盘落盘、零 Base64 JSON 膨胀），关闭窗口立即 `drop` 释放内存；
   - 标注工具集锁定 **4 项高频工具（矩形框、箭头、马赛克打码、文字标注）** + 颜色/粗细预设 + 撤销/重做栈 + 双击选区/`Enter` 复制进剪贴板（并记入本机剪贴板历史）+ 另存 PNG（`dialog`）+ `Esc` 取消；底部工具栏挂载 `extension-wiring` `captureActions` 槽位供 `Spec 13D` `ext-file` 注入「一键快传并复制外链」。
3. **Web 后台安全直达书签与一键脱敏诊断包**：
   - 书签模型存于 `tauri-plugin-store`（内置 3 项默认路由书签：用户与权限 `/system/user`、在线会话治理 `/system/online`、个人中心 `/profile`，支持员工新增/编辑/删除自定义书签），点击经 `tauri-plugin-opener` 调系统默认浏览器打开 `<profile.webAdminUrl><path>`，**严禁在 URL 拼接 `satoken-admin`**；
   - 一键导出脱敏诊断包（`.zip`）：由 Rust 汇总 `tauri-plugin-log` 最近滚动日志与环境/Profile/热键/扩展启用摘要，执行强正则脱敏（抹除 `satoken-admin`、Authorization/Bearer、Cookie、密码、提取码、MFA 密钥与签名等字段），经原生保存弹窗另存为 `solid-desktop-diag-YYYYMMDD-HHmmss.zip`。

### 4.7 根工作区最小前置挂接与子仓克制 ADR
1. **根工作区最小前置挂接**：在根仓 [`scripts/workspace.sh`](../../scripts/workspace.sh) 的 `REPOS` 数组追加 `ateng-solid-desktop`（`get_repo_adapter_file()` 保持留空至 `Spec 13E` 升级脱壳 `v1.5`），使 `sync-rules`、`check-rules`、`status`、`init`、`sync` 立即覆盖新仓并分发 4 份公共规约至 `ateng-solid-desktop/docs/agents/`（注：[`docs/agents/issue-tracker.md`](../agents/issue-tracker.md) 已预置 `[desktop]` 归属前缀）。
2. **子仓克制 ADR（仅 1 篇）**：在新建子仓落盘 `ateng-solid-desktop/docs/adr/0001-rust-managed-gateway-scoped-vault-and-multi-window-runtime.md`，记录三项难以逆转且具真实权衡的仓内架构决策：① Rust 全托管 HTTP 网关与凭据零入 WebView；② 按 `(profileId, ownerTenantId, userId)` 哈希分目录的 `Scoped Local Vault` 与 Keyring Fail-Closed 降级；③ 单 Bundle 四窗生命周期与 Rust 单一状态真源广播。
3. **根仓蓝图与 `ADR-0015` 实证校准**：同步在 [`ADR-0015`](../adr/0015-cross-platform-desktop-and-companion-architecture.md) 与 [`phase5-desktop-blueprint.md`](./phase5-desktop-blueprint.md) 补充 `Spec 13C` 实证校准注记（统一 URL Scheme 为 `solid-desktop`、说明桌面认证收敛为已闭环的账密/OTP/MFA + 深链骨架，避免与后端现状脱节）。

---

## 5. 测试决策 (Testing Decisions)

遵循“只断言公开契约与外显可观测行为，不 Mock 内部实现细节，将测试接缝收口至最少且最高层级”原则（镜像 [`Spec 12B`](./phase4-spec12b-app-member-skeleton.md) 与 [`Spec 13B`](./phase5-spec13b-ext-desktop-and-ext-workspace.md) 成熟先例），落地 3 处离线零 GUI 接缝：

1. **接缝一 · Rust 原生核心最高接缝（`cargo test`）**：
   - 从注册后的 Tauri Command 入口（`tauri::test::mock_builder()` / 应用服务门面）驱动，仅在系统最外缘替换 3 个薄 Trait 端口（内存 `KeyringStore`、本地 `127.0.0.1:0` 回环 HTTP 桩、内存 `Capture`/`Clipboard` 桩）；
   - 真实执行并断言：`rusqlite` 隔离库迁移、WAL、中文 `trigram` FTS5 与 1~2 字符 `LIKE` 混合检索、图片 `clipboard_blobs/` 落盘/去重/500 条 FIFO 淘汰与孤儿清理；`clipboard_write_sensitive` 豁免入库；相对路径白名单防 SSRF、请求头自动注入与 `satoken-admin` 零泄露给前端；`401` 单飞并发去重与 `on_unauthorized_hook` 保留设备防伪槽；`PBKDF2-HMAC-SHA256` PIN 校验与 5 次错码清 Token 保留隔离库；Linux 无密钥环 Fail-Closed 降级内存态；`X-Device-Id` 持久化与手动重置；二进制截屏帧传递与关闭释放；脱敏诊断包 `.zip` 零敏感字样校验；`solid://state-changed` 状态广播；
   - **执行分工**：本机补装 MSVC 前由 GitHub Actions `ubuntu-22.04` `rust-verify` 完整跑通，补装后本地与 CI 双绿。
2. **接缝二 · React 前端最高 IPC 接缝（`pnpm test` · Vitest + `happy-dom` + `@tauri-apps/api/mocks`）**：
   - 严禁 Mock 内部 Zustand Store、Hook 或子组件；统一在 `@tauri-apps/api/mocks`（`mockIPC` / `mockWindows` / `clearMocks`）与纯浏览器降级态 `fetch` 边界打桩，直接渲染真实路由与页面组件；
   - 断言完整登录流程（账密/验证码/`101004`、`ext-auth-otp` 短信邮箱/`112005`、`ext-auth-mfa` TOTP/恢复码 + 首绑离线 SVG 二维码与 8 组恢复码敏感复制）、Profile 增删探活与多环境秒切、断网冷启离线提示、6 位 PIN 锁屏与 5 次退登、今日聚焦、本地剪贴板历史检索/置顶/暂停/清空、Spotlight 键盘导航与 IME 防误触、托盘弹层、截屏标注 Canvas（4 工具/撤销/输出）、设置页（外观/双语/热键冲突改绑/改密与在线终端下线/诊断包导出）；
   - 通过测试向 `extension-wiring` 注入测试切片，断言 `0 ⇄ 7` 扩展任意组合下主导航轨、聚焦卡片、Spotlight 分组、托盘与截屏动作槽的精准收敛；断言无 `__TAURI_INTERNALS__` 时纯浏览器 `28003` 自动降级不崩屏。
3. **接缝三 · 静态边界、围栏裁剪与跨仓规约接缝（纯 Node / Shell 零 GUI）**：
   - 子仓 `scripts/check-ext-prune.mjs` + `.githooks/*` + CI `boundary-guard` 断言禁用依赖黑名单、零敏感文件入库、`EXT:*` 围栏纯净性与三源版本同步脚本幂等；
   - 根仓 `bash scripts/workspace.sh check-rules` 断言 `ateng-solid-desktop` 纳入 `REPOS` 后 4 份公共规约单向同步零漂移。

---

## 6. 明确非目标 (Out of Scope)

1. **7 项桌面业务扩展切片与本机 PDF 打印留归 `Spec 13D`**：不在本期实现 `ext-desktop`（签名自动更新 UI、心跳与 `129010` 擦除消费端）、`ext-workspace`（Tiptap 便签/冲突副本/待办看板/片段/通讯录/服务端 6 源搜索）、`ext-notice`（SSE 收件箱与免打扰）、`ext-workflow`（双栏审批速办）、`ext-file`（500MB 分片快传与受控外链）、`ext-document`（PDF 预览与 CUPS/GDI 原生打印）及 `ext-task-center`（传输与任务抽屉），亦不引入其独占重型前端依赖。
2. **工作区全栈脚本、根仓 E2E 与脱壳 `v1.5` 留归 `Spec 13E`**：不在本期改动 `scripts/solid.sh`、根仓 `e2e/`（`--suite desktop`）或升级 `scripts/customize/` 至 `SCHEMA_VERSION = '1.5'`（含 `adapters/desktop.mjs` 与 `guards.mjs` 6 项修补）。
3. **零修改后端与双轨管理端源码**：不在本期改动 `ateng-solid-server`、`ateng-solid-admin-web`、`ateng-solid-admin-web-vben` 或任何外部底座仓库（`ateng-boot`/`ateng-cloud`/`ateng-ui`）；浏览器社交票据中继与 OIDC 换取 `satoken-admin` 若未来确需开启，另立独立小增强单。
4. **永久裁出红线**：严禁引入 `ateng-ui`、`radix-ui`、`ext-ai`、全量管理后台 CRUD、操作系统生物识别桥接插件、OS GUI WebDriver（`tauri-driver`/`@wdio/tauri-service`）、剪贴板历史云同步及生产 Docker 镜像。

---

## 7. 领域词汇表与补充说明 (Domain Glossary & Further Notes)

### 7.1 下游 `ateng-solid-desktop/CONTEXT.md` 领域词汇表真源（纯业务定义，零实现细节）
- **连接配置（Connection Profile）**：一组命名的服务端连接上下文（环境名称、接口基址、可选配套 Web 后台地址与默认租户编码），用于区分开发、预发与生产等部署环境。_避免混用_：环境开关、租户切换器。
- **桌面终端身份（Desktop Device Identity）**：本机持久化生成的唯一终端标识与系统环境摘要，用于在服务端隔离桌面独立长会话并与终端信任台账关联。_避免混用_：机器码、浏览器会话。
- **离线隔离库（Scoped Local Vault）**：按服务端环境、归属租户与员工身份三维隔离的本机持久化工作区，保证切换环境或账号时零串数据并支持远程一键销毁。_避免混用_：本地缓存、全局数据库。
- **离线受控工作态（Offline Workspace Mode）**：已持有有效本地会话但服务端暂不可达时，依托上次身份快照继续使用纯本地能力的受限运行形态，待联网后自动核验会话。_避免混用_：游客模式、未登录态。
- **纯内核常驻态（Pure-Kernel Mode）**：后端未开启或物理裁剪全部可选桌面扩展时，工作台自动收敛为聚焦、剪贴板历史与设置三项常驻入口的纯净可运行形态。_避免混用_：精简版、空扩展报错态。
- **本机快捷锁屏（Quick PIN Lock）**：员工自主开启的 6 位数字离线防窥锁，仅保护本机桌面界面访问，与远端账号密码及多因素认证相互独立。_避免混用_：账号登录密码、二次认证 MFA。
- **本地剪贴板历史（Local Clipboard History）**：仅保存在当前离线隔离库内的文本、代码与图片复制记录，支持置顶与隐私暂停，严禁自动同步至云端。_避免混用_：云剪贴板、团队片段库。
- **脱敏诊断包（Redacted Diagnostic Bundle）**：一键打包本机运行日志与环境摘要、并自动剔除令牌与口令等敏感字段的离线排障压缩包。_避免混用_：原始运行日志、崩溃转储。

### 7.2 补充说明与下游拆单衔接
- **实施实证校准注记 (`2026-12-30`)**：① 实测上游 `cmdk` 强传递依赖 `@radix-ui/react-dialog` 等 16 个 `@radix-ui/*` 包，触发本仓锁文件零 `radix-ui` 禁用黑名单；`SpotlightView` 改以零 Radix 原生 ARIA `combobox` + `listbox` 原语实现，兼顾键盘导航、中文 IME 防误触与 `@base-ui/react` 单一原语红线。② Tauri 2.13 已将 `TrayIconBuilder::icon_as_template` 标记为弃用，实际代码使用官方推荐无告警替代 `TrayIconBuilder::icon_templated`，且 Linux Wayland 启动期跳过加载 X11 全局热键后端并清晰标注 `unsupported`。
- **下游垂直切片拆单建议（`/to-tickets`）**：建议按 6 个可独立验证切片拆单实施——`T1` 独立建仓、四域坐标、治理守卫、双速 CI 与根仓 `workspace.sh` 最小挂接 ➔ `T2` Rust 全托管 HTTP 网关、三层存储（`keyring` / `Scoped Local Vault` / `store`）、`X-Device-Id` 与 6 位离线 PIN 锁屏 ➔ `T3` 前端 React 19 + `@base-ui/react` 基线、Tokens/双语、四窗壳/托盘/热键、纯浏览器降级与 `extension-wiring` 8 槽位 ➔ `T4` 多环境 Connection Profile、多态企业登录（账密/OTP/MFA 首绑）与离线受控工作态 ➔ `T5` 纯内核高频能力闭环（今日聚焦、低功耗零上云剪贴板历史、全局截屏选区标注、`Spotlight`、Web 书签、设置与在线设备/改密/脱敏诊断包） ➔ `T6` 三层离线全量测试补齐、子仓 `ADR-0001` 与 1:1 文档收口。
