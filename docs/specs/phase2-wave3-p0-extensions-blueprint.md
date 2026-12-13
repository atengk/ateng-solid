# 第二阶段 Wave 3 (P0) 可插拔扩展与三大底座共建架构蓝图 (Phase 2 Wave 3 P0 Blueprint)

> **阶段定位**：`Blueprint ➔ Spec ➔ Ticket`（依据 [`AGENTS.md`](../../AGENTS.md) 重型任务门禁）。本文档为 `ateng-solid` 第二阶段 **Wave 3 (P0)** 战略范围收敛与四项高优先级可插拔扩展架构蓝图唯一汇总真源；**详细字段级实施规格（`Spec 8A ~ 8D`）、高保真交互原型、`ready-for-agent` 编码工单与业务代码实现均在本文档下游另行拆解推进**。
>
> **关联路线图与决策真源**：[`atengk/ateng-solid#190`](https://github.com/atengk/ateng-solid/issues/190)（总路线图，P0 收口工单 [`#198`](https://github.com/atengk/ateng-solid/issues/198)，含子单 [`#191`](https://github.com/atengk/ateng-solid/issues/191) ~ [`#197`](https://github.com/atengk/ateng-solid/issues/197)） · [Wave 1 总蓝图](./phase2-pluggable-extensions-blueprint.md) · [Wave 2 总蓝图](./phase2-wave2-extensions-blueprint.md) · [`ADR-0004`](../adr/0004-foundation-driven-framework-coevolution.md) · [`ADR-0005`](../adr/0005-kernel-plus-pluggable-extensions.md) · [`ADR-0008`](../adr/0008-scaffold-customization-and-agent-handoff.md) · [`ADR-0010`](../adr/0010-dual-admin-web-vben-architecture.md) · [`contracts.md`](../agents/contracts.md) · [`foundation-enhancements-checklist.md`](./foundation-enhancements-checklist.md)

---

## 1. 战略定位、范围收敛与一手调研基线

### 1.1 Wave 3 (P0) 入选扩展总览（零跨扩展强耦合 · 双层严格可选）

延续 [Wave 1 总蓝图](./phase2-pluggable-extensions-blueprint.md) 与 [Wave 2 总蓝图](./phase2-wave2-extensions-blueprint.md) 既定演进准则（先纵后横、先强通用底座严禁上层补丁、装配期引用计数物理裁剪 + 运行期默认 `enabled=false` 双层可选、分层双轨管理端同步），**Wave 3 (P0)** 聚焦补齐企业后台在 **高安全登录、对外生态开放、实时可视化决策与多通道触达** 四大核心高优先能力，最终收敛锁定 **4 项相互独立（`requiresExtensions: []`）的可插拔扩展**：

| 顺位 | 扩展 ID | 定位摘要 | 核心依赖底座（新建 / 增强） | 下游 Spec 顺位 |
| :---: | :--- | :--- | :--- | :---: |
| **1** | **`ext-auth-mfa`** | RFC 6238 TOTP 多因素认证与一次性恢复码、二阶段认证挑战及受控重置强退 | 新建 `ateng-boot-mfa` (`B51`) + `core` (`B53`) + `satoken` (`B54`)；`ateng-ui` (`U24`/`U25`) | **`Spec 8A`** |
| **2** | **`ext-open-platform`** | 对外开放平台 API 网关入口（`/open/**`）、双密钥轮换与全链路 SSRF 防护出站 Webhook | 新建 `ateng-boot-webhook` (`B52`) + `core` (`B53`) + `web` (`B55`) + `http` (`B56`)；`ateng-cloud-gateway` (`C14`/`C15`) | **`Spec 8B`** |
| **3** | **`ext-screen`** | 白名单指标实时 WebSocket 推流大屏、免登录受控投屏与 24 列分层双轨画布 | `ateng-boot-realtime` (`B57`) + `satoken` (`B54`)；`ateng-cloud-gateway` (`C14`/`C16`)；`ateng-ui` (`U26`~`U28`) | **`Spec 8C`** |
| **4** | **`ext-message`** | 企微/钉钉/飞书/短信/邮件多通道渠道托管、`${var}` 防注入模板中心与人工重发台账 | `ateng-boot-{notification,sms,mail,core,web,observability,mybatis-plus}` (`B53`/`B55`/`B58`~`B61`)；`ateng-ui` (`U29`) | **`Spec 8D`** |

### 1.2 明确裁出与延后范围（Out of Scope）

1. **Wave 1/2 既定裁出项维持裁出**：`ext-datasource`（动态多数据源物理分库）、`ext-job-snail`、`ext-job-xxl`、`ext-cache-ops` / JVM 监控页、网关 OpenAPI 聚合、`ateng-boot-admin`。
2. **纯底层传输与垂直行业协议底座**：`rabbitmq`、`kafka`、`rocketmq`、`tcp`、`mqtt`、`ftp`、`ssh`、`search`、`liteflow`、`statemachine` 等维持不包装为通用管理后台公式扩展，交由具体二开工程 `biz-*` 按需直引。
3. **非目标过度复杂化裁减**：
   - **`ext-auth-mfa`**：首期收敛配置级三档强制策略（`OPTIONAL` / `SUPER_ADMIN_ONLY` / `ALL_USERS`），不建按租户/角色粒度的策略配置库表；
   - **`ext-open-platform`**：`ateng-solid` 微服务维持零 Sentinel 三壳极简拓扑（网关 Redis `HeaderKeyResolver` 全局防洪 + 下游 `RateLimiterStore` 按应用动态配额），严禁向 `/open/**` 直接裸暴 `sys_user`/`sys_dept` 等内部敏感表，内部类名/SPI 严禁出现 `OpenApi*` 以免与 `ext-openapi` 混淆；
   - **`ext-screen`**：**严禁后台配置任意裸 SQL、SpEL 表达式或任意外部抓取 URL**；不将 JVM/Redis/OS 运维监控大盘塞入后台；VBen 端严守 `ADR-0010` 零引入 `@atengk/*` 与 `gridstack`，仅承载列表管理 + 像素同构只读运行态与投屏页；
   - **`ext-message`**：专注企业触达与模板治理，不做海量 C 端营销重型 MQ 队列或长周期自动化延时重试调度；严禁在静态 YAML / `ateng-solid-common.yaml` 混读业务通知渠道，与 `ext-auth-otp` / `ext-notice` 保持 100% 独立零强耦合。
4. **P1 / P2 后续梯队与新终端建仓**：P1 四项（`5. ext-task-center`、`6. ext-workflow`、`7. ext-audit-diff`、`8. ext-sso-server`）与 P2 四项（`9. ext-ai`、`10. ext-document`、`11. ext-i18n`、`12. ext-pay`）保留在总路线图 [`#190`](https://github.com/atengk/ateng-solid/issues/190) 开放跟踪，**待 P0 蓝图收口后由维护者另行启动，不提前拆建 P1 工单**；新终端子项目（`mp`/`app`/`desktop`/`portal-web`）与详细 Spec/Ticket 编码同样不在本次收口范围内。

### 1.3 一手源码与一级协议调研基线

- **P0-1 & P0-2 底座调研（[`#191`](https://github.com/atengk/ateng-solid/issues/191)）**：[`phase2-wave3-p0-mfa-and-open-foundations.md`](./_research/phase2-wave3-p0-mfa-and-open-foundations.md)
- **P0-3 实时大屏三底座调研（[`#192`](https://github.com/atengk/ateng-solid/issues/192)）**：[`phase2-wave3-p0-screen-realtime-foundations.md`](./_research/phase2-wave3-p0-screen-realtime-foundations.md)
- **P0-4 多通道消息中心调研（[`#193`](https://github.com/atengk/ateng-solid/issues/193)）**：[`phase2-wave3-p0-message-center-foundations.md`](./_research/phase2-wave3-p0-message-center-foundations.md)

---

## 2. Wave 3 (P0) 共享内核最小增量深接缝与共享底座解耦

为严格遵守 `ArchitectureGuardTest` 规则 16/18（禁止 `ext..` 依赖 `system` 实现、`auth`、`security`）、`CloudAuthArchitectureGuardTest` 绝对无库红线以及 `requiresExtensions: []` 跨扩展零耦合约束，Wave 3 在内核与裁剪基础设施之间收口以下 **6 项最小深接缝**：

```mermaid
flowchart LR
    subgraph Clients["分层双轨前端 & 开放接入端"]
        WEB["自研端 admin-web<br/>MFA/Open/Screen设计+运行/Message"]
        VBEN["VBen端 admin-web-vben<br/>MFA/Open/Screen只读+投屏/Message"]
        OPENCLI["外部开放应用<br/>X-App-Key + Sign"]
        TV["免登录指挥大屏<br/>shareToken 投屏"]
    end

    subgraph GW["ateng-solid-cloud-gateway（零 DB）"]
        G_ANON["C14 anonymous-only-paths<br/>/open/** & /public/ext/screen/**<br/>清头 + Same-Token（禁注会话）"]
        G_WS["C16 WS Ticket 核销与脱敏<br/>CryptoFilter 绕行 Upgrade"]
        G_RL["C15 HeaderKeyResolver<br/>按 X-App-Key 入口限流"]
    end

    subgraph Kernel["ateng-solid-server 共享内核深接缝"]
        COMMON["ateng-solid-common SPI<br/>AuthChallengeEvaluator · @OpenPlatformScope<br/>SolidMetricDataProvider · MessageSendService"]
        AUTH["ateng-solid-auth<br/>AuthService#login 二阶段挑战短路<br/>AuthGrantHandler#isPrimaryLoginGrant"]
        SYSAPI["ateng-solid-system-api<br/>RemoteUserService#listContactAddresses"]
    end

    subgraph Ext["Wave 3 (P0) 官方扩展（双态同源）"]
        MFA["ext-auth-mfa<br/>(-api/-auth/-storage)"]
        OPEN["ext-open-platform<br/>(bootstrap + cloud-system)"]
        SCREEN["ext-screen<br/>(bootstrap + cloud-system)"]
        MSG["ext-message<br/>(bootstrap + cloud-system)"]
    end

    WEB & VBEN --> G_WS --> SCREEN
    WEB & VBEN --> AUTH
    OPENCLI --> G_ANON --> G_RL --> OPEN
    TV --> G_ANON --> SCREEN
    AUTH <--> COMMON
    MFA --> COMMON
    OPEN --> COMMON
    SCREEN --> COMMON
    MSG --> COMMON & SYSAPI
```

1. **认证二阶段 MFA 挑战接缝（`ateng-solid-common` + `ateng-solid-auth`）**：
   - 新增 `AuthChallengeEvaluator` SPI，由 `AuthService#login` 在 **`handler.authenticate(command)` 成功之后、`postAuthenticateHooks` 与 `issueAdminSession()` 之前**执行（彻底消除未过 MFA 前提前触发社交绑定等后置副作用的漏洞）；
   - 当命中挑战时，`AuthService#login` **跳过 `postAuthenticateHooks`、跳过 `issueAdminSession()`、不写失败审计**，通过 `AdminLoginVO`（HTTP `200`）增量返回 `{ mfaRequired: true, mfaSetupRequired: boolean, mfaChallengeToken, mfaMethods: [...] }`（`tokenValue` 为空，100% 向后兼容）；
   - `AuthGrantHandler` 新增 `default boolean isPrimaryLoginGrant() { return true; }`，确保 `MfaAuthGrantHandler`（`grantType = "mfa"`）不污染 `GET /admin/auth/login-config` 一阶段页签列表。
2. **开放平台 Fail-Closed 与出站事件接缝（`ateng-solid-common`）**：
   - 新增零 DB 轻量原语：`@OpenPlatformScope`、`OpenAppContextHolder`、`OpenPlatformScopeDescriptor` SPI（跨模块安全聚合开放接口 Scope 元数据树）、`OpenWebhookEventDescriptor` SPI（聚合事件目录）与 `OpenWebhookEventPublisher` SPI（扩展关闭/裁剪时默认提供 `Noop` 空实现）。
3. **实时大屏白名单指标与事件推流接缝（`ateng-solid-common`）**：
   - 新增 `SolidMetricDataProvider` 白名单查询 SPI（声明 `metricCode`、中文名称、6 类标准数据形态、合法参数 Schema 与最小采样间隔下限 `>= 1s`，仅接收权威 `tenantId` 与白名单参数，严禁裸 SQL/SpEL）与 `ScreenMetricPublisher` SPI（关闭/裁剪时默认 `Noop`）。
4. **多通道编程式发送与内部收件人解析接缝（`ateng-solid-common` + `ateng-solid-system-api`）**：
   - `ateng-solid-common` 定义纯 POJO `Serializable` SPI **`MessageSendService`**（支持显式目标、扩展裁剪时弱注入/默认 `Noop` 降级）；
   - `ateng-solid-system-api` 新增仅限服务端后台投递消费的 `RemoteUserService#listContactAddresses(Long tenantId, List<Long> userIds)`（按工作租户过滤启用 `sys_user`、1:1 补齐 `cloud-system` Dubbo Facade，严禁通过后台管理列表接口/VO/日志明文回显手机号与邮箱）。
5. **共享发送/实时底座协同收敛与引用计数裁剪升级（`Spec 8C` + `Spec 8D`）**：
   - 将 `ateng-boot-realtime` 剥离出 `ext-notice` 独占，提升为 `bootstrap` 与 `cloud-system` 共享可选底座（同步去除 `ext-notice` 契约测试中 `websocket.enabled == false` 的写死断言，修复 `SseNoticeChannelSender` 联合判定 `sse.enabled && notice.realtime-enabled`）；
   - 为 `ext-screen` 与 `ext-message` 分别装配协同 `EnvironmentPostProcessor`：自动根据宿主进程中在启用状态的关联扩展做布尔 OR 收敛，全关态统一压低闲置底座开关、独立隔离 `cloud-auth` 与 `cloud-system` 环境开关互锁；
   - 升级 `scripts/customize/extensions-manifest.mjs` 与 `guards.mjs` 为**共享依赖引用计数裁剪模型**：仅当声明同一共享底座的全部扩展（`notice`+`screen` 之于 `ateng-boot-realtime`、`auth-otp`+`message` 之于 `ateng-boot-{sms,mail}`）均被同时裁剪时，才物理清理对应依赖与基线计数，确保单裁任一扩展零误杀。
6. **双轨管理端基础设施对齐与 WS 边缘代理修正**：
   - 双轨 Docker Nginx `default.conf.template` 为 WS 路径放行 `Upgrade` / `Connection "upgrade"`，双轨 `vite.config.ts` 开启 `ws: true`；
   - 补齐 VBen 端 `use-login-auth.ts` 缺失的 `reportNotice`/`clearNotice` 回调透传（对称自研端）；双轨前端均兼容处理 `AdminLoginVO.mfaRequired` 暂存态（未获 `tokenValue` 前不写入登录凭证、不拉取 `/admin/auth/info`）。

---

## 3. 四项 Wave 3 (P0) 可插拔扩展架构蓝图

### 3.1 扩展 `ext-auth-mfa`（MFA 多因素认证）

- **三切片与 Cloud 零库红线**：
  - **`ateng-solid-ext-auth-mfa-api`**：纯 Java 契约 `RemoteMfaCredentialService` 与 `ExtAuthMfaResultCode`（`115001~`），**DTO 物理剥离明文 `totp_secret` 与恢复码哈希**；
  - **`ateng-solid-ext-auth-mfa-auth`**（挂 `bootstrap` + `cloud-auth` + 独立可裁剪薄桥接 `ExtAuthMfaDubboReferenceConfiguration`）：绝对无库，承载 `MfaAuthChallengeEvaluator`、`MfaAuthGrantHandler`（`grantType="mfa"`）、Redis 挑战令牌状态机及强制首绑端点 `/admin/ext/auth-mfa/setup/**`；
  - **`ateng-solid-ext-auth-mfa-storage`**（挂 `bootstrap` + `cloud-system` + 独立可裁剪薄桥接 `RemoteMfaCredentialDubboFacade`）：
    - 独立双库 Flyway（`ext_auth_mfa`，顺位 **`140`**，历史表自动免租户）独占 **`ext_user_mfa`**（`BaseLogicEntity` + `TenantAware<Long>`，`uk_ext_user_mfa_user_deleted`，`totp_secret` 标注 `@FieldEncrypt`）与 **`ext_user_mfa_recovery`**（`BaseIdEntity` + `TenantAware<Long>`，核销走原子条件更新 `UPDATE ... SET used = 1 WHERE id = ? AND used = 0` 防并发双花）；
    - 同事务监听 `UserDeletedEvent` 自动清理停用用户 MFA 记录；**在存储切片进程内直接完成 TOTP 验码/防重放与恢复码核销**（TOTP 密钥零跨服透传），并承载个人与管理端界面接口。
- **登录挑战、正交范围、强制策略与防死锁流**：
  - 用户启用 MFA 后默认覆盖所有一阶段登录方式（`password` / `sms` / `email` / `social`），暴露 `ateng.solid.ext.auth-mfa.exempt-grant-types`（默认 `[]`）允许按需豁免外部可信 IdP；
  - 二阶段统一走唯一入口 **`POST /admin/auth/login`**（`grantType = "mfa"`、`extras: { challengeToken, code, method }`，若源自社交绑定则安全接续原 `socialBindTicket`），通过 `[B54]` 原子核销后合流进入唯一 `postAuthenticateHooks ➔ issueAdminSession ➔ 登录审计`；
  - 支持 `ateng.solid.ext.auth-mfa.enforce-policy`（默认 `OPTIONAL`，可选 `SUPER_ADMIN_ONLY` / `ALL_USERS`）；命中强制策略却尚未绑定时返回 `mfaSetupRequired=true` 与 `SETUP` 态挑战令牌，引导用户原地扫码确认并在同一入口完成首次绑定 + 返回一次性 8 组恢复码 + 签发会话，消除“未绑定进不去个人中心”死锁。
- **个人中心护栏、轻管理台与安全配额**：
  - 个人中心 `profile-tab` 严格锁定登录主体 `ownerTenantId` 与本人 `userId`（免疫超管跨租户观察态）；绑定采用“Redis 暂存 10m ➔ 6 位确认码激活 ➔ 一次性展示 8 组恢复码”两步防误绑；解绑/重置恢复码须校验当前 TOTP 或登录密码，命中强制策略时禁自助解绑；
  - 于 `1000 系统管理` 下独立幂等写入 **`54000 多因素认证`**（路由 `/ext/auth-mfa`，视图 `ext/auth-mfa/index`，权限 `ext:auth-mfa:{list,reset}`），双轨 1:1 对称；管理员重置强校验工作租户归属（普通租户禁越权重置超管）、写 `@OperateLog`、软删 `ext_user_mfa` 并**强退目标用户全部在线会话**；
  - 挑战令牌 TTL `5m`（`SETUP` `10m`），单令牌最多试错 **`5` 次**（Redis Lua 原子销毁）并同步计入 `101004` 防爆破锁；TOTP `6` 位 / `30s` / `±1` 步容差 + `>= 90s` 同时间步防重放；`prod` 缺 Redis 或无效 `@FieldEncrypt` 密钥启动 Fail-Fast。
- **网关路由与配额**：`solid-ext-auth-mfa-manage`（`/admin/ext/auth-mfa/{personal,admin}/**` ➔ `cloud-system`）与 `solid-ext-auth-mfa-setup`（`/admin/ext/auth-mfa/setup/**` ➔ `cloud-auth`，仅此入白名单并校验有效 `SETUP` 挑战令牌）；错误码 **`115000 ~ 115999`**、种子 **`54000 ~ 54999`**、默认开关 `ateng.solid.ext.auth-mfa.enabled=false`。

### 3.2 扩展 `ext-open-platform`（对外开放平台与出站 Webhook）

- **定名隔离、装配落位、`/open/**` 协议与零 Sentinel 双层限流**：
  - 正式定名为 **`ext-open-platform`**（与 Wave 1 `ext-openapi` 开发期接口文档彻底隔离，内部禁用 `OpenApi*` 命名）；单模块 **`ateng-solid-ext-open-platform`** 同源装配至 `bootstrap` + **`ateng-solid-cloud-system`**；Cloud 网关声明 **`solid-ext-open-platform-admin`**（`/admin/ext/open-platform/**` ➔ `cloud-system`，强制登录）与 **`solid-ext-open-platform-ingress`**（`/open/**` ➔ `cloud-system`，纳入 `[C14]` `anonymous-only-paths` 剥离客户端伪造头 + 禁止注入 `satoken-admin` 会话身份 + 签发 `Same-Token`）；
  - 入站开放 API 由路径级 `OpenPlatformAuthFilter`（有界 `1MB` 请求体缓存）+ `OpenPlatformScopeInterceptor` 执行 Fail-Closed 动态验签（首期收敛为 HMAC-SHA256 对称双密钥，`X-App-Key`、`X-Timestamp`、`X-Nonce`、`X-Signature`，100% 复用 `SignCanonicalUtil` 与 Redis Nonce Fail-Closed）、IP 白名单、`@OpenPlatformScope` + `@Anonymous` 授权（首期内置 `GET /open/v1/ping`，需 `open:ping:read`）及异步审计；**由全局唯一 `app_key` 反查权威 `app.tenantId` 覆写 `TenantContextHolder` 并显式校验租户可用性**（严禁信任外部 `X-Tenant-Id`，平台租户 `0` 应用不赋予隐式跨全租户特权）；未知 `AppKey` 扫描默认仅记结构化 WARN 不写库防打爆（`log-unknown-app=false`）；
  - 保持零 Sentinel 三壳极简拓扑，网关侧由 Redis `HeaderKeyResolver`（`[C15]`）全局防洪，下游基于 `RateLimiterStore` 支持按应用独立可配 `rate_limit_per_minute` 动态限流。
- **双密钥 `@FieldEncrypt` 轮换、弱关联 Webhook SSRF 硬防线与四表建模**：
  - 凭据使用 `ak_`/`sk_`/`whsec_` 前缀，`AppSecret` 与 `WebhookSecret` 主副列均标注 `@FieldEncrypt(failOnDecryptError = true)` + `StrictEncryptTypeHandler`（`60s` 本地缓存 + Redis Pub/Sub 集群驱逐），支持**主副双密钥宽限平滑轮换（`0/1h/6h/24h/72h`，默认 `24h`）与手动立即吊销副密钥**（出站附带 `t=...,v1=...,v0=...`）；仅创建或轮换时**一次性明文展示**，后续永久返回脱敏摘要且无二次解密接口；
  - `ext_open_webhook.app_id` 允许为空弱关联（禁用 App 不中断回调，软删 App 自动置空解绑）；内置 **`open.ping.test`** 与监听 `UserDeletedEvent` 的零 PII 骨架 **`system.user.deleted`**，业务事件在 `afterCommit` 异步首推，仅可重试失败（超时/网络/5xx/429）写入 `next_retry_time` 按阶梯（`10s ➔ 1m ➔ 5m ➔ 30m ➔ 2h` + Jitter，最多 `5` 次）由 `@Scheduled(15s)` + DB 原子 CAS（`PENDING_RETRY -> RETRYING` + `lock_until` 租约防节点宕机卡死）捞取，超限或不可重试 4xx/SSRF 直入 `DEAD_LETTER`（支持按原 `event_id` 与原报文不可变重放）；连续失败达 `10` 次自动置 **`CIRCUIT_OPEN`** 熔断，熔断期静默递增 `skipped_count` 防打爆日志表并采取人工重置恢复；测试推送（`is_test = 1`）不计入熔断计数且不入重试队列；**所有出站投递与后台测试推送 100% 经过 `[B52]` 全链路 SSRF 硬防线**（禁 3xx、DNS Pinning、禁内网/元数据 IP、`prod` 强制 HTTPS）；
  - 独立双库 Flyway（`ext_open_platform`，顺位 **`150`**，历史表自动免租户）独占简洁命名的 4 表：**`ext_open_app`**（`BaseFullEntity` + `uk_ext_open_app_key_deleted (app_key, deleted)` 全平台唯一）、**`ext_open_webhook`**（`BaseLogicEntity`）、**`ext_open_call_log`** 与 **`ext_open_webhook_log`**（均无软删、响应片段截断 `<= 4KB`、零请求体/签名明文、内置每日 `03:30` Redis 锁单点按 `30` 天留存每批 `1000` 条物理清理）。
- **管理台与配额**：`2000 基础配置` 下单一菜单 **`55000 开放平台`**（路由 `/ext/open-platform`，视图 `ext/open-platform/index`，`isTenantPackageGated=true`，权限 `ext:open-platform:{list,create,update,delete,rotate-secret,webhook,log}`），双轨 1:1 对称；错误码 **`116000 ~ 116999`**、种子 **`55000 ~ 55999`**、默认开关 `ateng.solid.ext.open-platform.enabled=false`；`prod` 缺 Redis / 非法加密密钥 / 允许非 HTTPS 或内网 Webhook 时启动 Fail-Fast。

### 3.3 扩展 `ext-screen`（实时数据大屏 / 监控看板）

- **实时通道与短票据双端点隔离**：
  - 后端单模块 **`ateng-solid-ext-screen`** 同源装配至 `bootstrap` + **`ateng-solid-cloud-system`**；依托 `[B57]`、`[C16]` 与解耦后的共享 `ateng-boot-realtime`，管理态 WS（`/admin/ext/screen/ws`）先调 `POST /admin/ext/screen/ws-ticket` 换取 `15s` 一次性 Redis 短票据（绑定 `userId`、`effectiveTenantId` 与 `scope=ADMIN`）再建连（消灭 URL 暴露长效 Token）；超管切顶部工作租户时前端强制断连重申请票据建连；
  - 免登录投屏走独立端点 `/public/ext/screen/**`（含 `/public/ext/screen/ws`），网关纳入 `[C14]` `anonymous-only-paths`，后端由 `ScreenShareTokenHandshakeProvider` 校验有效期/撤销态/可选口令，**仅锁定创建分享时所属单租户与该屏已发布指标**，禁止未授权 `groupId` 订阅。
- **白名单按需零空转推流、草稿/发布分离与分层双轨 UI**：
  - **严禁任意 SQL/SpEL**：所有卡片仅能绑定 `SolidMetricDataProvider` 注册的静态白名单 `metricCode`；采样前检查房间在线人数（`getClusterGroupMemberCount > 0`）做到**无人观看 0 查库 0 广播**，多人观看时多副本通过 Redis 短锁抢占单点采样，业务事件经 `ScreenMetricPublisher` 合流（`300ms~1s`）并借助 `[B57]` 预序列化推流；内置 3 个无副作用示例指标（`demo-metrics-enabled`，`prod` 默认关）；
  - 独立双库 Flyway（`ext_screen`，顺位 **`160`**）独占 2 表：**`ext_screen`**（`BaseFullEntity` + `uk_ext_screen_code_deleted`，`draft_schema_json` 与 `published_schema_json` 物理双列分离，服务端校验 JSON `<= 512KB`、卡片 `<= 50` 且全部命中白名单）与 **`ext_screen_share`**（`BaseLogicEntity`，仅存单向 `token_hash` 与加盐口令哈希，**撤销分享或下线大屏时经 `RealtimeTemplate` 即时踢断全部关联在线投屏 WS**）；
  - 锁定固定设计分辨率（默认 `1920x1080`）+ `ScaleBox` 等比缩放 + 24 列栅格 + 6 类标准卡片（`kpi`/`line`/`bar`/`pie`/`gauge`/`rank`）：自研端消费 `[U26]`~`[U28]` 承载完整拖拽编排设计器 + 实时运行态 + 投屏页；VBen 端遵循 `ADR-0010` 零引 `@atengk/*`/`gridstack`，复用内置 `echarts ^6.1.0` + 原生 CSS Grid + 轻量 `ScaleBox` & WS 适配器，承载列表管理（含 JSON 导入导出与分享管理）+ 与自研端像素级一致的只读实时运行态及公开投屏页。
- **双级开关、网关三路由与配额**：`ateng.solid.ext.screen.enabled=false` + `realtime-enabled=false`（关实时可降级 HTTP 轮询渲染大屏）；Cloud 网关声明 `solid-ext-screen-ws`（`order: -10`，`/admin/ext/screen/ws`）、`solid-ext-screen-public`（`order: -10`，`/public/ext/screen/**`）与 `solid-ext-screen`（`/admin/ext/screen/**`）；`2000 基础配置` 下 **`56000 实时大屏`**（种子 **`56000 ~ 56999`**，权限 `ext:screen:{list,create,update,design,publish,delete,share}`）；错误码 **`117000 ~ 117999`**；`prod` 开实时却缺 Redis 时启动 Fail-Fast。

### 3.4 扩展 `ext-message`（多通道消息模板与触达中心）

- **零强耦合、双壳协同开关与全量 DB `@FieldEncrypt`**：
  - 单模块 **`ateng-solid-ext-message`** 同源装配至 `bootstrap` + **`ateng-solid-cloud-system`**；不提前拆 `-api` 壳，通过 `ateng-solid-common` `MessageSendService` 暴露轻量编程式 SPI；与 `ext-auth-otp`（`cloud-auth` 静态低延迟认证发码）及 `ext-notice`（站内信公告，上下文刻意不含正文）维持 **`requiresExtensions: []` 100% 独立**；
  - 通过 `ExtMessageEnvironmentPostProcessor` 实现 `cloud-system` 与 `cloud-auth` 互不干扰的布尔 OR 底座开关收敛，全量业务渠道凭据强制入库加密托管（`@FieldEncrypt` 随机 IV），**严禁混读静态 YAML 或 `ateng-solid-common.yaml` 渠道配置**。
- **多租户隔离/兜底、`${var}` 防注入与三表台账**：
  - 默认严格租户自有渠道隔离，可选全局开关 `ateng.solid.ext.message.allow-platform-fallback=false` 回落平台默认渠道（`tenant_id = 0`），配额与发送流水始终记入发起租户；
  - 发送契约支持显式目标地址与基于 `RemoteUserService#listContactAddresses` 的内部受权 `userId` 解析，严禁在管理端 VO/日志暴露明文联系地址；
  - 全通道统一扁平 **`${var}`** 占位符（禁 `$!{var}` 裸输出与 `.` 反射路径），由 `[B53]` `TemplateRenderUtil` 执行分通道清洗与唯一后端权威预览接口 `POST /admin/ext/message/templates/preview`；双轨前端文本/Markdown 用 `white-space: pre-wrap`、HTML 邮件强制 `<iframe sandbox="">`；
  - 独立双库 Flyway（`ext_message`，顺位 **`170`**）独占 3 表：**`ext_message_channel`**（覆盖 `WECOM`/`DINGTALK`/`FEISHU`/`SMS`/`EMAIL`，编辑“留空不改、填写覆写 + Redis Pub/Sub 集群驱逐”，保存前连通性测试直调 `[B58]`/`[B59]`/`forDynamicAccount` 并记 `is_test = 1`）、**`ext_message_template`**、`ext_message_log`（无软删、`receiver_masked` 脱敏、`rendered_snippet <= 4KB`；人工重发仅限 `FAILED & retry_count < 3`，单批目标 `<= 100`；内置 `30` 天留存低峰清理）。
- **单菜单、路由与配额**：`solid-ext-message`（`/admin/ext/message/**` ➔ `cloud-system`，无白名单）；`2000 基础配置` 下单一菜单 **`57000 消息中心`**（含渠道配置/消息模板/发送记录三 Tab 与试发抽屉，种子 **`57000 ~ 57999`**，权限 `ext:message:{list,channel,template,send,log}`），双轨 1:1 完整对称（VBen 端零引 `@atengk/*` 对称实现变量 Chip 插入）；错误码 **`118000 ~ 118999`**、总开关 `ateng.solid.ext.message.enabled=false`；`prod` 缺 Redis / 无效 `@FieldEncrypt` 密钥 / 误开沙箱模式时启动 Fail-Fast。

---

## 4. 全局配额终审矩阵、共享依赖裁剪与 `e2e/` 验收矩阵

### 4.1 全局配额终审矩阵（均默认 `enabled=false`、`requiresExtensions: []`）

| 扩展 ID / 模块 | Cloud 归口与桥接 | 网关路由与匿名白名单 | 表 / Flyway / 菜单种子 | 错误码段 | 默认开关与 Compose 围栏 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **`auth-mfa`**<br>`ateng-solid-ext-auth-mfa-{api,auth,storage}` | `cloud-auth` + `cloud-system`<br>（+ 2 Cloud 薄桥接） | `solid-ext-auth-mfa-manage` (`/personal/**`, `/admin/**` ➔ `cloud-system`, 禁白名单)<br>`solid-ext-auth-mfa-setup` (`/setup/**` ➔ `cloud-auth`, 白名单仅此处) | `ext_user_mfa`, `ext_user_mfa_recovery`<br>Flyway `ext_auth_mfa` (`140`)<br>`1000` 下 **`54000 多因素认证`** (`54000~54999`) | `115000 ~ 115999` | `ateng.solid.ext.auth-mfa.enabled=false`<br>`EXT:AUTH_MFA_COMPOSE` |
| **`open-platform`**<br>`ateng-solid-ext-open-platform` | `cloud-system` | `solid-ext-open-platform-admin` (`/admin/ext/open-platform/**`)<br>`solid-ext-open-platform-ingress` (`/open/**`, `[C14]` 匿名清洗通道 + `[C15]` `HeaderKeyResolver`) | `ext_open_app`, `ext_open_webhook`, `ext_open_call_log`, `ext_open_webhook_log`<br>Flyway `ext_open_platform` (`150`)<br>`2000` 下 **`55000 开放平台`** (`55000~55999`) | `116000 ~ 116999` | `ateng.solid.ext.open-platform.enabled=false`<br>`EXT:OPEN_PLATFORM_COMPOSE` |
| **`screen`**<br>`ateng-solid-ext-screen` | `cloud-system` | `solid-ext-screen-ws` (`/admin/ext/screen/ws`, `order:-10`)<br>`solid-ext-screen-public` (`/public/ext/screen/**`, `[C14]`)<br>`solid-ext-screen` (`/admin/ext/screen/**`) | `ext_screen`, `ext_screen_share`<br>Flyway `ext_screen` (`160`)<br>`2000` 下 **`56000 实时大屏`** (`56000~56999`) | `117000 ~ 117999` | `ateng.solid.ext.screen.{enabled,realtime-enabled}=false`<br>`EXT:SCREEN_COMPOSE` |
| **`message`**<br>`ateng-solid-ext-message` | `cloud-system` | `solid-ext-message` (`/admin/ext/message/**`)<br>无匿名白名单 | `ext_message_channel`, `ext_message_template`, `ext_message_log`<br>Flyway `ext_message` (`170`)<br>`2000` 下 **`57000 消息中心`** (`57000~57999`) | `118000 ~ 118999` | `ateng.solid.ext.message.enabled=false`<br>`EXT:MESSAGE_COMPOSE` |

### 4.2 引用计数共享依赖裁剪边界与 Compose 围栏

1. **共享基础设施引用计数裁剪**：在 `scripts/customize/extensions-manifest.mjs` 与 `guards.mjs` 中建立共享宿主能力与依赖声明映射：
   - `ateng-boot-realtime` 归属共用扩展 `[notice, screen]`：仅当两者均被裁剪时方从 `bootstrap`/`cloud-system` `pom.xml` 与基线快照扣除；单裁任一方时另一方 `pom` 依赖、协同配置及双端代理均完好保留；
   - `ateng-boot-{sms,mail}` 归属共用扩展 `[auth-otp, message]`：解除 `auth-otp` 对全仓正则 `anchorsExclusionPatterns` 的独占假定，改为各自独立围栏块（`EXT:*_DEP` / `EXT:*_CFG` / `EXT:*_COMPOSE`）+ 共享底座按引用计数归零后清理。
2. **容器编排**：`deploy/compose/.env.example` 与 `compose*.yaml` 延续单套镜像内置官方扩展、运行期默认全 `false` 机制，新增 `SOLID_EXT_{AUTH_MFA,OPEN,SCREEN,MESSAGE}_ENABLED=false` 与 `SOLID_EXT_SCREEN_REALTIME_ENABLED=false` 并置于独立 `EXT:*_COMPOSE` 围栏内。

### 4.3 `e2e/` 双配置档与裁剪回归黑盒验收矩阵

| 验证配置档 | 核心验证目标与必备检查点 |
| :--- | :--- |
| **`ext=off`（纯内核零回归）** | `login-config` 无 MFA 元数据、个人中心无 MFA 页签、`1000`/`2000` 下无 `54000~57000` 菜单；`/open/**`、`/public/ext/screen/**`、`/admin/ext/{auth-mfa,open-platform,screen,message}/**` 均拒止/未挂载；第一阶段与 Wave 1/2 既有回归全绿。 |
| **`ext=on`（Wave 3 P0 全栈双端双态）** | ① **`ext-auth-mfa`**：RFC 6238 TOTP 生成验码、防同时间步重放、恢复码单次防双花、5 次错误触发挑战销毁 + `101004` 锁号、强制首绑 `mfaSetupRequired` 防死锁流程、管理员重置 `@OperateLog` + 强退全在线会话；<br>② **`ext-open-platform`**：`/open/**` 顺带 `satoken-admin` 零身份泄漏 & 忽略伪造 `X-Tenant-Id` & 校验租户可用性、单应用动态限流、未知 `AppKey` 默认不写库、主副密钥宽限轮换与立即吊销、SSRF 内网/3xx 阻断、`afterCommit` 事件 + 租约 CAS 重试 + 不可变死信重放 + 10 连败 `CIRCUIT_OPEN` 静默计数与人工重置恢复；<br>③ **`ext-screen`**：`notice`+`screen` 四态共存、`15s` 短票据 WS 建连 & Query 脱敏、演示指标实时合流推流、超管切租户 WS 强制重连、免登录投屏只读校验 + 撤销分享即刻踢断 WS、VBen 只读运行态与自研设计器同源 JSON 像素对齐；<br>④ **`ext-message`**：与 `auth-otp` 单体/Cloud 双壳共存零互锁、保存前试发 `is_test=1`、`${var}` 防注入与 `<iframe sandbox="">` 权威预览、人工重发 `<3` 次限制、多租户隔离/平台兜底开关与防暴写清理。 |
| **`customize.sh --mode full` 裁剪回归** | 重点验证单独裁剪 `notice`（保留 `screen`）、单独裁剪 `auth-otp`（保留 `message`）、两者成对全裁剪、以及物理裁剪 `ext-auth-mfa` 三切片 + 2 薄桥接下 `guards.mjs` 零误报、双端四合一与全套 ArchUnit 100% 通过。 |

---

## 5. 三大底座通用新建与增强台账（21 项已建单清单）

严格遵守 [`ADR-0004`](../adr/0004-foundation-driven-framework-coevolution.md) 与 [`foundation-first-gate.md`](../agents/foundation-first-gate.md)，以下 **21 项** 均保持 100% 脱离上层项目约定，已向对应上游仓库正式提交通用增强/建仓 Issue（外部三底座源码当前保持零修改）：

### 5.1 `atengk/ateng-boot`（11 项：`B51` ~ `B61`）

| 编号 | 模块 / 类型 | 服务扩展 | 上游 Issue | 核心通用契约与改造摘要 |
| :---: | :--- | :--- | :---: | :--- |
| **`B51`** | **`ateng-boot-mfa`**（新建模块） | `ext-auth-mfa` | [`#1218`](https://github.com/atengk/ateng-boot/issues/1218) | 纯 JDK RFC 6238 TOTP（常量时间比对/可配偏移）、RFC 3986 安全 `otpauth://` URI、一次性恢复码生成/哈希校验、`MfaReplayGuard` Redis Lua 防重放（`63001~`） |
| **`B52`** | **`ateng-boot-webhook`**（新建模块） | `ext-open-platform` | [`#1219`](https://github.com/atengk/ateng-boot/issues/1219) | 标准事件信封、双密钥轮换 HMAC 头（`t=...,v1=...,v0=...`）、全链路 SSRF 硬防线（禁 3xx/DNS Pinning/剥离内部头/强超时截断）、Jitter 退避与死信回调 SPI（`64001~`） |
| **`B53`** | `ateng-boot-core`（增强） | `auth-mfa`, `open-platform`, `message` | [`#1220`](https://github.com/atengk/ateng-boot/issues/1220) | RFC 4648 `Base32Util`、`NetUtil.isInternalOrReservedAddress(InetAddress)` SSRF 地址判别、零依赖扁平 `${var}` 分通道防注入 `TemplateRenderUtil` |
| **`B54`** | `ateng-boot-satoken`（增强） | `auth-mfa`, `screen` | [`#1221`](https://github.com/atengk/ateng-boot/issues/1221) | `TempTokenHelper` 原子 `consumeTempToken` + `ChallengeTokenHelper`（Redis Lua 原子计数、满试错上限自动销毁、成功即原子消费） |
| **`B55`** | `ateng-boot-web`（增强） | `open-platform`, `message` | [`#1222`](https://github.com/atengk/ateng-boot/issues/1222) | `@ApiSign` 禁 `"default"` 回退/自定义头名/`401`-`403`/Nonce Fail-Closed/`OpenSignPrincipal` & Scope SPI；`@RateLimiter(HEADER)`；`ProductionSanityChecker` 纯 DB 短信免假警与邮件沙箱巡检 |
| **`B56`** | `ateng-boot-http`（增强） | `open-platform` | [`#1223`](https://github.com/atengk/ateng-boot/issues/1223) | 客户端/选项 opt-in 禁 3xx 重定向（`followRedirects=false`）、自定义安全 `DnsResolver` 钩子及显式关闭内部上下文头外泄 |
| **`B57`** | `ateng-boot-realtime`（增强） | `screen` | [`#1224`](https://github.com/atengk/ateng-boot/issues/1224) | 复合握手鉴权链、多 WS 端点、WS 短票据原语、租户同步与子协议防凭证回显、`RealtimeGroupAuthProvider`、预序列化群播、时间窗合流（Coalescing）与慢连接降级丢帧 |
| **`B58`** | `ateng-boot-notification`（增强） | `message` | [`#1225`](https://github.com/atengk/ateng-boot/issues/1225) | 直传 `NotificationChannel` 发送重载、注册表静/动分离 + `BoundedLruMap` + TTL + Redis 集群驱逐广播、分布式 `AlertStormSuppressor`、省略假官网卡片链接与 `<@all>` 过滤 |
| **`B59`** | `ateng-boot-sms`（增强） | `message` | [`#1226`](https://github.com/atengk/ateng-boot/issues/1226) | `SmsTemplate#sendWithChannel` 临时渠道直发、纯 DB `SmsChannelProvider` 下 `prod` 启动放行、`DailyBudgetBreaker` 分 `scope` 租户/渠道日预算隔离 |
| **`B60`** | `ateng-boot-mail`（增强） | `message` | [`#1227`](https://github.com/atengk/ateng-boot/issues/1227) | `MailAccountRegistry` 动态 LRU 补充可配 TTL 淘汰及跨节点 `RedisMailAccountEvictBroadcaster` 驱逐广播 |
| **`B61`** | `observability`, `mybatis-plus`（增强） | `message` | [`#1228`](https://github.com/atengk/ateng-boot/issues/1228) | 发信健康探针 opt-in `ignore-when-empty`（纯动态返回 `UP`）及 `EncryptTypeHandler` opt-in `failOnDecryptError` 防密钥错配静默返密文 |

### 5.2 `atengk/ateng-cloud`（4 项：`C14` ~ `C17`）

| 编号 | 模块 / 类型 | 服务扩展 | 上游 Issue | 核心通用契约与改造摘要 |
| :---: | :--- | :--- | :---: | :--- |
| **`C14`** | `ateng-cloud-gateway`（增强） | `open-platform`, `screen` | [`#215`](https://github.com/atengk/ateng-cloud/issues/215) | `SaTokenGatewayFilter` 新增 `anonymous-only-paths`：剥离外部伪造头并签发 `Same-Token`，但强制跳过 `populateAuthHeaders` 禁混入主会话身份 |
| **`C15`** | `ateng-cloud-gateway`（增强） | `open-platform` | [`#216`](https://github.com/atengk/ateng-cloud/issues/216) | 新增请求头限流 `HeaderKeyResolver`；加固 `GatewaySignGuardFilter` 禁静态 `"default"` 回退、自定义头名、规范 `401`/`403` 与透传钩子 |
| **`C16`** | `ateng-cloud-gateway`（增强） | `screen` | [`#217`](https://github.com/atengk/ateng-cloud/issues/217) | `GatewayQuerySanitizer` 脱敏 `satoken`/`ticket`/`ws_ticket` 等、握手期核销一次性 WS 短票据还原身份与切换租户、`GatewayCryptoFilter` 绕行 `Upgrade: websocket` 及暴露大帧配置 |
| **`C17`** | `ateng-cloud-sentinel`（备选通用增强） | 底座通用扩展 | [`#218`](https://github.com/atengk/ateng-cloud/issues/218) | `AtengRequestOriginParser` 新增可配 `origin-headers` 列表解耦外部应用头提取（`ateng-solid` 维持零 Sentinel 三壳 ArchUnit 不变） |

### 5.3 `atengk/ateng-ui`（6 项：`U24` ~ `U29`）

| 编号 | 包 / 类型 | 服务端 | 上游 Issue | 核心通用契约与改造摘要 |
| :---: | :--- | :--- | :---: | :--- |
| **`U24`** | `@atengk/element-plus`（新组件） | 自研端 `auth-mfa` | [`#395`](https://github.com/atengk/ateng-ui/issues/395) | 纯受控分段 OTP 输入组件 `AtengOtpInput`（可配位数、跳格、整串粘贴、`numeric`/`alphanumeric` 恢复码模式、`one-time-code`） |
| **`U25`** | `@atengk/barcode-vue`（子路径解耦） | 自研端 `auth-mfa` | [`#396`](https://github.com/atengk/ateng-ui/issues/396) | 拆分轻量 `./qrcode` 导出入口仅依赖 `qr-code-styling`，将 `jsbarcode` 与 `html5-qrcode` 剥离根强依赖 |
| **`U26`** | `@atengk/core`, `@atengk/vue`（增强） | 自研端 `screen` | [`#397`](https://github.com/atengk/ateng-ui/issues/397) | `WebSocketClient` 兼容 `event` 字段、抖动重连、自动复订与 rAF 批刷；修复 `useWebSocket` 注入 `authManager`/`tenantManager` 与 `destroy()` 清理 |
| **`U27`** | `@atengk/grid-layout-vue`（增强+新组件） | 自研端 `screen` | [`#398`](https://github.com/atengk/ateng-ui/issues/398) | 补齐 `props.layout` 监听与 `scaleRatio` 坐标系矫正；包内新增导出 `AtengScaleBox` 与零 `gridstack` 原生 CSS Grid `AtengGridReadonlyRenderer`（`./readonly`） |
| **`U28`** | `@atengk/echarts-vue`（增强） | 自研端 `screen` | [`#399`](https://github.com/atengk/ateng-ui/issues/399) | 高频实时增量预设（`notMerge: false, lazyUpdate: true`）、定长时序滑窗缓冲器与内置透明底大屏深色主题 `ateng-screen-dark` |
| **`U29`** | `@atengk/core`, `@atengk/element-plus`（可选新组件） | 自研端 `message` | [`#400`](https://github.com/atengk/ateng-ui/issues/400) | 纯 TS 模板变量工具域 `template` 与 `< 15KB` 零 TipTap/Monaco 重依赖 `<AtengTemplateEditor>`（VBen 端保持模块内 1:1 对称手写） |

---

## 6. 下游实施顺位（`Spec 8A ➔ 8B ➔ 8C ➔ 8D`）、P1 毕业衔接与发版锁版硬门禁

1. **`Spec 8A` — `ext-auth-mfa`（首波推进）**：
   - **前置底座准入**：须待 **`B51`**（`ateng-boot-mfa`）、**`B53`**（`Base32Util`）、**`B54`**（`ChallengeTokenHelper`）在 `ateng-boot dev` 闭环并刷新 `-SNAPSHOT`，以及 **`U24`** / **`U25`** 在 `ateng-ui` 发布（或 `yalc` 联调就绪）；同步落地 `AuthChallengeEvaluator`、`AdminLoginVO` 增量字段、VBen `reportNotice`/`clearNotice` 补齐与 `ext-auth-mfa-{api,auth,storage}` 三切片全链路。
2. **[`Spec 8B` — `ext-open-platform`](./phase2-wave3-spec8b-open-platform.md)（第二波推进 · 已落地闭环）**：
   - **前置底座准入**：须待 **`B52`**（`ateng-boot-webhook`）、**`B53`**（`NetUtil` SSRF 判别）、**`B55`**（`@ApiSign` + `RateLimiterStore`）、**`B56`**（`ateng-boot-http` 禁 3xx/Safe DNS/禁头部透传）与 **`C14`** / **`C15`** 在 `ateng-boot` / `ateng-cloud` `dev` 闭环刷新 `-SNAPSHOT`。
3. **[`Spec 8C` — `ext-screen` + `ateng-boot-realtime` 解耦与共享引用计数裁剪](./phase2-wave3-spec8c-screen-and-realtime-decouple.md)（第三波推进 · 规格已定稿）**：
   - **前置底座准入**：须待 **`B57`**（`ateng-boot-realtime`）、**`B54`**（短票据核销）、**`C14`** / **`C16`**（`ateng-cloud-gateway` WS 链路加固）与 **`U26`~`U28`** 就绪；同步完成 `ateng-boot-realtime` 从 `ext-notice` 解耦、`extensions-manifest.mjs`/`guards.mjs` 共享依赖引用计数裁剪升级、双端 Docker Nginx/Vite WS 代理放行及分层双轨实时大屏。
4. **[`Spec 8D` — `ext-message` + `ateng-boot-{sms,mail}` 解耦与共享引用计数裁剪](./phase2-wave3-spec8d-message-center.md)（第四波推进 · 规格已定稿）**：
   - **前置底座准入**：直接复用 `Spec 8C` 落地的共享底座引用计数裁剪机制，并须待 **`B53`**（`TemplateRenderUtil`）、**`B55`**（`ProductionSanityChecker`）、**`B58`**（`ateng-boot-notification`）、**`B59`**（`ateng-boot-sms`）、**`B60`**（`ateng-boot-mail`）及 **`B61`** / **`U29`** 就绪。
5. **P1 梯队毕业节奏与发版锁版硬门禁**：
   - 总路线图 [`#190`](https://github.com/atengk/ateng-solid/issues/190) 保持 `OPEN`，P1（`ext-task-center`、`ext-workflow`、`ext-audit-diff`、`ext-sso-server`）与 P2 暂不预先拆建工单，待 Wave 3 (P0) 收口后由项目维护者决定何时开启 P1；
   - 严格遵守 [`foundation-first-gate.md`](../agents/foundation-first-gate.md)：`dev` 分支允许依赖底座 `-SNAPSHOT` / `yalc` 推进编码、验证与关单；**任何向 `main` 合入与正式发版前，必须待 `ateng-boot`、`ateng-cloud`、`ateng-ui` 发布递进正式版本并回写锁版配置**。
