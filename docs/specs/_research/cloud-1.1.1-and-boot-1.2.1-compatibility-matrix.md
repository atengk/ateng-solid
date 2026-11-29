# `ateng-cloud`（`1.1.0`/`dev`）与 `ateng-boot:1.2.1-SNAPSHOT` 兼容矩阵及微服务接缝调研

> **关联阶段**：`ateng-solid` 后端 `Spec 5`（`ateng-cloud` 同源双态并存挂壳）第 1 步上游兼容前置调研  
> **调研日期**：`2026-11-28`  
> **前置基线**：[`boot-1.2.1-engineering-constraints.md`](./boot-1.2.1-engineering-constraints.md) · [`foundation-enhancements-checklist.md`](../foundation-enhancements-checklist.md) · [`ADR-0003`](../../../ateng-solid-server/docs/adr/0003-monolith-and-cloud-coexistence-architecture.md) · [`ADR-0007`](../../../ateng-solid-server/docs/adr/0007-observability-and-actuator-governance.md)  
> **一手信源基线**：
> - `atengk/ateng-cloud`：`dev` 分支 `HEAD = 97232a68fe1a7250b6ccb3a94b6667422dc06e75`（工作区干净；含 `v1.1.0` `a8b9fe4` 之后的 `d44b578` `Closes #208` 与 `97232a6` `Closes #207`；`pom.xml` 仍为 `<version>1.1.0</version>` 与 `<ateng-boot.version>1.2.0</ateng-boot.version>`；本地 Maven 仓仅存 `ateng-cloud:1.1.0`、`ateng-cloud-gateway:1.1.0`、`ateng-cloud-nacos:1.1.0`，**`dev` 增量尚未执行本地 `mvn install`**）
> - `atengk/ateng-boot`：`dev` 分支 `HEAD = 7b2b45cb`（工作区干净；含 `B14~B26` / `#1171~#1187` 与 `2fa19078` 密码学原语；本地 Maven 仓已安装 `1.2.1-SNAPSHOT`）
> - `atengk/ateng-solid-server`：`dev` 分支 `HEAD = 70c087d`（消费 `ateng-boot-bom:1.2.1-SNAPSHOT`，15 个 `@RestController`、4 个 `Remote*Service`、3 个运行时 SPI）

---

## 0. 七维核心结论与工程红线速查表

| 维度 | 核心实测真相 | 对 `Spec 5` Blueprint 与编码的强制约束 | 是否触发底座新缺口 |
| :--- | :--- | :--- | :--- |
| **① `ateng-cloud` `dev` 与 `1.2.1-SNAPSHOT` 咬合** | `ateng-cloud` `dev`（`d44b578`/`97232a6`）已实现 `#207`/`#208`，其 `RsaGatewaySigner`/`Sm2GatewaySigner`/`RsaAesGcmGatewayCipher`/`Sm2Sm4GcmGatewayCipher` **编译期硬依赖 `ateng-boot-core:1.2.1-SNAPSHOT`**（`RsaUtil`、`Sm2Util`、`CryptoUtil#encryptSm4Gcm/decryptSm4Gcm/generateSm4Key/SM4_KEY_SIZE`），直接导致 `ateng-cloud` `dev` `Java CI` (`#45978196117`) 在锁 `1.2.0` 时编译失败；而 Central `ateng-cloud:1.1.0` 仅引用 `ateng-boot-core` 17 个稳定导入类，与 `1.2.1-SNAPSHOT` 二进制兼容 | 若消费 Central `1.1.0` 暂缺 `#207`/`#208`；若消费/协同 `ateng-cloud` `dev` 必须显式升至 `1.1.1-SNAPSHOT` 并对齐 `ateng-boot:1.2.1-SNAPSHOT`；最终封版顺序必须严格遵守 **`ateng-boot:1.2.1 ➔ ateng-cloud:1.1.1 ➔ ateng-solid-server`** | 否（属于既定跨仓发版序与 `pom.xml` 版本联动） |
| **② BOM 传递与声明顺序铁律** | `ateng-cloud-bom/pom.xml:21-28` 内部 `<scope>import</scope>` 导入 `ateng-boot-bom:${ateng-boot.version}`（`1.2.0`）；两者均锁定 `spring-boot=3.3.13` 与 `sa-token=1.46.0`，第三方基线完全对齐 | `ateng-solid-server/pom.xml` `<dependencyManagement>` **必须保持 `ateng-boot-bom` 声明在 `ateng-cloud-bom` 之前**，否则 Maven 首次声明胜出会将 `ateng-boot-*` 静默降级回 `1.2.0` 并丢失 `B14~B26` | 否（BOM 顺序可防） |
| **③ WebFlux vs MVC 物理隔离** | `ateng-cloud-gateway` 限定 `@ConditionalOnWebApplication(REACTIVE)`（`AtengGatewayAutoConfiguration.java:78`）；`ateng-boot-web`、`ateng-boot-satoken`、`ateng-cloud-sentinel` 均硬绑 Servlet MVC / `sa-token-spring-boot3-starter` / `webmvc_v6x` | **`ateng-solid-cloud-gateway` 严禁引入 `ateng-boot-web`、`ateng-boot-satoken`、`ateng-cloud-sentinel` 与任何 JDBC/ORM 依赖**；共享业务核（`common`/`system-api`/`system`/`auth`）禁引入 Cloud/Dubbo/Reactor 依赖 | 否（遵循物理分层即可） |
| **④ Gateway 会话共享与 `Same-Token` 零信任断层** | 1) `ateng-cloud-gateway` 仅引 `sa-token-reactor-spring-boot3-starter`（`ateng-cloud-gateway/pom.xml:45-48`），**未引入亦未自动装配任何 Redis `SaTokenDao`**，运行时默认退化为单机内存 `SaTokenDaoDefaultImpl`，无法读取 `cloud-auth` 写入的 `SaTokenRedisDao` 会话，亦无法共享 `SaSameUtil` 令牌；<br>2) `ateng-boot-satoken` 仅有 `@CheckSameToken` AOP 切面（`SaCheckSameTokenAspect.java:24-80`），**无全局 HTTP 级 `Same-Token` 校验开关** | 禁止在 `ateng-solid-cloud-gateway` 或 `ateng-solid-server` 编写自定义 `SaTokenDao` 或全局 Servlet Filter 绕过补丁；必须先由底座补齐网关 Redis `SaTokenDao` 装配与下游全局 HTTP `Same-Token` 校验能力，方能完成端到端零信任闭环 | **是（2 项 P0 底座候选缺口：`G1`、`G2`）** |
| **⑤ WebFlux 可观测与端点安全边界（`ADR-0007`）** | 1) `ateng-boot-observability` 的 `AtengSecurityAutoConfiguration.java:27` 与 `AtengManagementContextSecurityConfiguration.java:34` 均硬绑 `SERVLET`，WebFlux 网关无 `ActuatorEndpointSecurityFilter`（无 `stealth-mode`/IP/Token 防护），且网关无 `ateng-boot-web` 故无 `/actuator/pre-stop`；<br>2) `AtengGatewayAutoConfiguration.java:546-556` 的 `atengGatewayHyphenatedRouter` 在主业务端口无条件暴露 `GET /actuator/ateng-gateway`，绕过 `management.server.port`、`exposure.include` 及 `SaTokenGatewayFilter.java:66` `/actuator/**` 默认白名单；<br>3) `cloud-auth`（Servlet 无库）则能安全自动跳过 `dynamicDatasource`/`storage` 探针，仅需收敛 `readiness.include` | `cloud-auth` 可直接继承 `ADR-0007` 治理基线并裁剪 `readiness`；`cloud-gateway` 在底座补齐 Reactive Actuator 安全守卫与网关路由收敛前，不得在公网默认打开 `exposure.include=*` 或暴露敏感端点，严禁在上层自写 `WebFilter` 兜底 | **是（2 项 P1 底座候选缺口：`G3`、`G4`）** |
| **⑥ 超管切租户、匿名头与大文件转发** | `AuthService.java:267-284` 已将 `roles` 写入 `LoginUser` 纯净 JSON，网关 `SaTokenGatewayFilter.java:558-562` 可零 DB 识别 `super_admin` 并协作 `GatewayHeaderSanitizeFilter.java:56-69` + `GatewayTenantFilter.java:76-85`；下游 `AtengSaTokenInterceptor.java:611-633` 实时回源复核；`GatewayCryptoFilter.java:135,682-691` 对 `multipart/*` 自动跳过且 `NettyRoutingFilter` 直接流式转发大文件 | 网关必须覆写 `super-admin-roles: [super_admin]`（底座默认含 `"admin"`）、`platform-tenant-ids: ["0"]`、`login-type-mappings.admin: [/admin/**]`、`sa-token.token-name: satoken`（同构对齐 `satoken-admin`）、`exclude-paths: [/admin/auth/captcha, /admin/auth/login]`、`tenant.allow-header: false`（登录租户走 Body `tenantCode`）；`cloud-system` 与 `cloud-auth` 须对称开启 `allow-super-admin-switch: true` 并装配 `TenantHeaderSwitchValidatorImpl` | 否（配置与薄桥接可解；`cloud-gateway` `GatewayTenantSwitchValidator` 视缓存需求可选薄实现） |
| **⑦ Dubbo / Nacos 停机叠加与 3 SPI 拆服** | 1) MVC 微服务壳同存 `AtengGracefulShutdownHandler`（10s）、`NacosGracefulShutdownLifecycle`（10s，同 phase `Integer.MAX_VALUE`）与 Dubbo `shutwait`（15s），**串行叠加达 35s，超过 K8s 默认 30s `terminationGracePeriodSeconds` 触发 `NacosHealthChecker` 告警与强杀风险**；<br>2) `ateng-solid-auth` 含 **4 处 `@OperateLog`** 且 `SolidOperateLogStorageProvider` 强绑 `SysOperLogMapper`/`SysUserMapper`；`SolidUserRolePermissionLoader` 与 `TenantHeaderSwitchValidatorImpl` 仅依赖 `system-api` 接口 | MVC 微服务壳停机窗口须统筹收口（如收敛 `web.shutdown.drain-timeout` + `nacos.drain-timeout` + `dubbo.application.shut-wait` 总和 ≤ `20~25s`）；`system-api` 须补充 `RemoteAuditLogService#recordOperateLog` / 审计事件契约并在 `cloud-auth` 提供远程/异步版 `OperateLogStorageProvider`；前两个 SPI 从 `system` 迁至公共位置或双装配复用到 `cloud-auth` | 否（属 `Spec 5` Blueprint 核心架构设计项） |

---

## 1. 上游底座状态、BOM 传递版本矩阵与本地联调约束

### 1.1 上游双底座源码与本地仓储实况

| 仓库 / 构件 | 当前最新提交与工作区状态 | `pom.xml` 版本与底座对齐声明 | 本地 Maven 仓（`maven-repo`）现状 | 关键发现 |
| :--- | :--- | :--- | :--- | :--- |
| **`ateng-boot`** | `dev` @ `7b2b45cb`（干净）；`v1.2.0` 为已发布基线 | `1.2.0`（本地隔离安装为 `1.2.1-SNAPSHOT` 含 `B14~B26`） | 存在 `1.2.0` 与 `1.2.1-SNAPSHOT`（含 `ateng-boot-observability` 等全套） | 跨模块基础原语已补齐纯 JDK 17 `RsaUtil`、`Sm2Util`、`CryptoUtil#encryptSm4Gcm/decryptSm4Gcm`（`2fa19078`）与 `B14~B26` |
| **`ateng-cloud`**（远端发布态） | `tag v1.1.0` @ `a8b9fe4`（含 `#198~#206`） | `1.1.0`，锁定 `<ateng-boot.version>1.2.0</ateng-boot.version>` | 仅存在 `ateng-cloud:1.1.0`、`ateng-cloud-gateway:1.1.0`、`ateng-cloud-nacos:1.1.0`（其余子模块本地尚未下载） | 源码仅引用 `ateng-boot-core` 17 个稳定类，**未引用** `1.2.1-SNAPSHOT` 新增类 |
| **`ateng-cloud`**（上游 `dev` 最新态） | `dev` @ `97232a68`（干净；在 `v1.1.0` 后合入 `d44b578` `Closes #208` 与 `97232a6` `Closes #207`） | `pom.xml` 仍保持 `1.1.0` 与 `<ateng-boot.version>1.2.0</ateng-boot.version>` | **本地尚未执行 `mvn install` 写入 `1.1.1-SNAPSHOT`** | 远端 `Java CI`（`#45978196117`）直接编译失败：`RsaGatewaySigner`、`Sm2GatewaySigner`、`RsaAesGcmGatewayCipher`、`Sm2Sm4GcmGatewayCipher` 找不到 `RsaUtil` / `Sm2Util` |

### 1.2 `ateng-cloud` `dev` 硬依赖 `ateng-boot-core:1.2.1-SNAPSHOT` 源码实证

以下 4 个在 `ateng-cloud` `dev`（`#207`/`#208`）新增的类直接调用 `ateng-boot:1.2.1-SNAPSHOT`（提交 `2fa19078`）新增方法，在 `ateng-boot:1.2.0` 中不存在：
- `ateng-cloud-gateway/.../sign/signer/RsaGatewaySigner.java:3,29,42`：导入并调用 `io.github.atengk.boot.core.util.RsaUtil#signSha256Base64`、`verifySha256Base64`。
- `ateng-cloud-gateway/.../sign/signer/Sm2GatewaySigner.java:3,26,35,44,58,71`：导入并调用 `io.github.atengk.boot.core.util.Sm2Util#defaultUserId`、`signBase64`、`verifyBase64`。
- `ateng-cloud-gateway/.../crypto/cipher/RsaAesGcmGatewayCipher.java:6,39,45,79,90`：导入并调用 `RsaUtil#parsePublicKey`、`parsePrivateKey`、`encryptOaep`、`decryptOaep` 及 `CryptoUtil#generateGcmIv/encryptGcm/decryptGcm`。
- `ateng-cloud-gateway/.../crypto/cipher/Sm2Sm4GcmGatewayCipher.java:6,35-43,77,88,118-119,139-140,157`：导入并调用 `Sm2Util#parsePublicKey`、`parsePrivateKey`、`encrypt`、`decrypt`、`Sm2Point` 及 `CryptoUtil#generateSm4Key`、`encryptSm4Gcm`、`decryptSm4Gcm`、`SM4_KEY_SIZE`。

同时核对 `ateng-cloud:v1.1.0` 全仓对 `io.github.atengk.boot.*` 的 17 个导入类（`CommonResultCode`、`IResultCode`、`ResultCodeSegment`、`MessageHeaderConstants`、`AsyncContext`、`AsyncContextSnapshotProvider`、`TenantContextHolder`、`TenantSnapshot`、`UserContextHolder`、`BusinessException`、`Result`、`BusinessAssert`、`DesensitizeUtil`、`IdUtil`、`JsonUtil`、`ValidatorUtil`、`ValidList`），对比 `ateng-boot` `v1.2.0..HEAD` 变更集确认其既有签名 100% 保持向后兼容。

### 1.3 BOM 传递版本矩阵与 `<dependencyManagement>` 顺序铁律

| 依赖组 / BOM 键 | `ateng-boot` (`pom.xml`) | `ateng-cloud` (`pom.xml`) | `ateng-solid-server` (`pom.xml`) | 兼容性结论 |
| :--- | :---: | :---: | :---: | :--- |
| **`spring-boot-dependencies`** | `3.3.13`（`L86`） | `3.3.13`（`L58`） | `3.3.13`（`L40`） | **完全一致** |
| **`spring-cloud-dependencies`** | — | `2023.0.6`（`L59`） | 由 `ateng-cloud-bom` 传递 | 无冲突 |
| **`spring-cloud-alibaba-dependencies`** | — | `2023.0.3.4`（`L60`） | 由 `ateng-cloud-bom` 传递 | 无冲突 |
| **`dubbo-bom`** | — | `3.3.6`（`L61`） | 由 `ateng-cloud-bom` 传递 | 无冲突（支持 Java 21 虚拟线程） |
| **`seata-core` / `alibaba-seata`** | — | `2.5.0` / `2023.0.3.4`（`L62,L120`） | 按需引入 | 无冲突 |
| **`sa-token-spring-boot3-starter`** / `reactor` | `1.46.0`（`L90`） | `1.46.0`（`L63`） | 由 BOM 统一 | **完全一致** |
| **`transmittable-thread-local`** | — | `2.14.5`（`L64`） | 由 `ateng-cloud-bom` 传递 | 无冲突 |
| **`mybatis-plus` / `jsqlparser`** | `3.5.17`（`L87`） | 由 `ateng-boot-bom` 传递 | 由 `ateng-boot-bom` 传递 | 无冲突 |
| **`redisson`** / `commons-lang3` / `jackson-annotations` | `3.44.0` / `3.18.0` / `2.22` | 由 `ateng-boot-bom` 传递 | 由 `ateng-boot-bom` 传递 | **依赖顺序保护** |

> **POM 导入顺序红线（不可违背）**：  
> `ateng-cloud-bom/pom.xml:21-28` 显式 import 了 `ateng-boot-bom:${ateng-boot.version}`（当前仍为 `1.2.0`）。因此在 `ateng-solid-server/pom.xml` 的 `<dependencyManagement>` 中，**必须保持**：
> 1. `io.github.atengk:ateng-boot-bom:${ateng-boot.version}`（**第 1 位**，`dev` 为 `1.2.1-SNAPSHOT`）
> 2. `io.github.atengk:ateng-cloud-bom:${ateng-cloud.version}`（**第 2 位**）
> 3. `org.springframework.boot:spring-boot-dependencies:${spring-boot.version}`（**第 3 位**）
> 若把 `ateng-cloud-bom` 放在 `ateng-boot-bom` 之前，`ateng-boot-*` 将被降级为 `1.2.0`，直接丢失 `B14~B26` 全部增强与修复。

### 1.4 `dev` 本地联调两条路径与统一发版先后序

- **路径 A（仅消费已发布的 `ateng-cloud:1.1.0`，不动 `ateng-cloud` 本地仓）**：`ateng-solid-server` 将 `<ateng-cloud.version>` 设为 `1.1.0`、`ateng-boot-bom` 置前保持 `1.2.1-SNAPSHOT`。**限制**：无法使用 `#207`/`#208` 新特性，且仍受制于下文 §6 `G1`/`G4` 缺口。
- **路径 B（推荐 · 与 `Spec 5` 底座缺口改造同步，获用户明确授权后执行）**：
  1. 在 `ateng-cloud` 隔离副本或获准后的本地仓将版本切为 `1.1.1-SNAPSHOT`、`ateng-boot.version` 切为 `1.2.1-SNAPSHOT`（**严禁以 `1.1.0` 版本号执行 `mvn install` 污染本地仓**），补齐 `G1`/`G4` 后安装至本地仓库；
  2. `ateng-solid-server` `dev` 分支通过 `<ateng-boot.version>1.2.1-SNAPSHOT</ateng-boot.version>` + `<ateng-cloud.version>1.1.1-SNAPSHOT</ateng-cloud.version>` 并列开发；
  3. 最终统一封版严格按 **`ateng-boot:1.2.1` 发版 ➔ `ateng-cloud:1.1.1` 锁 `ateng-boot:1.2.1` 发版 ➔ `ateng-solid-server` 锁两座正式版合入 `main`** 执行。

---

## 2. WebFlux 与 Servlet MVC 模块兼容矩阵（三壳依赖边界）

| 底座 / 业务模块 | Web 模型约束与核心注解锚点 | `cloud-gateway`<br/>(WebFlux / Netty) | `cloud-auth`<br/>(Servlet MVC · 无库) | `cloud-system`<br/>(Servlet MVC · 有库) | 兼容性说明与规避规则 |
| :--- | :--- | :---: | :---: | :---: | :--- |
| **`ateng-boot-core`** | 零 Web 容器绑定 | ✅ 必选 | ✅ 必选 | ✅ 必选 | 被 `ateng-cloud-gateway` 等全部模块直接依赖 |
| **`ateng-boot-web`** | `@ConditionalOnWebApplication(SERVLET)`（`AtengWebAutoConfiguration.java:60`、`AtengGracefulShutdownAutoConfiguration.java:53`） | ❌ **严禁引入** | ✅ 必选 | ✅ 必选 | 引入即拉入 `spring-boot-starter-web`（Tomcat），破坏 WebFlux 启动器判定且触发 Servlet Bean 加载冲突 |
| **`ateng-boot-satoken`** | 强制传递 `sa-token-spring-boot3-starter`（Servlet）与 `sa-token-spring-aop`（`ateng-boot-satoken/pom.xml:33-42`） | ❌ **严禁引入** | ✅ 必选 | ✅ 必选 | 网关必须使用 `sa-token-reactor-spring-boot3-starter`（由 `ateng-cloud-gateway` 引入）；Servlet 版会污染网关 Web 容器判定与过滤器链路 |
| **`ateng-boot-redis`** | 无 Web 容器绑定；`TwoLevelCacheManager`、Redisson、纯净 JSON 序列化 | ⚠️ **可选隔离** | ✅ 必选 | ✅ 必选 | Gateway 默认仅需 `spring-boot-starter-data-redis-reactive`（见 `AtengGatewaySignRedisAutoConfiguration.java:34`）；若在 Gateway 引 `ateng-boot-redis` 会拉入同步 Lettuce/Redisson（仅作独立工具时可用，但目前不会自动装配 `SaTokenDao`） |
| **`ateng-boot-mybatis-plus` / `flyway` / `excel` / `storage`** | 强绑 JDBC / DataSource / 本地或 S3 存储 | ❌ 禁引入 | ❌ **严禁引入** | ✅ 随 `system` 传递 | `cloud-auth` 绝对零自建表、零持久层依赖，严禁引入 `ateng-solid-system` |
| **`ateng-boot-observability`** | `AtengMetricsAutoConfiguration`/`AtengHealthAutoConfiguration` 栈中立；`AtengSecurityAutoConfiguration.java:27` 与 `AtengManagementContextSecurityConfiguration.java:34` 限 `SERVLET` | ⚠️ **部分可用（缺安全）** | ✅ 必选 | ✅ 必选 | Gateway 可获 Prometheus 与 `RedisSafeHealthIndicator`（异步池执行），但**缺失 WebFlux 端点安全过滤**（见 §4 & `G3`） |
| **`ateng-cloud-gateway`** | `@ConditionalOnWebApplication(REACTIVE)` + `GlobalFilter`（`AtengGatewayAutoConfiguration.java:77-78`） | ✅ 必选 | ❌ 严禁引入 | ❌ 严禁引入 | 独占 WebFlux 网关壳；`AtengGatewayEnvironmentPostProcessor.java:46` 自动关闭 `ateng.cloud.nacos.loadbalancer.client-supplier-enabled=false` 让位复合灰度链 |
| **`ateng-cloud-nacos`** | `@ConditionalOnClass(NacosDiscoveryProperties.class)`，无 Servlet 硬依赖 | ✅ 必选 | ✅ 必选 | ✅ 必选 | 双栈通用（支持 Nacos 服务发现、动态配置与双轨道动态路由） |
| **`ateng-cloud-dubbo`** | `dubbo-spring-boot-starter` + Triple + Fastjson2（`ateng-cloud-dubbo/pom.xml:34-46`）；默认 `check=true` 校验 `Same-Token`（可选加载 `SaSameUtil`） | ❌ **不建议引入** | ✅ 必选（Consumer） | ✅ 必选（Provider） | 网关纯 HTTP 反向代理至 `/admin/auth/**`、`/admin/system/**`，不直接发起 Dubbo RPC |
| **`ateng-cloud-sentinel`** | `@ConditionalOnClass({BlockException.class, BlockExceptionHandler.class})`，硬绑 `com.alibaba.csp.sentinel.adapter.spring.webmvc_v6x.*`（`AtengSentinelAutoConfiguration.java:3,39`） | ❌ **严禁引入** | ✅ 按需引入 | ✅ 按需引入 | `webmvc_v6x` 适配器不兼容 WebFlux 网关；网关限流走 `ateng.cloud.gateway.rate-limiter`（Redis 令牌桶 + `GatewayRateLimitResponseFilter`） |
| **`ateng-cloud-seata`** | 事务驱动与 `DataSource` 增强，可选隔离 Servlet/Dubbo/Feign/MP | ❌ 严禁引入 | ❌ `Spec 5` 不引入 | ⚠️ `Spec 5` 默认不引入 | 遵循 `ADR-0003` §2.2：首期按本地事务 + 领域事件最终一致，后续跨服强一致场景按需于有库壳挂载 |
| **`ateng-solid` 共享业务核** | `common` / `system-api` / `system` / `auth` | ❌ 无 | `cloud-auth` 仅引 `common`+`system-api`+`auth` | `cloud-system` 引 `common`+`system-api`+`system` | **ArchUnit 第 16 条红线**：共享核 0 个文件允许引入 `org.springframework.cloud..`、`org.apache.dubbo..`、`io.github.atengk.cloud..` 或 WebFlux |

---

## 3. Gateway 边缘安全过滤链、Sa-Token 跨服会话与租户协同深度核查

### 3.1 `ateng-cloud-gateway` 14 层全局过滤器 Order 拓扑（`GatewayConstants.java:206-271`）

```text
ORDER_SECURITY_HEADERS (HIGHEST_PRECEDENCE)   ─▶ GatewaySecurityHeadersFilter (WebFilter: OWASP安全头 + CORS去重 + 暴露头增量追加)
ORDER_PATH_VALIDATION  (HIGHEST_PRECEDENCE+1) ─▶ GatewayPathValidationFilter (URI 规范化 + 目录穿越防卫)
ORDER_TRACE            (HIGHEST_PRECEDENCE+2) ─▶ GatewayTraceFilter (生成/继承 X-Trace-Id 写入 Attribute/Header/ReactorContext)
ORDER_HEADER_SANITIZE  (HIGHEST_PRECEDENCE+3) ─▶ GatewayHeaderSanitizeFilter (物理剥离 X-User-Id/X-Tenant-Id/Same-Token/TX_XID 等; 若开启超管切换先暂存 ATTR_REQUESTED_TENANT_ID)
ORDER_CLIENT_IP        (HIGHEST_PRECEDENCE+4) ─▶ GatewayClientIpFilter (按 trustedProxyCount 提取公网 IP)
ORDER_IP_FILTER        (HIGHEST_PRECEDENCE+5) ─▶ GatewayIpFilter (IP 黑白名单 403 阻断)
ORDER_OPENAPI_GUARD    (HIGHEST_PRECEDENCE+6) ─▶ OpenApiGuardFilter (OpenAPI/Swagger 保护)
ORDER_SIGN_GUARD       (-101)                 ─▶ GatewaySignGuardFilter (开放接口多算法签名 + Redis Nonce; 默认关闭)
ORDER_SA_TOKEN         (-100)                 ─▶ SaTokenGatewayFilter (多账号 StpLogic 集中鉴权 + 注入 X-User-Id/X-Tenant-Id/Same-Token)
ORDER_CRYPTO           (-95)                  ─▶ GatewayCryptoFilter (边缘混合加解密; 默认关闭, 跳过 multipart/stream)
ORDER_TENANT           (-90)                  ─▶ GatewayTenantFilter (鉴权优先锁租户 + 超管受控切租户 + 未登录允许头管控)
ORDER_TRAFFIC_TAG      (-80)                  ─▶ GatewayTrafficTagFilter (基于受信任身份/租户执行灰度染色)
ORDER_RATE_LIMIT_RESP  (-20)                  ─▶ GatewayRateLimitResponseFilter (429 转译 Result JSON + 释放 DataBuffer)
ORDER_ACCESS_LOG       (LOWEST_PRECEDENCE)    ─▶ GatewayAccessLogFilter (访问日志; 默认关闭)
```

### 3.2 `SaTokenDao` 跨进程 Redis 互通实证（P0 阻断发现 `G1`）

1. **下游序列化协议实证**：
   - `ateng-boot-satoken/.../dao/SaTokenRedisDao.java:31-118` 直接操作 `StringRedisTemplate`（**无自定义 Redis Key 前缀**，使用 Sa-Token 原生键如 `satoken-admin:login:token:<token>` 与 `satoken:var:same-token`，完全不叠加 `ateng.boot.redis.key-prefix: solid:`）；
   - `LoginHelper.java:395` 将 `LoginUser` 封包为纯净 JSON 写入 Token-Session（依赖 `META-INF/satoken/sa-json-type.list` 声明 `io.github.atengk.boot.satoken.model.LoginUser`，零 `@class` 污染）；
   - `SaTokenGatewayFilter.java:508-538` 兼容反序列化 `Map` 或纯净 JSON String 形态的 `login_user` 载荷，且 `SaTokenGatewayFilter.java:222-257` 的 `getOrCreateStpLogic(loginType)` 与 `LoginHelper.java:230-261` 使用完全一致的 `<tokenName>-<loginType>` 命名与 `ReentrantLock` 懒加载注册逻辑。
2. **协议已齐但传输断层（`G1`）**：
   - 核查 `ateng-cloud-gateway/pom.xml` 与全部 `autoconfigure` 源码确认：`ateng-cloud-gateway` **既未引入 `sa-token-redis*` / `ateng-boot-satoken`，也未注册任何 `SaTokenDao` Bean**（测试类中为手动设置 `SaTokenDaoDefaultImpl`，见 `SaTokenGatewayFilterTest.java:317`）；
   - 若仅靠 `spring-boot-starter-data-redis-reactive`，Sa-Token 1.46.0 在 Gateway 进程内仍回退到 `SaTokenDaoDefaultImpl`（JVM 本地内存 Map）。后果是：`cloud-auth` 写入 Redis 的管理端会话、以及任何一端生成的 `SaSameUtil` 同源凭证，**在 Gateway 进程中均不可见**——所有受保护请求必被 `SaTokenGatewayFilter` 拦截为 `401`。

### 3.3 `Same-Token` 双向零信任与全局 HTTP 拦截缺口（P0 发现 `G2`）

| 调用方向 | 签发 / 注入端源码锚点 | 校验端现状 | 缺口与闭环判定 |
| :--- | :--- | :--- | :--- |
| **Gateway ➔ `cloud-auth` / `cloud-system`（HTTP）** | `SaTokenGatewayFilter.java:642-653`：只要 `same-token-enabled=true`（默认），**无论白名单还是已鉴权流量**均调用 `SaSameUtil.getToken()` 写入 3 个 Header：`Same-Token`、`SAME_TOKEN`、`SA-SAME-TOKEN` | `ateng-boot-satoken` 仅有 `@CheckSameToken` 注解 + `SaCheckSameTokenAspect.java:24-80`（默认读取 `SA-SAME-TOKEN` 或回退 `SaSameUtil.checkCurrentRequestToken()`）；**不存在全局 HTTP Filter/Interceptor**，且 15 个业务 Controller 均未标注 `@CheckSameToken`（因单体期 `same-token.enabled=false`） | **缺失全局 HTTP 校验（`G2`）**：同源双装配不允许修改共享业务 Controller 硬贴注解或依赖双套配置，需由 `ateng-boot-satoken` 增加 `ateng.boot.satoken.same-token.global-check`（默认 `false`）+ `excludes` 开关 |
| **`cloud-auth` ➔ `cloud-system`（Dubbo RPC）** | `DubboSameTokenFilter.java:74-93`（`@Activate(CONSUMER)`）：检测类路径 `SaSameUtil` 存在即自动读取注入 `Same-Token` 与 `SA-SAME-TOKEN` 附件（豁免 `injvm`） | `DubboSameTokenFilter.java:105-146`（`@Activate(PROVIDER)`）：`ateng.cloud.dubbo.same-token.check=true`（默认）即强制校验每笔远端 RPC 调用，未携带或无效立即抛 `BusinessException(401)` | **Dubbo 侧已全自动闭环**（前提是各服务共享同一 Redis `SaTokenDao` 同步 `SaSameUtil` 密钥） |

### 3.4 超管受控切租户、匿名登录头与大文件转发协同

1. **超管跨租户切换双层流转链（已核实完全同构，仅需对齐配置）**：
   - `AuthService.java:275-277` 登录签发会话时已将 `roles`（含 `super_admin`）写入 `LoginUser` 纯净 JSON；
   - 请求进入网关：`GatewayHeaderSanitizeFilter.java:56-69` 在剥离入站 `X-Tenant-Id` 前先将其值暂存至 `ATTR_REQUESTED_TENANT_ID`；随后 `SaTokenGatewayFilter.java:157-159,552-585` 从 `login_user.roles` 判定是否为超管并写入 `ATTR_SUPER_ADMIN`；接着 `GatewayTenantFilter.java:76-85,128-163` 对普通用户强制用会话租户覆盖请求头，对命中的超管校验 `TENANT_ID_PATTERN`（以及可选的 `GatewayTenantSwitchValidator` SPI）后重写 `X-Tenant-Id` 转发下游；
   - 请求抵达下游 MVC 服务：`AtengSaTokenInterceptor.java:611-633` 经 `CachedStpInterface` 实时查最新角色/权限与 `TenantHeaderSwitchValidatorImpl`（`RemoteTenantService#isTenantAvailable`）执行**最终权威复核**（因此网关可选零实现或仅做轻量 Redis 缓存防抖，业务权威校验绝不降级）。
   - **必配防越权对齐清单**：网关默认 `super-admin-roles` 为 `["admin", "super_admin"]`（`AtengGatewayTenantProperties.java:46`）、`allow-super-admin-switch` 默认 `false`、`platform-tenant-ids` 默认空，**必须在 `cloud-gateway` 显式覆写为**：
     - `sa-token.token-name: satoken`（确保 `getOrCreateStpLogic("admin")` 拼出请求头 `satoken-admin`）
     - `ateng.cloud.gateway.security.default-login-type: admin`
     - `ateng.cloud.gateway.security.login-type-mappings.admin: ["/admin/**"]`
     - `ateng.cloud.gateway.security.exclude-paths: ["/admin/auth/captcha", "/admin/auth/login"]`
     - `ateng.cloud.gateway.tenant.allow-header: false`（与 `contracts.md` 对齐：登录接口通过请求体 `tenantCode` 传租户，禁止匿名接口从 `X-Tenant-Id` 信任输入）
     - `ateng.cloud.gateway.tenant.allow-super-admin-switch: true`
     - `ateng.cloud.gateway.tenant.platform-tenant-ids: ["0"]`
     - `ateng.cloud.gateway.tenant.super-admin-roles: ["super_admin"]`（严格剔除 `"admin"`）
2. **大文件上传/下载与 2MB 阈值边界**：
   - `AtengGatewayProperties.java:26` 设置 `maxInMemorySize = 2MB`（仅作用于 `CodecCustomizer`，不影响 `NettyRoutingFilter` 对流式 `DataBuffer` 的零缓冲反向代理转发）；
   - `GatewaySignGuardFilter.java:498,507-516` 与 `GatewayCryptoFilter.java:135,682-691` 均自动跳过 `multipart/*`、`application/octet-stream` 与 `text/event-stream`，**不会阻断 5MB 头像上传与 10MB Excel 导入导出**；仅当未来对大 JSON 接口启用签名/加密时才需调节各自 `max-body-size`（默认 2MB）。

---

## 4. `ADR-0007` 可观测治理与优雅停机在多启动壳中的适配矩阵

### 4.1 三类启动壳可观测与探针逐项对比

| 治理能力 / 配置项 | `bootstrap` (单体·Servlet) | `cloud-system` (微服务·Servlet 有库) | `cloud-auth` (微服务·Servlet 无库) | `cloud-gateway` (微服务·WebFlux) |
| :--- | :--- | :--- | :--- | :--- |
| **`ateng-boot-observability` 接入** | ✅ 已独占引入 | ✅ 启动壳引入（不入业务核） | ✅ 启动壳引入（不入业务核） | ⚠️ 可引入指标/异步健康，**缺安全与管理子端口适配（`G3`）** |
| **生产双端口隔离 (`management.server.port`)** | `8081` (`127.0.0.1`) | 独立端口（本地调试错开防冲突） | 独立端口（本地调试错开防冲突） | **⚠️ `atengGatewayHyphenatedRouter` 在主端口旁路暴露 `/actuator/ateng-gateway`（`G4`）** |
| **`ActuatorEndpointSecurityFilter` + `AtengManagementContextSecurityConfiguration`** | ✅ 双端口全受保护（404 `stealth-mode`） | ✅ 双端口全受保护（404 `stealth-mode`） | ✅ 双端口全受保护（404 `stealth-mode`） | **❌ 仅限 `SERVLET`，WebFlux 完全不装配（`G3`）** |
| **K8s `liveness` 探针组** | `livenessState,ping` | `livenessState,ping` | `livenessState,ping` | `livenessState,ping`（`ObservabilityEnvironmentPostProcessor` 默认注入） |
| **K8s `readiness` 探针组** | `readinessState,dynamicDatasource,redis`（排除 `storage`） | `readinessState,dynamicDatasource,redis`（若接入 Nacos 规则/发现，可评估是否纳入） | **必须收敛为 `readinessState,redis`**（无 `DataSource`/`DynamicDatasourceGuard`，`dynamicDatasource` 不装配；若 `include` 保留不存在名将在部分 Actuator 配置下告警或需显式覆盖） | `readinessState,redis`（`RedisSafeHealthIndicator` 继承 `AbstractSafeHealthIndicator`，探针在 `atengHealthProbeExecutor` 线程池异步执行 2s 超时切断，不阻塞 Netty EventLoop，但仅当存在同步 `RedisConnectionFactory` 时装配） |
| **`ObservabilityEnvironmentPostProcessor` 副作用** | `application.yml` 已覆盖 `show-details`（prod `never`）与 `info.env=false` | 继承基线 | 继承基线 | 默认被 `ObservabilityEnvironmentPostProcessor.java:80-85` 设为 `show-details=always`、`info.env.enabled=true`，**gateway 配置文件必须显式覆写** |
| **PreStop 流量排空端点** | `/actuator/pre-stop`（`ateng-boot-web` `PreStopEndpoint` + `B26`） | `/actuator/pre-stop` + `/actuator/nacosService`（POST `action=offline`） | `/actuator/pre-stop` + `/actuator/nacosService` | **❌ 无 `PreStopEndpoint`**（属 `ateng-boot-web` Servlet），须依赖 Spring Boot `server.shutdown=graceful` + `NacosGracefulShutdownLifecycle`（`nacosService` 端点） |

> **高危安全提醒（`G4`）**：`AtengGatewayAutoConfiguration.java:546-556` 注册了普通 WebFlux `RouterFunction` 处理 `GET /actuator/ateng-gateway` 并委托给 `GatewayPanoramaEndpoint#report()`。这导致两点风险：① 它挂载在主业务路由引擎上，**不经由 Actuator `WebEndpointAutoConfiguration`，彻底绕开 `management.server.port` 物理端口隔离与 `exposure.include` 管控**；② 路径 `/actuator/ateng-gateway` 命中 `SaTokenGatewayFilter.java:66` 的硬编码白名单 `/actuator/**`，无需登录即可从公网访问（虽已脱敏不含明文密钥，但暴露路由数/动态路由配置元数据/规则计数）。

### 4.2 MVC 微服务壳优雅停机超时叠加风险实测分析

在同时引入 `ateng-boot-web`、`ateng-cloud-nacos` 与 `ateng-cloud-dubbo` 的 MVC 微服务壳（`cloud-system` / `cloud-auth`）中，存在 **3 个独立排空定时器**，且均在 `SmartLifecycle.stop()` 中**同步阻塞 `Thread.sleep`**：
1. `AtengGracefulShutdownHandler.java:164,276`：`phase = Integer.MAX_VALUE`，默认 `drain-timeout = 10s`（`application.yml:108`）；
2. `NacosGracefulShutdownLifecycle.java:61` & `NacosLifecycleStateMachine.java:82`：`phase = Integer.MAX_VALUE`，默认 `ateng.cloud.nacos.drain-timeout = 10s`（`AtengNacosProperties.java:28`）；
3. `AtengDubboEnvironmentPostProcessor.java:26,38`：默认 `dubbo.application.shutwait = 15000ms`（15s）排空在途 RPC 请求。

同 `phase` 下 Spring 生命周期逐个串行停止，总停机耗时在最坏无提前归零情况下可达 **`10s + 10s + 15s = 35s`**（再叠加 `AtengGracefulShutdownHandler` 10s 与 `NacosLifecycleStateMachine` 10s 在不同入口调用或各自独立睡眠），**逼近并超过 Kubernetes 默认 `terminationGracePeriodSeconds = 30s`** 导致容器被 `SIGKILL` 强杀。  
**Blueprint 阶段须采取统筹收口**：在微服务壳配置文件中统一收紧预算分配（例如 `ateng.cloud.nacos.drain-timeout: 5s`、`ateng.boot.web.shutdown.drain-timeout: 5s` + `quiet-period: 3s`、`ateng.cloud.dubbo.application.shut-wait: 10s`、`spring.lifecycle.timeout-per-shutdown-phase: 25s`），确保全停机链总上限 `<= 20~25s`，严格留足 K8s 缓冲裕度；在 `cloud-gateway` 仅存在 `NacosGracefulShutdownLifecycle`（10s）+ Netty `server.shutdown=graceful`（20s）。

---

## 5. Dubbo 3 / Nacos / Sentinel / Seata 及业务 SPI 拆服接缝实证

### 5.1 RPC 与微服务治理组件兼容细节

1. **Dubbo 3（`ateng-cloud-dubbo`）**：
   - **默认基线**（`AtengDubboProperties`、`AtengDubboProtocolProperties`、`AtengDubboAutoConfiguration.java:220-248`）：协议 `tri`（Triple / HTTP2，端口 `50051`）、序列化 `fastjson2`、默认超时 `5000ms`、重试 `0`（防写接口重复执行）、载荷上限 `16MB`（完全容纳 `UploadAvatarCommand` 5MB `byte[]` 头像上传）。`META-INF/security/serialize.allowlist` 已预置 `io.github.atengk.`，故 `io.github.atengk.solid.system.api.{dto,command}.*` 自动通过 Dubbo 3.3 Strict Mode 安全反序列化白名单。
   - **四维上下文透传边界**（`DubboContextPropagationFilter.java:45-184`）：自动透传 `MDC traceId`/`X-Trace-Id`、`UserContextHolder`、`TenantContextHolder`、`ignoreTenant`、`X-Traffic-*` 与 Seata `TX_XID` 并于出口清理；**不透传** `DataPermissionContextHolder` 与 Sa-Token 会话载荷。核实 `RemotePermissionService#getRouteMenusByUserId(ownerTenantId, effectiveTenantId, userId, superAdmin, tenantEnabled)` 与 `RemoteUserService`/`RemoteTenantService` 均已将全部必要维度作为**显式方法参数**传入，不隐式依赖跨线程 `DataPermissionContextHolder` 或 HTTP Session，**天然兼容 Dubbo RPC**。
   - **异常与契约对齐**（`AtengDubboExceptionFilter.java:68-156`、`DubboConsumerExceptionClusterFilter.java:33-93`、`AtengDubboExceptionProperties.java:23-29`）：
     - Provider 侧对 `BusinessException` 100% 透传错误码/消息/`traceId`，并自动剥离非白名单第三方 `cause`（`sanitizeUntrustedCause = true`）；
     - **重要配置注意点**：`translateConsumerRpcException` 默认值为 `false`（向后兼容旧测），`cloud-auth` 消费端**必须显式配置 `ateng.cloud.dubbo.exception.translate-consumer-rpc-exception: true`**，确保网络/超时/无可用 Provider 统一映射为受管 `BusinessException(503/504)` 并被 `GlobalExceptionHandler` 返回规范 JSON。
     - `DubboContractAssertFilter` 遇原生 `null` 返回值时，对引用类型（如 `AdminAuthUserDTO`、`TenantAuthDTO`）原样放行，仅对基本类型（如 `boolean isTenantAvailable` 若协议异常返回 `null`）防拆箱转译为 `BusinessException(500)`。
   - **离线测试 Profile**：`sample-cloud-dubbo/src/main/resources/application.yml:22-35` 已验证离线自洽写法——设 `dubbo.registry.address: N/A`、`dubbo.consumer.check: false`，或启用本地单机直连/同 JVM 调测；需注意 `AtengNacosProperties.NetworkProperties.failOnLoopback` 默认 `true`（`AtengNacosProperties.java:320`），若无物理网卡环境下启用 Nacos 发现，离线单测须设 `spring.cloud.nacos.{discovery,config}.enabled=false` 或 `ateng.cloud.nacos.network.fail-on-loopback=false`。
2. **Nacos（`ateng-cloud-nacos`）**：
   - `SingletonImmutabilityGuard.java:53-117` 在启动期扫描并阻断业务 Bean 标注 `@RefreshScope`——与 `ateng-solid-server` 既有 ArchUnit 第 9 条守卫及 `@ConfigurationProperties` 收口准则 **100% 一致**；
   - `NacosHealthChecker.java:52,193` 为启动期 `SmartInitializingSingleton` 诊断日志打印器，**不是** Spring Boot `HealthIndicator`（故不会干扰 `/actuator/health/readiness` 探针）；
   - `NacosServiceEndpoint.java:29` 注册 `/actuator/nacosService`（暴露态需纳入生产管理面安全收敛范围，不可无保护放行）。
3. **Sentinel（`ateng-cloud-sentinel`）**：
   - `AtengSentinelProperties.java:150` 默认 `code-mode = SENTINEL_CODE`（返回 `4201~4205`），为与网关 `GatewayGlobalExceptionHandler.java:257-288` 返回标准 HTTP 状态码（`429` / `503` / `403`）对齐，微服务壳必须配置：
     - `ateng.cloud.sentinel.block-handler.code-mode: HTTP_STATUS`
     - `ateng.cloud.sentinel.block-advice.code-mode: HTTP_STATUS`
   - `trace-business-exception` 默认 `false`（不把正常业务异常计入熔断降级比例），开箱安全；`AtengSentinelEnvironmentPostProcessor.java:46` 自动映射 `sentinelPanorama ➔ sentinel-panorama`。

### 5.2 `ateng-solid-system` 3 个运行时 SPI 与 `@OperateLog` 拆服接缝实证

| SPI 实现 / 事件端口 | 物理所在模块 | 当前依赖分析 | Cloud 态拆服可行性与桥接结论 |
| :--- | :--- | :--- | :--- |
| **`SolidUserRolePermissionLoader`**<br>（`system/.../security/SolidUserRolePermissionLoader.java:20-126`） | `ateng-solid-system` | **仅依赖 `RemotePermissionService`**（`system-api`）+ `TenantContextHolder`；只放行空或 `admin` 体系 | 无任何 `system` 内部Mapper/Entity 依赖！在 `Spec 5` 中可下移/提取至跨端公共授权包或由 `cloud-auth` 启动壳注册同构实现消费 `@DubboReference RemotePermissionService` |
| **`TenantHeaderSwitchValidatorImpl`**<br>（`system/.../security/TenantHeaderSwitchValidatorImpl.java:21-51`） | `ateng-solid-system` | **仅依赖 `RemoteTenantService`**（`system-api`）+ `SolidTenantProperties`（`common`） | 无任何 `system` 内部依赖！拆服时 `cloud-auth` 亦挂载 `AtengSaTokenInterceptor` 接收网关转发来的切换后 `X-Tenant-Id`，因此 `cloud-auth` 须同样装配该校验器消费 `@DubboReference RemoteTenantService` |
| **`SolidOperateLogStorageProvider`**<br>（`system/.../audit/SolidOperateLogStorageProvider.java:29-130`） | `ateng-solid-system` | **强依赖 `SysOperLogMapper` 与 `SysUserMapper`** | **无法直接复用至 `cloud-auth`！**经全仓扫描，**`ateng-solid-auth` 明确包含 4 处 `@OperateLog`**：<br>1) `OnlineSessionController.java:52-60` (`kickout`)<br>2) `ProfileController.java:63-65` (`updateProfile`)<br>3) `ProfileController.java:78-80` (`uploadAvatar`)<br>4) `ProfileController.java:109-111` (`updatePassword`)<br>单体期依靠同进程 `SolidOperateLogStorageProvider` 落库；拆服后若不处理，`auth` 默认退化回 `DefaultOperateLogStorageProvider` 仅打印 SLF4J 日志而丢失 `sys_oper_log` 落库。必须在 `system-api` 增补远程操作日志契约（如 `OperateAuditCommand` + `RemoteAuditLogService#recordOperateLog`）或走 MQ/事件通道由 `cloud-auth` 投递给 `system` |
| **`LoginAuditEvent` & `DomainEventPublisher`**<br>（`common/.../event/SpringDomainEventPublisher.java:18-36`） | `ateng-solid-common`（发布在 `auth`；消费在 `system`） | 当前实现 `SpringDomainEventPublisher` 仅分发 JVM 进程内 `ApplicationEvent` | 拆服后 `AuthAuditSupport` 在 `cloud-auth` 发布登录成功/失败/登出事件，处于另一进程的 `LoginAuditEventListener`（`system`）**收不到 Spring 本地事件**！须在 `cloud-auth` 启动壳通过 `@Primary` 或条件 Bean 替换 `DomainEventPublisher` 为跨进程桥接实现（异步 Dubbo RPC 调用 `RemoteAuditLogService#recordLoginAudit` 或消息队列） |

---

## 6. 底座候选缺口清单与台账/文档纠偏项

> **遵循 [`foundation-first-gate.md`](../../agents/foundation-first-gate.md) 进度说明（2026-11-29 闭环更新）**：本节 `G1 ~ G4` 经用户授权后，4 项上游通用增强均已完成 `dev` 提交推送、CI 验收与关单，本地亦已安装 `ateng-boot:1.2.1-SNAPSHOT` 与对齐后的 `ateng-cloud:1.1.1-SNAPSHOT`；仅余发版时统一锁版合入 `main`。

### 6.1 底座缺口清单（`G1 ~ G4` · 上游 `dev` 均已关单闭环）

| 编号 | 优先级 | 归属仓库与模块 | 上游 Issue、提交与状态 | 落地通用改造摘要 |
| :---: | :---: | :--- | :--- | :--- |
| **`G1`** | **P0** | `atengk/ateng-cloud`<br/>`ateng-cloud-gateway` | [`#209`](https://github.com/atengk/ateng-cloud/issues/209)（清单 `C9`）<br/>提交 `500c123` · 🟢 已关单 | 新增 `AtengGatewaySaTokenRedisAutoConfiguration` 与 `GatewaySaTokenRedisDao` / `ReactiveGatewaySaTokenRedisDao`，按 `自定义 > StringRedisTemplate > ReactiveStringRedisTemplate` 装配零自定义前缀纯净 JSON `SaTokenDao`（附 `sa-token-redis-dao-enabled`、`sa-token-redis-timeout` 开关） |
| **`G2`** | **P0** | `atengk/ateng-boot`<br/>`ateng-boot-satoken` | [`#1188`](https://github.com/atengk/ateng-boot/issues/1188)（清单 `B27`）<br/>提交 `34c72c5a` · 🟢 已关单 | 在 `SaTokenProperties.SameTokenProperties` 新增 `globalCheck`（默认 `false`）与 `excludes`；抽出 `SameTokenCheckSupport` 并新增高优先级 `SameTokenGlobalFilter`（拦截 `..`/`;`/`\`/`%2e`/`%2f`/`%5c` 绕过，兼容 `Same-Token`/`SAME_TOKEN` 别名头，失败返回统一 HTTP 200 + `Result(403)`） |
| **`G3`** | **P1** | `atengk/ateng-boot`<br/>`ateng-boot-observability` | [`#1189`](https://github.com/atengk/ateng-boot/issues/1189)（清单 `B28`）<br/>提交 `1ba45356` · 🟢 已关单 | 抽出容器无关 `ActuatorSecurityEvaluator` 评估核，新增 `REACTIVE` 自动装配 `ReactiveActuatorEndpointSecurityFilter`（`WebFilter`），借助 WebFlux `WebHttpHandlerBuilder` 原生继承父 `WebFilter` 实现单/双 Netty 管理端口对称防护且零重复拦截 |
| **`G4`** | **P1 (安全)** | `atengk/ateng-cloud`<br/>`ateng-cloud-gateway` | [`#210`](https://github.com/atengk/ateng-cloud/issues/210)（清单 `C10`）<br/>提交 `500c123` · 🟢 已关单 | 移除 `AtengGatewayAutoConfiguration` 中主业务端口旁路路由 `atengGatewayHyphenatedRouter`，收敛至 `AtengGatewayActuatorAutoConfiguration`，提供 `ateng.cloud.gateway.endpoint.enabled` 与可选原生 `PathMapper` 映射开关 `hyphenated-path`（默认 `false`） |

### 6.2 台账纠偏与 `Spec 5` Blueprint 前置状态更新

1. **增强台账（[`foundation-enhancements-checklist.md`](../foundation-enhancements-checklist.md)）同步实况**：
   - `C7`（[`atengk/ateng-cloud#207`](https://github.com/atengk/ateng-cloud/issues/207)，`97232a6`）、`C8`（[`atengk/ateng-cloud#208`](https://github.com/atengk/ateng-cloud/issues/208)，`d44b578`）、`C9`（[`atengk/ateng-cloud#209`](https://github.com/atengk/ateng-cloud/issues/209)，`500c123`）与 `C10`（[`atengk/ateng-cloud#210`](https://github.com/atengk/ateng-cloud/issues/210)，`500c123`）均已在上游 `dev` 闭环关单并纳入本地 `1.1.1-SNAPSHOT`（对齐 `ateng-boot:1.2.1-SNAPSHOT` 本地 481 项全绿；远端 `ateng-cloud` `dev` `Java CI` Run `46205098115` 仅既有 `#207`/`#208` 依赖未发布 `ateng-boot:1.2.1` 编译暂红，`#209`/`#210` 零报错）；
   - `B27`（[`atengk/ateng-boot#1188`](https://github.com/atengk/ateng-boot/issues/1188)，`34c72c5a`）与 `B28`（[`atengk/ateng-boot#1189`](https://github.com/atengk/ateng-boot/issues/1189)，`1ba45356`）已通过 `ateng-boot` `dev` `Java CI` Run `46205060781` Java 17/21 全绿门禁并关闭；
   - 本地 Maven 仓现已就绪 `ateng-boot:1.2.1-SNAPSHOT` 与对齐后的 `ateng-cloud:1.1.1-SNAPSHOT`（均经隔离临时副本安装，未篡改底座 `pom.xml` 版本号）；`ateng-solid-server` 离线回归全绿，可直接推进 `Spec 5` Blueprint 与正式锁版合入。
2. **`Spec 5` Blueprint 前置 `grilling` 需与用户拍板的 4 个核心架构决策**：
   - **底座推进策略**：是否立即向 `atengk/ateng-cloud` / `atengk/ateng-boot` 提 `G1 ~ G4` 通用 Issue，并在获批后协同修改底座、于本地安装 `1.2.1-SNAPSHOT` + `1.1.1-SNAPSHOT` 作为 `Spec 5` 联调基线；
   - **微服务数据库策略**：`cloud-system`（及未来扩展域）采用**逻辑共享库 + 独立 `spring.flyway.table`** 还是**物理分库**；
   - **跨服事件与 `@OperateLog` 异步通道**：`cloud-auth` ➔ `system` 的登录审计与 4 处 `@OperateLog` 归集在 `Spec 5` 首期采用 **Dubbo 异步 RPC（零新增中间件，继续保持“MySQL + Redis + Nacos”极简依赖）**还是引入 MQ；
   - **多壳工程化与停机收敛**：`scripts/server.sh` / `scripts/solid.sh` 与 GitHub Workflows 多壳构建/启停参数设计，以及 MVC 壳停机预算拆分与网关可观测收敛策略。
