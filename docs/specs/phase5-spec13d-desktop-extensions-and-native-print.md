# 第五阶段详细实施规格 — Spec 13D：`ateng-solid-desktop` 7 项扩展切片零耦合装配与原生 PDF 直打闭环

> **文档状态**：`已完成工程交付与全仓 1:1 文档收口`（追踪规格单：[`atengk/ateng-solid#428`](https://github.com/atengk/ateng-solid/issues/428)，子工单 `#429 ~ #436` 全部闭环；依据 [`AGENTS.md`](../../AGENTS.md) 重型任务门禁；前置 [`Spec 13A`](./phase5-spec13a-kernel-and-extensions-sync.md)、[`Spec 13B`](./phase5-spec13b-ext-desktop-and-ext-workspace.md) 与 [`Spec 13C`](./phase5-spec13c-desktop-repo-and-core-shell.md) 均已在 `dev` 分支完成工程交付与 1:1 文档收口）。
>
> **上游蓝图、ADR 与领域真源**：
> - [第五阶段跨平台桌面端架构总蓝图](./phase5-desktop-blueprint.md)
> - [`ADR-0015`（跨平台桌面工作台架构、Tauri v2 + React 19 选型与多模块协同决策）](../adr/0015-cross-platform-desktop-and-companion-architecture.md) · [`子仓 ADR-0001`（Rust 全托管网关、三维哈希离线隔离库与单 Bundle 四窗状态真源）](../../ateng-solid-desktop/docs/adr/0001-rust-managed-gateway-scoped-vault-and-multi-window-runtime.md) · [`子仓 ADR-0002`（零耦合跨窗扩展运行时、双轨更新擦除闭环与零外挂本机原生直打架构）](../../ateng-solid-desktop/docs/adr/0002-zero-coupling-extension-runtime-and-native-spooler-printing.md)
> - [`ateng-solid-desktop/CONTEXT.md`（桌面端领域词汇表唯一真源）](../../ateng-solid-desktop/CONTEXT.md)
> - [跨端通信协议与数据契约规范](../agents/contracts.md) · [编码规范与架构拆解准则](../agents/coding-standards.md) · [文档 1:1 保真与模块规范](../agents/documentation-specification.md) · [Issue 跟踪器与工单协作规范](../agents/issue-tracker.md)
> - [第五阶段桌面端高保真可交互原型套件](../prototypes/phase5-desktop/README.md) · [Tauri v2 与渲染层一手调研](./_research/phase5-desktop-tauri-and-frontend-stack.md) · [后端核心与多模块接缝调研](./_research/phase5-desktop-backend-and-foundation-seams.md)

---

## 1. 问题陈述 (Problem Statement)

随着 [`Spec 13A`](./phase5-spec13a-kernel-and-extensions-sync.md)（内核多设备安全接缝与 6 项既有扩展增量联动）、[`Spec 13B`](./phase5-spec13b-ext-desktop-and-ext-workspace.md)（新建双官方扩展 `ext-desktop`、`ext-workspace` 与双轨管理端治理面）以及 [`Spec 13C`](./phase5-spec13c-desktop-repo-and-core-shell.md)（`ateng-solid-desktop` 独立建仓与纯内核 6 项常驻底盘）在 `dev` 分支全部闭环交付，第五阶段跨平台企业员工桌面效率工作台虽已具备完整的纯内核运行能力，但面向企业日常协同的 **7 项可选桌面扩展能力**与 **本机原生 PDF 直打闭环**尚未装配，导致员工与平台治理面临六类明确缺口：

1. **桌面终端信任、远程擦除与签名自更新尚未在客户端形成闭环（`ext-desktop`）**：客户端尚未接入认证心跳、强制最低版本拦截与双轨签名热更新；同时，`Spec 13C` 预留的设备密钥槽为单维连接配置存储且 `401` 钩子仅传递配置标识，无法在共享工位机多账号场景下安全承接按 `(tenant_id, user_id, device_id)` 隔离的远程擦除闭环（`129010`）。
2. **缺少 Local-First 离线效率工作空间与全局 6 源聚合检索（`ext-workspace`）**：员工无法在弱网或离线状态下编辑 Markdown 便签、拖拽管理待办看板、复用常用文本片段或查询脱敏同事通讯录，也缺少跨同事、通知、审批、文件、文档与个人工作空间的 `Spotlight` 全局聚合检索。
3. **缺少原生级低打扰实时通知触达与锁屏防窥保护（`ext-notice`）**：员工尚未拥有由 Rust 单点托管的 SSE 实时收件箱、断线增量补拉、跨端专注免打扰时段控制、紧急告警穿透与锁屏态通知内容防窥脱敏。
4. **缺少面向高频办公的双栏审批速办、500 MB 断点快传与异步任务追踪（`ext-workflow`、`ext-file`、`ext-task-center`）**：审批人无法在桌面双栏中一键批量同意无必填待办、复用常用审批语或用系统软件直开附件；大文件上传缺少避免 WebView 内存膨胀的 Rust 侧流式 SHA-256 秒传与断点续传队列；截屏标注尚不能一键快传生成受控外链；异步导入/导出与批量套打结果尚无统一的右侧进度抽屉与「下载并在文件管理器定位」闭环。
5. **缺少零外挂本机原生 PDF 直打与防重打印合规防线（`ext-document`）**：员工尚不能在桌面工作台完成单条套打、零凭据高清分页 PDF 预览、轻量水印/加盖企业印章与直接调用本机打印机按模板版式预设出纸，亦缺乏前置打印额度准入防超打。
6. **底盘尚缺面向 7 项扩展的跨窗角标广播、命名空间隔离库迁移、权限门控与真裁剪校验**：多窗口独立 JS 堆导致主窗导航轨与托盘贴靠弹层无法实时共享未读计数；扩展 SQLite 表需与核心隔离库迁移彻底解耦；`ext-workflow` / `ext-document` 须叠加 RBAC 权限门控防普通员工误触 `403`；`ext-file` 与 `ext-task-center` 须在零横向导入前提下共享统一右侧「传输与任务抽屉」；同时需补齐 Rust 侧围栏、独立扩展 Capability 与临时副本双态实剪守卫，确保后续脱壳 `v1.5` 任意组合物理裁剪零残留。

---

## 2. 整体方案 (Solution)

严格遵循「纯内核常驻 + 7 项扩展零横向耦合 + 零补丁消费既有后端契约 + 零 `ateng-ui`/`radix-ui` 依赖 + 零改动后端与双轨管理端」原则，在 `ateng-solid-desktop` 内一次性交付底盘运行时升级与 7 项官方扩展切片装配闭环（配套架构决策见 [`ADR-0002`](../../ateng-solid-desktop/docs/adr/0002-zero-coupling-extension-runtime-and-native-spooler-printing.md)）：

1. **底盘零耦合扩展运行时升级**：
   - Rust 侧建立进程级跨窗扩展状态中心 `ExtensionRuntimeHub`，统一维护按扩展索引的角标计数与托盘摘要并经 `solid://ext-badges-changed` 广播同步所有存活窗口与系统托盘提示；
   - `Scoped Local Vault` 新增按扩展分命名空间的迁移表 `vault_ext_migrations`，各扩展模块内聚自有 SQLite Schema，彻底解耦核心隔离库与可选扩展；
   - 前端声明式装配升级为「编译期 `EXT:<ID>` 围栏 × 运行期 `enabledExtensions` × 可选 `requiredPermissions`（支持 `*:*:*`）」三重门控，Core 壳层提供统一右侧「传输与任务抽屉」宿主槽（`ExtensionDrawerTabSlot`）与统一 `dispatchBizUrl` 桌面站内路由分发器（已启扩展聚焦主窗直达，未启扩展/管理页安全外跳配套 Web 后台）；
   - 补齐 Rust 入口围栏、7 份独立扩展最小权限 Capability，并将裁剪守卫脚本升级为「临时目录副本物理剥离 + 实跑 `tsc --noEmit`」的双态真裁剪门禁。
2. **7 项官方扩展切片全量零耦合装配**：
   - **`ext-desktop`**：三维 `(profileId, ownerTenantId, userId)` 设备防伪凭据与 `401` 单飞三元组透传、认证心跳与 `129009`/`129010`/`129011` 状态机、`129010` 精准粉碎对应离线隔离库与离线待补发 `wipe-ack` 队列、员工历史设备自助管理与遗失自擦、双轨更新（匿名 `/policy` + 心跳策略驱动顶栏更新微标与 `FORCE` 阻断弹窗，动态端点 `tauri-plugin-updater` Ed25519 自更新，一档无公钥开源包/Linux `.deb` 优雅降级安全浏览器下载）；
   - **`ext-workspace`**：命名空间隔离库 4 表（便签 + `trigram` FTS5、待办、片段、同步状态）、`push ➔ pull` 自动/手动同步节奏、Tiptap 规范 Markdown 真源与长文本冲突副本自动保留、Pragmatic DnD 待办看板与 Rust 60s 截止提醒、常用文本片段复制与 `Spotlight` 检索、脱敏同事通讯录，以及 `Spotlight` 唯一服务端 6 源防抖聚合检索（离线自动回退本地 FTS5）；
   - **`ext-notice`**：Rust 单点流式 SSE 长连接（`/admin/ext/notice/stream`）+ 指数退避 + 断线 `/inbox/sync` 元组游标补拉、`111009`/`403` 自动停流降级 60s 轮询、跨午夜专注免打扰与紧急穿透、本机 PIN 锁屏态通知防窥脱敏，以及收件箱视图与托盘动态联动；
   - **`ext-workflow`**：四页签（待办/已办/抄送/我发起的）左列表右详情双栏、待办 `quickApproveAllowed` 最多 20 条快捷批量同意与常用审批语自管、流程进度与标准单值可写/必填表单控件及全套审批动作（同意/驳回/退回/转办/抄送/撤回）、附件经 Rust 下载至当前隔离库 `temp/` 后调系统默认软件直开、流程画布与复杂表单一键外跳 Web 后台；
   - **`ext-file`**：Rust 流式 SHA-256 秒传与 500 MB 三模分片断点续传队列（`2` 文件 / `3` 分片并发，预签名直传零 `satoken-admin`，隔离库仅索引源路径与续传会话，重启暂停并在续传前校验源文件变更与续签预签名链接）、截屏标注「一键快传并复制外链」自动创建默认 7 天无提取码受控外链（`<apiBaseUrl>/public/ext/file/share/{shareCode}`）并清理临时图、个人快传空间与受控外链全生命周期管理；
   - **`ext-document`**：可用模板单条套打、本人可访问记录 Rust 二进制流直传 `pdfjs-dist` 高清分页预览、轻量快速 PDF 水印/加盖可用企业印章治理（重型建档/批量/印章管理/去密一键外跳 Web 后台）、Rust 跨平台薄封装 `NativePrinterBackend`（macOS/Linux CUPS 参数数组防注入 + Windows `windows` crate WinRT `Windows.Data.Pdf` 与 Win32 GDI 零外挂光栅化直打），执行「防重二次确认 ➔ 前置 `print-audit` 校验/扣减额度 ➔ 投递 OS 打印队列」准入时序；
   - **`ext-task-center`**：挂载 Core 统一右侧「传输与任务抽屉」异步任务页签，支持进行中任务轻量轮询与取消、失败重跑、完成后由 Rust 代理下载产物至系统下载目录并在资源管理器/Finder 中高亮定位。
3. **纯浏览器 `28003` 降级与离线三层验证闭环**：全部 HTTP 消费能力在纯浏览器开发预览态真实可用（`ext-workspace` 走在线内存镜像），原生专属能力友好降级提示；保持零改动后端、双轨管理端与外部底座仓库，以三处最高层离线测试接缝完备覆盖。

---

## 3. 用户故事 (User Stories)

### 3.1 桌面终端安全治理与签名热更新（`ext-desktop`）
1. 作为企业内部员工，我希望在打开桌面端（即便尚未登录）以及登录运行期自动检测当前连接环境的版本兼容策略，当版本低于平台最低兼容版本时看到不可跳过的强制更新引导弹窗，当存在可选新版本时在顶栏看到低调克制的更新微标，以便及时获得安全修复且不被误打扰。
2. 作为使用正式 Ed25519 签名安装包的员工，我希望点击顶栏更新微标或设置页「检查更新」后，客户端自动按当前激活连接配置与所选通道（`stable`/`beta`）经 Ed25519 验签下载安装包并在确认后自动重启生效，以便零手工下载完成安全升级。
3. 作为使用开源无签名构建包或 Linux `.deb` 安装包的开发者或员工，我希望在发现可选或强制更新时，应用自动将更新按钮切换为「在浏览器中安全下载安装包」而非报错卡死，以便在任意分发形态下都能顺畅完成升级。
4. 作为共享工位机上的内部员工，我希望客户端为我的「连接配置 × 归属租户 × 个人账号」独立保存设备防伪凭据，在我下班切账号或同事使用同一台电脑登录时彼此互不覆盖、互不串擦离线隔离库，以便在共享办公环境下安全使用桌面工作台。
5. 作为被管理员吊销桌面终端但未勾选擦除的员工，我希望在收到 `129009` 吊销状态时立即退回登录页并看到清晰吊销原因，同时保留本机离线隔离库，以便核实恢复信任后不丢本地数据。
6. 作为遗失办公电脑或触发安全事件的员工，我希望管理员或我在另一台设备发起远程擦除后，旧电脑无论是心跳命中 `129010` 还是会话失效遇 `401` 后经匿名防伪核验命中 `129010`，都自动彻底销毁我对应的离线隔离库、本机 PIN 与防伪凭据并向服务端回传擦除回执（断网时自动记录待回执并在下次联网补发），同时保留终端指纹兼容管理员恢复信任，以便可靠止损并留痕审计。
7. 作为桌面端已被远程擦除后误重新登录的员工，我希望在遇 `129011` 拦截提示时，能在登录页一键点击「重置本机终端指纹」重新初始化终端身份（或等待管理员恢复信任），以便避免陷入永久无法登录的死循环。
8. 作为遗失笔记本电脑的内部员工，我希望在另一台设备的桌面「设置 - 账号与设备」页查看本人全部历史登记桌面终端（含当前离线设备）并一键对遗失设备发起自助远程擦除（系统同时阻止误擦当前正在操作的本机），以便第一时间自助保护企业数据。

### 3.2 Local-First 效率空间、通讯录与全局聚合检索（`ext-workspace`）
9. 作为在高铁或断网环境下办公的员工，我希望在「效率空间 ➔ 便签」中使用所见即所得的 Markdown 编辑器撰写和搜索笔记，所有修改即时写入本机离线隔离库并经 FTS5 秒搜，待网络恢复后自动与云端双向增量同步，以便离线创作零中断。
10. 作为在多台办公电脑间切换的员工，我希望当两台离线电脑同时修改同一篇长 Markdown 便签（或一端删除、另一端编辑）触发乐观锁冲突时，系统绝不静默丢字，而是自动将本机未提交全文另存为「`原标题（冲突副本 YYYY-MM-DD HH:mm）`」并在顶部弹出可一键跳转查看的提示条，以便从容比对保留内容。
11. 作为习惯可视化推进日常工作的员工，我希望在「效率空间 ➔ 待办看板」中通过拖拽将任务在「待办 / 进行中 / 已完成」列之间流转或调整排序，即使离线拖拽也能在联网后自动同步收敛，且被删除的待办不会因旧设备延迟同步而复活，以便高效管理个人任务。
12. 作为容易错过截止时间的员工，我希望在为待办设置截止时间后，桌面端在后台每分钟轻量扫描即将到期（15 分钟内）或刚到期的未完成待办并触发去重的系统通知提醒（自动遵守专注免打扰与锁屏脱敏），以便不错过关键节点。
13. 作为需要高频复用 SQL、回复模板或审批话术的员工，我希望在「效率空间 ➔ 常用片段」中按分类维护并跨设备同步个人文本片段，支持在列表一键复制或在全局 `Spotlight` 中按标题或快捷触发词秒搜回车复制，同时无需授予高危全局键盘监控权限，以便兼顾效率与安全合规。
14. 作为普通员工，我希望在「效率空间 ➔ 同事通讯录」中按部门树、姓名、账号或完整手机号/邮箱精确查找同归属租户在职同事，查看部门、岗位与脱敏联系方式并一键复制，以便快速协同联系同时守住个人隐私底线。
15. 作为键盘流重度用户，我希望在全局 `Spotlight` 中输入关键词后经 `200ms` 防抖实时聚合检索同事、通知、审批、文件、文档与个人工作空间 6 类结果（部分慢源超时降级时温和提示而不阻断其他结果），断网时自动无缝回退检索本机隔离库便签、待办与片段，选中任意结果后按当前启用扩展自动定位至桌面对应页面或安全外跳 Web 后台，以便一处键盘入口串联全平台资产。

### 3.3 原生实时收件箱、专注免打扰与托盘联动（`ext-notice`）
16. 作为需要及时获知系统公告与业务提醒的员工，我希望桌面端由 Rust 后台单点维持一条 SSE 实时通道接收通知推送，主窗导航轨与系统托盘弹层实时同步未读角标与最近动态，断线重连后自动按游标增量补拉遗漏通知及已读/隐藏状态，以便在多窗口间消息零遗漏且不浪费连接资源。
17. 作为对接未开启实时推送通道后端环境的员工，我希望客户端识别 `111009`（或 `403`）后自动停止重连并静默降级为 60 秒周期轮询校准未读数与收件箱，不持续刷错或弹出异常红条，以便在轻量部署模式下照常收信。
18. 作为需要深度专注编码或开会的员工，我希望在桌面收件箱或设置页配置跨 Web 与桌面同步的专注免打扰总开关、静默时段（支持跨午夜如 `22:00 ~ 08:00`）、静音通知类型与紧急告警穿透开关，让普通消息静默入箱、仅允许紧急通知弹气泡提醒，以便在专注与应急响应间取得平衡。
19. 作为开启了本机 6 位快捷 PIN 锁屏并暂时离席的员工，我希望在锁屏期间所有系统通知弹窗严禁暴露真实标题或正文内容（普通消息静默入箱，紧急消息仅展示脱敏占位提示「收到 1 条紧急通知，请解锁工作台查看」），以便防止旁人通过桌面通知窥屏泄密。
20. 作为收到审批或异步任务完成通知的员工，我希望在收件箱阅读详情、单条标已读、一键全部已读或隐藏移除，并在点击通知附带的安全站内链接或系统通知气泡时自动唤醒主窗直达桌面对应审批或异步任务抽屉，以便形成端到端行动闭环。

### 3.4 审批速办双栏与附件本机直开（`ext-workflow`）
21. 作为高频审批人，我希望在桌面「审批速办」双栏视图中按「待我审批 / 我已审批 / 抄送给我 / 我发起的」快速切换，左栏浏览摘要、右栏查看流程时间线与表单详情，并一眼区分支持快捷批示的待办，以便无需反复切浏览器即可清空审批队列。
22. 作为每天需处理大量常规审批的管理者，我希望在「待我审批」中批量勾选最多 20 条不含必填字段的待办，选用个人常用审批语或系统内置短语一键快捷批量同意，并在部分条目异常时清晰展示逐条结果而不回滚已成功的条目，以便数秒内完成批量审批。
23. 作为审批含必填字段待办的业务审核人，我希望直接在右栏详情区填写单行/多行文本、数字、日期、单选/多选/下拉等标准可写与必填控件后提交同意，同时能按节点策略执行驳回、退回指定前置节点、转办给同租户在职同事或人工抄送，并在「抄送给我」标已读、「我发起的」撤回进行中流程，以便日常审批闭环不跳出桌面端。
24. 作为需要审阅复杂 Word/Excel/PDF 审批附件的审批人，我希望点击审批单附件后客户端自动将其安全下载至当前离线隔离库临时目录并用本机默认软件（如 Office / WPS / 预览）直接打开，且在退出或远程擦除时一并清理临时目录，以便获得原生阅读体验同时零敏感残留。
25. 作为需要设计新流程画布、发起含复杂子表流程或退回重提的员工，我希望在审批速办页顶栏与复杂表单提示处一键通过系统浏览器直达 Web 后台对应路由（不拼令牌），以便在最合适的端完成重型操作。

### 3.5 500 MB 断点快传、截屏一键出链与受控外链（`ext-file`）
26. 作为需要传输数百兆设计稿或安装包给同事的员工，我希望直接将本地文件拖入「快传与外链」或通过原生文件弹窗选取，由 Rust 在后台流式计算 SHA-256（命中本人/公开已验真文件时一步秒传），未命中时按服务端协议自动走分片上传且不占用 WebView 内存，以便稳定高速完成大文件快传。
27. 作为在弱网或笔记本合盖休眠后继续上传大文件的员工，我希望未完成的大文件任务自动记录在本地隔离库并在右侧「传输与任务抽屉」可见，重启应用后自动进入「已暂停（可续传）」态，点击续传时自动核对本地源文件未被篡改并续签未传分片预签名链接继续上传，以便百兆文件无需从头重传。
28. 作为刚使用桌面截屏标注完问题细节的员工，我希望直接在标注工具栏点击「快传并复制外链」，系统自动将标注图上传至个人快传空间、生成默认 7 天有效无提取码的受控外链并把完整公开提取地址写入剪贴板，以便立即粘贴发给同事或客户，并随时可在快传页补充提取码或撤销该链接。
29. 作为对外分发敏感资料的员工，我希望在「快传与外链」页管理本人快传文件（预览/下载/删除个人快传）与全部受控外链，支持自定义提取码、有效期、下载上限，随时查看自己设置的提取码、一键复制外链或立即撤销失效外链，以便对外分享全程可控可追溯。

### 3.6 文档套打预览、轻量治理与零外挂本机原生直打（`ext-document`）
30. 作为需要日常开具证明或业务单据的员工，我希望在「文档与打印」页浏览可用企业模板并填入单条参数一键套打生成归档 PDF，在记录列表中经 Rust 二进制流代理加载 `pdfjs-dist` 分页高清预览（全程零令牌入 WebView），以便一站式完成单据生成与核验。
31. 作为需要给归档单据或本地 PDF 补加防伪水印或加盖可用企业印章的员工，我希望在轻量「快速 PDF 处理」页签中直接执行水印与盖章治理，而将模板建档、批量 Excel 渲染、印章建档与高危去密一键外跳至 Web 管理后台，以便常用操作轻量顺手且不臃肿重复。
32. 作为需要高频出纸打印凭证的财务或行政人员，我希望点击「本机直打」后直接选择操作系统内已安装的物理打印机，自动带入模板预设的纸张（`A4`/`A5`/`LETTER`/`THERMAL_80MM`）、方向、边距与默认份数；若单据曾打印过则弹出防重确认；点击确认后系统先向服务端校验并扣减打印审计额度（超限 `124024` 或产物已清理 `124021` 时立即拦截不出纸），通过后再免安装 Ghostscript/外部阅读器直接送交本机打印队列出纸，以便零外挂、高保真且严守合规打印上限。

### 3.7 统一传输与任务抽屉、权限自收敛与纯浏览器走查（`ext-task-center` & 全端治理）
33. 作为在后台发起大数据导出或批量套打的员工，我希望点击顶栏唯一的「传输与任务」入口滑出右侧统一抽屉，在「异步任务」页签查看进行中进度、取消任务或重跑失败任务，任务完成后一键「下载并定位」将产物下载至系统下载目录并在资源管理器/Finder 中高亮选中，以便省去翻找下载目录的摩擦。
34. 作为仅开启部分后端扩展或仅持有普通员工权限的组织成员，我希望当我没有 `ext-workflow` 或 `ext-document` 对应 RBAC 权限时自动隐藏无权导航入口、聚焦卡片与子页签不爆 `403`；当运维裁剪 `ext-file` 或 `ext-task-center` 其中之一时，右侧抽屉自动收敛为单视图，双裁时抽屉按钮与容器彻底消失，以便所见即有权、任意裁剪零残留。
35. 作为在无本地 Rust/MSVC 环境下验收界面的前端工程师，我希望在纯浏览器开发预览端口 `28003` 中能真实走查全部 7 项扩展的 HTTP 消费视图与交互流，且触及原生能力时展示温和中文降级提示而不白屏报错，以便低门槛并行开发与走查。

---

## 4. 实施决策 (Implementation Decisions)

### 4.1 底盘零耦合扩展运行时升级（`core` + `extension-wiring` + Rust 壳）
1. **Rust 跨窗口扩展状态中心（`ExtensionRuntimeHub`）**：
   - 在 Rust 进程级 `tauri::State` 新增 `ExtensionRuntimeHub`，维护按 `extensionId` 索引的角标数字（如 `notice` 未读数、`workflow` 待办数、`file` 进行中上传数、`task-center` 进行中任务数）以及供 `tray-popover` 消费的轻量动态摘要项；
   - 任意扩展更新计数或摘要时，Rust 统一广播 `solid://ext-badges-changed` 事件至所有存活窗口（`main`、`tray-popover` 等）并同步刷新系统托盘 Tooltip 文本；前端主壳 Store 订阅该事件，消除多 WebView 独立 JS 堆间的角标漂移。
2. **命名空间隔离库迁移机制（`Scoped Local Vault`）**：
   - 在核心隔离库初始化阶段新增扩展迁移登记表，并开放按扩展模块注册迁移脚本的接口（仅在对应扩展编译启用时注册），彻底解除核心隔离库对任何可选扩展 Schema 的反向依赖：

```sql
CREATE TABLE IF NOT EXISTS vault_ext_migrations (
  ext_id     TEXT NOT NULL,
  version    INTEGER NOT NULL,
  name       TEXT NOT NULL,
  applied_at INTEGER NOT NULL,
  PRIMARY KEY (ext_id, version)
);
```

3. **三重门控、统一右侧抽屉宿主槽与统一 `dispatchBizUrl` 路由器**：
   - `extension-wiring` 槽位解析升级为「编译期 `EXT:<ID>` 围栏 × 运行期 `enabledExtensions` × 可选 `requiredPermissions`（支持 `*:*:*` 通配与 `any`/`all` 判定）」，导航项、聚焦卡片、抽屉页签与子页面权限统一受其收敛；
   - 将原 `drawerWidgets` 升级为结构化 `ExtensionDrawerTabSlot`（包含 `id`、`extensionId`、`title`、`order`、`badgeKey`、`component`），由主窗壳与顶栏统一托管唯一右侧「传输与任务抽屉」与聚合进行中角标（双开切 Tab、单开直出、双裁隐藏，确保 `ext-file` 与 `ext-task-center` 零横向导入）；
   - Core 层提供唯一 `dispatchBizUrl(rawBizUrl)` 路由器，校验安全站内相对路径与安全查询串后按路由前缀映射：命中桌面已激活且有权的扩展视图（`/ext/notice` ➔ 收件箱、`/ext/workflow` ➔ 审批速办、`/ext/workspace` ➔ 效率空间、`/ext/file` ➔ 快传与外链、`/ext/document` ➔ 文档与打印、`/ext/task-center` ➔ 打开右侧抽屉异步任务 Tab）则唤醒聚焦主窗并携带查询参数定位；未启用或属 Web 管理专属页则拼接 `<activeProfile.webAdminUrl><bizUrl>` 经 `opener` 外跳系统浏览器（严禁拼 `satoken-admin`）。
4. **Rust 网关二进制/流式能力补齐与全链路围栏实剪守卫**：
   - 在 Rust `GatewayRuntime` 增补三类受控内部传输能力（严守站内相对路径校验与凭据零入 WebView 不变量）：① 原始二进制下载/流式读取（服务文档 PDF 预览流、审批附件下载至隔离库 `temp/` 与异步任务产物下载至 `$DOWNLOAD`）；② 独立无 30s 超时的流式长连接客户端（服务 `ext-notice` SSE）；③ 原始二进制流 `PUT` 分片代理（服务 `ext-file` `SERVER_PROXY`）及独立**零 `satoken-admin`** 的预签名直传客户端（仅用于 OSS/MinIO 预签名 URL，严格防止令牌外泄至对象存储域）；
   - 在 Rust 应用入口补齐 7 组 `EXT:<ID>` 对称围栏（覆盖扩展插件注册、`.setup()` 钩子与 `invoke_handler!`），按扩展物理拆分 7 份独立最小权限 Capability（`ext-desktop.json`、`ext-workspace.json`、`ext-notice.json`、`ext-workflow.json`、`ext-file.json`、`ext-document.json`、`ext-task-center.json`）；
   - 升级 `check-ext-prune` 守卫脚本：在静态围栏平衡、零跨扩展导入与禁用黑名单校验外，新增临时目录副本实剪模式——物理剥离全量 7 项扩展（验证纯内核 0 扩展态）与典型单扩展组合并实跑 `tsc --noEmit` 断言零残留编译通过。

### 4.2 扩展 ①：`ext-desktop`（双轨签名更新、设备心跳与 `129010` 远程擦除闭环）
1. **三维隔离设备防伪凭据与 `401` 单飞钩子升级**：
   - Keyring 设备防伪凭据槽升级为按 `(profileId, ownerTenantId, userId)` 存储结构化 JSON `{ deviceRecordId, deviceSecret }`；同时在非敏感 Store 中为每个 `profileId` 记录最近绑定登记过的 `(ownerTenantId, userId)` 索引（覆盖冷启动首包即 `401` 的极端场景）；
   - `GatewayRuntime` 的 `on_unauthorized_hook` 签名升级为透传完整身份上下文 `(profileId, ownerTenantId, userId)`（在 `handle_session_expired` 清空 `lastLoginSummary` 前捕获并执行），杜绝共享工位机多账号串擦。
2. **心跳调度、防伪擦除闭环与离线回执补发**：
   - 认证成功后立即执行首次 `POST /admin/ext/desktop/devices/heartbeat`（携带本机设备名、OS 类型与版本、CPU 架构、应用版本号与选定更新通道 `stable`/`beta`），后续在线态每 5 分钟静默心跳一次；首次建档或管理员恢复信任轮换密钥时，Rust 直接截留一次性返回的 `deviceSecret` 连同 `deviceRecordId` 写入三维 Keyring 槽（严禁回传前端）；
   - 状态机处置：
     - 正常 `ACTIVE`：同步更新心跳内嵌更新策略摘要；
     - 遇 `129009`（已吊销）：立即清理当前会话令牌、关闭隔离库（**保留隔离库数据**）退回登录页并展示吊销原因；
     - 遇 `129010`（待远程擦除），或任意业务请求触发 `401` 单飞后由钩子经动作前缀 `WIPE_CHECK\n{deviceRecordId}\n{deviceId}\n{timestamp}\n{nonce}` HMAC-SHA256 签名调用 `POST /public/ext/desktop/devices/wipe-check` 返回 `129010`：原子关闭并物理粉碎**仅对应 `(profileId, ownerTenantId, userId)`** 的 `Scoped Local Vault` ➔ 清空该账号 Keyring 会话令牌、PIN 哈希与防伪凭据 ➔ 经 `WIPE_ACK\n...` 签名调用 `POST /public/ext/desktop/devices/wipe-ack`（若当时网络不可达，则将签名所需最小待回执项持久化并待联网后重试补发一次后清除）➔ 保持本机 `X-Device-Id` 不变退回登录页并展示明确远程擦除告知弹窗；
     - 遇 `129011`（已擦除）：清会话退回登录页并在登录页高亮展示「重置本机终端指纹」逃生按钮；
   - 设置页「账号与设备」扩展区挂接 `GET /admin/ext/desktop/devices/my` 与 `POST /admin/ext/desktop/devices/my/{id}/wipe`（禁止操作 `currentDevice == true` 的本机记录）。
3. **双轨签名热更新与三档签名降级**：
   - 引入 `tauri-plugin-updater`（严密归入 `EXT:DESKTOP` 围栏）；
   - **策略感知轨**：冷启动（含未登录态）及切环境/切通道时，经 Rust 托管网关调用 `GET /public/ext/desktop/updates/{channel}/{target}/{arch}/{currentVersion}/policy`（结合已登录心跳策略），统一驱动顶栏更新微标（`OPTIONAL`）与不可跳过的全屏强更阻断覆层（`FORCE`）；
   - **安装执行轨**：当构建期配置了有效非占位 Ed25519 公钥且当前平台/格式支持静默自更新（Windows NSIS / macOS `.app` / Linux AppImage）时，运行期通过 `UpdaterBuilder` 动态注入当前激活 `ConnectionProfile.apiBaseUrl` + 通道的 Tauri 清单端点（`/public/ext/desktop/updates/{channel}/{{target}}/{{arch}}/{{current_version}}`）完成下载进度展示、Ed25519 验签安装与 `relaunch()`；若处于无公钥一档开源包或 Linux `.deb` 分发形态，自动降级为经 HTTPS/策略校验的「浏览器下载安装包」（调 `opener` 打开 `policy.downloadUrl`）。

### 4.3 扩展 ②：`ext-workspace`（Local-First 效率空间、通讯录与 `Spotlight` 6 源聚合）
1. **命名空间隔离库 Schema（`ext_id = 'workspace'`，`version = 1`）**：

```sql
CREATE TABLE IF NOT EXISTS ws_sync_state (
  key        TEXT PRIMARY KEY,
  value      TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS ws_notes (
  client_uid        TEXT PRIMARY KEY,
  server_id         TEXT,
  title             TEXT NOT NULL,
  content           TEXT NOT NULL,
  pinned            INTEGER NOT NULL DEFAULT 0,
  tags_json         TEXT,
  version           INTEGER NOT NULL DEFAULT 0,
  sync_seq          INTEGER NOT NULL DEFAULT 0,
  client_updated_at INTEGER NOT NULL,
  deleted_local     INTEGER NOT NULL DEFAULT 0,
  dirty             INTEGER NOT NULL DEFAULT 0
);

CREATE VIRTUAL TABLE IF NOT EXISTS ws_notes_fts USING fts5(
  title,
  content,
  content='ws_notes',
  content_rowid='rowid',
  tokenize='trigram'
);

CREATE TABLE IF NOT EXISTS ws_todos (
  client_uid        TEXT PRIMARY KEY,
  server_id         TEXT,
  title             TEXT NOT NULL,
  description       TEXT,
  status            TEXT NOT NULL DEFAULT 'TODO',
  priority          TEXT NOT NULL DEFAULT 'MEDIUM',
  due_time          INTEGER,
  sort_order        INTEGER NOT NULL DEFAULT 0,
  completed_time    INTEGER,
  version           INTEGER NOT NULL DEFAULT 0,
  sync_seq          INTEGER NOT NULL DEFAULT 0,
  client_updated_at INTEGER NOT NULL,
  deleted_local     INTEGER NOT NULL DEFAULT 0,
  dirty             INTEGER NOT NULL DEFAULT 0,
  reminded_at       INTEGER
);

CREATE TABLE IF NOT EXISTS ws_snippets (
  client_uid        TEXT PRIMARY KEY,
  server_id         TEXT,
  title             TEXT NOT NULL,
  shortcut          TEXT,
  category          TEXT,
  content           TEXT NOT NULL,
  use_count         INTEGER NOT NULL DEFAULT 0,
  version           INTEGER NOT NULL DEFAULT 0,
  sync_seq          INTEGER NOT NULL DEFAULT 0,
  client_updated_at INTEGER NOT NULL,
  deleted_local     INTEGER NOT NULL DEFAULT 0,
  dirty             INTEGER NOT NULL DEFAULT 0
);
```

2. **双向增量同步引擎（`push ➔ pull`）与冲突副本闭环**：
   - 同步触发点：登录水合完成 / 离线恢复在线立即同步；本地变更经 `1500ms` 防抖自动推送；在线态每 `60s` 周期增量拉取；页面顶栏提供手动同步按钮与同步状态胶囊（已同步 / 同步中 / 离线待同步 N 条 / 存在冲突副本）；
   - 推送分批每批不超过 `100` 条（对齐后端 `maxPushBatchSize`），严格按后端条目级回执逐条收敛：
     - `APPLIED`：回填 `server_id`、`version`、`sync_seq` 并清脏（若本地为软删则物理清理本地墓碑）；
     - `STALE_IGNORED`（待办/片段）：按 `serverDeleted` 清理或以 `serverRecord` 覆写本地并清脏；
     - `CONFLICT`（长文本便签）：以 `serverRecord` 收敛原记录（若 `serverDeleted == true` 则移除原行），同时在本地事务内新建一条携带新 `client_uid` 的脏便签，标题锁定为「`原标题（冲突副本 YYYY-MM-DD HH:mm）`」、正文保留本机未提交全文，推送至下一同步周期并展示顶部可直达跳转提示条；
     - `REJECTED`（如配额 `130003` 或超长 `130004`）：保留本地数据不丢失并标示错误原因提示用户调整；
   - 拉取循环调用 `POST /admin/ext/workspace/sync/pull`（`limit = 100`）直至 `hasMore == false`，按 `nextCursor` 推进 `ws_sync_state` 游标；对本地未标脏的记录直接收敛远端新增/更新/墓碑，避免覆盖本地尚未推送的脏编辑。
3. **4 子页签效率交互与 `Spotlight` 聚合检索**：
   - **便签**：引入 `@tiptap/react`、`@tiptap/starter-kit`、`@tiptap/extension-task-list`、`@tiptap/extension-task-item`、`@tiptap/extension-link` 及轻量规范 Markdown 双向序列化，持久化规范 Markdown 纯文本；关键词 `>= 3` 字符走 `ws_notes_fts` `trigram`，`1~2` 字符回退参数化 `LIKE`；支持置顶、标签（最多 10 个）与 `Cmd/Ctrl+N` 新建；
   - **待办看板**：引入 `@atlaskit/pragmatic-drag-and-drop` 实现 `TODO` / `DOING` / `DONE` 三列跨列与列内拖拽排序，支持优先级、截止时间与描述编辑；Rust 后台每 `60s` 扫描本地隔离库中未来 15 分钟内/刚到期且未完成未提醒的待办触发去重 OS 提醒（遵守专注免打扰与锁屏防窥脱敏）；
   - **常用片段**：按分类筛选、一键复制并递增 `use_count`、`Spotlight` 按标题/`shortcut` 秒搜回车复制（明确不做 OS 全局键盘监听自动展开）；
   - **同事通讯录**：消费 `GET /admin/ext/workspace/directory/{depts,colleagues/page,colleagues/{userId}}`，按部门树与关键词分页展示脱敏同事卡片（支持复制脱敏摘要/岗位部门）；
   - **`Spotlight` 唯一服务端聚合提供者**：`200ms` 防抖（至少 1 字符）调用 `GET /admin/ext/workspace/search` 按分类渲染命中分组（若 `degradedCategories` 非空在底部温和提示部分模块降级）；离线态自动切换检索本机隔离库便签、待办与片段；点击结果统一经 `dispatchBizUrl` 分发。

### 4.4 扩展 ③：`ext-notice`（Rust 单点 SSE 收件箱、专注免打扰与锁屏防窥）
1. **Rust 单点 SSE 后台运行时**：
   - 登录态且 `notice` 处于 `enabledExtensions` 时启动唯一后台流任务，经 `GatewayRuntime` 连接 `GET /admin/ext/notice/stream`（请求头自动注入 `satoken-admin`、`X-Tenant-Id: ownerTenantId`、`Accept: text/event-stream`、`Cache-Control: no-cache`）；登出、切环境、`401` 或离线时立即中止并清理；
   - 解析 `event: notice`（含 `id:` 绑定 `noticeId` 与 JSON 信封）与忽略 `:keepalive` 心跳注释；断线按 `3s / 6s / 15s / 30s / 60s` 指数退避重连，重连后依据隔离库保存的 `(lastPublishTime, lastNoticeId)` 游标调用 `GET /admin/ext/notice/inbox/sync` 追平漏收消息与已读/隐藏变更；
   - 若服务端返回业务错码 `111009` 或 HTTP `403`（实时通道未开启），立即停止 SSE 重连并平滑降级为 `60s` 周期轮询（`unread-count` + `inbox/sync`），零错误刷屏；同步推送未读数与最近摘要至 `ExtensionRuntimeHub` 驱动主窗导航与托盘弹层。
2. **专注免打扰本地判定与锁屏防窥脱敏**：
   - 引入 `tauri-plugin-notification`（归入 `EXT:NOTICE` 围栏）；登录后同步拉取并缓存 `GET /admin/ext/notice/preferences`（编辑保存 `PUT /admin/ext/notice/preferences` 时实时刷新 Rust 缓存）；
   - 收到新通知时在 Rust 侧即时判定：① 命中专注免打扰时段（正确处理跨午夜如 `22:00 ~ 08:00`）或命中 `mutedTypes` 静音列表时抑制系统弹窗，除非 `level == "URGENT" && allowUrgentBreakthrough == true`；② 若当前 `ShellRuntimeState::is_pin_locked() == true`，**严禁在系统通知中展示通知标题或正文**（普通/重要通知静默入箱，紧急穿透通知仅展示固定脱敏文案「收到 1 条紧急通知，请解锁工作台查看」）；
   - 点击系统通知气泡或托盘动态项，唤醒聚焦主窗并经 `dispatchBizUrl` 直达对应业务视图或收件箱详情；收件箱页面支持类型/未读筛选、详情阅读自动标已读、一键全部已读、隐藏移除与专注免打扰快捷配置面板。

### 4.5 扩展 ④：`ext-workflow`（审批速办双栏、快捷批量同意、常用语与附件直开）
1. **权限门控与四页签双栏布局**：
   - 导航入口与聚焦卡片门控 `requiredPermissions: ['ext:workflow:approve', 'ext:workflow:start']`（`any` 命中）；`待我审批`/`我已审批`/`抄送给我` 子 Tab 门控 `ext:workflow:approve`，`我发起的` 子 Tab 门控 `ext:workflow:start`；
   - 同步刷新 `GET /admin/ext/workflow/tasks/workbench-counts` 写入 `ExtensionRuntimeHub`，实时更新导航角标、聚焦待办卡与托盘弹层待办计数。
2. **待办办理、批量同意、常用语与附件本机直开**：
   - `待我审批` 列表高亮 `quickApproveAllowed == true` 条目，支持多选（上限 `20` 条）弹出批量同意确认框（附常用审批语快速填入），调用 `POST /admin/ext/workflow/tasks/batch-approve` 并清晰汇总成功/失败明细（含 `120026` 必填项提示）；
   - 集成个人常用审批语管理（`GET/POST/PUT/DELETE /admin/ext/workflow/phrases`，展示只读内置默认短语 + 最多 `20` 条个人自定义短语）；
   - 右栏详情消费 `GET /admin/ext/workflow/tasks/{taskId}` 与 `GET /admin/ext/workflow/instances/{instanceId}`，展示节点审批时间线、字段权限驱动的只读数据与标准单值可写/必填控件（单行文本、多行文本、数字、日期/时间、单选、多选、下拉），按 `availableActions` 完整提供 `同意`、`驳回`、`退回`（加载 `returnable-nodes`）、`转办`、`人工抄送` 及 `撤回`（`我发起的`）与 `抄送标已读`；
   - 点击表单附件时，经 `GET /admin/ext/workflow/attachments/{fileId}/download-url` 获取受权地址，由 Rust 下载至当前 `Scoped Local Vault` 的 `temp/` 目录并经 `opener` 调系统默认软件直开（退出或远程擦除时一并物理粉碎）；
   - 流程画布设计器、发起新流程、退回重提与含复杂子表/附件上传的可写表单节点在详情页提供带上下文参数的一键直达 Web 后台按钮。

### 4.6 扩展 ⑤：`ext-file`（Rust 500 MB 分片断点续传、截屏一键快传与受控外链）
1. **命名空间隔离库续传表（`ext_id = 'file'`，`version = 1`）与 Rust 流式上传引擎**：

```sql
CREATE TABLE IF NOT EXISTS file_upload_tasks (
  task_id           TEXT PRIMARY KEY,
  local_path        TEXT NOT NULL,
  file_name         TEXT NOT NULL,
  file_size         INTEGER NOT NULL,
  file_mtime        INTEGER NOT NULL,
  content_sha256    TEXT,
  upload_token      TEXT,
  upload_mode       TEXT,
  chunk_size        INTEGER,
  total_parts       INTEGER NOT NULL DEFAULT 1,
  uploaded_parts    TEXT NOT NULL DEFAULT '[]',
  status            TEXT NOT NULL DEFAULT 'QUEUED',
  error_message     TEXT,
  result_file_id    TEXT,
  created_at        INTEGER NOT NULL,
  updated_at        INTEGER NOT NULL
);
```

   - 本地拖放文件路径或原生文件选择弹窗路径直传 Rust 上传管理器（不经 WebView 内存），限制最大 `2` 个文件并发、单文件最多 `3` 路分片并发；
   - 上传链路：Rust 流式计算 SHA-256 ➔ `POST /admin/ext/file/my/upload/init`（命中 `instantUploaded == true` 一步入库完成）➔ 按返回协议分派：`SERVER_PROXY` 走带认证头二进制流 `PUT /admin/ext/file/my/upload/proxy/{uploadToken}/{partNumber}`；`PRESIGNED_SINGLE` / `PRESIGNED_MULTIPART` 走**零 `satoken-admin` 独立直传客户端** `PUT` 对象存储预签名 URL ➔ `POST /admin/ext/file/my/upload/confirm` 确认入库，支持 `POST /admin/ext/file/my/upload/abort` 主动取消；实时经事件推送单任务进度并将进行中总数同步至 `ExtensionRuntimeHub`；
   - 应用重启后将未完成任务置为「已暂停（可续传）」，严禁拷贝 500 MB 源文件进隔离库；用户点击续传时先校验 `local_path` 仍存在且 `file_size` 与 `file_mtime` 未变更，再调用 `GET /admin/ext/file/my/upload/session/{uploadToken}` 合并已传分片并续签剩余分片预签名 URL；若文件已变动或服务端会话已过期，提示一键重建任务并清理旧行。
2. **截屏标注「一键快传并复制外链」与个人受控外链治理**：
   - 在 `extension-wiring` `captureActions` 槽位注册「快传并复制外链」：接收标注 PNG 字节落入当前隔离库 `temp/` ➔ 走 Rust 个人上传管线确认入库 ➔ 自动调用 `POST /admin/ext/file/my/shares` 创建默认 `7` 天有效、无提取码受控外链 ➔ 将 `<activeProfile.apiBaseUrl>/public/ext/file/share/{shareCode}`（与双轨管理端 1:1 对齐）写入系统剪贴板并弹带跳转入口的轻提示 ➔ 立即删除 `temp/` 临时图；
   - 「快传与外链」双 Tab 视图：Tab 1「我的快传」（拖拽上传区 + 个人文件分页 `/admin/ext/file/my/page` + 下载打开 + 删除个人快传 + 创建受控外链弹窗）与 Tab 2「我的外链」（`/admin/ext/file/my/shares/page`，支持查看本人提取码、一键复制公开外链与 `PUT /admin/ext/file/my/shares/{id}/revoke` 撤销）；同步挂载右侧统一抽屉「文件传输」Tab。

### 4.7 扩展 ⑥：`ext-document`（套打预览、轻量治理与零外挂本机原生 PDF 直打）
1. **权限门控、单条套打、零凭据预览与轻量治理**：
   - 导航入口门控 `requiredPermissions: ['ext:document:record:query', 'ext:document:template:render', 'ext:document:govern:execute']`（`any` 命中），内部「生成记录与打印」「模板套打」「快速 PDF 处理」三子页签及操作按钮按各自权限独立门控；
   - 模板套打：消费 `GET /admin/ext/document/templates/options` 与 `POST /admin/ext/document/templates/{id}/render`（按模板变量单条渲染并跳入预览/打印）；
   - 高清预览：引入 `pdfjs-dist`（归入 `EXT:DOCUMENT` 围栏），点击记录时由 Rust 托管网关请求 `GET /admin/ext/document/records/{id}/preview` 获取原始 PDF 二进制流，通过 Tauri `ipc::Response` 零 Base64 直传前端 Canvas 分页预览（全程零令牌暴露）并可选缓存于当前隔离库 `temp/` 供即时直打复用；
   - 快速 PDF 处理：支持选取已有归档记录或本地 PDF（经三模上传 `/admin/ext/document/govern/upload-init`）施加文字水印或加盖 `GET /admin/ext/document/seals/available` 可用印章后调用 `POST /admin/ext/document/govern/execute`；模板建档、批量 Excel 渲染、印章建档与高危去密提供一键外跳 Web 后台入口。
2. **零外挂本机原生直打与前置额度准入时序**：
   - 定义跨平台 `NativePrinterBackend` Trait（`list_printers()`、`print_pdf(pdf_path, options)`）并按目标平台薄封装：
     - **macOS / Linux**：调用系统内置 CUPS CLI（`lpstat -p -d` 枚举打印机与默认机，`lp -d <printer> -n <copies> -o media=... -o orientation-requested=... -o page-top/bottom/left/right=... -- <pdf_path>` 直接投递 PDF），强制采用参数数组调用严禁 Shell 拼接，并校验打印机名与白名单纸张；
     - **Windows**：仅在 Windows 目标依赖且归入 `EXT:DOCUMENT` 围栏下引入微软官方 `windows` crate 最小特性集（`Win32_Graphics_Printing`、`Win32_Graphics_Gdi`、`Data_Pdf`、`Storage_Streams`），实现 `EnumPrintersW` / `GetDefaultPrinterW` 枚举与 WinRT `Windows.Data.Pdf.PdfDocument` 逐页光栅化至内存位图后经 Win32 GDI `StartDocW` / `StartPage` / `StretchDIBits` 直送打印机 Spooler，按 `printPreset`（`A4` / `A5` / `LETTER` / `THERMAL_80MM`、纵横向、毫米边距与份数）映射 `DEVMODEW` 与缩放偏移，零 Ghostscript / 零 Pdfium；
   - **前置准入与防重时序**：弹出本机打印配置框自动预填关联模板 `printPreset`（若 `printCount > 0` 展示醒目「已打印 N 次」防重提醒并需二次确认）➔ 用户确认打印后，**先调用 `POST /admin/ext/document/records/{id}/print-audit`** 校验并原子扣减打印额度（遇 `124024` 超限或 `124021` 产物已清理立即阻断不出纸）➔ 准入通过后再将 PDF 投递本机 OS 打印队列，并同步刷新列表中的累计打印次数与末次打印时间（另提供「用系统默认 PDF 阅读器打开」辅助按钮，明确区分不走直打队列）。

### 4.8 扩展 ⑦：`ext-task-center`（统一抽屉异步任务追踪与下载定位）
1. **挂载右侧统一抽屉「异步任务」Tab**：
   - 消费 `/admin/ext/task-center/my/tasks/{recent,page,{id},{id}/cancel,{id}/rerun,{id}/download-url}`，支持状态筛选（全部/进行中/成功/部分成功/失败/已取消）、进行中任务轻量轮询（同步进行中计数至 `ExtensionRuntimeHub`）、一键取消进行中任务与一键重跑失败任务；
   - 点击已完成任务的「下载并定位」时，由 Rust 托管网关安全下载产物文件至系统 `$DOWNLOAD` 目录（保留安全文件名且绝不暴露 `satoken-admin`），成功后调用 `tauri-plugin-opener` `revealItemInDir` 在文件管理器/Finder 中高亮定位；
   - 当 `dispatchBizUrl` 路由至 `/ext/task-center?taskId=...`（如点击 `ext-notice` 任务终态推送通知）时，自动滑出右侧抽屉切换至「异步任务」Tab 并高亮定位对应 `taskId`（全程通过 Core 路由事件解耦，零直接导入 `ext-notice`）。

### 4.9 依赖边界与纯浏览器 `28003` 降级策略
1. **按需增量依赖锁定（严守零 `ateng-ui` / 零 `radix-ui` / 零禁用打印与 SQL 插件黑名单）**：
   - 前端按扩展按需引入：`@tiptap/react`、`@tiptap/starter-kit`、`@tiptap/extension-task-list`、`@tiptap/extension-task-item`、`@tiptap/extension-link`、`@atlaskit/pragmatic-drag-and-drop`、`pdfjs-dist`、`@tauri-apps/plugin-updater`、`@tauri-apps/plugin-notification`；
   - Rust 按 `EXT:<ID>` 围栏按需引入：`tauri-plugin-updater`（`EXT:DESKTOP`）、`tauri-plugin-notification`（`EXT:NOTICE`）、`windows` 最小打印特性集（`EXT:DOCUMENT` 且限 `target_os = "windows"`）；持续由 `.githooks` 与 `boundary-guard` 守卫零禁用依赖。
2. **纯浏览器 `http://localhost:28003` 预览降级**：
   - 所有 HTTP 消费型视图（通知收件箱/偏好、审批双栏、快传列表/外链、文档记录与 `pdfjs-dist` 预览、同事通讯录与聚合搜索、异步任务）均经 Vite 同源 `/admin` 代理真实联调可用；
   - `ext-workspace` 在纯浏览器预览态直连在线 `sync/pull` + `sync/push` 内存镜像便于纯前端验收 UI；
   - 原生专属能力（Ed25519 自更新、Vault 物理粉碎、SQLite 离线同步、Rust 500 MB 本地续传、本机打印机直打、OS 系统通知气泡）展示清晰中文降级引导，严禁白屏或未捕获异常。

---

## 5. 测试决策 (Testing Decisions)

遵循“只断言公开契约与外部可观测行为、绝不 Mock 内部实现细节、将测试接缝收口至最少且最高层级”原则，100% 沿用 [`Spec 13C`](./phase5-spec13c-desktop-repo-and-core-shell.md) 确立的 3 处最高层离线测试接缝（参照既有 `test/core/*.test.tsx` 与 `src-tauri/src/core/*.rs` 离线单测先例）：

1. **接缝一 · Rust 原生运行时与扩展服务最高接缝（`cargo test`，复用既有外缘桩 + 仅增 2 处 OS 薄端口）**：
   - 复用既有内存 `SecretBackend`、本地 `127.0.0.1:0` 回环 HTTP/SSE 桩与临时目录真实 `ScopedLocalVault`（真实 `rusqlite` WAL + `trigram` FTS5 + `vault_ext_migrations`）；仅在 OS 驱动最外缘新增 `NativePrinterBackend` 与 `NativeNotifierAndUpdaterPort` 两个薄 Trait 端口；
   - 端到端真实断言：`ext-desktop` 三维凭据隔离、`401` 单飞 `wipe-check ➔ 129010` 精准粉碎不伤他账号库、离线 `wipe-ack` 补发、`/policy` 与动态端点/降级裁决；`ext-workspace` 命名空间迁移、离线标脏 + FTS5、`push ➔ pull`、便签 `CONFLICT`（含墓碑冲突）冲突副本生成、LWW 墓碑优先、60s 待办到期去重扫描；`ext-notice` 真实回环 SSE 分帧、断线 `/inbox/sync` 补拉、`111009` 停流切轮询、跨午夜 DND + 紧急穿透 + PIN 锁屏防窥脱敏、`ExtensionRuntimeHub` 跨窗广播；`ext-file` 流式 SHA-256 + 三模上传（断言预签名直传零 `satoken-admin` 头）、重启文件变更校验续传、截屏一键快传并自动出 7 天外链清理 `temp/`；`ext-document` 二进制流代理、前置 `print-audit` 准入（`124024` 硬限拦截不出纸、`124021` 已清理拒打）、版式毫米-磅/DPI 换算与 CUPS 参数数组防注入；`ext-task-center` 代理下载。
2. **接缝二 · React 渲染层最高 IPC 接缝（`pnpm test` · Vitest + `happy-dom` + `@tauri-apps/api/mocks`）**：
   - 严禁 Mock 内部 Zustand Store、TanStack Query Hook 或子组件；统一在 `mockIPC` / `mockWindows` / `clearMocks` 及浏览器降级 `fetch` 最外缘打桩，直接渲染真实 `App` 路由与各扩展页面；
   - 断言 7 项扩展完整用户旅程、三重门控（`EXT:<ID>` × `enabledExtensions` × `requiredPermissions` 含 `*:*:*` 隐藏无权入口与子 Tab）、统一右侧「传输与任务抽屉」双开/单裁/双裁显隐、`Spotlight` 6 源服务端防抖聚合 + 离线 FTS5 回退、`dispatchBizUrl` 桌面直达与外跳 Web 后台、`solid://ext-badges-changed` 跨窗角标实时同步（`main` + `tray-popover`）以及纯浏览器 `28003` 降级走查零崩屏。
3. **接缝三 · 静态边界、物理实剪与跨平台编译守卫（`pnpm check:ext-prune` + 双速 CI）**：
   - 升级后的裁剪守卫脚本校验 7 组围栏平衡、禁用依赖、零跨扩展导入，并在临时目录副本中真实物理剥离全量 7 项扩展（纯内核 0 扩展态）及典型单扩展组合后实跑 `tsc --noEmit`；
   - 快车道 `ci.yml`（`ubuntu-22.04`）全覆盖上述 L1/L2/L3 离线门禁；Windows WinRT + GDI 与 macOS 原生编译链接经 `build-native.yml` 按需 `workflow_dispatch`（或本机补装 MSVC 后本地 `cargo check`）验真通过，保持 macOS CI 10× 成本防线不动。

---

## 6. 明确非目标 (Out of Scope)

1. **工作区编排脚本、根仓自动化 E2E、白标脱壳 `v1.5` 与真机签收手册留归 `Spec 13E`**：不在本期修改根仓 `scripts/solid.sh`、`e2e/`（`--suite desktop`）、`scripts/customize/`（`SCHEMA_VERSION = '1.5'` 与 `adapters/desktop.mjs`）或产出最终真机签收手册 `ateng-solid-desktop/docs/deployment.md`。
2. **零改动后端、双轨管理端与上游底座**：不在本期修改 `ateng-solid-server`、`ateng-solid-admin-web`、`ateng-solid-admin-web-vben` 或任何外部底座仓库（`ateng-boot`、`ateng-cloud`、`ateng-ui`）；所有 7 项扩展 1:1 消费 `Spec 13A` 与 `Spec 13B` 已闭环的既有契约。
3. **严禁引入后台重型管理 CRUD 与高危原生外挂**：不在桌面端构建流程画布设计器、复杂子表发起/重提表单、文档模板建档/批量渲染、印章建档、高危 PDF 去密、OS 全局键盘钩子文本展开、Ghostscript/Pdfium 外挂打印、OS GUI WebDriver（`tauri-driver`/`@wdio/tauri-service`）、`ext-ai` 或剪贴板历史云同步。

---

## 7. 领域词汇表与补充说明 (Domain Glossary & Further Notes)

### 7.1 领域词汇表与仓内架构决策真源
- 本规格新增的全部 7 项规范领域术语（`设备防伪凭据`、`远程擦除闭环`、`传输与任务抽屉`、`本机原生直打`、`桌面站内路由分发`、`长文本冲突副本`、`专注免打扰`）均已沉淀至 [`ateng-solid-desktop/CONTEXT.md`](../../ateng-solid-desktop/CONTEXT.md)（纯业务定义，零实现细节）；
- 三项不可逆仓内架构权衡已落盘至 [`ateng-solid-desktop/docs/adr/0002-zero-coupling-extension-runtime-and-native-spooler-printing.md`](../../ateng-solid-desktop/docs/adr/0002-zero-coupling-extension-runtime-and-native-spooler-printing.md)。

### 7.2 垂直切片工单闭环回链（`#429 ~ #436`）

| 工单 | 切片主题 | 状态 |
| :---: | :--- | :---: |
| [`#429`](https://github.com/atengk/ateng-solid/issues/429) | 升级桌面底盘零耦合扩展运行时（`ExtensionRuntimeHub` 跨窗状态中心、命名空间 `vault_ext_migrations`、三重门控、右侧抽屉宿主、`dispatchBizUrl` 与二进制/流式网关） | 已完成 |
| [`#430`](https://github.com/atengk/ateng-solid/issues/430) | 装配 `ext-desktop` 切片（三维设备防伪凭据、`401 ➔ 129010` 远程擦除闭环与双轨动态签名更新） | 已完成 |
| [`#431`](https://github.com/atengk/ateng-solid/issues/431) | 装配 `ext-notice` 切片（Rust 单点 SSE 收件箱、游标补拉、`111009` 轮询降级、跨午夜专注免打扰与锁屏防窥脱敏） | 已完成 |
| [`#432`](https://github.com/atengk/ateng-solid/issues/432) | 装配 `ext-workflow` 切片（审批速办四页签双栏、快捷批量同意、常用审批语与隔离库附件本机直开） | 已完成 |
| [`#433`](https://github.com/atengk/ateng-solid/issues/433) | 装配 `ext-workspace` 切片（Local-First 便签与冲突副本、Pragmatic DnD 待办看板与 60s 到期提醒、片段、脱敏通讯录与 `Spotlight` 6 源聚合） | 已完成 |
| [`#434`](https://github.com/atengk/ateng-solid/issues/434) | 装配 `ext-file` 与 `ext-task-center` 切片（Rust 500 MB 流式断点快传、截屏一键出 7 天外链、受控外链与统一右侧传输任务抽屉） | 已完成 |
| [`#435`](https://github.com/atengk/ateng-solid/issues/435) | 装配 `ext-document` 切片（套打预览、`pdfjs-dist` 零凭据分页渲染、轻量水印盖章与 CUPS / Windows WinRT+GDI 零外挂本机原生直打及前置 `print-audit` 准入） | 已完成 |
| [`#436`](https://github.com/atengk/ateng-solid/issues/436) | 升级 7 扩展临时目录副本双态真裁剪守卫（`check-ext-prune.mjs`）、全 7 扩展离线联合回归套件与双仓 1:1 文档收口（跨平台三端编链可按需触发 `build-native.yml` `workflow_dispatch` 验真） | 已完成 |
