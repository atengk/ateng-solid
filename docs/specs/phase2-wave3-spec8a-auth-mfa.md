# 第二阶段 Wave 3 详细实施规格 — Spec 8A：RFC 6238 TOTP 多因素认证与一次性恢复码 (`ext-auth-mfa`)

> **文档状态**：`已定稿 · B51/B53/B54/B61（ateng-boot 1.2.2-SNAPSHOT）与 U24/U25（ateng-ui 本地 Yalc）均已在底座 dev 闭环并完成本地联调刷新，可按 T1 ~ T6 依次推进实现（合入 main 前仍须锁回底座正式版）`（依据 [`AGENTS.md`](../../AGENTS.md) 重型任务门禁）。
>
> **上游蓝图与决策真源**：[Wave 3 (P0) 总蓝图](./phase2-wave3-p0-extensions-blueprint.md) · [P0-1 & P0-2 底座调研](./_research/phase2-wave3-p0-mfa-and-open-foundations.md) · [Spec 7C 对照范式](./phase2-wave2-spec7c-auth-social.md) · [`ADR-0005`](../adr/0005-kernel-plus-pluggable-extensions.md) · [`ADR-0010`（双轨管理端架构）](../adr/0010-dual-admin-web-vben-architecture.md) · [`ADR-0013`（认证共享内核深接缝）](../../ateng-solid-server/docs/adr/0013-auth-kernel-seam-and-ext-auth-otp-store.md) · [`ADR-0015`（社交登录三切片范式）](../../ateng-solid-server/docs/adr/0015-ext-auth-social-three-slice-and-identity-architecture.md) · [`ADR-0016`（MFA 挑战接缝与三切片架构决策）](../../ateng-solid-server/docs/adr/0016-ext-auth-mfa-challenge-seam-and-three-slice.md) · [`contracts.md`](../agents/contracts.md) · [`foundation-enhancements-checklist.md`](./foundation-enhancements-checklist.md)
>
> **关联路线图与上游底座单**：Spec 主工单 [`atengk/ateng-solid#199`](https://github.com/atengk/ateng-solid/issues/199) · 总路线图 [`atengk/ateng-solid#190`](https://github.com/atengk/ateng-solid/issues/190) · Wave 3 收口单 [`atengk/ateng-solid#198`](https://github.com/atengk/ateng-solid/issues/198) · 底座 [`B51` (`atengk/ateng-boot#1218`)](https://github.com/atengk/ateng-boot/issues/1218)、[`B53` (`#1220`)](https://github.com/atengk/ateng-boot/issues/1220)、[`B54` (`#1221`)](https://github.com/atengk/ateng-boot/issues/1221)、[`B61` (`#1228`)](https://github.com/atengk/ateng-boot/issues/1228) · 前端底座 [`U24` (`atengk/ateng-ui#395`)](https://github.com/atengk/ateng-ui/issues/395)、[`U25` (`#396`)](https://github.com/atengk/ateng-ui/issues/396)

---

## 1. 范围收敛、模块边界与明确非目标

### 1.1 本期交付范围（Spec 8A）

1. **共享内核与安全拦截最小增量深接缝**：
   - **`ateng-solid-common` & `ateng-solid-auth`**：新增二阶段认证挑战 SPI（`AuthChallengeEvaluator`、`AuthChallengeContext`、`AuthChallengeDecision`），在 `AuthService#login` 的主凭据认证之后、`postAuthenticateHooks` 与 `issueAdminSession()` **之前**执行挑战评估；新增 `AuthGrantHandler#isPrimaryLoginGrant()`（默认 `true`）隐藏二阶段授权类型；支持 `preservedExtras` 跨阶段安全透传（确保 `ext-auth-social` 首登 `socialBindTicket` 在 MFA 通过后无缝触发 `SocialBindPostAuthenticateHook`）；`AdminLoginVO` 向后兼容增补 `mfaRequired`、`mfaSetupRequired`、`mfaChallengeToken`、`mfaMethods`、`mfaChallengeExpireSeconds`、`mfaRecoveryCodes`；
   - **`ateng-solid-security`**：`SolidSecurityWebMvcConfigurer` 同步将 `"/admin/ext/auth-mfa/setup/**"` 纳入 `excludePathPatterns`；
   - **操作日志脱敏扩展**：在 `bootstrap`、`cloud-auth`、`cloud-system` 及 `deploy/nacos/` 模板 `default-exclude-params` 追加 `challengeToken`、`mfaChallengeToken`、`totpCode`、`recoveryCode`、`totpSecret`、`verifyCode`。
2. **官方可插拔扩展 `ext-auth-mfa`（后端三切片 + 2 个可整文件裁剪 Cloud 薄桥接）**：
   - 新建 **`ateng-solid-ext-auth-mfa-api`**、**`ateng-solid-ext-auth-mfa-auth`**、**`ateng-solid-ext-auth-mfa-storage`**，统一根包 **`io.github.atengk.solid.ext.auth.mfa.{api,auth,storage}`**，独占错误码段 **`115000 ~ 115999`**（实际使用 `115001 ~ 115014`）；
   - `storage` 持独立双库 Flyway（`classpath:db/migration/ext_auth_mfa/{vendor}/`，历史表 `flyway_schema_history_ext_auth_mfa`，顺位 `order = 140`）、独占 **`ext_user_mfa`**（`StrictEncryptTypeHandler` 保护 `totp_secret` 零明文出库、固化单用户 TOTP 参数、无冗余 `status` 列）与 **`ext_user_mfa_recovery`**（无软删、`used` 原子 CAS 核销），在 `1000` 组织权限下幂等写入确定性菜单种子 **`54000 ~ 54002`**（`多因素认证` 列表台账页 + 查询/重置权限），并同事务响应 `UserDeletedEvent` 自动清理；
   - 实现 `MfaAuthChallengeEvaluator`（支持 `OPTIONAL` / `SUPER_ADMIN_ONLY` / `ALL_USERS` 三档策略与 `exempt-grant-types` 豁免）、`MfaAuthGrantHandler`（`grantType = "mfa"`）、`MfaChallengeStore`（封装 `ChallengeTokenHelper` 单令牌 `5` 次自毁并轨 `mfa:<userId>` `101004` 防爆破锁）、强制首绑幂等开户端点 `/admin/ext/auth-mfa/setup/init`、个人中心 `/personal/**` 全套管理（含二选一高敏核验与保留当前会话）及管理台 `/admin/**` 台账重置强退；
   - 提供 `ExtAuthMfaEnvironmentPostProcessor` 实现单开关 `ateng.solid.ext.auth-mfa.enabled=true` 自动联动 `ateng.boot.mfa.enabled=true`（关闭态零干预下游 `biz-*`），并落地 `auth`/`storage` 双切片 `prod` 启动期 Fail-Fast 守卫。
3. **双轨管理端、网关编排与裁剪回归闭环**：
   - 双轨管理端对称新增第 **5** 个扩展无关核心壳位 **`login-challenge`**（含 `useExtensionSlots` / `use-extension-slots` 识别 `'login-challenge'` 为 `'login'` 模式）与强绑恢复码原地拦截确认态，同时在 `admin-web-vben` 补齐 `use-login-auth.ts` 缺失的 `reportNotice`/`clearNotice` 透传；
   - 自研端消费 `@atengk/element-plus` `AtengOtpInput`（`U24`）与 `@atengk/barcode-vue/qrcode` `AtengQRCode`（`U25`），VBen 端严守 `ADR-0010` 零引 `@atengk/*` 复用 `antdv-next` `InputOTP` / `QRCode`，各自落地 `modules/ext-auth-mfa/`；
   - 同步纳管 Cloud 网关双路由（`solid-ext-auth-mfa-manage` / `solid-ext-auth-mfa-setup`）、Compose 围栏 `EXT:AUTH_MFA_COMPOSE`、`extensions-manifest.mjs`（含 `@atengk/barcode-vue` 裁剪）与零服务端后门 `e2e/`。

### 1.2 明确非目标（Out of Scope）

1. **不做租户/角色粒度策略配置表**：首期仅提供配置级全局策略 `ateng.solid.ext.auth-mfa.enforce-policy`（`OPTIONAL` / `SUPER_ADMIN_ONLY` / `ALL_USERS`）与 `exempt-grant-types`，不在后台开设 MFA 策略配置页面或扩展 `sys_tenant` 表列；
2. **不做全量未绑定用户跨表分页查询**：`54000 多因素认证` 管理台采用以 `ext_user_mfa` 为主表的“已启用 MFA 台账视角”，严禁越界 `SQL JOIN sys_user` 或扩张 `system-api` 通用分页用户接口；
3. **不扩张 `AdminProfileVO` 全局提醒字段**：不在 `/admin/auth/info` 新增 `mfaRemainingRecoveryCodes` 等提醒字段，剩余恢复码数量与重生成提示仅在个人中心 MFA 页签与管理台列表展示；
4. **不引入短信/邮箱 OTP 或 WebAuthn Passkey 作为二阶段 MFA 方法**：首期聚焦 RFC 6238 TOTP 动态口令与一次性恢复码；
5. **严禁服务端测试后门与擅自改动外部三底座源码**：`e2e/` 使用纯标准 RFC 6238 算法根据接口/二维码 `secret` 实时计算 6 位码，生产代码不内置固定万能码或 `!prod` 测试旁路；外部 `ateng-boot` / `ateng-cloud` / `ateng-ui` 仓库源码维持只读红线。

---

## 2. 共享内核与安全护栏最小增量深接缝

### 2.1 `ateng-solid-common` 认证挑战 SPI 与 `AuthGrantHandler` 演进

在 `io.github.atengk.solid.common.spi.auth` 新增以下 3 个纯 Java 契约并向后兼容演进 `AuthGrantHandler` 与 `AuthenticatedPrincipal`：

1. **`AuthChallengeEvaluator`（SPI 接口，支持 Spring `Ordered` / `@Order` 排序）**：
   ```java
   package io.github.atengk.solid.common.spi.auth;

   /**
    * 登录二阶段认证挑战评估扩展点（SPI）。
    * 在主凭据授权策略核验通过之后、认证后置钩子与会话签发之前执行。
    */
   public interface AuthChallengeEvaluator {

       /**
        * 评估当前通过一阶段认证的主体是否需要进入二阶段交互挑战。
        *
        * @param context 本次认证挑战评估上下文
        * @return 挑战决策（不需要挑战时返回 {@link AuthChallengeDecision#none()}）
        */
       AuthChallengeDecision evaluate(AuthChallengeContext context);
   }
   ```
2. **`AuthChallengeContext` 与 `AuthChallengeDecision`（`Serializable` 不可变/Builder 模型）**：
   - `AuthChallengeContext`：`AuthGrantCommand command`、`String grantType`、`boolean primaryLoginGrant`、`AuthenticatedPrincipal principal`、`Map<String, String> preservedExtras`（由内核从 `command.getExtras()` 中提取允许跨阶段透传的已知字符串键值，例如非空且长度合界的 `socialBindTicket`；**绝不透传明文 `password` 或 `captchaCode`**）；
   - `AuthChallengeDecision`：`boolean challengeRequired`、`String challengeType`（如 `"mfa"`）、`boolean setupRequired`、`String challengeToken`、`List<String> availableMethods`（默认 `Collections.emptyList()`）、`Long expireSeconds`、`Map<String, Object> metadata`（默认 `Collections.emptyMap()`），提供静态工厂 `none()`。
3. **`AuthGrantHandler` 与 `AuthenticatedPrincipal` 向后兼容扩展**：
   - `AuthGrantHandler` 新增默认方法：
     ```java
     /**
      * 指示当前策略是否作为一阶段主登录入口向 {@code login-config} 曝光，默认 {@code true}。
      * 二阶段挑战回流处理器（如 {@code grantType = "mfa"}）应覆写返回 {@code false}。
      */
     default boolean isPrimaryLoginGrant() {
         return true;
     }

     /**
      * 返回用于跨阶段恢复的透明附加参数（仅当二阶段认证完成后，由内核合并回当前指令供后置钩子消费）。
      */
     default Map<String, Object> resolveRecoveredExtras(AuthGrantCommand command, AuthenticatedPrincipal principal) {
         return Collections.emptyMap();
     }
     ```
   - `AuthenticatedPrincipal` 新增可选字段（默认为空，不影响现有序列化构造）：
     - `private String auditLoginSuccessMessage;`（可选覆盖单次成功审计描述，如区分 TOTP/恢复码/强制首绑）；
     - `@Builder.Default private Map<String, Object> sessionMetadata = Collections.emptyMap();`（由内核在组装 `AdminLoginVO` 时按受控键读取，例如强制首绑一次性返回的 `mfaRecoveryCodes`）。

### 2.2 `AuthService#login` 执行流改造与 `AdminLoginVO` 增量契约

1. **`AuthService` 构造器兼容升级**：
   - 使用 `ObjectProvider<AuthChallengeEvaluator>` 收集 0..N 个挑战评估器并按 `AnnotationAwareOrderComparator` 排序；保留既有全参构造器（委托重载传入空列表），确保既有内核单测零破坏。
   - 构建 `adminGrantTypes` 时增加过滤条件 `handler.isPrimaryLoginGrant()`：仅收集一阶段主登录方式（`password`、`sms_otp`、`email_otp`、`social`），确保 `"mfa"` 不污染 `GET /admin/auth/login-config` 返回的 `enabledGrantTypes`。
2. **`AuthService#login` 精确时序（核心安全不变量）**：
   ```text
   1. 路由 AuthGrantHandler ➔ 构建 AuthGrantCommand
   2. try {
        principal = handler.authenticate(command);
        // 若为二阶段挑战回流（例如 grantType="mfa"），将 handler#resolveRecoveredExtras 合并入 effectiveCommand
        // （仅当 handler.isPrimaryLoginGrant() == true 时才评估 AuthChallengeEvaluator，天然杜绝二阶段套娃触发自身）
        if (handler.isPrimaryLoginGrant()) {
            preservedExtras = extractPreservedExtras(command);
            for (AuthChallengeEvaluator evaluator : challengeEvaluators) {
                decision = evaluator.evaluate(context);
                if (decision != null && decision.isChallengeRequired()) {
                    return buildChallengeLoginVO(principal, decision); // 立即 HTTP 200 返回挑战态！
                }
            }
        }
        // 仅当全部挑战评估放行或二阶段挑战核验成功后，才按序执行后置钩子
        for (AuthPostAuthenticateHook hook : postAuthenticateHooks) {
            hook.afterAuthenticate(effectiveCommand, principal);
        }
      } catch (RuntimeException ex) {
        authAuditSupport.publishLoginFailure(command, resolveSafeAuditUsername(handler, command), ex);
        throw ex;
      }
   3. 签发 satoken-admin 会话（若 principal.sessionMetadata 含一次性 mfaRecoveryCodes 则透传至 AdminLoginVO）
   4. 发布登录成功审计（优先取 principal.auditLoginSuccessMessage，回退 handler.resolveLoginSuccessMessage()）
   ```
   - **关键不变量**：
     - 触发挑战时**跳过 `postAuthenticateHooks`**、**跳过 `issueAdminSession()`**、**不写入登录失败或成功审计**；
     - 二阶段成功消费 `mfaChallengeToken` 后若紧随其后的 `SocialBindPostAuthenticateHook` 抛 `113006`/`113007` 阻断登录，进入 `catch` 写入登录失败审计，**安全优先不回滚已消费的 MFA 挑战令牌与 TOTP 防重放水位**。
3. **`AdminLoginVO` 增量字段（100% 向后兼容）**：
   - 更新 `@ToString(exclude = {"tokenValue", "mfaChallengeToken", "mfaRecoveryCodes"})`；
   - 保留原有 5 字段（`tokenName`, `tokenValue`, `expireIn`, `tenantId`, `tenantName`），新增：

| 字段名 | 类型 | 默认值 | 语义说明 |
| :--- | :--- | :--- | :--- |
| `mfaRequired` | `boolean` | `false` | 为 `true` 时表示需要二阶段 MFA（此时 `tokenName`/`tokenValue` 为 `null`、`expireIn = 0`） |
| `mfaSetupRequired` | `boolean` | `false` | 命中 `enforce-policy` 且用户未绑定时为 `true`，引导进入原地扫码首绑流 |
| `mfaChallengeToken` | `String` | `null` | 一次性随机挑战令牌（`VERIFY` `5m` / `SETUP` `10m`） |
| `mfaMethods` | `List<String>` | `[]` | 本次挑战可用认证方式列表：`["totp", "recovery_code"]` 或首绑态 `["totp"]` |
| `mfaChallengeExpireSeconds` | `Long` | `null` | 挑战令牌剩余有效秒数（供前端展示/倒计时提示） |
| `mfaRecoveryCodes` | `List<String>` | `null` | **仅在强制首绑（`SETUP`）一步确认并签发 `satoken-admin` 时一次性返回 8 组明文恢复码**，其余场景恒为 `null` |

### 2.3 安全拦截器白名单与操作日志脱敏增量

1. **`SolidSecurityWebMvcConfigurer`**（`ateng-solid-security`）：在 `excludePathPatterns` 列表末尾追加 `"/admin/ext/auth-mfa/setup/**"`（仅匿名开户初始化放行，严禁放行 `/personal/**` 与 `/admin/**`）。
2. **`operate-log.default-exclude-params`**：在 `ateng-solid-bootstrap`、`ateng-solid-cloud-auth`、`ateng-solid-cloud-system` 的 `application.yml` 及 `deploy/nacos/ateng-solid-cloud-{auth,system}.yaml` 中同步追加：
   `challengeToken`、`mfaChallengeToken`、`totpCode`、`recoveryCode`、`totpSecret`、`verifyCode`。

---

## 3. `ateng-solid-ext-auth-mfa` 三切片后端详细设计

### 3.1 模块三切片坐标、依赖边界与 Cloud 双薄桥接

| 切片模块 | Maven 坐标与根包 | 允许向内依赖 | 禁止依赖 | 宿主装配（单体 / Cloud） |
| :--- | :--- | :--- | :--- | :--- |
| **API 契约切片** | `ateng-solid-ext-auth-mfa-api`<br>`io.github.atengk.solid.ext.auth.mfa.api..` | 纯 JDK（可选 Lombok 编译期） | Web、ORM、Redis、Dubbo、Spring MVC、`common` 以外任何壳 | 被 `auth`、`storage`、`cloud-auth`、`cloud-system` 依赖 |
| **认证协议切片** | `ateng-solid-ext-auth-mfa-auth`<br>`io.github.atengk.solid.ext.auth.mfa.auth..` | `common`、`system-api`、`ext-auth-mfa-api`、`ateng-boot-mfa`、`ateng-boot-web`、`ateng-boot-satoken`、`ateng-boot-redis`（`optional`） | `auth`、`security`、`system`、`storage`、`bootstrap`、`ateng-cloud-*`、Dubbo、**JDBC / MyBatis-Plus / Flyway** | 单体：`bootstrap`<br>Cloud：**`ateng-solid-cloud-auth`**（严守 `CloudAuthArchitectureGuardTest` 无库红线） |
| **持久化切片** | `ateng-solid-ext-auth-mfa-storage`<br>`io.github.atengk.solid.ext.auth.mfa.storage..` | `common`、`system-api`、`ext-auth-mfa-api`、`ateng-boot-mfa`、`ateng-boot-web`、`ateng-boot-mybatis-plus`、`ateng-boot-flyway`、`ateng-boot-satoken`、`ateng-boot-redis`（`optional`） | `auth`、`security`、`system`、`ext-auth-mfa-auth`、`bootstrap`、`ateng-cloud-*`、Dubbo | 单体：`bootstrap`<br>Cloud：**`ateng-solid-cloud-system`** |

> **关键守卫对齐**：`ArchitectureGuardTest` 规则 18 禁止 `ext..` 依赖 `system` 实现、`auth`、`security`；规则 2/8/14 校验 `ext..api..` 纯契约与 `Serializable`；`CloudSystemArchitectureGuardTest` 规则 4 动态扫描 `ext..api..Remote*Service` 与 `facade/*DubboFacade` 的 `1:1` 覆盖。

#### 3.1.1 两个可整文件净除的 Cloud 薄桥接

1. **认证壳消费侧**：`ateng-solid-cloud-auth/src/main/java/io/github/atengk/solid/cloud/auth/config/ExtAuthMfaDubboReferenceConfiguration.java`
   - 标注 `@Configuration(proxyBeanMethods = false)`、`@ConditionalOnClass(RemoteMfaCredentialService.class)` 与 `@ConditionalOnProperty(prefix = "ateng.solid.cloud.dubbo", name = "consumer-enabled", havingValue = "true", matchIfMissing = true)`；
   - 以静态 `@Bean @DubboReference(check = false, timeout = 3000, retries = 0)` 工厂方法注册 `ReferenceBean<RemoteMfaCredentialService>`。
2. **系统壳提供侧**：`ateng-solid-cloud-system/src/main/java/io/github/atengk/solid/cloud/system/facade/RemoteMfaCredentialDubboFacade.java`
   - 标注 `@DubboService` 并实现 `RemoteMfaCredentialService`；
   - 构造器注入 **`ObjectProvider<RemoteMfaCredentialService>`**：当 `ext-auth-mfa.enabled=false` 未装配本地实现时，确保 `cloud-system` 正常启动；若遇跨壳配置漂移被调用且 `getIfAvailable() == null`，立即 Fail-Closed 抛出 `BusinessException(115001, "MFA 多因素认证服务未启用或跨服务配置不一致")`。

#### 3.1.2 `SolidExtensionDescriptor` 注册边界

仅在 `ext-auth-mfa-auth` 中当 `ateng.solid.ext.auth-mfa.enabled=true` 时注册 `SolidExtensionDescriptor` Bean：
- `getExtensionId()`：`"auth-mfa"`
- `exposeBeforeLogin()`：`true`
- `isMonolithOnlyForFrontend()`：`false`
- **`isTenantPackageGated()`：`false`**（正交保护：登录期挑战与个人中心 `profile-tab` 对全租户随开关生效，绝不因未勾选某菜单而与 `ALL_USERS` 强制策略产生死锁；管理台 `54000` 仍正常受 `sys_menu` 菜单与 RBAC 权限控制）
- `getBeforeLoginMetadata()` 返回只读 Map（严禁暴露密钥、恢复码配置或内部策略细节）：
  ```json
  {
    "enforcePolicy": "OPTIONAL",
    "totpDigits": 6,
    "totpPeriodSeconds": 30
  }
  ```

---

### 3.2 `ateng-solid-ext-auth-mfa-api` 纯接口契约

> **零密钥跨服铁律**：已落库的 `totp_secret` 与恢复码哈希**终身不离开 `storage` 进程**，接口 DTO 中物理不存在上述字段。

#### 3.2.1 `RemoteMfaCredentialService`（4 个显式定界方法）

```java
package io.github.atengk.solid.ext.auth.mfa.api.service;

public interface RemoteMfaCredentialService {

    /**
     * 查询指定租户下用户当前 MFA 绑定状态摘要（供登录期挑战评估与策略裁决）。
     *
     * @param tenantId 显式定界的租户主键，不可为 {@code null}
     * @param userId   用户主键，不可为 {@code null}
     * @return MFA 状态摘要（永不返回 {@code null}，未绑定时 {@code enabled=false}）
     */
    MfaUserStatusDTO getStatus(Long tenantId, Long userId);

    /**
     * 在 storage 进程内就地校验 TOTP 动态口令、推进防重放高水位并刷新最近验证时间。
     * <p>
     * 验码失败时不直接抛出业务异常，而是返回结构化结果交由认证域统一原子推进挑战自毁与 101004 防爆破锁。
     * </p>
     *
     * @param command TOTP 校验指令
     * @return 结构化校验结果
     */
    MfaVerifyOutcomeDTO verifyTotp(VerifyTotpCommand command);

    /**
     * 在 storage 进程内原子核销一条一次性恢复码（条件更新防并发双花）并刷新最近验证时间。
     *
     * @param command 恢复码校验指令
     * @return 结构化校验结果（含剩余可用恢复码数量）
     */
    MfaVerifyOutcomeDTO verifyAndConsumeRecoveryCode(VerifyRecoveryCodeCommand command);

    /**
     * 强制首绑确认：在 storage 进程内完成临时 TOTP 密钥验码、抢占防重放水位、
     * 加密落库 {@code ext_user_mfa} 并原子签发首批一次性恢复码。
     *
     * @param command 强制首绑确认指令（携带暂存未激活的 Base32 密钥与 6 位确认码）
     * @return 首绑结果（通过时携带一次性 8 组明文恢复码；验码失败时返回结构化失败原因）
     */
    CompleteForcedMfaSetupResultDTO completeForcedSetup(CompleteForcedMfaSetupCommand command);
}
```

#### 3.2.2 `api` 模型契约（全量实现 `Serializable`，位于 `io.github.atengk.solid.ext.auth.mfa.api.{dto,command,enums,result}`）

| 类型 | 关键字段与脱敏约束 |
| :--- | :--- |
| **`MfaUserStatusDTO`** | `boolean enabled`、`LocalDateTime boundTime`、`int remainingRecoveryCodes` |
| **`MfaVerifyFailureCode`** | 枚举：`NONE`、`NOT_ENROLLED`、`TOTP_FORMAT_INVALID`、`TOTP_INVALID`、`TOTP_REPLAYED`、`REPLAY_GUARD_UNAVAILABLE`、`RECOVERY_CODE_INVALID` |
| **`MfaVerifyOutcomeDTO`** | `boolean verified`、`MfaVerifyFailureCode failureCode`、`int remainingRecoveryCodes` |
| **`VerifyTotpCommand`** | `Long tenantId`、`Long userId`、`String code`（`@ToString(exclude = "code")`） |
| **`VerifyRecoveryCodeCommand`** | `Long tenantId`、`Long userId`、`String recoveryCode`（`@ToString(exclude = "recoveryCode")`） |
| **`CompleteForcedMfaSetupCommand`** | `Long tenantId`、`Long userId`、`String totpSecret`、`String totpAlgorithm`、`int totpDigits`、`int totpPeriod`、`String code`（`@ToString(exclude = {"totpSecret", "code"})`） |
| **`CompleteForcedMfaSetupResultDTO`** | `boolean completed`、`MfaVerifyFailureCode failureCode`、`List<String> recoveryCodes`（`@ToString(exclude = "recoveryCodes")`） |

---

### 3.3 认证器标签规则、双库 Flyway DDL 与 `54000 ~ 54002` 种子

#### 3.3.1 `otpauth://totp/` 签发标签与参数固化规则

- **签发方（`issuer`）**：默认 `"Ateng Solid"`（配置项 `ateng.solid.ext.auth-mfa.issuer`，禁止包含冒号 `:` 或 ASCII 控制字符，随脚手架脱壳品牌同步替换）；
- **账户标签（`account`）**：单租户模式（`!isMultiTenantEnabled()`）固定 `username`；多租户模式格式化为 **`username@tenantCode`**（避免不同租户下的同名管理员如 `admin` 在手机认证器中互相覆盖）；
- **单用户参数固化**：开户落库时在 `ext_user_mfa` 持久化 `totp_algorithm`（默认 `"SHA1"`）、`totp_digits`（默认 `6`）与 `totp_period`（默认 `30`），后续验码强制按行内参数构造 `TotpOptions` 传入 `MfaTemplate`。

#### 3.3.2 Flyway 注册与实体防错配守卫

- **Flyway 注册**（`ExtAuthMfaStorageAutoConfiguration`，受 `@ConditionalOnProperty(prefix = "ateng.solid.ext.auth-mfa", name = "enabled", havingValue = "true")` 守卫）：
  - `moduleName`: `ExtensionFlywayConventions.moduleName("auth-mfa")`（`ext_auth_mfa`）
  - `locations`: `classpath:db/migration/ext_auth_mfa/{vendor}`
  - `table`: `flyway_schema_history_ext_auth_mfa`（底座自动免租户）
  - `baselineOnMigrate(true)`、`baselineVersion("0")`、`order = ExtensionFlywayConventions.DEFAULT_MODULE_ORDER + 40`（`140`）
- **Entity 约束**：
  - `ExtUserMfa extends BaseLogicEntity implements TenantAware<Long>`（`@TableName(value = "ext_user_mfa", autoResultMap = true)`，`@ToString(callSuper = true, exclude = "totpSecret")`）：
    - **不设冗余 `status` 列**：库中存在 `deleted = 0` 记录即唯一代表“已启用 MFA”；未确认前仅暂存 Redis 绝不写库；
    - `totpSecret` 标注 **`@FieldEncrypt(failOnDecryptError = true)` + `@TableField(typeHandler = StrictEncryptTypeHandler.class)`**（复用底座 `B61`，密钥错配立即抛出异常阻断，绝不静默返回密文）；
  - `ExtUserMfaRecovery extends BaseIdEntity implements TenantAware<Long>`（无软删、`@ToString(callSuper = true, exclude = "codeHash")`）：
    - `used` 列（MySQL `TINYINT` / PG `SMALLINT`）按 `contracts.md` §6 在 Entity 中映射为 `Integer`（`0` 未使用、`1` 已使用）；
  - 两表**严禁**注册 `TenantIgnoreTableProvider`，全面受 MyBatis-Plus 行级租户隔离保护。

**MySQL 8.x (`classpath:db/migration/ext_auth_mfa/mysql/V1.0.0__ext_auth_mfa_init.sql`)**：
```sql
CREATE TABLE IF NOT EXISTS ext_user_mfa (
    id                        BIGINT      NOT NULL COMMENT '主键ID（雪花ID）',
    tenant_id                 BIGINT      NOT NULL DEFAULT 0 COMMENT '所属租户ID（0为平台默认租户）',
    user_id                   BIGINT      NOT NULL COMMENT '关联 sys_user 主键ID',
    totp_secret               VARCHAR(255) NOT NULL COMMENT 'Base32 TOTP 密钥（随机IV AES密文，StrictEncrypt）',
    totp_algorithm            VARCHAR(16) NOT NULL DEFAULT 'SHA1' COMMENT '固化TOTP摘要算法（SHA1/SHA256/SHA512）',
    totp_digits               INT         NOT NULL DEFAULT 6 COMMENT '固化动态口令位数（6~8）',
    totp_period               INT         NOT NULL DEFAULT 30 COMMENT '固化时间步长周期（秒）',
    bound_time                DATETIME    NOT NULL COMMENT '激活绑定时间',
    last_verified_time        DATETIME    NULL COMMENT '最近一次二阶段MFA验证通过时间',
    recovery_regenerated_time DATETIME    NULL COMMENT '最近一次重新生成恢复码时间',
    create_by                 VARCHAR(64) NOT NULL DEFAULT 'SYSTEM' COMMENT '创建人',
    create_time               DATETIME    NOT NULL COMMENT '创建时间',
    update_by                 VARCHAR(64) NOT NULL DEFAULT 'SYSTEM' COMMENT '更新人',
    update_time               DATETIME    NOT NULL COMMENT '更新时间',
    deleted                   BIGINT      NOT NULL DEFAULT 0 COMMENT '逻辑删除标识（0未删除，删除后回填主键ID）',
    PRIMARY KEY (id),
    UNIQUE KEY uk_ext_user_mfa_user_deleted (tenant_id, user_id, deleted)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci COMMENT='管理端用户TOTP多因素认证凭据表';

CREATE TABLE IF NOT EXISTS ext_user_mfa_recovery (
    id          BIGINT       NOT NULL COMMENT '主键ID（雪花ID）',
    tenant_id   BIGINT       NOT NULL DEFAULT 0 COMMENT '所属租户ID',
    user_id     BIGINT       NOT NULL COMMENT '关联 sys_user 主键ID',
    code_hash   VARCHAR(255) NOT NULL COMMENT '一次性恢复码PBKDF2-HMAC-SHA256加盐慢哈希',
    used        TINYINT      NOT NULL DEFAULT 0 COMMENT '核销状态（0未使用 1已核销）',
    used_time   DATETIME     NULL COMMENT '核销时间',
    create_time DATETIME     NOT NULL COMMENT '生成时间',
    PRIMARY KEY (id),
    KEY idx_ext_mfa_rec_user_used (tenant_id, user_id, used)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci COMMENT='管理端用户MFA一次性紧急恢复码表';

-- ----------------------------------------------------------------------------
-- ext-auth-mfa 确定性菜单与按钮权限种子（54000 ~ 54002，挂于 1000 组织权限目录）
-- ----------------------------------------------------------------------------

INSERT INTO sys_menu (
    id, parent_id, menu_type, title, name, path, component, redirect, perms, icon,
    sort, visible, status, keep_alive, is_external, platform_only,
    create_by, create_time, update_by, update_time, deleted
)
SELECT 54000, 1000, 'C', '多因素认证', 'ExtAuthMfa', '/ext/auth-mfa', 'ext/auth-mfa/index', NULL, NULL, 'Lock',
       6, 0, 0, 1, 0, 0,
       'SYSTEM', NOW(), 'SYSTEM', NOW(), 0
FROM (SELECT 1 AS seed_anchor) t
WHERE NOT EXISTS (SELECT 1 FROM sys_menu WHERE id = 54000);

INSERT INTO sys_menu (
    id, parent_id, menu_type, title, name, path, component, redirect, perms, icon,
    sort, visible, status, keep_alive, is_external, platform_only,
    create_by, create_time, update_by, update_time, deleted
)
SELECT 54001, 54000, 'F', 'MFA台账查询', NULL, NULL, NULL, NULL, 'ext:auth-mfa:list', NULL,
       1, 0, 0, 0, 0, 0,
       'SYSTEM', NOW(), 'SYSTEM', NOW(), 0
FROM (SELECT 1 AS seed_anchor) t
WHERE NOT EXISTS (SELECT 1 FROM sys_menu WHERE id = 54001);

INSERT INTO sys_menu (
    id, parent_id, menu_type, title, name, path, component, redirect, perms, icon,
    sort, visible, status, keep_alive, is_external, platform_only,
    create_by, create_time, update_by, update_time, deleted
)
SELECT 54002, 54000, 'F', '重置用户MFA', NULL, NULL, NULL, NULL, 'ext:auth-mfa:reset', NULL,
       2, 0, 0, 0, 0, 0,
       'SYSTEM', NOW(), 'SYSTEM', NOW(), 0
FROM (SELECT 1 AS seed_anchor) t
WHERE NOT EXISTS (SELECT 1 FROM sys_menu WHERE id = 54002);
```

**PostgreSQL 15+/18 (`classpath:db/migration/ext_auth_mfa/postgresql/V1.0.0__ext_auth_mfa_init.sql`)**：
- 与 MySQL 严格对称（时间列使用 `TIMESTAMP`，`used` 列使用 `SMALLINT NOT NULL DEFAULT 0`，去掉 `ENGINE`/内联 `COMMENT`，使用 `CREATE UNIQUE INDEX IF NOT EXISTS uk_ext_user_mfa_user_deleted`、`CREATE INDEX IF NOT EXISTS idx_ext_mfa_rec_user_used`、`COMMENT ON TABLE / COLUMN` 及 `CURRENT_TIMESTAMP` 写入 `54000 ~ 54002`，完整兼容 H2 `MODE=PostgreSQL;DATABASE_TO_LOWER=TRUE`）。

> **全生命周期同事务联动清理**：个人中心解绑、重生成恢复码、管理员重置以及监听 `UserDeletedEvent` 时，均在同库物理事务内软删 `ext_user_mfa`（删用户/解绑/重置时执行）、**物理删除该用户全部 `ext_user_mfa_recovery` 行**，并调用 `MfaTemplate#clearReplayState(replaySubjectKey(tenantId, userId))`（格式 `tenantId + ":" + userId`）清除防重放高水位。

---

### 3.4 HTTP 8 端点契约表

#### 3.4.1 强制首绑初始化端点（挂 `bootstrap` / `cloud-auth`，唯一白名单端点，标注 `@Anonymous` + `@RateLimiter(LimitType.IP, 30, 60)`）

| 端点 | 入参契约 | 出参契约 & 核心校验规则 |
| :--- | :--- | :--- |
| **`POST /admin/ext/auth-mfa/setup/init`** | `MfaSetupInitRequest`:<br>- `challengeToken` (`@NotBlank @Size(max=256)`) | `MfaSetupInitVO { secret, otpauthUri, issuer, account, digits, period, expireSeconds }`<br>1. 只读探查 `MfaChallengeStore#inspectSetupPayload(challengeToken)`：挑战不存在、过期、试错耗尽或非 `SETUP` 态抛 `115002`；<br>2. 校验 `AuthKernelSupport#assertNotLocked(tenantId, "admin", "mfa:" + userId, clientIp)`（已锁抛 `101004`）；<br>3. 若该 `SETUP` 挑战尚无暂存密钥，调用 `MfaTemplate#createTotpEnrollment` 生成并**按同一 `challengeToken` 幂等写入挑战载荷/子键**（同 TTL，刷新接口返回相同 `secret` 与 `otpauthUri` 防认证器扫码失效）；<br>4. 返回密钥、URI 及当前剩余 `expireSeconds`。 |

#### 3.4.2 个人中心自助管理端点（挂 `bootstrap` / `cloud-system`，`@SaCheckLogin`，严格锁定 `ownerTenantId` 与本人 `userId`，免疫超管观察态）

| 端点 | 注解与防刷守卫 | 入参 / 出参契约与核心校验规则 |
| :--- | :--- | :--- |
| **`GET /admin/ext/auth-mfa/personal/status`** | `@SaCheckLogin` | 出参 `PersonalMfaStatusVO { enabled, enforceRequired, canSelfUnbind, boundTime?, lastVerifiedTime?, recoveryRegeneratedTime?, remainingRecoveryCodes }`。<br>`enforceRequired` 根据当前 `enforce-policy` 与个人角色（含 `super_admin` 判定）计算；`canSelfUnbind = enabled && !enforceRequired`。 |
| **`POST /admin/ext/auth-mfa/personal/bind/init`** | `@SaCheckLogin` | 无入参；若已存在有效绑定抛 `115006`。通过 `RemoteUserService#getAuthUserById` 获取 `username` 与租户信息生成 `TotpEnrollment`，使用内部 `ChallengeTokenHelper` 签发 `bindToken`（TTL `10m`，`maxAttempts = 5`）暂存 Redis（**绝不写库**），返回 `MfaBindInitVO { bindToken, secret, otpauthUri, issuer, account, digits, period, expireSeconds }`。 |
| **`POST /admin/ext/auth-mfa/personal/bind/confirm`** | `@SaCheckLogin`<br>`@OperateLog` | 入参 `MfaBindConfirmRequest { bindToken (@NotBlank), totpCode (@NotBlank) }` ➔ 出参 `MfaRecoveryCodesVO { recoveryCodes: string[] }`。<br>1. 探查 `bindToken`（缺失/过期抛 `115008`）；<br>2. 校验 `totpCode` 格式（失败计入 `bindToken` 试错次数，达 5 次自毁抛 `115008`，否则抛 `115003`）；<br>3. 先执行 `MfaTemplate#verifyTotp(replaySubjectKey, secret, totpCode, ...)` 抢占同时间步防重放水位，再原子消费 `bindToken`；<br>4. 插入 `ext_user_mfa`（遇唯一约束冲突抛 `115006`）+ 生成 8 组恢复码落库 `ext_user_mfa_recovery`，返回一次性明文恢复码。 |
| **`POST /admin/ext/auth-mfa/personal/unbind`** | `@SaCheckLogin`<br>`@OperateLog` | 入参 `MfaSelfVerifyRequest { verifyMode ("totp" \| "password"), verifyCode (@NotBlank) }` ➔ `Result<Void>`。<br>1. 未绑定抛 `115007`；命中当前强制策略（`enforceRequired == true`）直接抛 `115009`；<br>2. 敏感操作防暴破锁检查（按 `tenantId:userId` 维度 `5` 次/15 分钟，超限抛 `115014`）；<br>3. 二选一核验：`totp` 调 `MfaTemplate#verifyTotp`（含防重放）；`password` 调 `RemoteUserService#getAuthUserById` + `PasswordUtil.matches`；失败累加计数抛 `115010`（超限抛 `115014`），成功清理频控计数；<br>4. 同事务软删 `ext_user_mfa`、物理删除 `ext_user_mfa_recovery`、清理防重放水位；**保留当前登录会话在线**。 |
| **`POST /admin/ext/auth-mfa/personal/recovery-codes/regenerate`** | `@SaCheckLogin`<br>`@OperateLog` | 入参 `MfaSelfVerifyRequest { verifyMode ("totp" \| "password"), verifyCode (@NotBlank) }` ➔ 出参 `MfaRecoveryCodesVO { recoveryCodes: string[] }`。<br>1. 未绑定抛 `115007`；敏感操作防暴破检查（同上，`115014`）+ 二选一核验（失败抛 `115010`）；<br>2. 同事务物理删除旧恢复码 + 生成新 8 组落库 + 更新 `ext_user_mfa.recovery_regenerated_time`；**保留当前登录会话在线**。 |

#### 3.4.3 管理台台账与重置端点（挂 `bootstrap` / `cloud-system`，按生效 `effectiveTenantId` 隔离）

| 端点 | 注解与权限 | 契约与越权守卫 |
| :--- | :--- | :--- |
| **`GET /admin/ext/auth-mfa/admin/policy`** | `@SaCheckLogin`<br>`@SaCheckPermission("ext:auth-mfa:list")` | 出参 `MfaAdminPolicyVO { enforcePolicy, exemptGrantTypes }`，供管理台页头只读展示全局安全策略徽标。 |
| **`GET /admin/ext/auth-mfa/admin/page`** | `@SaCheckLogin`<br>`@SaCheckPermission("ext:auth-mfa:list")` | 入参 `MfaAdminPageQuery extends PageQuery { String keyword }` ➔ 出参 `PageResult<MfaAdminRecordVO>`（`userId`、`username`、`nickname`、`deptName`、`boundTime`、`lastVerifiedTime`、`recoveryRegeneratedTime`、`remainingRecoveryCodes`）。<br>以 `ext_user_mfa` 为主表分页；若 `keyword` 非空，先调 `RemoteRecipientService#listActiveUserOptions(effectiveTenantId, keyword, 200)` 取得候选 `userIds`（为空直接返回空分页），绝不 JOIN `sys_user`；再经 `RemoteRecipientService#listUsersByIds` 批量补齐姓名/账号/部门与聚合未核销恢复码数量。 |
| **`POST /admin/ext/auth-mfa/admin/{userId}/reset`** | `@SaCheckLogin`<br>`@SaCheckPermission("ext:auth-mfa:reset")`<br>`@OperateLog` | 出参 `Result<Void>`。<br>1. 若 `Objects.equals(userId, currentUserId)` 且同属当前租户（禁止管理台自重置），直接抛 `115011`；<br>2. 经 `RemoteUserService#getAuthUserById(effectiveTenantId, userId)` 校验目标用户存在（否则抛 `115013`）；<br>3. 经 `RemotePermissionService#getRoleKeysByUserId(effectiveTenantId, userId)` 检查目标用户角色：若含 `super_admin`，且当前操作者非平台超管（`!(ownerTenantId == 0 && super_admin)`），直接抛 `115012`；<br>4. 校验目标用户存在有效 `ext_user_mfa`（否则抛 `115007`），同事务软删 `ext_user_mfa`、物理删除 `ext_user_mfa_recovery`、清理防重放水位；<br>5. 事务提交后调用 `LoginHelper.logoutByLoginType(SolidConstants.ADMIN_LOGIN_TYPE, LoginHelper.buildCompositeLoginId(String.valueOf(effectiveTenantId), String.valueOf(userId)))` **强退目标用户全部在线会话**。 |

---

### 3.5 二阶段状态机、双轨防爆破与组件设计

#### 3.5.1 全链路状态流转

```mermaid
flowchart TD
    L1["一阶段 POST /admin/auth/login<br/>(password / sms_otp / email_otp / social)"] --> HANDLER["AuthGrantHandler#authenticate<br/>核验主凭据"]
    HANDLER --> EVAL["MfaAuthChallengeEvaluator#evaluate<br/>豁免检查 + mfa:userId 锁检查 + getStatus"]
    EVAL -->|"无需 MFA"| HOOKS["postAuthenticateHooks<br/>➔ issueAdminSession ➔ 成功审计"]
    EVAL -->|"已绑定"| VERIFY_TKT["签发 VERIFY 挑战令牌 (5m, maxAttempts=5)<br/>封存 preservedExtras (含 socialBindTicket)"]
    VERIFY_TKT --> RESP1["HTTP 200 AdminLoginVO<br/>mfaRequired=true, mfaSetupRequired=false"]
    EVAL -->|"命中强制策略且未绑定"| SETUP_TKT["签发 SETUP 挑战令牌 (10m, maxAttempts=5)<br/>封存 preservedExtras"]
    SETUP_TKT --> RESP2["HTTP 200 AdminLoginVO<br/>mfaRequired=true, mfaSetupRequired=true"]
    RESP2 --> INIT["POST /admin/ext/auth-mfa/setup/init<br/>幂等生成/回放暂存 secret 与 otpauthUri"]
    INIT --> L2["二阶段 POST /admin/auth/login<br/>grantType=mfa + {challengeToken, code, method}"]
    RESP1 --> L2
    L2 --> MFA_H["MfaAuthGrantHandler#authenticate<br/>1. 核查 mfa:userId 锁 & inspect 挑战<br/>2. VERIFY 调 verifyTotp/RecoveryCode<br/>3. SETUP 调 completeForcedSetup"]
    MFA_H -->|"失败"| FAIL_SYNC["ChallengeTokenHelper 原子自毁计数<br/>+ AuthKernelSupport 记录 mfa:userId (101004)"]
    MFA_H -->|"成功"| CONSUME["consumeSnapshotIfValid + clearLoginFailure<br/>还原 preservedExtras"]
    CONSUME --> HOOKS
```

#### 3.5.2 核心类职责收敛

1. **`MfaChallengeStore`**（`ext-auth-mfa-auth`）：
   - 直接包装底座 `B54` **`ChallengeTokenHelper`**（自定义键前缀 `solid:ext:auth-mfa:challenge:`，注入 `ObjectProvider<StringRedisTemplate>`，`maxLocalEntries` 默认 `10000`）；
   - 挑战载荷 `MfaChallengePayload` 含：`stage`（`VERIFY` / `SETUP`）、`tenantId`、`tenantCode`、`tenantName`、`userId`、`deptId`、`username`、`nickname`、`loginType`、`roles`、`primaryGrantType`、`preservedExtras`；
   - 针对 `SETUP` 态首次调用 `setup/init` 生成的开户 `totpSecret` / `totpAlgorithm` / `totpDigits` / `totpPeriod`，采用独立的关联子键 `solid:ext:auth-mfa:setup-secret:<challengeToken>`（TTL 与剩余挑战有效期对齐，通过 Redis `SET ... NX` + 读写保证同一挑战令牌幂等返回同一密钥），二阶段成功消费挑战后顺带删除该暂存密钥；
   - Redis 开启期间遇 `DataAccessException` 严格抛出 `115002`/`115008` 或 `115001` 相关 Fail-Closed 异常（`ChallengeTokenHelper` 在装配了 `StringRedisTemplate` 时异常即抛 `BusinessException`，不静默退化）。
2. **`MfaAuthChallengeEvaluator`**（`ext-auth-mfa-auth`）：
   - 受 `@ConditionalOnProperty(prefix = "ateng.solid.ext.auth-mfa", name = "enabled", havingValue = "true")` 控制；
   - 校验 `exempt-grant-types`（大小写无关匹配，例如可配置豁免受信任企业 OIDC）；若命中豁免直接返回 `AuthChallengeDecision.none()`；
   - 调用 `AuthKernelSupport#assertNotLocked(tenantId, loginType, "mfa:" + userId, command.getClientIp())`（若处于二阶段 `101004` 锁定态，直接在此拦截抛 `LoginLockedException`）；
   - 调用 `RemoteMfaCredentialService#getStatus(tenantId, userId)`：
     - 已绑定（`enabled = true`）➔ 签发 `VERIFY` 挑战（`5m`，`methods = ["totp", "recovery_code"]`）；
     - 未绑定但命中 `enforce-policy`（`ALL_USERS` 或 `SUPER_ADMIN_ONLY && roles.contains("super_admin")`）➔ 签发 `SETUP` 挑战（`10m`，`methods = ["totp"]`）；
     - 其余情况返回 `AuthChallengeDecision.none()`。
3. **`MfaAuthGrantHandler`**（`ext-auth-mfa-auth`）：
   - `getGrantType()` 返回 `"mfa"`；**`isPrimaryLoginGrant()` 返回 `false`**；
   - 从 `command.getExtras()` 提取并校验 `challengeToken`、`code`、`method`（`"totp"` | `"recovery_code"`，缺省 `"totp"`；`SETUP` 态仅允许 `"totp"`）；
   - 先通过 `MfaChallengeStore#inspect(challengeToken)` 探查载荷（不存在/过期/已自毁抛 `115002`），随即校验 `AuthKernelSupport#assertNotLocked(tenantId, "admin", "mfa:" + userId, clientIp)`；
   - 按 `stage` + `method` 委派 `RemoteMfaCredentialService` 核验：
     - **失败**：先推进 `ChallengeTokenHelper#recordFailureAndConsumeIfExhausted(challengeToken)`，再调用 `AuthKernelSupport#recordLoginFailureOrThrowLock(tenantId, "admin", "mfa:" + userId, clientIp)`（达账户/IP 锁上限直接抛 `101004`）；若令牌因满 `5` 次自毁抛 `115002`，否则按原因抛 `115003`/`115004`/`115005`；
     - **成功**：立即执行 `MfaChallengeStore#consume(challengeToken)` 原子消费（若并发抢用导致返回 `null` 抛 `115002`），调用 `AuthKernelSupport#clearLoginFailure(tenantId, "admin", "mfa:" + userId)`；将 `preservedExtras` 放入内部还原表供 `resolveRecoveredExtras` 还原，设置 `auditLoginSuccessMessage`，若为 `SETUP` 态则将 8 组明文恢复码存入 `principal.sessionMetadata`。

---

### 3.6 配置 Schema、单开关处理器与 `prod` 双切片守卫

#### 3.6.1 `SolidExtAuthMfaProperties`（`ateng.solid.ext.auth-mfa.*`）

| 配置路径 | 类型 | 默认值 | 说明与约束 |
| :--- | :--- | :--- | :--- |
| `ateng.solid.ext.auth-mfa.enabled` | `boolean` | `false` | 扩展总开关（默认关闭，开启后通过 `ExtAuthMfaEnvironmentPostProcessor` 自动联动 `ateng.boot.mfa.enabled=true`） |
| `ateng.solid.ext.auth-mfa.enforce-policy` | `MfaEnforcePolicy` | `OPTIONAL` | 全局强制策略：`OPTIONAL`（用户自愿）、`SUPER_ADMIN_ONLY`（仅 `super_admin` 强制）、`ALL_USERS`（全员强制） |
| `ateng.solid.ext.auth-mfa.exempt-grant-types` | `List<String>` | `[]` | 豁免二阶段 MFA 挑战的一阶段 `grantType` 列表（如外部可信 `social`） |
| `ateng.solid.ext.auth-mfa.issuer` | `String` | `"Ateng Solid"` | TOTP `otpauth://` 签发方名称（不可含 `:` 或控制字符） |
| `ateng.solid.ext.auth-mfa.challenge-expire-seconds` | `int` | `300` | 登录期 `VERIFY` 挑战令牌有效期（秒，范围 `60 ~ 900`） |
| `ateng.solid.ext.auth-mfa.setup-challenge-expire-seconds` | `int` | `600` | 强制首绑 `SETUP` 挑战与个人中心绑定令牌有效期（秒，范围 `120 ~ 1800`） |
| `ateng.solid.ext.auth-mfa.challenge-max-attempts` | `int` | `5` | 单挑战令牌最大允许失败次数（范围 `3 ~ 10`） |
| `ateng.solid.ext.auth-mfa.in-memory-max-entries` | `int` | `10000` | 非 `prod` 无 Redis 时单机挑战令牌缓存上限 |
| `ateng.solid.ext.auth-mfa.sensitive-op-max-attempts` | `int` | `5` | 个人中心解绑/重生成恢复码滑窗最大失败次数（15 分钟） |
| `ateng.solid.ext.auth-mfa.sensitive-op-lock-seconds` | `int` | `900` | 个人中心高敏操作试错锁定秒数 |

#### 3.6.2 `ExtAuthMfaEnvironmentPostProcessor` 单开关联动

- 位于 `ateng-solid-ext-auth-mfa-api`（或公共配置包，经 `META-INF/spring/org.springframework.boot.env.EnvironmentPostProcessor` 注册，使 `bootstrap`、`cloud-auth`、`cloud-system` 三壳同源生效）：
  - 当 `ateng.solid.ext.auth-mfa.enabled=true` 时，以**最低优先级**（`addLast`，允许运维在 YAML 覆盖 TOTP 算法/位数等细节）写入 `ateng.boot.mfa.enabled=true` 与 `ateng.boot.mfa.replay.key-prefix=solid:mfa:replay:`；
  - 当 `ateng.solid.ext.auth-mfa.enabled=false` 时，**完全不插入任何属性覆盖**，避免压制下游二开项目 `biz-*` 单独使用 `ateng-boot-mfa`。

#### 3.6.3 `prod` 双切片启动期 Fail-Fast 阻断清单

当 `ateng.solid.ext.auth-mfa.enabled=true` 且激活 `prod` / `production` / `prod-*` / `prod_*` Profile 时，命中任一项抛出 `IllegalStateException`：

| 归属切片 | 守卫类与校验清单 |
| :--- | :--- |
| **`auth` 切片**<br>`ExtAuthMfaAuthProdFailFastGuard` | 1. 必须存在 `StringRedisTemplate` Bean（严禁挑战令牌在集群退化为本地内存）；<br>2. 必须存在 `MfaTemplate` Bean（防止 `ateng.boot.mfa.enabled` 被意外覆写关闭）；<br>3. `issuer` 非空且不含 `:` 或控制字符。 |
| **`storage` 切片**<br>`ExtAuthMfaStorageProdFailFastGuard` | 1. 必须存在 `StringRedisTemplate` Bean；<br>2. 装配的 `MfaReplayGuard` 必须为分布式 `RedisMfaReplayGuard`（严禁 `InMemoryMfaReplayGuard`）；<br>3. `ateng.boot.mfa.replay.failure-policy` 必须为 `FAIL_CLOSED`（禁 `FAIL_OPEN` 静默绕过防重放）；<br>4. `ateng.boot.mybatis-plus.crypto.secret-key` 必须非空、非占位符且合法字节长度（16/24/32 字节），保证 `StrictEncryptTypeHandler` 正常工作。 |

---

### 3.7 业务错误码（`ExtAuthMfaResultCode`，`115001 ~ 115014`）

| 错误码 | 枚举常量 | 触发条件与底座 `MfaResultCode` 映射 | 默认提示文案 |
| :---: | :--- | :--- | :--- |
| `115001` | `MFA_EXTENSION_DISABLED` | 扩展未启用或 Cloud 跨壳配置漂移（`RemoteMfaCredentialDubboFacade` 弱注入为空） | `多因素认证服务未启用` |
| `115002` | `MFA_CHALLENGE_INVALID` | 登录 `challengeToken` 不存在、已过期、非期望阶段、已被并发消费或试错 5 次已自毁 | `多因素认证挑战已失效或过期，请重新登录` |
| `115003` | `MFA_TOTP_CODE_INVALID` | 6 位 TOTP 格式非法或校验不匹配（映射底座 `63001`/`63002`） | `动态验证码错误或已过期` |
| `115004` | `MFA_TOTP_CODE_REPLAYED` | 同一 30s 时间步动态码已被核销过（映射底座 `63003`） | `当前周期验证码已使用，请等待下一个动态码` |
| `115005` | `MFA_RECOVERY_CODE_INVALID` | 恢复码格式错误、未匹配或并发 CAS 影响行 `0`（映射底座 `63006`） | `恢复码无效或已被使用` |
| `115006` | `MFA_ALREADY_BOUND` | 个人中心或首绑确认时用户已启用有效 MFA 记录（或唯一键冲突） | `当前账号已启用多因素认证，请勿重复绑定` |
| `115007` | `MFA_NOT_BOUND` | 用户未启用 MFA 却执行解绑、重生成恢复码或管理员重置 | `当前账号尚未启用多因素认证` |
| `115008` | `MFA_BIND_SESSION_INVALID` | 个人中心 `bindToken` 不存在、已过期、并发消费或试错耗尽 | `绑定会话已失效，请重新获取二维码` |
| `115009` | `MFA_SELF_UNBIND_FORBIDDEN` | 账号命中 `enforce-policy` 强制多因素策略时尝试自助解绑 | `当前安全策略要求强制开启多因素认证，禁止自助解绑` |
| `115010` | `MFA_SECONDARY_VERIFY_FAILED` | 个人中心解绑或重生成恢复码时 TOTP 码或登录密码核验失败 | `二次安全验证未通过，请核对后重试` |
| `115011` | `MFA_ADMIN_SELF_RESET_FORBIDDEN` | 管理员在 `54000` 管理台尝试重置本人 MFA（引导走个人中心） | `不能在管理台重置本人多因素认证，请前往个人中心操作` |
| `115012` | `MFA_ADMIN_RESET_SUPER_ADMIN_FORBIDDEN` | 非平台超级管理员试图重置拥有 `super_admin` 角色的目标用户 | `无权重置平台超级管理员的多因素认证` |
| `115013` | `MFA_TARGET_USER_NOT_FOUND` | 当前工作租户下目标用户不存在或已被删除 | `目标用户不存在或不在当前租户作用域内` |
| `115014` | `MFA_SENSITIVE_OP_LOCKED` | 个人中心解绑/重生成恢复码连续核验失败触发短时频控锁定 | `安全校验失败次数过多，请稍后再试` |

---

## 4. Cloud 网关双路由、白名单、Compose 与 `customize.sh` 裁剪规范

### 4.1 网关双路由优先级、边缘白名单与共享安全拦截同步

| 配置载体 | 同步变更明细（均包裹 `# === EXT:AUTH_MFA_CFG:START/END ===` 或 manifest 管理） |
| :--- | :--- |
| `ateng-solid-cloud-gateway/src/main/resources/application.yml` | 1. 路由 `id: solid-ext-auth-mfa-manage`（`uri: lb://ateng-solid-cloud-system`、`order: -10`、`predicates: Path=/admin/ext/auth-mfa/personal/**, /admin/ext/auth-mfa/admin/**`）；<br>2. 路由 `id: solid-ext-auth-mfa-setup`（`uri: lb://ateng-solid-cloud-auth`、`order: 0`、`predicates: Path=/admin/ext/auth-mfa/setup/**`）；<br>3. `exclude-paths` 仅放行 `/admin/ext/auth-mfa/setup/**`（**严禁放行 `/personal/**` 与 `/admin/**`**）。 |
| `deploy/nacos/ateng-solid-cloud-gateway.yaml` | 同步新增上述双路由与单条 `exclude-paths` 条目 |
| `deploy/nacos/gateway-routes.json` | 同步新增 `solid-ext-auth-mfa-manage`（`order: -10`）与 `solid-ext-auth-mfa-setup`（`order: 0`）两条路由对象 |
| `ateng-solid-security/.../SolidSecurityWebMvcConfigurer.java` | 在 `excludePathPatterns(...)` 同步登记 `"/admin/ext/auth-mfa/setup/**"` |
| **契约测试联动提醒** | **必改**：同步更新 `GatewayYamlBaselineTest`（`exclude-paths` 列表与长度断言）、`CloudConfigTemplatesContractTest`（`exclude-paths` 与 `default-exclude-params` 断言）与 `SolidSecuritySpiTest`。 |

### 4.2 YAML 围栏与 Compose 围栏清单

- **YAML 围栏 `AUTH_MFA_CFG`**：
  - `ateng-solid-bootstrap/src/main/resources/application.yml` & `application-local.example.yml`：写入 `ateng.boot.mfa.enabled: ${SOLID_EXT_AUTH_MFA_ENABLED:false}`（作初始保底，开启时由 `ExtAuthMfaEnvironmentPostProcessor` 兜底对齐）与完整 `ateng.solid.ext.auth-mfa.*` 配置块；
  - `ateng-solid-cloud/ateng-solid-cloud-auth/src/main/resources/application.yml`、`application-local.example.yml`、`deploy/nacos/ateng-solid-cloud-auth.yaml`：含 `ateng.solid.ext.auth-mfa.{enabled, enforce-policy, exempt-grant-types, issuer, challenge-expire-seconds, setup-challenge-expire-seconds, challenge-max-attempts, in-memory-max-entries}`；
  - `ateng-solid-cloud/ateng-solid-cloud-system/src/main/resources/application.yml`、`application-local.example.yml`、`deploy/nacos/ateng-solid-cloud-system.yaml`：含 `ateng.solid.ext.auth-mfa.{enabled, enforce-policy, issuer, setup-challenge-expire-seconds, sensitive-op-max-attempts, sensitive-op-lock-seconds}` 与 `ateng.boot.mfa.replay.failure-policy: FAIL_CLOSED`；
  - `ateng-solid-cloud/ateng-solid-cloud-gateway/src/main/resources/application.yml`、`deploy/nacos/ateng-solid-cloud-gateway.yaml`、`ateng-solid-cloud/application-cloud-local.example.yml`：双路由、单白名单与云端本地开关。
- **Compose 围栏 `AUTH_MFA_COMPOSE`**（`deploy/compose/.env.example`）：
  ```dotenv
  # === EXT:AUTH_MFA_COMPOSE:START ===
  SOLID_EXT_AUTH_MFA_ENABLED=false
  SOLID_EXT_AUTH_MFA_ENFORCE_POLICY=OPTIONAL
  SOLID_EXT_AUTH_MFA_ISSUER=Ateng Solid
  # === EXT:AUTH_MFA_COMPOSE:END ===
  ```

### 4.3 `scripts/customize/extensions-manifest.mjs` 登记规格

在 `OFFICIAL_EXTENSIONS` 新增 `id: 'auth-mfa'`（并在 `T5` 为 `extensions-manifest.mjs` 的 `pruneFrontendExtensionAssets` 补齐对 `adminWeb.packageDependencies` 的 `package.json` 裁剪能力后执行 `workspace.sh sync-tools` 单向分发）：

```javascript
{
  id: 'auth-mfa',
  label: 'TOTP 多因素认证与恢复码',
  description: 'RFC 6238 TOTP 动态口令、一次性恢复码、二阶段挑战短路、强制首绑闭环与台账重置',
  requiresExtensions: [],
  requiresServer: true,
  skipProdFiles: false,
  anchorsExclusionPaths: [],
  anchorsExclusionMarkerIds: ['AUTH_MFA_DEP', 'AUTH_MFA_CFG', 'AUTH_MFA_COMPOSE'],
  anchorsExclusionPatterns: [/ateng\.boot\.mfa\./g, /ateng-boot-mfa/g, /@atengk\/barcode-vue/g],
  runtimeToggleConfigKeys: ['ateng.solid.ext.auth-mfa.enabled', 'ateng.boot.mfa.enabled'],
  runtimeToggleEnvVars: ['SOLID_EXT_AUTH_MFA_ENABLED'],
  server: {
    mavenModules: [
      'ateng-solid-ext-auth-mfa-api',
      'ateng-solid-ext-auth-mfa-auth',
      'ateng-solid-ext-auth-mfa-storage',
    ],
    hostDependencies: [
      { pomRelPath: 'ateng-solid-bootstrap/pom.xml', artifactId: 'ateng-solid-ext-auth-mfa-auth', markerId: 'AUTH_MFA_DEP' },
      { pomRelPath: 'ateng-solid-bootstrap/pom.xml', artifactId: 'ateng-solid-ext-auth-mfa-storage', markerId: 'AUTH_MFA_DEP' },
      { pomRelPath: 'ateng-solid-cloud/ateng-solid-cloud-auth/pom.xml', artifactId: 'ateng-solid-ext-auth-mfa-auth', markerId: 'AUTH_MFA_DEP' },
      { pomRelPath: 'ateng-solid-cloud/ateng-solid-cloud-system/pom.xml', artifactId: 'ateng-solid-ext-auth-mfa-storage', markerId: 'AUTH_MFA_DEP' },
    ],
    extraPaths: [
      'ateng-solid-cloud/ateng-solid-cloud-auth/src/main/java/io/github/atengk/solid/cloud/auth/config/ExtAuthMfaDubboReferenceConfiguration.java',
      'ateng-solid-cloud/ateng-solid-cloud-system/src/main/java/io/github/atengk/solid/cloud/system/facade/RemoteMfaCredentialDubboFacade.java',
      // 同步补齐 T1 / T2 新增的 bootstrap、cloud-auth、cloud-system、cloud-gateway 集成测试精确路径
    ],
    classSuffixes: ['ExtAuthMfaProperties', 'MfaChallengeStore', 'MfaAuthGrantHandler'],
    yamlMarkerBlocks: [
      { fileRelPath: 'ateng-solid-bootstrap/src/main/resources/application.yml', markerId: 'AUTH_MFA_CFG' },
      { fileRelPath: 'ateng-solid-bootstrap/src/main/resources/application-local.example.yml', markerId: 'AUTH_MFA_CFG' },
      { fileRelPath: 'ateng-solid-cloud/ateng-solid-cloud-auth/src/main/resources/application.yml', markerId: 'AUTH_MFA_CFG' },
      { fileRelPath: 'ateng-solid-cloud/ateng-solid-cloud-auth/src/main/resources/application-local.example.yml', markerId: 'AUTH_MFA_CFG' },
      { fileRelPath: 'ateng-solid-cloud/ateng-solid-cloud-system/src/main/resources/application.yml', markerId: 'AUTH_MFA_CFG' },
      { fileRelPath: 'ateng-solid-cloud/ateng-solid-cloud-system/src/main/resources/application-local.example.yml', markerId: 'AUTH_MFA_CFG' },
      { fileRelPath: 'ateng-solid-cloud/ateng-solid-cloud-gateway/src/main/resources/application.yml', markerId: 'AUTH_MFA_CFG' },
      { fileRelPath: 'ateng-solid-cloud/application-cloud-local.example.yml', markerId: 'AUTH_MFA_CFG' },
      { fileRelPath: 'deploy/nacos/ateng-solid-cloud-auth.yaml', markerId: 'AUTH_MFA_CFG' },
      { fileRelPath: 'deploy/nacos/ateng-solid-cloud-system.yaml', markerId: 'AUTH_MFA_CFG' },
      { fileRelPath: 'deploy/nacos/ateng-solid-cloud-gateway.yaml', markerId: 'AUTH_MFA_CFG' },
    ],
    gatewayRouteIds: ['solid-ext-auth-mfa-manage', 'solid-ext-auth-mfa-setup'],
    gatewayExcludePaths: ['/admin/ext/auth-mfa/setup/**'],
    securityExcludePaths: ['/admin/ext/auth-mfa/setup/**'],
  },
  adminWeb: {
    moduleDirs: ['src/modules/ext-auth-mfa'],
    extraPaths: ['tests/extensions/extAuthMfaViews.spec.ts'],
    jsMarkerBlocks: [],
    packageDependencies: ['@atengk/barcode-vue'],
  },
  adminWebVben: {
    moduleDirs: ['apps/web-solid/src/modules/ext-auth-mfa'],
    extraPaths: [],
    jsMarkerBlocks: [],
    cspellWords: ['totp', 'otpauth'],
  },
  e2e: {
    extraPaths: [
      'e2e/src/clients/ext-auth-mfa-api-client.ts',
      'e2e/src/utils/totp.ts',
      'e2e/tests/e2e/ext-auth-mfa.spec.ts',
    ],
  },
  compose: {
    markerIds: ['AUTH_MFA_COMPOSE'],
    envVars: [
      'SOLID_EXT_AUTH_MFA_ENABLED',
      'SOLID_EXT_AUTH_MFA_ENFORCE_POLICY',
      'SOLID_EXT_AUTH_MFA_ISSUER',
    ],
    envDefaults: {
      SOLID_EXT_AUTH_MFA_ENFORCE_POLICY: 'OPTIONAL',
      SOLID_EXT_AUTH_MFA_ISSUER: 'Ateng Solid',
    },
  },
}
```

---

## 5. 双轨前端最小接缝与 `modules/ext-auth-mfa/` 对称实现规格

### 5.1 第 5 核心壳位 `login-challenge` 与双轨登录水合改造

在不静态导入任何 `modules/ext-*`、保持核心扩展无关的前提下，对双端 `extensions/types.ts`、`useExtensionSlots.ts`（/ `use-extension-slots.ts`）、`auth` Store、`login` 视图与编排 Hook 做极简对称扩展：

1. **新增第 5 核心壳位 `login-challenge`**：
   - 双端 `SOLID_SLOT_TARGETS` 扩展为 `['login-tab', 'login-extra', 'login-challenge', 'header-right', 'profile-tab']`；
   - `useExtensionSlots.ts` 与 `use-extension-slots.ts` 在判定 `'login'` 上下文模式时包含 `resolvedTarget === 'login-challenge'`；
   - 新增扩展无关 TS 契约（双端对齐）：
     ```ts
     export interface SolidLoginChallengeContext {
       challengeType: 'mfa';
       setupRequired: boolean;
       challengeToken: string;
       methods: readonly string[];
       expireSeconds: number;
       tenantCode: string;
       recoveryCodes?: readonly string[];
     }

     export interface SolidLoginChallengeSlotProps {
       context: SolidSlotContext;
       challenge: SolidLoginChallengeContext;
       submitting: boolean;
       isLocked: boolean;
       isIpLocked: boolean;
       submitChallengeGrant: (payload: SolidGrantLoginPayload) => Promise<void>;
       completeAuthenticatedLogin: () => Promise<void>;
       cancelChallenge: () => void;
       reportError: (error: unknown, fallbackMessage?: string) => void;
       clearError: () => void;
       reportNotice: (notice: string | SolidLoginNoticePayload) => void;
       clearNotice: () => void;
     }
     ```
2. **`admin-web` 与 `admin-web-vben` 同步对齐改造**：
   - **VBen 端先补缺口**：`apps/web-solid/src/views/_core/authentication/use-login-auth.ts` 补齐 `reportNotice`/`clearNotice` 与 `login-tab`/`login-extra`/`login-challenge` 透传（与 `admin-web` 完全对齐）；
   - **双端 `AdminLoginVO` 类型对齐**：补充可选 `mfaRequired?`、`mfaSetupRequired?`、`mfaChallengeToken?`、`mfaMethods?`、`mfaChallengeExpireSeconds?`、`mfaRecoveryCodes?`；
   - **拦截二阶段挑战态与强绑恢复码确认态**：
     - **自研端（`admin-web`）**：`authStore.login` 收到 `result.mfaRequired === true` 时**立即原样返回 `result`，严禁写入 `tokenValue` 或修改本地租户/登录态**；`useLoginAuth` 检查到 `mfaRequired` 切入 `activeChallenge` 状态（渲染 `login-challenge` 槽位组件），保存 `rememberAccount`（仅一阶段账密成功且非挑战或二阶段完成时生效）；当二阶段收到有效 `tokenValue` 且 `mfaRecoveryCodes?.length > 0` 时，暂不调用 `finalizeAuthenticatedLogin`，先更新 `activeChallenge.recoveryCodes` 停留在确认页，待用户点击“我已妥善保存，进入工作台”触发 `completeAuthenticatedLogin()` 才执行路由跳转；
     - **VBen 端（`admin-web-vben`）**：当前 `store/auth.ts#login` 在 `loginApi()` 后直接调 `setAccessToken` + `fetchUserInfo()`；须改造或提供双阶段返回逻辑——当 `session.mfaRequired === true` 时**不写 `accessToken`、不调 `fetchUserInfo()`**，向 `use-login-auth.ts` 返回挑战载荷切入 `login-challenge`；当 `tokenValue` 有效但 `session.mfaRecoveryCodes?.length > 0` 时，先写入 `accessToken` 并完成 `fetchUserInfo()` 数据准备（保持登录区显示 `MfaRecoveryCodesPanel` 而不触发 `router.replace` 跳走），待用户点确认按钮才执行 `router.replace(targetPath)`。
   - **防遗失兜底**：在 `login-challenge` 确认恢复码态若用户刷新页面，下一次一阶段登录会自然进入正常 `VERIFY` 态，已生效的 `ext_user_mfa` 状态无任何受损。

### 5.2 双端 `modules/ext-auth-mfa/` 对称结构与组件选型

| 模块文件 | `admin-web`（`@atengk/element-plus` + `@atengk/barcode-vue/qrcode`） | `admin-web-vben`（`antdv-next` 原生零 `@atengk/*`） |
| :--- | :--- | :--- |
| `index.ts` | 注册 2 个插槽：① `login-challenge`（`key: 'mfa'`, `isAvailable: ctx => ctx.hasExtension('auth-mfa')`）；② `profile-tab`（`key: 'mfa'`, `label: '多因素认证'`, `order: 25`, `isAvailable: ctx => ctx.hasExtension('auth-mfa')`）。动态菜单 `54000` 自动解析 views `ext/auth-mfa/index`。 | 同左对称（确保目录名 `ext-auth-mfa` 匹配 VBen `registry.ts` 自动扫描公约） |
| `api.ts` | 强类型封装 `/admin/ext/auth-mfa/setup/init`、`/personal/*`（5 端点）与 `/admin/*`（3 端点） | 同左 1:1 对称 |
| `components/MfaLoginChallenge.vue` | `VERIFY` 态使用 `<AtengOtpInput :length="6" type="numeric" autofocus />`（支持 `enter`/`complete` 自动提交）+ 切换“使用一次性恢复码”文本输入（兼容 `XXXXX-XXXXX` 粘贴）；`SETUP` 态挂载 `<AtengQRCode>`（子路径 `@atengk/barcode-vue/qrcode`）+ 密钥复制 + `<AtengOtpInput>` 激活 + `<MfaRecoveryCodesPanel>` 确认保存后进工作台。 | 严格使用 `antdv-next` 原生 `<InputOTP>` 与 `<QRCode>` 实现像素/语义对称交互 |
| `components/MfaProfileTab.vue` | 顶部检查超管跨租户观察态提示（锁定归属租户不受切换影响）；未绑定态“立即启用”触发 `/personal/bind/init` 弹窗扫码 + `AtengOtpInput` 确认 ➔ `<MfaRecoveryCodesPanel>`；已绑定态展示状态卡片、剩余恢复码个数（`<= 2` 醒目预警）、“重新生成恢复码”与“解绑 MFA”（命中强制策略禁用按钮并提示原因；未禁用时弹窗提供 TOTP/密码二选一核验）。 | 同左对称（观察态检测消费 VBen `useTenantStore`） |
| `components/MfaRecoveryCodesPanel.vue` | 8 组等宽恢复码网格展示 + 一键复制全部 + 下载 `.txt` 备份文件 + 勾选/明确按钮确认（防误跳过）。 | 同左对称 |
| `views/MfaAdminView.vue` | 按 `1440px` 列宽预算与双卡分体规范构建（1 个检索框按账号/昵称关键字过滤，默认单行不折叠）：页头只读 `enforcePolicy` 策略 Tag；表格列：`登录账号`、`用户昵称`、`归属部门`、`绑定时间`、`最近验证时间`、`剩余恢复码`（`<= 2` 告警 Tag）、`操作`（`重置 MFA`，`v-permission="'ext:auth-mfa:reset'"`，当前登录人行禁用自重置并提示走个人中心）。 | 同左对称（VBen `useVbenVxeGrid` / `antdv-next` Table + `Page` 容器） |

### 5.3 双轨对称 `data-testid` 契约

| 区域 | 对称 `data-testid` 标识 |
| :--- | :--- |
| **登录挑战容器与首绑** | `login-challenge-panel`、`mfa-challenge-method-switch`、`mfa-challenge-otp-input`、`mfa-challenge-recovery-input`、`mfa-challenge-submit-btn`、`mfa-challenge-cancel-btn`、`mfa-setup-qrcode`、`mfa-setup-secret-text`、`mfa-recovery-codes-panel`、`mfa-recovery-download-btn`、`mfa-recovery-confirm-enter-btn` |
| **个人中心 MFA 页签** | `profile-mfa-observation-hint`、`profile-mfa-status-card`、`profile-mfa-bind-btn`、`profile-mfa-bind-qrcode`、`profile-mfa-bind-confirm-btn`、`profile-mfa-regenerate-btn`、`profile-mfa-unbind-btn`、`profile-mfa-verify-mode-select`、`profile-mfa-verify-submit-btn` |
| **管理台 `54000` 台账页** | `mfa-admin-policy-tag`、`mfa-admin-keyword-input`、`mfa-admin-table`、`mfa-admin-reset-btn-<userId>` |

---

## 6. 验证门禁、零后门 `e2e/` 验收与裁剪回归矩阵

> 执行时机严格遵守 [`AGENTS.md`](../../AGENTS.md) 规范：日常增量开发按需跑受影响单测，最终合入/推送前执行全量验证门禁。

1. **后端单元、H2 双模迁移与 Cloud/ArchUnit 验收**：
   - `ateng-solid-common` & `ateng-solid-auth`：`AuthService#login` 挑战短路不触发 `postAuthenticateHooks`、不写失败审计、不签发会话；`AdminLoginVO` 增量字段兼容性；`isPrimaryLoginGrant()` 过滤 `login-config`；`preservedExtras` 透传并在二阶段成功后触发 Hook（Hook 失败不回滚挑战消费）；
   - `ateng-solid-ext-auth-mfa-auth`：`MfaChallengeStore` 基于 `ChallengeTokenHelper` 原子自毁、`setup/init` 同令牌幂等密钥、`MfaAuthChallengeEvaluator` 三档 `enforce-policy` 与 `exempt-grant-types`、`MfaAuthGrantHandler` 并轨 `mfa:<userId>` `101004` 防爆破锁、`ExtAuthMfaAuthProdFailFastGuard` 全项触发；
   - `ateng-solid-ext-auth-mfa-storage`：H2 MySQL/PostgreSQL 双模迁移 `ext_user_mfa` / `ext_user_mfa_recovery` 与 `54000~54002` 种子、`StrictEncryptTypeHandler` 错误密钥立即抛错、恢复码条件更新防并发双花、`UserDeletedEvent` 同库清理、个人中心观察态隔离/强制策略禁解绑/二选一核验/保留会话、管理台禁自重置/禁越权重置超管/强退全会话、`ExtAuthMfaStorageProdFailFastGuard` 全项触发；
   - `ateng-solid-bootstrap` & `ateng-solid-cloud-*`：单开关 `ExtAuthMfaEnvironmentPostProcessor`（关闭态零干预 `biz-*`）、开关关/开集成测试、跨壳漂移 `115001`、网关双路由优先级（`/setup/**` 白名单放行 `cloud-auth`，`/personal/**` 与 `/admin/**` 走 `cloud-system` 拦截匿名）、`GatewayYamlBaselineTest`/`CloudConfigTemplatesContractTest`/`SolidSecuritySpiTest` 及全套 ArchUnit 100% 通过。
2. **双轨前端 Vitest 测试**：
   - 自研端（`tests/extensions/extAuthMfaViews.spec.ts` + `extensionArchitecture.spec.ts`）与 VBen 端（`__tests__/ext-auth-mfa.spec.ts` + `extension-architecture.spec.ts`）：覆盖 `login-challenge` 壳位懒加载、收到 `mfaRequired=true` 不写凭证、`SETUP` 恢复码确认防提前跳转、`MfaProfileTab` 二选一核验与观察态提示、`MfaAdminView` 自重置禁用与核心零静态导入守卫。
3. **全栈零后门 `e2e/` 与 `customize.sh --mode full` 裁剪回归**：
   - 新增纯标准 Node RFC 6238 计算工具 `e2e/src/utils/totp.ts`（根据绑定初始化返回的真实 `secret` 实时生成 6 位 TOTP，严禁服务端测试后门）与 `e2e/tests/e2e/ext-auth-mfa.spec.ts`；
   - **`ext=off`**：`login-config` 无 `auth-mfa`、`enabledGrantTypes` 无 `mfa`、个人中心无 MFA 页签、`1000` 目录下无 `54000 多因素认证`、直调 `/admin/ext/auth-mfa/**` 拒止；
   - **`ext=on`（单体 + Cloud 三壳双态，自研 + VBen 双端）**：① 个人中心扫码绑定 ➔ 恢复码下载/显示；② 登出重登分别验证 TOTP 正确登录、同 30s 周期重放拦截（`115004`）、恢复码单次核销；③ 错误试错 5 次验证挑战自毁与 `mfa:<userId>` `101004` 锁定（同账号此时账密仍可一阶段进入挑战前再被拦截）；④ 社交首登绑定（`socialBindTicket`）叠加 MFA 挑战成功自动建立社交绑定；⑤ 切换 `enforce-policy=SUPER_ADMIN_ONLY`/`ALL_USERS` 穿透“强制首绑防死锁 + 恢复码确认防吞 + 禁止自助解绑（`115009`）”；⑥ 管理台 `54000` 重置目标用户 MFA 并核验原会话即刻失效（`401`）与 `@OperateLog` 留痕；
   - **`customize.sh --mode full`**：验证剔除 `auth-mfa` 时三切片、2 个 Cloud 薄桥接、双路由与单白名单、`AUTH_MFA_*` 围栏、双前端模块目录及自研端 `@atengk/barcode-vue` 依赖零残留净除，且 `guards.mjs` 零误报、双端构建与全套 ArchUnit 全绿。

---

## 7. 有序实施工单拆解（Tickets `T0 ~ T6`）

| 顺位 | 工单标题与归属仓 | 前置依赖 | 核心交付物与完成后准入线 |
| :---: | :--- | :---: | :--- |
| **`T0`** | **上游底座 `B51`/`B53`/`B54`/`B61` 与 `U24`/`U25` 本地联调就绪**（外部三底座） | 无 | ✅ **本地联调已就绪**：`ateng-boot` `1.2.2-SNAPSHOT`（含 `ateng-boot-mfa`、`Base32Util`、`ChallengeTokenHelper`、`StrictEncryptTypeHandler`）已安装至 Maven 本地仓；`ateng-ui` `AtengOtpInput`（`U24`）与 `@atengk/barcode-vue/qrcode`（`U25`）已发布至本地 Yalc（合入 `main` 前仍须待三底座正式发版并锁回正式版本号） |
| **`T1`** | **共享内核挑战接缝、纯契约 `api` 与持久化 `storage` 切片落地**（`ateng-solid-server`） | `T0` | `common` 新增 `AuthChallengeEvaluator`/`Context`/`Decision` 与 `AuthGrantHandler#isPrimaryLoginGrant`/`resolveRecoveredExtras`；`auth` 改造 `AuthService#login` 与 `AdminLoginVO`；`security` 放行 `/setup/**`；新建 `ext-auth-mfa-api`（`RemoteMfaCredentialService` 4 方法 + DTO/Command + `ExtAuthMfaEnvironmentPostProcessor`）与 `ext-auth-mfa-storage`（MySQL/PG DDL + `54000~54002` 种子 + `StrictEncryptTypeHandler` + `UserDeletedEvent` 监听 + `/personal/**` & `/admin/**` 控制器 + H2 双模单测） |
| **`T2`** | **`ext-auth-mfa-auth`、Cloud 双薄桥接、网关双路由与脱敏/守卫**（`ateng-solid-server`） | `T1` | 新建 `ext-auth-mfa-auth`（`MfaChallengeStore`、`MfaAuthChallengeEvaluator`、`MfaAuthGrantHandler`、`/setup/init`、`prod` 双切片 Fail-Fast 守卫、`115001~115014`）；挂载 `bootstrap`/`cloud-auth`/`cloud-system` 与 2 Cloud 薄桥接；更新网关双路由、单白名单、Nacos 模板、脱敏字段、契约测试与三切片 `CONTEXT.md` / `CONTEXT-MAP.md`（已先行落地 [`ADR-0016`](../../ateng-solid-server/docs/adr/0016-ext-auth-mfa-challenge-seam-and-three-slice.md)） |
| **`T3`** | **自研管理端 `login-challenge` 壳位、接入 `barcode-vue/qrcode` 与 MFA 模块**（`ateng-solid-admin-web`） | `T0`、`T2` | 扩展 `extensions/types.ts`、`useExtensionSlots.ts`、`stores/auth.ts`、`useLoginAuth.ts`、`login/index.vue` 支持 `login-challenge` 与恢复码防丢确认；`package.json` 链接 `@atengk/barcode-vue`；新增 `src/modules/ext-auth-mfa/` 与 Vitest 单测 |
| **`T4`** | **VBen 生态端 `login-challenge` 壳位、`reportNotice` 补齐与 MFA 模块**（`ateng-solid-admin-web-vben`） | `T2` | 补齐 `use-login-auth.ts` `reportNotice`/`clearNotice` 透传；对称升级 `extensions/types.ts`、`use-extension-slots.ts`、`store/auth.ts`、`login.vue`；新增 `apps/web-solid/src/modules/ext-auth-mfa/`（`antdv-next` `InputOTP`/`QRCode`）与 Vitest 单测 |
| **`T5`** | **Compose 围栏与 `customize.sh` Manifest 集成及裁剪回归**（根仓 + 分发各子仓） | `T2`–`T4` | `deploy/compose/.env.example` 增加 `EXT:AUTH_MFA_COMPOSE`；升级 `extensions-manifest.mjs` 支持前端 `packageDependencies` 剔除并登记 `auth-mfa`，运行 `workspace.sh sync-tools` 分发；跑通 `--mode full` 物理裁剪回归 |
| **`T6`** | **零后门 RFC 6238 全栈 E2E 与模块文档逆向沉淀**（全仓） | `T5` | 落地 `e2e/src/utils/totp.ts` 与 `e2e/tests/e2e/ext-auth-mfa.spec.ts`（`ext=off`/`ext=on` 单体+Cloud 双端全闭环）；全量验证全绿后按 [`documentation-specification.md`](../agents/documentation-specification.md) 补齐三切片 `README.md` 并刷新子仓/根仓 `llms.txt` |

---

## 8. 领域词汇表定稿锚点（供 `T2` 建模块时落盘 `CONTEXT.md`）

> 以下术语经 `/grill-with-docs` 双轮访谈定稿；其中 `二阶段认证挑战` 与 `登录认证挑战` 已同步写入 `ateng-solid-auth/CONTEXT.md` 与 `ateng-solid-admin-web/CONTEXT.md`，其余 4 条随 `T2` 创建三切片模块 `CONTEXT.md` 时原样落盘，严禁漂移至 `_Avoid_` 反模式词：

**TOTP 绑定凭证 (TOTP Credential)**:
用户在 `ext_user_mfa` 中经 6 位确认码激活后持久化的多因素认证状态，包含严格加密且永不离开持久切片进程的 Base32 密钥及固化于绑定时刻的算法参数，以存在未删行唯一表示“已启用”。
_Avoid_: 使用 `status` 枚举列持久化“待激活”半绑定记录，或将存储层加密密钥/密文透传至认证进程解密

**强制首绑态 (Forced MFA Setup)**:
当用户命中 `enforce-policy` 全局强制多因素认证策略但尚未存在有效绑定凭证时触发的特殊二阶段挑战形态，允许用户在不持有正式会话的前提下基于挑战令牌原地完成扫码绑定、领取一次性恢复码并合流签发管理端会话。
_Avoid_: 允许未绑定用户先拿正式令牌再引导去个人中心（绕过策略），或直接阻断报错造成无解死锁

**一次性恢复码 (Recovery Code)**:
用户在无法访问手机认证器时使用的单次应急替代凭证，生成即以加盐慢哈希批量落库、仅在初始化或重生成瞬间向用户展示一次明文，核销遵循原子条件更新并随解绑、重生成、重置或删人同事务物理清除。
_Avoid_: 明文存库、允许同一恢复码重复核销，或允许未验证的短信/邮箱渠道替代恢复码

**同时间步防重放 (Step Replay Guard)**:
记录用户最近一次成功核销的 TOTP 30 秒时间步高水位，拒绝同一时间周期内相同动态口令在容差窗口期内被二次消费的分布式防护机制。
_Avoid_: 允许同一组 6 位 TOTP 验证码在 30 秒有效期内被截获后二次重放登录
