# 第四阶段详细实施规格 — Spec 12A：后端原生 App 最小增量、双端支付修复与双轨管理端同步

> **文档状态**：`已定稿 · 待审定拆单执行`（追踪规格单：[`atengk/ateng-solid#360`](https://github.com/atengk/ateng-solid/issues/360)；依据 [`AGENTS.md`](../../AGENTS.md) 重型任务门禁；上游底座 [`B92` `#1291`](https://github.com/atengk/ateng-boot/issues/1291) 与 [`B93` `#1292`](https://github.com/atengk/ateng-boot/issues/1292) 已在 `ateng-boot dev` 闭环并无痕刷新至本地 `1.2.3-SNAPSHOT` 验真就绪，合入 `main` 与正式发版前须锁回正式版本号）。
>
> **上游蓝图、ADR 与领域真源**：
> - [第四阶段跨平台原生 App 架构总蓝图](./phase4-app-blueprint.md)
> - [`ADR-0014`（跨平台原生 App 架构与最小后端增量决策）](../adr/0014-cross-platform-native-app-architecture.md)
> - [`ADR-0015`（社交登录三切片与双扩展共享 `ateng-boot-social` 演进注记）](../../ateng-solid-server/docs/adr/0015-ext-auth-social-three-slice-and-identity-architecture.md)
> - [`ADR-0028`（C 端会员底座架构与原生 App 增量演进注记）](../../ateng-solid-server/docs/adr/0028-ext-member-architecture.md)
> - [跨端通信协议与数据契约规范](../agents/contracts.md) · [底层零补丁与跨仓联调门禁 SOP](../agents/foundation-first-gate.md) · [底层基础设施待增强清单](./foundation-enhancements-checklist.md)
> - [第四阶段后端与底座接缝一手源码调研](./_research/phase4-app-backend-and-foundation-seams.md)

---

## 1. 问题陈述 (Problem Statement)

第三阶段已交付面向微信小程序与 H5 的 40 项 `/app/**` C 端接口契约，其中 34 项可被第四阶段 Flutter 原生 App（Android + iOS）零改造复用，但当前后端与双轨管理后台在支撑原生 App 真实上线与双应用商店过审时仍存在五类明确阻塞：

1. **多端终端建模与路由写死微信小程序**：`ext-member` 多处硬编码仅接受 `WECHAT_MP` 渠道，独立品牌白标 App 无法经服务端强制锁定归属租户（同时 `X-App-Id` / `X-App-Key` 已被网关开放平台占用，无法直接复用）。
2. **缺少原生双商店过审刚性合规能力**：后端尚未提供微信 App 原生登录、Sign in with Apple 对等原生登录（Apple Guideline 4.8）、C 端第三方身份绑定/解绑（含防自我锁死底线）、即时自助账号注销与在途交易阻断（Apple Guideline 5.1.1(v)）及商店合规三态版本更新引导。
3. **双端商业支付存在三项生产级缺陷与体验缺口**：同租户同一微信商户号无法兼顾小程序 `JSAPI` 与原生 App `APP` 两个不同 `appId`；支付宝统一下单误传 RFC3339 过期时间导致网关拒单且 `H5` 场景错映为 `PAGE`；商城订单同渠道跨交易场景（如 `WECHAT_PAY:JSAPI` 切至 `WECHAT_PAY:APP`）重拉支付漏关旧支付单；收银台缺少当前租户可用支付渠道明细探测。
4. **共享社交底座与微服务边界需显式收敛**：`ext-member-storage`（部署于单体与 `cloud-system`）接入 `ateng-boot-social` 后，会与 B 端 `ext-auth-social-auth` 共享同一底座自动装配开关（其默认 `matchIfMissing = true`），若缺乏统一对称推导与 `cloud-system` `prod` 安全熔断，将导致关闭态误装配或暴露高危默认社交端点。
5. **双轨管理后台缺失对应治理面**：自研管理端（`ateng-solid-admin-web`）与 VBen 生态端（`ateng-solid-admin-web-vben`）尚未支持四渠道终端应用动态配置、App 版本发布 CRUD 治理、会员四渠道身份标签展示与微信商户附加 App 支付 `appId` 配置。

---

## 2. 整体方案 (Solution)

在不破坏既有微信小程序 40 项 `/app/**` 契约、不新增独立扩展模块、维持 Cloud 精简三壳（`gateway` / `auth` / `system`）与 `cloud-auth` 零库零密钥红线的前提下，分五个协同面一次性补齐后端最小增量与双轨管理端 1:1 治理能力：

1. **共享内核与多端标识协议（`ateng-solid-common`）**：新增无冲突多端客户端标识头常量（`X-Client-App-Id` / `X-Client-Channel` 及可选 `X-App-Platform` / `X-App-Version`，100% 兼容 `X-Mp-App-Id`）、纯 Java 会员注销阻断口 `MemberAccountDeletionGuard` SPI，以及 `PayGatewayService#listAvailableChannels` 轻量只读探测契约。
2. **会员底座四渠道、合规注销与三态版本发布（`ext-member-{api,auth,storage}`）**：
   - 双库 Flyway 顺延至 `V1.0.2`（`V1.0.1` 已被菜单图标修正占用），新增 `ext_member_app_version` 表、`ext_member_identity.revoke_token` 严格加密列及 `66300 ~ 66304` 版本发布确定性种子；
   - 开放 `WECHAT_MP` / `WECHAT_APP` / `APPLE` / `MOBILE_APP` 四渠道终端配置与路由解析，依托底座 `B93` 实现微信 App 登录（同租户 `union_id` 归并小程序会员）、Sign in with Apple 原生登录（RS256 JWKS 验签 + `.p8` ES256 `refresh_token` 换取与注销吊销）；
   - 落地 C 端身份列表/绑定/解绑（冲突拒绝不合并 + 最后可用登录凭证底线 + 解绑 Apple 尽力吊销）、即时自助注销（分已绑手机登录态短信码与纯三方 15 分钟近期设备重认证两轨、SPI 阻断在途交易、匿名软删主表 + 物理清身份 + 全端强退 + 清旧头像 + 吊销 Apple 令牌）以及三态版本检查；
   - 通过最低优先级共享默认属性源 `atengSolidSharedSocialDefaults` 实现 `ateng-boot-social` 双扩展对称布尔 OR 推导，并在 `prod` 补齐社交高危开关与非生产离线替身端点覆写强熔断。
3. **双端支付共存修复与收银台探测（`ext-pay` + `ext-mall`）**：依托底座 `B92` 在微信商户公开配置增补可选 `appPayAppId` 实现单商户双 `appId` 复用；修复支付宝 `timeExpire` 格式与 `H5` 场景映射；利用只读本地查单零 DDL 修复 `ext-mall` 跨 `tradeScene` 重拉支付漏关旧单问题；实现 `ext-mall` 的 `MemberAccountDeletionGuard` 并在结算预览与订单详情透出 `availablePayChannels`。
4. **安全护栏与微服务三壳/网关同步**：三处对称追加 3 个新增匿名端点至白名单（MVC 安全拦截器、网关本地 YAML 与 Nacos 模板），扩展 Dubbo 远程门面与双层 ArchUnit / 错误码号段守卫。
5. **双轨管理端 1:1 同步**：在 `ateng-solid-admin-web` 与 `ateng-solid-admin-web-vben` 同步补齐 `66200` 终端应用四渠道表单、`66300` 版本发布管理 CRUD 页面、`66100` 四渠道展示标签与 `ext-pay` 微信商户 `appPayAppId` 表单项。

---

## 3. 用户故事 (User Stories)

### 3.1 C 端消费者（原生 App / 小程序跨端会员）
1. 作为独立品牌原生 App 消费者，我希望冷启动时无需手动输入门店编码，由 App 携带客户端标识自动锁定品牌租户并获取可用登录与商城能力，从而获得纯净的白标体验。
2. 作为平台聚合原生 App 消费者，我希望在允许切换门店的模式下自由浏览不同商家租户，并借助平台共享的微信 App / Apple 凭据无缝登录落入当前门店会员体系。
3. 作为同时使用微信小程序与原生 App 的消费者，我希望在同门店使用微信 App 登录后经由 `union_id` 自动归并到同一会员档案，从而共享昵称、手机号、购物车、订单与收货地址。
4. 作为 iOS 原生 App 消费者，我希望能够使用 Sign in with Apple 登录，在首次授权时将系统提供的姓名保存为默认昵称，且不强制锁死绑定手机号即可正常使用与浏览。
5. 作为 iOS 或 Android 消费者，我希望在多台设备并行登录同一会员账号时，各设备会话互不干扰、按真实设备类型（`APP-IOS` / `APP-ANDROID` 等）清晰记录，单端登出不影响其他端。
6. 作为已登录消费者，我希望在「账号与安全」页面查看已绑定的正式外部渠道列表与是否允许解绑的状态，而不暴露敏感的 `openId`、`unionId` 或内部令牌。
7. 作为已登录消费者，我希望在个人中心自愿补绑微信 App 或 Apple 身份；若该外部账号已绑定同门店其他会员，系统明确拒绝并提示冲突，绝不静默合并两人的账户与订单。
8. 作为已登录消费者，我希望能够解绑不再使用的第三方登录方式；但当它是我账号中最后一种正式可用登录方式时，系统必须拦截解绑以防止账号自我锁死。
9. 作为已绑定 Apple 登录的消费者，当我解绑 Apple 身份或注销账号时，我希望系统自动尽力向 Apple 吊销我的授权令牌，保障隐私与 Apple 商店合规。
10. 作为希望彻底注销账号的消费者，如果我已绑定手机号，我希望只有本人登录态下经本人已绑手机号短信验证码核验后才能执行即时注销，防止他人匿名冒用或发短信骚扰。
11. 作为未绑定手机号的纯微信/Apple 登录消费者，当我发起注销时，如果当前设备令牌并非最近 15 分钟内刚完成登录认证，我希望系统要求先重新登录再确认注销，以防设备借出被误删号。
12. 作为存在待付款、待发货、已发货订单或进行中售后单据的消费者，当我尝试注销账号时，我希望系统明确阻断并告知具体在途原因，待交易或售后完结后再允许注销。
13. 作为无在途交易且通过二次认证的消费者，我希望注销操作即时生效——个人资料被匿名化、原手机号与第三方身份立即可释放、全端会话立即下线，未来重新登录视为全新会员账号。
14. 作为原生 App 消费者，我希望冷启动与手动检查更新时收到准确的三态提示（已是最新 / 可选升级 / 强制升级），并通过系统外链前往合规应用商店或官方页面，且聚合 App 切换门店不会误触发错误的版本弹窗。
15. 作为原生 App 商城买家，我希望在结算确认页与订单收银台仅看到当前门店真实启用且可用的支付渠道（微信支付 / 支付宝 / 非生产模拟支付），避免点选未配置商户的通道报错。
16. 作为原生 App 商城买家，我希望用微信 App 支付或支付宝 App 支付完成实物订单付款，且支付宝支付过期时间被准确识别不拒单。
17. 作为跨端买家，如果我在微信小程序拉起微信 `JSAPI` 支付后未付款，随后转到原生 App 对同一笔订单改用微信 `APP` 支付，我希望系统先安全核查并关闭旧支付单再发起新支付，避免产生并发双付风险。

### 3.2 租户与平台运营管理员（双轨管理端）
18. 作为平台或租户管理员，我希望在「会员中心 ➔ 终端应用配置（`66200`）」中新增与维护 `WECHAT_MP`、`WECHAT_APP`、`APPLE`、`MOBILE_APP` 四类终端应用，表单按渠道动态展示所需字段与说明。
19. 作为管理员，我希望配置 Apple 登录时通过清晰的结构化输入框录入 `Team ID`、`Key ID` 与 `.p8` 私钥（支持全空仅验签或三项全填完整启用注销吊销，拒绝半成品提交），且私钥仅写不回显、编辑留空自动保留原密文。
20. 作为管理员，我希望配置 `MOBILE_APP` 逻辑外壳时无需填写任何第三方密钥，仅决定租户归属与是否开启平台共享（仅平台租户 `0` 允许共享）。
21. 作为管理员，我希望终端应用列表仅对微信小程序行展示「探活」与「生成小程序码」操作，避免对其他渠道误操作报错。
22. 作为平台或独立品牌商家管理员，我希望在「会员中心 ➔ 版本发布（`66300`）」中按 `ANDROID` / `IOS` 维护应用版本号、递增构建号、最低支持构建号、更新日志与合规商店链接，并一键发布或下线。
23. 作为管理员，我希望系统禁止直接删除处于已发布状态的版本（必须先下线再删），防止误操作破坏线上强更基线，同时校验最低支持构建号不得高于当前构建号且下载链接仅允许安全白名单协议。
24. 作为客服或运营管理员，我希望在「会员中心 ➔ 会员管理（`66100`）」列表与详情抽屉中清晰辨识通过微信 App 或 Apple 注册/绑定的渠道中文标签，且接口严禁泄漏内部吊销令牌。
25. 作为支付运营管理员，我希望在同一微信直连商户配置中仅维护一套商户号、证书与私钥，通过填写可选的「App 支付附加 AppID」即可同时支撑微信小程序与原生 App 收单，无需重复录入两份商户密钥。

### 3.3 系统架构师与安全运维治理者
26. 作为架构师，我希望在单体与 Cloud 微服务双态下，`ateng-boot-social` 的启用状态由 `ext-member` 与 `ext-auth-social` 对称低优先级布尔 OR 自动推导，关闭双扩展时零误装配，开启任一扩展时无需人工维护重复环境变量，同时不阻塞下游二开显式覆写。
27. 作为安全运维人员，我希望 `cloud-auth` 始终坚守零数据库、零 ORM、零明文密钥红线，`cloud-system` 绝不包含 B 端社交静态密钥，且 `prod` Profile 启动期自动熔断任何高危社交默认控制器、自动签发、明文 OIDC 及非生产离线测试端点覆写。
28. 作为测试工程师，我希望后端在非生产环境提供受 `prod` 熔断保护的本地回环端点覆写能力，使单测与未来根仓黑盒 E2E 无需改动上游底座源码即可穿透真实微信 App 与 Apple 密码学协议栈。
29. 作为前端维护者，我希望自研管理端与 VBen 生态端在菜单、权限码、表单校验、掩码语义与三处治理面上保持 1:1 功能与契约对称，且两套前端之间零私有源码共享。

---

## 4. 实施决策 (Implementation Decisions)

### 4.1 共享内核最小增量（`ateng-solid-common`）
1. **无冲突多端客户端标识头常量（`SolidConstants`）**：
   - 保留既有 `MP_APP_ID_HEADER_NAME = "X-Mp-App-Id"`（100% 向下兼容）；
   - 新增：`CLIENT_APP_ID_HEADER_NAME = "X-Client-App-Id"`、`CLIENT_CHANNEL_HEADER_NAME = "X-Client-Channel"`、`APP_PLATFORM_HEADER_NAME = "X-App-Platform"`、`APP_VERSION_HEADER_NAME = "X-App-Version"`；严禁使用已被网关占用的 `X-App-Id` / `X-App-Key`。
2. **会员注销阻断口 SPI（`MemberAccountDeletionGuard`）**：
   - 纯 Java 接口（零 Web/ORM/扩展依赖），定义于公共 SPI 包下：
     - 方法：`MemberDeletionBlockResult checkCanDelete(Long tenantId, Long memberId)`（返回不可变记录 `record MemberDeletionBlockResult(boolean blocked, String reason)`，并提供静态工厂 `allowed()` / `blocked(String reason)`）；
   - `ext-member-storage` 通过 `ObjectProvider<MemberAccountDeletionGuard>` 按序遍历所有实现，命中任一 `blocked == true` 即终止注销并抛出 `127026 ACCOUNT_DELETE_BLOCKED`（携带具体可读 `reason`）；单裁 `ext-mall` 时容器无阻断实现自动放行。
3. **支付渠道可用性探测扩展（`PayGatewayService`）**：
   - 新增带默认退避的只读方法：
     - `default List<PayChannelType> listAvailableChannels(long tenantId)` ➔ 默认返回空不可变列表；
     - `default List<PayChannelType> listAvailableChannels(long tenantId, String merchantCode)` ➔ 默认委托或返回空列表，支持上游显式绑定指定商户编码时与实际下单路由保持 100% 同源。

### 4.2 双扩展共享 `ateng-boot-social` 与 `prod` 安全熔断
1. **依赖装配**：`ateng-solid-ext-member-storage` 新增 `ateng-boot-social` 依赖（消费 `B93` 的 `WechatOpenOAuthProvider`、`AppleOAuthProvider`、`SocialAppFactory` 链式 `SocialAppConfigProvider` 与 `SocialHttpClient`）；`ateng-solid-ext-member-auth` 与 `ateng-solid-cloud-auth` 严禁因本需求引入任何数据库或 C 端密钥依赖。
2. **对称低优先级布尔 OR 推导**：
   - `ExtMemberEnvironmentPostProcessor`（以及 `ext-auth-social-api` 侧对称环境处理器，均仅读纯字符串属性键、零跨扩展编译依赖）共同维护最低优先级默认属性源 `atengSolidSharedSocialDefaults`：
     - `ateng.boot.social.enabled = isTrue(ext-member.enabled) || isTrue(ext-auth-social.enabled)`（压制底座 `matchIfMissing = true`）；
     - 默认写入 `ateng.boot.social.controller.enabled = false` 与 `ateng.boot.social.session.auto-issue = false`；
   - 因属最低优先级默认源，下游 `biz-*` 或运维显式 YAML/环境变量可随时高优先级覆写（符合 `ADR-0015` 演进注记）。
3. **链式动态配置供给器隔离**：
   - `ext-member-storage` 注册 `@Order(Ordered.LOWEST_PRECEDENCE - 100)` 的 `DbMemberSocialAppConfigProvider implements SocialAppConfigProvider`；
   - 仅识别专属逻辑键前缀 **`extmember_social_t{tenantId}_{channelType}_{appId}`**（`channelType` 为 `WECHAT_APP` 或 `APPLE`），未匹配前缀一律返回 `null` 交由链条下一供给器（与 B 端 `SolidSocialAppConfigProvider` 命名空间彻底隔离）；
   - `WECHAT_APP` 映射为底座 `provider = "WECHAT_OPEN"`（`clientId = appId`、`clientSecret = appSecret`）；`APPLE` 映射为底座 `provider = "APPLE"`（`clientId = appId`、`AppleAppConfig` 装填 `teamId`/`keyId`/`privateKeyPem` 及非生产可选端点覆写）；
   - 后台编辑、启停、删除 `WECHAT_APP` / `APPLE` 客户端事务提交后，对称调用 `SocialAppFactory#unregisterAppRestClient(logicalKey)`（并在 `WechatMp` 路径保留原有 `WechatMpTemplate#evictConfig`）。
4. **非生产离线协议替身接缝与 `prod` 强熔断**：
   - `SolidExtMemberProperties` 新增仅供非生产联调/E2E 使用的受控配置：
     - `account-delete-reauth-window`（`Duration`，默认 `15m`，控制纯三方未绑手机注销近期重认证时效）；
     - `wechat-open-base-url`（`String`，默认空；非生产非空时在 `ext-member-storage` 自动装配阶段向 `SocialHttpClient` 挂载精准前缀 `urlRewriter`，仅将 `https://api.weixin.qq.com/sns/oauth2/` 与 `https://api.weixin.qq.com/sns/userinfo` 改写至目标回环基址，其余 URL 原样透传）；
     - `apple.{issuer-uri, jwks-uri, token-uri, revocation-uri}`（默认空回退 Apple 官方地址）与 `apple.allow-insecure-http`（默认 `false`）；
   - `ExtMemberStorageProdFailFastGuard` 在 `prod` Profile 下增补强制启动熔断：
     - 严禁 `ateng.boot.social.controller.enabled = true`、`ateng.boot.social.session.auto-issue = true`、`ateng.boot.social.oidc.allow-insecure-http = true`；
     - 严禁配置非空 `wechat-open-base-url`、任意非默认 `apple.*` 自定义端点或 `apple.allow-insecure-http = true`。
   - 同步修订 `CloudSystemExtAuthSocialAssemblyIntegrationTest` 断言：保持验证 `cloud-system` 零 B 端 `ext-auth-social` 静态 OAuth 密钥与 `ateng.boot.social.apps.*`，允许由 `ext-member-storage` 共享驱动的动态 `ateng-boot-social`。

### 4.3 数据建模与双库 Flyway `V1.0.2` 迁移（`ext_member`，顺位 `260`）
> **版本顺延说明**：因 `V1.0.1__ext_member_menu_icons.sql` 已存在于 `ext_member` 迁移目录，本次双库增量脚本严格对称命名为 **`V1.0.2__ext_member_native_app.sql`**（`mysql/` 与 `postgresql/` 同步维护，全表携带 `tenant_id BIGINT NOT NULL DEFAULT 0`，全部索引携带表简名前缀兼容 H2）。

1. **`ext_member_identity` 增量列**：
   - 新增 `revoke_token VARCHAR(1024) NULL`（仅存储经 `@FieldEncrypt(failOnDecryptError = true)` + `StrictEncryptTypeHandler` 加密后的 Apple `refresh_token`；严禁存微信 `session_key`；实体 `@ToString.Exclude` 排除出日志）。
2. **新增 `ext_member_app_version` 表（继承 `BaseLogicEntity implements TenantAware<Long>`）**：
   - 核心列：`id BIGINT`（雪花主键）、`tenant_id BIGINT NOT NULL DEFAULT 0`、`platform VARCHAR(16) NOT NULL`（`ANDROID` / `IOS`）、`version_name VARCHAR(32) NOT NULL`、`version_code INT NOT NULL`（正整数构建号）、`min_supported_code INT NOT NULL`（正整数最低兼容构建号，须 `<= version_code`）、`update_log VARCHAR(1000) NULL`、`download_url VARCHAR(512) NOT NULL`、`status TINYINT/SMALLINT NOT NULL DEFAULT 1`（`0 已发布` / `1 草稿或下线`，默认草稿防误发）、`publish_time DATETIME/TIMESTAMP NULL`、`remark VARCHAR(500) NULL`、标准审计列及 `deleted BIGINT NOT NULL DEFAULT 0`；
   - 索引：
     - `uk_ext_mem_ver_plat_code_del (tenant_id, platform, version_code, deleted)`（防软删唯一冲突）；
     - `idx_ext_mem_ver_tenant_plat_st (tenant_id, platform, status, version_code)`（加速版本检查取最大已发布记录）。
3. **确定性菜单与按钮权限种子（`66300 ~ 66304`，全量 `platform_only = 0`，幂等插入）**：

| ID | 父 ID | 类型 | 标题 | 路由路径 `path` | 组件 `component` | 图标 `icon` | 权限标识 `perms` |
| :---: | :---: | :---: | :--- | :--- | :--- | :--- | :--- |
| `66300` | `66000` | `C` | 版本发布 | `/ext/member/versions` | `ext/member/versions/index` | `UploadFilled` | `ext:member:version:list` |
| `66301` | `66300` | `F` | 新增版本 | `NULL` | `NULL` | `NULL` | `ext:member:version:create` |
| `66302` | `66300` | `F` | 编辑版本 | `NULL` | `NULL` | `NULL` | `ext:member:version:update` |
| `66303` | `66300` | `F` | 删除版本 | `NULL` | `NULL` | `NULL` | `ext:member:version:delete` |
| `66304` | `66300` | `F` | 发布与下线版本 | `NULL` | `NULL` | `NULL` | `ext:member:version:publish` |

### 4.4 四渠道客户端路由真值表与凭据解析规范
1. **支持渠道枚举**：`WECHAT_MP`、`WECHAT_APP`、`APPLE`、`MOBILE_APP`（创建后 `channelType` 与 `appId` 不可变，沿用全局 `(channel_type, app_id, deleted)` 唯一索引）。
2. **多端请求头归一规则**：
   - 若携带 `X-Client-App-Id`：渠道优先取 `X-Client-Channel`（归一化大写），未传时默认按 `MOBILE_APP` 解析；
   - 否则若携带历史头 `X-Mp-App-Id`（或 query/body `appId` 在既有小程序端点）：固定按 `WECHAT_MP` 解析，保持 100% 向下兼容；
   - 外壳路由裁决延续既有真值表：命中 `platform_shared = 0` 客户端即锁定 `STANDALONE` 与归属 `tenantId`（篡改 `X-Tenant-Id` 抛 `127008`）；命中平台租户 `0` 且 `platform_shared = 1` 客户端进入 `PLATFORM_AGGREGATED`（采纳合法 `X-Tenant-Id`，空回落 `0`）；未传客户端标识进入聚合/H5 兜底态；多租户下全部校验租户可用性（`101005`）与 `member` 套餐授权（`127023`）。
3. **`WECHAT_APP` / `APPLE` 登录与绑定凭据解析**：
   - 若请求显式提供该渠道 `appId`（Body `appId` 或头部 `X-Client-Channel = WECHAT_APP/APPLE`）：按 `(channelType, appId)` 精确 Fail-Closed 查询启用客户端（不存在 `127005`、停用 `127006`），并校验其归属 `effectiveTenantId`——**仅当外壳不处于 `STANDALONE` 态时**允许命中平台 `0` 且 `platform_shared = 1` 的共享客户端（独立品牌态跨租户引用直接抛 `127008`）；
   - 未显式提供渠道 `appId`（以及 `boot-config` 探测 `wechatAppEnabled` / `appleLoginEnabled`）：先查 `(effectiveTenantId, channelType, status = 0)` 中 `is_default = 1`（再退该租户最新启用记录）；**仅在非 `STANDALONE` 态**且目标门店未配私有凭据时，回落平台租户 `0` 的 `platform_shared = 1` 启用默认记录；**`STANDALONE` 独立品牌态严禁回落平台共享凭据**。
4. **后台 `66200` 终端应用结构化配置契约**：
   - 保留既有 `appSecret`（`WECHAT_MP` / `WECHAT_APP` 新增必填，编辑留空不改）；
   - 新增结构化字段：`appleTeamId`、`appleKeyId`（均存 `public_config_json` 并在 `MemberClientVO` 安全回显）、`applePrivateKeyPem`（`@ToString.Exclude`、`@Size(max = 4096)`，严格加密存入 `secret_config_json`，永不明文回显，`secretMasked` 呈现不可逆摘要如 `P8****已配置`）；
   - `APPLE` 三件套仅允许**全空**（仅 `identityToken` 登录模式，不可吊销）或**三项全填**（编辑态已存在私钥时允许留空 `applePrivateKeyPem` 保留原值），半成品提交直接抛 `127012 CLIENT_CONFIG_INVALID`；
   - `MOBILE_APP` 严禁传入密钥（后端强制落 `secret_config_json = "{}"`、`secretMasked = null`）；
   - `probe` 与 `qrcode` 端点与按钮仅对 `WECHAT_MP` 放行，其他渠道调用返回 `127012`。

### 4.5 新增与演进接口契约全集
> 所有 C 端 `/app/auth/**` 新增端点均遵循零密钥跨服模式（`ext-member-auth` ➔ `RemoteMemberAuthService` ➔ `ext-member-storage`），Cloud 态由 `RemoteMemberAuthDubboFacade` 1:1 透传；所有 `/app/member/**` 端点挂载 `@SaCheckLogin(type = "app")` 且严禁标注 `@Anonymous`。

#### A. C 端认证与版本入口（`/app/auth/**`，挂载于 `ext-member-auth`）

| 方法与路径 | 鉴权 | 核心请求参数与头 | 核心响应与行为契约 |
| :--- | :---: | :--- | :--- |
| `GET /app/auth/boot-config`（增量） | `@Anonymous` | `X-Client-App-Id` / `X-Client-Channel` / `X-Mp-App-Id` / `X-Tenant-Id` | 既有字段全部保留，增量返回 `wechatAppEnabled: boolean`、`appleLoginEnabled: boolean`（`wechatMpEnabled` 精确仅代表 `WECHAT_MP` 可用） |
| `POST /app/auth/wx-app/login`（新增） | `@Anonymous` | Header 多端头；Body `{ code, appId?, deviceType? }` | 调 `WechatOpenOAuthProvider#directExchangeUser` 换 `openId`/`unionId`/资料；按 `(WECHAT_APP, appId, openId) ➔ 同租户 unionId 归并 ➔ 新建`；首登采纳裁剪昵称（`<= 64`，空兜底 `微信用户_<openId末4位>`）与合法 `https://` 头像（`<= 512`）；`register_channel = WECHAT_APP`；签发 `satoken-app` 并写 `loginAtEpochSec` |
| `POST /app/auth/apple/login`（新增） | `@Anonymous` | Header 多端头；Body `{ identityToken, authorizationCode?, rawNonce?, nonce?, nickname?, appId?, deviceType? }` | 调 `AppleOAuthProvider#directExchangeUser` 验签并按需换 `refresh_token`；按 `(APPLE, appId, sub) ➔ 新建`（不与微信跨渠道归并）；首登采纳裁剪 `nickname`（空兜底 `Apple用户_<sub末4位>`），不存邮箱；刷新加密 `revoke_token`；`register_channel = APPLE`；签发 `satoken-app` 并写 `loginAtEpochSec` |
| `POST /app/auth/sms/send`（增量） | `@Anonymous` | Body `{ phone?, scene?: "LOGIN" \| "BIND_PHONE" \| "DELETE_ACCOUNT" }` | `DELETE_ACCOUNT` 场景强制当前请求已登录 `satoken-app`（否则 `401`），仅允许向当前登录会员库中已绑定手机号发码（`phone` 留空自动取本人已绑号，传入不匹配抛 `127004`；未绑手机抛 `127004`） |
| `POST /app/auth/sms/login` & `/mock/login`（增量） | `@Anonymous` | 新增支持多端头与 `X-App-Platform` | 统一设备类型推导：`body.deviceType ➔ X-App-Platform (ANDROID->APP-ANDROID, IOS->APP-IOS) ➔ 端点默认`（`wx-app`/`apple` 默认 `MOBILE-APP`、`sms` 默认 `H5`、`mock` 默认 `MOCK`）；`wx-mp/login` 保持 `MP-WEIXIN`；`issueAppSession` 统一写入 `terminalExtra("loginAtEpochSec", epochSec)` |
| `GET /app/auth/app-version/check`（新增） | `@Anonymous` | Header 多端头；Query `platform`（`ANDROID`/`IOS`）、`versionCode`（正整数） | 独立品牌态查归属租户 `T`，聚合态或无客户端头一律查平台租户 `0`；返回 `{ updateType: "UP_TO_DATE" \| "OPTIONAL" \| "FORCE", latestVersionName?, latestVersionCode?, minSupportedCode?, updateLog?, downloadUrl?, publishTime? }` |

#### B. C 端身份管理与即时自助注销（`/app/member/**`，挂载于 `ext-member-storage`，强制 `@SaCheckLogin("app")`）

| 方法与路径 | 核心请求参数 | 核心响应与业务不变量 |
| :--- | :--- | :--- |
| `GET /app/member/identities` | 无 | 返回当前会员正式外部渠道列表（`WECHAT_MP` / `WECHAT_APP` / `APPLE`，过滤 `MOCK`）：`[{ channelType, boundTime, lastLoginTime, unbindable }]`；严禁返回 `openId`、`unionId`、`revokeToken` |
| `POST /app/member/bind-wx-app` | `{ code, appId? }`（可配合多端头） | 换码校验；命中同租户他人 `openId` 或 `unionId` 抛 `127024 IDENTITY_ALREADY_BOUND`；命中本人幂等刷新时间；未绑定则新增 `WECHAT_APP` 身份行并返回最新身份列表 |
| `POST /app/member/bind-apple` | `{ identityToken, authorizationCode?, rawNonce?, nonce?, appId? }` | 验签并按需换 `refresh_token`；命中同租户他人 `sub` 抛 `127024`；命中本人幂等刷新时间与 `revoke_token`；返回最新身份列表 |
| `DELETE /app/member/identities/{channelType}` | 路径参数 `channelType`（仅允许 `WECHAT_MP` / `WECHAT_APP` / `APPLE`） | 未绑定抛 `127034`；校验解绑后剩余正式登录凭证数 `(phone != null ? 1 : 0) + 剩余正式渠道数 >= 1`，不足抛 `127025 CANNOT_UNBIND_LAST_CREDENTIAL`；物理删除当前会员该渠道身份行；若解绑 `APPLE` 且原行含 `revoke_token`，事务提交后尽力调 `AppleOAuthProvider#revokeToken`（失败仅记 WARN 不阻塞） |
| `POST /app/member/account/delete` | `{ smsCode?, confirmed: true }` | ① `confirmed` 须为 `true`；② 已绑手机：强校验 `smsCode` 并经 `MemberSmsOtpStore` 核销 `DELETE_ACCOUNT` 场景码（`127018`）；未绑手机：经 `LoginHelper.getTerminalInfo("app")` 校验当前令牌 `loginAtEpochSec` 距今 `<= account-delete-reauth-window`（默认 `15m`，超时抛 `127027 ACCOUNT_DELETE_REAUTH_REQUIRED`）；③ 遍历全部 `MemberAccountDeletionGuard`（任一阻断抛 `127026`）；④ 单事务内匿名化软删 `ext_member_user`（`phone=NULL`、`nickname="已注销用户"`、`avatar_url=NULL`、`gender=2`、`remark=NULL`、`status=1` + 逻辑删 `deleted=id`）并物理删除名下全部 `ext_member_identity`；⑤ 事务提交后全端强退 `LoginHelper.kickoutByLoginType("app", compositeLoginId)`、异步删旧私有头像、对留存 `revoke_token` 的 Apple 身份尽力调 `AppleOAuthProvider#revokeToken`（失败记 WARN 不回滚） |

#### C. 后台版本发布管理（`/admin/ext/member/versions/**`，挂载于 `ext-member-storage`）
- `GET /page`（`ext:member:version:list`）：按 `platform`、`status`、`keyword` 分页查询当前租户版本；
- `GET /{id}`（`ext:member:version:list`）：查询单条详情；
- `POST`（`ext:member:version:create` + `@OperateLog`）：新增版本（校验 `platform`、`versionCode > 0`、`minSupportedCode > 0`、`minSupportedCode <= versionCode`、`downloadUrl` 仅允许 `https://` / `itms-apps://` / `market://`、唯一冲突抛 `127030`，初始 `status = 0` 时写入 `publishTime`）；
- `PUT /{id}`（`ext:member:version:update` + `@OperateLog`）：编辑版本（保持唯一性与合法性校验）；
- `PUT /{id}/status`（`ext:member:version:publish` + `@OperateLog`）：发布（`0`，自动刷新 `publishTime`）或下线（`1`）；
- `DELETE /{id}`（`ext:member:version:delete` + `@OperateLog`）：逻辑删除；处于已发布态（`status = 0`）直接拒绝抛 `127029 VERSION_PUBLISHED_CANNOT_DELETE`。

#### D. `ext-member` 新增错误码明细（顺延 `127024 ~ 127034`）

| 错码 | 枚举常量 | 默认提示文案 |
| :---: | :--- | :--- |
| `127024` | `IDENTITY_ALREADY_BOUND` | 该第三方账号已被当前门店其他会员绑定 |
| `127025` | `CANNOT_UNBIND_LAST_CREDENTIAL` | 至少需保留一种可用登录方式，禁止解绑最后登录凭证 |
| `127026` | `ACCOUNT_DELETE_BLOCKED` | 存在未完结的在途交易或售后单据，暂不可注销账号 |
| `127027` | `ACCOUNT_DELETE_REAUTH_REQUIRED` | 为了保障账号安全，请重新登录后再执行注销操作 |
| `127028` | `APP_VERSION_NOT_FOUND` | 应用版本记录不存在 |
| `127029` | `VERSION_PUBLISHED_CANNOT_DELETE` | 已发布版本禁止直接删除，请先下线后再操作 |
| `127030` | `APP_VERSION_DUPLICATE` | 同一平台下的版本构建号已存在 |
| `127031` | `APP_VERSION_INVALID` | 应用版本参数或下载链接不合法 |
| `127032` | `APPLE_LOGIN_FAILED` | Apple 登录凭证校验失败 |
| `127033` | `WECHAT_APP_LOGIN_FAILED` | 微信 App 登录凭证校验失败 |
| `127034` | `IDENTITY_NOT_FOUND` | 未绑定该第三方渠道身份 |

### 4.6 `ext-pay` 与 `ext-mall` 支付修复及注销阻断实现
1. **微信单商户双 `appId` 复用（消费 `B92`）**：
   - `PayMerchantPublicConfig`（及对应管理端请求/VO）新增可选字段 `appPayAppId`（仅对 `WECHAT_PAY` 有效，长度与字符格式校验，非微信渠道自动置空）；
   - `PayGatewayServiceImpl` 发起 `WECHAT_PAY + PayTradeScene.APP` 统一下单时，若 `publicConfig.appPayAppId` 非空则写入 `UnifiedPayRequest#setAppId(appPayAppId)`，否则留空由底座自动回退主 `appId`；`JSAPI` / `NATIVE` / `H5` 继续走主 `appId`。
2. **修复支付宝 `timeExpire` 与 `H5` 场景错映**：
   - `PayGatewayServiceImpl` 构建 `UnifiedPayRequest.timeExpire` 时按渠道分支：`WECHAT_PAY` 用 RFC3339（`ISO_OFFSET_DATE_TIME`），`ALIPAY` 用 `yyyy-MM-dd HH:mm:ss`；
   - `toSdkTradeType` 拆分 `case H5 -> PayTradeType.H5;` 与 `case PC_PAGE -> PayTradeType.PAGE;`。
3. **动态可用支付渠道探测**：
   - `PayGatewayServiceImpl#listAvailableChannels(tenantId, merchantCode)` 在指定租户视图下查询启用态商户（`merchantCode` 非空则精确查该启用商户对应渠道；为空则查 `status = 0` 且 `is_default = 1` 的启用默认商户集合），按 `[WECHAT_PAY, ALIPAY, MOCK]` 固定顺序去重返回，生产环境且 `allowMockInProd = false` 时自动剔除 `MOCK`；
   - `MallOrderPreviewVO` 与 `MallOrderVO` 增补 `List<String> availablePayChannels`（空集合返回 `[]`）。
4. **跨 `tradeScene` 先查后关（零 `ext_mall` DDL 改动）**：
   - `MallOrderPayService#initiatePayWithinLock` 当订单已存在 `payOrderNo` 时：若渠道不同直接执行 `queryAndClosePayOrderSafely`；若渠道相同，先执行本地只读 `gateway.queryOrder(..., syncChannel = false)` 核对旧支付单——只要旧单状态非 `WAITING` 或旧单 `tradeScene != 本次 tradeScene`，即执行先查后关并用新幂等键重建支付单，杜绝小程序 `JSAPI` 与原生 App `APP` 交替发起导致并发双付；仅当 `(channel, tradeScene)` 均一致且仍为 `WAITING` 时幂等复用。
5. **`ext-mall` 会员注销阻断实现**：
   - 新增 `MallMemberAccountDeletionGuard implements MemberAccountDeletionGuard`，在目标租户下校验该会员是否存在未完结订单（`PENDING_PAY` / `PENDING_SHIP` / `SHIPPED`）或进行中售后（`APPLIED` / `APPROVED` / `REFUNDING`）；存在任一项即返回 `blocked(...)` 及明确中文提示（区分待处理订单与进行中售后）。

### 4.7 网关、安全拦截器与审计脱敏同步
1. **三处匿名排除路径 1:1 对称新增**：`/app/auth/wx-app/login`、`/app/auth/apple/login`、`/app/auth/app-version/check` 同步加入 `SolidSecurityWebMvcConfigurer` 排除列表、`ateng-solid-cloud-gateway` 本地 `application.yml` 及 `deploy/nacos/ateng-solid-cloud-gateway.yaml` 的 `exclude-paths`。
2. **三壳审计脱敏键名增补**：`ateng.boot.web.operate-log.default-exclude-params` 追加 `identityToken`、`authorizationCode`、`applePrivateKeyPem`、`revokeToken`。
3. **Cloud 门面与 ArchUnit 守卫同步**：`RemoteMemberAuthDubboFacade` 1:1 透传 `RemoteMemberAuthService` 新增方法；`ResultCodeSegmentTest` 自动校验 `127024 ~ 127034` 落入 `ext-member` 独占号段；`ArchitectureGuardTest` 继续强制 `/app/member/**` 零 `@Anonymous` 与 `ext-member-auth` 零库零密钥。

### 4.8 双轨管理端 1:1 治理面同步（`ateng-solid-admin-web` & `ateng-solid-admin-web-vben`）
严格遵守 `solid-admin-ux` 列宽预算、双卡表格表面规范与双轨零共享前端源码纪律，两仓对称交付 3 处治理面与 1 处标签补全：
1. **会员中心 ➔ 终端应用配置（`66200`）**：
   - 新增/筛选开放四渠道选项（`WECHAT_MP` 微信小程序、`WECHAT_APP` 微信 App、`APPLE` Sign in with Apple、`MOBILE_APP` 独立/聚合原生 App 壳）；
   - 表单抽屉按渠道动态渲染：`WECHAT_MP` / `WECHAT_APP` 展示 `appSecret`（新增必填、编辑留空保留）；`APPLE` 展示 `appleTeamId`、`appleKeyId` 与 `applePrivateKeyPem` 多行文本框（前端联动校验全空或三项全填并展示注销吊销提示）；`MOBILE_APP` 隐藏密钥项并提示零密钥外壳语义；
   - 列表行操作仅对 `WECHAT_MP` 显示「探活」与「小程序码」按钮。
2. **会员中心 ➔ 版本发布（`66300`）**：
   - 新增视图路径 `ext/member/versions/index`（绑定菜单 `66300` 与 4 枚按钮权限码 `ext:member:version:{create,update,delete,publish}`）；
   - 提供平台（`ANDROID` / `IOS`）、状态（已发布 / 草稿下线）、关键字筛选，支持新增/编辑弹窗（校验 `minSupportedCode <= versionCode` 与白名单下载协议）、一键发布/下线切换及下线态安全删除（已发布行禁用删除按钮并给 Tooltip 说明）。
3. **会员中心 ➔ 会员管理（`66100`）**：补齐 `WECHAT_APP`（微信 App）与 `APPLE`（Apple 登录）在注册渠道列及详情抽屉绑定身份卡片的中文标签映射。
4. **支付中心 ➔ 商户配置（`ext-pay`）**：微信商户配置抽屉在 `channelType === 'WECHAT_PAY'` 时新增可选字段「App 支付附加 AppID（`appPayAppId`）」及简明辅助说明（不新增页面）。

---

## 5. 测试决策 (Testing Decisions)

测试原则：仅针对公开接口契约与外显可观测行为编写断言（状态码、错误码、数据库持久态、会话失效态、第三方出站协议报文、前端渲染与交互约束），严禁耦合内部私有方法细节；全部优先复用仓库既有最高层测试接缝：

1. **后端单体端到端 HTTP 接缝（主接缝）**：
   - 复用 `ExtMemberMonolithIntegrationTest`、`ExtPayMerchantLifecycleAndApiIntegrationTest` 与 `ExtPayTradeAndNotifyIntegrationTest`；
   - 穿透完整 HTTP 过滤链、Sa-Token `satoken-app`、`MemberAccountDeletionGuard` 真实跨模块联动（`ext-member` + `ext-mall` 同容器装配）、H2 Flyway `V1.0.2`，以及经 `MockWebServer` 驱动真实 `WechatOpenOAuthProvider` 与 `AppleOAuthProvider`（RS256 JWKS 生成与轮换验签、ES256 `.p8` `client_secret` 换取 `refresh_token` 与注销/解绑调用 `auth/revoke`），覆盖独立品牌态/聚合态路由隔离、`union_id` 跨小程序与 App 归并、Apple 首登与冲突拒绑、最后凭证底线、已绑手机与纯三方两轨即时注销（含在途订单/售后阻断、超 15 分钟 `127027` 拦截、注销后重登建新号）、三态版本检查（`UP_TO_DATE` / `OPTIONAL` / `FORCE` 与已发布禁删）。
2. **双库 Flyway、Cloud 三壳与架构红线接缝**：
   - 复用 `ExtMemberFlywayDualDbMigrationTest`（H2 `MODE=MySQL` 与 `MODE=PostgreSQL` 双轨验真 `V1.0.2` 建表、索引、`revoke_token` 列与 `66300 ~ 66304` 幂等种子）；
   - 复用 `CloudGatewayExtMemberContractTest` / `CloudGatewayExtMemberRouteIntegrationTest`（本地 YAML 与 Nacos `exclude-paths` 双处对称）、`CloudAuthExtMemberIntegrationTest`、`RemoteMemberDubboFacadesTest`、`CloudSystemExtAuthSocialAssemblyIntegrationTest`（验证共享 `ateng-boot-social` 且零 B 端静态密钥）；
   - 复用 `ArchitectureGuardTest`、`ResultCodeSegmentTest`、`ExtMemberEnvironmentPostProcessorTest`（验证 `atengSolidSharedSocialDefaults` 布尔 OR 矩阵）与 `ExtMemberStorageProdFailFastGuardTest`（验证 `prod` 拦截高危社交开关与测试端点覆写）。
3. **支付与商城核心协议单元测试接缝**：
   - 复用 `PayCoreEngineUnitTest`（验证 `B92` `appPayAppId` 在 `WECHAT_PAY + APP` 透传而 `JSAPI` 不覆盖、支付宝 `yyyy-MM-dd HH:mm:ss`、修复 `H5 -> PayTradeType.H5`、`listAvailableChannels` 排序与 `prod` 剔除 `MOCK`）与 `MallPaymentAndEventLifecycleTest`（验证跨 `tradeScene` 本地查单先查后关、`availablePayChannels` 透出、`MallMemberAccountDeletionGuard` 订单与售后阻断矩阵）。
4. **双轨管理端视图与表单契约接缝（仅在 HTTP 层桩化）**：
   - 自研端复用 `extMemberViews.spec.ts`、`extPayViews.spec.ts`、`extensionArchitecture.spec.ts`；
   - VBen 端复用 `ext-member.spec.ts`、`ext-pay.spec.ts`；
   - 断言四渠道表单显隐与 Apple 三件套拦截、版本发布 CRUD / 上下线 / 已发布禁删、会员四渠道中文标签与微信 `appPayAppId` 表单提交载荷。

---

## 6. 明确非目标 (Out of Scope)

1. **不在本期创建 `ateng-solid-app` Flutter 仓库**：严格遵循 `Spec 12A` 契约冻结并通过离线单测后，再于 `Spec 12B` 建仓。
2. **不在本期修改外部底座仓库源码**：`B92`（`#1291`）与 `B93`（`#1292`）已闭环并刷新本地 `1.2.3-SNAPSHOT`，本期直接消费；合入 `main` 前统一锁回正式版。
3. **不做 C 端账号密码登录、冷静期延迟注销、离线厂商 Push、C 端 WS/SSE 长连接或热更新下发**（均已在 `ADR-0014` 永久裁出）。
4. **不在本期落地根仓跨进程黑盒 `e2e/` 离线协议替身与 `--suite app`、工作区脚本 `app` 纳管及脱壳引擎 `v1.4`**（统一归属 `Spec 12D`，本期仅在后端预留受 `prod` 熔断的非生产端点覆写接缝）。
5. **不修改既有微信小程序 40 项 `/app/**` 契约的行为语义**：确保 `ateng-solid-mp` 零破坏 100% 向下兼容。

---

## 7. 补充说明 (Further Notes)

- **本地联调与验证纪律**：日常增量编码仅跑受影响模块最小单测验证，推送至 `dev` 前再执行一次全量验证门禁（注意 Windows 下避免满核并发同时跑 Maven 41 模块与 Vitest，且改动上游模块后跑 `bootstrap` 须 `-pl` 联动或先 `install`）。
- **下游衔接指针**：`Spec 12A` 经审定后可立即通过 `/to-tickets` 拆分为带阻塞依赖边的垂直切片工单（覆盖后端公共契约与迁移、`ext-member` 认证/身份/注销/版本、`ext-pay` + `ext-mall` 修复与阻断、网关/Cloud 同步及双轨管理端 1:1 视图），逐项推进交付。
