# 第五阶段详细实施规格 — Spec 13A：内核多设备安全接缝、既有 6 项扩展增量联动与双轨管理端同步

> **文档状态**：`已定稿 · 待拆单执行`（追踪规格单：[`atengk/ateng-solid#402`](https://github.com/atengk/ateng-solid/issues/402)；依据 [`AGENTS.md`](../../AGENTS.md) 重型任务门禁；上游底座 [`B97` `#1296`](https://github.com/atengk/ateng-boot/issues/1296)、[`B98` `#1297`](https://github.com/atengk/ateng-boot/issues/1297) 与 [`C27` `#228`](https://github.com/atengk/ateng-cloud/issues/228) 均已在底座 `dev` 闭环并无痕刷新至本地 `1.2.3-SNAPSHOT` / `1.2.1-SNAPSHOT` 验真就绪，合入 `main` 与正式发版前须锁回正式版本号）。
>
> **上游蓝图、ADR 与领域真源**：
> - [第五阶段跨平台桌面端架构总蓝图](./phase5-desktop-blueprint.md)
> - [`ADR-0015`（跨平台桌面工作台架构、Tauri v2 + React 19 选型与多模块协同决策）](../adr/0015-cross-platform-desktop-and-companion-architecture.md)
> - [`ADR-0010`（文件中心演进注记）](../../ateng-solid-server/docs/adr/0010-ext-file-immutable-ledger-and-upload-guard.md) · [`ADR-0011`（通知中心演进注记）](../../ateng-solid-server/docs/adr/0011-ext-notice-hybrid-receipt-and-sse-isolation.md) · [`ADR-0022`（统一身份源演进注记）](../../ateng-solid-server/docs/adr/0022-ext-sso-server-three-slice-and-oidc-idp-architecture.md) · [`ADR-0025`（文档中心演进注记）](../../ateng-solid-server/docs/adr/0025-ext-document-template-and-pdf-governance-architecture.md)
> - [跨端通信协议与数据契约规范](../agents/contracts.md) · [底层零补丁与跨仓联调门禁 SOP](../agents/foundation-first-gate.md) · [底层基础设施待增强清单](./foundation-enhancements-checklist.md)
> - [第五阶段桌面工作台后端核心与多模块接缝一手源码调研](./_research/phase5-desktop-backend-and-foundation-seams.md)

---

## 1. 问题陈述 (Problem Statement)

在推进第五阶段跨平台桌面效率工作台（`ateng-solid-desktop`，面向企业内部员工 `sys_user`）前，现有后端共享内核、6 项既有企业扩展与双轨管理端（自研端 + VBen 生态端）在承载桌面高频办公场景时存在六类明确缺口与存量隐患：

1. **多设备会话隔离与安全闭环未打通**：管理端登录接口未识别设备类型与终端指纹，所有登录均落入默认 `"DEF"` 设备与 Web 短会话策略（`24h / 30m`），跨越 MFA 二阶段挑战时亦未封存设备上下文防篡改；普通员工无法自助查看与下线名下其他在线终端；单端退出/强退会无条件触发 `AuthPostLogoutHook` 误吊销同账号在浏览器端活跃的 SSO 令牌家族，而个人自助改密反倒漏触发该钩子。
2. **缺少跨扩展全局检索与全员脱敏同事卡基础契约**：桌面全局命令面板（`Spotlight`）与效率空间需要面向全员的在职同事卡片（绕开 `@DataScope` 且零明文 PII）以及跨扩展聚合检索能力，但现有用户列表接口强绑定后台权限与 `@DataScope`、联系字段为确定性密文不可模糊检索、岗位缺少批量查询防 N+1，且公共层缺少零搜索引擎依赖的全局检索 SPI。
3. **文件中心缺少桌面高频快传、断点续传、防窃密秒传与受控外链**：`ext-file` 已有三模 500MB 分片上传基础，但缺少断点续传会话查询/预签名续签、同租户服务端验真复制秒传（须兼顾防哈希投毒与防跨人哈希窃密）、员工个人快传/截屏空间（无需后台管理权限）以及支持提取码、有效期、原子限次与匿名两步提取的受控外链分享体系。
4. **文档中心缺少本机打印版式预设与打印防重审计**：`ext-document` 虽具备套打、PDF 六步治理与零凭据同源预览流，但模板无法承载纸张/方向/边距/默认份数/可选打印上限预设，文档记录亦无法留存打印次数与末次打印人审计回执。
5. **通知、异步任务、审批工作流与企业统一身份源存在联动断点与潜伏缺陷**：
   - `ext-notice` 的 SSE 帧 `id` 为随机雪花 ID 而非 `noticeId`、缺少断线增量同步游标与跨端免打扰偏好，且 `bizUrl` 校验禁止查询串导致工作流通知深链静默失败（叠加 `WorkflowNotificationListener` 立即发信误传非空 `publishTime` 触发定时校验报错）；
   - `ext-task-center` 已发布 `AsyncTaskFinishedEvent` 但缺少归属租户信息且无监听器桥接至站内信通知；
   - `ext-workflow` 缺少无必填表单节点的快捷批量同意接口、待办可快批预判标记及个人常用审批语；
   - `ext-sso-server` 尚未透传底座已有的自定义 Scheme 回调开关，且 Cloud 网关动态 CORS 提供者未传递 `C27` `allowedCustomSchemes`，会导致桌面壳 Origin 在单体与网关行为分裂。
6. **双轨管理端缺失对应治理面并存在细微对称偏差**：自研管理端与 VBen 生态端尚未同步在线会话的终端类型筛选与设备指纹展示、`ext-file` 的来源标签与外链分享治理 Tab，以及 `ext-document` 模板的本机打印预设折叠区与记录打印统计列。

---

## 2. 整体方案 (Solution)

在严守 Cloud 精简三壳（`gateway` / `auth` / `system`）、`cloud-auth` 零库零存储、跨扩展零编译耦合及既有 `/admin/**` 契约 100% 向后兼容的前提下，通过六个协同工作面一次性交付 `Spec 13A`：

1. **内核多设备安全接缝与基础协议（`common` / `auth` / `ext-auth-mfa` / `bootstrap` / `cloud-gateway`）**：
   - 标准化员工多设备请求头 `X-Client-Device` / `X-Device-Id` 的 Fail-Closed 校验，接入桌面独立长会话（默认 `7d / 24h` 可配）与 MFA 二阶段设备上下文防篡改封存；
   - 消费底座 `B98` 扩展在线会话查询与视图，新增个人在线设备自管 2 端点；对单令牌退出/强退增设末会话护栏防误杀 SSO，并修复个人自助改密漏触发 `AuthPostLogoutHook`；
   - 保持单体与 Cloud 网关 `B97`/`C27` `allowed-custom-schemes` 默认空列表 Fail-Closed，并开放统一环境变量 Opt-in 接线。
2. **全员脱敏同事卡片与全局聚合检索 SPI（`system-api` / `system` / `common` + 4 扩展实现）**：
   - 在 `RemoteRecipientService`（及 Cloud Dubbo 门面）增量提供全员只读在职同事分页与卡片契约，在系统服务层边界内完成联系字段强制脱敏与批量岗位装载；
   - 在公共层定义纯 Java 多提供者 `SolidGlobalSearchProvider` SPI，并在本期同步落地 `ext-notice`、`ext-workflow`、`ext-file`、`ext-document` 四项锁定归属租户与实时权限的搜索提供者。
3. **`ext-file` 深度演进（双库 `V1.0.1` + 网关三源/脱壳契约同步）**：
   - 补齐断点续传会话查询与分片预签名续签、服务端验真分层 `content_sha256` + 按权限防 Hash-Oracle 作用域收紧 + `storage.copy` 独立对象键一步秒传；
   - 引入 `biz_scope`（`LEDGER` / `PERSONAL_DROP`）落地员工个人快传空间 `/admin/ext/file/my/**`（锁定归属租户与本人）及管理员全租户合规清理；
   - 落地无软删受控外链台账 `ext_file_share`、公开两步提取 `/public/ext/file/share/**`（短码、可选加密提取码 + 防爆破、有限 TTL、原子扣次、`3m` 强制下载预签名、删源与离职自动失效）、菜单种子 `51005`、运行期租户套餐复核、网关公开路由 `solid-ext-file-public` 三源同步与 ArchUnit 规则 39。
4. **`ext-document` 深度演进（双库 `V1.0.1`）**：
   - 为模板新增 `print_preset_json`（纸张、方向、毫米边距、默认份数与可选打印份数硬上限）；
   - 为文档记录新增只追加运行态打印观测列（`print_count`、`last_printed_at`、`last_printed_by`）与 `POST /admin/ext/document/records/{id}/print-audit` 原子审计回执（权限对齐预览/下载、拒收已清理产物、支持可选硬限拦截）。
5. **4 项既有扩展精准联动与存量缺陷修复**：
   - `ext-notice`：升级 `bizUrl` 校验放行安全字符查询串并修复 `WorkflowNotificationListener` 立即发信 `publishTime=null`；SSE 帧 `id` 绑定 `noticeId`；新增 `GET /inbox/sync` 升序元组游标增量同步；`V1.0.1` 落地跨端免打扰偏好表 `ext_notice_user_pref` 及个人偏好端点；
   - `ext-task-center`：`AsyncTaskFinishedEvent` 补齐 `operatorOwnerTenantId`，新增 `TaskNoticeBridgeListener` 将非取消终态任务结果立即派发至提交人归属租户收件箱；
   - `ext-workflow`：新增逐条独立事务的快捷批量同意 `POST /tasks/batch-approve`（严校无生效 `REQUIRED` 字段）、待办列表 `quickApproveAllowed` 预判标记，以及 `V1.0.1` 个人常用审批语 `ext_wf_approval_phrase` + 只读内置默认短语；
   - `ext-sso-server`：引入 Fail-Closed `allowedCustomSchemes` 非空白名单自动联动底座 `allow-custom-scheme-redirect`（强限 `PUBLIC` + PKCE `S256` + 23 项危险协议黑名单），并修复 Cloud 网关 `SsoServerGatewayCorsOriginProvider` 对称透传 `allowedCustomSchemes`。
6. **双轨管理端 3 处治理面 1:1 同步与存量偏差修复**：
   - 同步自研管理端与 VBen 生态端的在线会话页、`ext-file` 双 Tab 控制台（文件台账 + 外链分享）及 `ext-document` 打印预设折叠区与记录打印列，并顺手拉平 VBen 端既有两处权限/表单小偏差。

---

## 3. 用户故事 (User Stories)

### 3.1 企业内部员工（桌面工作台与个人自服务使用者）
1. 作为内部员工，我希望在桌面端登录时自动获得与浏览器端物理隔离的独立长会话（默认 7 天有效、24 小时活跃续签），以便多端并行办公互不顶号且不必频繁重新输密码。
2. 作为开启了 MFA 多因素认证的内部员工，我希望桌面端完成二阶段验证码后签发的仍是桌面长会话且设备身份不可被中途篡改，以便同时兼顾安全与长会话体验。
3. 作为内部员工，我希望在个人中心或桌面端设置页查看本人名下所有在线终端（区分 PC 网页端与桌面工作台及设备指纹）并精准下线不再使用的其他设备，同时阻止误踢当前设备，以便自主管控账号安全。
4. 作为同时在桌面端与浏览器端登录的内部员工，我希望仅退出桌面端时不会意外踢掉浏览器中通过企业统一身份源登录的第三方系统，而在所有管理端设备全部退出或本人修改密码时能可靠级联注销全部外部 SSO 令牌，以便体验流畅且离场安全。
5. 作为通过企业统一身份源登录桌面端的内部员工，我希望在系统浏览器完成身份验证后能经由白名单自定义协议（如 `solid-desktop://`）配合 PKCE `S256` 安全回流桌面端，以便免输密码完成登录。
6. 作为普通员工，我希望在桌面端快速浏览和搜索同租户在职同事卡片（按部门子树、姓名、账号或完整手机号/邮箱精确匹配）且页面仅展示脱敏联系方式，以便在无需后台用户管理权限的前提下高效找人协同且保护同事隐私。
7. 作为桌面端使用者，我希望通过全局命令面板一次输入关键词即可实时聚合检索本人有权查看的通知、审批、文件与文档，且平台超管在跨租户观察态下也不会把外部租户内容混入个人桌面检索，以便获得统一高效的跨模块入口。
8. 作为普通员工，我希望无需持有后台文件管理权限也能通过桌面拖放或截屏将文件上传到个人快传空间，查看并仅删除本人快传文件，而不会误删在后台上传的共享业务附件。
9. 作为大文件上传者，我希望笔记本休眠或网络闪断后能查询既有上传会话的已传分片并自动续签未传分片的预签名链接继续上传，以便百兆级文件无需从头重传。
10. 作为频繁上传重复素材或截屏的员工，我希望客户端携带内容摘要在命中已有服务端验真记录时一步秒传生成独立副本，同时系统严防他人借哈希探测窃取我的私有文件，以便兼顾上传效率与数据机密性。
11. 作为文件分享者，我希望为自己的快传文件生成带 12 位短码、受控有效期（默认 7 天、上限 30 天）、可选加密提取码与可选下载次数上限的受控外链，随时回看提取码并一键复制或撤销，以便安全可控地对外分发文件。
12. 作为外链接收方，我希望匿名打开分享链接先看到脱敏的文件名称、体积与是否需要提取码，输入正确提取码后即可获得短效强制下载链接安全下载，且在连续输错提取码、超出次数、过期、撤销或源文件被删时收到明确提示。
13. 作为桌面端文档打印者，我希望按模板预设的纸张、方向、边距与默认份数执行本机原生打印，并在打印完成后向服务端上报份数回执；当单据曾打印过时收到防重提醒，当模板设定了打印次数硬上限且即将超限时由服务端可靠拦截。
14. 作为桌面端收件箱使用者，我希望断网休眠恢复重连后能按增量游标一次性补齐错过的通知及最新已读/隐藏状态，避免通知漏收或重复弹窗。
15. 作为需要专注办公的员工，我希望配置跨 Web 与桌面同步的免打扰总开关、静默时段与静音分类，同时默认放行紧急级别告警穿透提醒，以便减少打扰又不漏掉紧急事项。
16. 作为点击审批或任务完成通知气泡的员工，我希望通过站内安全深链参数一键直达对应审批任务或异步任务详情，不再因通知链路静默报错而漏收提醒。
17. 作为发起大数据异步导出或批量套打的员工，我希望任务在后台执行完成（成功、部分成功或失败）时自动收到站内信与桌面实时推送（本人取消任务不制造噪音），即使平台超管在观察态发起导出也能准确送达本人收件箱。
18. 作为高频审批人，我希望在待办列表一眼识别哪些任务不含必填表单字段，并可一次性勾选最多 20 条执行快捷批量同意且单条异常不回滚同批其他合法任务，以便秒级清空常规待办。
19. 作为审批人，我希望维护最多 20 条个人常用审批语（未配置时也能直接选用系统内置常用短语），以便在桌面与管理端快速填表审批。

### 3.2 租户与平台管理员（双轨管理端治理者）
20. 作为系统管理员，我希望在「在线会话」页面按终端类型（PC 网页端 / 桌面工作台）筛选会话、直观区分终端语义标签并按需展开查看设备指纹，以便精准排查与强退异常桌面终端。
21. 作为租户文件管理员，我希望在「文件管理」台账中按来源（后台台账 / 个人快传）筛选并清理租户内全员上传的文件，同时具备独立的「外链分享」治理 Tab 查看全租户分享状态并一键撤销违规外链，且看不到他人分享的明文提取码。
22. 作为后台文件操作员，我希望在持有文件分享管理权限时也能直接为后台台账文件创建受控外链，以便将合规文件分发给外部协作者。
23. 作为租户管理员，我希望当某员工账号被删除时，系统保留其历史上传的企业台账附件不破坏业务资产，同时自动撤销其名下所有有效外链并清理其免打扰偏好与常用审批语，以便守住离职安全边界。
24. 作为文档模板管理员，我希望在新建或编辑文档模板时通过清晰的「本机打印预设」折叠区维护纸张、方向、四边边距、默认份数与可选打印上限，并在「生成记录」列表直接查看每份单据的累计打印次数与末次打印时间。
25. 作为企业统一身份源管理员，我希望在运维显式配置合法自定义协议白名单后，仅为公开（`PUBLIC` + PKCE `S256`）客户端注册桌面端深链回调地址与对应 Origin，而机密客户端或危险协议一律在校验期被拦截。

### 3.3 架构师、安全运维与前端维护者
26. 作为安全运维人员，我希望单体与 Cloud 网关的 `allowed-custom-schemes` 在全环境默认保持空列表 Fail-Closed，仅通过显式环境变量按需放开，且在 `ext-sso-server` 开启自定义协议白名单时自动校验 RFC 3986 合法性与 23 项危险协议黑名单并在单体与网关两侧行为 100% 一致。
27. 作为安全运维人员，我希望新增公开端点 `/public/ext/file/share/**` 在 Cloud 网关严格纳入 `anonymous-only-paths`、排除加解密/验签并挂载 IP 限流，提取码参数纳入三壳操作日志脱敏清单，严禁任何内部身份头泄漏或明文入审计日志。
28. 作为架构师，我希望本次涉及的所有内核与 6 项扩展增量严格坚守零跨扩展编译耦合、Cloud 精简三壳、MySQL 与 PostgreSQL 双库 Flyway 对称迁移与脚手架扩展裁剪围栏完整无残留。
29. 作为前端维护者，我希望自研管理端与 VBen 生态端在在线会话、文件外链治理、文档打印预设 3 处治理面上保持 1:1 契约与体验对称，同时消除 VBen 端既有的文件预览/复制权限漏判与文档共享开关观察态判断偏差。

---

## 4. 实施决策 (Implementation Decisions)

### 4.1 共享内核多设备安全接缝与基础配置（`common` / `auth` / `ext-auth-mfa` / `bootstrap` / `cloud-gateway`）
1. **员工多设备请求头常量与 Fail-Closed 校验**：
   - 在 `SolidConstants` 新增 `CLIENT_DEVICE_HEADER_NAME = "X-Client-Device"` 与 `DEVICE_ID_HEADER_NAME = "X-Device-Id"`（复用既有 `X-App-Platform` / `X-App-Version`，严禁复用网关开放平台占用的 `X-App-Id` / `X-App-Key`），设备白名单常量为 `WEB` 与 `DESKTOP`；
   - `POST /admin/auth/login` 解析规则：`X-Client-Device` 留空默认归一为 `WEB`（100% 兼容既有前端），非空去空白转大写后若不在 `{WEB, DESKTOP}` 返回 `400`（`100001`）；一旦判定为 `DESKTOP`，强制要求携带非空且匹配 `^[a-zA-Z0-9._:-]{8,64}$` 的 `X-Device-Id`，缺失或非法直接返回 `400`；`WEB` 端携带非空 `X-Device-Id` 时同样校验该正则格式，非法返回 `400`，留空则忽略。
2. **桌面独立长会话与 MFA 二阶段设备防篡改封存**：
   - `SolidAuthProperties` 新增 `Duration desktopSessionTimeout = Duration.ofDays(7)` 与 `Duration desktopSessionActiveTimeout = Duration.ofHours(24)`（经 `ateng.solid.auth.desktop-session-{timeout,active-timeout}` 可配）；
   - `AuthGrantCommand` 增量新增一等字段 `loginDevice` 与 `deviceId`；`AuthService#issueAdminSession` 接收解析后的设备上下文，向 `SaLoginParameter` 写入 `setDeviceType(loginDevice)` 与可选 `setDeviceId(deviceId)`，当 `loginDevice == "DESKTOP"` 时额外写入 `setTimeout` 与 `setActiveTimeout`（依托四壳已启用的 `sa-token.dynamic-active-timeout: true`）；
   - `ext-auth-mfa` 的 `AuthChallengeContext` 与 `MfaChallengePayload` 增量封存一阶段校验通过的 `(loginDevice, deviceId)` 一等字段；二阶段 `grantType = "mfa"` 提交时，若请求携带了 `X-Client-Device` 或 `X-Device-Id`，必须与一阶段封存值完全一致（不一致返回 `400` 防篡改），签发正式会话时始终采用一阶段封存值。
3. **多端登出末会话护栏与改密补钩**：
   - 保持 `AuthPostLogoutHook` 3 参 `@FunctionalInterface`（`(ownerTenantId, userId, reason)`）签名零破坏；
   - 在全部**单令牌注销/强退**入口（`AuthService#logout`、`OnlineSessionService#kickout` 与新增个人设备自踢）完成目标会话注销后，检查该 `compositeLoginId` 在 `admin` 体系下是否已无剩余活跃令牌——**仅当剩余活跃会话为空时**才触发 `AuthPostLogoutHook`（多端并存单端退出不误杀其他端 SSO 令牌家族）；
   - 在**整账号全端强退**入口维持无条件触发，并**修复 `ProfileService#updatePassword`** 在 `LoginHelper.logoutByLoginType("admin", compositeLoginId)` 之后补齐触发 `AuthPostLogoutHook(ownerTenantId, userId, AuthLogoutReasons.PASSWORD_RESET)`。
4. **消费底座 `B98` 在线会话增强与个人设备自管（`sys_login_log` 零改表）**：
   - `OnlineSessionQuery` 增量新增可选 `loginDevice`（白名单归一 `WEB` / `DESKTOP`）与 `deviceId`（精确匹配），透传至 `OnlineUserQuery`；
   - `OnlineSessionVO` 增量新增可选 `deviceId`（映射自 `B98` `OnlineUser#getDeviceId()`）；
   - `ProfileController` 新增 2 项个人自服务端点（仅 `@SaCheckLogin`，强锁定 `ownerTenantId` 与当前 `userId`）：
     - `GET /admin/auth/profile/sessions`：返回本人全部活跃 `admin` 会话列表（含不透明签密句柄 `sessionId`、`tokenMask`、`currentSession`、`loginDevice`、`deviceId`、`clientIp`、`loginTime`、`tokenTimeout`）；
     - `DELETE /admin/auth/profile/sessions/{sessionId}`（`@OperateLog(DELETE)`）：解签密句柄后强校验令牌归属当前 `ownerTenantId` 与本人 `userId`（防越权踢他人），禁止自踢当前会话（沿用 `101007 CANNOT_KICKOUT_SELF`），成功后按末会话护栏决定是否级联触发 `AuthPostLogoutHook`；
   - 本期明确**不修改** `sys_login_log` 表结构与 `LoginAuditEvent`。
5. **`B97` / `C27` 自定义 CORS Scheme 环境变量 Opt-in 接线**：
   - 单体 `bootstrap`（`ateng.boot.web.cors.allowed-custom-schemes`）与 Cloud 网关（`ateng.cloud.gateway.cors.allowed-custom-schemes`）全环境 YAML 默认均保持空列表 Fail-Closed，通过可选环境变量 `${SOLID_CORS_ALLOWED_CUSTOM_SCHEMES:}` 开放 Opt-in 接线，不默认放行 `tauri`，保持既有 `prod` CORS 零松动。

### 4.2 全员脱敏同事卡片与全局聚合检索 SPI（`system-api` / `system` / `common` + 4 扩展实现）
1. **全员只读脱敏同事卡片契约（`RemoteRecipientService` 增量）**：
   - 在 `ateng-solid-system-api` 的 `RemoteRecipientService`（同步 `ateng-solid-system` 实现与 `cloud-system` `RemoteRecipientDubboFacade` 1:1 透传，不新增独立 Dubbo 服务）增量新增：
     - `PageResult<ColleagueCardDTO> pageColleagueDirectory(ColleagueDirectoryQueryDTO query)`（入参含必填 `tenantId`、可选 `deptId`、可选 `keyword`、`current`/`size` 分页上限 `<= 100`）；
     - `ColleagueCardDTO getColleagueCard(Long tenantId, Long userId)`（不存在、停用或已软删一律返回 `null`）；
   - `ColleagueCardDTO` 字段：`userId`、`username`、`nickname`、`avatar`（经 `AvatarUrlResolver` 解析 2h 链接）、`gender`、`deptId`、`deptName`、`postNames`、`phone`、`email`；
   - **安全与性能不变量**：① 强制锁定 `tenant_id = #{tenantId} AND deleted = 0 AND status = 0` 并绕开 `@DataScope`（严禁复用不过滤停用/软删的历史回执查询）；② `phone` 与 `email` 在 `RemoteRecipientServiceImpl` 服务实现层即经 `DesensitizeUtil` 脱敏后再越过契约边界（零明文 PII 流出）；③ 在 `SysUserPostMapper` 新增按 `userIds` 批量查询启用岗位名称方法消除 N+1；④ `deptId` 自动展开部门子树，`keyword` 支持 `username`/`nickname` 标准模糊检索，且当输入命中 11 位中国大陆手机号或含 `@` 邮箱形态时额外附加 `ContactFieldCrypto` 确定性密文精确等值命中，不修改 `sys_user` DDL 增加拼音列。
2. **公共全局聚合检索 SPI（`common/spi/search`）与 4 扩展同步落地**：
   - 在 `ateng-solid-common` 新增纯 Java 包 `spi.search`（零 Web/ORM/扩展依赖，类别常量不实现 `IBaseEnum` 防污染 `/admin/system/enums`）：
     - 接口 `SolidGlobalSearchProvider`：`String getCategory()`、`int getOrder()`、`default boolean isEnabledFor(SolidGlobalSearchContext context)`、`List<SolidGlobalSearchHit> search(SolidGlobalSearchQuery query)`；
     - 不可变 `Serializable` 模型：`SolidGlobalSearchContext(ownerTenantId, effectiveTenantId, userId, permissions, enabledExtensions)`、`SolidGlobalSearchQuery(ownerTenantId, effectiveTenantId, userId, permissions, keyword, limit)`（单源 `limit` 夹逼 `1..10`，默认 `5`）、`SolidGlobalSearchHit(category, id, title, subtitle, badge, bizUrl, updatedAt)`；
   - 在本期同步于 4 项既有扩展落地各自提供者实现（供 `Spec 13B` `ext-workspace` 并发聚合直消费，全部严格锁定 `ownerTenantId` + 套餐门控 + 调用人实时权限，零外部搜索引擎依赖）：
     - `ext-notice`（类别 `NOTICE`）：仅检索本人归属租户收件箱未隐藏已发布通知，标题匹配，输出带 `/ext/notice` 深链；
     - `ext-workflow`（类别 `WORKFLOW`）：仅当调用人具备 `ext:workflow:approve` 或 `ext:workflow:start` 时，检索本人归属租户下参与的待办与我发起的实例，输出安全查询串深链；
     - `ext-file`（类别 `FILE`）：检索本人归属租户下 `upload_user_id == userId` 的文件（`PERSONAL_DROP` 与本人上传记录），若持有 `ext:file:list` 可兼顾后台台账标题匹配；
     - `ext-document`（类别 `DOCUMENT`）：仅当调用人持有相应文档权限时检索本人归属租户文档记录与可用模板。

### 4.3 `ext-file` 深度演进（双库 `V1.0.1`、防窃密秒传、个人快传、受控外链与网关同步）
1. **双库 Flyway `V1.0.1__ext_file_desktop_sync.sql`（MySQL + PostgreSQL 对称维护，顺位 `100`）**：
   - `ext_file` 表增列：`content_sha256 VARCHAR(64) NULL`、`biz_scope VARCHAR(32) NOT NULL DEFAULT 'LEDGER'`；新增索引 `idx_ext_file_tenant_uploader (tenant_id, upload_user_id, create_time)`、`idx_ext_file_tenant_sha256 (tenant_id, content_sha256, file_size)`、`idx_ext_file_tenant_scope (tenant_id, biz_scope, create_time)`；
   - 新建无软删审计表 `ext_file_share`（继承 `BaseEntity implements TenantAware<Long>`）：`id BIGINT PK`、`tenant_id BIGINT NOT NULL DEFAULT 0`、`file_id BIGINT NOT NULL`、`share_code VARCHAR(32) NOT NULL`、`extract_code_enc VARCHAR(255) NULL`（`@FieldEncrypt(failOnDecryptError = true)` + `StrictEncryptTypeHandler`）、`has_extract_code TINYINT/SMALLINT NOT NULL DEFAULT 0`、`expire_time DATETIME/TIMESTAMP NULL`、`max_downloads INT NULL`、`download_count INT NOT NULL DEFAULT 0`、`status TINYINT/SMALLINT NOT NULL DEFAULT 0`（`0=ACTIVE` / `1=REVOKED`）、`revoked_time DATETIME/TIMESTAMP NULL`、`creator_user_id BIGINT NOT NULL`、`creator_user_name VARCHAR(64) NOT NULL`、标准审计列；索引 `uk_ext_file_share_code (share_code)`、`idx_ext_file_share_tenant_file (tenant_id, file_id, status)`、`idx_ext_file_share_tenant_creator (tenant_id, creator_user_id, create_time)`；
   - 幂等写入 `sys_menu` 按钮种子：`51005`（`parent_id = 51000`、`menu_type = 'F'`、`title = '外链分享管理'`、`perms = 'ext:file:share:manage'`、`platform_only = 0`、`sort = 5`）。
2. **断点续传会话查询与预签名续签**：
   - 新增 `GET /admin/ext/file/upload/session/{uploadToken}`（`ext:file:upload`）与个人空间对称端点 `GET /admin/ext/file/my/upload/session/{uploadToken}`（`@SaCheckLogin`）；
   - 会话强绑定 `(tenantId, userId, bizScope)` 防跨视角串用；对 `PRESIGNED_MULTIPART` 主动调用底座 `StorageOperations#listUploadedChunks(objectKey, chunkUploadId)` 与会话 `uploadedParts` 取并集返回已传分片号，并为剩余未传分片按 `presignedUploadTtl` 重新签发 PUT 预签名 URL（不延长原 `sessionTtl`）；对 `PRESIGNED_SINGLE` 按需重签单文件 URL；对 `SERVER_PROXY` 返回已落盘分片列表。
3. **服务端验真分层秒传与防 Hash-Oracle 作用域边界（已修订 [`ADR-0010`](../../ateng-solid-server/docs/adr/0010-ext-file-immutable-ledger-and-upload-guard.md)）**：
   - `SolidExtFileProperties` 新增 `DataSize syncHashVerifyMaxSize = DataSize.ofMegabytes(50)`；
   - `confirm` 阶段对 `fileSize <= syncHashVerifyMaxSize` 的文件同步调用 `StorageOperations#calculateHash(objectKey, "SHA-256")` 实算落库 `content_sha256`（若 `init` 声明的 `contentSha256` 与实算不一致则拒绝确认并清理对象）；超阈值文件提交后交由受管异步线程计算回填（失败仅记 `WARN` 不影响主流程，回填前 `content_sha256` 为空不参与秒传）；
   - `init` 传入可选 64 位小写十六进制 `contentSha256` 时按**防 Hash-Oracle 权限作用域**查询同租户 `deleted = 0 AND content_sha256 = ? AND file_size = ?` 已验真源记录：
     - 个人空间 `/my/upload/init`：严格仅匹配 `upload_user_id == currentUserId OR access_level == 'PUBLIC'`；
     - 后台台账 `/upload/init`：仅当调用人同时持有 `ext:file:download` 时放开同租户 `biz_scope = 'LEDGER'` 全量匹配，否则同样收敛为 `upload_user_id == currentUserId OR access_level == 'PUBLIC'`；
   - 命中源记录且校验扩展名/访问级别合规后，在 `init` 内通过 `StorageOperations#copy(srcObjectKey, newObjectKey)` 复制生成全新独立物理对象键并直接入库新 `ext_file` 行（零跨记录引用计数与删错竞态），沿用 `FileUploadInitVO` 增量字段 `instantUploaded = true` + `file: ExtFileVO` 一步返还。
4. **员工个人快传空间（`/admin/ext/file/my/**`）与存量防护补齐**：
   - 全部 `/admin/ext/file/my/**` 端点仅标注 `@SaCheckLogin`（零后台管理权限门槛），强锁定 `ownerTenantId`（无视平台超管跨租户观察态）并校验 `ownerTenantId` 的 `file` 租户套餐权限；同步为既有管理台端点补齐 `effectiveTenantId` 运行期 `RemoteExtensionService` 套餐复核；
   - 端点清单：`GET /my/page`（默认筛选 `bizScope = PERSONAL_DROP` 且强制 `upload_user_id == currentUserId`）、`GET /my/{id}/access-url`、`DELETE /my/{ids}`（强制仅允许自删 `upload_user_id == currentUserId AND biz_scope == 'PERSONAL_DROP'`，越权抛 `110016`）、`POST /my/upload/init`、`PUT /my/upload/proxy/{uploadToken}/{partNumber}`、`GET /my/upload/session/{uploadToken}`、`POST /my/upload/confirm`、`POST /my/upload/abort`；
   - 后台台账 `GET /admin/ext/file/page` 增量支持 `bizScope` 筛选并返回 `bizScope`，租户文件管理员仍保有对全租户 `LEDGER` 与 `PERSONAL_DROP` 文件的合规查看与清理权。
5. **受控外链分享（`ext_file_share`）与公开提取端点（`/public/ext/file/share/**`）**：
   - `SolidExtFileProperties` 新增 `int shareDefaultExpireDays = 7`、`int shareMaxExpireDays = 30`、`boolean shareAllowPermanent = false`、`int shareMaxDownloadsCap = 10000`、`Duration shareDownloadUrlTtl = Duration.ofMinutes(3)`、`int shareVerifyMaxFailures = 5`、`Duration shareVerifyLockDuration = Duration.ofMinutes(15)`；
   - 个人外链端点（`@SaCheckLogin`，锁定 `ownerTenantId` 与本人文件）：`POST /admin/ext/file/my/shares`、`GET /admin/ext/file/my/shares/page`（本人可安全查看自己设置的提取码以便复制分享）、`PUT /admin/ext/file/my/shares/{id}/revoke`；
   - 后台外链治理端点（`@SaCheckPermission("ext:file:share:manage")` + `@OperateLog`）：`POST /admin/ext/file/shares`、`GET /admin/ext/file/shares/page`（管理列表仅返回 `hasExtractCode` 布尔态，严禁暴露他人明文提取码）、`PUT /admin/ext/file/shares/{id}/revoke`；
   - 公开两步匿名端点（标注 `@Anonymous` + `@RateLimiter(LimitType.IP)`，零信赖外部 `X-Tenant-Id`，反查归属 `tenantId` 后复核 `RemoteTenantService#isTenantAvailable`）：
     - `GET /public/ext/file/share/{shareCode}`：仅返回脱敏元信息（`shareCode`、`originalName`、`fileSize`、`fileExt`、`hasExtractCode`、`expireTime`、`maxDownloads`、`remainingDownloads`、`available`），严禁暴露 `objectKey`、`tenantId`、上传人或创建人隐私；
     - `POST /public/ext/file/share/{shareCode}/access`：入参 `{ extractCode? }`；强校分享处于 `ACTIVE`、未过期、归属租户可用、源文件 `ext_file.deleted == 0`；若设提取码则结合 `(shareCode, clientIp)` Redis 防爆破计数（连续错 5 次锁定 15 分钟抛 `110014`）与恒定时间比对；校验通过后执行单条原子 SQL `UPDATE ext_file_share SET download_count = download_count + 1 WHERE id = ? AND status = 0 AND (max_downloads IS NULL OR download_count < max_downloads)` 防并发超次（影响行 `0` 抛 `110012`），签发 `3m` 强制 `Content-Disposition: attachment` 预签名下载链接返回；
   - **离职联动与脱敏**：`ext-file` 新增监听 `UserDeletedEvent`，保留被删员工历史 `LEDGER` 企业附件不删，同时自动将 `creator_user_id == deletedUserId` 的全部 `ACTIVE` 外链置为 `REVOKED`；三壳 `operate-log.default-exclude-params` 追加 `extractCode`。
6. **`ext-file` 新增错误码（顺延 `110010 ~ 110016`）与网关/裁剪同步**：
   - `110010 FILE_SHARE_NOT_FOUND`、`110011 FILE_SHARE_EXPIRED_OR_REVOKED`、`110012 FILE_SHARE_DOWNLOAD_LIMIT_EXCEEDED`、`110013 FILE_SHARE_EXTRACT_CODE_INVALID`、`110014 FILE_SHARE_LOCKED`、`110015 FILE_SHARE_INVALID_PARAMS`、`110016 FILE_PERSONAL_SCOPE_FORBIDDEN`；
   - Cloud 网关新增路由 `solid-ext-file-public`（`/public/ext/file/share/**`，`order: -10`，`anonymous-only-paths` + `crypto.exclude-paths` + `sign.exclude-paths` + `#{@ipKeyResolver}` 限流），严密置入 `EXT:FILE_CFG` 围栏并三源同步（网关本地 YAML、Nacos 网关 YAML、Nacos 路由 JSON），同步更新 `extensions-manifest.mjs`（`gatewayRouteIds: ['solid-ext-file', 'solid-ext-file-public']`）及 `ArchitectureGuardTest` 规则 39（`/public/ext/file/share/**` 强制 `@Anonymous`）。

### 4.4 `ext-document` 深度演进（双库 `V1.0.1`、打印预设与防重审计）
1. **双库 Flyway `V1.0.1__ext_document_print_sync.sql`（MySQL + PostgreSQL 对称维护，顺位 `230`）**：
   - `ext_doc_template` 新增列 `print_preset_json TEXT NULL`；
   - `ext_doc_record` 新增只追加运行态打印观测列：`print_count INT NOT NULL DEFAULT 0`、`last_printed_at DATETIME/TIMESTAMP NULL`、`last_printed_by VARCHAR(64) NULL`。
2. **模板打印预设契约（`DocPrintPresetDTO`）**：
   - 强类型字段：`paperSize`（白名单 `A4` / `A5` / `LETTER` / `THERMAL_80MM`）、`orientation`（`PORTRAIT` / `LANDSCAPE`）、`marginTopMm` / `marginRightMm` / `marginBottomMm` / `marginLeftMm`（`0 ~ 100`）、`defaultCopies`（`1 ~ 99`，默认 `1`）、`maxPrintCount`（可选正整数 `1 ~ 10000`，默认 `null` 不限）；
   - 新建 `POST /admin/ext/document/templates`（`multipart/form-data`）新增可选字段 `printPresetJson`（解析校验落库，非法抛 `124023`）；更新 `PUT /admin/ext/document/templates/{id}` 及 `DocTemplatePageItemVO` / `DocTemplateDetailVO` 统一透出强类型对象 `printPreset: DocPrintPresetDTO | null`；克隆平台共享模板时一并完整克隆 `print_preset_json`。
3. **本机打印防重审计回执（已修订 [`ADR-0025`](../../ateng-solid-server/docs/adr/0025-ext-document-template-and-pdf-governance-architecture.md)）**：
   - 新增 `POST /admin/ext/document/records/{id}/print-audit`（`@SaCheckLogin` + `@SaCheckPermission("ext:document:record:query")` + `@OperateLog(UPDATE)`）；
   - 入参 `{ copies?: Integer (默认 1，范围 1..99), printerName?: String (<= 128 脱敏记入操作日志) }`；
   - 权限与状态边界严格复用 `requireAccessibleArtifactRecord`（仅创建人本人或持 `ext:document:record:download-any` 放行，产物已清理 `artifact_cleaned == 1` 直接抛 `124021` 拒收）；
   - 若记录关联模板存在且未删并配置了正整数 `maxPrintCount`，执行单条原子条件 SQL `UPDATE ext_doc_record SET print_count = print_count + #{copies}, last_printed_at = #{now}, last_printed_by = #{actor} WHERE id = #{id} AND tenant_id = #{tenantId} AND print_count + #{copies} <= #{maxPrintCount}`（更新行数为 `0` 抛 `124024 DOC_PRINT_LIMIT_EXCEEDED`）；若无模板关联、原模板已删或 `maxPrintCount == null`，则无上限原子累加；返回 `DocPrintAuditVO { recordId, printCount, maxPrintCount, alreadyPrintedBefore, lastPrintedAt, lastPrintedBy }`；
   - `DocRecordVO` 增量透出 `printCount`、`lastPrintedAt`、`lastPrintedBy` 及（关联模板未删时的）`printPreset`；
   - 新增错误码：`124023 DOC_PRINT_PRESET_INVALID`、`124024 DOC_PRINT_LIMIT_EXCEEDED`、`124025 DOC_PRINT_AUDIT_INVALID`。

### 4.5 4 项既有扩展精准联动与存量缺陷修复
1. **`ext-notice`（双库 `V1.0.1`、安全深链查询串、SSE `eventId` 修复、增量游标与免打扰偏好，已修订 [`ADR-0011`](../../ateng-solid-server/docs/adr/0011-ext-notice-hybrid-receipt-and-sse-isolation.md)）**：
   - **`bizUrl` 安全查询串升级**：`ExtNoticeContextSupport#validateAndNormalizeBizUrl` 保持单 `/` 站内相对路径及严禁 `//`、`..`、`\`、`:`、`#`、空白与控制字符底线，新增允许可选简单查询串 `?k1=v1&k2=v2`（键与值均须严格匹配 `^[a-zA-Z0-9._-]+$`，总长 `<= 255`）；
   - **SSE `eventId` 修复与增量同步**：`SseNoticeChannelSender` 改为 3 参 `RealtimeMessage.of(String.valueOf(context.getNoticeId()), RealtimeMessage.EVENT_NOTICE, envelope)` 使 SSE `id:` 精准绑定 `noticeId`；新增 `GET /admin/ext/notice/inbox/sync`（入参 `sincePublishTime`、`afterNoticeId`、`limit` 默认 `50` 上限 `100`，强锁定 `ownerTenantId` + 套餐门控；未传 `sincePublishTime` 却单传 `afterNoticeId` 抛 `111010`；采用元组游标 `(publish_time > ? OR (publish_time = ? AND id > ?))` 升序返回完整最新收件箱条目含 `isRead`/`isHidden` 状态及 `nextSincePublishTime`/`nextAfterNoticeId`/`hasMore`），`NoticeInboxQueryRequest` 同步增补可选 `sincePublishTime` 过滤；不注册底层 `RealtimeOfflineMessageProvider`；
   - **跨端免打扰偏好（`V1.0.1__ext_notice_user_pref.sql`）**：新建无软删物理表 `ext_notice_user_pref`（`uk_ext_notice_pref_tenant_user (tenant_id, user_id)`，列 `dnd_enabled`、`dnd_start_time VARCHAR(5)`、`dnd_end_time VARCHAR(5)`、`muted_types_json VARCHAR(512)`、`allow_urgent_breakthrough` 默认 `1`）及 `ext_notice` 联合索引 `idx_ext_notice_tenant_pub_id (tenant_id, status, publish_time, id)`；新增 `GET /admin/ext/notice/preferences` 与 `PUT /admin/ext/notice/preferences`（`@SaCheckLogin`，锁定 `ownerTenantId` + 套餐门控，严格校验 `HH:mm` 时间格式与合法通知类型白名单，非法抛 `111011`），监听 `UserDeletedEvent` 自动物理清理离职用户偏好；
   - 新增错误码：`111010 NOTICE_SYNC_CURSOR_INVALID`、`111011 NOTICE_PREFERENCE_INVALID`。
2. **`ext-task-center`（终态通知桥接与观察态归属租户透传）**：
   - `ateng-solid-common` 的 `AsyncTaskFinishedEvent` 增量补齐可选字段 `operatorOwnerTenantId`（兼容既有构造，为空回退 `tenantId`），全部 8 处发布点回填 `task.getOperatorOwnerTenantId()`；
   - `SolidExtTaskCenterProperties` 新增 `boolean notifyEnabled = true`；
   - 新增 `TaskNoticeBridgeListener`（`@EventListener`），当 `notifyEnabled && noticeSendService.isAvailable()` 时**仅响应 `SUCCESS` / `PARTIAL_SUCCESS` / `FAILED`**（明确跳过 `CANCELLED` 避免自取消与删人噪音），在 `TenantContextHolder.runWithTenant(effectiveOwnerTenantId, ...)` 内向提交人发送立即站内信（`publishTime = null`、`FAILED` 标 `IMPORTANT` / 其余 `NORMAL`、`bizUrl = "/ext/task-center?taskId=" + taskId`），全链路 `try/catch` 吞异常仅记 `WARN` 绝不回滚或干扰任务终态。
3. **`ext-workflow`（修复通知监听双 Bug、快捷批量同意、待办预判标记与常用审批语 `V1.0.1`）**：
   - **修复存量通知联动缺陷**：`WorkflowNotificationListener` 立即派发站内信时将 `publishTime` 修正为 `null`（消除真实 `ExtNoticeManageService` 抛 `111008` 的潜伏 Bug），并复用升级后的 `bizUrl` 安全查询串贯通审批深链；
   - **快捷批量同意与待办预判标记**：新增 `POST /admin/ext/workflow/tasks/batch-approve`（`@SaCheckLogin` + `@SaCheckPermission("ext:workflow:approve")` + `@OperateLog(UPDATE)`，拦截跨租户观察态，去重后单次上限 `20` 超限抛 `120027`，可选统一 `comment <= 500`）；逐条在独立事务内执行——先借 `WorkflowFormReadMasker#resolveTaskPermissions(version, task.nodeId)` 严格判定不存在生效 `FieldPermission.REQUIRED` 字段（父级为 `READONLY`/`HIDDEN` 的子表列按底座口径忽略），含必填字段则该条记失败 `120026 WORKFLOW_BATCH_APPROVE_REQUIRED_FIELDS` 而不回滚同批其他合法任务，返回 `WorkflowBatchApproveResultVO { totalCount, successCount, failCount, items }`；同步在 `WorkflowTaskVO` 增量透出 `boolean quickApproveAllowed`（待办分页批量加载对应版本权限矩阵一次计算，零 N+1）；
   - **个人常用审批语（`V1.0.1__ext_workflow_approval_phrase.sql`）**：新建无软删表 `ext_wf_approval_phrase`（严格遵循 `ADR-0002` `tenant_id BIGINT NOT NULL DEFAULT 0`、`user_id BIGINT`、`content VARCHAR(200)`、`sort INT`，索引 `idx_ext_wf_phrase_tenant_user (tenant_id, user_id, sort, id)`），暴露 `GET / POST / PUT /{id} / DELETE /{id}` `/admin/ext/workflow/phrases`（`@SaCheckLogin` + `ext:workflow:approve`，拦截观察态，单用户上限 `20` 条超限抛 `120029`，越权/不存在抛 `120028`），`GET` 同时返回只读内置默认短语集合与个人自定义列表；监听 `UserDeletedEvent` 自动物理清理；
   - 新增错误码（顺延 `120026 ~ 120029`）：`120026 WORKFLOW_BATCH_APPROVE_REQUIRED_FIELDS`、`120027 WORKFLOW_BATCH_APPROVE_LIMIT_EXCEEDED`、`120028 WORKFLOW_APPROVAL_PHRASE_NOT_FOUND`、`120029 WORKFLOW_APPROVAL_PHRASE_LIMIT_EXCEEDED`。
4. **`ext-sso-server`（受控自定义 Scheme 白名单与 Cloud 网关 `C27` 对称补齐，已修订 [`ADR-0022`](../../ateng-solid-server/docs/adr/0022-ext-sso-server-three-slice-and-oidc-idp-architecture.md)）**：
   - `SolidExtSsoServerProperties` 新增 `List<String> allowedCustomSchemes = List.of()`（默认空集合 Fail-Closed，支持环境变量 `${SOLID_EXT_SSO_SERVER_ALLOWED_CUSTOM_SCHEMES:}`）；
   - `ExtSsoServerEnvironmentPostProcessor` 在白名单非空且全部通过 RFC 3986 语法校验与 23 项危险协议黑名单校验时，自动以最低优先级推导底座 `ateng.boot.oauth2.server.allow-custom-scheme-redirect = true`（白名单为空时锁为 `false`）；`ExtSso{Auth,Storage}ProdFailFastGuard` 同步校验 `allowedCustomSchemes` 合法性（非法抛 `122020`）；
   - `SsoClientValidationSupport` 仅当 `clientType == PUBLIC`（底座已强锁 PKCE `S256`）且命中 `allowedCustomSchemes` 时放行自定义 Scheme `redirect_uri`（`CONFIDENTIAL` 客户端永远拒收，复用 `122003`），`normalizeAllowedOrigins` 同步按 `allowedCustomSchemes` 放行自定义 Scheme Origin（非法复用 `122004`）；
   - **修复 Cloud 网关对称分裂**：`SsoServerGatewayCorsOriginProvider` 在构建 `GatewayCorsPolicy` 时显式透传同一套 `allowedCustomSchemes`，保证单体与网关对自定义 Origin 行为 100% 一致；
   - `ext-auth-social` 维持原样不放开自定义 Scheme。

### 4.6 双轨管理端 3 处治理面 1:1 同步与存量对称修复
严守双轨管理端零共享前端源码纪律与 `solid-admin-ux` 布局规范，在 `ateng-solid-admin-web` 与 `ateng-solid-admin-web-vben` 1:1 交付：
1. **在线会话页（`/system/online`）**：
   - 检索栏由 2 项扩展为 3 项平铺不折叠：`username`、`clientIp`、`loginDevice`（下拉：`WEB` 展示「PC 网页端」、`DESKTOP` 展示「桌面工作台」）；
   - 双端 `formatDeviceLabel` 补齐 `WEB`/`DEF`/`default` ➔ `PC 网页端`、`DESKTOP` ➔ `桌面工作台` 语义标签与配色；
   - 表格新增默认隐藏列 `deviceId`（守住 `1440px` 列宽预算）。
2. **`ext-file` 管理页（`/ext/file`）**：
   - 从单页表格升级为双 Tab 控制台：Tab 1「文件台账」（增可选 `bizScope` 筛选、`来源` 标签列区分「后台台账」/「个人快传」，操作列增受 `ext:file:share:manage` 控制的「分享外链」按钮与创建弹窗）+ Tab 2「外链分享」（仅在持有 `ext:file:share:manage` 时可见，支持按状态/文件名检索、查看提取码保护态与已下载/上限、一键复制公开分享链接与一键撤销）；
   - 顺手拉平 VBen 端既有 `预览` 与 `复制链接` 按钮权限控制，补齐 `canDownload` 门控对齐自研端。
3. **`ext-document` 管理页（`/ext/document`）**：
   - 模板新建与编辑抽屉新增默认折叠的「本机打印预设」折叠区（纸张、方向、四边毫米边距、默认份数、可选打印次数上限），与后端强类型契约 1:1 对齐；
   - 「生成记录」Tab 列表与详情补齐 `打印次数` 与 `末次打印时间` 列；
   - 顺手修复 VBen 端既有两处偏差：`canTogglePlatformShared` 改为判定当前激活工作租户（与自研端一致）以及编辑清空可选文本字段时提交 `null`。

---

## 5. 测试决策 (Testing Decisions)

测试原则：仅针对公开接口契约与外显可观测行为编写断言（HTTP 状态码、业务错误码、持久态、会话失效态、SSE 事件帧、网关放行/拦截与前端交互渲染），不耦合内部私有方法细节；全部优先复用仓库既有最高层测试接缝，不新建冗余低层测试面：

1. **接缝一（主接缝）：后端单体全链路 HTTP MockMvc 集成测试（`ateng-solid-bootstrap`）**
   - **内核多设备、MFA、个人设备自管、末会话防误杀 SSO 与 `B97` CORS**：复用 `AuthFlowMockMvcTest`、`AuthSecurityEdgeMockMvcTest`、`ExtensionCapabilityMockMvcTest`；同事卡契约复用 `RemoteServicesIntegrationTest`（覆盖在职/停用过滤、部门子树、批量岗位防 N+1、服务层脱敏及加密联系精确匹配）。
   - **`ext-file` 深度演进**：复用 `ExtFileLifecycleAndApiIntegrationTest` 与 `ExtFileUploadProtocolIntegrationTest`（覆盖断点续传查询与 `listUploadedChunks` 续签、服务端验真分层 `content_sha256`、防 Hash-Oracle 作用域阻断跨人窃密、`storage.copy` 一步秒传、`/my/**` 锁定 `ownerTenantId` 与禁删后台台账、`ext_file_share` 两步公开提取/5 次锁 15 分钟防爆破/原子扣次/源文件删后与离职撤销失效、`51005` 种子与套餐复核）。
   - **`ext-document` 深度演进**：复用 `ExtDocumentTemplateAndSealIntegrationTest` 与 `ExtDocumentRenderGovernAndCleanupIntegrationTest`（覆盖 `printPresetJson` 新建/`printPreset` 更新与克隆、打印回执权限对齐 `download-any`、拒收已清理产物、原子累加与 `maxPrintCount` 硬限拦截）。
   - **`ext-notice` + `ext-task-center` + `ext-workflow` + 4 扩展 `SolidGlobalSearchProvider` 跨模块真实联动**：复用 `ExtNoticeInboxAndSseIntegrationTest`、`ExtNoticeLifecycleAndFlywayIntegrationTest`、`ExtTaskCenterLifecycleAndApiIntegrationTest`、`ExtWorkflowLifecycleAndApiIntegrationTest`——**真实穿透 `WorkflowNotificationListener` 与 `TaskNoticeBridgeListener` ➔ `ExtNoticeManageService`（不 mock `NoticeSendService`）**，验证安全 `bizUrl` 查询串与 `publishTime = null`、超管观察态投递至 `operatorOwnerTenantId`、跳过 `CANCELLED`、SSE `id = noticeId`、`/inbox/sync` 升序元组游标、`V1.0.1` 免打扰偏好、批量同意独立事务与 `quickApproveAllowed`、`V1.0.1` 常用审批语，以及 4 扩展 `SolidGlobalSearchProvider` 同容器按 `ownerTenantId` 与实时权限聚合检索。
   - **`ext-sso-server` 自定义 Scheme 白名单**：复用 `ExtSsoServerProtocolAndBridgeTest`、`SsoServerStorageH2AndServiceTest` 与 `SsoServerControllersMockMvcTest`（验证 `allowedCustomSchemes` 自动联动底座 `allow-custom-scheme-redirect`、`PUBLIC` 放行、`CONFIDENTIAL` 拒收及 23 项黑名单 `prod` Fail-Fast）。
2. **接缝二：双库 Flyway、Cloud 三壳网关/Dubbo 与静态架构/裁剪守卫**
   - 双库（H2 MySQL & PostgreSQL）`V1.0.1` 迁移：复用 `FlywayMigrationContractTest`、`ExtensionFlywayAndMenuLifecycleIntegrationTest` 与 `ExtWorkflowMigrationAndEngineTest`（对称验真 `ext_file`、`ext_document`、`ext_notice`、`ext_workflow` 4 份 `V1.0.1` 迁移与幂等种子）；
   - Cloud 网关路由、`C27` 动态 CORS 与配置三源对称：复用 `CloudGatewayExtFileContractTest`（升级为按路由 ID 定位）、`CloudGatewayExtFileRouteIntegrationTest`、`CloudGatewayExtSsoServerContractAndRouteTest`（覆盖 `SsoServerGatewayCorsOriginProvider` 透传 `allowedCustomSchemes`）、`GatewayYamlBaselineTest` 与 `CloudConfigTemplatesContractTest`（含 `extractCode` 审计脱敏清单）；
   - Cloud 认证/系统壳与 Dubbo 门面：复用 `CloudAuthExtAuthMfaIntegrationTest`、`CloudAuthExtSsoServerIntegrationTest` 与 `RemoteDubboFacadesUnitTest`（`RemoteRecipientDubboFacade` 同事卡 1:1 透传）；
   - 静态架构与脱壳清册守卫：复用 `ArchitectureGuardTest`（新增 Rule 39：`/public/ext/file/share/**` 强制 `@Anonymous` 与 `common/spi/search` 纯 Java 边界）、`ResultCodeSegmentTest`、`scripts/customize/tests/extensions-pruning.test.mjs`（同步 `solid-ext-file-public` 路由围栏）。
3. **接缝三：双轨管理端视图与表单契约接缝（仅在 HTTP 层桩化）**
   - 自研管理端：复用 `DashboardAndOnline.spec.ts`、`extFileViews.spec.ts`、`extDocumentViews.spec.ts`、`extensionArchitecture.spec.ts`；
   - VBen 生态端：复用 `online.spec.ts`、`ext-file.spec.ts`、`ext-document.spec.ts`。

---

## 6. 明确非目标 (Out of Scope)

1. **不在本期新建 `ext-desktop` 与 `ext-workspace` 双官方扩展**：归属 `Spec 13B` 交付（本期仅在 `common` 与 `system-api` 及 4 项既有扩展预留并落地其消费的同事卡与全局检索 SPI）。
2. **不在本期创建 `ateng-solid-desktop` Tauri v2 + React 19 仓库**：归属 `Spec 13C` / `Spec 13D` 交付。
3. **不在本期修改外部上游底座仓库源码**：`B97`、`B98`、`C27` 均已闭环并无痕刷新至本地 `-SNAPSHOT`，本期直接消费；合入 `main` 前统一随底座递进正式版锁版。
4. **不在本期改动 `sys_login_log` 或 `sys_user` 内核表 DDL**，亦不放开 `ext-auth-social` 支持自定义 Scheme 回调，亦不在 `ext-notice` 注册底层 `RealtimeOfflineMessageProvider`。
5. **不在本期落地根仓跨进程黑盒 `e2e/` `--suite desktop` 与脚手架脱壳 `SCHEMA_VERSION = '1.5'`**（归属 `Spec 13E`；本期仅同步 `ext-file` 新增网关路由至既有 `extensions-manifest.mjs` 与裁剪单测防回归）。

---

## 7. 补充说明 (Further Notes)

- **已同步落盘的领域词汇表与 ADR**：本规格对应的新增术语与演进注记已同步写入后端 7 份模块 `CONTEXT.md`（`common`、`auth`、`system-api`、`ext-file`、`ext-document`、`ext-notice`、`ext-workflow`）以及 4 份后端 ADR（`ADR-0010`、`ADR-0011`、`ADR-0022`、`ADR-0025`）与后端 ADR 索引。
- **验证门禁纪律**：遵循工作区验证时机规定，日常增量开发仅跑受影响模块的最小验证，统一在推送前执行全量验证门禁（后端改动上游模块后注意 `-pl` 联动或先 `install`）。
- **下游拆单衔接**：本规格发布后即可通过 `/to-tickets` 拆分为带阻塞依赖边的垂直切片工单，按「内核与基础协议 ➔ `ext-file` 与网关/裁剪 ➔ `ext-document` ➔ `ext-notice`/`ext-task-center`/`ext-workflow`/`ext-sso-server` ➔ 双轨管理端 1:1 同步」顺位交付。
