# @ateng-solid/e2e · 全栈双驱动闭环验证工程

> 一句话定位：位于 `ateng-solid` 根工作区的跨端黑盒验收测试工程（遵循 [`ADR-0011`](../docs/adr/0011-workspace-dual-driven-e2e-testing.md)），作为纯外部消费方单引擎协同驱动浏览器 DOM（含双 PC 管理端、`390×844` 手机视口 `ateng-solid-mp` H5 与对外企业官网 `ateng-solid-portal-web` `28004` SSR）、`/admin/**`、`/app/**` 与 `/portal/**` 接口直调、本地回环离线协议替身及只读 DB/Redis 观测探针，验证后端单体/Cloud 微服务双态、自研/VBen 双管理端、移动端与企业门户消费闭环以及多租户开关双态 1:1 契约一致。

---

## 0. 对外契约与能力全景速查矩阵

| 能力域 / 分层 | 分层标签 (`--grep`) | 覆盖范围与核心校验点 | 关联模块 / 编排入口 | 锚定测试文件 (`*.spec.ts`) |
| :--- | :--- | :--- | :--- | :--- |
| 核心冒烟与纯内核门禁 | `@smoke` | 登录（`login-config` 白名单与 `ext=off` 插槽零注入）、工作台与动态路由/菜单树零三前缀及零空 `M` 目录、`enabledExtensions: []`、`e2e_` 组织/角色/用户/字典建删、个人中心明文（2 页签）与 PNG 头像、`@FieldEncrypt` 密文、登录异步审计与 Redis 会话/字典缓存驱逐 | `admin-actions.ts` · `api-client.ts` · `extension-off-rules.ts` | [`smoke.spec.ts`](./tests/e2e/smoke.spec.ts) |
| 组织、岗位与菜单图标 | `@org` | 部门树 CRUD、自环/下级迁入拦截 `100001`、`ancestors` 重挂更新、岗位 `@Idempotent` `40003`、双端双向菜单图标互认与零菜单 `/403` 安全退出 | `org-dept-post-actions.ts` · `org-rbac-actions.ts` | [`org-dept-post-menu.spec.ts`](./tests/e2e/org-dept-post-menu.spec.ts) |
| 角色防提权与 `@DataScope` | `@org` `@rbac` | 仅勾选叶子菜单、保留角色 `102004`/`super_admin` `102007`、`RbacPrivilegeGuard` `403` 拦截；5 级 `DataScopeType`（`1~5`）与多角色并集可见性及 `102001` 拦截 | `rbac-api-client.ts` · `org-rbac-rules.ts` | [`rbac-roles.spec.ts`](./tests/e2e/rbac-roles.spec.ts) · [`rbac-datascope.spec.ts`](./tests/e2e/rbac-datascope.spec.ts) |
| 用户脱敏加密与 Fesod 导入导出 | `@org` `@user` `@excel` | 列表 `@FieldSensitive` 脱敏 vs. 详情/编辑真明文（`ADR-0007`）、11 位手机号盲索引精确检索、`102002` 冲突；9 列模板下载、整批 0 入库回退、标红批注 `.xlsx` Redis TTL & `403`/`404` 归属隔离、并发导入与 `@ExcelSensitive` 导出 | `user-excel-api-client.ts` · `xlsx-codec.ts` · `zip-archive.ts` · `user-excel-rules.ts` | [`user-crypto-query.spec.ts`](./tests/e2e/user-crypto-query.spec.ts) · [`user-excel-import-export.spec.ts`](./tests/e2e/user-excel-import-export.spec.ts) |
| 认证安全与图形验证码 | `@auth` `@auth-security` `@captcha-on` | 图形验证码获取/刷新与 `101001`；防枚举 `101002`、停用 `101003`、账户防爆破锁定 `101004` 倒计时与切号解除、改密更新 `pwd_update_time` 与全端旧令牌 `401`、在线会话不透明句柄 `sessionId`、防自踢 `101007` 与强退写 `"-5"` | `auth-actions.ts` · `redis-probe.ts` | [`auth-captcha.spec.ts`](./tests/e2e/auth-captcha.spec.ts) · [`auth-security.spec.ts`](./tests/e2e/auth-security.spec.ts) |
| 静态枚举、字典与内置参数 | `@dict` `@config` | 7 组静态枚举鉴权与只读、动态字典互斥默认与 `102005` 删除拦截、Redis 缓存驱逐、内置参数 `sys.user.initPassword` `102007` 与强口令校验 | `dict-config-audit-api-client.ts` · `dict-config-audit-rules.ts` | [`enum-dict-config.spec.ts`](./tests/e2e/enum-dict-config.spec.ts) |
| 只读审计与 `@RateLimiter` | `@audit` `@ratelimit` | 操作/登录日志写接口 `405` 与零写按钮、异步落库真实操作人/`browser`/`os` 及 `[EXCLUDED]` 脱敏渲染；高频并发突发触发 `429` + `X-RateLimit-*`/`Retry-After` 与 `rate_limit:` 测后键清理 | `audit-readonly-actions.ts` · `dict-config-audit-rules.ts` | [`audit-ratelimit.spec.ts`](./tests/e2e/audit-ratelimit.spec.ts) |
| 多租户开关双态与观察态 | `@tenant` `@tenant-off` `@tenant-on` | 关闭态隐藏开关、阻断非 `"0"` 视角；开启态 `platform_only` `102006`、4 步原子初始化、配额 `102006`、套餐 `shrink-preview` 裁剪与缓存清理、跨租户观察态与 `sys.user.initPassword` `"0"` 兜底、过期/停用 `101005`/`401` 与超管 `100002` 复位、软删非级联归档边界 | `tenant-api-client.ts` · `tenant-actions.ts` | [`tenant-disabled.spec.ts`](./tests/e2e/tenant-disabled.spec.ts) · [`tenant-enabled.spec.ts`](./tests/e2e/tenant-enabled.spec.ts) |
| Cloud 微服务双态等效与零信任 | `@cloud` `@cloud-base` `@cloud-tenant` | 经 `cloud-gateway` `/admin/**` 匿名 `login-config` 与双管理端契约等效（`X-Trace-Id` 透传、CORS 去重、`enabledExtensions: []`、纯内核菜单树与列表脱敏）、绕过网关直击 `cloud-auth`/`cloud-system` 缺 `SA-SAME-TOKEN` 返 `403`、Dubbo 跨壳异步登录/个人中心操作审计落库；网关态 `allow-header: false` 防伪造、`101005` 强退与 `100002` 透传 | `cloud-probe-client.ts` · `cloud-parity-rules.ts` · `extension-off-rules.ts` | [`cloud-parity.spec.ts`](./tests/e2e/cloud-parity.spec.ts) · [`cloud-tenant-parity.spec.ts`](./tests/e2e/cloud-tenant-parity.spec.ts) |
| 可插拔扩展：`ext-file` 附件中心 | `@ext-file` `@ext-file-longtail` | 租户套餐门控与菜单显现、头像独立 `2MB` 守卫、`SERVER_PROXY`/`AUTO` 三态上传、8KB 魔数安全闸、公开/预签名外链、安全预览、批量删除、Cloud 网关穿透防护；队列取消/重试、切租户中止与 `110004`、PDF 原生预览与超 50 条批删防呆 | `ext-file-api-client.ts` · `ext-file-actions.ts` · `ext-file-rules.ts` | [`ext-file.spec.ts`](./tests/e2e/ext-file.spec.ts) · [`ext-file-longtail.spec.ts`](./tests/e2e/ext-file-longtail.spec.ts) |
| 可插拔扩展：`ext-notice` 通知与 SSE | `@ext-notice` `@notice-degraded` | 租户套餐门控、零菜单 `/403` 防绕过、正交体裁生命周期与 `bizUrl` 校验、全员零扇出及新用户过滤、个人隐藏不伪造已读、超管观察态锁定 `"0"`、`realtime=true` Header 鉴权 SSE 收信/强退断连与 `realtime=false` 降级同步 | `ext-notice-api-client.ts` · `ext-notice-actions.ts` · `ext-notice-rules.ts` | [`ext-notice.spec.ts`](./tests/e2e/ext-notice.spec.ts) · [`ext-notice-degraded.spec.ts`](./tests/e2e/ext-notice-degraded.spec.ts) |
| 可插拔扩展：`ext-openapi` 接口文档 | `@ext-openapi` | 单体 B1 态超管顶栏入口与 `/ext/openapi` 同源 Swagger UI iframe 实时携带 `satoken-admin` / 观察租户 `X-Tenant-Id`、关闭跟随开关退让 `401`、普通租户与零菜单 `/403` 守卫；Cloud 零网关聚合 `404`、直连内部壳独立分组（`01-auth` / `02-system`）与缺 `SA-SAME-TOKEN` `403` | `ext-openapi-actions.ts` · `ext-openapi-rules.ts` · `cloud-probe-client.ts` | [`ext-openapi.spec.ts`](./tests/e2e/ext-openapi.spec.ts) |
| 可插拔扩展：`ext-auth-otp` 验证码登录 | `@ext-auth-otp` | `ext=on` 双端 × 双态（单体 / Cloud）黑盒全生命周期（只读 Redis Hash 探针读码防后门、行内图形码消费刷新、`60s` 冷却与刷新续期 `112005`、免密免图形码登录与 `sys_login_log` 异步审计、防枚举静默冷却、单码 5 次冻结 `112004`、跨重发全局锁定 `101004` 且通道隔离不误锁账密、停用销毁 `101003` 与多租户隔离）及 `ext=off` 纯内核退让 | `ext-auth-otp-actions.ts` · `ext-auth-otp-rules.ts` · `ext-auth-otp-api-client.ts` | [`ext-auth-otp.spec.ts`](./tests/e2e/ext-auth-otp.spec.ts) |
| 可插拔扩展：`ext-job-local` 轻量定时任务 | `@ext-job-local` | `53000~53006` `platform_only=1` 种子、Cloud 零匿名 `401`/`SA-SAME-TOKEN` `403`、普通租户 `403` 隔离、超管观察态隐藏菜单且免疫 `X-Tenant-Id` 查全局、UI 新增 `solidDemoEchoHandler` 动态任务 + Cron 5 次预演、防伪造上下文触发 + DB 快照与详情 `<pre>` 校验、非生产 `simulateFailure` `FAILED` 堆栈、启停编辑删除与静态任务 `114006` 拦截 | `ext-job-local-api-client.ts` · `ext-job-local-actions.ts` · `ext-job-local-rules.ts` | [`ext-job-local.spec.ts`](./tests/e2e/ext-job-local.spec.ts) |
| 可插拔扩展：`ext-auth-social` 第三方社交登录 | `@ext-auth-social` | 本地零后门 RS256 OIDC + PKCE S256 Mock IdP 动态回调（`B50`）、Cloud 网关零匿名 `/bindings` `401` 与直击壳 `403`、过期令牌直访 `/auth/social/callback` 放行、`BIND_REQUIRED` 零 URL/`localStorage` 泄露 + 账密/OTP 绑定与 `ext_user_social` 19 列零 PII 落库、`LOGIN_READY` 直登 + `sys_login_log` 审计、跨账号抢绑 `113006` 与 `CANCELLED` 收口、超管观察态 `ownerTenantId=0` 锁定绑定与二次确认解绑、删用户级联重绑 | `oidc-mock-idp.ts` · `ext-auth-social-api-client.ts` · `ext-auth-social-actions.ts` · `ext-auth-social-rules.ts` | [`ext-auth-social.spec.ts`](./tests/e2e/ext-auth-social.spec.ts) |
| 可插拔扩展：`ext-auth-mfa` RFC 6238 多因素认证 | `@ext-auth-mfa` (`@ext-auth-mfa-core` · `@ext-auth-mfa-enforce`) | 纯 Node `node:crypto` RFC 6238 动态计算（零服务端测试后门）、Cloud 网关 `401`/直击壳 `403`、`ext=off` 纯内核无页签/无 `54000`/全接口拒止、个人中心两步绑码 + DB 密文/PBKDF2 慢哈希不变量、TOTP 登录与同 30s 步防重放 `115004`、恢复码核销与复花 `115005`、5 次错码自毁与 `mfa:<userId>` `101004` 锁、重生成/解绑保活、`54000` 自重置 `115011`/超管越权 `115012`/重置强退 `401` 与 `@OperateLog`、软删用户级联清理、`socialBindTicket` 叠 MFA 绑定落库，及 `ALL_USERS`（`E2E_PREAUTH_ADMIN_TOKEN` 跨切片注入）强制首绑防死锁 + `115009` 禁自助解绑 | `totp.ts` · `ext-auth-mfa-api-client.ts` · `ext-auth-mfa-actions.ts` · `ext-auth-mfa-rules.ts` | [`ext-auth-mfa.spec.ts`](./tests/e2e/ext-auth-mfa.spec.ts) |
| 可插拔扩展：`ext-open-platform` 开放平台与出站 Webhook | `@ext-open-platform` | 本地可控 Webhook Mock Receiver（`/__mock/{routes,requests,reset}`）零后门黑盒校验：Cloud 网关匿名 `/admin` `401` 与绕过网关缺 `SA-SAME-TOKEN` `403`（`/open/v1/ping` + 管理接口）、`ext=off` 纯内核无 `55000`/全接口拒止、四 Tab UI 建应用与一次性 `ak_`/`sk_` 展示闭窗清零、StrictEncrypt AES 密文与列表脱敏、`/open/v1/ping` Canonical HMAC-SHA256 签名直调及顺带 `satoken-admin` + 伪造 `X-Tenant-Id` 零身份泄漏、缺头 `116002`/未知 `AppKey` `116003` 零脏日志/Nonce 重放 `116008`、24h 宽限双密钥轮换与 UI 吊销、单应用动态限流 `429`、SSRF 内网 `116015` 与 `302` `REDIRECT_BLOCKED` 拦截、管理台测试推送（`isTest=1` 不计失败）与删用户 `afterCommit` 触发 `system.user.deleted` 标准签名投递、Mock 返回 `500` `PENDING_RETRY` -> `maxRetries=0` 落死信 `DEAD_LETTER` -> 不可变重放与连败 10 次触发 `CIRCUIT_OPEN`（`116017` 禁绕过直接启用、静默跳过计入 `skipped_count` 且零新增日志）-> 人工复位后恢复 | `webhook-mock-receiver.ts` · `ext-open-platform-api-client.ts` · `ext-open-platform-actions.ts` · `ext-open-platform-rules.ts` | [`ext-open-platform.spec.ts`](./tests/e2e/ext-open-platform.spec.ts) |
| 可插拔扩展：`ext-screen` 实时数据大屏 | `@ext-screen` `@screen-degraded` | Cloud 内部壳缺 `SA-SAME-TOKEN` `403`、套餐门控 `56000~56007` 与未授套餐 `403`、`ext=off` 纯内核无 `/ext/screen`/全接口拒止、自研设计器（零 WS/按需预览/草稿保存发布）vs VBen 无设计按钮只读治理、1920×1080 ECharts 渲染与 `rtkt_` WS 推流、浏览器导出脱敏 JSON 下载与跨租户导入、`scr_` 一次性口令分享 `/meta` 最小防泄露 + 5 错锁 `117014` + DB/Redis 零明文、下线 `4002` 与重发布恢复、撤销瞬断、`@screen-degraded` `117017` 静默轮询降级、跨标签页超管切换租户退回 `/ext/screen` | `ext-screen-api-client.ts` · `ext-screen-actions.ts` · `ext-screen-rules.ts` | [`ext-screen.spec.ts`](./tests/e2e/ext-screen.spec.ts) · [`ext-screen-degraded.spec.ts`](./tests/e2e/ext-screen-degraded.spec.ts) |
| 可插拔扩展：`ext-message` 多通道消息中心 | `@ext-message` | Cloud 内部壳缺 `SA-SAME-TOKEN` `403`、`ext=off` 纯内核无 `57000`/全接口拒止、自研与 VBen 双端渠道留空编辑与 `is_test=1` 连通性试发、模板未声明变量报错与 `<iframe sandbox="">` 后端权威预览、零 PII 内部选人混发、本地独立 Mock Receiver（`500 -> 200`）真投递失败密文挂起与不可变重发 CAS 闭环（`retry_resolved=1` + 成功清密文）及 `allow-platform-fallback` 平台共享兜底与短信归属锁定隔离（`118008`/`118017`/`118018`） | `message-webhook-mock-receiver.ts` · `ext-message-api-client.ts` · `ext-message-actions.ts` · `ext-message-rules.ts` | [`ext-message.spec.ts`](./tests/e2e/ext-message.spec.ts) |
| 可插拔扩展：`ext-task-center` 异步任务中心 | `@ext-task-center` | Cloud 内部壳缺 `SA-SAME-TOKEN` `403`、`ext=off` 纯内核无 `task-center-header-trigger`/全接口拒止与 `sys_user` 双模式开关隐藏、`58000~58002` 套餐门控、`sys_user_export` 异步导出抽屉追踪/产物下载/DB `v1:` 密文与 VO 零 `paramsJson` 泄漏、`>500` 行混合 `sys_user_import` 部分提交 `PARTIAL_SUCCESS` 与脱敏预览/`《纠错清单.xlsx》` 及写库禁重跑（`119008`）、只读不可变重跑（`rerun_from_task_id`）、IDOR 防枚举 `119001` 与 `/manage/**` 零下载重跑 + UI 带原因强制取消、超管切观察租户抽屉状态瞬清及 Redis 零明文 | `ext-task-center-api-client.ts` · `ext-task-center-actions.ts` · `ext-task-center-rules.ts` | [`ext-task-center.spec.ts`](./tests/e2e/ext-task-center.spec.ts) |
| 可插拔扩展：`ext-audit-diff` 数据变更审计 | `@ext-audit-diff` | Cloud 内部壳缺 `SA-SAME-TOKEN` `403`、套餐门控 `60000~60001` 与未授套餐 `403`、`ext=off` 纯内核无 `/ext/audit-diff` 与操作日志抽屉零请求/零面板、休眠扩展菜单零回流与上下文标签校验、用户建改删及脱敏/改密 `***[ENCRYPTED_CHANGED]`、敏感配置 `***[PROTECTED]`、个人中心跨壳 `ownerTenantId=0` 观察隔离、异常回滚零幻影落库探针、`'oper-log-detail'` 插槽与 `/ext/audit-diff` ⇄ `/system/oper-log` `?traceId=` 双向跳转、写请求 `405` 拒止 | `ext-audit-diff-api-client.ts` · `ext-audit-diff-actions.ts` · `ext-audit-diff-rules.ts` | [`ext-audit-diff.spec.ts`](./tests/e2e/ext-audit-diff.spec.ts) |
| 可插拔扩展：`ext-sso-server` 企业统一身份源 | `@ext-sso-server` | Cloud 内部壳缺 `SA-SAME-TOKEN` `403`、`ext=off` 双端下线与协议 7 端点拒止、零菜单+MFA 登录过 `/sso/consent` Scope 裁剪与 PKCE `S256`、`RS256` JWKS/`at_hash`/方案 A 严谨验证、Public 客户端刷新轮转、Discovery/JWKS 与动态白名单 CORS + Redis `solid:ext:sso-server:cors:origins`、客户端密钥宽限期双活与吊销、管理台三页签及个人中心「已授权应用」撤权、RP 登出（`logout-primary-session=false`）与 JWK 轮换及多租户隔离与 `/403`/Open Redirect 守卫 | `ext-sso-server-api-client.ts` · `ext-sso-server-actions.ts` · `ext-sso-server-rules.ts` | [`ext-sso-server.spec.ts`](./tests/e2e/ext-sso-server.spec.ts) |
| 可插拔扩展：`ext-workflow` 轻量审批工作流 | `@ext-workflow` | Cloud 内部壳缺 `SA-SAME-TOKEN` `403`、`ext=off` 双端路由 404 与 40 端点拒止、雪花 ID 全字符串精度、双态预设发布（自研设计器禁裸 SpEL / VBen JSON 导入与 SVG 预览）、双租户隔离、`DRAFT->BOUND` 附件跨实例防嫁接、条件+并行 Fork/Join + `workflow_amount_risk_tag` 服务节点 + 退回/转办/加签/抄送 + `HIDDEN` 读侧仲裁、`ext-notice` 铃铛深链、`FAIL_FAST` 空审批人与离职高亮/强改派/强终止、`120001~120025` 业务校验 | `ext-workflow-api-client.ts` · `ext-workflow-actions.ts` · `ext-workflow-rules.ts` | [`ext-workflow.spec.ts`](./tests/e2e/ext-workflow.spec.ts) |
| 可插拔扩展：`ext-pay` 统一商业支付中心 | `@ext-pay` | 离线零密钥双态双端全闭环：Cloud 内部壳缺 `SA-SAME-TOKEN` `403`、`ext=off` 双端 `/ext/pay` 404 与 `/admin/ext/pay/**` + `/public/ext/pay/notify/**` 拒止、套餐门控（`65000~65011`）、PKCS#1/PEM 强校验 `126005` 与双列写后只读及模式切换自动擦除、轮换与有单禁删 `126004`、停用阻新 `126003` 保在途回调及并发防超退 `126012` / `PARTIAL->FULL`、`MOCK` HMAC-SHA256 验签防重放/篡改/未知及停用租户 `REJECTED`、三源对账（`CSV`/`ZIP`/`GZIP` + `MOCK_GENERATE` `AUTO_FIXED`/`HANDLED` + 重跑 `is_latest=0`）、网关 `application/x-www-form-urlencoded` 与 `Wechatpay-*` 零篡改透传、双端 `<svg>` 二维码沙箱弹窗 | `ext-pay-api-client.ts` · `ext-pay-actions.ts` · `ext-pay-rules.ts` | [`ext-pay.spec.ts`](./tests/e2e/ext-pay.spec.ts) |
| 可插拔扩展：`ext-document` 文档中心 | `@ext-document` | 离线可控 Mock Gotenberg 双态双端闭环：Cloud 内部壳缺 `SA-SAME-TOKEN` `403`、`ext=off` 双端 `/ext/document` 404 与核心端点拒止、套餐门控（`63000~63012`）、平台共享模板只读 `124006` 与一键克隆、伪装 SVG `124011` 与个人印章隐私 `124010`、SSRF `124005` 与 `SpringEL` 物理锁死、Mock Gotenberg 一步转 PDF 与 `302`/超体积 `124017` 熔断、大 PDF 三模上传 + `[C24]` 栅格穿透 + 6 步治理 + 口令脱敏 + 独立去密（`124012`/`124014`/`124015`/`124022`）、批量上限 `124018` + 同步 ZIP + 跨人隔离 `124020` + 零凭据预览与 5m 短链、双端预览（自研 `/file-viewer/` 防 SPA 回退 / VBen 原生 Blob `<iframe>`） | `gotenberg-mock-server.ts` · `ext-document-api-client.ts` · `ext-document-actions.ts` · `ext-document-rules.ts` | [`ext-document.spec.ts`](./tests/e2e/ext-document.spec.ts) |
| 可插拔扩展：`ext-i18n` 动态多语言中心 | `@ext-i18n` | 离线零外网零密钥双态双端闭环：Cloud 内部壳缺 `SA-SAME-TOKEN` `403`、`ext=off` 登录前零 `/public/ext/i18n/**` 请求与 `/ext/i18n` 404 及全端点拒止、公开包严格 `UI` 白名单 + `[C23]` `Cache-Control: private, no-cache` / `Vary` / 强 `ETag` `304` + `64000` 跨套餐豁免与 `64002` `platform_only=1`、错误码动态翻译与自定义动态异常防覆盖、`[C22]` 路由本地化、字典零缓存污染、`afterCommit` 枚举刷新、租户覆盖与物理删无残重、`JSON/Excel` 原子回滚与 `feedbackToken` 防枚举 `403`、`ja-JP` 缺失补齐与零 `location.reload()` 热切语种（含 VBen 本地化） | `ext-i18n-api-client.ts` · `ext-i18n-actions.ts` · `ext-i18n-rules.ts` | [`ext-i18n.spec.ts`](./tests/e2e/ext-i18n.spec.ts) |
| 可插拔扩展：`ext-ai` AI 知识库与企业助手 | `@ext-ai` | 离线多协议 OpenAI/DashScope Mock 双态双端闭环：Cloud 内部壳缺 `SA-SAME-TOKEN` `403` 与网关 `401`、`ext=off` 五页 404 与核心/流式端点拒止、套餐门控 `62000~62503`、多模型加密托管与留空保留掩码 + SSRF `123004` + 平台只读 `123005` + 三类探活/维度失配 `123007` + `sys_oper_log` 排密、版本化提示词 `DRAFT`/`CANARY`/`PROD` 切流回滚/草稿物理删/克隆 `123009`、双模有界知识库（5 格式三模摄取、`123013`/`123014` 守卫、单切片重算、异构多库 + OpenAI/DashScope 重排、`index_version` 重建）、内置 `default` `123018`/禁绑私库 `123017`、命名 SSE 8 事件流/慢流取消归属 `123020`/重生成、双端五页 + 引文抽屉/刷新回放、双层配额 `0`/正上限 `123023` + 物理删恢复、脱敏审计与 `UserDeletedEvent` 级联清理 | `openai-mock-server.ts` · `ext-ai-api-client.ts` · `ext-ai-actions.ts` · `ext-ai-rules.ts` | [`ext-ai.spec.ts`](./tests/e2e/ext-ai.spec.ts) |
| 可插拔扩展：`ext-member` 会员底座与多端认证 | `@ext-member` | 离线微信协议替身 + `390×844` 手机视口 H5 全端协同双态闭环：`C26`/`B91` 匿名租户边界与防篡改、3 表只读核验、三租户套餐与 `127023`、双轨管理端 `66100`/`66200`（只写掩码、`token-invalid-once` 强刷重试、小程序码魔数与 `qrcode-error` `127016`、启停 `127002` 与强退）、2 Tab 纯会员壳、四态认证（Mock / 短信只读 Redis / 微信 `jscode2session`+`getuserphonenumber`+`127014`）、头像魔数、聚合态切店单活清态与停用租户 `101005` `BootFallbackView` | `wechat-mp-mock-server.ts` · `ext-member-api-client.ts` · `ext-member-actions.ts` · `ext-member-rules.ts` | [`ext-member.spec.ts`](./tests/e2e/ext-member.spec.ts) |
| 可插拔扩展：`ext-mall` 精简示范商城与聚合 `mp` | `@ext-mall`（聚合 `--suite mp`） | 双轨管理端 × `390×844` 手机视口 H5 全端协同双态闭环：Cloud 零信任与 9 表核验、双轨管理端 `67100~67500` 运营准备、游客 4 Tab 浏览（零 `v-html`）/登录回跳/购物车/密文收货地址、防跳价 `128023`/防重 `128024`/并发原子扣库、Mock 支付回调 `REQUIRES_NEW`、单切片 `25s` 惰性过期（`128025`）+ `5s` 后台扫表双通道回库、两类整单售后（`REFUND_ONLY` 回库 vs `RETURN_REFUND` 不自动回库、`128026` 拦确认收货）、IDOR 与 `128001` 降级 2 Tab | `ext-mall-api-client.ts` · `ext-mall-actions.ts` · `ext-mall-rules.ts` | [`ext-mall.spec.ts`](./tests/e2e/ext-mall.spec.ts) |
| 原生 App 会员与商城协议协同 | `@ext-member @app-member` / `@ext-mall @app-mall`（聚合 `--suite app`） | 零模拟器、零 `28002` H5 依赖双态闭环：4 表物理核验、`66200` 四渠道、`66300` 版本发布与三态检查、`STANDALONE` `127008`、微信 App `union_id` 归并、Apple RS256/解绑底线、`5s` 重认证窗口 `127027` + 尽力吊销降级；双管理端微信 `appPayAppId` 与自动置空、`availablePayChannels`、临时 RSA-2048 支付宝 `APP` 离线加签与 `time_expire` 格式、`MOCK H5 ➔ APP` 先查后关与 `127026` 在途阻断注销闭环 | `native-app-social-mock-server.ts` · `ext-member-api-client.ts` · `ext-mall-api-client.ts` · `ext-pay-actions.ts` | [`ext-member-app.spec.ts`](./tests/e2e/ext-member-app.spec.ts) · [`ext-mall-app.spec.ts`](./tests/e2e/ext-mall-app.spec.ts) |
| 可插拔扩展：`ext-desktop` 桌面发版与终端治理 | `@ext-desktop @desktop-core` | 零桌面 GUI WebDriver、零 `28003` Vite、零新增外置 Mock 双态双端闭环：Cloud 零信任与 3 表物理核验、双管理端 `/ext/desktop/{releases,devices}`（`68100`/`68200`）创建发版、灰度发布、平台包管理与强制更新检查（`/public/ext/desktop/updates/{target}/{arch}/{currentVersion}`）、终端注册/心跳/授信切换/强制擦除与 `/public/ext/desktop/devices/wipe-check` 吊销校验 | `ext-desktop-api-client.ts` · `ext-desktop-actions.ts` · `ext-desktop-rules.ts` | [`ext-desktop.spec.ts`](./tests/e2e/ext-desktop.spec.ts) |
| 可插拔扩展：`ext-workspace` 个人效率空间 | `@ext-workspace @desktop-core` | 零桌面 GUI WebDriver 双态协议闭环：Cloud 零信任与 2 表物理核验、云端快捷笔记 CRUD 与乐观锁并发冲突防覆写、标签与置顶检索、个人剪贴板/收藏分组、脱敏通讯录与部门可见性边界、基础聚合全局检索与跨用户/跨租户隔离 | `ext-workspace-api-client.ts` · `ext-workspace-rules.ts` | [`ext-workspace.spec.ts`](./tests/e2e/ext-workspace.spec.ts) |
| 桌面端内核会话与多扩展协同（聚合 `--suite desktop`） | `@desktop-core` · `@desktop-collab`（含 4 份双标签单扩展增量套件） | 双切片零 GUI 协议级闭环：切片 1（`@desktop-core`）贯通桌面多设备长会话、在线会话自管与 MFA 设备封存 + `ext-desktop` + `ext-workspace`；切片 2（`@desktop-collab`）贯通 6 源并发全局检索、任务通知桥接、Opt-in 自定义 Scheme（`solid-desktop,tauri`）SSO/PKCE 与 `B97`/`C27` 动态 CORS 白名单 + 末会话吊销保护，以及 `ext-file` 断点秒传与外链、`ext-document` 打印预设与防重审计、`ext-notice` 元组游标增量同步与专注免打扰、`ext-workflow` 快捷批审与常用审批语 4 份增量套件 | `desktop-core-api-client.ts` · `desktop-collab-api-client.ts` · `desktop-rules.ts` | [`desktop-core-session.spec.ts`](./tests/e2e/desktop-core-session.spec.ts) · [`desktop-collab.spec.ts`](./tests/e2e/desktop-collab.spec.ts) · [`ext-file-desktop.spec.ts`](./tests/e2e/ext-file-desktop.spec.ts) · [`ext-document-desktop.spec.ts`](./tests/e2e/ext-document-desktop.spec.ts) · [`ext-notice-desktop.spec.ts`](./tests/e2e/ext-notice-desktop.spec.ts) · [`ext-workflow-desktop.spec.ts`](./tests/e2e/ext-workflow-desktop.spec.ts) |
| 可插拔扩展：`ext-portal` 门户治理与公开契约 | `@ext-portal` | 零启动 `28004` 后端 + 双轨管理端 6 视图（`70000~70605`）全闭环：Cloud 网关 `/portal/**` `anonymous-only-paths` 与内部壳缺 `SA-SAME-TOKEN` `403`、12 表物理核验与套餐门控、多域名主域名原子切换、10 类首页区块与 6 类多语内容管理、禁裸 `.svg` 媒体与资料上传、`PT2S` 秒级定时发布与异步计数回写、10 分钟 `ptk_` 草稿预览，以及经 `RedisProbe` 读取 `pl_{tenantId}` 真验证码的五层留资防刷与线索加密/跟进 | `ext-portal-api-client.ts` · `ext-portal-actions.ts` · `ext-portal-rules.ts` | [`ext-portal.spec.ts`](./tests/e2e/ext-portal.spec.ts) |
| 企业门户真 SSR 与四扩展协同（聚合 `--suite portal`） | `@portal-core` · `@portal-collab` | 双切片实启 `ateng-solid-portal-web`（`28004`，默认 `preview + PORTAL_CACHE_TTL_MS=0`）全端闭环：切片 1（`@portal-core`）贯通裸 HTTP 真 SSR HTML/Meta/OG/转义 JSON-LD/`sitemap.xml`/`robots.txt`、双管理端发文秒级生效、`ptk_` 草稿预览防缓存、浏览器真验证码留资与下载，以及离线 `X-Forwarded-Host` 多租户域名隔离/停用拦截/未知域名中性 `404` 零反射；切片 2（`@portal-collab`）联开 `ext-notice`/`ext-message`/`ext-audit-diff`/`ext-i18n`（复用群机器人 Mock）验证全部 4 项零耦合 SPI 联动 | `ext-portal-api-client.ts` · `ext-portal-actions.ts` · `ext-portal-rules.ts` · `message-webhook-mock-receiver.ts` | [`portal-core.spec.ts`](./tests/e2e/portal-core.spec.ts) · [`portal-collab.spec.ts`](./tests/e2e/portal-collab.spec.ts) |
| 编排决策、配置与纯规则单测 | 离线 Vitest (`test:unit`) | 状态切换与切片编排（32 档）、环境变量/YAML 占位符装载与安全护栏、零异常监控器、DB 方言探测、OOXML/ZIP、RBAC/审计/Cloud 零信任、23 个扩展纯规则/RFC 6238/Mock IdP/Webhook Receiver/OIDC IdP/离线支付夹具/Mock Gotenberg/动态多语言/多协议 OpenAI Mock、离线微信、原生 App 聚合社交替身、桌面协议与门户 SSR/SEO 规则断言（34 文件） | `orchestration.ts` · `config.ts` · `guards.ts` · `totp.ts` · `ext-*-rules.ts` · `desktop-rules.ts` · `oidc-mock-idp.ts` · `webhook-mock-receiver.ts` · `message-webhook-mock-receiver.ts` · `gotenberg-mock-server.ts` · `openai-mock-server.ts` · `wechat-mp-mock-server.ts` · `native-app-social-mock-server.ts` | [`tests/unit/*.spec.ts`](./tests/unit/orchestration.spec.ts) |

---

## 1. 模块定位与依赖边界

- **黑盒与零侵入边界**：`e2e` 是独立于 `ateng-solid-server`、`ateng-solid-admin-web`、`ateng-solid-admin-web-vben`、`ateng-solid-mp` 与 `ateng-solid-portal-web` 的黑盒测试工程，**严禁向任何业务子仓引入共享前端或后端源码依赖**，亦不在被测服务端增设测试专用绕过后门；
- **运行栈与版本真源**：基于 Node.js 22+ 与 pnpm，精确依赖包版本（`@playwright/test`、`vitest`、`typescript`、`mysql2`、`pg`、`ioredis`、`js-yaml`）均以 [`package.json`](./package.json) 为唯一真源；
- **领域词汇表**：术语约定（双驱动闭环验证、双态等效对照、双轨管理端对齐验证、观测探针隔离、测试前缀隔离、全端协同验证、离线协议替身）详见 [`CONTEXT.md`](./CONTEXT.md)；
- **非强制门禁定位**：仅 [`typecheck`](./package.json)（`tsc --noEmit`）、离线单元测试（`test:unit`）与工作区脚本检查挂入根仓 CI；全矩阵 Playwright 结合测试作为按需验证与发布前基准门禁，通过 [`../scripts/solid.sh`](../scripts/solid.sh) `test` 子命令调度。

### 首次环境准备与浏览器依赖

```bash
# 1. 安装 e2e 工程依赖（须使用 pnpm 11+ / Node 22+）
pnpm --dir e2e install

# 2. 按需创建本地配置（不创建时自动读取 ateng-solid-bootstrap/src/main/resources/application-local.yml）
cp e2e/.env.example e2e/.env.local

# 3. 浏览器通道准备（Windows 默认复用本机 Chrome；Linux 或无 Chrome 环境请安装 Chromium）
pnpm --dir e2e exec playwright install chromium
```

---

## 2. 核心架构与执行编排流转

```mermaid
flowchart LR
    CLI["scripts/solid.sh test<br/>(--mode / --suite / --tenant / --captcha)"] --> PLAN["orchestration.ts<br/>状态切换决策 + 切片解析"]
    PLAN -->|按需启停并测后还原| SRV["后端双态<br/>monolith (28100)<br/>或 cloud (gateway 28100 / auth 28101 / system 28102)"]
    PLAN -->|按需启停并测后还原| WEB["双轨管理端<br/>admin-web (28000) & admin-web-vben (28001)"]
    PLAN -->|按需启停并测后还原| MP["ateng-solid-mp H5<br/>(28002, 390×844 手机视口)"]
    PLAN -->|按需启停并测后还原| PORTAL["ateng-solid-portal-web SSR<br/>(28004, preview + PORTAL_CACHE_TTL_MS=0)"]
    PLAN -->|本地回环按需拉起| MOCK["离线协议替身<br/>(OIDC / Webhook / Gotenberg / OpenAI / Wechat MP / Native App Social)"]
    PLAN --> PW["Playwright 双 Project 引擎<br/>(createMpPage + createPortalPage + RuntimeInvariantTracker + LIFO Cleanup)"]
    PW -->|浏览器 DOM / Vite Proxy| WEB
    PW -->|手机视口触控协同| MP
    PW -->|真 SSR / X-Forwarded-Host 离线多租户| PORTAL
    PW -->|APIRequestContext 直调与零信任探针| SRV
    SRV -.->|"非 prod api-base-url 回调"| MOCK
    PW -->|只读观测探针| DB["db-probe.ts (MySQL / PG)"]
    PW -->|会话与限流观测| REDIS["redis-probe.ts (ioredis)"]
```

### 工程目录职责映射

| 目录 / 文件 | 核心职责 | 关键约束 |
| :--- | :--- | :--- |
| [`src/core/`](./src/core/config.ts) | 配置动态装载、安全护栏、零异常追踪器、编排规划器、OOXML/ZIP 编解码与分域纯断言规则 | 零网络/浏览器副作用，全量纳入 Vitest 离线单元测试 |
| [`src/probes/`](./src/probes/db-probe.ts) | `db-probe.ts`（按 `SOLID_DB_URL` 自动识别 MySQL/PostgreSQL）与 `redis-probe.ts`（`SCAN` 观测 + `rate_limit:` 受限清理） | DB 探针严格只读；Redis 清理强制校验包含 `rate_limit:` 命名空间 |
| [`src/clients/`](./src/clients/api-client.ts) | 强类型 `/admin/**` 客户端群与 Cloud 内部壳直击零信任探针 | 统一校验 `Result<T>` 信封，写删接口内建 `e2e_` 前缀与超管保护校验 |
| [`src/pages/`](./src/pages/admin-actions.ts) | 双端界面动作适配器（Element Plus 与 Antdv-Next / VxeGrid 选择器与防重等待收口） | 不跨业务仓抽取源码，双前端并行复用统一动作接口 |
| [`src/fixtures/test-fixtures.ts`](./src/fixtures/test-fixtures.ts) | 自动注入 `e2eConfig`、`targetVariant`、`invariants`、`db`、`redis`、`api`、`registerCleanup`、`createMpPage`（`390×844` 手机视口触控上下文）与 `createPortalPage`（向 `127.0.0.1:28004` 注入可选 `X-Forwarded-Host` 的离线多租户门户上下文）夹具 | 每条用例结束自动执行 LIFO 逆序清理并断言零 `pageerror`/`console.error`/`5xx` |
| [`tests/unit/`](./tests/unit/orchestration.spec.ts) | 34 个离线单测套件 | 免 DB/Redis/浏览器毫秒级执行 |
| [`tests/e2e/`](./tests/e2e/smoke.spec.ts) | 50 个端到端黑盒套件，支持 `--project=admin-web` 与 `--project=admin-web-vben` 双 Project 运行（移动端协同用例内按需派生 `createMpPage`，门户端 `--suite portal` 用例内按需派生 `createPortalPage` 实连 `28004`，`--suite ext-portal` 零依赖 `28004`，原生 App 与桌面端协议套件零依赖 `28002`/`28003` 与 OS GUI WebDriver） | 串行 `workers: 1`，严禁动用默认平台超管执行破坏性用例 |

---

## 3. 分域验证能力闭环

### 3.1 双态矩阵编排与环境动态装载

1. **专属配置**（[`config.ts`](./src/core/config.ts) · [`.env.example`](./.env.example)）：

```dotenv
# 优先级：进程环境变量 > e2e/.env.local > bootstrap application-local.yml
E2E_WEB_TARGET=all
E2E_SERVER_MODE=monolith
E2E_API_BASE_URL=http://127.0.0.1:28100
E2E_CLOUD_AUTH_URL=http://127.0.0.1:28101
E2E_CLOUD_SYSTEM_URL=http://127.0.0.1:28102
E2E_ALLOW_REMOTE=false
```

2. **真实编排调用**（[`../scripts/solid.sh`](../scripts/solid.sh) 与 [`orchestration.ts`](./src/core/orchestration.ts)）：

```bash
# 1. 仅跑 e2e 类型检查与离线单元测试
pnpm --dir e2e run typecheck && pnpm --dir e2e run test:unit

# 2. 直连已运行服务快速执行冒烟
bash scripts/solid.sh test all --smoke

# 3. 单体全矩阵（双端 × 多租户关闭/开启 × 验证码关闭/开启，测后自动还原现场）
bash scripts/solid.sh test all --mode monolith --suite all --captcha matrix --tenant matrix --with-unit

# 4. Cloud 微服务双态等效与多租户双态对照
bash scripts/solid.sh test all --mode cloud --suite cloud --captcha false --tenant matrix
```

3. **分层切片路由表（`--suite` 全量 32 档）**：

| `--suite` 值 | 对应标签过滤 (`grep` / `grepInvert`) | 默认开关约定 | 备注与约束 |
| :--- | :--- | :--- | :--- |
| `all`（默认） | 按多租户开关与模式排除 `@ext-file`、`@ext-notice`、`@notice-degraded`、`@ext-openapi`、`@ext-auth-otp`、`@ext-job-local`、`@ext-auth-social`、`@ext-auth-mfa`、`@ext-open-platform`、`@ext-screen`、`@screen-degraded`、`@ext-message`、`@ext-task-center`、`@ext-audit-diff`、`@ext-sso-server`、`@ext-workflow`、`@ext-pay`、`@ext-document`、`@ext-i18n`、`@ext-ai`、`@ext-member`、`@ext-mall`、`@app-member`、`@app-mall`、`@ext-desktop`、`@ext-workspace`、`@desktop-core`、`@desktop-collab`、`@ext-portal`、`@portal-core`、`@portal-collab`（单体排除 `@cloud`；`captcha=true` 仅跑 `@captcha-on`） | 守卫纯内核 `ext=off` 基线；支持 `--tenant matrix` / `--captcha matrix` | 不跑扩展模块用例，确保纯内核验收不受扩展菜单/路由干扰 |
| `smoke` | `--grep @smoke`（等价 `--smoke`） | 要求 `captcha=false` | 快速核验双端登录、纯内核路由菜单与 `e2e_` 基础 CRUD |
| `tenant` | `@tenant-off` / `@tenant-on` | 要求 `captcha=false`；支持 `--tenant matrix` | 全生命周期验证多租户关闭/开启双态 |
| `auth` | `@captcha-on` / `@auth-security` | 支持 `--captcha matrix`（先开后关） | 覆盖图形验证码开启态与防枚举/锁定/改密强退安全态 |
| `cloud` | `@cloud-base`（`tenant=false`） / `@cloud`（`tenant=true`） | 仅允许 `--mode cloud` 且 `captcha=false` | 检验网关等效、零信任 `403`、Dubbo 审计与网关态多租户透传 |
| `ext-file` | `--grep @ext-file` | 自动默认 `tenant=true`、`captcha=false`、`SOLID_EXT_FILE_ENABLED=true` | 同时覆盖 `ext-file.spec.ts` 与 `ext-file-longtail.spec.ts`，支持 `--mode monolith \| cloud` |
| `ext-notice` | `--grep @ext-notice` | 自动默认 `tenant=true`、`captcha=false`、`SOLID_EXT_NOTICE_ENABLED=true`、`SOLID_EXT_NOTICE_REALTIME_ENABLED=true` | 若需实跑 `realtime=false` 降级专项 `@notice-degraded`，见 3.6 节专项命令 |
| `ext-openapi` | `--grep @ext-openapi` | 自动默认 `tenant=true`、`captcha=false`、`SOLID_EXT_OPENAPI_ENABLED=true` | 同时验证单体 B1 同源内嵌与 Cloud 零网关聚合边界 |
| `ext-auth-otp` | `--grep @ext-auth-otp` | 强制 `tenant=true`、`captcha=true`，自动注入 `SOLID_EXT_AUTH_OTP_*`、`mock` 短信 / `email.dev-log-only=true`、防枚举与测试防爆破阈值 | 拒绝组合 `--captcha false`；支持 `--mode monolith \| cloud` 双端黑盒全生命周期验收 |
| `ext-job-local` | `--grep @ext-job-local` | 自动默认 `tenant=true`、`captcha=false`、`SOLID_EXT_JOB_LOCAL_ENABLED=true`、`SOLID_EXT_JOB_LOCAL_DEMO_HANDLER_ENABLED=true` | 拒绝组合 `--captcha true`；支持 `--mode monolith \| cloud` 双端平台专属全生命周期验收 |
| `ext-auth-social` | `--grep @ext-auth-social` | 自动默认 `tenant=true`、`captcha=false`、启用 `ext-auth-social` + `ext-auth-otp` 模拟通道并自动托管本地 RS256 OIDC Mock IdP（[`oidc-mock-idp.ts`](./src/mocks/oidc-mock-idp.ts)） | 拒绝组合 `--captcha true`；支持 `--mode monolith \| cloud` 双端黑盒全生命周期验收，测后自动停机清理 |
| `ext-auth-mfa` | 先 `--grep @ext-auth-mfa-core`，再 `--grep @ext-auth-mfa-enforce` | 切片 1 默认 `tenant=true`、`captcha=false`、`SOLID_EXT_AUTH_MFA_ENABLED=true`、`OPTIONAL` 并启 Mock OIDC IdP；切换切片 2 前由 `mint-admin-token` 签发 `E2E_PREAUTH_ADMIN_TOKEN` 后重启切至 `ALL_USERS`，测后注销令牌并还原 | 拒绝组合 `--captcha true`；支持 `--mode monolith \| cloud` 双端 RFC 6238 零后门黑盒验收 |
| `ext-open-platform` | `--grep @ext-open-platform` | 默认 `tenant=true`、`captcha=false`、`SOLID_EXT_OPEN_PLATFORM_ENABLED=true`，自动在 `127.0.0.1` 拉起 [`webhook-mock-receiver.ts`](./src/mocks/webhook-mock-receiver.ts) 注入 `E2E_WEBHOOK_MOCK_URL`，并向后端注入 `http-allowed-hosts=127.0.0.1` / `private-address-allowed-hosts=127.0.0.1` | 拒绝组合 `--captcha true`；支持 `--mode monolith \| cloud` 双端开放平台入站与出站 Webhook 黑盒闭环验收 |
| `ext-screen` | `--grep @ext-screen` | 默认 `tenant=true`、`captcha=false`、`SOLID_EXT_SCREEN_ENABLED=true`、`SOLID_EXT_SCREEN_REALTIME_ENABLED=true`、`SOLID_EXT_SCREEN_DEMO_METRICS_ENABLED=true`（与 `ext-notice` 取并集按需激活共享 `ateng.boot.realtime.enabled`） | 拒绝组合 `--captcha true`；支持 `--mode monolith \| cloud` 双端双态闭环验收；降级专项 `@screen-degraded` 见 3.6 节 |
| `ext-message` | `--grep @ext-message` | 默认 `tenant=true`、`captcha=false`、`SOLID_EXT_MESSAGE_ENABLED=true`，自动拉起群机器人 Mock Receiver（[`message-webhook-mock-receiver.ts`](./src/mocks/message-webhook-mock-receiver.ts)） | 拒绝组合 `--captcha true`；支持 `--mode monolith \| cloud` 双端双态闭环验收 |
| `ext-task-center` | `--grep @ext-task-center` | 默认 `tenant=true`、`captcha=false`、`SOLID_EXT_TASK_CENTER_ENABLED=true`、`SOLID_EXT_TASK_CENTER_UPLOAD_MODE=AUTO` | 拒绝组合 `--captcha true`；零外部 Mock 进程，支持 `--mode monolith \| cloud` 双端双态闭环验收 |
| `ext-audit-diff` | `--grep @ext-audit-diff` | 默认 `tenant=true`、`captcha=false`、`SOLID_EXT_AUDIT_DIFF_ENABLED=true`、`SOLID_EXT_AUDIT_DIFF_RETENTION_DAYS=180` | 拒绝组合 `--captcha true`；零外部 Mock 进程，支持 `--mode monolith \| cloud` 双端双态闭环验收 |
| `ext-sso-server` | `--grep @ext-sso-server` | 默认 `tenant=true`、`captcha=false`、`SOLID_EXT_SSO_SERVER_ENABLED=true`、`SOLID_EXT_SSO_SERVER_ALLOW_INSECURE_HTTP=true` 并按需激活 `auth-mfa`（`OPTIONAL`）；**保持默认 Fail-Closed 自定义 Scheme 基线**（不注入 `SOLID_EXT_SSO_SERVER_ALLOWED_CUSTOM_SCHEMES`） | 拒绝组合 `--captcha true`；环回回调在浏览器路由无害截获，支持 `--mode monolith \| cloud` 双端双态闭环验收 |
| `ext-workflow` | `--grep @ext-workflow` | 默认 `tenant=true`、`captcha=false`、`SOLID_EXT_WORKFLOW_ENABLED=true`、`SOLID_EXT_WORKFLOW_UPLOAD_MODE=AUTO`、`SOLID_EXT_WORKFLOW_NOTICE_ENABLED=true` 并联动开启 `ext-notice` | 拒绝组合 `--captcha true`；零外部 Mock 进程，支持 `--mode monolith \| cloud` 双端双态闭环验收 |
| `ext-pay` | `--grep @ext-pay` | 默认 `tenant=true`、`captcha=false`、`SOLID_EXT_PAY_ENABLED=true`、`SOLID_EXT_PAY_ALLOW_MOCK_IN_PROD=false`、`SOLID_EXT_PAY_PUBLIC_NOTIFY_BASE_URL=http://127.0.0.1:28100` | 拒绝组合 `--captcha true`；离线零真实密钥，支持 `--mode monolith \| cloud` 双端双态黑盒闭环验收 |
| `ext-document` | `--grep @ext-document` | 默认 `tenant=true`、`captcha=false`、`SOLID_EXT_DOCUMENT_ENABLED=true`、`SOLID_DOCUMENT_GOTENBERG_ENABLED=true`，自动拉起 [`gotenberg-mock-server.ts`](./src/mocks/gotenberg-mock-server.ts) 并注入 `E2E_GOTENBERG_MOCK_URL` | 拒绝组合 `--captcha true`；零公网与零真实 Gotenberg 容器，支持 `--mode monolith \| cloud` 双端双态闭环验收 |
| `ext-i18n` | `--grep @ext-i18n` | 默认 `tenant=true`、`captcha=false`、`SOLID_EXT_I18N_ENABLED=true`、`SOLID_EXT_I18N_DEFAULT_LOCALE=zh-CN` | 拒绝组合 `--captcha true`；零外部 Mock 进程与零公网依赖，支持 `--mode monolith \| cloud` 双端双态闭环验收 |
| `ext-ai` | `--grep @ext-ai` | 默认 `tenant=true`、`captcha=false`、`SOLID_EXT_AI_ENABLED=true`、`ALLOWED_INTERNAL_HOSTS=127.0.0.1,localhost`，自动拉起 [`openai-mock-server.ts`](./src/mocks/openai-mock-server.ts) 并注入 `E2E_OPENAI_MOCK_URL` | 拒绝组合 `--captcha true`；零公网与零真实 API 密钥依赖，支持 `--mode monolith \| cloud` 双端双态闭环验收 |
| `ext-member` | `--grep @ext-member` | 默认 `tenant=true`、`captcha=false`，按需拉起 `ateng-solid-mp` H5（`28002`）与 [`wechat-mp-mock-server.ts`](./src/mocks/wechat-mp-mock-server.ts) 并注入 `E2E_WECHAT_MP_MOCK_URL` 与 `SOLID_EXT_MEMBER_*`（Cloud 同注双壳） | 拒绝组合 `--captcha true`；支持 `--mode monolith \| cloud` 双端双态手机视口全端协同验收 |
| `ext-mall` | `--grep @ext-mall` | 默认 `tenant=true`、`captcha=false`，按需拉起 `ateng-solid-mp` H5（`28002`），联开 `member + mall + pay`（`mock-login` / `mock-pay` / `order-expire-seconds-override=25` / `scheduler.fixed-delay-ms=5000`） | 拒绝组合 `--captcha true`；支持 `--mode monolith \| cloud` 双端双态手机视口交易售后与 `25s` 关单闭环验收 |
| `mp` | 聚合双步：先 `@ext-member`，再切换参数跑 `@ext-mall` | 同上两切片按需独立重启后端并共享 `ateng-solid-mp` H5（`28002`），测后统一还原服务状态 | 拒绝组合 `--captcha true`；一次命令完成移动端 C 端全链路双态协同回归 |
| `app` | 聚合双步：先 `@app-member`，再切换参数跑 `@app-mall` | 默认 `tenant=true`、`captcha=false`；仅启停聚合离线社交协议替身 [`native-app-social-mock-server.ts`](./src/mocks/native-app-social-mock-server.ts) 并注入 `E2E_NATIVE_APP_SOCIAL_MOCK_URL`（**不拉起 `28002` H5 与 `wechat-mp-mock-server.ts`**）；`@app-member` 注入 `5s` 重认证窗口，`@app-mall` 联开 `member + mall + pay` | 拒绝组合 `--captcha true`；零模拟器完成原生 App 后端增量双态协同回归 |
| `ext-desktop` | `--grep @ext-desktop` | 默认 `tenant=true`、`captcha=false`、`SOLID_EXT_DESKTOP_ENABLED=true`（零 OS GUI WebDriver、零 `28003`、零新增外部 Mock） | 拒绝组合 `--captcha true`；支持 `--mode monolith \| cloud` 双管理端 `/ext/desktop/{releases,devices}` 与发版/擦除闭环验收 |
| `ext-workspace` | `--grep @ext-workspace` | 默认 `tenant=true`、`captcha=false`、`SOLID_EXT_WORKSPACE_ENABLED=true`（零 OS GUI WebDriver、零 `28003`、零新增外部 Mock） | 拒绝组合 `--captcha true`；支持 `--mode monolith \| cloud` 个人效率空间、脱敏通讯录与聚合检索协议闭环验收 |
| `desktop` | 聚合双步：切片 1 `@desktop-core`，切换参数跑切片 2 `@desktop-collab` | 默认 `tenant=true`、`captcha=false`；零 OS GUI WebDriver（不引入 `tauri-driver`/`@wdio/tauri-service`）、零 `28003` Vite、零新增外置 Mock；切片 1 启 `ext-desktop + ext-workspace + ext-auth-mfa (OPTIONAL)`；切片 2 关 `ext-desktop`/`ext-auth-mfa`，联开 `ext-workspace + ext-file + ext-document (gotenberg=false) + ext-notice (realtime=true) + ext-task-center + ext-workflow (notice=true) + ext-sso-server` 并注入 `SOLID_EXT_SSO_SERVER_ALLOWED_CUSTOM_SCHEMES=solid-desktop,tauri` 与 `SOLID_CORS_ALLOWED_CUSTOM_SCHEMES=solid-desktop,tauri` | 拒绝组合 `--captcha true`；一次命令完成桌面端内核会话、发版/工作空间及 6 扩展 + 自定义 Scheme SSO/CORS 协同双态回归 |
| `ext-portal` | `--grep @ext-portal` | 默认 `tenant=true`、`captcha=false`、`SOLID_EXT_PORTAL_ENABLED=true`、开启非 `prod` 测试域名与 `PT2S` 定时发布/计数刷盘覆写；**不启动 `28004` 门户 SSR 进程** | 拒绝组合 `--captcha true`；支持 `--mode monolith \| cloud` 双管理端 6 视图治理、公开 `/portal/**` 契约与五层防刷留资闭环验收 |
| `portal` | 聚合双步：切片 1 `@portal-core`，切换参数跑切片 2 `@portal-collab` | 默认 `tenant=true`、`captcha=false`；按需调用 `ensure_test_portal_web_running()` 实启 `ateng-solid-portal-web`（`28004`，默认 `E2E_PORTAL_RUN_MODE=preview` 预构建启动 + `PORTAL_CACHE_TTL_MS=0` 零延时验证）；切片 1 启 `ext-portal`（含 `PT2S` 调度与本地测试域名）；切片 2 联开 `ext-portal + ext-notice + ext-message + ext-audit-diff + ext-i18n` 并自动拉起 [`message-webhook-mock-receiver.ts`](./src/mocks/message-webhook-mock-receiver.ts) | 拒绝组合 `--captcha true`；零外部 DNS 与零改 `/etc/hosts`，一次命令完成真 SSR 首屏 HTML/SEO、双管理端发文秒级可见、离线 `X-Forwarded-Host` 多租户与四扩展 SPI 联动双态回归 |

4. **边界与防御**：
   - `orchestration.ts` 对 `monolith` 全量默认排除 `@cloud`（`grepInvert` 追加 `@cloud`），防止误连接未启动的 `28101`/`28102` 内部端口；`--suite cloud` 与 `--mode monolith` 显式组合时脚本前置拒绝；
   - `solid.sh` 在 `cloud` 启动/重启后轮询网关 `/admin/auth/captcha` 最长 `25s`，防止 Nacos/LoadBalancer 实例订阅冷启动窗口触发瞬态 `503`；测后由 `EXIT`/`INT`/`TERM` trap 停止临时拉起的前后端或还原初始模式与开关状态。

### 3.2 核心冒烟、组织 RBAC 与 Fesod 导入导出闭环

1. **专属配置**：依赖后端单测/联调种子菜单与字典，批量业务用例在 `SOLID_AUTH_CAPTCHA_ENABLED=false` 下执行（对应 `--captcha false`）。
2. **真实断言切片**（[`smoke.spec.ts`](./tests/e2e/smoke.spec.ts) · [`user-excel-import-export.spec.ts`](./tests/e2e/user-excel-import-export.spec.ts)）：
   - `ext=off` 纯内核零回归门禁：登录前置校验 `GET /admin/auth/login-config` 仅返回 4 项最小能力字段（`enabledGrantTypes: ["password"]`、`loginExtensions: []`）且与 `/admin/auth/captcha` 一致，免验证码态浏览器零冗余 `/captcha` 请求；拒绝 `POST /admin/ext/auth-otp/send`（匿名 `401/404`、已登录 `404`；Cloud 网关非白名单子路径 `/admin/ext/auth-otp/status` 拦截 `401`）与 `sms`/`email` 授权请求（`100001`）；拒绝 `POST /admin/ext/auth-social/{authorize,callback}`、`GET`/`DELETE /admin/ext/auth-social/bindings`（匿名 `401/404`、已登录 `404`；Cloud 网关匿名 `/bindings` 拦截 `401`）与 `social` 授权请求（`100001`）；拒绝 `/admin/ext/job-local/{page,cluster-status,handlers,logs/page}`（已登录 `404`；Cloud 网关匿名 `401`）并校验 `/ext/job-local` 路由落入 404 页；拒绝 `/open/v1/ping`（匿名 `404`/`401`/`116001`）与 `/admin/ext/open-platform/{apps/page,webhooks/page,scopes,event-types,call-logs/page,webhook-logs/page}`（已登录 `404`/`116001`；Cloud 网关匿名 `401`）；拒绝 `/public/ext/screen/shares/*/meta`（匿名 `404`/`401`/`117001`）与 `/admin/ext/screen/{page,metrics,templates/default,ws-ticket}`（已登录 `404`/`117001`；Cloud 网关匿名 `401`）并校验 `/ext/screen` 路由落入 404 页；拒绝 `/admin/ext/task-center/{my/tasks/{recent,page},my/handlers,manage/tasks/page}` 与 `POST /admin/ext/task-center/my/{tasks,upload/init}`（已登录 `404`；Cloud 网关匿名 `401`）并校验顶栏零 `task-center-header-trigger` 与用户管理页零 `user-import-mode-switch`/`user-export-async-*` 注入；拒绝 `/admin/ext/audit-diff/{page,biz-types,by-trace,1}`（已登录 `404`；Cloud 网关匿名 `401`）并校验 `/ext/audit-diff` 路由落入 404 页及 `/system/oper-log` 详情抽屉零 `/admin/ext/audit-diff` 请求与零 `audit-diff-oper-log-panel` 面板；拒绝 `/admin/ext/workflow/**` 与 `/public/ext/pay/notify/**` / `/admin/ext/pay/**`（已登录 `404`；Cloud 网关匿名 `401`）并校验 `/ext/workflow/*` 与 `/ext/pay` 路由落入 404 页；拒绝 `/public/ext/i18n/{languages,bundle}` 与 `/admin/ext/i18n/**`（匿名 `401/403/404`、已登录 `404`）并校验登录/工作台零 `extension-slot-login-header-right` / `i18n-locale-switcher` 挂载、零 `/public/ext/i18n/**` 请求及 `/ext/i18n` 路由 404 页；拒绝 `/admin/ext/ai/{models/page,prompts/page,kbs/page,assistants/page,sessions/page,quotas/policies,audit/logs/page}` 与 `POST /admin/ext/ai/chat/stream`（已登录 `404`、Cloud 网关匿名 `401`）并校验 `/ext/ai/{chat,kb,assistant,model,quota}` 全部落入 404 页；拒绝 `/app/auth/{boot-config,tenants,mock/login,wx-app/login,apple/login,app-version/check}`、`/app/member/{profile,identities,account/delete}`、`/admin/ext/member/{users,clients,versions}/page`、`/app/mall/{public/home,cart,orders/page}` 与 `/admin/ext/mall/{banners/page,categories/tree,products/page,orders/page,after-sales/page}`（单体校验未挂载拒止，Cloud 网关受保护路径匿名直返 `401`）并校验双管理端直访 `/ext/member/{users,clients,versions}` 与 `/ext/mall/{banners,categories,products,orders,after-sales}` 全部落入 404 页；拒绝 `/public/ext/desktop/updates/**`、`/public/ext/desktop/devices/wipe-check`、`/public/ext/file/share/**`、`/admin/ext/desktop/**`、`/admin/ext/workspace/**`、`/admin/ext/notice/inbox/sync` 与 `/admin/ext/workflow/phrases`（`ext=off` 拒止，Cloud 网关受保护路径匿名 `401`）并校验双管理端直访 `/ext/desktop/{releases,devices}` 落入 404 页；拒绝 `/portal/{bootstrap,home,entries,captcha,leads}` 与 `/admin/ext/portal/{site,domains,blocks/page,entries/page,downloads/page,leads/page}`（`ext=off` 拒止，Cloud 网关受保护 `/admin/ext/portal/**` 匿名 `401`）并校验双管理端直访 `/ext/portal/{site,blocks,content,docs,downloads,leads}` 全部落入 404 页；登录后核验 `AdminProfileVO.enabledExtensions: []`、`/admin/auth/routes` 与系统/角色授权菜单树零 `/ext`、`ext`、`ext:` 三前缀及零空 `M` 目录；登录页 `login-tab` / `login-extra`、顶栏 `header-right`、双端真实侧栏与个人中心 2 页签零扩展注入残留；
   - 组织与 RBAC：[`org-dept-post-menu.spec.ts`](./tests/e2e/org-dept-post-menu.spec.ts) 验证部门 `ancestors` 随父节点迁移重算与岗位 `@Idempotent` `40003`；[`rbac-roles.spec.ts`](./tests/e2e/rbac-roles.spec.ts) 与 [`rbac-datascope.spec.ts`](./tests/e2e/rbac-datascope.spec.ts) 核验 `102004`/`102007`/`403` 及 `DataScopeType` `1~5` 与多角色权限并集；
   - 用户与 Excel：[`user-crypto-query.spec.ts`](./tests/e2e/user-crypto-query.spec.ts) 校验数据库盲索引与 `@FieldEncrypt` 密文（非明文存储）、列表 `****` 脱敏及编辑真明文；[`user-excel-import-export.spec.ts`](./tests/e2e/user-excel-import-export.spec.ts) 通过 [`xlsx-codec.ts`](./src/core/xlsx-codec.ts) 生成合法与错误 `.xlsx`，核验整批原子回退、批注工作簿标红与 `feedbackToken` 跨人越权 `403`/过期 `404`。
3. **边界与防御**：
   - 批量导出通过 `response.headers()['content-disposition']` 与二进制工作簿解包验证，绝不落盘被 JSON 异常信封污染的伪 `.xlsx` 文件；
   - 双端共享动作层显式规避 VxeGrid 固定列隐藏克隆按钮（`:visible` 定位）与 Element Plus 折叠查询表单（自动点“展开”）。

### 3.3 认证安全、动态字典与只读审计/限流闭环

1. **专属配置**：图形验证码专项 [`auth-captcha.spec.ts`](./tests/e2e/auth-captcha.spec.ts) 要求 `SOLID_AUTH_CAPTCHA_ENABLED=true`（`--suite auth --captcha matrix` 自动先开后关切配）；限流用例使用全局键前缀 `SOLID_REDIS_KEY_PREFIX`（默认 `solid:`）。
2. **真实断言切片**（[`auth-security.spec.ts`](./tests/e2e/auth-security.spec.ts) · [`enum-dict-config.spec.ts`](./tests/e2e/enum-dict-config.spec.ts) · [`audit-ratelimit.spec.ts`](./tests/e2e/audit-ratelimit.spec.ts)）：
   - 认证与会话：验证 `101001` 验证码错误自动刷新、`101002` 防枚举一致文案、`101003` 停用拦截、`e2e_lock_` 独立测试号 `101004` 锁定与切号解除、改密刷新 `pwd_update_time` 并全端注销、在线会话不透明 `sessionId` 防自踢 `101007` 及强退写 `"-5"`；
   - 审计与限流：验证审计接口写请求 `405` 与双端零写按钮、异步轮询 `sys_login_log` / `sys_oper_log` 核验真实操作人/`browser`/`os` 及敏感 `[EXCLUDED]` 脱敏；并发突发调 `/admin/auth/captcha` 触发 HTTP/信封 `429` 与 `X-RateLimit-*`/`Retry-After` 响应头。
3. **边界与防御**：
   - 使用独立 `playwrightRequest.newContext()` 隔离 `satoken-admin` CookieJar，确保匿名/`401`/`101002` 对照不被浏览器或主上下文 Cookie 污染；
   - 限流测后调用 `redis.deleteRateLimitKeys(...)` 仅精准扫描并清除匹配 `*rate_limit:*` 的桶键并立刻复测配额恢复，杜绝污染后续测试。

### 3.4 多租户双态开关、观察态兜底与软删归档边界

1. **专属配置**：通过 `SOLID_TENANT_ENABLED=false|true`（联动 `ateng.boot.mybatis-plus.tenant.enabled`）控制双态，对应 `--suite tenant --tenant matrix`。
2. **真实断言切片**（[`tenant-disabled.spec.ts`](./tests/e2e/tenant-disabled.spec.ts) · [`tenant-enabled.spec.ts`](./tests/e2e/tenant-enabled.spec.ts)）：
   - 关闭态：验证登录页隐藏租户编码输入、顶栏零切换器/观察条、侧栏不渲染租户/套餐菜单，且后端拦截非 `"0"` 租户头；
   - 开启态：验证套餐禁勾 `platform_only` 菜单（`102006`）、4 步原子初始化、`account_count` 超限（`102006`）、套餐 `shrink-preview` 二次确认裁剪 `sys_role_menu` 与权限缓存、观察态读取 `sys.user.initPassword` 平台 `"0"` 兜底、租户过期/停用触发 `101005`/`401` 强退与超管 `100002` 无登出自动复位 `"0"`。
3. **边界与防御**：
   - 所有过期时间计算基于 `api.getServerClockMs()` 解析服务端 HTTP `Date` 响应头，避免测试主机与远端 DB/服务时钟偏移导致误判；
   - 租户删除后断言 `sys_tenant.deleted <> 0`，且按 [`contracts.md`](../docs/agents/contracts.md) 保留归属 `sys_dept`/`sys_role` 不做级联软删。

### 3.5 Cloud 微服务三壳双态等效、零信任与 Dubbo 跨壳审计闭环

1. **专属配置**（[`ateng-solid-server/ateng-solid-cloud/`](../ateng-solid-server/ateng-solid-cloud/README.md)）：
   - 需要本地 Nacos 可达并已构建 `ateng-solid-cloud-{system,auth,gateway}` Fat JAR；网关暴露 `28100`，认证壳 `28101`，系统壳 `28102`（Dubbo Triple `30102`）。
2. **真实调用与断言切片**（[`cloud-parity.spec.ts`](./tests/e2e/cloud-parity.spec.ts) · [`cloud-tenant-parity.spec.ts`](./tests/e2e/cloud-tenant-parity.spec.ts) · [`cloud-parity-rules.ts`](./src/core/cloud-parity-rules.ts)）：

```bash
# 运行 Cloud 网关等效、SA-SAME-TOKEN 零信任、Dubbo 异步审计与多租户双态对照
bash scripts/solid.sh test all --mode cloud --suite cloud --captcha false --tenant matrix
```

   - **经网关双端等效**：`admin-web` & `admin-web-vben` 经网关 `/admin/**` 登录、加载动态路由、枚举、核心四模块 UI 与用户脱敏/明文，显式携带白名单 `Origin` 核验 `DedupeResponseHeader` 单值 `Access-Control-Allow-Origin` 去重、响应头 `X-Trace-Id` 严格单值（零逗号拼接，对应 `ateng-cloud#212`）且与信封 `traceId` 一致，匿名访问受保护接口在网关即拦截 `401`；
   - **绕过网关零信任 `403`**：独立上下文直击内部 `cloud-auth`（`/admin/auth/{login-config,captcha,info,login}`）与 `cloud-system`（`/admin/system/enums/commonStatus`、`/admin/system/user/page`、`/storage/local/download`），即使携带合法 `satoken-admin` 但缺 `SA-SAME-TOKEN` 仍被 `B27 SameTokenGlobalFilter` 拦截返回可控 JSON `code=403`（零堆栈泄露）；
   - **Dubbo 跨壳异步审计**：经网关触发 `101002` 失败登录与正常登录（`cloud-auth` ➔ `CloudDomainEventPublisher` ➔ Dubbo Triple `RemoteAuditLogDubboFacade` ➔ `cloud-system`）、以及个人中心修改（`PUT /admin/auth/profile` ➔ `SolidOperateLogStorageProvider` ➔ Dubbo ➔ `cloud-system`）和系统参数敏感更新，轮询 `sys_login_log` / `sys_oper_log` 验证真实操作人、浏览器/OS 与 `[EXCLUDED]` 脱敏，并在只读页面核验一致；
   - **网关态多租户透传**：验证 `allow-header: false` 下普通租户伪造 `X-Tenant-Id: 0` 被锁定原租户且访平台接口被拒 `403`、停用租户触发 `101005`/`401` 强退且 Redis 令牌覆写 `"-5"` 或清除、超管切入不可用租户透传命中 `100002` 且不断线。
3. **边界与防御**：
   - 若直接调用 Playwright 跑 `@cloud` 而内部壳未就绪，[`assertCloudInternalShellsReady`](./src/clients/cloud-probe-client.ts) 先行探测 `/actuator/health/readiness` 并立即报错提示标准启动命令，避免误报晦涩连接异常。

### 3.6 可插拔扩展二十三域、移动端、桌面端与企业门户全端协同验收闭环 (`ext-file` ~ `ext-portal` / `mp` / `app` / `desktop` / `portal`)

1. **专属配置**（通过 `scripts/solid.sh` 自动切配并测后还原，或通过环境变量注入）：
   - 当执行 `--suite ext-file`、`--suite ext-notice`、`--suite ext-openapi` 或 `--suite ext-job-local` 时，[`../scripts/solid.sh`](../scripts/solid.sh) 默认切为 `SOLID_TENANT_ENABLED=true`、`SOLID_AUTH_CAPTCHA_ENABLED=false`，并自动开启对应扩展开关（`SOLID_EXT_FILE_ENABLED` / `SOLID_EXT_NOTICE_ENABLED` + `SOLID_EXT_NOTICE_REALTIME_ENABLED` / `SOLID_EXT_OPENAPI_ENABLED` / `SOLID_EXT_JOB_LOCAL_ENABLED` + `SOLID_EXT_JOB_LOCAL_DEMO_HANDLER_ENABLED`），测后自动恢复初始状态；
   - 当执行 `--suite ext-auth-otp` 时，[`../scripts/solid.sh`](../scripts/solid.sh) 强制开启 `SOLID_TENANT_ENABLED=true` 与 `SOLID_AUTH_CAPTCHA_ENABLED=true`（若显式传入 `--captcha false` 将直接拒绝），自动注入 `SOLID_EXT_AUTH_OTP_*`、非生产短信 `mock` 渠道与 `email.dev-log-only=true`、防枚举静默开关及高限流测试阈值（含 `max-retry-count=6` 使单码 5 次冻结 `112004` 先于全局锁定 `101004` 显现），测后自动还原；
   - 当执行 `--suite ext-auth-social` 时，[`../scripts/solid.sh`](../scripts/solid.sh) 默认切为 `SOLID_TENANT_ENABLED=true`、`SOLID_AUTH_CAPTCHA_ENABLED=false`，在 `127.0.0.1` 随机空闲端口自动拉起本地 RS256 OIDC + PKCE `S256` Mock IdP 进程（[`src/mocks/oidc-mock-idp.ts`](./src/mocks/oidc-mock-idp.ts)），将动态 `issuer-uri` 与 `allowed-redirect-origins` 自动注入后端启动参数并同步激活 `ext-auth-otp` 模拟通道（以验首登 OTP 绑定路径），测后自动停机清理并恢复服务状态（零被测后端测试后门）；
   - 当执行 `--suite ext-auth-mfa` 时，[`../scripts/solid.sh`](../scripts/solid.sh) 采用两段串联无后门编排：切片 1（`@ext-auth-mfa-core`）启用 `auth-mfa`（`OPTIONAL`）、`auth-social` 并拉起本地 Mock OIDC IdP 贯通全生命周期；切换切片 2（`@ext-auth-mfa-enforce`）前自动签发临时 `E2E_PREAUTH_ADMIN_TOKEN` 并以 `ALL_USERS` 重启后端，验证强制首绑防死锁与恢复码确认且全程零污染内建 `admin`，测后自动注销令牌、停机清理 Mock IdP 并还原服务状态；
   - 当执行 `--suite ext-open-platform` 时，[`../scripts/solid.sh`](../scripts/solid.sh) 默认切为 `SOLID_TENANT_ENABLED=true`、`SOLID_AUTH_CAPTCHA_ENABLED=false`、`SOLID_EXT_OPEN_PLATFORM_ENABLED=true`，自动在 `127.0.0.1` 随机空闲端口拉起本地可控 Webhook Mock Receiver（[`src/mocks/webhook-mock-receiver.ts`](./src/mocks/webhook-mock-receiver.ts)）注入 `E2E_WEBHOOK_MOCK_URL`，同时向后端自动注入 `ateng.boot.webhook.security.http-allowed-hosts=127.0.0.1` 与 `ateng.boot.webhook.security.private-address-allowed-hosts=127.0.0.1`（保留对非放行内网如 `192.168.x.x`/`169.254.169.254` 及 `302` 重定向的拦截），测后自动停机清理并还原服务状态；
   - 当执行 `--suite ext-screen` 时，[`../scripts/solid.sh`](../scripts/solid.sh) 默认切为 `SOLID_TENANT_ENABLED=true`、`SOLID_AUTH_CAPTCHA_ENABLED=false`、`SOLID_EXT_SCREEN_ENABLED=true`、`SOLID_EXT_SCREEN_REALTIME_ENABLED=true`、`SOLID_EXT_SCREEN_DEMO_METRICS_ENABLED=true`（并与 `ext-notice` 实时开关取逻辑或控制共享 `ateng.boot.realtime.enabled`），测后自动还原服务状态。
   - 当执行 `--suite ext-message` 时，[`../scripts/solid.sh`](../scripts/solid.sh) 默认切为 `SOLID_TENANT_ENABLED=true`、`SOLID_AUTH_CAPTCHA_ENABLED=false`、`SOLID_EXT_MESSAGE_ENABLED=true`，在 `127.0.0.1` 随机空闲端口自动拉起独立的群机器人 Webhook Mock Receiver（[`src/mocks/message-webhook-mock-receiver.ts`](./src/mocks/message-webhook-mock-receiver.ts)）注入 `E2E_MESSAGE_WEBHOOK_MOCK_URL`，同时向后端自动注入 `ateng.solid.ext.message.allow-platform-fallback=true`、`ateng.solid.ext.message.allow-private-webhook-in-non-prod=true` 及 `ateng.boot.{sms,mail}.sandbox.{enabled,log-only}=true`，测后自动停机清理并还原服务状态。
   - 当执行 `--suite ext-task-center` 时，[`../scripts/solid.sh`](../scripts/solid.sh) 默认切为 `SOLID_TENANT_ENABLED=true`、`SOLID_AUTH_CAPTCHA_ENABLED=false`、`SOLID_EXT_TASK_CENTER_ENABLED=true` 与 `SOLID_EXT_TASK_CENTER_UPLOAD_MODE=${SOLID_EXT_TASK_CENTER_UPLOAD_MODE:-AUTO}`（无额外外部 Mock 进程依赖），测后自动还原服务状态。
   - 当执行 `--suite ext-audit-diff` 时，[`../scripts/solid.sh`](../scripts/solid.sh) 默认切为 `SOLID_TENANT_ENABLED=true`、`SOLID_AUTH_CAPTCHA_ENABLED=false`、`SOLID_EXT_AUDIT_DIFF_ENABLED=true` 与 `SOLID_EXT_AUDIT_DIFF_RETENTION_DAYS=${SOLID_EXT_AUDIT_DIFF_RETENTION_DAYS:-180}`（无额外外部 Mock 进程依赖），测后自动还原服务状态。
   - 当执行 `--suite ext-sso-server` 时，[`../scripts/solid.sh`](../scripts/solid.sh) 默认切为 `SOLID_TENANT_ENABLED=true`、`SOLID_AUTH_CAPTCHA_ENABLED=false`、`SOLID_EXT_SSO_SERVER_ENABLED=true`、`SOLID_EXT_SSO_SERVER_ALLOW_INSECURE_HTTP=true` 并联动开启 `SOLID_EXT_AUTH_MFA_ENABLED=true`（`OPTIONAL`），环回回调由 Playwright 浏览器路由无害截获，测后自动还原服务状态。
   - 当执行 `--suite ext-workflow` 时，[`../scripts/solid.sh`](../scripts/solid.sh) 默认切为 `SOLID_TENANT_ENABLED=true`、`SOLID_AUTH_CAPTCHA_ENABLED=false`、`SOLID_EXT_WORKFLOW_ENABLED=true`、`SOLID_EXT_WORKFLOW_UPLOAD_MODE=${SOLID_EXT_WORKFLOW_UPLOAD_MODE:-AUTO}`、`SOLID_EXT_WORKFLOW_NOTICE_ENABLED=${SOLID_EXT_WORKFLOW_NOTICE_ENABLED:-true}` 并联动开启 `SOLID_EXT_NOTICE_ENABLED=true`（以验证站内铃铛审批深链），测后自动还原服务状态。
   - 当执行 `--suite ext-pay` 时，[`../scripts/solid.sh`](../scripts/solid.sh) 默认切为 `SOLID_TENANT_ENABLED=true`、`SOLID_AUTH_CAPTCHA_ENABLED=false`、`SOLID_EXT_PAY_ENABLED=true`、`SOLID_EXT_PAY_ALLOW_MOCK_IN_PROD=false` 与 `SOLID_EXT_PAY_PUBLIC_NOTIFY_BASE_URL=http://127.0.0.1:${SOLID_GATEWAY_PORT:-28100}`（离线零真实密钥、零公网访问），测后自动还原服务状态。
   - 当执行 `--suite ext-document` 时，[`../scripts/solid.sh`](../scripts/solid.sh) 默认切为 `SOLID_TENANT_ENABLED=true`、`SOLID_AUTH_CAPTCHA_ENABLED=false`、`SOLID_EXT_DOCUMENT_ENABLED=true`、`SOLID_EXT_DOCUMENT_UPLOAD_MODE=${SOLID_EXT_DOCUMENT_UPLOAD_MODE:-AUTO}`、`SOLID_DOCUMENT_GOTENBERG_ENABLED=true`，自动在 `127.0.0.1` 随机空闲端口拉起 [`src/mocks/gotenberg-mock-server.ts`](./src/mocks/gotenberg-mock-server.ts) 注入 `E2E_GOTENBERG_MOCK_URL` 与 `ateng.solid.ext.document.gotenberg.base-url`，测后自动停机清理并还原服务状态。
   - 当执行 `--suite ext-i18n` 时，[`../scripts/solid.sh`](../scripts/solid.sh) 默认切为 `SOLID_TENANT_ENABLED=true`、`SOLID_AUTH_CAPTCHA_ENABLED=false`、`SOLID_EXT_I18N_ENABLED=true` 与 `SOLID_EXT_I18N_DEFAULT_LOCALE=${SOLID_EXT_I18N_DEFAULT_LOCALE:-zh-CN}`（无需额外 Mock 进程），测后自动还原服务状态。
   - 当执行 `--suite ext-ai` 时，[`../scripts/solid.sh`](../scripts/solid.sh) 默认切为 `SOLID_TENANT_ENABLED=true`、`SOLID_AUTH_CAPTCHA_ENABLED=false`、`SOLID_EXT_AI_ENABLED=true`、`SOLID_EXT_AI_VECTOR_MODE=${SOLID_EXT_AI_VECTOR_MODE:-db}`、`SOLID_EXT_AI_UPLOAD_MODE=${SOLID_EXT_AI_UPLOAD_MODE:-AUTO}` 与 `SOLID_EXT_AI_ALLOWED_INTERNAL_HOSTS=${SOLID_EXT_AI_ALLOWED_INTERNAL_HOSTS:-127.0.0.1,localhost}`，自动在 `127.0.0.1` 随机空闲端口拉起 [`src/mocks/openai-mock-server.ts`](./src/mocks/openai-mock-server.ts) 注入 `E2E_OPENAI_MOCK_URL`，测后自动停机清理并还原服务状态。
   - 当执行 `--suite ext-member`、`--suite ext-mall` 或 `--suite mp` 时，[`../scripts/solid.sh`](../scripts/solid.sh) 按需调用 `ensure_test_mp_running` 启动 `ateng-solid-mp` H5（监听 `28002`）并在 `ext-member` 切片拉起离线微信协议替身（[`src/mocks/wechat-mp-mock-server.ts`](./src/mocks/wechat-mp-mock-server.ts)）注入 `E2E_WECHAT_MP_MOCK_URL` 与 `--ateng.boot.wechat.mp.api-base-url`；Cloud 态同步向 `cloud-auth` 与 `cloud-system` 注入完整 `SOLID_EXT_MEMBER_*` 参数；`ext-mall` 切片额外联开 `ext-pay`（`allow-mock-in-prod=false`）、`SOLID_EXT_MALL_MOCK_PAY_ENABLED=true`、`--ateng.solid.ext.mall.order-expire-seconds-override=25` 与 `--ateng.solid.ext.mall.scheduler.fixed-delay-ms=5000`（生产默认 `0` 并启动期物理熔断，DB 探针严守只读），测后统一停机清理并还原服务状态。
   - 当执行 `--suite ext-desktop`、`--suite ext-workspace` 或聚合 `--suite desktop` 时，[`../scripts/solid.sh`](../scripts/solid.sh) **不引入 OS GUI WebDriver（`tauri-driver` / `@wdio/tauri-service`）、不启动桌面 Vite `28003`、不新增外部 Mock 进程**，全程采用后端真实协议直调 + 双轨管理端 UI + 只读 DB/Redis 探针编排：`--suite desktop` 依次运行切片 1（`@desktop-core`，开启 `ext-desktop + ext-workspace + ext-auth-mfa (OPTIONAL)`）与切片 2（`@desktop-collab`，关闭 `ext-desktop`/`ext-auth-mfa` 并联开 `ext-workspace + ext-file + ext-document (gotenberg=false) + ext-notice (realtime=true) + ext-task-center + ext-workflow (notice=true) + ext-sso-server`，注入 `SOLID_EXT_SSO_SERVER_ALLOWED_CUSTOM_SCHEMES=solid-desktop,tauri` 与 `SOLID_CORS_ALLOWED_CUSTOM_SCHEMES=solid-desktop,tauri`），而独立 `--suite ext-sso-server` 继续守卫默认 Fail-Closed 自定义 Scheme 基线，测后自动还原全部服务状态。
   - 当执行 `--suite ext-portal` 或聚合 `--suite portal` 时，[`../scripts/solid.sh`](../scripts/solid.sh) 默认切为 `SOLID_TENANT_ENABLED=true`、`SOLID_AUTH_CAPTCHA_ENABLED=false`、`SOLID_EXT_PORTAL_ENABLED=true` 并向后端注入非 `prod` 本地测试域名（`allow-local-test-domains=true`）与 `PT2S` 秒级定时发布/计数刷盘覆写（不改写线上 60s 默认值）：其中 `--suite ext-portal` 专注后端与双轨管理端 6 视图，**零启动 `28004`**；`--suite portal` 按需调用 `ensure_test_portal_web_running()` 启动 `ateng-solid-portal-web`（`28004`，默认 `E2E_PORTAL_RUN_MODE=preview` 执行生产 SSR 构建启动并注入 `PORTAL_CACHE_TTL_MS=0` 消除缓存窗口，支持显式切 `dev`），切片 1 跑 `@portal-core`，切片 2 联开 `ext-portal + ext-notice + ext-message + ext-audit-diff + ext-i18n` 并拉起 [`message-webhook-mock-receiver.ts`](./src/mocks/message-webhook-mock-receiver.ts) 跑 `@portal-collab`，测后自动停机清理并还原全部服务状态。
2. **真实调用与断言切片**：

```bash
# 1. ext-file 附件中心（含长尾队列取消/重试、切租户中止、PDF 预览与超 50 条批删防呆）
bash scripts/solid.sh test all --suite ext-file
bash scripts/solid.sh test all --mode cloud --suite ext-file

# 2. ext-notice 通知公告与实时 SSE 通道
bash scripts/solid.sh test all --suite ext-notice
bash scripts/solid.sh test all --mode cloud --suite ext-notice

# 3. ext-notice realtime=false 降级轮询与 SSE Fail-Closed 专项（@notice-degraded）
SOLID_EXT_NOTICE_ENABLED=true SOLID_EXT_NOTICE_REALTIME_ENABLED=false \
  bash scripts/solid.sh test all --tenant true --captcha false \
  --server-args "--ateng.solid.ext.notice.enabled=true --ateng.solid.ext.notice.realtime-enabled=false --ateng.boot.realtime.enabled=false" \
  -- --grep @notice-degraded

# 4. ext-openapi 接口文档（单体 B1 同源内嵌 + Cloud 零网关聚合边界）
bash scripts/solid.sh test all --suite ext-openapi
bash scripts/solid.sh test all --mode cloud --suite ext-openapi

# 5. ext-auth-otp 双通道验证码登录（单体 + Cloud 网关全生命周期，零后门只读 Redis 探针）
bash scripts/solid.sh test all --suite ext-auth-otp
bash scripts/solid.sh test all --mode cloud --suite ext-auth-otp

# 6. ext-job-local 平台轻量定时任务（单体 + Cloud 网关全生命周期、防伪造上下文与 DB 快照对齐）
bash scripts/solid.sh test all --suite ext-job-local
bash scripts/solid.sh test all --mode cloud --suite ext-job-local

# 7. ext-auth-social 第三方社交登录（本地 RS256 OIDC Mock IdP 动态回调、双端双态零后门闭环）
bash scripts/solid.sh test all --suite ext-auth-social
bash scripts/solid.sh test all --mode cloud --suite ext-auth-social

# 8. ext-auth-mfa RFC 6238 多因素认证与恢复码（零服务端测试后门、双端双态 + ALL_USERS 强制首绑双切片闭环）
bash scripts/solid.sh test all --suite ext-auth-mfa
bash scripts/solid.sh test all --mode cloud --suite ext-auth-mfa

# 9. ext-open-platform 开放平台与出站 Webhook（本地可控 Webhook Mock Receiver、双端双态全生命周期黑盒闭环）
bash scripts/solid.sh test all --suite ext-open-platform
bash scripts/solid.sh test all --mode cloud --suite ext-open-platform

# 10. ext-screen 实时数据大屏与受控匿名投屏（单体 + Cloud 双端双态全生命周期黑盒闭环）
bash scripts/solid.sh test all --suite ext-screen
bash scripts/solid.sh test all --mode cloud --suite ext-screen

# 11. ext-screen realtime=false 降级轮询专项（@screen-degraded）
SOLID_EXT_SCREEN_ENABLED=true SOLID_EXT_SCREEN_REALTIME_ENABLED=false SOLID_EXT_SCREEN_DEMO_METRICS_ENABLED=true \
  bash scripts/solid.sh test all --tenant true --captcha false \
  --server-args "--ateng.solid.ext.screen.enabled=true --ateng.solid.ext.screen.realtime-enabled=false --ateng.solid.ext.screen.demo-metrics-enabled=true --ateng.boot.realtime.enabled=false" \
  -- --grep @screen-degraded

# 12. ext-message 多通道消息中心（独立 Mock Receiver + 沙箱短信邮件 + 双端双态全闭环）
bash scripts/solid.sh test all --suite ext-message
bash scripts/solid.sh test all --mode cloud --suite ext-message

# 13. ext-task-center 异步任务中心（双端双态全生命周期黑盒闭环，无需 Mock 进程）
bash scripts/solid.sh test all --suite ext-task-center
bash scripts/solid.sh test all --mode cloud --suite ext-task-center

# 14. ext-audit-diff 数据变更审计（双端双态全生命周期黑盒闭环，无需 Mock 进程）
bash scripts/solid.sh test all --suite ext-audit-diff
bash scripts/solid.sh test all --mode cloud --suite ext-audit-diff

# 15. ext-sso-server 企业统一身份源（双端双态 14 场景 + Cloud 零信任闭环）
bash scripts/solid.sh test all --suite ext-sso-server
bash scripts/solid.sh test all --mode cloud --suite ext-sso-server

# 16. ext-workflow 轻量审批工作流（双端双态 7 场景 + Cloud 零信任与 ext-notice 铃铛深链闭环）
bash scripts/solid.sh test all --suite ext-workflow
bash scripts/solid.sh test all --mode cloud --suite ext-workflow

# 17. ext-pay 统一商业支付中心（离线零密钥五场景 + 三源对账 + 网关透传 + 双端 SVG 沙箱闭环）
bash scripts/solid.sh test all --suite ext-pay
bash scripts/solid.sh test all --mode cloud --suite ext-pay

# 18. ext-document 文档中心（离线可控 Mock Gotenberg + 印章隐私 + 6 步治理 + 双端预览闭环）
bash scripts/solid.sh test all --suite ext-document
bash scripts/solid.sh test all --mode cloud --suite ext-document

# 19. ext-i18n 动态多语言中心（离线零外网双态双端闭环：ETag 304 + 跨端热切 + 原子导入导出 + Cloud 零空哨兵）
bash scripts/solid.sh test all --suite ext-i18n
bash scripts/solid.sh test all --mode cloud --suite ext-i18n

# 20. ext-ai AI 知识库与企业助手（离线多协议 OpenAI/DashScope Mock + 双模 RAG + 命名 SSE + 配额审计闭环）
bash scripts/solid.sh test all --suite ext-ai
bash scripts/solid.sh test all --mode cloud --suite ext-ai

# 21. ext-member 会员底座与多端认证（离线微信协议替身 + 390×844 手机视口全端协同闭环）
bash scripts/solid.sh test all --suite ext-member
bash scripts/solid.sh test all --mode cloud --suite ext-member

# 22. ext-mall 精简示范商城（双轨管理端 × H5 交易/25s 超时关单/整单售后闭环）
bash scripts/solid.sh test all --suite ext-mall
bash scripts/solid.sh test all --mode cloud --suite ext-mall

# 23. mp 移动端全链路聚合双步验收（依次跑 ext-member 与 ext-mall 双态闭环）
bash scripts/solid.sh test all --suite mp
bash scripts/solid.sh test all --mode cloud --suite mp

# 24. app 原生 App 协议全链路聚合双步验收（零模拟器、零 28002 H5 依赖，依次跑 @app-member 与 @app-mall）
bash scripts/solid.sh test all --suite app
bash scripts/solid.sh test all --mode cloud --suite app

# 25. ext-desktop 桌面发版与终端治理双端双态验收
bash scripts/solid.sh test all --suite ext-desktop
bash scripts/solid.sh test all --mode cloud --suite ext-desktop

# 26. ext-workspace 个人效率空间与聚合检索协议双态验收
bash scripts/solid.sh test all --suite ext-workspace
bash scripts/solid.sh test all --mode cloud --suite ext-workspace

# 27. desktop 桌面端全链路聚合双步验收（零 GUI WebDriver、零 28003、依次跑 @desktop-core 与 @desktop-collab）
bash scripts/solid.sh test all --suite desktop
bash scripts/solid.sh test all --mode cloud --suite desktop

# 28. ext-portal 门户扩展治理面与公开契约验收（零启动 28004）
bash scripts/solid.sh test all --suite ext-portal
bash scripts/solid.sh test all --mode cloud --suite ext-portal

# 29. portal 企业门户全链路双切片聚合验收（默认 preview 实启 28004，依次跑 @portal-core 与 @portal-collab）
bash scripts/solid.sh test all --suite portal
bash scripts/solid.sh test all --mode cloud --suite portal
```

   - **`ext-file`**：校验未购套餐菜单隐藏与 `403` 拦截、个人中心头像 `<=2MB` 图片防线 `100004`、`SERVER_PROXY`/`AUTO` 上传、8KB 魔数安全闸、公开/预签名外链与 XSS 转义预览，以及 [`ext-file-longtail.spec.ts`](./tests/e2e/ext-file-longtail.spec.ts) 中的实时取消 `abort`/重试、上传中途切租户中止与 `uploadToken` 篡改 `110004`、PDF `iframe` 预览及选中超 50 条禁止发起 `DELETE`；
   - **`ext-notice`**：校验正交体裁（`ANNOUNCEMENT`/`MESSAGE`）、定时发布/退回草稿/不可逆 `REVOKED`、`bizUrl` 防外链 `111005`、全员零扇出及新用户过滤入职前公告、个人隐藏不伪造已读、超管跨租户观察态锁定 `"0"` 且 SSE 不断连，以及 `@notice-degraded` 降级态下直连 `/admin/ext/notice/stream` 被 `111009`/`403`/`404` 拒绝而页面交互零异常；
   - **`ext-openapi`**：在单体模式下校验超管顶栏入口与 `/ext/openapi` 同源 `iframe` 随登录态及观察租户切换实时携带 `satoken-admin` 和 `X-Tenant-Id` 调通 `/admin/auth/info`、关闭“跟随当前登录态”开关后退让返回 `401`、普通租户管理员与零菜单账号跳转 `/403`；在 Cloud 模式下校验双端 `enabledExtensions` 不含 `"openapi"`、网关访问文档路径稳定返 `404`，而直连 `cloud-auth` (`28101`) / `cloud-system` (`28102`) 各自仅暴露所属分组且 `/admin/**` 保持缺 `SA-SAME-TOKEN` `403` 零信任保护；
   - **`ext-auth-otp`**：在单体与 Cloud 模式下校验登录前 `login-config` 暴露 `auth-otp`（`smsEnabled` / `emailEnabled`）、跨 `login-tab` 保留 `tenantCode` 与多租户同号物理隔离、行内图形码消费刷新、只读 Redis Hash 探针读码、60s 冷却与页面刷新 `112005` 倒计时续期、免密免图形码登录与 `sys_login_log` 异步审计写回、防枚举静默冷却、单码 5 次试错冻结 `112004` 与跨重发全局锁定 `101004` 通道隔离不误锁账密及停用账号立刻销毁码返 `101003`；
   - **`ext-job-local`**：在单体与 Cloud 模式下校验 `53000~53006` `platform_only=1` 种子与套餐防挂载 `102006`、Cloud 网关零匿名 `401` 与内部壳缺 `SA-SAME-TOKEN` `403`、普通租户菜单隐身与接口 `403` 拦截、超管跨租户观察态隐藏 `53000` 且携 `X-Tenant-Id` 仍查平台全局台账/日志、UI 新增 `solidDemoEchoHandler` 动态任务 + Cron 预设触发后端 5 次递增预演、注入伪造 `tenantId`/`userId`/`traceId` 手动触发后核验详情 `<pre>` 纯文本及 DB `ext_job`/`ext_job_log` 快照对齐、非生产 `simulateFailure` `FAILED` 异常堆栈详情弹窗、动态任务启停编辑软删及内置静态任务 `extJobLocalLogCleanupJob` 删除防护（`114006`）；
   - **`ext-auth-social`**：依托本地 Node RS256 OIDC + PKCE `S256` Mock IdP（[`oidc-mock-idp.ts`](./src/mocks/oidc-mock-idp.ts)）在单体与 Cloud 模式下黑盒校验 6 大场景——过期残余本地令牌直访 `/auth/social/callback` 守卫放行、`BIND_REQUIRED` 零 URL/`localStorage` 泄露并分别完成账密与短信 OTP 首登绑定且 `ext_user_social` 严守 19 列最小化零 PII 落库、`LOGIN_READY` 直登 + `sys_login_log` 异步审计与 Mock IdP Discovery/JWKS/PKCE/`B50` 动态回调计数核验、跨账号抢绑 `113006` 与 `CANCELLED` 取消授权收口、超管跨租户观察态锁定归属租户 `0` 绑定与二次确认解绑（`sys_oper_log`）、以及软删用户触发 `UserDeletedEvent` 级联软删后同外部身份重新绑定；
   - **`ext-auth-mfa`**：内置纯 Node RFC 6238 TOTP 计算引擎（[`totp.ts`](./src/utils/totp.ts)，零服务端测试后门）在单体与 Cloud 三壳双态、自研与 VBen 双端贯通校验 `@ext-auth-mfa-core` 与 `@ext-auth-mfa-enforce`：个人中心两步扫码绑码与 DB 密文/PBKDF2 慢哈希落库、TOTP 登录与同 30s 步防重放 `115004`、恢复码核销与复花 `115005`、5 次错码挑战自毁（`115002`）与 `mfa:<userId>` `101004` 防爆破锁、重生成恢复码（密码核验）与自助解绑保留在线会话、超管跨租户观察态提示归属租户 `"0"`、`54000` 台账脱敏与自重置 `115011`/超管越权重置 `115012`/重置强退原会话 `401` 与 `@OperateLog`、软删用户级联清除、Mock OIDC 首登 `socialBindTicket` 叠 MFA 挑战成功后自动完成社交绑定、以及 `ALL_USERS` 模式下强制首绑防死锁（恢复码防吞停留确认）与 `115009` 禁自助解绑；
   - **`ext-open-platform`**：依托本地可控 Webhook Mock Receiver（[`webhook-mock-receiver.ts`](./src/mocks/webhook-mock-receiver.ts)，无任何被测服务端测试后门）在单体与 Cloud 双端贯通校验 Cloud 网关零匿名与缺 `SA-SAME-TOKEN` `403`（覆盖 `/open/v1/ping` 与 `/admin/ext/open-platform/**`）、`55000~55007` 四 Tab 控制台与建应用 `ak_`/`sk_` 一次性明文闭窗清零、`StrictEncrypt` 密文落库、`signOpenRequest` 入站 HMAC-SHA256 签名与顺带 `satoken-admin` + 伪造 `X-Tenant-Id` 零身份/租户泄露、缺头 `116002`/未知 `AppKey` `116003` 默认零脏日志/Nonce 重放 `116008`、`24h` 宽限双密钥轮换与 UI 吊销、单应用动态限流 `429`、SSRF 内网 `116015` 与 `302` 重定向 `REDIRECT_BLOCKED`、管理台测试推送（`isTest=1` 不计失败）与软删用户 `afterCommit` 触发 `system.user.deleted` 出站标准 `t=...,v1=...,v0=...` 验签、Mock 返回 `500` `PENDING_RETRY` 与 `maxRetries=0` 落死信 `DEAD_LETTER` 后不可变重放、连败 10 次触发 `CIRCUIT_OPEN`（禁直接启用 `116017`、静默跳过 `skipped_count` 且零新增日志）及人工复位后恢复；
   - **`ext-screen`**：在单体与 Cloud 双端贯通校验 Cloud 内部壳缺 `SA-SAME-TOKEN` `403`、租户套餐 `56000~56007` 显隐与未授权 `403`、自研端全屏设计器（零 WS 抖动/按需预览/草稿保存发布）与 VBen 无设计按钮只读治理对称协同、1920×1080 ECharts 非零像素绘制与 `rtkt_` 短票据双端点隔离（无 `satoken-admin` 泄露/跨端点拒签/一次性消费/`$subscribe` Fail-Closed `403`/C14 `anonymous-only-paths`）、真实 JSON 导出下载脱敏可移植性、一次性 `scr_` 分享弹窗闭窗清零与 `/meta` 最小零泄露、5 次错口令 `117014` 锁定、DB/Redis 零明文（`SHA-256`/慢哈希）、大屏下线 `4002` 与重发布恢复、分享撤销瞬断、`@screen-degraded` `117017` 与零 WS 静默轮询降级，以及超管跨标签页切换租户强退全屏返回 `/ext/screen`；
   - **`ext-message`**：依托独立可控群机器人 Mock Receiver（[`message-webhook-mock-receiver.ts`](./src/mocks/message-webhook-mock-receiver.ts)，零被测服务端后门）与非生产 SMS/Mail 沙箱在单体与 Cloud 双态、自研与 VBen 双端贯通校验 Cloud 内部壳缺 `SA-SAME-TOKEN` `403`、渠道密文落库 + 编辑留空不改 + 详情零明文 + 连通性试发（`is_test=1` 禁重发）、声明变量校准与 `<iframe sandbox="" referrerpolicy="no-referrer">` 后端权威 HTML 预览及防 XSS 校验、零 PII 内部在职选人与显式目标混发、`500 -> 200` 真实 HTTP 投递失败密文快照与 UI 不可变重发 CAS 闭环（`retry_resolved=1` + 成功后清密文），以及 `allow-platform-fallback=true` 下仅平台 `platform_shared=1` 共享 SMS/EMAIL 兜底而群机器人跨租户拒止（`118008`/`118017`）与租户自建短信模板路由锁（`118018`）。
   - **`ext-task-center`**：在单体与 Cloud 三壳双态、自研与 VBen 双端贯通校验 Cloud 内部壳直击 `/admin/ext/task-center/**` 缺 `SA-SAME-TOKEN` `403`、套餐 `58000~58002` 门控显隐与 `403` 拦截、用户管理页 `sys_user_export` 异步导出非误导提示 + 顶栏抽屉追踪 + 5 分钟短链下载 `.xlsx` + DB `ext_async_task` `v1:` 密文与 VO 零 `paramsJson` 泄漏、`>500` 行混合 `sys_user_import` 切换大批量异步导入 `PARTIAL_SUCCESS`（`source_cleaned=1` + 脱敏预览弹窗与流式《纠错清单.xlsx》+ 写库禁重跑 `119008`）、只读导出任务不可变重跑（`rerun_from_task_id` 独立成行）、同租户 IDOR 与跨租户防枚举 `119001`、`/manage/**` 治理 Tab 物理零下载重跑及 UI 带原因强制取消，以及超管切入观察租户时顶栏抽屉状态瞬时清空与 Redis 零明文巡检。
   - **`ext-audit-diff`**：在单体与 Cloud 三壳双态、自研与 VBen 双端贯通校验 Cloud 内部壳直击 `/admin/ext/audit-diff/**` 缺 `SA-SAME-TOKEN` `403` 与 `POST / DELETE / PUT / PATCH` `405` 拒止、套餐 `60000~60001` 门控显隐与 `403` 拦截、休眠扩展菜单零回流与上下文关联标签解析、用户建改删（`CREATE`/`UPDATE`/`DELETE`）及 PII `MASKED` / 改密 `***[ENCRYPTED_CHANGED]`、敏感配置 `***[PROTECTED]` 遮罩、`@OperateLog` 跨库 `ext_audit_diff.trace_id` 实时直落（含个人中心个人资料修改 `ownerTenantId=0` 平台观测隔离）、异常事务回滚零幻影落库探针、操作日志 `'oper-log-detail'` 扩展面板与 `/ext/audit-diff` ⇄ `/system/oper-log` `?traceId=` 双向跳转及跨租户 `121001` 防枚举隔离。
   - **`ext-sso-server`**：在单体与 Cloud 三壳双态、自研与 VBen 双端贯通校验 Cloud 内部壳直击 `/.well-known/openid-configuration`、`/oauth2/**` 与 `/admin/ext/sso-server/**` 缺 `SA-SAME-TOKEN` `403` 拦截、零菜单+MFA 员工经 `/sso/consent` Scope 裁剪与 PKCE `S256` 换票、`RS256` JWKS 零私钥及 `id_token` / `at_hash` / 方案 A 裁剪断言、Public 客户端刷新轮转、Discovery/JWKS 与动态白名单 CORS + Redis `solid:ext:sso-server:cors:origins` 投影、密钥宽限期双活与吊销、`ext=off` 双端下线、个人中心「已授权应用」与管理台三页签联动撤权、RP-Initiated Logout（`logout-primary-session=false`）及 JWK 密钥轮换与多租户隔离。
   - **`ext-workflow`**：在单体与 Cloud 三壳双态、自研与 VBen 双端贯通校验 Cloud 内部壳直击 `/admin/ext/workflow/**` 缺 `SA-SAME-TOKEN` `403`、`ext=off` 双端 4 路由 404 与全端点拒止、雪花 ID 全字符串精度、双态预设发布（自研设计器禁裸 SpEL / VBen JSON 导入与 SVG 预览）、双租户隔离、`DRAFT->BOUND` 附件上传下载与跨实例盗链阻断（`120015`）、条件网关 + 并行 Fork/Join + `workflow_amount_risk_tag` 服务节点 + 退回/转办/加签/抄送 + `HIDDEN` 读侧字段仲裁、`ext-notice` 站内铃铛审批深链、`FAIL_FAST` 空审批人阻断及离职受派人高亮/强改派/强终止干预闭环。
   - **`ext-pay`**：在单体与 Cloud 三壳双态、自研与 VBen 双端、离线零真实密钥与零公网下贯通校验 Cloud 内部壳直击 `/admin/ext/pay/**` 与 `/public/ext/pay/notify/**` 缺 `SA-SAME-TOKEN` `403`、`ext=off` `/ext/pay` 404 与全端点拒止、租户套餐 `65000~65011` 门控、PKCS#1/非 32 字节 APIv3Key/非法 PEM `126005` 拦截与写后只读及模式切换自动擦除、轮换令牌与有单禁删 `126004`、停用阻新 `126003` 保在途回调与并发防超退（`126012` / `PARTIAL -> FULL`）、`MOCK` HMAC-SHA256 验签防重放/篡改/未知及停用租户 `REJECTED`、三源对账（`CSV`/`ZIP`/`GZIP` + `MOCK_GENERATE` 差异注入 + `AUTO_FIXED`/`HANDLED` + `is_latest=0`）、网关 `application/x-www-form-urlencoded` 表单体与 `Wechatpay-*` 请求头零篡改透传，以及双端五页签与 `<svg>` 二维码沙箱收银弹窗演练。
   - **`ext-document`**：依托纯 Node 可控 Mock Gotenberg 服务（[`gotenberg-mock-server.ts`](./src/mocks/gotenberg-mock-server.ts)）在单体与 Cloud 三壳双态、自研与 VBen 双端贯通校验 Cloud 内部壳缺 `SA-SAME-TOKEN` `403`、`ext=off` `/ext/document` 404 与核心端点拒止、租户套餐 `63000~63012` 门控、平台共享模板只读 `124006` 与一键克隆、伪装 SVG `124011` 与个人印章隐私隔离 `124010`、SSRF `124005` 与 `SpringEL` 物理锁死、一步转 PDF 及 `[B81]` `302`/超体积 `124017` 熔断、大 PDF 三模上传 + `[C24]` 栅格穿透 + 6 步安全治理 + 口令脱敏 + 独立去密与权限隔离（`124012`/`124014`/`124015`/`124022`）、批量上限 `124018` + 同步 ZIP + 跨人隔离 `124020` + 零凭据预览流与 5m 短链，以及双端预览（自研 `/file-viewer/` 防 SPA 回退 / VBen 原生 Blob `<iframe>`）。
   - **`ext-i18n`**：在单体与 Cloud 三壳双态、自研与 VBen 双端贯通校验 Cloud 内部壳缺 `SA-SAME-TOKEN` `403`、`cloud-auth` 只读 L2 零空哨兵防投毒、`ext=off` 登录前零 `/public/ext/i18n/**` 请求与 `/ext/i18n` 404 及全端点拒止、公开 `/bundle` 严格 `UI` 白名单 + `[C23]` `Cache-Control: private, no-cache` / `Vary` / 强 `ETag` `304` 协商、跨套餐门控豁免（`64000~64009`）与 `64002` `platform_only=1` 平台专属守卫、动态错误码翻译保留自定义 `BusinessException` 文案、`[C22]` 路由本地化、字典零缓存污染、`afterCommit` 枚举即时刷新、租户词条覆盖与物理删 `uk` 无残重、JSON/Excel 原子回滚与 `feedbackToken` `403` 跨人隔离、`ja-JP` 缺译筛选与行内补全，以及零 `location.reload()` 五步无感热切（含 VBen `@vben/locales` 保留）。
   - **`ext-ai`**：依托本地纯 Node 多协议 OpenAI/DashScope Mock 服务（[`openai-mock-server.ts`](./src/mocks/openai-mock-server.ts)）在单体与 Cloud 三壳双态、自研与 VBen 双端贯通校验 Cloud 内部壳缺 `SA-SAME-TOKEN` `403` 与网关 `401`、`ext=off` `/ext/ai/*` 五页 404 与核心/流式端点拒止、租户套餐 `62000~62503` 门控、模型加密托管与留空更新掩码 + SSRF `123004` + 平台只读 `123005` + 三类探活/维度失配 `123007` + `sys_oper_log` 零密钥泄漏、版本化提示词 `DRAFT`/`CANARY`/`PROD` 切流回滚与草稿物理删及克隆 `123009`、双模有界知识库（5 格式三模上传、伪装魔数 `123014`/重复 `123013`、单切片编辑重算、异构多库 + OpenAI/DashScope 重排、`index_version` 原子重建）、内置 `default` `123018` 与非私禁绑私库 `123017`、命名 SSE 8 事件流 + 慢流取消归属 `123020` + 末尾重生成 `replaced=1`、双端 5 页与引文抽屉/刷新回放/XSS 零 `<script>`、双层硬配额 `0`/正上限 `123023` 与物理删恢复、脱敏审计只读 `405` 及 `UserDeletedEvent` 离职级联软删保留审计流水。
   - **`ext-member`**：依托离线微信协议替身（[`wechat-mp-mock-server.ts`](./src/mocks/wechat-mp-mock-server.ts)，零公网与零真实微信密钥）与 `createMpPage`（`390×844` 手机视口）在单体与 Cloud 双态贯通校验 Cloud 内部壳缺 `SA-SAME-TOKEN` `403`、`C26`/`B91` 非法 `X-Tenant-Id` `400` 与已登录防篡改、`ext_member_{user,identity,client}` 3 表只读核验、三租户套餐与 `127023`、双轨管理端 `66100`/`66200`（`app_secret` 仅写不回显/留空不覆盖、探活联动 `token-invalid-once` 强刷重试、小程序码 PNG 魔数与 `qrcode-error` `127016`、停用 `127002` 与强退）、2 Tab 纯会员壳零 `/app/mall/**` 请求、四态认证（Mock / 短信只读 Redis / 微信 `jscode2session`+`getuserphonenumber`+`127014`+`127003`）、头像魔数守卫、聚合态切店单活清态及停用租户 `101005` `BootFallbackView`。
   - **`ext-mall`**：在单体与 Cloud 双态、双轨管理端与 `390×844` H5 贯通校验 Cloud 内部壳缺 `SA-SAME-TOKEN` `403`、9 张物理表只读核验、`67100~67500` 运营准备、游客 4 Tab 浏览（结构化详情块零 `v-html`、无货 SKU 置灰）、加购/直购登录回跳、购物车与密文收货地址 CRUD、防跳价 `128023`/防重 `128024`/并发原子扣库、Mock 支付回调穿透 `REQUIRES_NEW` 推进 `PENDING_SHIP` 与不可变快照、单切片 `25s` 惰性过期（`128025`）+ `5s` 后台扫表双通道关单回库（零写库探针）、`REFUND_ONLY`（回补库存）vs `RETURN_REFUND`（`128026` 拦确认收货、私有凭证 `evidenceKeys`、不自动回补库存）、买家确认收货 `COMPLETED`、IDOR 越权拦截及 `128001` 自动降级 2 Tab 纯会员态；
   - **`app`（`@app-member` / `@app-mall`）**：依托聚合离线社交协议替身（[`native-app-social-mock-server.ts`](./src/mocks/native-app-social-mock-server.ts)，零公网、零 `28002` H5 依赖）在单体与 Cloud 双态贯通校验：[`ext-member-app.spec.ts`](./tests/e2e/ext-member-app.spec.ts)（Cloud 零信任与 4 表核验、`66200` 四渠道终端与 `66300` 三态版本发布、`STANDALONE` `127008`、微信 App `union_id` 跨端归并、Apple RS256 验签与最后凭证禁解绑、短信与 `5s` 重认证窗口 `127027` 双轨自助注销及尽力吊销降级）与 [`ext-mall-app.spec.ts`](./tests/e2e/ext-mall-app.spec.ts)（双管理端微信商户 `appPayAppId` 与切非微信自动置空、动态 `availablePayChannels`、临时 RSA-2048 支付宝 `APP` 零公网加签与 `time_expire` 格式核验、`MOCK` `H5 ➔ APP` 先查后关重建与 `127026` 在途订单/售后阻断注销及完结放行）；
   - **`desktop`（`ext-desktop` / `ext-workspace` / `@desktop-core` / `@desktop-collab`）**：零 OS GUI WebDriver、零 `28003`、零新增外部 Mock，在单体与 Cloud 双态贯通校验：切片 1 覆盖 [`desktop-core-session.spec.ts`](./tests/e2e/desktop-core-session.spec.ts)（多设备长会话、在线会话自管与 MFA 设备封存）、[`ext-desktop.spec.ts`](./tests/e2e/ext-desktop.spec.ts)（双轨管理端 `/ext/desktop/{releases,devices}` 发版/灰度/强制升级检查与终端信任擦除）与 [`ext-workspace.spec.ts`](./tests/e2e/ext-workspace.spec.ts)（云端快捷笔记乐观锁并发冲突、脱敏通讯录与基础聚合检索）；切片 2 覆盖 [`desktop-collab.spec.ts`](./tests/e2e/desktop-collab.spec.ts)（6 源并发全局检索、任务通知桥接、Opt-in 自定义 Scheme `solid-desktop,tauri` SSO/PKCE 与 `B97`/`C27` 动态 CORS 校验及末会话吊销保护）及 4 份双标签单扩展增量套件——[`ext-file-desktop.spec.ts`](./tests/e2e/ext-file-desktop.spec.ts)（个人快传/断点续传/SHA-256 秒传/受控外链）、[`ext-document-desktop.spec.ts`](./tests/e2e/ext-document-desktop.spec.ts)（打印预设与防重原子审计）、[`ext-notice-desktop.spec.ts`](./tests/e2e/ext-notice-desktop.spec.ts)（收件箱元组游标增量同步与专注免打扰偏好）与 [`ext-workflow-desktop.spec.ts`](./tests/e2e/ext-workflow-desktop.spec.ts)（快捷批量同意与个人常用审批语），单跑对应 `--suite ext-{file,document,notice,workflow}` 时亦可独立覆盖对应增量行为；
   - **`ext-portal` / `portal`（`@ext-portal` / `@portal-core` / `@portal-collab`）**：在单体与 Cloud 双态贯通校验：[`ext-portal.spec.ts`](./tests/e2e/ext-portal.spec.ts)（零启 `28004`，验证 Cloud 网关 `/portal/**` 匿名通道与内部壳缺 `SA-SAME-TOKEN` `403`、12 表物理核验、双管理端 6 视图运营治理、禁裸 `.svg` 媒体与资料上传、`PT2S` 定时发布与异步计数回写、`ptk_` 草稿预览、以及经 `RedisProbe` 读取 `pl_{tenantId}` 真验证码的五层留资防刷与加密跟进）；[`portal-core.spec.ts`](./tests/e2e/portal-core.spec.ts)（默认 `preview + PORTAL_CACHE_TTL_MS=0` 实启 `28004`，验证裸 HTTP 真 SSR HTML/Meta/OG/转义 `<` 为 `\u003c` 的 JSON-LD/`sitemap.xml`/`robots.txt`、双管理端发文秒级可见、`ptk_` 预览 `no-store`、浏览器经同源代理真验证码留资与下载，以及通过 `createPortalPage` 离线注入 `X-Forwarded-Host` 验收多租户主副域名权重收敛、停用租户实时 `404` 拦截与未绑定未知域名中性 `404` 零反射）；[`portal-collab.spec.ts`](./tests/e2e/portal-collab.spec.ts)（联开 `ext-notice`/`ext-message`/`ext-audit-diff`/`ext-i18n` 与群机器人 Mock，验收新留资站内通知与消息触达、站点/内容变更 Diff 留痕及门户动态 UI 词条覆盖与静默回落）。
3. **边界与防御**：
   - `ext-openapi` 仅在非 `prod` Profile 下生效；当服务处于 `realtime=false` 时，`@notice-degraded` 与 `@screen-degraded` 须分别通过 `-- --grep @notice-degraded` / `-- --grep @screen-degraded` 单独触发，避免与实时流断言混淆。

---

## 4. 安全护栏与非功能边界

| 护栏名称 | 实现载体 | 防御机制 |
| :--- | :--- | :--- |
| 非回环地址熔断 | `assertSafeTargetUrl` ([`guards.ts`](./src/core/guards.ts)) | `E2E_ADMIN_WEB_URL`、`E2E_VBEN_WEB_URL`、`E2E_MP_WEB_URL`、`E2E_PORTAL_WEB_URL`、`E2E_API_BASE_URL`、`E2E_CLOUD_AUTH_URL`、`E2E_CLOUD_SYSTEM_URL` 默认仅放行 `localhost`/`127.0.0.1`/`[::1]`，非回环地址须显式 `--allow-remote`（且远端态禁止 `matrix` 自动重启） |
| 平台默认资产物理锁 | `assertProtectedAccountSafe` ([`guards.ts`](./src/core/guards.ts)) | 禁止客户端对 `superadmin`、保留角色 `super_admin`/`admin` 及默认租户 `0`/`000000` 执行删除、改密、停用或锁定操作 |
| 测试前缀强制隔离 | `assertTestPrefix` ([`guards.ts`](./src/core/guards.ts)) | 所有写操作造数（部门/角色/岗位/用户/字典/参数/租户/套餐）强制校验 `e2e_` 前缀 |
| 运行时零静默异常 | [`RuntimeInvariantTracker`](./src/core/invariants.ts) | 每条用例自动监听 `pageerror`、`console.error` 与 HTTP `>= 500` 响应（除非负向用例显式 `allowConsole`/`allowHttp5xx` 放行），结束自动断言清零 |
| LIFO 后置清理与现场还原 | `registerCleanup` ([`test-fixtures.ts`](./src/fixtures/test-fixtures.ts)) & `cleanup_test_server_state` | 用例内逆序注销会话与删除测试资源；外层编排脚本在退出信号下自动停用临时前后端并恢复测试前运行态与开关 |

---

## 5. 完整环境变量清单与脚本附录

### 5.1 环境变量全量速查（零明文模板见 [`.env.example`](./.env.example)）

| 变量名 | 默认值 / 占位示例 | 作用域 | 说明 |
| :--- | :--- | :--- | :--- |
| `E2E_WEB_TARGET` | `all` | Playwright Project 过滤 | 支持 `all`、`admin-web`、`admin-web-vben`（兼容别名 `web`/`vben`） |
| `E2E_SERVER_MODE` | `monolith` | 运行态模式 | `monolith`（单体）或 `cloud`（微服务三壳） |
| `E2E_ADMIN_WEB_URL` | `http://localhost:28000` | 自研管理端地址 | 默认读取自研前端开发/预览端口 |
| `E2E_VBEN_WEB_URL` | `http://localhost:28001` | VBen 管理端地址 | 默认读取 VBen 前端开发/预览端口 |
| `E2E_MP_WEB_URL` | `http://localhost:28002` | 移动端 H5 地址 | `createMpPage` 手机视口协同测试目标地址 |
| `E2E_PORTAL_WEB_URL` | `http://localhost:28004` | 企业门户 SSR 地址 | `createPortalPage` 与 `--suite portal` 真 SSR/SEO 协同测试目标地址 |
| `E2E_PORTAL_RUN_MODE` | `preview` | 门户测试运行态 | `--suite portal` 实启 `28004` 的运行模式，默认 `preview`（预构建生产 SSR 态），可选 `dev` |
| `PORTAL_CACHE_TTL_MS` | `0`（测试态注入） | 门户 SSR 进程缓存 TTL | `--suite portal` 启动门户时自动注入 `0` 禁用短缓存窗口，保障双管理端发文秒级可见 |
| `E2E_API_BASE_URL` | `http://127.0.0.1:28100` | 后端入口基地址 | 单体或 Cloud Gateway 对外网关入口 |
| `E2E_CLOUD_AUTH_URL` | `http://127.0.0.1:28101` | 内部认证壳直连地址 | 用于绕过网关检验 `SA-SAME-TOKEN` `403` 拦截 |
| `E2E_CLOUD_SYSTEM_URL` | `http://127.0.0.1:28102` | 内部系统壳直连地址 | 用于绕过网关检验 `SA-SAME-TOKEN` `403` 拦截 |
| `E2E_BROWSER_CHANNEL` | Windows `chrome` / 其它 `chromium` | Playwright 浏览器通道 | 支持 `chrome`、`msedge`、`chromium` |
| `E2E_ALLOW_REMOTE` | `false` | 远端地址安全开关 | 仅 `true` 时允许面向非本地回环地址运行 |
| `E2E_ADMIN_USERNAME` | `YOUR_SUPER_ADMIN_USERNAME` | 超管测试账号 | 缺省回落 `SOLID_INIT_SUPER_ADMIN_USERNAME` / `application-local.yml` |
| `E2E_ADMIN_PASSWORD` | `YOUR_SUPER_ADMIN_PASSWORD` | 超管测试密码 | 缺省回落 `SOLID_INIT_SUPER_ADMIN_PASSWORD` / `application-local.yml` |
| `SOLID_DB_URL` | `jdbc:mysql://YOUR_DB_HOST:3306/ateng_solid` | 只读 DB 探针 JDBC URL | 自动适配 `jdbc:mysql://` 与 `jdbc:postgresql://` |
| `SOLID_DB_USERNAME` / `SOLID_DB_PASSWORD` | `YOUR_DB_USERNAME` / `YOUR_DB_PASSWORD` | 只读 DB 探针凭据 | 缺省读取本地 gitignored `application-local.yml` |
| `SOLID_REDIS_HOST` / `PORT` / `PASSWORD` / `DATABASE` | `127.0.0.1` / `6379` / `YOUR_REDIS_PASSWORD` / `0` | Redis 探针连接参数 | 缺省读取本地 gitignored `application-local.yml` |
| `SOLID_REDIS_KEY_PREFIX` | 默认 `solid:` | 全局业务缓存键前缀 | 与后端 `ateng.boot.redis.key-prefix` 对齐 |
| `E2E_WEBHOOK_MOCK_URL` | `""`（由 `solid.sh` 自动启动并注入） | 开放平台 Webhook Mock 地址 | 可选覆盖为预启动的 `ext-open-platform` Mock Receiver 基地址 |
| `E2E_MESSAGE_WEBHOOK_MOCK_URL` | `""`（由 `solid.sh` 自动启动并注入） | 消息中心 Mock Webhook 地址 | 可选覆盖为预启动的 `ext-message` 群机器人 Mock Receiver 基地址 |
| `SOLID_EXT_AUDIT_DIFF_RETENTION_DAYS` | `180` | 数据变更审计保留天数 | 可选覆盖 `--suite ext-audit-diff` 自动启用扩展时的 `ateng.solid.ext.audit-diff.retention-days` 注入值 |
| `SOLID_EXT_SSO_SERVER_ISSUER` / `ADMIN_ORIGIN` / `ALLOW_INSECURE_HTTP` | `http://127.0.0.1:28100` / `http://localhost:28000` / `true` | 企业统一身份源测试参数 | 可选覆盖 `--suite ext-sso-server` 自动启用扩展时的 `ateng.solid.ext.sso-server.*` 注入值 |
| `SOLID_EXT_WORKFLOW_UPLOAD_MODE` / `NOTICE_ENABLED` | `AUTO` / `true` | 轻量审批工作流测试参数 | 可选覆盖 `--suite ext-workflow` 自动启用扩展时的 `ateng.solid.ext.workflow.{attachment.upload-mode,notify.notice-enabled}` 注入值 |
| `SOLID_EXT_PAY_ALLOW_MOCK_IN_PROD` / `PUBLIC_NOTIFY_BASE_URL` | `false` / `http://127.0.0.1:28100` | 统一商业支付中心测试参数 | 可选覆盖 `--suite ext-pay` 自动启用扩展时的 `ateng.solid.ext.pay.{allow-mock-in-prod,public-notify-base-url}` 注入值 |
| `E2E_GOTENBERG_MOCK_URL` | `""`（由 `solid.sh` 自动启动并注入） | 文档中心 Mock Gotenberg 地址 | 可选覆盖为预启动的 `ext-document` Mock Gotenberg 基地址 |
| `SOLID_EXT_DOCUMENT_UPLOAD_MODE` / `SOLID_DOCUMENT_GOTENBERG_ENABLED` | `AUTO` / `true` | 文档中心测试参数 | 可选覆盖 `--suite ext-document` 自动启用扩展时的 `ateng.solid.ext.document.{upload-mode,gotenberg.enabled}` 注入值 |
| `SOLID_EXT_I18N_ENABLED` / `SOLID_EXT_I18N_DEFAULT_LOCALE` | `false` / `zh-CN` | 动态多语言中心开关与默认语言 | 可选覆盖 `--suite ext-i18n` 自动启用扩展时的 `ateng.solid.ext.i18n.{enabled,default-locale}` 注入值 |
| `E2E_OPENAI_MOCK_URL` | `""`（由 `solid.sh` 自动启动并注入） | OpenAI 多协议 Mock 基址 | 可选覆盖为预启动的 `ext-ai` 多协议 Mock HTTP 服务地址 |
| `SOLID_EXT_AI_ENABLED` / `VECTOR_MODE` / `UPLOAD_MODE` / `ALLOWED_INTERNAL_HOSTS` | `false` / `db` / `AUTO` / `127.0.0.1,localhost` | AI 知识库与助手测试参数 | 可选覆盖 `--suite ext-ai` 激活时的 `ateng.solid.ext.ai.*` 注入值 |
| `E2E_WECHAT_MP_MOCK_URL` | `""`（由 `solid.sh` 自动启动并注入） | 离线微信协议替身基址 | 可选覆盖为预启动的 `ext-member` 微信 Mock Server 地址 |
| `E2E_NATIVE_APP_SOCIAL_MOCK_URL` | `""`（由 `solid.sh` 自动启动并注入） | 原生 App 聚合离线社交替身基址 | 可选覆盖为预启动的 `native-app-social-mock-server.ts` 地址（仅 `--suite app` 启用） |
| `SOLID_EXT_MEMBER_ENABLED` / `SOLID_EXT_MALL_ENABLED` | `false` / `false` | C 端会员与商城扩展开关 | 由 `--suite ext-member` / `ext-mall` / `mp` / `app` 自动切配并测后还原 |
| `SOLID_EXT_DESKTOP_ENABLED` / `SOLID_EXT_WORKSPACE_ENABLED` | `false` / `false` | 桌面发版与工作空间扩展开关 | 由 `--suite ext-desktop` / `ext-workspace` / `desktop` 自动切配并测后还原 |
| `SOLID_EXT_SSO_SERVER_ALLOWED_CUSTOM_SCHEMES` / `SOLID_CORS_ALLOWED_CUSTOM_SCHEMES` | `""`（默认 Fail-Closed；`desktop-collab` 注入 `solid-desktop,tauri`） | 桌面自定义 Scheme 与 CORS 开关 | 仅在 `--suite desktop` 切片 2（`@desktop-collab`）按 Opt-in 注入以验自定义 Scheme SSO 与 `B97`/`C27` 动态 CORS；`--suite ext-sso-server` 保持默认 Fail-Closed 基线 |
| `SOLID_EXT_PORTAL_ENABLED` / `SOLID_EXT_PORTAL_SCHEDULER_FIXED_DELAY` | `false` / `PT2S`（测试态覆写） | 企业门户扩展与调度测试参数 | 由 `--suite ext-portal` / `portal` 自动切配并开启本地测试域名与秒级定时发布/计数刷盘覆写，测后还原 |

### 5.2 包级脚本、透传调试与排查常用指令

```bash
# 1. 包级脚本 (e2e/package.json)
pnpm --dir e2e run typecheck          # tsc --noEmit 静态类型检查
pnpm --dir e2e run test:unit          # Vitest 运行全部 34 个离线单测套件
pnpm --dir e2e run test:smoke         # 仅运行 @smoke 用例
pnpm --dir e2e run test:tenant        # 仅运行 @tenant 用例
pnpm --dir e2e run test:tenant:off    # 仅运行 @tenant-off 用例
pnpm --dir e2e run test:tenant:on     # 仅运行 @tenant-on 用例
pnpm --dir e2e run test               # 直调 Playwright 全量套件（需服务已就绪）
pnpm --dir e2e run report             # 打开 Playwright HTML 报告（playwright-report/）

# 2. 根工作区全栈编排 (scripts/solid.sh)
bash scripts/solid.sh test admin-web --smoke                      # 仅针对自研端跑冒烟
bash scripts/solid.sh test all --suite auth --captcha matrix      # 验证码双态认证矩阵
bash scripts/solid.sh test all --suite tenant --tenant matrix     # 多租户双态矩阵
bash scripts/solid.sh test all --mode cloud --suite cloud --captcha false --tenant matrix
bash scripts/solid.sh test all --suite ext-file                   # 扩展：附件中心双端验收
bash scripts/solid.sh test all --suite ext-notice                 # 扩展：通知公告与 SSE 双端验收
bash scripts/solid.sh test all --suite ext-openapi                # 扩展：接口文档双端双态验收
bash scripts/solid.sh test all --suite ext-auth-otp               # 扩展：验证码登录双端双态验收
bash scripts/solid.sh test all --suite ext-job-local              # 扩展：轻量定时任务双端双态验收
bash scripts/solid.sh test all --suite ext-auth-social            # 扩展：第三方社交登录双端双态验收
bash scripts/solid.sh test all --suite ext-auth-mfa               # 扩展：RFC 6238 多因素认证双端双态双切片验收
bash scripts/solid.sh test all --suite ext-open-platform          # 扩展：开放平台与出站 Webhook 双端双态验收
bash scripts/solid.sh test all --suite ext-screen                 # 扩展：实时数据大屏与受控投屏双端双态验收
bash scripts/solid.sh test all --suite ext-message                # 扩展：多通道消息中心双端双态验收
bash scripts/solid.sh test all --suite ext-task-center            # 扩展：异步任务中心双端双态验收
bash scripts/solid.sh test all --suite ext-audit-diff             # 扩展：数据变更审计双端双态验收
bash scripts/solid.sh test all --suite ext-sso-server             # 扩展：企业统一身份源双端双态验收
bash scripts/solid.sh test all --suite ext-workflow               # 扩展：轻量审批工作流双端双态验收
bash scripts/solid.sh test all --suite ext-pay                    # 扩展：统一商业支付中心离线零密钥双端双态验收
bash scripts/solid.sh test all --suite ext-document               # 扩展：文档中心离线 Mock Gotenberg 双端双态验收
bash scripts/solid.sh test all --suite ext-i18n                   # 扩展：动态多语言中心离线双端双态验收
bash scripts/solid.sh test all --suite ext-ai                     # 扩展：AI 知识库与企业助手离线多协议 Mock 双端双态验收
bash scripts/solid.sh test all --suite ext-member                 # 扩展：C 端会员底座离线微信替身与手机视口双态验收
bash scripts/solid.sh test all --suite ext-mall                   # 扩展：精简示范商城交易/25s 关单/售后双态验收
bash scripts/solid.sh test all --suite mp                         # 聚合：移动端全链路双步（ext-member + ext-mall）验收
bash scripts/solid.sh test all --mode cloud --suite mp            # 聚合：Cloud 三壳移动端全链路双步验收
bash scripts/solid.sh test all --suite app                        # 聚合：原生 App 协议双步验收（零依赖 28002）
bash scripts/solid.sh test all --mode cloud --suite app           # 聚合：Cloud 三壳原生 App 协议双步验收
bash scripts/solid.sh test all --suite ext-desktop                # 扩展：桌面发版与终端治理双端双态验收
bash scripts/solid.sh test all --suite ext-workspace              # 扩展：个人效率空间与聚合检索双态验收
bash scripts/solid.sh test all --suite desktop                    # 聚合：桌面端全链路双步验收（零 GUI WebDriver / 零 28003）
bash scripts/solid.sh test all --mode cloud --suite desktop       # 聚合：Cloud 三壳桌面端全链路双步验收
bash scripts/solid.sh test all --suite ext-portal                 # 扩展：门户治理面与公开契约验收（零启动 28004）
bash scripts/solid.sh test all --mode cloud --suite ext-portal    # 扩展：Cloud 三壳门户治理面与公开契约验收
bash scripts/solid.sh test all --suite portal                     # 聚合：企业门户真 SSR 与四扩展协同双步验收（实启 28004）
bash scripts/solid.sh test all --mode cloud --suite portal        # 聚合：Cloud 三壳企业门户全链路双步验收
bash scripts/solid.sh test all --mode monolith --suite all --captcha matrix --tenant matrix --with-unit

# 3. 尾随 -- 透传 Playwright 调试参数（单文件、有头浏览器、指定单 Project）
bash scripts/solid.sh test admin-web --suite ext-openapi -- --headed --project=admin-web
bash scripts/solid.sh test all --captcha false --tenant false -- tests/e2e/smoke.spec.ts --grep "个人中心"
```

> **失败排查产物**：`playwright.config.ts` 默认在失败时自动保存截图（`screenshot: 'only-on-failure'`）至 `e2e/test-results/`，并生成报告至 `e2e/playwright-report/`（可通过 `pnpm --dir e2e run report` 查看）；编排拉起的服务端与前端日志分别归集在根目录 `logs/` 下。
