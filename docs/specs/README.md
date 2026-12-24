# 全端架构蓝图与工程规范索引 (Specs)

本目录收录跨端共用的系统级蓝图、契约参考与底座演进跟踪清单。

| 文档 | 核心内容 | 适用角色 |
| :--- | :--- | :--- |
| [首期 MVP 架构与领域蓝图](./mvp-architecture-and-domain-blueprint.md) | 首期精简技术栈与底座模块范围、二期延后边界、后端基础模块与数据表域归属、前后端联调拓扑（`Spec 5` 演进为 5 模块共享核 + 单体壳 + Cloud 三壳见后端 Spec 5） | 架构师、全端开发、AI Agent |
| [第二阶段演进战略与首波可插拔扩展架构蓝图](./phase2-pluggable-extensions-blueprint.md) | 第二阶段战略原则、9 项全链路可插拔扩展规范、Wave 1（`ext-file` / `ext-notice` / `ext-openapi` B1）全栈落地方案、远期多端防埋坑契约、Compose/E2E 双态矩阵与底座 `B35`–`B44` 准入门禁 | 架构师、全端开发、AI Agent |
| [第二阶段 Wave 2 可插拔扩展架构蓝图](./phase2-wave2-extensions-blueprint.md) | Wave 2 范围收敛（`ext-auth-otp` / `ext-auth-social` / `ext-job-local`，裁出 `ext-job-snail`）、6 项共享内核深接缝（含 `login-tab` 第 4 壳位）、全局配额、`Spec 7A ~ 7C` 实施顺位、E2E 增量矩阵与底座 `B38`/`B39`/`B45`–`B47` 提单台账 | 架构师、全端开发、AI Agent |
| [Wave 2 · Spec 7A：认证共享内核深接缝与双通道验证码登录 (`ext-auth-otp`)](./phase2-wave2-spec7a-auth-seam-and-otp.md) | `common`/`auth`/`system-api` 深接缝、`112001~112009` 错误码、`OtpCodeStore` Lua 状态机、双通道发信与 `prod` Fail-Fast 护栏、双轨 `login-tab`、自研端 `guards.ts` 修复、Manifest/Compose 围栏与 `T1~T6` 工单 | 全端开发、代码评审、AI Agent |
| [Wave 2 · Spec 7B：平台级轻量定时任务与执行日志管理 (`ext-job-local`)](./phase2-wave2-spec7b-job-local.md) | `RemoteTenantService#listAvailableTenantIds`、双库平台无租户表与 `53000~53006` 种子、`114001~114012` 错误码、`SolidLocalJobHandler` 白名单与 `STATIC`/`DYNAMIC` 分层、异步微批日志与单源 ANSI 两步清理、单开关预处理、双轨“单主表 + 三弹层”及 `T1~T6` 工单 | 全端开发、代码评审、AI Agent |
| [Wave 2 · Spec 7C：社交 OAuth2 / OIDC 登录与账号绑定 (`ext-auth-social`)](./phase2-wave2-spec7c-auth-social.md) | `UserDeletedEvent` 同库清理、`ext.auth.social.{api,auth,storage}` 三切片与 `cloud-system` 零密钥边界、7 平台 `(external_scope, external_user_id)` 归一、单源配置桥接 + `B50` 动态回调、`SocialTicketStore` + `sessionStorage` 回流 `/login`、`113001~113012`、`prod` 6 项熔断、本地 RS256 OIDC Mock E2E 及 `T0~T6` 工单 | 全端开发、代码评审、AI Agent |
| [第二阶段 Wave 3 (P0) 可插拔扩展与三大底座共建架构蓝图](./phase2-wave3-p0-extensions-blueprint.md) | Wave 3 P0 四项扩展（`ext-auth-mfa` / `ext-open-platform` / `ext-screen` / `ext-message`）完整架构蓝图、6 项共享内核深接缝、共享底座协同收敛与引用计数裁剪、`Spec 8A ~ 8D` 实施顺位、全局配额矩阵（`54000~57999`、`115000~118999`）及三大底座 21 项新建/增强台账（`B51~B61`、`C14~C17`、`U24~U29`） | 架构师、全端开发、AI Agent |
| [Wave 3 · Spec 8A：TOTP 多因素认证与一次性恢复码 (`ext-auth-mfa`)](./phase2-wave3-spec8a-auth-mfa.md) | `AuthChallengeEvaluator` 前置短路、`AdminLoginVO` 增量挑战与 `preservedExtras`、`ext.auth.mfa.{api,auth,storage}` 三切片进程内零密钥跨服核验、`StrictEncryptTypeHandler`、强制首绑闭环与 `mfa:<userId>` 双轨防爆破、`54000~54002` 种子、`115001~115014` 错误码、双轨 `login-challenge` 壳位及 `T0~T6` 工单 | 全端开发、代码评审、AI Agent |
| [Wave 3 · Spec 8B：对外开放平台与出站 Webhook (`ext-open-platform`)](./phase2-wave3-spec8b-open-platform.md) | `ext-open-platform` 定名与 `ext-openapi` 彻底隔离、路径级 Fail-Closed `/open/**` 守卫（`@OpenPlatformScope` + `@Anonymous` + 单应用 `RateLimiterStore`）、多租户可用性不变量、双密钥宽限轮换与 Pub/Sub 驱逐、Webhook 弱关联 + 租约 CAS 重试 + 熔断静默计数 + 不可变重放、`55000~55007` 种子、`116001~116020` 错误码、双轨四 Tab 管理台及 `T0~T6` 工单 | 全端开发、代码评审、AI Agent |
| [Wave 3 · Spec 8C：实时数据大屏 (`ext-screen`) 与共享实时底座解耦及引用计数裁剪](./phase2-wave3-spec8c-screen-and-realtime-decouple.md) | `ateng-boot-realtime` 从 `ext-notice` 解耦与双扩展幂等 OR 推导、`SHARED_FOUNDATION_ASSETS` 引用计数裁剪模型、`anonymous-only-paths` + 下游 `rtkt_` 同源 WS 核销、两步解锁投屏（`meta -> unlock`）与 `share:{shareId}` 跨节点瞬断、屏幕级群组订阅 + 白名单 5 形态指标 + 去重单点采样合流、`56000~56007` 种子、`117001~117020` 错误码、双轨同构画布及 `T0~T7` 工单 | 全端开发、代码评审、AI Agent |
| [Wave 3 · Spec 8D：多通道消息模板与触达中心 (`ext-message`) 与共享短信/邮件底座解耦](./phase2-wave3-spec8d-message-center.md) | `MessageSendService` 轻量编程 SPI、`RemoteUserService#listContactAddresses` 受权解析（`<= 100`）、`ateng-boot-{sms,mail}` 从 `ext-auth-otp` 解耦与幂等 OR 推导 + `SHARED_FOUNDATION_ASSETS` 引用计数裁剪、`extmsg:` 动静隔离、双列严格加密渠道、官方域名白名单+SSRF 防线、仅 `SMS`/`EMAIL` 显式 `platform_shared` 防串群、`${var}` 防注入权威预览、不可变重发台账、`57000~57005` 种子、`118001~118022` 错误码、双轨三 Tab 管理台及 `T0~T7` 工单 | 全端开发、代码评审、AI Agent |
| [第二阶段 Wave 3 (P1) 可插拔扩展与三大底座共建架构蓝图](./phase2-wave3-p1-extensions-blueprint.md) | Wave 3 P1 四项扩展（`ext-task-center` / `ext-workflow` / `ext-audit-diff` / `ext-sso-server`）完整架构蓝图、7 项共享核与双轨前端最小接缝（含 `'oper-log-detail'` 第 6 壳位与 `meta.allowZeroMenuAuth`）、`Spec 9A ~ 9D` 实施顺位、全局配额矩阵（`58000~61999`、`119000~122999`）及三大底座 18 项新建/增强建单台账（`B62~B70`、`C19~C21`、`U31~U36`） | 架构师、全端开发、AI Agent |
| [Wave 3 · Spec 9A：异步任务中心与大数据导入导出 (`ext-task-center`)](./phase2-wave3-spec9a-task-center.md) | `common/spi/task` 轻量任务 SPI（3 纯枚举 + `Noop` + `AsyncTaskFinishedEvent`）、`RemotePermissionService#checkActorExecution` 零密文复核、`ext_async_task` 单表与 `58000~58002` 种子、`119001~119018` 错误码、三模上传一步消费安全闸、受控临时文件写产物、`sys_user` 万级 `PARTIAL_COMMIT` 导入与流式《纠错清单.xlsx》、跨实例取消与两类孤儿自愈、`03:45` 三级清理 + `B67` 编程式兜底、双轨 `header-right`（`order: 15`）抽屉 / `sys_user` 双模式接入及 `T0~T6` 工单 | 全端开发、代码评审、AI Agent |
| [Wave 3 · Spec 9B：字段级数据变更 Diff 审计 (`ext-audit-diff`)](./phase2-wave3-spec9b-audit-diff.md) | `common/spi/audit` 纯 Java 声明式 SPI 与 `Noop` 退避、单模块双态同源与单开关联动、双库 Flyway `200` 与 `ext_audit_diff` 单表（`biz_label` + `SMALLINT operate_type`）、`60000~60001` 种子、`121001~121006` 错误码、落盘保真/出参归并集合芯片、三道永久不可逆防线（含 `SysConfigDiffFieldRedactor`）与重名菜单上下文译文、8 大治理域（10 项 `bizType`）及个人中心 `ownerTenantId` 隔离、`isTenantPackageGated=true` 与全量留痕正交、只读 4 端点、`03:50` 清理 + 按需 `ProdFailFastGuard`、双轨第 6 核心壳位 `'oper-log-detail'` 静默双门控与双向 `?traceId=` 闭环及 `T0~T6` 工单 | 全端开发、代码评审、AI Agent |
| [Wave 3 · Spec 9C：企业统一身份源 OAuth 2.0 / OIDC 1.0 Core IdP (`ext-sso-server`)](./phase2-wave3-spec9c-sso-server.md) | `common/spi/auth` `AuthPostLogoutHook` 双域触发、`RemoteUserService#getOidcUserClaims` 轻量按需解密、`ext-sso-server-{api,auth,storage}` 三切片零私钥跨服架构、双库 Flyway `210` 三表（`ext_sso_{client,jwk_key,user_consent}`）与 `61000~61007` 三段式种子、`122001~122020` 错误码、`ownerTenantId` 强绑定与 `isTenantPackageGated=false`、SPA `/sso/consent` 两阶段 `req1 ➔ req2` 桥接（含 `REAUTH_REQUIRED`/`prompt=none` 边界）、方案 A Claims + 4 标准 Scope、统一 Pub/Sub 热同步 + `B71` 跨租户登出定位、双态路径级动态 CORS 投影、网关 4 路由（`anonymous-only-paths`）与 `prod` 6 项 Fail-Fast、双轨零菜单三处门禁解封 + `/403` 双出口 + 极简三 Tab 及 `T0~T6` 工单 | 全端开发、代码评审、AI Agent |
| [Wave 3 · Spec 9D：轻量审批工作流 (`ext-workflow`)](./phase2-wave3-spec9d-workflow.md) | `common/spi/notice` 站内通知 SPI 下沉、`RemoteRecipientService` 部门负责人与多级汇报线契约、`ext-workflow-{api,workflow}` 双模块与 `120001~120025` 错误码、单轨双库 Flyway `190` 8 表（7 张底座引擎表承接 `VARCHAR(64)` 租户 + 第 8 表 `ext_wf_attachment` `tenant_id BIGINT` `DRAFT➔BOUND` 防嫁接）、`59000~59401` 一级目录与精简 6 权限、跨租户观察态隔离与多视角读侧 `HIDDEN` 仲裁、全 7 类选人租户/在职/候选池守卫（`skipSelf`/`skipEmptyUpward` + `FAIL_FAST` 默认）、14+3 规范表单发布强校验、内置 `workflow_amount_risk_tag` 与 2 套只读预设模板、Cloud 网关 `solid-ext-workflow` 与分段拆包分层双轨前端（自研全屏设计器 + VBen JSON 导入导出/纯 SVG 运行态）、`B72` 底座准入及 `T0~T6` 工单 | 全端开发、代码评审、AI Agent |
| [第二阶段 Wave 3 (P2) 可插拔扩展与三大底座共建架构蓝图](./phase2-wave3-p2-extensions-blueprint.md) | Wave 3 P2 四项扩展（`ext-ai` / `ext-document` / `ext-i18n` / `ext-pay`）完整架构蓝图、4 项共享核 SPI 与第 7 核心壳位 `'login-header-right'`、前后端共享引用计数（`document` 与 `barcode-qrcode`）、`Spec 10A ~ 10D` 实施顺位、全局配额矩阵（`62000~65999`、`123000~126999`、`68001~68999`）及三大底座 24 项新建/增强建单台账（`B73~B86`、`C22~C25`、`U38~U43`） | 架构师、全端开发、AI Agent |
| [Wave 3 · Spec 10A：统一商业支付中心 (`ext-pay`)](./phase2-wave3-spec10a-pay.md) | `common/spi/pay` 门面与 `OpenWebhookEventDescriptor`（3 项标准事件）、严禁跨租户 `platform_shared` 与 `extpay:t{tenantId}:{merchantCode}` 隔离、PKCS#8/PEM 强校验与模式切换清理、停用保在途闭环与有流水禁删、防重付/单订单锁防超退无长事务三段式、高熵 `notifyToken` 单入口原生 ACK 与网关 `crypto/sign` 父键出围栏解耦、`MOCK` HMAC 验签、三源统一 `PayBillParser` 不可变对账、双库 Flyway `250`（6 表）、`65000~65011` 种子、`126001~126022` 错码、`barcode-qrcode` 前端共享计数、双轨 1:1 管理端与 `T0~T6` 工单 | 全端开发、代码评审、AI Agent |
| [Wave 3 · Spec 10B：文档模板套打与 PDF 治理 (`ext-document`)](./phase2-wave3-spec10b-document.md) | `common/spi/document` 门面、禁 `SpringEL` 与 `sealId` 防 SSRF 模板引擎、模板可平台共享/克隆而视觉印章严禁共享且个人印章绝对隐私与 `UserDeletedEvent` 清理、6 步固定安全治理管道与独立高危 `DECRYPT`、大 PDF 三模上传一步消费、同步（`<=20`）/可选异步（`<=200` 禁口令）批量套打、加固可选 Gotenberg 一步转 PDF、6 分层前缀与 `03:55` 三档正交清理（含 `B67` 兜底）、零凭据同源预览流（含 `C24` 栅格页图）、双库 Flyway `230`（3 表）、`63000~63012` 种子、`124001~124022` 错码、提前升格 `SHARED_FOUNDATION_ASSETS` (`document`, `owners: ['ai', 'document']`)、双轨 4 Tab 与 `T0~T6` 工单 | 全端开发、代码评审、AI Agent |
| [Wave 3 · Spec 10C：企业动态多语言国际化治理 (`ext-i18n`)](./phase2-wave3-spec10c-i18n.md) | `common/spi/i18n`、`ext-i18n-runtime` 零 DB/零 RPC + 只读 L2 防空哨兵投毒 + `cloud-system` 启动预热广播、零改核表 DDL 读侧拷贝不污染 `DictDataCache`、`isTenantPackageGated=false` 与 `64002` `platform_only=1`、物理删除还原基线、`UI` 命名空间隔离与强 `ETag`/`304`、`64000~64009` 种子、`125001~125016` 错码、第 7 核心壳位 `'login-header-right'`、双轨原地热切与 `T0~T6` 工单 | 全端开发、代码评审、AI Agent |
| [Wave 3 · Spec 10D：AI 知识库与企业助手 (`ext-ai`)](./phase2-wave3-spec10d-ai.md) | `common/spi/ai`、只写掩码 + SSRF 双检 + 已存探活、`ext_ai_model`/`ext_ai_prompt` 共享边界与多行版本化、`db`/`milvus` 双模有界检索 + 异构多库 RRF/Rerank + `index_version` 原子重建、助手×知识库可见性交集防御、首帧 `meta` + 跨节点流取消 + DB 唯一真源上下文、无软删物理配额表与脱敏只读审计、对称文档底座 OR 推导与锁死全局 Milvus 单集合、双库 Flyway `220`（10 表）、`62000~62503` 种子、`123001~123026` 错码、双轨 5 子页与 `T0~T6` 工单 | 全端开发、代码评审、AI Agent |
| [第三阶段：移动端小程序 (`ateng-solid-mp`) 与 C 端双层扩展架构蓝图](./phase3-mobile-mini-program-blueprint.md) | **已审定定稿**：`ateng-solid-mp`（`unibest` Detach 仅留 `mp-weixin + h5` + `Wot UI v2` + `UnoCSS` + `28002`，`Spec 11C` M0 建仓）、`ext-member`（三切片零密钥、Flyway `260` 3 表、`66000~66999`、`127000~127999`）+ `ext-mall`（Flyway `270` 9 表、`67000~67999`、`128000~128999`、弱耦合 `PayGatewayService` SPI、`60s` DB 扫表 + 读写侧惰性拦截超时关单）、底座 `B90`（`#1285`）/`B91`（`#1286`）/`C26`（`#227`）已建单台账及 `Spec 11A~11D` 实施顺位 | 架构师、全端开发、AI Agent |
| [第三阶段 · Spec 11A：内核多端安全接缝与 C 端会员底座 (`ext-member`)](./phase3-spec11a-security-seam-and-member.md) | **已完成（`T0~T6` 全栈实现、裁剪清册与文档收口；按 `/implement-fast` 尚待运行全量离线测试）**：`satoken-app` + `sa-token.dynamic-active-timeout` 跨网关长会话、`B91`/`C26` `/app/**` 匿名租户放行与停用租户 `101005` 实时熔断、`ext-member-{api,auth,storage}` 三切片零密钥、`ateng.boot.wechat.mp` 联动推导、Flyway `260` 3 表（含无软删身份表与确定性手机号精确检索）及 `66000~66205` 种子、`127001~127023` 错码、独立/平台聚合路由真值表、双轨 2 页、`EXT:MEMBER_COMPOSE` 围栏与 `sms-mail` 三方引用计数裁剪 | 全端开发、代码评审、AI Agent |
| [底层基础设施待增强清单](./foundation-enhancements-checklist.md) | `ateng-boot`（`B1`–`B89` 已锁版 `1.2.2`，第三阶段 `B90` `#1285` / `B91` `#1286` 已于 `dev` 闭环并刷新本地 `1.2.3-SNAPSHOT` 就绪）、`ateng-cloud`（`C1`–`C25` 已锁版 `1.2.0`，第三阶段 `C26` `#227` 已于 `dev` 闭环并刷新本地 `1.2.1-SNAPSHOT` 就绪）与 `ateng-ui`（`U0`–`U48` 已锁版 `1.2.0`）底座 Issue 状态与解锁门禁 | 底座维护者、开发启动前自检 |
| [第一阶段编码开工准入检查表](./phase1-coding-readiness-checklist.md) | 跨端 1:1 终审汇总、`V1.0.1` 种子核对表、`Spec 1 ~ Spec 4` 门禁、双模本地联调冒烟规程与编码工单总导航表 | 全端开发、代码评审、AI Agent |
| [跨端通信协议与数据契约](../agents/contracts.md) | 统一响应信封、6 位分段错误码、雪花 `string` 主键、`tenant_id BIGINT`、`/admin/**` 路由与权限/Excel 协议唯一真源 | 全端开发、代码评审、AI Agent |
| [编码规范、架构拆解与注释准则](../agents/coding-standards.md) | 公共提取阶梯、大类/大文件拆分线、设计模式选型、事务防 N+1 与文档/逻辑注释规范 | 全端开发、代码评审、AI Agent |
| [脚手架脱壳定制与 AI Agent 二开交接设计规格](./scaffold-customization-spec.md) | 概念分层、集中式品牌单源、零依赖内置脱壳引擎（`full`/`brand` 双档与三拓扑）、AI 上下文双态切换、防呆门禁与 M1~M5 实施验收矩阵 | 架构师、全端开发、二开用户、AI Agent |
| [VBen 生态版管理后台架构蓝图 (`admin-web-vben`)](./admin-web-vben-blueprint.md) | 正式落地参考：双轨平行管理端边界、VBen v5 + `antdv-next` 精简裁剪矩阵、`/admin/**` 零侵入适配、`28001` 端口与 M0~M2 已落地/M3 待演进路线图 | 架构师、前端开发、AI Agent |
| [VBen 生态版管理后台详细实施规格与工单拆解](./admin-web-vben-spec.md) | 正式落地基线：仓级治理矩阵、`LICENSE`+`NOTICE`、HTTP 4 段拦截链、7 步切租户时序、双向图标/字典适配与 M0~M2 闭环 / M3 脱壳适配演进项 | 架构师、前端开发、AI Agent |

## 第一阶段产品需求文档 (PRD) 与高保真交互原型

- **设计系统与全站交互规范**：
  - [Precision Slate & Cobalt 设计系统规范](./prd/design-system.md)
  - [第一阶段总览与全站交互规范](./prd/00-overview-and-ux-standards.md)
- **分域产品需求文档（PRD）**：
  - [01 · 认证登录、工作台、个人中心与在线会话 PRD](./prd/01-auth-and-workspace.md)
  - [02 · 组织架构与 RBAC 权限管理 PRD](./prd/02-org-and-rbac.md)
  - [03 · SaaS 多租户与租户套餐管理 PRD](./prd/03-tenant-and-package.md)
  - [04 · 静态枚举、动态字典、系统参数与审计日志 PRD](./prd/04-enum-dict-config-audit.md)
- **底座一手调研基线与交互原型套件**：
  - [`ateng-boot:1.2.0` 一手源码调研与约束报告](./prd/_research/boot-1.2.0-constraints.md) · [`ateng-boot:1.2.1-dev` 工程化约束专项调研](./_research/boot-1.2.1-engineering-constraints.md) · [第二阶段 `ateng-boot 1.2.1` 扩展底座能力调研](./_research/phase2-boot-1.2.1-extension-capabilities.md)
  - [`ateng-cloud:1.1.0/dev` 与 `ateng-boot:1.2.1-SNAPSHOT` 兼容矩阵与微服务接缝调研](./_research/cloud-1.1.1-and-boot-1.2.1-compatibility-matrix.md) · [第二阶段双轨插拔、脱壳与 Cloud 约束调研](./_research/phase2-pluggable-wiring-and-cloud-constraints.md)
  - [第二阶段 Wave 2 任务调度与 SnailJob `1.10.0` 专项调研](./_research/phase2-wave2-job-and-snailjob-capabilities.md) · [第二阶段 Wave 2 认证底座与 7 平台接缝调研](./_research/phase2-wave2-auth-otp-social-seams.md)
  - [Wave 3 P0 认证安全（`ext-auth-mfa`）与开放平台（原 `ext-open` / 现 `ext-open-platform`）底座调研](./_research/phase2-wave3-p0-mfa-and-open-foundations.md) · [Wave 3 P0 实时大屏（`ext-screen`）三底座与网关穿透调研](./_research/phase2-wave3-p0-screen-realtime-foundations.md) · [Wave 3 P0 多通道消息中心（`ext-message`）底座与多壳边界调研](./_research/phase2-wave3-p0-message-center-foundations.md)
  - [Wave 3 P1 异步任务中心（`ext-task-center`）三底座流式 Excel 与存储调研](./_research/phase2-wave3-p1-task-center-foundations.md) · [Wave 3 P1 轻量审批工作流（`ext-workflow`）三底座与双轨编排调研](./_research/phase2-wave3-p1-workflow-foundations.md) · [Wave 3 P1 字段级变更 Diff 审计（`ext-audit-diff`）三底座调研](./_research/phase2-wave3-p1-audit-diff-foundations.md) · [Wave 3 P1 企业统一身份源（`ext-sso-server`）三底座 OAuth2/OIDC 调研](./_research/phase2-wave3-p1-sso-server-foundations.md)
  - [Wave 3 P2 AI 知识库与企业助手（`ext-ai`）三底座多模型/RAG/SSE 流调研](./_research/phase2-wave3-p2-ai-foundations.md) · [Wave 3 P2 文档模板套打与 PDF 治理（`ext-document`）三底座渲染/盖章/预览调研](./_research/phase2-wave3-p2-document-foundations.md) · [Wave 3 P2 企业动态多语言国际化（`ext-i18n`）新建底座与双轨接缝调研](./_research/phase2-wave3-p2-i18n-foundations.md) · [Wave 3 P2 统一商业支付中心（`ext-pay`）三底座渠道托管与防伪回调调研](./_research/phase2-wave3-p2-pay-foundations.md)
  - [`@atengk/{core,vue,element-plus}@1.1.0` 组件能力调研报告](./prd/_research/ui-1.1.0-capabilities.md) · [`@atengk/element-plus` 布局覆写与 TS 严格模式调研](./_research/ui-1.1.1-layout-and-ts-constraints.md)
  - [第一阶段高保真可交互 HTML 原型套件索引](../prototypes/phase1/README.md)（主总装入口：[`index.html`](../prototypes/phase1/index.html)）

## 子仓库专职设计规范入口

- **后端设计规范与决策（独立仓库 `ateng-solid-server`）**：
  - [后端 ADR 看板](../../ateng-solid-server/docs/adr/README.md)
  - [Spec 5 微服务双态共存架构蓝图](../../ateng-solid-server/docs/specs/spec5-cloud-coexistence-blueprint.md)
  - [Spec 5 微服务双态共存详细实施规格](../../ateng-solid-server/docs/specs/spec5-cloud-coexistence-spec.md)
  - [数据库建模与 Flyway 迁移规范](../../ateng-solid-server/docs/specs/database-and-flyway-spec.md)
  - [认证会话、RBAC 与 `@DataScope` 数据权限规范](../../ateng-solid-server/docs/specs/auth-rbac-and-datascope-spec.md)
  - [管理端接口契约与业务错误码明细规范](../../ateng-solid-server/docs/specs/api-and-error-codes-spec.md)
  - [工程配置基线与 ArchUnit 架构守卫规格](../../ateng-solid-server/docs/specs/configuration-and-archunit-spec.md)
  - [系统域核心引擎、并发导入、存储缓存与离线测试契约](../../ateng-solid-server/docs/specs/system-engines-and-testing-spec.md)
- **前端设计规范与决策（独立仓库 `ateng-solid-admin-web`）**：
  - [前端 ADR 看板](../../ateng-solid-admin-web/docs/adr/README.md)
  - [前端工程结构、路由权限与样式混用规范](../../ateng-solid-admin-web/docs/specs/frontend-architecture-and-conventions.md)
  - [前端页面视图、动态路由与 Store 契约规格](../../ateng-solid-admin-web/docs/specs/views-and-routes-spec.md)
- **VBen 生态版前端设计规范与决策（独立仓库 `ateng-solid-admin-web-vben`）**：
  - [VBen 前端 ADR 看板](../../ateng-solid-admin-web-vben/docs/adr/README.md)
  - [VBen 架构与适配层规范](../../ateng-solid-admin-web-vben/docs/specs/vben-architecture-and-adapters-spec.md)
  - [VBen 路由、视图、权限与 Store 契约](../../ateng-solid-admin-web-vben/docs/specs/views-and-routes-spec.md)
