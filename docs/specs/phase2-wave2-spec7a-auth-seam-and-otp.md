# 第二阶段 Wave 2 详细实施规格 — Spec 7A：认证共享内核深接缝与双通道验证码登录 (`ext-auth-otp`)

> **文档状态**：`已落地 · T1 ~ T6 已完成并通过全栈 E2E 验收（待提交合入）`（依据 [`AGENTS.md`](../../AGENTS.md) 重型任务门禁；本规格按有序工单 `T1 ~ T6` 实现并在单体与 Cloud 双端双态黑盒验收全部通过后完成逆向文档同步）。
>
> **上游蓝图与决策真源**：[Wave 2 总蓝图](./phase2-wave2-extensions-blueprint.md) · [R2 一手认证接缝调研](./_research/phase2-wave2-auth-otp-social-seams.md) · [`ADR-0005`](../adr/0005-kernel-plus-pluggable-extensions.md) · [`ADR-0013`（后端认证接缝与 OTP 存储决策）](../../ateng-solid-server/docs/adr/0013-auth-kernel-seam-and-ext-auth-otp-store.md) · [`contracts.md`](../agents/contracts.md) · [`foundation-enhancements-checklist.md`](./foundation-enhancements-checklist.md)
>
> **关联路线图与上游底座单**：[`atengk/ateng-solid#159`](https://github.com/atengk/ateng-solid/issues/159) / [`#162`](https://github.com/atengk/ateng-solid/issues/162) · 并行上游底座优化单 [`B45` (`atengk/ateng-boot#1208`)](https://github.com/atengk/ateng-boot/issues/1208)、[`B46` (`atengk/ateng-boot#1209`)](https://github.com/atengk/ateng-boot/issues/1209)

---

## 1. 范围收敛、模块边界与非目标

### 1.1 本期交付范围（Spec 7A）

1. **认证共享内核深接缝（服务全 Wave 2 认证域与未来多端扩展）**：
   - **后端契约下沉与隔离（`ateng-solid-common`）**：新增 `ResolvedAuthTenant`、`AuthKernelSupport`、`AuthPostAuthenticateHook`；将 `LoginLockedException` 从 `ateng-solid-auth` 下沉至 `ateng-solid-common`；升级 `AuthGrantCommand`（`tenantIdHeader` 独立字段化、`extras` 脱敏）与 `AuthGrantHandler`（失败审计用户名解析 + 成功审计文案钩子）；
   - **认证内核适配（`ateng-solid-auth`）**：`AdminLoginRequest` 移除 `username`/`password` 字段级 `@NotBlank` 并新增受限 `extras: Map<String, String>`；非空校验下沉至 `PasswordAuthGrantHandler`（缺失保持 `400 BAD_REQUEST` 向后兼容）；`AuthService#login` 编排 `authenticate ➔ AuthPostAuthenticateHook` 原子链；
   - **跨壳用户查询契约（`ateng-solid-system-api` / `ateng-solid-system` / `ateng-solid-cloud-system`）**：`RemoteUserService` 及 `RemoteUserDubboFacade` 新增租户定界精确检索 `getAuthUserByPhone` 与 `getAuthUserByEmail`；
   - **双轨管理端第 4 壳位 `login-tab` 与公开路由守卫修复**：自研端与 VBen 端对称扩展 `SOLID_SLOT_TARGETS` 新增 `'login-tab'`，宿主统一接管提交/错误/锁定倒计时/路由同步；同步修复自研端 `src/router/guards.ts` 中 `extensionPublic` 路线遇残留过期 Token 被拦截的问题。
2. **官方可插拔扩展 `ext-auth-otp`（短信 / 邮箱双通道验证码登录）**：
   - 新建后端模块 `ateng-solid-ext-auth-otp`（根包 `io.github.atengk.solid.ext.auth.otp..`），**零数据库表、零 Flyway 脚本、零 `sys_menu` 种子**，独占错误码段 **`112000 ~ 112999`**；
   - 单体装配于 `ateng-solid-bootstrap`，Cloud 微服务态装配于 `ateng-solid-cloud-auth`；
   - 双轨前端对称内聚于 `src/modules/ext-auth-otp/`（自研端）与 `apps/web-solid/src/modules/ext-auth-otp/`（VBen 端），同步纳入 `scripts/customize/extensions-manifest.mjs` 与 `deploy/compose/` 围栏管理。

### 1.2 明确非目标（Out of Scope）

1. **严禁自助注册、自动建号或跨租户静默合并**：`/admin/**` 仅允许匹配目标租户下存量启用态 `sys_user` 登录，未绑定手机号或邮箱的后台操作员须先由管理员维护或自行在个人中心填写；
2. **不侵入内核 `ProfileService` 改绑流程**：个人中心修改手机/邮箱不引入 OTP 二次验证强制门禁；
3. **不修改外部底座源码**：严格遵守 [`foundation-first-gate.md`](../agents/foundation-first-gate.md)，不向 `ateng-boot-sms` / `ateng-boot-mail` 打上层业务补丁；`B45` / `B46` 在上游并行推进，本扩展仅弱注入复用底座纯发信能力并在本地自建安全 `OtpCodeStore` 与受控非生产日志开关；
4. **不在本 Spec 实现社交 OAuth2 绑定表与回调逻辑**：`AuthPostAuthenticateHook` 为后续 `Spec 7C`（`ext-auth-social`）预留唯一核销接口，本 Spec 仅交付接口、编排、失败阻断语义与单测验证。

---

## 2. 认证共享内核深接缝详细规格

### 2.1 `ateng-solid-common` 新增与下沉契约

> **包隔离约束**：`ateng-solid-common` **严禁反向依赖 `ateng-solid-system-api`**（`TenantAuthDTO` 位于 `system-api`）。因此 `AuthKernelSupport` 对外返回的租户视图使用定义于 `common` 内部的不可变值对象 `ResolvedAuthTenant`。

#### 2.1.1 `ResolvedAuthTenant`（`io.github.atengk.solid.common.spi.auth`）

```java
public record ResolvedAuthTenant(
        Long tenantId,
        String tenantCode,
        String tenantName
) implements Serializable {
}
```

#### 2.1.2 `LoginLockedException` 下沉（`io.github.atengk.solid.common.spi.auth`）

- 将原 `io.github.atengk.solid.auth.security.LoginLockedException` 迁移至 `io.github.atengk.solid.common.spi.auth.LoginLockedException`（同时在 `SolidConstants` 新增 `public static final int LOGIN_LOCKED_CODE = 101004;`，使 `AuthResultCode.LOGIN_LOCKED` 与公共异常共用单一常量真源）；
- 保留原完整字段与公开常量：`LOCK_TYPE_IP = "IP"`、`LOCK_TYPE_ACCOUNT = "ACCOUNT"`、`lockType`、`remainSeconds`（构造器保底 `Math.max(1L, remainSeconds)`）；
- 异常响应映射器 `AuthExceptionCustomizer`（实现 `GlobalExceptionCustomizer`）保留于 `ateng-solid-auth`，统一捕获所有包抛出的 `LoginLockedException` 并序列化为 `Result<LoginLockDetailVO>`（错误码 `101004`，`data: { lockType, remainSeconds }`）。

#### 2.1.3 `AuthKernelSupport`（`io.github.atengk.solid.common.spi.auth`）

由 `ateng-solid-auth` 提供唯一实现 Bean（供 `PasswordAuthGrantHandler`、`ext-auth-otp` 发码/登录控制器、以及后续 `Spec 7C` `/authorize` 等非 `AuthGrantCommand` 前置入口共享，彻底避免跨扩展依赖 `ateng-solid-auth` 实现类）：

```java
public interface AuthKernelSupport {

    /** 指示当前是否开启 SaaS 多租户模式 */
    boolean isMultiTenantEnabled();

    /** 指示当前是否开启登录图形验证码防线 */
    boolean isCaptchaEnabled();

    /**
     * 解析并校验可用租户（优先 tenantCode，空白时兜底 tenantIdHeader，均为空回落 000000）。
     * 租户不存在、停用、过期或编码格式非法时统一抛出 BusinessException(101005)。
     */
    ResolvedAuthTenant resolveAvailableTenant(String tenantCode, String tenantIdHeader);

    /**
     * 当开启图形验证码时校验并原子消费一次一密图形验证码；失败或缺失抛出 BusinessException(101001)。
     */
    void verifyCaptchaIfEnabled(String captchaKey, String captchaCode);

    /**
     * 前置检查 IP 熔断与租户作用域账号锁定（已锁定时直接抛出 LoginLockedException 101004）。
     */
    void assertNotLocked(Long tenantId, String loginType, String accountKey, String clientIp);

    /**
     * 记录一次认证失败并检查是否达到锁定阈值：
     * - 触发锁定时直接抛出 LoginLockedException(101004)；
     * - 未达锁定阈值时返回剩余可试次数（>= 1），由调用方按各自业务语义抛出对应错误码（如 101002 或 112003）。
     */
    int recordLoginFailureOrThrowLock(Long tenantId, String loginType, String accountKey, String clientIp);

    /**
     * 认证成功后清理对应租户作用域账号失败计数。
     */
    void clearLoginFailure(Long tenantId, String loginType, String accountKey);
}
```

#### 2.1.4 `AuthGrantCommand` 隔离升级（`io.github.atengk.solid.common.spi.auth`）

- 新增独立强类型字段 `private String tenantIdHeader;`（与客户端提交的 `extras` **物理隔离**）；
- 严禁继续在 `AuthService#buildGrantCommand` 中将 `X-Tenant-Id` 写入 `extras["tenantIdHeader"]`，根除客户端在 JSON `extras` 中伪造 `tenantIdHeader` 覆盖 HTTP 请求头的安全漏洞；
- 类注解调整为 `@ToString(exclude = {"password", "extras"})`，严禁 `extras` 中潜在 OTP 码或社交绑定票据打印至日志；
- 保留 `extras` 字段类型 `Map<String, Object>`（无附加参数时保底 `Collections.emptyMap()`）以确保对内扩展协议稳定兼容。

#### 2.1.5 `AuthGrantHandler` 增量默认方法（`io.github.atengk.solid.common.spi.auth`）

```java
/**
 * 解析登录失败审计日志使用的展示账号（默认回退 command.getUsername()）。
 * 无用户名授权模式（如 OTP、社交登录）应覆盖返回带通道前缀的脱敏主体标识，避免审计记录出现空串或明文隐私字段。
 */
default String resolveAuditUsername(AuthGrantCommand command) {
    return command != null && command.getUsername() != null ? command.getUsername().trim() : "";
}

/**
 * 解析登录成功审计消息摘要（默认 "登录成功"）。
 * 扩展模式可返回明确语义描述（如 "短信验证码登录成功"），便于操作审计检索区分认证通道。
 */
default String resolveLoginSuccessMessage() {
    return "登录成功";
}
```

#### 2.1.6 `AuthPostAuthenticateHook`（`io.github.atengk.solid.common.spi.auth`）

```java
public interface AuthPostAuthenticateHook {

    /**
     * 在主授权策略完成身份核验取得 AuthenticatedPrincipal 之后、正式签发管理端会话令牌之前调用。
     * 实现类可通过 Spring @Order 或 Ordered 接口控制执行顺位；
     * 严禁在本钩子内篡改已认证主体身份或另行签发会话。
     * 任一钩子抛出 RuntimeException 即原子阻断令牌签发并走登录失败审计。
     */
    void afterAuthenticate(AuthGrantCommand command, AuthenticatedPrincipal principal);
}
```

> **原子阻断与一次性凭据权衡**：当主凭据为一次性 OTP（已于 `handler.authenticate(command)` 内原子消费 `DEL`）且后续 `AuthPostAuthenticateHook` 校验失败（例如 `Spec 7C` 的 `socialBindTicket` 过期或跨租户不匹配）时，`AuthService#login` 直接阻断签发 `satoken-admin` 并进入失败审计，**不回滚**已核销的 OTP 验证码（引导用户重发验证码并重新发起绑定操作），避免引入跨扩展补偿状态机风险。

---

### 2.2 `ateng-solid-auth` 内核适配规格

1. **`AdminLoginRequest` 改造**：
   - 移除 `username` 与 `password` 字段上的 `@NotBlank`（保留 `@Size(max = 64)` 与 `@Size(max = 128)`）；
   - 新增扩展参数槽位：
     ```java
     /**
      * 供非账密授权模式携带的扩展参数（键不超过 16 项，单键 <= 64 字符，单值 <= 512 字符）
      */
     @Size(max = 16, message = "扩展参数数量不能超过 16 项")
     private Map<String,
             @NotBlank(message = "扩展参数键名不能为空") @Size(max = 64, message = "扩展参数键名长度不能超过 64 个字符") String,
             @Size(max = 512, message = "扩展参数值长度不能超过 512 个字符") String> extras;
     ```
     （实际实现可配合 `@Valid` / 工具校验确保对 `null` 容忍及键/值长度严格受控，防止恶意超大 Map 攻击）；
   - 类注解更新为 `@ToString(exclude = {"password", "extras"})`。
2. **`AuthService#login` 编排升级**：
   - `buildGrantCommand`：将请求头 `tenantIdHeader` 写入 `command.tenantIdHeader`；将 `request.getExtras()` 过滤并拷贝为不可变 `Map<String, Object>` 写入 `command.extras`；
   - 执行链条：
     1. `handler.authenticate(command)` 取得 `AuthenticatedPrincipal`；
     2. 按 Spring `AnnotationAwareOrderComparator` 排好序的 `List<AuthPostAuthenticateHook>` 逐一执行 `hook.afterAuthenticate(command, principal)`；
     3. 任一步抛 `RuntimeException` 均进入 `catch`，调用 `authAuditSupport.publishLoginFailure(command, handler.resolveAuditUsername(command), ex)` 后原样重抛；
     4. 全部通过后签发 `satoken-admin` 会话，并调用 `authAuditSupport.publishLoginSuccess(principal, handler.resolveLoginSuccessMessage(), clientIp, userAgent)`。
   - **成功审计用户名不变量**：`publishLoginSuccess` 仍固定写入 `principal.getUsername()`（`sys_user.username`），确保 `LoginAuditEventListener` 对 `sys_user.login_ip` / `login_date` 回写及在线会话/日志检索口径 100% 一致，同时通过 `message` 区分认证方式。
3. **`PasswordAuthGrantHandler` 校验下沉**：
   - 在 `authenticate(command)` 最前（调用 `verifyCaptchaIfEnabled` 之前，保持与原 Spring Bean Validation `@Valid` 在请求入口即阻断的语义等价）校验 `command.getUsername()` 与 `command.getPassword()` 非空白；任一为空白即抛出 `new BusinessException(CommonResultCode.BAD_REQUEST, "登录账号和密码不能为空")`，保证接口契约返回 `400` 而非 `101002`，与现网前端及 E2E 用例 100% 向后兼容；
   - 将原内部租户解析、图形码校验、IP/账号防爆破检查与清除逻辑全部委托给 `AuthKernelSupport` 实现类，消除重复代码。
4. **`TenantResolutionSupport` 与 `AuthAuditSupport` 对齐**：
   - `TenantResolutionSupport#extractHeaderTenantId(AuthGrantCommand)` 改为读取 `command.getTenantIdHeader()`（删除 `EXTRA_TENANT_ID_HEADER` 键透传路径）；新增直接接收 `(String tenantCode, String tenantIdHeader)` 的重载方法供 `AuthKernelSupport` 实现调用；
   - `AuthAuditSupport#publishLoginFailure` 增加接收 `auditUsername` 参数，优先使用 `handler.resolveAuditUsername(command)`，为空时安全兜底 `""`。
5. **操作日志参数脱敏清单扩展**：
   - 在 `ateng-solid-bootstrap`、`ateng-solid-cloud-auth`、`ateng-solid-cloud-system` 及 `deploy/nacos/` 相关配置模板的 `ateng.boot.web.operate-log.default-exclude-params` 中补充 `extras`、`code`、`otpCode`、`ticket`、`socialBindTicket`（确保任何场景下不落明文验证码或票据至 `sys_oper_log`）。

---

### 2.3 `ateng-solid-system-api` / `system` / `cloud-system` 跨服务契约

在 `RemoteUserService`（`ateng-solid-system-api`）、`RemoteUserServiceImpl`（`ateng-solid-system`）与 `RemoteUserDubboFacade`（`ateng-solid-cloud-system`）同步增补两项显式租户定界精确查询方法（接口签名严格保持与 `getAuthUserByUsername` 对称）：

```java
/**
 * 在指定租户下按手机号（确定性密文精确等值检索）查询用于认证的用户信息。
 *
 * @param tenantId 显式定界的租户主键，不可为 {@code null}
 * @param phone    原始手机号码（空白返回 {@code null}）
 * @return 用户认证信息；未匹配时返回 {@code null}
 */
AdminAuthUserDTO getAuthUserByPhone(Long tenantId, String phone);

/**
 * 在指定租户下按电子邮箱（小写归一化后确定性密文精确等值检索）查询用于认证的用户信息。
 *
 * @param tenantId 显式定界的租户主键，不可为 {@code null}
 * @param email    原始电子邮箱（空白返回 {@code null}）
 * @return 用户认证信息；未匹配时返回 {@code null}
 */
AdminAuthUserDTO getAuthUserByEmail(Long tenantId, String email);
```

- **实现规范**：
  1. 入参 `tenantId == null` 或联系方式为空白时直接返回 `null`；
  2. 分别调用 `ContactFieldCrypto.encryptPhoneForQuery(phone)` 与 `ContactFieldCrypto.encryptEmailForQuery(email)` 生成确定性密文（`encrypt*` 内部已含 `trimToNull` 与邮箱 `Locale.ROOT` 小写归一）；密文为空直接返回 `null`；
  3. 在 `TenantContextHolder.runWithTenant(tenantId, ...)` 内执行 `LambdaQueryWrapper` 等值查询（显式加 `.eq(SysUser::getTenantId, tenantId).eq(SysUser::getPhone/Email, encrypted)`），依托现有复合唯一索引 `uk_user_tenant_phone_deleted` / `uk_user_tenant_email_deleted` 精确命中唯一未删除记录并映射为 `AdminAuthUserDTO`；
  4. **禁止跨租户模糊扫描**：开启多租户时若未传入具体租户编码/头，遵循平台既有约定由 `AuthKernelSupport#resolveAvailableTenant` 解析默认租户 `"000000"`，绝不跨租户遍历手机号/邮箱。

---

## 3. `ateng-solid-ext-auth-otp` 后端详细设计

### 3.1 模块坐标、依赖边界与部署拓扑

| 维度 | 规范值 |
| :--- | :--- |
| **Maven 坐标** | `io.github.atengk:ateng-solid-ext-auth-otp`（仅在 `ateng-solid-server/pom.xml` 注册 `<module>`） |
| **根包名** | `io.github.atengk.solid.ext.auth.otp..` |
| **允许向内依赖** | `ateng-solid-common`、`ateng-solid-system-api`、`ateng-boot-web`、`ateng-boot-satoken`、`ateng-boot-sms`、`ateng-boot-mail`、`ateng-boot-redis`（`optional=true`）、`jakarta.validation-api` |
| **禁止依赖（ArchUnit 守卫）** | 严禁依赖 `ateng-solid-auth`、`ateng-solid-security`、`ateng-solid-system`、`ateng-solid-bootstrap`、`ateng-cloud-*`、Dubbo、MyBatis-Plus / JDBC / Flyway |
| **数据库与菜单种子** | **零表、零 Flyway 脚本、零 `sys_menu` 种子** |
| **宿主装配** | 单体装配：`ateng-solid-bootstrap/pom.xml`；Cloud 装配：`ateng-solid-cloud/ateng-solid-cloud-auth/pom.xml`（天然满足 `CloudAuthArchitectureGuardTest` 绝对无库红线） |
| **错误码分配** | **`112000 ~ 112999`**（实际使用 `112001 ~ 112009`） |

### 3.2 HTTP API 与 `login-config` 元数据契约

#### 3.2.1 `POST /admin/ext/auth-otp/send`（匿名发码端点）

- **控制器与注解**：`ExtAuthOtpController`（`@RestController`、`@RequestMapping("/admin/ext/auth-otp")`），方法标注 `@Anonymous` 与 `@RateLimiter(limitType = LimitType.IP, key = "'ext:auth-otp:send'", count = 60, time = 60)` 兜底防洪；
- **请求体 `SendOtpRequest`**：

| 字段 | 类型 | 校验约束 | 说明 |
| :--- | :--- | :--- | :--- |
| `channel` | `String` | `@NotBlank`、仅允许 `"sms"` / `"email"`（忽略大小写并归一化小写） | 发送通道 |
| `target` | `String` | `@NotBlank`、`@Size(max = 64)` | 手机号码或电子邮箱（通道内按规则强校验并归一化） |
| `tenantCode` | `String` | 可选、`@Size(max = 32)` | 多租户编码（可选请求头 `X-Tenant-Id` 兜底，与 `/admin/auth/login` 对称） |
| `captchaKey` | `String` | 可选、`@Size(max = 128)` | 开启图形验证码时必填流水键 |
| `captchaCode` | `String` | 可选、`@Size(max = 32)` | 开启图形验证码时必填用户输入值 |

- **响应体 `Result<SendOtpVO>`**：

| 字段 | 类型 | 说明 |
| :--- | :--- | :--- |
| `maskedTarget` | `String` | 脱敏展示目标（如 `138****8000`、`a***@example.com`） |
| `expireSeconds` | `long` | 本次验证码有效时长（秒，默认 `300`） |
| `resendCooldownSeconds` | `long` | 重发冷却间隔（秒，默认 `60`） |

> **安全红线**：`SendOtpVO` 与任何非受控日志/响应体**绝不回传验证码明文**，亦不返回账号是否存在字段。

#### 3.2.2 `POST /admin/auth/login`（复用唯一会话签发入口）

- **`SmsOtpAuthGrantHandler`**：`grantType = "sms"`，`loginType = "admin"`（仅当 `ateng.solid.ext.auth-otp.enabled=true && ateng.solid.ext.auth-otp.sms.enabled=true` 时注册 Bean）；
- **`EmailOtpAuthGrantHandler`**：`grantType = "email"`，`loginType = "admin"`（仅当 `ateng.solid.ext.auth-otp.enabled=true && ateng.solid.ext.auth-otp.email.enabled=true` 时注册 Bean）；
- **统一请求载荷**：`{ tenantCode?, grantType: "sms" | "email", extras: { target: "<手机号或邮箱>", code: "<数字验证码>" } }`（双通道统一 `target` 与 `code` 键名；该阶段**不再要求也不二次校验图形验证码**）。

#### 3.2.3 `GET /admin/auth/login-config` 扩展暴露规则

- **条件注册 `SolidExtensionDescriptor`**：仅当 `ateng.solid.ext.auth-otp.enabled=true` **且**（`sms.enabled=true` 或 `email.enabled=true`）时注册 `SolidExtensionDescriptor` Bean（若总开关开启但两个子通道全关，既不注册 `AuthGrantHandler` 也不暴露登录前扩展，保持登录页纯洁）：
  - `getExtensionId()`：`"auth-otp"`
  - `exposeBeforeLogin()`：`true`
  - `isMonolithOnlyForFrontend()`：`false`
  - `isTenantPackageGated()`：`false`（登录方式非套餐菜单门禁）
  - `getBeforeLoginMetadata()` 返回只读 Map：
    ```json
    {
      "smsEnabled": true,
      "emailEnabled": true,
      "resendCooldownSeconds": 60,
      "codeLength": 6
    }
    ```
  - 绝不向登录前暴露短信渠道商名称、模板 ID、SMTP 主机或限流阈值等运维配置。

### 3.3 业务错误码明细（`ExtAuthOtpResultCode`，`112001 ~ 112009`）

| 错误码 | 枚举常量 | 触发条件与客户端呈现语义 | 默认提示文案 |
| :---: | :--- | :--- | :--- |
| `112001` | `OTP_CHANNEL_DISABLED` | 扩展总开关或请求的 `sms` / `email` 子通道未启用 | `当前验证码登录通道未启用` |
| `112002` | `OTP_TARGET_INVALID` | `sms` 不符合 `^1[3-9]\d{9}$` 或 `email` 格式不合法/超长（`> 64`） | `手机号或邮箱格式不正确` |
| `112003` | `OTP_CODE_INVALID` | 验证码为空、格式错误、不存在、已过期、校验不匹配或期间用户失效 | `验证码错误或已过期，请核对后重试` |
| `112004` | `OTP_CODE_FROZEN` | 单条验证码连续试错达 `max-verify-attempts`（默认 5 次）已被冻结，需重发 | `当前验证码错误次数过多已失效，请重新获取` |
| `112005` | `OTP_SEND_COOLDOWN` | 处于 `resend-cooldown-seconds` 重发冷却期内；随 `ExtAuthOtpExceptionCustomizer` 透传 `Result.data = { retryAfterSeconds }` | `验证码发送过于频繁，请 %d 秒后再试` |
| `112006` | `OTP_RATE_LIMIT_EXCEEDED` | 命中归一化目标或客户端 IP 的小时 / 天级发码配额上限 | `验证码请求次数已达上限，请稍后再试` |
| `112007` | `OTP_DELIVERY_FAILED` | 底层短信/邮件发送失败（或未装配对应 `SmsTemplate` / `MailTemplate`）；服务端自动回滚本次验证码与冷却键（不退还小时/天计数） | `验证码发送失败，请稍后重试或联系管理员` |
| `112008` | `OTP_ACCOUNT_NOT_FOUND` | 仅当 `hide-account-not-found=false` 时，目标租户下无匹配用户（或停用按 `101003` 处理） | `该手机号或邮箱未绑定可用后台账号` |
| `112009` | `OTP_STORE_UNAVAILABLE` | 启用 Redis 分布式存储时发生 `DataAccessException` 等底层异常（严格 Fail-Closed） | `验证码服务暂时不可用，请稍后重试` |

> **全局异常定制器**：`ExtAuthOtpExceptionCustomizer`（实现 `GlobalExceptionCustomizer`）捕获 `OtpCooldownException`（继承 `BusinessException`，绑定 `112005` 与 `long retryAfterSeconds >= 1`），序列化为 `Result<OtpCooldownDetailVO>`，其中 `OtpCooldownDetailVO` 包含 `@JsonFormat(shape = JsonFormat.Shape.NUMBER) private long retryAfterSeconds;`，供前端刷新页面后精准恢复倒计时。

### 3.4 安全状态机与完整调用链路

#### 3.4.1 发码链路（`POST /admin/ext/auth-otp/send` —— 9 步串行防线）

```mermaid
flowchart TD
    S1["1. 校验通道开关 (112001)"] --> S2["2. 校验格式并归一化 target (112002)"]
    S2 --> S3["3. AuthKernelSupport.resolveAvailableTenant (101005)"]
    S3 --> S4["4. AuthKernelSupport.assertNotLocked (101004)"]
    S4 --> S5["5. AuthKernelSupport.verifyCaptchaIfEnabled (101001)"]
    S5 --> S6["6. OtpCodeStore 检查独立冷却 (112005) 与 目标/IP 频控 (112006)"]
    S6 --> S7{"7. RemoteUserService 查定界租户用户<br/>正常在职?"}
    S7 -->|"是"| S8["8. SecureRandom 制码 + OtpCodeStore 写码/冷却/扣频控"]
    S8 --> S9["9. 同步调 OtpChannelSender 发信<br/>(失败则回滚码与冷却, 抛 112007)"]
    S7 -->|"否且 hide=true"| S10["写同口径 60s 冷却 + 扣频控 (不落码/不发信)<br/>记 WARN 日志, 返回同口径 SendOtpVO"]
    S7 -->|"否且 hide=false"| S11["按不存在/停用抛 112008 或 101003"]
```

核心不变量说明：
1. **防枚举闭环（步骤 7 ➔ 10）**：`hide-account-not-found=true`（默认）时，目标不存在或账号停用分支**必须照常写入 `60s` 冷却键与目标/IP 小时天计数**，但不生成有效验证码且绝不调用外部短信/邮件发送接口（零资费损耗），返回与成功完全同口径的 `SendOtpVO`，使攻击者无法通过响应内容或二次请求是否触发 `112005` 冷却反推手机号/邮箱是否存在；
2. **先检查频控后再校验/保存 vs 图形码顺序**：图形验证码前移在冷却/配额校验之前完成校验并消费，每次失败或冷却报错时前端重新拉取图形码；且目标或 IP 已被 `101004` 锁定时直接在步骤 4 阻断发码，防止锁定态持续消耗配额或资费；
3. **发信失败局部回滚（步骤 9）**：仅当外部短信/邮件发送抛出异常或明确返回失败时，回滚刚写入的验证码键与冷却键（方便用户立即重试更换网络/等待恢复），**但已扣减的小时/天防刷频控计数不退还**（防止恶意构造故障反复绕过日限额）。

#### 3.4.2 核销登录链路（`SmsOtpAuthGrantHandler` / `EmailOtpAuthGrantHandler` —— 6 步）

1. **参数归一化校验**：从 `command.getExtras()` 提取 `target` 与 `code`（缺失直接抛 `400 BAD_REQUEST`）；按通道规则格式化与归一化 `target`（非法抛 `112002`），校验 `code` 为纯数字且非空（格式明显错误可在核销前或由 Lua 一并判定，统一参与失败计数防爆破）；
2. **解析可用租户**：调用 `authKernelSupport.resolveAvailableTenant(command.getTenantCode(), command.getTenantIdHeader())` 得到 `ResolvedAuthTenant`（不可用抛 `101005`）；
3. **通道隔离前置锁定检查**：构造通道防爆破主体键 `lockAccountKey = "otp:" + channel + ":" + normalizedTarget`（与账密通道 `sys_user.username` 完全隔离，防止知晓手机号锁死账号密码登录）；调用 `authKernelSupport.assertNotLocked(tenantId, loginType, lockAccountKey, clientIp)`，已锁定直接抛 `LoginLockedException`（`101004`）；
4. **Lua 原子核销与双层防爆破联动**：
   - 调用 `otpCodeStore.verifyAndConsume(tenantId, channel, normalizedTarget, code)`；
   - 若成功（返回 `CONSUMED`）：单码已在 Lua 内原子 `DEL`，天然杜绝并发双花重放；
   - 若失败（`INVALID` / `EXPIRED` / `FROZEN`）：立即调用 `authKernelSupport.recordLoginFailureOrThrowLock(tenantId, loginType, lockAccountKey, clientIp)`；若跨多次重发累计错满触发 `101004` 则直接抛出 `LoginLockedException`，否则按单码状态抛出 `112004 OTP_CODE_FROZEN`（错满 5 次冻结）或 `112003 OTP_CODE_INVALID`；
5. **复核租户下目标用户与停用状态**：调用 `RemoteUserService#getAuthUserByPhone` / `getAuthUserByEmail`：
   - 若期间用户被删除或更换手机号/邮箱（返回 `null`）：记录失败计数并返回 `112003 OTP_CODE_INVALID`；
   - 若用户已被停用（`!CommonStatusEnum.NORMAL.getCode().equals(user.getStatus())`）：抛出 `BusinessException(101003, "账号已被停用，请联系管理员处理")`（与 `PasswordAuthGrantHandler`“先验凭据再报停用”行为对称，且因步骤 4 已 `DEL` 验证码，不会残留有效码）；
6. **清理失败计数并构建主体**：调用 `authKernelSupport.clearLoginFailure(tenantId, loginType, lockAccountKey)`，再查询 `RemotePermissionService#getRoleKeysByUserId(tenantId, user.getUserId())` 构建 `AuthenticatedPrincipal` 返回给 `AuthService#login`。

### 3.5 `OtpCodeStore` 存储键设计、Lua 原子状态机与单机降级

#### 3.5.1 Redis 键空间设计

在 `StringRedisTemplate` 可用时装配 `RedisOtpCodeStore`（前缀对齐全局命名规范 `solid:ext:auth-otp:`，可通过配置扩展保持一致）：

| 键用途 | Key 模式 | 类型 | TTL | 说明 |
| :--- | :--- | :--- | :--- | :--- |
| **验证码主体** | `solid:ext:auth-otp:code:{tenantId}:{channel}:{target}` | `Hash` | `expire-seconds`（默认 `300s`） | Fields：`code`（数字明文）、`remainingAttempts`（默认 `5`）、`frozen`（`"0"` / `"1"`）；冷却后重发直接覆盖重写全部字段并刷新 TTL |
| **发码冷却标记** | `solid:ext:auth-otp:cooldown:{tenantId}:{channel}:{target}` | `String` | `resend-cooldown-seconds`（默认 `60s`） | 值为 `"1"`；独立于验证码 Key 存在，用于静默防枚举分支及核销删码后短期防连续轰炸；读取剩余 `PTTL`/`TTL` 换算 `retryAfterSeconds` |
| **目标小时配额** | `solid:ext:auth-otp:rate:target:h:{tenantId}:{channel}:{target}` | `String` | `3600s`（首增设置） | 固定窗口计数（默认上限 `5`） |
| **目标天配额** | `solid:ext:auth-otp:rate:target:d:{tenantId}:{channel}:{target}` | `String` | `86400s`（首增设置） | 固定窗口计数（默认上限 `10`） |
| **IP 小时配额** | `solid:ext:auth-otp:rate:ip:h:{ip}` | `String` | `3600s`（首增设置） | 独立宽松客户端 IP 计数（默认上限 `30`，防 NAT 误伤） |
| **IP 天配额** | `solid:ext:auth-otp:rate:ip:d:{ip}` | `String` | `86400s`（首增设置） | 独立宽松客户端 IP 计数（默认上限 `100`） |

> **短时明文数字存储说明**：验证码采用 `SecureRandom` 生成的高熵随机 6 位数字、仅存 `5m` 且最大试错 5 次，配合单条 Lua 脚本原子比对、扣次、冻结与成功即 `DEL`，在安全等价于 HMAC 的同时保持与底座 `RedisSmsVerifyCodeRepository` 同构，且允许黑盒 `e2e/` 通过 Redis 探针直读校验，无需向业务代码植入测试后门。

#### 3.5.2 核心 Lua 脚本行为契约

1. **原子预检并扣减冷却与配额 / 写码**：
   - 检查 `cooldownKey`：若 `EXISTS == 1`，返回 `TTL`（至少 `1`）用于抛出 `112005` + `retryAfterSeconds`；
   - 检查 4 个频控 Key（目标小时/天、IP 小时/天，当对应配置上限 `> 0` 且当前计数 `>= limit`）：任一超限直接返回阻断标识抛出 `112006`（**不修改任何计数、不设冷却**）；
   - 通过预检后递增计数（首次 `INCR == 1` 时绑定 `EXPIRE 3600 / 86400`）并写入 `cooldownKey`（`SET ... EX resendCooldownSeconds`）；若为真实发码（非静默分支），同时 `HSET` 写入 `code`、`remainingAttempts`、`frozen='0'` 并 `EXPIRE expireSeconds`；
   - **发信失败回滚脚本**：仅删除 `codeKey` 与 `cooldownKey`（当且仅当当前值仍属于本次发码，或直接精准清理），保留已消耗的 `rate:*` 计数。
2. **原子核销脚本（`VERIFY_CONSUME_SCRIPT`）**：
   - `codeKey` 不存在 ➔ 返回 `MISSING`；
   - `HGET frozen == "1"` ➔ 返回 `FROZEN`；
   - `HGET code == ARGV[1]`（严格等值比对）➔ 立即 `DEL codeKey` 并返回 `CONSUMED`；
   - 否则 `remaining = HINCRBY codeKey remainingAttempts -1`：若 `remaining <= 0`，设置 `HSET codeKey frozen "1"` 并返回 `FROZEN`，否则返回 `INVALID`。

#### 3.5.3 Fail-Closed 与非生产降级规则

- **Redis 异常 Fail-Closed**：当容器中存在 `StringRedisTemplate` 并装配 `RedisOtpCodeStore` 时，任何 `DataAccessException` 均**严禁静默跳过或临时切内存**，必须立即抛出 `BusinessException(ExtAuthOtpResultCode.OTP_STORE_UNAVAILABLE)`（`112009`）；
- **无 Redis 降级**：仅当容器不存在 `StringRedisTemplate`（本地 `dev` / `test` 离线单测）时装配 `InMemoryOtpCodeStore`（基于 `ConcurrentHashMap` + 有界容量上限 `in-memory-max-entries` 默认 `10,000` + 惰性过期清理，保证多分支逻辑与 Lua 脚本 100% 对称）；`prod` Profile 下无 `StringRedisTemplate` 将在启动期被 Fail-Fast 阻断（见 3.6）。

### 3.6 配置 Schema、双通道实现与 `prod` Fail-Fast 护栏

#### 3.6.1 `SolidExtAuthOtpProperties`（`ateng.solid.ext.auth-otp.*`）

| 配置路径 | 类型 | 默认值 | 合法约束与说明 |
| :--- | :--- | :--- | :--- |
| `ateng.solid.ext.auth-otp.enabled` | `boolean` | `false` | 扩展总开关（默认关闭） |
| `ateng.solid.ext.auth-otp.code-length` | `int` | `6` | 验证码位数，启动校验范围 `4 ~ 8` |
| `ateng.solid.ext.auth-otp.expire-seconds` | `int` | `300` | 单码有效期（秒，范围 `60 ~ 1800`） |
| `ateng.solid.ext.auth-otp.resend-cooldown-seconds` | `int` | `60` | 重发冷却时间（秒，范围 `10 ~ 600`） |
| `ateng.solid.ext.auth-otp.max-verify-attempts` | `int` | `5` | 单码最多可试错次数（范围 `1 ~ 20`） |
| `ateng.solid.ext.auth-otp.hide-account-not-found` | `boolean` | `true` | 开启防枚举（不存在/停用时静默返回成功且不发信） |
| `ateng.solid.ext.auth-otp.in-memory-max-entries` | `int` | `10000` | 非生产无 Redis 降级单机存储条目上限 |
| `ateng.solid.ext.auth-otp.rate-limit.target-per-hour` | `int` | `5` | 同租户同通道同目标每小时最多发送次数（`<= 0` 不限制） |
| `ateng.solid.ext.auth-otp.rate-limit.target-per-day` | `int` | `10` | 同租户同通道同目标每天最多发送次数 |
| `ateng.solid.ext.auth-otp.rate-limit.ip-per-hour` | `int` | `30` | 单客户端 IP 每小时最多发送次数（宽松防误伤） |
| `ateng.solid.ext.auth-otp.rate-limit.ip-per-day` | `int` | `100` | 单客户端 IP 每天最多发送次数 |
| `ateng.solid.ext.auth-otp.sms.enabled` | `boolean` | `false` | 短信登录子开关 |
| `ateng.solid.ext.auth-otp.sms.channel` | `String` | `""` | 可选指定 `ateng-boot-sms` 渠道别名，留空走 `ateng.boot.sms.default-channel` |
| `ateng.solid.ext.auth-otp.sms.template-id` | `String` | `""` | 短信服务商模板编码（启用短信通道且非测试需配置） |
| `ateng.solid.ext.auth-otp.sms.code-param-name` | `String` | `"code"` | 传给短信模板的验证码参数键名 |
| `ateng.solid.ext.auth-otp.sms.expire-minutes-param-name` | `String` | `""` | 可选，若非空则同时传入向上取整有效分钟数，留空仅传单参数兼容基础模板 |
| `ateng.solid.ext.auth-otp.email.enabled` | `boolean` | `false` | 邮箱登录子开关 |
| `ateng.solid.ext.auth-otp.email.account` | `String` | `""` | 可选指定 `ateng-boot-mail` 多账号别名，留空走默认发信账号 |
| `ateng.solid.ext.auth-otp.email.subject` | `String` | `"登录验证码"` | 验证码邮件主题 |
| `ateng.solid.ext.auth-otp.email.brand-name` | `String` | `"Ateng Solid"` | 邮件正文中展示的应用品牌名（渲染前强制 HTML 实体转义） |
| `ateng.solid.ext.auth-otp.email.dev-log-only` | `boolean` | `false` | 非生产环境受控邮件沙箱开关（应对 `B46` 窗口期；`prod` 开启直接阻断启动） |

#### 3.6.2 通道发信实现约束与防污染边界

1. **弱注入纯发信底座（零强制构造函数绑定）**：
   - `SmsOtpChannelSender` 使用 `ObjectProvider<SmsTemplate>` 与 `ObjectProvider<SmsProperties>`（不依赖 `SmsVerifyCodeTemplate`）；若 `SmsTemplate` 缺失抛出 `112007`；
   - `EmailOtpChannelSender` 使用 `ObjectProvider<MailTemplate>`；仅当非 `prod` 且 `email.dev-log-only=true` 时允许不依赖 `MailTemplate` 而以 `INFO` 日志输出脱敏发送摘要与本地联调用途（**HTTP 响应绝不回传验证码明文**）；常规模式使用 `MailTemplate#sendHtml(...)` 同步发送（**严禁调用 `*AfterCommit`** 以免吞掉异常导致无法回滚 OTP）。
2. **邮件 HTML 注入防线**：
   - 邮件正文采用模块内固化的极简纯静态 HTML 骨架（仅插入 6 位纯数字验证码、`expireMinutes` 数字及经 `HtmlUtils.htmlEscape(brandName)` 转义的 `brand-name`），**严禁拼接任何用户/租户可控文本**（如用户昵称、租户名称、UA、来源 IP）。
3. **非侵入式 SMS 默认关闭策略（保护下游 `biz-*`）**：
   - 因为 `ateng-boot-sms` 默认 `enabled=true` 且 `default-channel="mock"`，为防止仅引入扩展依赖即意外开启底座 SMS，**不在 `ext-auth-otp` 中使用高优先级 `EnvironmentPostProcessor` 锁死 `ateng.boot.sms.enabled=false`**（避免下游 `biz-*` 业务在关闭 `auth-otp` 时无法单独使用短信服务）；
   - 而是统一在 `bootstrap` / `cloud-auth` 的 YAML `EXT:AUTH_OTP_CFG` 围栏中声明可覆盖默认值：
     ```yaml
     # === EXT:AUTH_OTP_CFG:START ===
     ateng:
       boot:
         sms:
           enabled: ${SOLID_SMS_ENABLED:false}
     # === EXT:AUTH_OTP_CFG:END ===
     ```
     当需要开启短信登录或下游独立使用短信时，通过配置或环境变量置为 `true` 即可。

#### 3.6.3 `prod` 启动期 Fail-Fast 检查清单

在 `ExtAuthOtpAutoConfiguration`（仅当 `ateng.solid.ext.auth-otp.enabled=true` 时注册 `InitializingBean` / `SmartInitializingSingleton`）中执行生产防呆巡检，当激活 `prod` / `production` / `prod-*` / `prod_*` Profile 且命中以下任一项时**直接抛出 `IllegalStateException` 阻断应用启动**：

| 序号 | 阻断条件 | 防护目的 |
| :---: | :--- | :--- |
| **1** | 容器缺失 `StringRedisTemplate` | 严防生产多实例部署降级为单机内存孤岛存储 |
| **2** | `sms.enabled=true` 且容器缺失 `SmsTemplate`（例如 `ateng.boot.sms.enabled=false`） | 防止打开短信登录子开关却忘开短信底座 |
| **3** | `sms.enabled=true` 且生效短信渠道（`sms.channel` 非空取之，否则取 `SmsProperties.getDefaultChannel()`）为空或等于 `"mock"`（忽略大小写） | 彻底堵死生产环境“假发信成功”严重安全漏洞 |
| **4** | `sms.enabled=true` 且 `ateng.boot.sms.sandbox.enabled=true` 或 `sms.template-id` 为空白 | 防止生产误留沙箱拦截或漏配短信模板 |
| **5** | `email.enabled=true` 且 `email.dev-log-only=true` | 彻底禁止开发期日志沙箱开关流入生产 |
| **6** | `email.enabled=true` 且容器缺失 `MailTemplate` | 防止开启邮箱登录却未配置有效 SMTP 发信账户 |

---

## 4. Cloud 网关路由、白名单、Compose 与 `customize.sh` 裁剪规范

### 4.1 网关路由、边缘白名单与共享安全拦截同步

| 配置载体 | 同步变更明细（均包裹 `# === EXT:AUTH_OTP_CFG:START/END ===` 或 manifest 自动管理） |
| :--- | :--- |
| `ateng-solid-cloud-gateway/src/main/resources/application.yml` | 新增路由 `id: solid-ext-auth-otp`（`uri: lb://ateng-solid-cloud-auth`、`predicates: Path=/admin/ext/auth-otp/**`）；在 `exclude-paths` 新增 `/admin/ext/auth-otp/send` |
| `deploy/nacos/ateng-solid-cloud-gateway.yaml` | 同步新增 `solid-ext-auth-otp` 路由与 `exclude-paths` 条目 `/admin/ext/auth-otp/send` |
| `deploy/nacos/gateway-routes.json` | 新增 `{ "id": "solid-ext-auth-otp", "uri": "lb://ateng-solid-cloud-auth", "order": 0, "predicates": [{ "name": "Path", "args": { "_genkey_0": "/admin/ext/auth-otp/**" } }], "filters": [] }` |
| `ateng-solid-security/.../SolidSecurityWebMvcConfigurer.java` | 在 `excludePathPatterns(...)` 同步登记 `"/admin/ext/auth-otp/send"` |

### 4.2 YAML 与 Compose 围栏清单

- **YAML 配置围栏 `AUTH_OTP_CFG`**（分布于以下 8 个文件，开启时与模板对齐，关闭/`--mode full` 裁剪时自动净除）：
  - `ateng-solid-bootstrap/src/main/resources/application.yml`（含 `ateng.boot.sms.enabled: ${SOLID_SMS_ENABLED:false}` 及 `ateng.solid.ext.auth-otp.enabled: ${SOLID_EXT_AUTH_OTP_ENABLED:false}` 等完整占位开关）
  - `ateng-solid-bootstrap/src/main/resources/application-local.example.yml`
  - `ateng-solid-cloud/ateng-solid-cloud-auth/src/main/resources/application.yml`
  - `ateng-solid-cloud/ateng-solid-cloud-auth/src/main/resources/application-local.example.yml`
  - `ateng-solid-cloud/ateng-solid-cloud-gateway/src/main/resources/application.yml`
  - `ateng-solid-cloud/application-cloud-local.example.yml`
  - `deploy/nacos/ateng-solid-cloud-auth.yaml`
  - `deploy/nacos/ateng-solid-cloud-gateway.yaml`
- **Compose 环境变量围栏 `AUTH_OTP_COMPOSE`**（`deploy/compose/.env.example`）：
  ```dotenv
  # === EXT:AUTH_OTP_COMPOSE:START ===
  SOLID_EXT_AUTH_OTP_ENABLED=false
  SOLID_EXT_AUTH_OTP_SMS_ENABLED=false
  SOLID_EXT_AUTH_OTP_EMAIL_ENABLED=false
  # === EXT:AUTH_OTP_COMPOSE:END ===
  ```
  （`deploy/compose/compose.yaml` 与 `compose.cloud.yaml` 通过 `env_file: .env` 自动透传上述变量，无需在服务 `environment` 段硬编码。）

### 4.3 `scripts/customize/extensions-manifest.mjs` 登记规格

在 `OFFICIAL_EXTENSIONS` 新增 `id: 'auth-otp'`（经 `workspace.sh sync-tools` 单向分发各子仓）：

```javascript
{
  id: 'auth-otp',
  label: '双通道验证码登录',
  description: '基于短信与邮箱的统一验证码登录，共享多租户隔离存储与防爆破锁定',
  requiresServer: true,
  skipProdFiles: false,
  anchorsExclusionMarkerIds: ['AUTH_OTP_DEP', 'AUTH_OTP_CFG', 'AUTH_OTP_COMPOSE'],
  anchorsExclusionPatterns: [/ateng\.boot\.sms\./g, /ateng-boot-(?:sms|mail)/g],
  runtimeToggleConfigKeys: [
    'ateng.solid.ext.auth-otp.enabled',
    'ateng.solid.ext.auth-otp.sms.enabled',
    'ateng.solid.ext.auth-otp.email.enabled',
  ],
  runtimeToggleEnvVars: [
    'SOLID_EXT_AUTH_OTP_ENABLED',
    'SOLID_EXT_AUTH_OTP_SMS_ENABLED',
    'SOLID_EXT_AUTH_OTP_EMAIL_ENABLED',
  ],
  server: {
    mavenModules: ['ateng-solid-ext-auth-otp'],
    hostDependencies: [
      { pomRelPath: 'ateng-solid-bootstrap/pom.xml', artifactId: 'ateng-solid-ext-auth-otp', markerId: 'AUTH_OTP_DEP' },
      { pomRelPath: 'ateng-solid-cloud/ateng-solid-cloud-auth/pom.xml', artifactId: 'ateng-solid-ext-auth-otp', markerId: 'AUTH_OTP_DEP' },
    ],
    extraPaths: [
      // 待 T2 / T5 补齐对应集成测试精确路径：
      // - bootstrap/cloud-auth/cloud-gateway 的 ExtAuthOtp 集成与契约测试类
    ],
    classSuffixes: ['ExtAuthOtpProperties'],
    yamlMarkerBlocks: [
      { fileRelPath: 'ateng-solid-bootstrap/src/main/resources/application.yml', markerId: 'AUTH_OTP_CFG' },
      { fileRelPath: 'ateng-solid-bootstrap/src/main/resources/application-local.example.yml', markerId: 'AUTH_OTP_CFG' },
      { fileRelPath: 'ateng-solid-cloud/ateng-solid-cloud-auth/src/main/resources/application.yml', markerId: 'AUTH_OTP_CFG' },
      { fileRelPath: 'ateng-solid-cloud/ateng-solid-cloud-auth/src/main/resources/application-local.example.yml', markerId: 'AUTH_OTP_CFG' },
      { fileRelPath: 'ateng-solid-cloud/ateng-solid-cloud-gateway/src/main/resources/application.yml', markerId: 'AUTH_OTP_CFG' },
      { fileRelPath: 'ateng-solid-cloud/application-cloud-local.example.yml', markerId: 'AUTH_OTP_CFG' },
      { fileRelPath: 'deploy/nacos/ateng-solid-cloud-auth.yaml', markerId: 'AUTH_OTP_CFG' },
      { fileRelPath: 'deploy/nacos/ateng-solid-cloud-gateway.yaml', markerId: 'AUTH_OTP_CFG' },
    ],
    gatewayRouteIds: ['solid-ext-auth-otp'],
    gatewayExcludePaths: ['/admin/ext/auth-otp/send'],
    securityExcludePaths: ['/admin/ext/auth-otp/send'],
  },
  adminWeb: {
    moduleDirs: ['src/modules/ext-auth-otp'],
    extraPaths: ['tests/extensions/extAuthOtpLogin.spec.ts'],
  },
  adminWebVben: {
    moduleDirs: ['apps/web-solid/src/modules/ext-auth-otp'],
    extraPaths: [],
    cspellWords: [],
  },
  compose: {
    markerIds: ['AUTH_OTP_COMPOSE'],
    envVars: [
      'SOLID_EXT_AUTH_OTP_ENABLED',
      'SOLID_EXT_AUTH_OTP_SMS_ENABLED',
      'SOLID_EXT_AUTH_OTP_EMAIL_ENABLED',
    ],
  },
}
```

> **防误报约束**：`anchorsExclusionPatterns` 必须涵盖 `ateng-boot-sms` / `ateng-boot-mail` 及 `ateng.boot.sms.*`，避免在保留宿主或移除扩展后触发 `captureFoundationSnapshot` 误报。

---

## 5. 双轨前端第 4 壳位 `login-tab`、`ext-auth-otp` 模块与 `guards.ts` 修复

### 5.1 核心壳位与类型契约对称升级（`admin-web` 与 `admin-web-vben`）

1. **第 4 标准壳位 `login-tab`**：
   - 双端 `SOLID_SLOT_TARGETS` 升级为 `['login-tab', 'login-extra', 'header-right', 'profile-tab']`；
   - 双端 `useResolvedExtensionSlots` 中登录前上下文模式判定升级为：`target === 'login-tab' || target === 'login-extra' ? 'login' : 'authenticated'`；
   - **纯内核零回归**：当解析到的 `login-tab` 插槽数组为空（如 `enabledGrantTypes` 仅包含 `['password']` 或扩展未启用/未装配）时，**绝不渲染页签栏包装 DOM**，100% 保持现网单账号密码表单布局与选择器；
   - 当至少存在 1 个可用 `login-tab` 插槽时，在登录页表单顶部渲染平级切换页签栏：`密码登录`（固定首项 `key: 'password'`）+ 已启用的扩展页签（如 `短信登录` / `邮箱登录`，按 `order` 升序排列，最多 3 个平级页签，**禁止嵌套二级切换**）。
2. **`AdminLoginRequest` 与公共类型**：
   - 双端 `AdminLoginRequest` 中 `username?: string`、`password?: string` 改为可选，新增 `extras?: Record<string, string>`（与后端严格 1:1 对齐）。
3. **VBen 端参数对齐**：
   - 修复 `ateng-solid-admin-web-vben/apps/web-solid/src/views/_core/authentication/login.vue`，向 `login-extra` 与 `login-tab` 插槽组件统一补充透传 `tenantEnabled: isMultiTenantMode`。

### 5.2 登录页宿主公共区与受控 `slotProps` 协议

| 设计要素 | 自研端 (`admin-web`) 与 VBen 端 (`admin-web-vben`) 一致契约 |
| :--- | :--- |
| **宿主公共区** | ① 顶部 `租户编码` 输入框（多租户启用时可见，切换页签保留已填值不清空）；② 顶部错误提示 / `101004` 账号或 IP 锁定倒计时横幅（`activeErrorText`） |
| **宿主透传只读状态** | `tenantEnabled: boolean`、`tenantCode: string`、`captchaEnabled: boolean`、`captchaKey: string`、`captchaImageBase64: string`、`isIpLocked: boolean`、`submitting: boolean` |
| **宿主透传受控回调** | `refreshCaptcha(): Promise<void>`、`submitGrantLogin(payload: { grantType: string; extras: Record<string, string> }): Promise<void>`、`reportError(error: unknown): void`、`clearError(): void`、`onTenantUnavailable(): void` |
| **统一登录收口逻辑** | 扩展组件点击“登录”并通过自身表单校验后，调用宿主 `submitGrantLogin({ grantType, extras })`；由宿主 `useLoginAuth` 统一拼接 `tenantCode`、调用 `authStore.login`、处理 `101004` 锁定倒计时、`101005` 聚焦租户框及登录后路由与权限加载/失败回滚 |
| **“记住账号”隐私底线** | `rememberAccount` 勾选框与 `localStorage` 持久化**仅作用于账密页签的 `tenantCode` + `username`**，严禁将手机号或邮箱写入 `localStorage` |

### 5.3 双轨 `modules/ext-auth-otp/` 模块规格

1. **目录结构（两套前端零共享源码，各自自包含）**：
   - 自研端：`src/modules/ext-auth-otp/{index.ts,api.ts,components/OtpLoginTab.vue}`
   - VBen 端：`apps/web-solid/src/modules/ext-auth-otp/{index.ts,api.ts,components/OtpLoginTab.vue}`
2. **模块描述符自注册（`index.ts`）**：
   - `id: 'auth-otp'`、`name: '验证码登录'`；
   - 注册两个平级 `login-tab` 插槽（共用统一组件并传入各自 `channel` 识别或各自薄包装，由 `order` 控制顺位）：
     - `key: 'sms'`、`label: '短信登录'`、`order: 10`、`isAvailable: ctx => ctx.enabledGrantTypes.includes('sms')`
     - `key: 'email'`、`label: '邮箱登录'`、`order: 20`、`isAvailable: ctx => ctx.enabledGrantTypes.includes('email')`
3. **表单交互与内联图形码流**：
   - 表单字段：`target`（短信为 11 位手机号，邮箱为合法邮箱）、内联图形验证码行（仅 `captchaEnabled=true` 时显示，样式与原账密页签 1:1 对齐，**无额外弹出模态框**）、`code`（4~8 位数字验证码，右侧配“获取验证码”按钮）；
   - 点击“获取验证码”先局部校验 `tenantCode`（若多租户启用）、`target` 与 `captchaCode`（若启用图形码）➔ 调用 `POST /admin/ext/auth-otp/send`：
     - 成功：启动 `resendCooldownSeconds`（从返回结果读取）按钮倒计时、展示中性防枚举提示并清空错误；若启用图形码，冷却期间保持当前图形码输入值为已验证禁用态（不立即清空刷新），仅在冷却倒计时归零或切换登录页签时自动清空并刷新；
     - 遇 `112005`（冷却中）：从异常载体读取 `data.retryAfterSeconds` 直接同步续接按钮倒计时并展示提示，若启用图形码自动调用 `refreshCaptcha()`；
     - 遇 `101001`（图形码失效） / `101004`（IP 或目标已锁定） / `101005`（租户不可用） / `112006` / `112007`：调用宿主 `reportError(err)` 统一展示（命中 `101004` 宿主激活锁定倒计时横幅，命中 `101005` 聚焦租户框），且在 `captchaEnabled=true` 时自动刷新图形码；
   - 点击“登录”校验 `target` 与 `code` 非空➔ 调用宿主 `submitGrantLogin({ grantType: channel, extras: { target, code } })`（**不传也不二次校验图形码**）。
4. **双端对称 `data-testid` 契约**（供 Vitest 与 Playwright E2E 稳定定位）：
   - 页签切换：`login-tab-password`、`login-tab-sms`、`login-tab-email`
   - 输入与动作：`login-otp-target-input`、`login-otp-captcha-input`、`login-otp-send-btn`、`login-otp-code-input`、`login-otp-submit-btn`

### 5.4 自研端公开路由守卫过期 Token 修复（`guards.ts`）

- 修改 `ateng-solid-admin-web/src/router/guards.ts` 的 `router.beforeEach`：
  - 将扩展公开路由放行逻辑（`to.meta.extensionPublic === true && to.name !== 'NotFound'`）从 `if (!authStore.isAuthenticated)` 内部**前置提升至鉴权分支步骤 1 之前**直接 `return true`；
  - 对 `ANONYMOUS_WHITELIST_PATHS`（如 `/login`）保持原步骤 1 / 步骤 2 / 步骤 4 行为不变（已登录或带有效 Token 访问 `/login` 仍重定向工作台）；
  - 该修复确保浏览器本地残留过期 Token 时，访问由扩展声明的公开静态路由（为后续 `Spec 7C` `/auth/social/callback` 提前清障）不会被 `fetchUserInfo()` 401 打断并强跳 `/login`。

---

## 6. 验证门禁与 `e2e/` 验收矩阵

> 执行时机遵守仓库 [`AGENTS.md`](../../AGENTS.md) 规范：日常分步编码可跑受影响单测，最终合入/推送前跑双端与服务端全量门禁。

### 6.1 后端测试与架构守卫

1. **单元测试**：
   - `ateng-solid-common` & `ateng-solid-auth`：`PasswordAuthGrantHandler` 缺失账号/密码抛 `400` 回归、`AuthService` `tenantIdHeader` 防 Body 覆盖伪造、`AuthPostAuthenticateHook` 异常阻断令牌签发并保留失败审计且不回滚前序步骤、`AuthKernelSupport` 各方法契约；
   - `ateng-solid-ext-auth-otp`：`RedisOtpCodeStore` Lua 脚本与 Fail-Closed（模拟 `DataAccessException` 抛 `112009`）、`InMemoryOtpCodeStore` 有界驱逐、发码防枚举静默冷却与配额写入、发信失败仅回滚码与冷却不退日限额、5 次冻结 `112004` + 联动 `101004`、通道锁键与账密用户名锁键物理隔离、邮件 HTML 品牌转义、6 项 `prod` Fail-Fast 场景启动拦截。
2. **集成与跨壳测试**：
   - `ateng-solid-bootstrap`：`ExtAuthOtpLifecycleIntegrationTest`（开关关/开、`login-config`、发送/冷却/登录/审计日志 `sys_login_log.message`）；`ArchitectureGuardTest` 18 条全绿；
   - `ateng-solid-cloud-auth` & `ateng-solid-cloud-system` & `ateng-solid-cloud-gateway`：Dubbo `getAuthUserByPhone` / `getAuthUserByEmail` 确定性加密检索（H2 双模）、网关路由 `solid-ext-auth-otp` 与 `/send` 匿名白名单、三套 Cloud ArchUnit 守卫全绿。

### 6.2 双轨前端 Vitest 测试

1. **自研端（`ateng-solid-admin-web`）与 VBen 端（`ateng-solid-admin-web-vben`）对称新增**：
   - 纯密码模式（`enabledGrantTypes = ['password']`）不渲染页签栏、DOM 零变化回归；
   - 仅开启短信 / 仅开启邮箱 / 双通道开启时页签动态排序与显隐；
   - 图形验证码内联校验、发码 60s 倒计时及 `112005` 异常自动续接 `retryAfterSeconds`、`101004` 锁定态联动及多租户编码跨页签共享（`rememberAccount` 不保存手机/邮箱）；
   - 核心架构守卫（`extensionArchitecture.spec.ts` / `extension-architecture.spec.ts`）确认零核心静态导入 `ext-auth-otp`；
   - 自研端 `guards.ts` 回归单测：残留过期 Token 访问 `extensionPublic: true` 路由直接放行而不触发 `fetchUserInfo()` 401。

### 6.3 全栈 `e2e/` 与裁剪回归验收

1. **新增端到端用例（`e2e/tests/e2e/ext-auth-otp.spec.ts`）**：
   - `ext=off` 态：`login-config` 仅返回 `['password']`、登录页无 `login-tab`、直调 `/admin/ext/auth-otp/send` 返回未开启/404；
   - `ext=on` 态（基于单体 + Cloud 三壳双态，自研端 + VBen 端双前端；非 `prod` 配置 `sms` mock + `email.dev-log-only=true`）：
     - 经 Redis 探针（`e2e/src/probes/redis-probe.ts`）直读 `solid:ext:auth-otp:code:*`，无需任何测试后门；
     - 完整验证：图形验证码前移消费 ➔ 短信/邮箱分别登录成功并校验 `sys_login_log` 落真实 `username` 与通道专属 `message` ➔ 防枚举（未绑定号返回同口径 `SendOtpVO` 且二次请求触发 `112005` 冷却）➔ 单码错 5 次 `112004` ➔ 跨重发连续错满 `101004` 锁定且未锁同账号密码登录 ➔ 停用用户先核销再抛 `101003` ➔ 开启多租户时按 `tenantCode` 精确隔离同手机号跨租户账号。
2. **`customize.sh --mode full` 物理裁剪回归**：
   - 剔除 `auth-otp` 后验证 Maven 依赖、YAML 围栏、网关路由、白名单、`SolidSecurityWebMvcConfigurer`、双端 `modules/ext-auth-otp`、Compose 围栏全部零残留清除，且 `captureFoundationSnapshot` 零误报、全量构建测试通过。

---

## 7. 有序工单拆解（Tickets `T1 ~ T6`）

| 顺位 | 工单标题与归属仓 | 前置依赖 | 核心交付物与完成后准入线 |
| :---: | :--- | :---: | :--- |
| **`T1`** | **后端共享内核认证深接缝**（`ateng-solid-server`） | 无 | `common` 新增 `ResolvedAuthTenant`、`AuthKernelSupport`、`AuthPostAuthenticateHook`、下沉 `LoginLockedException`、升级 `AuthGrantCommand` & `AuthGrantHandler`；`auth` 改造 `AdminLoginRequest`、`AuthService`、`AuthAuditSupport`、`PasswordAuthGrantHandler`；`system-api`/`system`/`cloud-system` 新增 `getAuthUserByPhone/Email`；全量后端单测与 ArchUnit 绿灯 |
| **`T2`** | **`ext-auth-otp` 服务端模块与 Cloud/网关装配**（`ateng-solid-server`） | `T1` | 新建 `ateng-solid-ext-auth-otp`（`OtpCodeStore` + Lua + 内存降级、发码/登录服务与 `112001~112009`、`Sms`/`Email` Sender、`prod` Fail-Fast、`SolidExtensionDescriptor`）；挂载 `bootstrap` & `cloud-auth`；更新网关/Nacos/Security 白名单与 YAML `AUTH_OTP_CFG` 围栏；补齐集成与契约测试 |
| **`T3`** | **自研管理端 `login-tab`、`guards.ts` 修复与 OTP 模块**（`ateng-solid-admin-web`） | `T2` | `SOLID_SLOT_TARGETS` 新增 `login-tab`、更新 `AdminLoginRequest`、`login/index.vue` 与 `useLoginAuth` 宿主受控接管、修复 `guards.ts` `extensionPublic` 残留 Token 放行；新增 `src/modules/ext-auth-otp/` 与 Vitest 单测 |
| **`T4`** | **VBen 生态端 `login-tab` 与 OTP 模块**（`ateng-solid-admin-web-vben`） | `T2` | `SOLID_SLOT_TARGETS` 新增 `login-tab`、更新 `AdminLoginRequest`、补齐 `login.vue` 透传 `tenantEnabled` 与受控页签宿主；新增 `apps/web-solid/src/modules/ext-auth-otp/` 与 Vitest 单测 |
| **`T5`** | **Compose 围栏与 `customize.sh` Manifest 集成及裁剪回归**（根仓 + 同步各子仓） | `T2`–`T4` | `deploy/compose/.env.example` 增加 `AUTH_OTP_COMPOSE`；`scripts/customize/extensions-manifest.mjs` 登记 `auth-otp` 并运行 `workspace.sh sync-tools` 分发；验证 `--mode full` 裁剪与保留双态全构建 |
| **`T6`** | **全栈 `e2e/` 黑盒闭环验收与模块 `README.md`/`llms.txt` 逆向沉淀**（全仓） | `T5` | 落地 `e2e/` 用例覆盖 `ext=off`/`ext=on`（单体 + Cloud、双前端、多租户、Redis 探针）；待全测试全绿后按 [`documentation-specification.md`](../agents/documentation-specification.md) 补齐 `ateng-solid-ext-auth-otp/README.md` 并刷新子仓/根仓 `llms.txt` |
