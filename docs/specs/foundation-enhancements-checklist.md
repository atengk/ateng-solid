# 底层基础设施待增强清单 (Foundation Enhancements Checklist)

本文档基于对同级目录 `ateng-boot`、`ateng-cloud`、`ateng-ui` 源码、Git 提交记录及 GitHub Issues 状态核查整理，受 [底层零补丁与跨仓联调规范](../agents/foundation-first-gate.md) 约束：**上层严禁编写临时降级/绕过补丁；经本地 `-SNAPSHOT` / `yalc` 调通且底座改动已提交至底座 `dev` 后，上层可在 `dev` 正常提交并关闭对应业务/缺陷 Issue，合入 `main` 与发版前须待底座发布递进正式版并锁回正式版本号**。

> **最新修订（2026-12-20 · 第二阶段三大底座正式发版上线 & 上层正式锁版收口）**：
> `ateng-boot v1.2.2`、`ateng-cloud v1.2.0`（实际发布版为 `1.2.0`，对齐 `ateng-boot:1.2.2`）与 `ateng-ui v1.2.0`（全部 11 个 `@atengk/*@1.2.0` npm 包）均已正式发布至 Maven Central / npmjs，且三大底座仓库当前均无 Open Issue。上层 [`ateng-solid-server`](../../ateng-solid-server/pom.xml) 已正式锁定 `<ateng-boot.version>1.2.2</ateng-boot.version>` 与 `<ateng-cloud.version>1.2.0</ateng-cloud.version>`，[`ateng-solid-admin-web`](../../ateng-solid-admin-web/package.json) 已正式锁定全部 11 个 `@atengk/*@^1.2.0` 并清理本地 `.yalc` / `yalc.lock` 与 `overrides` 联调依赖。本清单第二阶段全部增量增强项（`B35~B86`、`C13~C25`、`U23~U48` 共 94 项）已正式锁版闭环，待推送消红远端 `dev` CI 后按需合入 `main`。
>
> <details>
> <summary>历史阶段推进记录（2026-11-23 ~ 2026-12-02 底座迭代与第一阶段正式锁版归档）</summary>
>
> - **第一阶段正式锁版收口（2026-12-02）**：`ateng-boot v1.2.1`（`8143c724`）、`ateng-ui v1.1.1`（`699d219`）与 `ateng-cloud v1.1.1`（`d8d98c5`）正式发布，上层完成 `B14~B34`、`C7~C12`、`U5~U22` 正式锁版；
>
> - **首轮基础底座锁版（`Spec 0` ✅ 解封）**：`ateng-boot:1.2.0`、`ateng-cloud:1.1.0`、`ateng-ui:1.1.0`（`@atengk/{core,vue,element-plus}`）已完成双轴验收并锁版；
> - **一阶段增量增强（`B14~B18` & `U5~U12`）**：`ateng-boot` `#1171`~`#1175` 与 `ateng-ui` `#369`~`#376` 于上游 `dev` 修复并通过本地 `1.2.1-SNAPSHOT` / `yalc` 联调验收；
> - **全功能走查后继增强（`B20~B21` & `U13~U18`）**：`ateng-boot` `#1177`~`#1178` 与 `ateng-ui` `#377`~`#388` 闭环并完成联调；
> - **API 传输层安全与分页边界（`B22~B23`、`C7~C8`、`U19`）**：`ateng-boot` `#1179`/`#1181`/`#1182`/`#1180`、`ateng-cloud` `#207`~`#208`、`ateng-ui` `#389` 闭环验证（传输加密默认关闭 Opt-in）；
> - **E2E 复核与体验对齐（`U20~U22`）**：`ateng-ui` `#390`~`#392` 闭环并完成 `admin-web` 全站 `'fill'` 容器链升级；
> - **可观测、微服务防线与最终收敛（`B24~B34` & `C9~C12`）**：`ateng-boot` `#1185`~`#1196` 与 `ateng-cloud` `#209`~`#212` 全部闭环并完成 `Spec 5` 三壳全链路验证。
>
> </details>

---

## 0. 阻塞与就绪矩阵总览 (Spec 0 ~ Spec 5)

| 上层阶段 | 依赖底座项 | 当前状态 | 规划期/本地联调可推进工作 | 正式提交合入解锁条件 |
| :--- | :--- | :---: | :--- | :--- |
| **第一阶段 PRD & HTML 原型** | 已完成 `#2`/`#3` 调研 | 🟢 **已完结待签收** | 按 `atengk/ateng-solid#1` 路线图已完成全套 PRD、总装原型与跨仓 1:1 终审 | 已完结 |
| **Spec 1**（公共原语/事件/骨架/令牌） | `ateng-boot-core:1.2.1`（含 **B9** `#1163`、**B16** `#1173`）；`ateng-ui:1.1.1`（**U9** `#373`、**U10** `#374`） | 🟢 **已正式锁版** / ⏳ **待合 `main` 发 `v1.0.0`** | 公共原语、`system-api` 契约、双模配置（`DENY_ALL`）、17 表 DDL/种子（含 `V1.0.2`）、ArchUnit 硬守卫与前端无 `theme-pro` 令牌/三单例/Vitest 基线 | 底座 `v1.2.1` / `v1.1.1` 已发布并完成上层正式锁版，待合入 `main` 发版 `v1.0.0` 后关闭 `#37` |
| **Spec 2**（认证会话/动态路由/方案 A 壳） | **B1** (`#1076`)、**B2** (`#1077`)、**B4** (`#1079`)、**B5** (`flyway`/`#1094`)、**B9** (`#1163`)、**B10** (`#1164`)、**B12** (`#1166`)、**U0** (`#362~#364`)、**U1** (`#365`)、**U5** (`#369`)、**U12** (`#376`) | 🟢 **已正式锁版** / ⏳ **待合 `main` 发 `v1.0.0`** | 认证中心、验证码、防爆破 `101004`、不透明句柄、超管引导器、租户运行时拦截、动态路由与方案 A `AdminLayout` | 底座 `v1.2.1` / `v1.1.1` 已发布并完成上层正式锁版，待合入 `main` 发版 `v1.0.0` 后关闭 `#37` |
| **Spec 3**（RBAC/数据权限/可开关多租户/导入） | **B2** (`#1077`)、**B3** (`#1078`)、**B7** (`#1093`)、**B8** (`#1134`)、**B9** (`#1163`)、**B10** (`#1164`)、**B13** (`#1167`)、**B14** (`#1171`)、**B16** (`#1173`)、**B17** (`#1174`)、**U0** (`#362~#364`)、**U6~U8** (`#370~#372`)、**U11** (`#375`) | 🟢 **已正式锁版** / ⏳ **待合 `main` 发 `v1.0.0`** | 5 级 `@DataScope`、组织与 RBAC、可开关多租户与套餐裁剪、500 行三段式 Fesod 并发导入与批注回写 | 底座 `v1.2.1` / `v1.1.1` 已发布并完成上层正式锁版，待合入 `main` 发版 `v1.0.0` 后关闭 `#37` |
| **Spec 4**（枚举/字典/参数/头像/审计/观测） | **B5** (`#1094`)、**B8** (`#1134`)、**B9** (`#1163`)、**B11** (`#1165`)、**B15** (`#1172`)、**B18~B26**、**U0** (`#362`)、**U4** (`#367`)、**U11~U22** | 🟢 **已正式锁版** / ⏳ **待合 `main` 发 `v1.0.0`** | 7 项静态枚举接管、字典/参数多租户缓存、操作/登录只读审计、S3/RustFS（含 `local` `#1172` 回退）预签名 `inline` 头像直链、独立管理面端口与 `TwoLevel` 自适应降级 | 底座 `v1.2.1` / `v1.1.1` 已发布并完成上层正式锁版，待合入 `main` 发版 `v1.0.0` 后关闭 `#37` |
| **Spec 5**（`ateng-cloud` 双态并存挂壳） | **B6** (`#1080`)、**B27~B28** (`#1188~#1189`)、**C1~C12** (`#198~#212`) | 🟢 **已正式锁版** / ⏳ **待合 `main` 发 `v1.0.0`** | 5 模块共享核（含 `ateng-solid-security` 零持久层安全薄模块）+ `cloud-{gateway,auth,system}` 三壳、双层 ArchUnit、`scripts/cloud.sh`、`deploy/nacos/` 与本地 8 场景全链路实测（`#79`/`#80`~`#86` 完结） | 底座 `v1.2.1` / `v1.1.1` 已发布并完成上层正式锁版，待合入 `main` 发版 `v1.0.0` 后关闭 `#37` |
| **第二阶段 Wave 1**（可插拔基建 + `ext-file` / `ext-notice` / `ext-openapi`） | **B35** (`#1198`)、**B36** (`#1199`)、**B37** (`#1201`)、**B40** (`#1200`)、**B41** (`#1202`)、**B42** (`#1203`)、**B43** (`#1204`)、**B44** (`#1205`)、**C13** (`#214`) | 🟢 **已正式锁版** | 上述 `ateng-boot` / `ateng-cloud` 议题均已随正式版发布并关闭 | `ateng-boot v1.2.2` / `ateng-cloud v1.2.0` 已发布并完成上层正式锁版 |
| **第二阶段 Wave 2**（`ext-auth-otp` / `ext-job-local` / `ext-auth-social`；`ext-job-snail` 与 `ext-job-xxl` 已裁出） | **B38** (`#1206`)、**B39** (`#1207`)、**B45** (`#1208`)、**B46** (`#1209`)、**B47** (`#1210`)、**B48** (`#1211`)、**B49** (`#1216`)、**B50** (`#1217`) | 🟢 **已正式锁版** | Wave 2 架构蓝图已定稿（[`#159`](https://github.com/atengk/ateng-solid/issues/159)），`Spec 7C` 详规与 `ADR-0015` 已定稿；`B38~B50` 均已随 `ateng-boot v1.2.2` 正式发布并关单 | `ateng-boot v1.2.2` 已发布并完成上层正式锁版 |
| **第二阶段 Wave 3 (P0)**（`ext-auth-mfa` / `ext-open-platform` / `ext-screen` / `ext-message`） | **B51~B61** (`#1218`~`#1232`)、**C14~C18** (`#215`~`#219`)、**U24~U29** (`#395`~`#400`) | 🟢 **已正式锁版** | [Wave 3 (P0) 架构总蓝图](./phase2-wave3-p0-extensions-blueprint.md) 已定稿（[`#198`](https://github.com/atengk/ateng-solid/issues/198)）；22 项通用议题均已随三底座正式版发布并关单 | `ateng-boot v1.2.2` / `ateng-cloud v1.2.0` / `ateng-ui v1.2.0` 已发布并完成上层正式锁版 |
| **第二阶段 Wave 3 (P1)**（`ext-task-center` / `ext-workflow` / `ext-audit-diff` / `ext-sso-server`） | **B62~B72**（`#1233`~`#1241`、`#1254`、`#1255`）、**C19~C21** (`#220`~`#222`)、**U31~U36** (`#402`~`#407`) | 🟢 **已正式锁版** | [Wave 3 (P1) 架构总蓝图](./phase2-wave3-p1-extensions-blueprint.md) 已定稿（[`#237`](https://github.com/atengk/ateng-solid/issues/237)）；20 项通用议题（含 `#1255`）均已随三底座正式版发布并关单 | `ateng-boot v1.2.2` / `ateng-cloud v1.2.0` / `ateng-ui v1.2.0` 已发布并完成上层正式锁版 |
| **第二阶段 Wave 3 (P2)**（`ext-ai` / `ext-document` / `ext-i18n` / `ext-pay`） | **B73~B86**（`#1257`~`#1279`）、**C22~C25** (`#223`~`#226`)、**U38~U45** (`#409`~`#416`) | 🟢 **已正式锁版** | [Wave 3 (P2) 架构总蓝图](./phase2-wave3-p2-extensions-blueprint.md) 已定稿（[`#279`](https://github.com/atengk/ateng-solid/issues/279)）；三底座通用改造（含 `#417~#419`）均已随正式版发布并关单 | `ateng-boot v1.2.2` / `ateng-cloud v1.2.0` / `ateng-ui v1.2.0` 已发布并完成上层正式锁版 |
| **第三阶段（移动端小程序 `ateng-solid-mp` + `ext-member` / `ext-mall`）** | **B90** (`#1285`)、**B91** (`#1286`)、**C26** (`#227`)（`ateng-ui` 零改造） | 🟢 **本地 `-SNAPSHOT` 验真就绪 · `Spec 11A~11D` 已交付** | [第三阶段小程序与 C 端扩展架构蓝图](./phase3-mobile-mini-program-blueprint.md) 与 [`ADR-0013`](../adr/0013-mobile-mini-program-and-c-end-extension-architecture.md) 已全期工程收口；双底座均已于隔离副本无痕安装本地 `1.2.3-SNAPSHOT` / `1.2.1-SNAPSHOT` | `ateng-boot` / `ateng-cloud` 递进正式发布并完成上层正式锁版 |
| **第四阶段（跨平台原生 App `ateng-solid-app` + 最小后端增量）** | **B92** (`#1291`)、**B93** (`#1292`)、**B94** (`#1293`，核心加固联动)、**B95** (`#1294`，Apple JWT `longToString` 隔离)、**B96** (`#1295`，异步语种快照物化防已回收 Request)（`ateng-cloud` / `ateng-ui` 零架构缺口） | 🟢 **本地 `-SNAPSHOT` 验真就绪 · `Spec 12A~12D` 已交付** | [第四阶段原生 App 架构总蓝图](./phase4-app-blueprint.md) 与 [`ADR-0014`](../adr/0014-cross-platform-native-app-architecture.md) 已全期工程收口；`B92`~`B96` 与核心加固已刷新本地 `ateng-boot:1.2.3-SNAPSHOT`（`b5e5224c`）与 `ateng-cloud:1.2.1-SNAPSHOT`（`777084a`） | 合入 `main` 前待 `ateng-boot` / `ateng-cloud` / `ateng-ui` 递进正式发布并锁版 |
| **第五阶段（跨平台桌面端 `ateng-solid-desktop` + 多模块协同增强）** | **B97** (`#1296`)、**B98** (`#1297`)、**C27** (`#228`)（`ateng-ui` 零改造） | 🟢 **本地 `-SNAPSHOT` 验真就绪 · 待启 `Spec 13A ~ 13E`** | [第五阶段桌面端架构总蓝图](./phase5-desktop-blueprint.md)、[`ADR-0015`](../adr/0015-cross-platform-desktop-and-companion-architecture.md) 与[高保真原型](../prototypes/phase5-desktop/README.md)已审定定稿；`B97`/`B98`（`ateng-boot` `dev` @ `588a016c`）与 `C27`（`ateng-cloud` `dev` @ `d185224`）均已闭环并无痕刷新本地 `1.2.3-SNAPSHOT` / `1.2.1-SNAPSHOT` 经 `javap` 验真就绪 | `Spec 13A~13E` 闭环及合入 `main` 前完成 `ateng-boot` / `ateng-cloud` 递进正式发布并锁版 |

---

## 1. `ateng-boot`（`1.2.2` 正式锁版）

### [B1] 高优先级：Sa-Token 注解鉴权与多账号路由 (`loginType`) 自动联动

- **改造内容**：在 `ateng-boot-satoken` 增加开关/动态 `StpLogic` 路由解析（`@SaCheckPermission` / `@SaCheckRole` 等未显式指定 `type` 时，按命中路由 `login-type-routes` 或 `primary-login-type` 自动路由到对应 `StpLogic`）。
- **准入纪律**：**严禁在上层 Controller 重复手写 `type = "admin"` 绕过**。
- **核实状态**：- [x] `ateng-boot` `v1.2.0` 已发布并关闭 Issue（[`atengk/ateng-boot#1076`](https://github.com/atengk/ateng-boot/issues/1076)，提交 `e1182df3`） ➔ **Maven Central `1.2.0` 已锁版**

---

### [B2] 高优先级：超管角色可配置化收敛与 `@DataScope` 上下文自动桥接

- **改造内容**：
  1. `SaTokenProperties` 增加可配置超管角色集合 `superAdminRoles`（允许上层收敛覆盖为 `["super_admin"]`）及通配符开关；
  2. `AtengSaTokenInterceptor` 通过弱依赖桥接自动同步并清理 `DataPermissionContextHolder`。
- **准入纪律**：**严禁在上层自写后置拦截器补丁同步 `DataPermissionContextHolder`**。
- **核实状态**：- [x] `ateng-boot` `v1.2.0` 已发布并关闭 Issue（[`atengk/ateng-boot#1077`](https://github.com/atengk/ateng-boot/issues/1077)，提交 `e1182df3`） ➔ **Maven Central `1.2.0` 已锁版**

---

### [B3] 中优先级：未登录租户请求头解析与超管受控切租户 SPI 钩子

- **改造内容**：提供未登录请求头 `X-Tenant-Id` 解析策略与 `TenantHeaderSwitchValidator` SPI 钩子，支撑平台超管受控切换租户视角。
- **准入纪律**：**严禁在上层注册低优先级拦截器绕过覆盖**。
- **核实状态**：- [x] `ateng-boot` `v1.2.0` 已发布并关闭 Issue（[`atengk/ateng-boot#1078`](https://github.com/atengk/ateng-boot/issues/1078)，提交 `e1182df3`） ➔ **Maven Central `1.2.0` 已锁版**

---

### [B4] 中优先级：`LoginFailureLockService` 多租户与多账号作用域隔离键

- **改造内容**：新增带 `(tenantId, loginType, account, clientIp)` 的防碰撞定界重载方法，消除跨租户同名账号误锁。
- **准入纪律**：**严禁在上层手动拼串降级调用**。
- **核实状态**：- [x] `ateng-boot` `v1.2.0` 已发布并关闭 Issue（[`atengk/ateng-boot#1079`](https://github.com/atengk/ateng-boot/issues/1079)，提交 `298aaa95`） ➔ **Maven Central `1.2.0` 已锁版**

---

### [B5] `ateng-boot-web` 枚举端点自主接管开关、`ateng-boot-flyway` 与已就绪能力

- **枚举字典自主接管（`#1094`）**：`ateng-boot-web` 已内置 `ateng.boot.web.enum.endpoint-enabled`（默认 `true`，提交 `9a013643`）；`ateng-solid` 已配置 **`endpoint-enabled: false`**，仅注入 `EnumDictionaryRegistry` 并由 `ateng-solid-system` 自建 `SysEnumController` 挂载 `/admin/system/enums` 实施 `@SaCheckLogin` 及后续权限/租户管控；
- **`ateng-boot-flyway`**：已在 `ateng-boot:1.2.0` 发布（含高危 DDL 预检守卫、生产 `clean` 物理熔断、与 MyBatis-Plus 初始化顺序屏障及 H2 兼容），`ateng-solid-bootstrap/pom.xml` 已取消注释并启用；
- **`OperateLogModel` & `PasswordUtil` & `BeanUtil`**：`1.2.0` 已就绪。
- **核实状态**：- [x] `#1094`（[`atengk/ateng-boot#1094`](https://github.com/atengk/ateng-boot/issues/1094)）与 `ateng-boot-flyway` 已随 `v1.2.0` 发布 ➔ **Maven Central `1.2.0` 已锁版**

---

### [B6] 中优先级（阻塞 Spec 5）：`BusinessException` 支持可选 `traceId` 字段

- **改造内容**：`BusinessException` 新增可选 `traceId` 字段与 `withTraceId` 链式绑定，`Result.getOrThrow` 与 `GlobalExceptionHandler` 自动透传回填。
- **核实状态**：- [x] `ateng-boot` `v1.2.0` 已发布并关闭 Issue（[`atengk/ateng-boot#1080`](https://github.com/atengk/ateng-boot/issues/1080)，提交 `0df1c682`） ➔ **Maven Central `1.2.0` 已锁版**

---

### [B7] 高优先级（阻塞多租户模式运行）：`CachedStpInterface` 与 `PermissionCacheService` 可选租户维度隔离

- **改造内容**：`SaTokenProperties.PermissionCacheProperties` 新增 `tenantScoped` 开关，在缓存键、定向失效与集群同步广播中隔离租户维度角色权限缓存。
- **核实状态**：- [x] `ateng-boot` `v1.2.0` 已发布并关闭 Issue（[`atengk/ateng-boot#1093`](https://github.com/atengk/ateng-boot/issues/1093)，提交 `298aaa95`） ➔ **Maven Central `1.2.0` 已锁版**

---

### [B8] 高优先级（已验收解封）：`ateng-boot-mybatis-plus` 实体阶梯与正交能力接口净切重构

- **现状与源码锚点**：
  - 当前 `ateng-boot-mybatis-plus/.../entity/` 中 `BaseTimeEntity` 死锁继承 `BaseIdEntity`（`Long`），自定义主键 `BaseGenericEntity<ID>` 无法复用审计与软删；
  - `BaseFullEntity`（`Integer deleted 0/1` + `version`）与 `BaseDeleteIdEntity`（`Long deleted` `delval="id"` + `version`）双轨冗余、命名晦涩且将 `@Version` 乐观锁强绑于软删；
  - `TenantEntity` 写死 `String getTenantId()`，与 `tenant_id BIGINT`（`Long tenantId`）不兼容导致 `BatchUtil.autoHeal` 失效；`BatchUtil` 默认填 `version=1` 与 DDL `DEFAULT 0` 不一致。
- **目标通用改造（净切移除旧 `BaseDeleteIdEntity`、`TenantEntity` 与 `Integer deleted` 双轨模型）**：
  1. 提取 5 个正交能力接口：`Identifiable<ID>`、`TenantAware<T>`（兼容 `Long` 与 `String`）、`Auditable`、`Versioned`、`LogicDeletable<T>`；
  2. 落地泛型与雪花双阶梯：泛型链 `BaseGenericEntity<ID>` ➔ `BaseGenericTimeEntity<ID>` ➔ `BaseGenericAuditEntity<ID>` ➔ `BaseGenericLogicEntity<ID>`；雪花链 `BaseIdEntity` ➔ `BaseTimeEntity` ➔ `BaseEntity` ➔ `BaseLogicEntity`（统一 `Long deleted` `delval="id"`，**无锁**）➔ `BaseFullEntity`（追加 `@Version Integer version` 默认 `0`）；
  3. `DefaultMetaObjectHandler` 与 `BatchUtil` 全量面向正交接口自愈并统一 `version` 初始默认值为 `0`。
- **准入纪律**：**严禁在 `ateng-solid` 中基于旧 `BaseDeleteIdEntity` 或自写基类绕过提前编写持久层实体**；等待本单随 `ateng-boot` 下一递进正式版发布后，上层直接继承 `BaseLogicEntity` / `BaseFullEntity` 与 `TenantAware<Long>`。
- **核实状态**：- [x] `ateng-boot` `v1.2.0` 已发布并关闭 Issue（[`atengk/ateng-boot#1134`](https://github.com/atengk/ateng-boot/issues/1134)，提交 `90e67668`） ➔ **Maven Central `1.2.0` 已锁版**

---

### [B9] 高优先级（已验收解封）：`PageResult` 与 `Result` 数值字段保留 JSON 数字序列化

- **现状与源码锚点**：
  - `JacksonCustomizer`（`ateng-boot-web`）在默认 `WebProperties#longToString = true` 时同时将 `Long.class` 与基本类型 `Long.TYPE` 全局序列化为 JSON String；
  - `PageResult<T>`（`ateng-boot-core`）的 `total`/`size`/`current`/`pages` 与 `Result<T>` 的 `timestamp` 均为 `long` 且未声明数字序列化保护，导致返回 `"total": "25"`，触发 `ateng-ui` `@atengk/vue` `usePagination` 严格数字校验（`typeof res?.total === 'number'`）回退失真。
- **目标通用改造**：在 `PageResult` 计数/页码字段及 `Result.timestamp` 上显式强制按 JSON `number` 序列化（新增 `NumericLongSerializer` 与 `ContextualLongToStringSerializer`），保留普通业务实体的雪花 `Long`/`long` 防精度丢失转字符串行为，`ateng-ui` `usePagination` 维持强类型 `number` 契约不动。
- **准入纪律**：**严禁在上层自定义 Jackson 切面/Mixin 补丁或在前端强转字符串兜底绕过**。
- **核实状态**：- [x] 已随 `ateng-boot` `v1.2.0` 正式发布（提交 `763ab86f`，[`atengk/ateng-boot#1163`](https://github.com/atengk/ateng-boot/issues/1163)）并通过双轴验收

---

### [B10] 高优先级（已验收解封）：`CachedStpInterface` / `PermissionCacheService` 复合 `loginId` 对齐与切租户回源保护

- **现状与源码锚点**：
  - `LoginHelper#buildCompositeLoginId` 写入 Sa-Token 的 `loginId` 为 `<tenantId>_<userId>`（分隔符 `_`）；但 `CachedStpInterface` 直接将 `String.valueOf(loginId)` 原样当作 `userId` 生成缓存键并回调 `UserRolePermissionLoader#loadRolesByUserId` / `loadDirectPermissionsByUserId`，而 `PermissionCacheService#clearUserCache` 使用裸 `userId` 生成失效键，导致 DB Loader 收到带前缀 ID 且角色变更清缓存失效；
  - `AtengSaTokenAutoConfiguration` 设置 `saInterceptor.isAnnotation(false)`、`AtengSaTokenInterceptor#preHandle` 在 AOP 前已将 `TenantContextHolder` 切为目标工作租户；缓存未命中触发 Controller `@SaCheckPermission` DB 回源时，会以工作租户过滤归属用户角色表导致串租户。
- **目标通用改造**：新增 `ParsedLoginId` / `LoginHelper#parseCompositeLoginId`；`CachedStpInterface` 剥离出纯 `userId` 与归属 `tenantId` 传给三参加载器并在回源期间通过 `TenantContextHolder.runWithTenant` 锁定主体租户；`PermissionCacheService` 与集群广播同步支持租户维隔离清理。
- **准入纪律**：**严禁在上层重写自定义 `StpInterface` 绕过底座 `CachedStpInterface`**。
- **核实状态**：- [x] 已随 `ateng-boot` `v1.2.0` 正式发布（提交 `bad776a4`，[`atengk/ateng-boot#1164`](https://github.com/atengk/ateng-boot/issues/1164)）并通过双轴验收

---

### [B11] 中优先级（已验收解封）：`OperateLogAspect` 异步前采集 `User-Agent` 及通用轻量 UA 解析工具

- **现状与源码锚点**：`OperateLogAspect` 组装 `OperateLogModel` 后即提交线程池异步回调 `OperateLogStorageProvider#store`，同步阶段未读取 HTTP `User-Agent` 请求头，异步阶段无法再访问 `HttpServletRequest`；全 `ateng-boot` 亦缺零重型外部依赖的通用 UA 解析工具。
- **目标通用改造**：`ateng-boot-core` 新增纯 JDK 零依赖 `UserAgentUtil` / `UserAgentInfo` 并在 `OperateLogModel` 扩展 `userAgent`/`browser`/`os` 字段；`OperateLogAspect` 同步阶段限长采集并解析填充，供操作审计与登录日志直接复用。
- **准入纪律**：**严禁在上层新增额外的 Servlet Filter/AOP 补丁或在业务工程引入第三方 UA 重包**。
- **核实状态**：- [x] 已随 `ateng-boot` `v1.2.0` 正式发布（提交 `763ab86f`，[`atengk/ateng-boot#1165`](https://github.com/atengk/ateng-boot/issues/1165)）并通过双轴验收

---

### [B12] 中优先级（已验收解封）：`LoginHelper` 在线会话条件分页（租户/IP/扫描上限）及归属租户安全强退辅助

- **现状与源码锚点**：`LoginHelper#searchOnlineUserPage(String loginType, String keyword, int page, int size)` 仅支持单个 `keyword` 模糊匹配且硬编码 `MAX_KEYWORD_SCAN_LIMIT = 500`，缺乏按 `tenantId` 与 `loginIp` 条件过滤，且缺乏强退目标 `tokenValue` 归属租户校验辅助方法。
- **目标通用改造**：保留旧签名兼容，新增 `OnlineUserQuery`、`SaTokenProperties.OnlineSessionProperties`（默认扫描上限 `2000`）、精确 IP/CIDR 网段分页筛选及防越权强退注销辅助方法。
- **准入纪律**：**严禁在上层绕过 `LoginHelper` 直接遍历 Sa-Token 底层 Session Key**。
- **核实状态**：- [x] 已随 `ateng-boot` `v1.2.0` 正式发布（提交 `bad776a4`，[`atengk/ateng-boot#1166`](https://github.com/atengk/ateng-boot/issues/1166)）并通过双轴验收

---

### [B13] 高优先级（已验收解封）：`BatchValidationListener` 与 `ExcelReadResult` 保留有效行 1-based 物理行号

- **现状与源码锚点**：
  - `BatchValidationListener#invoke` 计算出了 1-based 物理行号 `rowIndex = context.readRowHolder().getRowIndex() + 1`，但在 JSR-303 校验通过后仅将 DTO 存入 `validDataList` 就直接 `return`，丢弃了 `rowIndex`；
  - `ExcelReadResult<T>` 仅返回纯 `List<T> data` 与 `List<ExcelErrorRow> errors`。一旦表内存在 Fesod 跳过的空白行、前面行格式报错或多行表头，`data` 下标无法反推物理 Excel 行号，后续数据库/业务唯一性校验报错无法准确定位，导致 `ExcelFeedbackUtil.renderErrorFeedback` 标红错行。
- **目标通用改造**：保持既有 `getData()` 100% 向后兼容；新增不可变 `ExcelRowData(rowIndex, data)`、`ExcelRowAware` 可选回填契约、`ExcelReadResult#getRowRecords()` 以及 `ExcelErrorRow.of(...)`/`ofRow(...)` 列元数据自动定位构造工厂。
- **准入纪律**：**严禁在上层弃用 `ExcelUtil.readWithResult` / `BatchValidationListener` 自写原生 Fesod `AnalysisEventListener` 绕过**。
- **核实状态**：- [x] 已随 `ateng-boot` `v1.2.0` 正式发布（提交 `8df76c2d`，[`atengk/ateng-boot#1167`](https://github.com/atengk/ateng-boot/issues/1167)）并通过双轴验收

---

### [B14] 高优先级（`ateng-boot v1.2.1` 已发布 ➔ **`ateng-solid-server` 已正式锁版 `1.2.1`**）：`ExcelUtil.readWithResult` 强制执行 `maxSyncRows` 安全上限防御

- **现状与源码锚点**：`ateng-boot-excel` 中 `ExcelUtil.read`（`ExcelUtil.java:940`）与 `ExcelUtil.readWithValidation`（`ExcelUtil.java:1221`）均校验 `maxSyncRows`（默认 `100_000`）；但 `ExcelUtil.readWithResult`（`ExcelUtil.java:1314-1342`）在无流式消费器（`dataConsumer = null`）全量驻留内存聚合法定数据与错误行时，完全未检查 `maxSyncRows`，存在大文件触发 OOM 的风险。
- **目标通用改造**：在 `BatchValidationListener`（非流式全量聚合场景）与 `ExcelUtil.readWithResult` 中纳管 `maxSyncRows` 上限检查，超过即 Fail-Fast 抛出 `BusinessException(400, ...)`，100% 向后兼容。
- **准入纪律**：**严禁在上层放弃 `ExcelUtil.readWithResult` 或自写全量计数监听器绕过**；`dev` 阶段消费 `1.2.1-SNAPSHOT` 联调提交，合入 `main` 与发版前须待底座发布正式版并还原锁版。
- **核实状态**：- [x] 已随 `ateng-boot v1.2.1`（`8143c724`）正式发布至 Maven Central ➔ **`ateng-solid-server` 已正式锁版 `1.2.1`**（[`atengk/ateng-boot#1171`](https://github.com/atengk/ateng-boot/issues/1171)，提交 `8e7bef82`）

---

### [B15] 中优先级（`ateng-boot v1.2.1` 已发布 ➔ **`ateng-solid-server` 已正式锁版 `1.2.1`**）：本地存储预签名只读下载端点与 Sa-Token 可选白名单协同开关

- **现状与源码锚点**：`ateng-boot-storage` 自动装配了 `LocalStorageDownloadController`（默认 `/storage/local/download`，内置 HMAC-SHA256 签名与 `expires` 时效防盗链）；但当宿主启用 `ateng-boot-satoken` 全局拦截（`check-login=true`、`includes=["/**"]`）时，浏览器 `<img>` / `<el-avatar>` 直接加载预签名链接会因无法携带自定义 Token 头返回 `401`。
- **实际落地通用改造**：`LocalStorageProperties` 新增细粒度开关 `download-endpoint-enabled` / `upload-endpoint-enabled`（默认 `true`）与 `whitelist-presigned-download` / `whitelist-presigned-upload`（默认 `false`），在 `ateng-boot-storage` 中通过 `LocalStorageSaTokenWhitelistConfiguration`（类加载隔离）按需注册精确路径白名单。
- **准入纪律**：**严禁在业务配置硬编码绕过内部下载端点或自写冗余转发代理控制器**；`dev` 阶段消费 `1.2.1-SNAPSHOT` 联调提交，合入 `main` 与发版前须待底座发布正式版并还原锁版。
- **核实状态**：- [x] 已随 `ateng-boot v1.2.1`（`8143c724`）正式发布至 Maven Central ➔ **`ateng-solid-server` 已正式锁版 `1.2.1`**（[`atengk/ateng-boot#1172`](https://github.com/atengk/ateng-boot/issues/1172)，提交 `0c172a12`）

---

### [B16] 高优先级（`ateng-boot v1.2.1` 已发布 ➔ **`ateng-solid-server` 已正式锁版 `1.2.1`**）：`AtengDataPermissionInnerInterceptor` 自动对 `OrExpression` 加括号与 Fail-Closed 可配失败策略

- **现状与源码锚点**：`AtengDataPermissionInnerInterceptor.java:108-114` 原先存在两处数据权限安全防卫缺口：① 透传返回 `DataPermissionHandler` 生成的裸 `OrExpression`；② 捕获处理器异常后直接 `return null`（Fail-Open）。
- **实际落地通用改造**：新增 `DataPermissionFailureStrategy` 枚举与 `ateng.boot.mybatis-plus.data-permission.failure-strategy`（默认 `DENY_ALL`，支持 `THROW`/`FAIL_OPEN`）；写时复制包裹顶层及嵌套 `OrExpression`，并显式透传 `BusinessException`。
- **核实状态**：- [x] 已随 `ateng-boot v1.2.1`（`8143c724`）正式发布至 Maven Central ➔ **`ateng-solid-server` 已正式锁版 `1.2.1`**（[`atengk/ateng-boot#1173`](https://github.com/atengk/ateng-boot/issues/1173)，提交 `11457a6d`）

---

### [B17] 中优先级（`ateng-boot v1.2.1` 已发布 ➔ **`ateng-solid-server` 已正式锁版 `1.2.1`**）：`ExcelUtil.readWithResult` 支持按次覆写 `maxSyncRows` 重载并完善 `ExcelReaderBuilder` 行号保留

- **现状与源码锚点**：`ExcelUtil.java:1239-1341` 缺少按单次调用覆写 `maxSyncRows` 的重载；`ExcelReaderBuilder` 聚合监听器丢失 `validRowRecords`。
- **实际落地通用改造**：`ExcelUtil.readWithResult` 新增 4 个无歧义 `int maxSyncRows` 重载；`ExcelReaderBuilder` 与 `ExcelMultiSheetResult` 同步保留 1-based `ExcelRowData` 物理行号视图。
- **核实状态**：- [x] 已随 `ateng-boot v1.2.1`（`8143c724`）正式发布至 Maven Central ➔ **`ateng-solid-server` 已正式锁版 `1.2.1`**（[`atengk/ateng-boot#1174`](https://github.com/atengk/ateng-boot/issues/1174)，提交 `e701cc34`）

---

### [B18] 高优先级（`ateng-boot v1.2.1` 已发布 ➔ **`ateng-solid-server` 已正式锁版 `1.2.1`**）：`OperateTypeEnum` 实现 `IBaseEnum<Integer>` 契约

- **现状与源码锚点**：
  - `ateng-boot-core/src/main/java/io/github/atengk/boot/core/audit/OperateTypeEnum.java:19` 原未实现 `IBaseEnum<Integer>`（缺少 `getLabel()`）；
  - `EnumDictionaryRegistry.java:168,207` 扫描过滤与注册校验均要求 `IBaseEnum.class.isAssignableFrom(clazz)`，此前导致 `scan-packages: [io.github.atengk.boot.core.audit]` 无法注册 `operateType`。
- **实际落地通用改造**：上游提交 `900bd9c9` 已让 `OperateTypeEnum` 实现 `IBaseEnum<Integer>` 并新增 `getLabel()` 返回 `description`（完整保留 `getCode()`、`getDescription()`、`of(...)`、`@JsonCreator` 向后兼容），并补齐 Core/Web/Sample 单测；本地已重新安装 `1.2.1-SNAPSHOT` 并解锁通过 `ateng-solid-server` 全量离线测试与 `operateType` 静态枚举全量验证。
- **核实状态**：- [x] 已随 `ateng-boot v1.2.1`（`8143c724`）正式发布至 Maven Central ➔ **`ateng-solid-server` 已正式锁版 `1.2.1`**（[`atengk/ateng-boot#1175`](https://github.com/atengk/ateng-boot/issues/1175)，提交 `900bd9c9`）

---

### [B19] 中/高优先级（`ateng-boot v1.2.1` 已发布 ➔ **`ateng-solid-server` 已正式锁版 `1.2.1`** · 关联 `atengk/ateng-solid#38`）：`AtengSaTokenAutoConfiguration` 与 `SaBeanInject` 初始化顺序竞态导致 `TokenProperties` 被覆盖

- **现状与源码锚点**：`AtengSaTokenAutoConfiguration.@PostConstruct initFirewallStrategy()` 将 `ateng.boot.satoken.token.timeout`（`24h`）与 `active-timeout` 写入 `SaManager.getConfig()` 后，后初始化的 `sa-token-spring-boot3-starter` `SaBeanInject` 构造函数调用 `SaManager.setConfig(SaBeanRegister.getSaTokenConfig())`，将全局配置覆盖回 Sa-Token 默认 `2592000s`（30 天）与 `-1`。
- **准入纪律**：**严禁在上层 `ateng-solid-server` 编写自定义 `SaTokenConfig` Bean 或后置补丁绕过**；已在上游 `dev` 通用修复并可随 `dev` 提交闭环 `#38`，合入 `main` 前锁回正式版。
- **核实状态**：- [x] 已随 `ateng-boot v1.2.1`（`8143c724`）正式发布至 Maven Central ➔ **`ateng-solid-server` 已正式锁版 `1.2.1`**（[`atengk/ateng-boot#1176`](https://github.com/atengk/ateng-boot/issues/1176)，提交 `193a7713`；关联 [`atengk/ateng-solid#38`](https://github.com/atengk/ateng-solid/issues/38) 端到端回归已验证）

---

### [B20] 中优先级（`ateng-boot v1.2.1` 已发布 ➔ **`ateng-solid-server` 已正式锁版 `1.2.1`**）：`OperateLogAspect` 支持请求路由模板采集或路径参数脱敏配置

- **现状与源码锚点**：`ateng-boot-web` 的 `OperateLogAspect.java:132,208` 原固定采集 `request.getRequestURI()` 并写入 `OperateLogModel.requestUrl`。
- **实际落地通用改造**：上游提交 `fc329ec2` 新增 `OperateLogUrlStrategy`（`DEFAULT` / `RAW_URI` / `BEST_MATCHING_PATTERN`），并在 `@OperateLog` 与 `WebProperties.OperateLogProperties` 增加 `urlStrategy` 与 `templateUrls` 配置能力（100% 向后兼容 `RAW_URI` 默认行为）；配合既有 `excludeParams` 即可同时脱敏路径路由与敏感参数。
- **核实状态**：- [x] 已随 `ateng-boot v1.2.1`（`8143c724`）正式发布至 Maven Central ➔ **`ateng-solid-server` 已正式锁版 `1.2.1`**（[`atengk/ateng-boot#1177`](https://github.com/atengk/ateng-boot/issues/1177)，提交 `fc329ec2`，关联 [`atengk/ateng-solid#47`](https://github.com/atengk/ateng-solid/issues/47)）

---

### [B21] 低/中优先级（`ateng-boot v1.2.1` 已发布 ➔ **`ateng-solid-server` 已正式锁版 `1.2.1`**）：`GlobalExceptionHandler` 细分拦截非体积超限的 `MultipartException`

- **现状与源码锚点**：`ateng-boot-web` `dev` 分支已在 `GlobalExceptionHandler.java` 补充 `@ExceptionHandler(MultipartException.class)`（提交 `a8e656c2`），严格保留 `MissingServletRequestPartException`（`400`）与 `MaxUploadSizeExceededException`（`413`）高优先级处理与 `GlobalExceptionCustomizer` SPI 优先介入，并将客户端畸形格式（`INVALID_FORMAT`）、传输中断（`CLIENT_DISCONNECTED`）与分片数量超限（`FILE_COUNT_EXCEEDED`）映射为 `400`，仅服务端临时目录/IO 故障维持 `500`。
- **上层联调验证**：已通过本地 `ateng-boot` 仓 `dev`（提交 `a8e656c2`）编译安装最新 `1.2.1-SNAPSHOT`，并在 `ateng-solid-server` 的 `AuthSecurityEdgeMockMvcTest`（`/admin/auth/profile/avatar`）与 `SysUserExcelImportIntegrationTest`（`/admin/system/user/import`）补充非 multipart JSON 请求 `400`（`文件上传请求格式不合法或内容解析失败`）及缺失分片 `400` 联调断言；全模块离线测试 `153/153` 全部通过。
- **准入纪律**：**严禁在 `ateng-solid-server` 通过上层 `GlobalExceptionCustomizer` 对 `MultipartException` 兜底打补丁**；`ateng-solid-server` 内其余 14 处 `IllegalStateException` / `IllegalArgumentException` 抛出点经核查均属于启动期校验、服务端配置/JDK 能力缺失、内部事务不变式守卫或已在 `BoundedDualModeCache` 内部捕获自愈，维持既有异常语义。
- **核实状态**：- [x] 已随 `ateng-boot v1.2.1`（`8143c724`）正式发布至 Maven Central ➔ **`ateng-solid-server` 已正式锁版 `1.2.1`**（[`atengk/ateng-boot#1178`](https://github.com/atengk/ateng-boot/issues/1178)，提交 `a8e656c2`，远端 `Java CI` `#1169` / `45902095474` JDK 17 & 21 全绿通过）

---

### [B22] 中优先级（`ateng-boot v1.2.1` 已发布 ➔ **`ateng-solid-server` 已正式锁版 `1.2.1`**，默认关闭 Opt-in）：`ateng-boot-web` 新增 API 传输层混合加解密能力（`@ApiEncrypt`/`@ApiDecrypt`）并与 `@ApiSign` 协同

- **现状与源码锚点**：`ateng-boot-encrypt` 仅面向配置文件提供 `ENC(...)` 解密；`ateng-boot-web` 原有 `@ApiSign`（`ApiSignAspect` / `SignCanonicalUtil`）已补齐传输层混合加解密，且配置总开关 `ateng.boot.web.crypto.enabled` 默认 `false`（100% 向后兼容）。
- **上游实际落地**：
  1. [`atengk/ateng-boot#1179`](https://github.com/atengk/ateng-boot/issues/1179)（`dev` 提交 `fbbe6de6`，远端 `Java CI` Run `45946922865` Java 17/21 全通过）：补齐纯 JDK 17 原生 `SM4-GCM`、新增 `@ApiDecrypt`/`@ApiEncrypt` 与按需拦截的 `ApiCryptoFilter`（零 `ResponseBodyAdvice`，流式请求/响应与二进制零缓冲透传，支持 `RSA_AES_GCM` 与 `SM2_SM4_GCM`、密钥轮换 `X-Key-Id`、`bind-aad` 与 `@ApiSign` 按 **Encrypt-then-Sign** 物理级协同）；
  2. 关联 [`atengk/ateng-boot#1181`](https://github.com/atengk/ateng-boot/issues/1181)（`dev` 提交 `cf9434d3`）：新增 `CryptoResponseKeyMode.REQUEST_SESSION_KEY`，支持纯 Web SPA 场景无客户端静态私钥时复用入站会话密钥执行响应加密及无体 `GET` 密钥握手（Fail-Closed 拦截缺失 `X-Encrypt-Key`）；
  3. 关联 [`atengk/ateng-boot#1182`](https://github.com/atengk/ateng-boot/issues/1182)（`dev` 提交 `2ed346f2`，远端 `Java CI` Run `45953469035` Java 17/21 全通过）：`WebProperties.XssProperties.excludeHeaders` 默认白名单补充 `X-Encrypt-Key`、`X-Encrypt-Iv`、`X-Key-Id`、`X-Encrypt-Alg`。
- **上层兼容性实测**：已基于 `ateng-boot` `dev`（提交 `b8e9ec70`）干净归档编译安装最新 `1.2.1-SNAPSHOT`，`ateng-solid-server` 保持默认关闭状态执行全 6 模块离线回归（271 项共执行 258 项、0 失败 / 0 错误，13 项 `@Tag("local")` 自动跳过）。
- **准入纪律**：**严禁在 `ateng-solid-server` 自写全局 `RequestBodyAdvice` / `ResponseBodyAdvice` 临时补丁实现传输层加解密**。
- **核实状态**：- [x] 已随 `ateng-boot v1.2.1`（`8143c724`）正式发布至 Maven Central ➔ **`ateng-solid-server` 已正式锁版 `1.2.1`**（`#1179` / `#1181` / `#1182` 已闭环，上层当前保持默认关闭）

---

### [B23] 中优先级（`ateng-boot v1.2.1` 已发布 ➔ **`ateng-solid-server` 已正式锁版 `1.2.1`**，保留前置剪枝形成双保险）：`LoginHelper.searchOnlineUserPage` 页码偏移 `int` 乘法溢出引发 `IndexOutOfBoundsException`

- **现状与源码锚点**：`ateng-boot-satoken` 的 `LoginHelper#searchOnlineUserPage` 原使用 `int start = (page - 1) * actualSize;` 计算分页偏移，传入超大页码（如 `page = 21474838`、`size = 100`）时会溢出为负数绕过 `start >= total` 判断。上游已通过 `long startOffset = (long) (actualPage - 1) * actualSize;` 修复该缺陷。
- **应用层保留策略**：`ateng-solid-auth` `OnlineSessionService` 中的快速剪枝守卫继续保留（可提前拦截越界分页、减少无意义的底座扫描，与底座修复形成双重防线，零兼容冲突）。
- **准入纪律**：**严禁在上层重写完整在线会话检索逻辑替换 `LoginHelper`**。
- **核实状态**：- [x] 已随 `ateng-boot v1.2.1`（`8143c724`）正式发布至 Maven Central ➔ **`ateng-solid-server` 已正式锁版 `1.2.1`**（[`atengk/ateng-boot#1180`](https://github.com/atengk/ateng-boot/issues/1180)，提交 `df84ad72`，远端 `Java CI` Run `45946922865` Java 17/21 全通过）

---

### [B24] 中优先级（`ateng-boot v1.2.1` 已发布 ➔ **`ateng-solid-server` 已正式锁版 `1.2.1`**）：`AtengHealthAutoConfiguration` 与 `AtengStorageAutoConfiguration` 同名 `StorageHealthIndicator` 自动装配顺序竞态

- **现状与源码锚点**：
  - `ateng-boot-storage` 的 `AtengStorageAutoConfiguration`（L48–51）标注了 `@AutoConfigureBefore(value = AtengAsyncAutoConfiguration.class, name = "...AtengSaTokenAutoConfiguration")`，并在内嵌 `StorageHealthIndicatorConfiguration`（L278–284）中以 `@ConditionalOnMissingBean(name = "storageHealthIndicator")` 注册同步阻塞版 `io.github.atengk.boot.storage.health.StorageHealthIndicator`；
  - `ateng-boot-observability` 的 `AtengHealthAutoConfiguration`（L66–71）`@AutoConfigureBefore` 清单包含 Redis/Rabbit/Mail 与 `AtengSearchAutoConfiguration`，遗漏了 `io.github.atengk.boot.storage.autoconfigure.AtengStorageAutoConfiguration`；当两者与 `ateng-boot-core`/`ateng-boot-satoken` 共存时，`AtengStorageAutoConfiguration` 会被排序至 `AtengHealthAutoConfiguration` 之前抢先占位，导致异步防假死超时版 `StorageHealthIndicator` 失效。
- **实际落地通用改造（100% 向后兼容，对标 `#1128` Search 探针让位模式）**：
  1. `AtengHealthAutoConfiguration` 的 `@AutoConfigureBefore(name = { ... })` 补充 `"io.github.atengk.boot.storage.autoconfigure.AtengStorageAutoConfiguration"`；
  2. `AtengStorageAutoConfiguration` 补充 `@AutoConfigureAfter(name = "io.github.atengk.boot.observability.autoconfigure.AtengHealthAutoConfiguration")`，并将 `storageHealthIndicator` 的条件强化为 `@ConditionalOnMissingBean(value = StorageHealthIndicator.class, type = "io.github.atengk.boot.observability.health.StorageHealthIndicator", name = "storageHealthIndicator")`（确保独立使用 `ateng-boot-storage` 时零类加载异常，共存或存在自定义 Bean 名防假死探针时均可靠让位）；
  3. 补齐 `AtengHealthAutoConfigurationTest` 与 `AtengStorageAutoConfigurationTest` 对抗性单测并完成 `ateng-boot` 阶梯二回归（21 模块全部通过，含 `ateng-boot-storage` 258 项、`ateng-boot-observability` 138 项、`ateng-boot-sample-storage` 35 项、`ateng-boot-sample-observability` 14 项），已通过隔离副本刷新本地 `1.2.1-SNAPSHOT`（未修改底座 `pom.xml` 正式版号）。
- **准入纪律**：**严禁在 `ateng-solid-server` 通过上层 Bean 覆写或关闭组件探针补丁绕过顺序竞态**。
- **核实状态**：- [x] 已随 `ateng-boot v1.2.1`（`8143c724`）正式发布至 Maven Central ➔ **`ateng-solid-server` 已正式锁版 `1.2.1`**（[`atengk/ateng-boot#1185`](https://github.com/atengk/ateng-boot/issues/1185)，提交 `e8ad545f`，远端 `Java CI` Run `46083186239` Java 17/21 全通过）

---

### [B25] 中优先级（`ateng-boot v1.2.1` 已发布 ➔ **`ateng-solid-server` 已正式锁版 `1.2.1`**）：独立管理端口子上下文自动挂载 `ActuatorEndpointSecurityFilter` 及 `base-path=/` 兼容

- **现状与源码锚点**：
  - Spring Boot 3.3 在 `management.server.port != server.port`（双端口物理隔离部署）下会创建独立的子 `ServletWebServerApplicationContext`（`ManagementContextType.CHILD`）；原有 `AtengSecurityAutoConfiguration` 仅将 `ActuatorEndpointSecurityFilter` 挂载至主上下文，独立管理端口缺少应用层纵深防御（Token / Basic Auth / CIDR 白名单 / 404 隐身 / `ActuatorAccessDeniedEvent` 审计）支撑；
  - `ActuatorEndpointSecurityFilter.normalizeBasePath("/")` 原会将根路径 `"/"` 还原为 `"/actuator"`，无法适配 `management.endpoints.web.base-path=/`。
- **实际落地通用改造（100% 向后兼容）**：
  1. `ObservabilityProperties.SecurityProperties` 新增 `managementContextEnabled` 开关（默认 `true`，配置键 `ateng.boot.observability.security.management-context-enabled`）；
  2. 新增 `@ManagementContextConfiguration(value = ManagementContextType.CHILD, proxyBeanMethods = false)` 配置类 `AtengManagementContextSecurityConfiguration` 并注册至 `META-INF/spring/org.springframework.boot.actuate.autoconfigure.web.ManagementContextConfiguration.imports`，在独立管理端口子上下文通过轻量委托 `FilterRegistrationBean<Filter>` 复用父上下文中的 `ActuatorEndpointSecurityFilter`（保留原顺序与 `REQUEST/ASYNC/ERROR` 分发类型，不干扰父 Filter 生命周期；单端口同口模式零触发）；
  3. 增强 `ActuatorEndpointSecurityFilter.normalizeBasePath` 兼容根路径 `"/"`（归一化为空串 `""`，使 `base-path=/` 下白名单放行且 `/` 根索引及高危端点受保护）；
  4. 补齐 `ObservabilityPropertiesTest`、`ActuatorEndpointSecurityFilterTest` 与 `AtengManagementContextSecurityConfigurationTest`（真实随机双端口端到端集成测试）并更新 `ateng-boot-observability/README.md`。
- **准入纪律**：**严禁在 `ateng-solid-server` 通过自建管理上下文 `FilterRegistrationBean` 补丁绕过底座安全桥接**。
- **核实状态**：- [x] 已随 `ateng-boot v1.2.1`（`8143c724`）正式发布至 Maven Central ➔ **`ateng-solid-server` 已正式锁版 `1.2.1`**（[`atengk/ateng-boot#1186`](https://github.com/atengk/ateng-boot/issues/1186)，提交 `dbb4b194`，远端 `Java CI` Run `46091977598` Java 17/21 全通过）

---

### [B26] 中优先级（`ateng-boot v1.2.1` 已发布 ➔ **`ateng-solid-server` 已正式锁版 `1.2.1`**）：为 `PreStopEndpoint` 注册默认 `PathMapper` 映射至 `/actuator/pre-stop` 并兼容 `TraceFilter` 双向豁免

- **现状与源码锚点**：
  - `ateng-boot-web` `PreStopEndpoint`（L18）标注 `@Endpoint(id = "preStop")`，Spring Boot 3.3 `PathMapper.getRootPath` 默认直接返回 `EndpointId.toString()`，导致实际挂载路径为 `/actuator/preStop`；
  - 底座多处已约定短横线路径 `/actuator/pre-stop`（`PreStopEndpoint`/`AtengGracefulShutdownAutoConfiguration` 文档、`TraceFilter` `ACTUATOR_PRE_STOP_PATH` 控制面排除逻辑以及 `ObservabilityProperties` 默认白名单 `"pre-stop"`），导致未配显式映射时请求 `/actuator/pre-stop` 无法命中端点、请求 `/actuator/preStop` 又会被 `TraceFilter` 计入活跃在途请求数。
- **实际落地通用改造（100% 向后兼容）**：
  1. `AtengGracefulShutdownAutoConfiguration` 将类级 `@AutoConfigureAfter` 扩展至 `org.springframework.boot.actuate.autoconfigure.endpoint.web.WebEndpointAutoConfiguration`，确保不覆盖 Spring Boot 默认 `MappingWebEndpointPathMapper`；
  2. 在 `ActuatorShutdownConfiguration` 内新增受 `@ConditionalOnClass({PathMapper.class, EndpointId.class})` 守卫的 `PreStopPathMapperConfiguration`，注册 `atengPreStopEndpointPathMapper` Bean：默认将 `EndpointId.of("preStop")` 映射为 `"pre-stop"`（实际暴露 `/actuator/pre-stop`），且检测到用户显式配置 `management.endpoints.web.path-mapping`（含 `preStop`/`pre-stop`）时自动让位；
  3. `TraceFilter` 同步新增 `/actuator/preStop` 控制面路径豁免，双向兼容两种路径形态；
  4. 在 `AtengGracefulShutdownAutoConfigurationTest` 与 `TraceFilterTest` 补齐正反顺序装配、原生 `path-mapping` 保留、用户覆盖让位与双向豁免单测。
- **准入纪律**：**严禁在 `ateng-solid-server` YAML 中硬编码 `path-mapping` 补丁绕过底座端点路径失配缺陷**。
- **核实状态**：- [x] 已随 `ateng-boot v1.2.1`（`8143c724`）正式发布至 Maven Central ➔ **`ateng-solid-server` 已正式锁版 `1.2.1`**（[`atengk/ateng-boot#1187`](https://github.com/atengk/ateng-boot/issues/1187)，提交 `7b2b45cb`，远端 `Java CI` Run `46098642859` Java 17/21 全通过）

### [B27] P0（`ateng-boot v1.2.1` 已发布 ➔ **`ateng-solid-server` 已正式锁版 `1.2.1`**）：`ateng-boot-satoken` 新增全局 HTTP `Same-Token` 入站零信任开关（对应 `G2`）

- **现状与源码锚点**：`ateng-boot-satoken` 此前仅提供 `@CheckSameToken` 方法/类级 AOP 切面（`SaCheckSameTokenAspect`），微服务拆壳在关闭边缘重复登录校验但仅保留网关转发同源信任链路时，共享业务 Controller 默认未全贴 `@CheckSameToken`。
- **实际落地通用改造（100% 向后兼容）**：
  1. 在 `SaTokenProperties.SameTokenProperties` 新增 `globalCheck`（默认 `false` 保持向后兼容）与 `excludes`（默认 `["/actuator/**", "/error", "/favicon.ico"]`）；
  2. 抽出共享校验支撑 `SameTokenCheckSupport`（兼容 `SA-SAME-TOKEN` 主头及 `Same-Token`/`SAME_TOKEN` 别名头，支持动态 `SaSameUtil` 与静态 `tokenValue` 恒定时间比对）；
  3. 新增 Servlet `SameTokenGlobalFilter`（`ORDER = HIGHEST_PRECEDENCE + 50` 位于 `TraceFilter` 与 `ActuatorEndpointSecurityFilter` 之后），执行连续斜杠归并并拦截 `..`、`;`、`\` 及大小写 `%2e`/`%2f`/`%5c` 路径绕过变体，失败返回统一 HTTP 200 + `Result(403)`；
  4. 在 `AtengSaTokenAutoConfiguration` 注册条件装配并在 `SameTokenGlobalFilterTest`、`SaTokenPropertiesTest` 与 `SampleSaTokenGlobalSameTokenIntegrationTest` 实测通过。
- **准入纪律**：**严禁在上层共享业务 `Controller` 硬贴 `@CheckSameToken` 或自行手写全局 Same-Token Filter 补丁**。
- **核实状态**：- [x] 已随 `ateng-boot v1.2.1`（`8143c724`）正式发布至 Maven Central ➔ **`ateng-solid-server` 已正式锁版 `1.2.1`**（[`atengk/ateng-boot#1188`](https://github.com/atengk/ateng-boot/issues/1188)，提交 `34c72c5a`，远端 `Java CI` Run `46205060781` Java 17/21 全通过）

### [B28] P1（`ateng-boot v1.2.1` 已发布 ➔ **`ateng-solid-server` 已正式锁版 `1.2.1`**）：`ateng-boot-observability` 补齐 WebFlux 响应式 Actuator 安全守卫与双端口原生覆盖（对应 `G3`）

- **现状与源码锚点**：`AtengSecurityAutoConfiguration` 与 `AtengManagementContextSecurityConfiguration` 此前仅在 `@ConditionalOnWebApplication(SERVLET)` 下激活，WebFlux 响应式网关无法享受 `lockdown-enabled`、`stealth-mode`（404 隐身）、`allowed-ip-ranges` CIDR 白名单、Proxy 防伪造与 `X-Actuator-Token` / Basic Auth 防护。
- **实际落地通用改造（100% 向后兼容）**：
  1. 提取容器无关的 `ActuatorSecurityEvaluator` 评估核，让 `ActuatorEndpointSecurityFilter`（Servlet）与新增 WebFlux `ReactiveActuatorEndpointSecurityFilter`（`WebFilter`，`ORDER = HIGHEST_PRECEDENCE + 20`）对称复用；
  2. `ateng-boot-observability/pom.xml` 以 `<optional>true</optional>` 引入 `spring-boot-starter-webflux` 严格隔离依赖；新增 `AtengReactiveSecurityAutoConfiguration` 在 `REACTIVE` 下自动装配；
  3. 验证 Spring Boot WebFlux `ReactiveManagementChildContextConfiguration` 借助 `WebHttpHandlerBuilder.applicationContext` 原生按序继承父上下文 `WebFilter` 实现独立管理端口单次保护（零重复过滤），保留 `AtengManagementContextSecurityConfiguration` 专用于 Servlet 子容器；
  4. 新增 `ReactiveActuatorEndpointSecurityFilterTest`、`AtengReactiveSecurityAutoConfigurationTest` 及真实双 Netty 容器集成测试 `AtengReactiveDualPortSecurityIntegrationTest` 全绿通过。
- **核实状态**：- [x] 已随 `ateng-boot v1.2.1`（`8143c724`）正式发布至 Maven Central ➔ **`ateng-solid-server` 已正式锁版 `1.2.1`**（[`atengk/ateng-boot#1189`](https://github.com/atengk/ateng-boot/issues/1189)，提交 `1ba45356`，远端 `Java CI` Run `46205060781` Java 17/21 全通过）

### [B29] 中优先级（`ateng-boot v1.2.1` 已发布 ➔ **`ateng-solid-server` 已正式锁版 `1.2.1`** · 关联 `ateng-solid-server` `ADR-0009`）：`ateng-boot-flyway` 增强 `{vendor}` 迁移目录方言解析（显式覆写、H2 兼容模式推导、别名映射与国产库识别）

- **现状与源码锚点**：`ateng-boot-flyway` `FlywayConfigurationSupport.resolveLocations` 目前仅通过 Spring Boot `DatabaseDriver.fromJdbcUrl(url).getId()` 替换 `{vendor}`，存在四处通用缺口：① H2 即使声明 `MODE=MySQL` / `MODE=PostgreSQL` 也恒返回 `h2`；② 缺少方言别名映射机制（如 `mariadb -> mysql`、`kingbase -> postgresql`）；③ 常见国产库（达梦/人大金仓/OpenGauss/OceanBase 等）被 `DatabaseDriver` 识别为 `UNKNOWN` 导致 `{vendor}` 未被替换；④ 缺少全局与数据源级显式 `vendor` 覆写开关。
- **实际落地通用改造（100% 向后兼容）**：
  1. 在 `AtengFlywayProperties` 新增 `VendorProperties`（`ateng.boot.flyway.vendor.override`、`resolveH2CompatibilityMode`、`aliases`）并在 `DataSourceMigrationProperties` 增加目标级可选 `vendor` 覆写；
  2. 扩展 `FlywayConfigurationSupport` 按“目标/全局显式覆写 ➔ H2 `MODE=` 推导（可开关）➔ `DatabaseDriver` + 常见国产库 URL 前缀识别 ➔ 大小写不敏感 `aliases` 映射”优先级解析 `{vendor}`，并在数据源 URL 提取时通过代理穿透适配 H2 `DatabaseMetaData.getURL()` 剥离 `;MODE=` 细节，对无法识别且仍含 `{vendor}` 的路径提供脱敏告警；
  3. 新增 `FlywayVendorResolutionTest` 与 sample 验证用例，覆盖 `override`、H2 双模、别名映射与国产库识别。
- **准入纪律**：**严禁在 `ateng-solid-server` 自写自定义 `FlywayConfigurationCustomizer` 或配置切换补丁绕过 `{vendor}` 方言解析短板**；已在获准后于 `ateng-boot` `dev` 完成改造并刷新本地 `1.2.1-SNAPSHOT` 联调验证，合入 `main` 前锁回正式版本号。
- **核实状态**：- [x] 已随 `ateng-boot v1.2.1`（`8143c724`）正式发布至 Maven Central ➔ **`ateng-solid-server` 已正式锁版 `1.2.1`**（[`atengk/ateng-boot#1190`](https://github.com/atengk/ateng-boot/issues/1190)，提交 `19bd70e3`，远端 `Java CI` Run [`46262656439`](https://github.com/atengk/ateng-boot/actions/runs/46262656439) Java 17/21 全通过；联动 [`atengk/ateng-solid#97`](https://github.com/atengk/ateng-solid/issues/97) 已闭环）

### [B30] 低/中优先级（`ateng-boot v1.2.1` 已发布 ➔ **`ateng-solid-server` 已正式锁版 `1.2.1`** · 关联 `#1190` / `B29`）：`ateng-boot-flyway` `DynamicDatasourceFlywayTargetResolver#mergeMigrationConfig` 合并物理租户配置时遗漏 `vendor` 字段

- **现状与源码锚点**：`ateng-boot-flyway` 中 `DynamicDatasourceFlywayTargetResolver#mergeMigrationConfig`（`DynamicDatasourceFlywayTargetResolver.java:409-450`）在合并 `TenantMigrationProperties`（`base`）与单租户覆写 `DataSourceMigrationProperties`（`override`）时，拷贝了 `locations`、`table`、`schemas`、`defaultSchema`、`placeholders` 等字段，但遗漏了随 `B29`（`#1190`）在 `DataSourceMigrationProperties`（`AtengFlywayProperties.java:337-340`）新增并由 `TenantMigrationProperties` 继承的 `vendor` 字段；导致 L3 SaaS 物理多租户场景下，依赖 JDBC URL 自动探测 `{vendor}` 虽不受影响，但显式配置 `ateng.boot.flyway.tenant.vendor` 或单租户 `ateng.boot.flyway.datasources.<tenantDsKey>.vendor` 覆写方言时会静默失效。
- **实际落地通用改造（100% 向后兼容）**：
  1. 在 `DynamicDatasourceFlywayTargetResolver#mergeMigrationConfig` 补充 `merged.setVendor(firstNonBlank(override != null ? override.getVendor() : null, base.getVendor()));`；
  2. 补充单元测试覆盖：仅配置 `tenant.vendor` 生效、单租户 `datasources.<tenantDsKey>.vendor` 优先覆写 `tenant.vendor`、两者均为空时保持回退 JDBC URL 自动探测。
- **准入纪律**：**严禁在 `ateng-solid-server` 自写 `FlywayConfigurationCustomizer` 或绕过补丁拦截租户目标配置**（多数据源协同边界详见 [database-and-flyway-spec.md](../../ateng-solid-server/docs/specs/database-and-flyway-spec.md) `§5.4`）。
- **核实状态**：- [x] 已随 `ateng-boot v1.2.1`（`8143c724`）正式发布至 Maven Central ➔ **`ateng-solid-server` 已正式锁版 `1.2.1`**（[`atengk/ateng-boot#1191`](https://github.com/atengk/ateng-boot/issues/1191)，提交 `8867941c`，远端 `Java CI` Run [`46332657434`](https://github.com/atengk/ateng-boot/actions/runs/46332657434) Java 17/21 全通过）

### [B31] 中优先级（`ateng-boot v1.2.1` 已发布 ➔ **`ateng-solid-server` 已正式锁版 `1.2.1`** · 关联 [`atengk/ateng-solid#103`](https://github.com/atengk/ateng-solid/issues/103)）：`ateng-boot-redis` 为 Lettuce 客户端补齐跨网 TCP KeepAlive 与空闲连接校验配置

- **现状与源码锚点**：`AtengRedisAutoConfiguration` 原仅对 Redisson 装配了 `pingConnectionInterval = 30s`，对 Lettuce 客户端（支撑 `StringRedisTemplate` / `RedisTemplate` / `TwoLevelCacheManager` / Sa-Token Redis DAO）未做保活与空闲巡检定制，跨网访问外部 Redis 时空闲连接被切断易触发断连重建导致的尾延迟。
- **实际落地通用改造（100% 向后兼容）**：
  1. 在 `RedisProperties`（`ateng.boot.redis.lettuce.*`）新增 TCP KeepAlive 参数（默认 `keepAliveEnabled=true`、`keepAliveIdle=30s`、`keepAliveInterval=10s`、`keepAliveCount=3`）与连接池巡检配置（`pool.testWhileIdle=true`、`pool.testOnBorrow=false`、`pool.minEvictableIdleTime=60s`、`pool.timeBetweenEvictionRuns=30s` 兜底）；
  2. 在 `AtengRedisAutoConfiguration` 注册 `@ConditionalOnMissingBean` 保护的 `LettuceClientConfigurationBuilderCustomizer`，基于原生 `ClientOptions` 增量 `mutate()` 注入 `SocketOptions.KeepAliveOptions`，并在引入 `commons-pool2` 时装配 `GenericObjectPoolConfig`；
  3. 补充条件装配单测与 Sample 集成测试（`ateng-solid-server` 默认继承生效，无需额外配置；注：微服务网关 `ateng-solid-cloud-gateway` 未引入 `ateng-boot-redis`，待网关实测有需求再按需跟进）。
- **准入纪律**：**严禁在 `ateng-solid-bootstrap` 或 `ateng-solid-cloud-*` 编写自定义 `LettuceClientConfigurationBuilderCustomizer` 补丁绕过**。
- **核实状态**：- [x] 已随 `ateng-boot v1.2.1`（`8143c724`）正式发布至 Maven Central ➔ **`ateng-solid-server` 已正式锁版 `1.2.1`**（[`atengk/ateng-boot#1192`](https://github.com/atengk/ateng-boot/issues/1192)，提交 `9df24393`）

### [B32] 低/中优先级（`ateng-boot v1.2.1` 已发布 ➔ **`ateng-solid-server` 已正式锁版 `1.2.1`** · 关联 [`atengk/ateng-solid#103`](https://github.com/atengk/ateng-solid/issues/103)）：`ateng-boot-web` `SlowRequestFilter` 扩展识别附件下载与 Excel/CSV 等导出流响应以防误报

- **现状与源码锚点**：`ateng-boot-web` `SlowRequestFilter#shouldSkip`（`SlowRequestFilter.java:145-202`）原仅跳过 `application/octet-stream`，未识别 `Content-Disposition: attachment` 及 `.xlsx`/`.xls`/`.csv`/`.pdf`/`.zip` 等导出响应，导致 `POST /admin/system/user/export` 等合法大导出超过 `3s` 阈值即触发 `[SLOW_REQUEST]` 告警。
- **实际落地通用改造（100% 向后兼容）**：
  1. 在 `SlowRequestFilter#shouldSkip` 与 `PayloadLoggingFilter#isBinaryOrMultipart` 联动扩展识别 `Content-Disposition: attachment` 与常见导出/下载 MIME，而校验失败回落 `application/json` 响应仍照常保留慢请求统计；
  2. 在 `WebProperties.SlowRequestProperties` 提供 `skipDownloadResponses`（默认 `true`）与自定义 `skipContentTypes` 并补齐单测（`ateng-solid-server` 默认继承生效）。
- **准入纪律**：**严禁在 `ateng-solid-server` 的 `application.yml` 中硬编码业务导出路径至 `exclude-urls` 打临时补丁绕过**。
- **核实状态**：- [x] 已随 `ateng-boot v1.2.1`（`8143c724`）正式发布至 Maven Central ➔ **`ateng-solid-server` 已正式锁版 `1.2.1`**（[`atengk/ateng-boot#1193`](https://github.com/atengk/ateng-boot/issues/1193)，提交 `9df24393`）

### [B33] 中优先级（`ateng-boot v1.2.1` 已发布 ➔ **`ateng-solid-server` 已正式锁版 `1.2.1`** · 关联 [`atengk/ateng-solid#103`](https://github.com/atengk/ateng-solid/issues/103)）：`ateng-boot-web` `RedissonRateLimiterStore` 与 `ateng-boot-redis` `RedisRateLimiterClient` 补齐限流键空闲 TTL 回收机制

- **现状与源码锚点**：`ateng-boot-web` `RedissonRateLimiterStore#tryAcquire` 与 `ateng-boot-redis` `RedisRateLimiterClient` 原均未给 `RRateLimiter` 键族设置空闲过期时间，导致 `@RateLimiter` 在 `LimitType.IP` / `LimitType.USER` 下生成的 `{solid:rate_limit:...}:{permits,value}` 键全部 `ttl = -1` 永久驻留 Redis。
- **实际落地通用改造（100% 向后兼容）**：
  1. 在 `RedissonRateLimiterStore` 与 `RedisRateLimiterClient` 执行 `tryAcquire`（子键建出）之后异步刷新 `RRateLimiter` 键族空闲 TTL（默认自适应 `max(window * 2, minIdleTtl)`，`minIdleTtl = 60s`），并对异步过期异常做非致命日志隔离；
  2. 在 `RateLimiterProperties`（`idleTtl`/`minIdleTtl`）与 `RedisProperties.RateLimitProperties` 暴露可配参数并补齐单元/Sample 集成测试（`ateng-solid-server` 默认继承生效）。
- **准入纪律**：**严禁在 `ateng-solid-server` 重写自定义 `RateLimiterStore` 或额外挂接切面清理 Redisson 内部键**。
- **核实状态**：- [x] 已随 `ateng-boot v1.2.1`（`8143c724`）正式发布至 Maven Central ➔ **`ateng-solid-server` 已正式锁版 `1.2.1`**（[`atengk/ateng-boot#1194`](https://github.com/atengk/ateng-boot/issues/1194)，提交 `9df24393`）

### [B34] 中优先级（`ateng-boot v1.2.1` 已发布 ➔ **`ateng-solid-server` 已正式锁版 `1.2.1`**）：`LoginHelper#searchOnlineUserPage` 补齐按登录时间倒序的确定性默认排序与可选置顶能力

- **现状与源码锚点**：`ateng-boot-satoken` 的 `LoginHelper#searchOnlineUserPageInternal` 与 `collectOnlineUsers` 原先直接按底层存储键遍历顺序（Redis `SCAN` / 哈希桶顺序）切片分页，未对在线会话按 `loginTime` 排序；当活跃会话超过单页条数时，最新登录的当前会话或最近活跃会话可能落入第 2 页以后且顺序不稳定。
- **实际落地通用改造（100% 向后兼容）**：
  1. `OnlineUserQuery` 新增可选 `sortByLoginTimeDesc` 与 `prioritizeTokenValue` 并保留旧 9 参构造器向后兼容；
  2. `SaTokenProperties.OnlineSessionProperties` 新增 `default-sort-by-login-time-desc`（默认 `true`）全局开关并桥接至 `LoginHelper`；
  3. `LoginHelper` 在 `onlineSessionMaxScanLimit` 安全采样上限内按 `loginTime` 倒序与 `tokenValue` 次级确定性排序（缺失时间置后），并支持窗口外 O(1) 置顶直查与防跨租户越权；
  4. `ateng-solid-auth` `OnlineSessionService#page` 已接入 `.prioritizeTokenValue(currentToken)`，使当前登录会话稳定置顶第 1 页首位。
- **关联议题**：[`atengk/ateng-boot#1196`](https://github.com/atengk/ateng-boot/issues/1196)
- **准入纪律**：**严禁在 `ateng-solid-server` `OnlineSessionService` 中绕过底座分页接口自行拉取全量令牌做业务侧重排**。
- **核实状态**：- [x] 已随 `ateng-boot v1.2.1`（`8143c724`）正式发布至 Maven Central ➔ **`ateng-solid-server` 已正式锁版 `1.2.1`**（[`atengk/ateng-boot#1196`](https://github.com/atengk/ateng-boot/issues/1196)，提交 `21b0655a`，`OnlineSessionService` 已接入 `prioritizeTokenValue(currentToken)`）

### [B35] 高优先级（第二阶段前置 · `ateng-boot v1.2.2` 已正式锁版）：`ateng-boot-flyway` 支持同库多可插拔模块独立迁移注册（`FlywayModuleRegistration` SPI）

- **现状与源码锚点**：核查 `ateng-boot:1.2.1` 源码（`SingleDataSourceFlywayTargetResolver.java:L138-L150`、`AtengFlywayAutoConfiguration.java:L215-L272`、`FlywayConfigurationSupport.java:L143-L148`，详见 [phase2-boot-1.2.1-extension-capabilities.md](./_research/phase2-boot-1.2.1-extension-capabilities.md) §1）确认，`ateng-boot-flyway` 仅支持按数据源路由并向容器注册单一 `@Bean Flyway`，单数据源模式下配置额外 `datasources.<dsKey>` 缺独立 JDBC URL 会直接抛 `FlywayException(TARGET_NOT_FOUND)`；若将多可插拔扩展 SQL 直接混入内核 `spring.flyway.locations`，将引发版本号碰撞、`out-of-order: false` 阻塞及卸载裁剪扩展时 `validate-on-migrate: true` 启动崩溃。
- **实际落地通用改造（100% 向后兼容 · `ateng-boot dev` 提交 `003ea616`）**：
  1. **跨模块历史表豁免 SPI**：`ateng-boot-core` 新增 `TenantIgnoreTableProvider`（`Set<String> getIgnoreTables()`），由 `ateng-boot-mybatis-plus` `DefaultTenantLineHandler` 自动聚合，与 `auto-ignore-tenant-history-tables`（默认 `true`）及 `FlywayHistoryTableRegistry` 联动自动豁免独立迁移历史表；
  2. **模块级迁移 SPI 与两阶段路由**：新增 `FlywayModuleRegistration` SPI、`MigrationTargetKind.MODULE` 与 `ateng.boot.flyway.modules.<name>.*`（含 `explicitEnabled` / `order`），`ModuleTargetResolverSupport` 按 `PRIMARY -> STATIC_DATASOURCE -> MODULE (order asc, name) -> TENANT` 顺序执行，同物理库历史表大小写撞名 Fail-Fast 抛 `CONFIG_INVALID(62009)` 并支持孤儿 YAML 跳过；
  3. **扩展隔离与安全锁**：`FlywayConfigurationSupport` 屏蔽全局 `JavaMigration`/`Callback`/`Customizer` 并锁死 `cleanDisabled(true)`，复用 `{vendor}` 方言解析与 `ProductionSafetyGuard`；`FlywayTemplate` 新增 `*Module`/`*AllModules` 与 `getManagedHistoryTables()`/`getEnabledHistoryTables()` 门面，`FlywayHealthIndicator` 与 `FlywayMetricsBinder` 同步联动。
- **准入纪律**：遵循 [ADR-0004](../adr/0004-foundation-driven-framework-coevolution.md) 与 [底层零补丁 SOP](../agents/foundation-first-gate.md)，**严禁在上层长期维护自造 Flyway 执行器补丁或放宽内核 `validate-on-migrate`/`out-of-order` 绕过**。
- **核实状态**：- [x] `ateng-boot dev` 已实现并关闭 Issue（[`atengk/ateng-boot#1198`](https://github.com/atengk/ateng-boot/issues/1198)，提交 `003ea616`，`Java CI #46841646617` Java 17/21 全绿；已随 `v1.2.2` 正式发布并锁版 `1.2.2`）

### [B36] 高优先级（第二阶段 Wave 1 · `ateng-boot v1.2.2` 已正式锁版）：`ateng-boot-realtime` 支持多 `loginType` 与复合 `loginId` 鉴权及会话强退联动

- **现状与源码锚点**：核查 `ateng-boot:1.2.1` 源码（`SaTokenRealtimeAuthProvider.java:L33,L40,L51`、`RealtimeProperties.java:L117`、`RealtimeSaTokenListener.java:L37-L55,L86-L97`，详见 [phase2-boot-1.2.1-extension-capabilities.md](./_research/phase2-boot-1.2.1-extension-capabilities.md) §3）确认，`SaTokenRealtimeAuthProvider` 硬编码调用默认 `StpUtil` 且默认 Cookie/Header 名称为 `"satoken"`；`RealtimeSaTokenListener` 监听注销/踢人事件时忽略 `loginType` 参数，且未将复合 `tenantId_userId` 还原对齐为实时会话用户主键。
- **实际落地通用改造（100% 向后兼容 · `ateng-boot dev` 提交 `c35ad27a`）**：
  1. **多 `loginType` 与自定义 `tokenName`**：新增 `ateng.boot.realtime.auth.login-type`、`token-name` 与 `RealtimeStpLogicResolver` / `RealtimeTokenExtractor`（统一 WS/SSE `URL Query -> HTTP Header -> Cookie` 三阶提取）；`RealtimeSaTokenListener` 严格按目标 `loginType` 过滤注销/顶下线/踢出/封禁事件；
  2. **复合 `loginId` 对称拆分与租户强退**：新增 `RealtimeUserIdentity` / `RealtimeUserIdResolver`（仅当首个 `_` 前缀可解析为合法 `Long` 且后缀非空时拆分 `(userId, tenantId)`）及 `RealtimeTemplate#kickoutUser(userId, tenantId, status)` / `RealtimeClusterPacket` 集群租户精确强退；
  3. **WS / SSE 统一 CORS 防呆**：移除 `@CrossOrigin` 硬编码，共享 `ateng.boot.realtime.cors.allowed-origins`（配 `[]` 严禁跨域）与 `allow-credentials`（默认 `false`），启用凭证且含无边界通配符时启动 Fail-Fast。
- **准入纪律**：遵循 [ADR-0004](../adr/0004-foundation-driven-framework-coevolution.md) 与 [底层零补丁 SOP](../agents/foundation-first-gate.md)，**严禁在上层长期绕过底座 `SaTokenRealtimeAuthProvider` 自行拼凑半吊子长连接鉴权**。
- **核实状态**：- [x] `ateng-boot dev` 已实现并关闭 Issue（[`atengk/ateng-boot#1199`](https://github.com/atengk/ateng-boot/issues/1199)，提交 `c35ad27a`，`Java CI #46857130265` Java 17/21 全绿，服务 Wave 1 `ext-notice` 可选 SSE；已随 `v1.2.2` 正式发布并锁版 `1.2.2`）

### [B37] 中/高优先级（第二阶段 Wave 1 · `ateng-boot v1.2.2` 已正式锁版）：`ateng-boot-openapi` 支持多 `loginType` / 自定义 `tokenName` 安全锁头与守卫，并补齐白名单与双关防呆

- **现状与源码锚点**：核查 `ateng-boot:1.2.1` 源码（`SaTokenSecurityCustomizer.java:L38,L85-L97`、`OpenApiGuardFilter.java:L352,L375-L376`、`SaTokenProperties.java:L54-L61,L142-L153`、`ProductionSanityChecker.java:L91-L97`，详见 [phase2-boot-1.2.1-extension-capabilities.md](./_research/phase2-boot-1.2.1-extension-capabilities.md) §6）确认，`SaTokenSecurityCustomizer` 仅读全局默认 `tokenName`（`satoken` 而非 `satoken-admin`），`OpenApiGuardFilter` `SATOKEN` 守卫硬编码 `StpUtil`，`SaTokenProperties` 默认白名单漏掉 `/docs`、`/doc`、`/swagger-ui.html`、`/swagger-ui/**`，且 `ateng.boot.openapi.enabled=false` 未通过 `EnvironmentPostProcessor` 联动关闭原生 `springdoc`。
- **实际落地通用改造（100% 向后兼容 · `ateng-boot dev` 提交 `1ecfcf90`）**：
  1. **多 `loginType` / 自定义 `tokenName` 与消重双锁头**：新增 `ateng.boot.openapi.satoken.{enabled,login-type,token-name,auto-whitelist}` 与 `guard.satoken.login-type`；`AtengSaTokenAutoConfiguration.OpenApiConfiguration` 通过 `@ConditionalOnMissingClass` 单向退让消除双锁头；`OpenApiSaTokenSupport` 实现五阶类隔离 `StpLogic` 解析并驱动 `OpenApiGuardFilter`；
  2. **双关防呆联动**：新增 `OpenApiEnvironmentPostProcessor`（注册于 `spring.factories`），当 `ateng.boot.openapi.enabled=false` 时以 `addFirst` 强制关闭 `springdoc.api-docs.enabled` 与 `springdoc.swagger-ui.enabled`；
  3. **最小权限动态白名单**：新增 `OpenApiSaTokenWhitelistConfiguration` / `OpenApiSaTokenWhitelistProvider`，仅在开启文档且 `auto-whitelist=true` 时按需放行并严格校验非法路径字符。
- **准入纪律**：遵循 [ADR-0004](../adr/0004-foundation-driven-framework-coevolution.md) 与 [底层零补丁 SOP](../agents/foundation-first-gate.md)。
- **核实状态**：- [x] `ateng-boot dev` 已实现并关闭 Issue（[`atengk/ateng-boot#1201`](https://github.com/atengk/ateng-boot/issues/1201)，提交 `1ecfcf90`，`Java CI #46908831773` Java 17/21 全绿，服务 Wave 1 `ext-openapi`；已随 `v1.2.2` 正式发布并锁版 `1.2.2`）

### [B38] 高优先级（第二阶段 Wave 2 · `ateng-boot v1.2.2` 已正式锁版）：`ateng-boot-job-local` 支持轻量 Redis Pub/Sub 集群动态同步 SPI 与 4 项生产缺陷修补

- **现状与源码锚点**：核查 `ateng-boot` `dev` 源码（`LocalJobRegistry.java:L207-L229,L335-L504`、`ScheduledJobTask.java:L300-L318,L330,L412,L1157-L1187`、`JobContext.java:L118-L137`、`AtengJobLocalAutoConfiguration.java:L152`、`RedisJobClusterLockProvider.java:L108-L111`，详见 [phase2-wave2-job-and-snailjob-capabilities.md](./_research/phase2-wave2-job-and-snailjob-capabilities.md) §1~§2）确认：① 动态变更方法仅改本机内存且缺按 `jobName` 细粒度 `ReentrantLock`；② `job-local` 刻意零 Redisson 依赖（集群锁纯用 `StringRedisTemplate`）；③ `ScheduledJobTask` 直接信任 `params` 覆写 `traceId`/`userId`/`tenantId`（且缺 `null` 判空）并在每次执行同步调用 `cleanExpiredLogs`、落盘 `SKIPPED_CLUSTER_LOCKED` 噪声；④ `JobContext.log` 无单行截断上限、`preferDatabaseConfig` 仅保留 5 个字段会静默覆写 DB 配置、`cluster-lock.type=REDIS` 缺 Redis 未 Fail-Fast 且异常误报锁跳过。
- **目标通用改造（100% 向后兼容 · 保持零 Redisson）**：
  1. 新增 `LocalJobClusterSyncProvider` SPI 与基于 `StringRedisTemplate#convertAndSend` + `RedisMessageListenerContainer` 的默认 Pub/Sub 实现（无 Redis 自动降级 `Noop`）；覆盖 `PAUSE`/`RESUME`/`UPDATE_*`/`REMOVE` 与动态新建重建 `RELOAD(jobName)`（禁广播 `trigger`），内置 `sourceNodeId` 自过滤、`LocalJobRegistry` 纯本地应用路径、按 `jobName` 细粒度锁及消费端回查仓储防乱序；
  2. 同步修复 4 项缺陷：`params` 上下文覆写安全开关与空值校验、热路径解耦 `cleanExpiredLogs` 与跳过抢锁噪声开关、`JobContext.log` 单行长度截断上限、`preferDatabaseConfig` 完整保留可配置字段，以及 `type=REDIS` 缺失 Fail-Fast 与故障告警区分。
- **准入纪律**：遵循 [ADR-0004](../adr/0004-foundation-driven-framework-coevolution.md) 与 [底层零补丁 SOP](../agents/foundation-first-gate.md)，**严禁在上层长期自行魔改本地调度同步补丁**。
- **核实状态**：- [x] `ateng-boot dev` 已实现并关闭 Issue（[`atengk/ateng-boot#1206`](https://github.com/atengk/ateng-boot/issues/1206)，提交 `f8940d6f`，关联 [`atengk/ateng-solid#164`](https://github.com/atengk/ateng-solid/issues/164) / [`#166`](https://github.com/atengk/ateng-solid/issues/166)，已随本地 `1.2.2-SNAPSHOT` 解锁 `Spec 7B`；已随 `v1.2.2` 正式发布并锁版 `1.2.2`）

### [B39] 高优先级（第二阶段 Wave 2 · `ateng-boot v1.2.2` 已正式锁版）：`ateng-boot-social` 去重依赖架构重构（剥离 Anduin/Jackson 3.x/Guava 及 BOM 覆写并切纯 Spring 6 `RestClient` + 7 平台）

- **现状与源码锚点**：核查 `ateng-boot` 源码（`ateng-boot-social/pom.xml:L26-L60`、`ateng-boot/pom.xml:L107,L113-L119`、`ateng-boot-bom/pom.xml:L217-L220,L352-L364`、`SocialAuthController.java:L253`、`SocialAuthTemplate.java:L401,L630-L672,L915,L931`、`SpringRestClientHttpImpl.java:L128-L143,L227-L271`，详见 [phase2-wave2-auth-otp-social-seams.md](./_research/phase2-wave2-auth-otp-social-seams.md) §3）确认，因依赖 `dromara-anduin:2.3.0` 传递拉入 `guava:33.4.0-jre`、`tools.jackson.core:jackson-databind:3.2.4`（Jackson 3.x）与 `caffeine`，并迫使全局 BOM 覆写 `commons-lang3:3.18.0` 与 `jackson-annotations:2.22`；同时内置控制器硬编码 `StpUtil`，默认直接签发会话绕过宿主认证链；而 `SpringRestClientHttpImpl` 已纯用 Spring 6 `RestClient` 写出。
- **目标通用改造（利用未正式启用窗口进行底座彻底瘦身重构）**：
  1. 彻底移除 `dromara-anduin`、Guava、`commons-collections4`、Jackson 3.x、Caffeine 与全局 BOM 强覆写，转正 `SpringRestClientHttpImpl` 并回归 Boot 3.3 原生 Jackson 2.x + `StringRedisTemplate` / 有界容器；
  2. 抽象 `SocialOAuthProvider` SPI、`SocialStateStore`（支持 `state`、PKCE `S256`、OIDC `nonce`/`id_token` 基础校验与上下文携带）及纯化 `SocialUser`；默认走非直签纯换码解析模式（显式启用内置会话时支持多 `loginType`）；
  3. 首批内置 7 类官方适配器（企微扫码、钉钉新版 OAuth2、飞书、微信开放平台网站扫码、GitHub、Gitee、标准通用 OIDC 多实例）并保持 SPI 可扩展。
- **准入纪律**：遵循 [ADR-0004](../adr/0004-foundation-driven-framework-coevolution.md) 与 [底层零补丁 SOP](../agents/foundation-first-gate.md)。
- **核实状态**：- [x] `ateng-boot dev` 已实现并关闭 Issue（[`atengk/ateng-boot#1207`](https://github.com/atengk/ateng-boot/issues/1207)，提交 `60b8a425`..`44ae956c`，关联子单 [`#1212`](https://github.com/atengk/ateng-boot/issues/1212)~[`#1215`](https://github.com/atengk/ateng-boot/issues/1215) 与 [`atengk/ateng-solid#163`](https://github.com/atengk/ateng-solid/issues/163) / [`#166`](https://github.com/atengk/ateng-solid/issues/166)，已随本地 `1.2.2-SNAPSHOT` 解锁 `Spec 7C`；已随 `v1.2.2` 正式发布并锁版 `1.2.2`）

### [B40] 高优先级（第二阶段 Wave 1 · `ateng-boot v1.2.2` 已正式锁版）：`ateng-boot-storage` `S3Driver` 支持独立公网 `presignEndpoint` 签名与单文件预签名直传 `contentLength` 锁定

- **现状与源码锚点**：核查 `ateng-boot:1.2.1` 源码（`S3Driver.java:L352-L370,L1221-L1268,L1411-L1418`、`S3StorageProperties.java:L15-L52`，并参照 [phase2-boot-1.2.1-extension-capabilities.md](./_research/phase2-boot-1.2.1-extension-capabilities.md) §2.3）确认：① `S3Presigner` 使用 `endpoint` 计算 AWS SigV4 `Host` 签名，再由 `applyDomain` 直接字符串替换域名为 `domain`，在容器内网 `endpoint` + 公网 `domain` 分离部署场景下浏览器直传会触发 `SignatureDoesNotMatch`；② `S3Driver#getPresignedUploadUrl` 未将 `PresignedUploadRequest` 的精确 `contentLength` / 大小限制签入 `PutObjectRequest`，客户端可借单次预签名 URL 上传超限垃圾对象直至 `confirm` 才清理。
- **实际落地通用改造（100% 向后兼容 · `ateng-boot dev` 提交 `23c8a553`）**：
  1. **独立公网 `presignEndpoint`**：`S3StorageProperties` 新增可选 `presignEndpoint`（为空回退 `endpoint`），非空时先校验合法 `http/https` 绝对 URL，`S3Presigner` 面向 `presignEndpoint` 原生计算 SigV4 签名并跳过 `applyDomain` 替换，而 `S3Client` 仍维持内网 `endpoint` 高带宽直连；
  2. **S3 与 Local 对称 `contentLength` 锁定**：`PresignedUploadRequest` 新增可选 `Long contentLength`，经 `StorageSecurityUtil#validatePresignedUploadConstraints` 校验正数、上限及禁用冲突头；`S3Driver#getPresignedUploadUrl` 将其签入 `PutObjectRequest.Builder#contentLength`（且 `PresignedUrl.headers` 不回显 `Content-Length` 防浏览器 Fetch Forbidden Header 冲突），`LocalDriver` 与 `LocalStorageUploadController` 对称实施精确字节校验（超限 `413` / 不足 `400` 并清理残留文件）。
- **准入纪律**：遵循 [ADR-0004](../adr/0004-foundation-driven-framework-coevolution.md) 与 [底层零补丁 SOP](../agents/foundation-first-gate.md)，**严禁在上层自建 `S3Presigner` 补丁绕过**。
- **核实状态**：- [x] `ateng-boot dev` 已实现并关闭 Issue（[`atengk/ateng-boot#1200`](https://github.com/atengk/ateng-boot/issues/1200)，提交 `23c8a553`，`Java CI #46860229021` Java 17/21 全绿并含 `local` 真实 S3 PUT 实测，服务 Wave 1 `ext-file`；已随 `v1.2.2` 正式发布并锁版 `1.2.2`）

### [B41] 中/高优先级（第二阶段 Wave 1 · `ateng-boot dev` 已闭环 · 待 `1.2.2` 锁版）：`ateng-boot-realtime` 修复单向 SSE 被 `GhostConnectionDetector` 60s 误杀及非匿名模式下查询参数覆写鉴权身份缺陷

- **实际底座改动（提交 `8a770c88`）**：
  1. **SSE 心跳断线判定修正**：`GhostConnectionDetector` 仅对双向 `ChannelType.WEBSOCKET` 适用 `idleTimeout`（默认 `60s`）清理；`ChannelType.SSE` 豁免 `idleTimeout` 误杀，仅在 `:keepalive` 注释帧写失败（或会话已关闭）时调用 `removeAndClose`；
  2. **非匿名 SSE 权威鉴权收敛**：`AtengSseController#connect` 在 `allowAnonymous = false` 且存在 `RealtimeAuthHandshakeProvider` 时强制执行 Token 鉴权，并拒绝与 `RealtimeAuthPayload` 冲突的 `?userId` / `?tenantId` 查询参数（返回 `403`）。
- **关联议题**：[`atengk/ateng-boot#1202`](https://github.com/atengk/ateng-boot/issues/1202)（`CLOSED`，关联 [`atengk/ateng-solid#143`](https://github.com/atengk/ateng-solid/issues/143) `Spec 6C`）
- **上层收口与准入纪律**：本地已刷新 `1.2.2-SNAPSHOT` 并清理 `application*.yml` / `nacos` 中临时抬高的 `ateng.boot.realtime.heartbeat.idle-timeout: 35m`；保留 `ExtNoticeSseGuardInterceptor` 负责双开关启用、`ownerTenantId` 租户套餐权限与零容忍禁止任何 `?userId`/`?tenantId` 查参。
- **核实状态**：- [x] `ateng-boot dev` 已实现并关闭 Issue（[`atengk/ateng-boot#1202`](https://github.com/atengk/ateng-boot/issues/1202)，提交 `8a770c88`；已随 `v1.2.2` 正式发布并锁版 `1.2.2`）

### [B42] 高优先级（第二阶段 Wave 1 · `ateng-boot v1.2.2` 已正式锁版）：`ateng-boot-web` 与 `ateng-boot-satoken` 修复 `Accept: text/event-stream` 下异常处理器触发 406/500 缺陷

- **涉及组件 / 模块**：`ateng-boot-web`（`GlobalExceptionHandler`）、`ateng-boot-satoken`（`SaTokenExceptionHandler`）与 `ateng-boot-realtime`（`AtengSseController`）
- **现状与源码锚点**：在 `#151` `ext-notice` 全栈黑盒 E2E 实测中，当标准 SSE 客户端（含前端 `useNoticeCenter.ts` 与探针）仅携带 `Accept: text/event-stream` 访问 `/admin/ext/notice/stream` 且被拦截器拒绝（`ExtNoticeSseGuardInterceptor` 抛 `BusinessException(111009)` 或强退后 `AtengSaTokenInterceptor` 抛 `NotLoginException`）时，两类 `@RestControllerAdvice` 裸返回 `Result<?>` 会触发 Spring MVC `HttpMediaTypeNotAcceptableException` 或 `HttpMessageNotWritableException: No converter for [class Result] with preset Content-Type 'text/event-stream'`，将受控错误升级为 **HTTP 500 + 空响应体**。
- **期望底座能力**：当请求声明纯流式 `Accept`（如 `text/event-stream`）或请求/响应已附带 `PRODUCIBLE_MEDIA_TYPES_ATTRIBUTE` / `text/event-stream` 内容类型时，统一清除流式媒体类型协商状态并强制以 `application/json;charset=UTF-8` 输出标准 `Result` JSON 载荷。
- **关联议题**：[`atengk/ateng-boot#1203`](https://github.com/atengk/ateng-boot/issues/1203)（关联 [`atengk/ateng-solid#151`](https://github.com/atengk/ateng-solid/issues/151)）
- **准入纪律**：遵循 [ADR-0004](../adr/0004-foundation-driven-framework-coevolution.md) 与 [底层零补丁 SOP](../agents/foundation-first-gate.md)，**严禁在 `ateng-solid-server` 编写针对 `HttpMediaTypeNotAcceptableException` 或拦截器硬写 JSON 的临时补丁掩盖底座缺口**。
- **核实状态**：- [x] `ateng-boot dev` 已实现并关闭 Issue（[`atengk/ateng-boot#1203`](https://github.com/atengk/ateng-boot/issues/1203)，提交 `8669ea2f` / `67c526e9`，已安装至本地 `1.2.2-SNAPSHOT`；已随 `v1.2.2` 正式发布并锁版 `1.2.2`）

### [B43] 高优先级（第二阶段 Wave 1 · `ateng-boot v1.2.2` 已正式锁版）：`ateng-boot-satoken` 与 `ateng-boot-realtime` 联动跨服务集群踢出/注销广播切断远端 SSE/WS 长连接

- **涉及组件 / 模块**：`ateng-boot-satoken`（`SaTokenClusterSyncListener` / `SaClusterSecuritySyncEvent`）与 `ateng-boot-realtime`（`RealtimeSaTokenListener` / `AtengRealtimeAutoConfiguration`）
- **现状与源码锚点**：在 `#151` Cloud 微服务模式下，`DELETE /admin/auth/online/{sessionId}` 执行于无实时组件的 `ateng-solid-cloud-auth`，而用户 SSE 长连接驻留在 `ateng-solid-cloud-system`；`cloud-system` 的 `SaTokenClusterSyncListener#processRemoteMessage` 虽收到 Redis 异地 `KICKOUT` / `LOGOUT` / `REPLACED` / `DISABLE` 广播，但仅失效本地权限缓存，未向本地可选实时组件传递安全下线事件，导致被强退用户的 SSE 长连接在 15s+ 内未关闭。
- **期望底座能力**：`ateng-boot-satoken` 在 `SaTokenClusterSyncListener` 消费异地强退/注销/顶下线/封禁广播并清除本地缓存后，发布专有远端安全同步 Spring 事件 `SaClusterSecuritySyncEvent`（防自重入且不回环重发集群广播）；`ateng-boot-realtime` 按类路径可选订阅该事件并按 `(loginType, tenantId, targetKey)` 触发 `RealtimeTemplate#kickoutUser(..., USER_KICKED_OUT)`，立即切断长连接。
- **关联议题**：[`atengk/ateng-boot#1204`](https://github.com/atengk/ateng-boot/issues/1204)（关联 [`atengk/ateng-solid#151`](https://github.com/atengk/ateng-solid/issues/151)）
- **准入纪律**：遵循 [ADR-0004](../adr/0004-foundation-driven-framework-coevolution.md) 与 [底层零补丁 SOP](../agents/foundation-first-gate.md)，**严禁在 `ateng-solid-auth` 强引入 `ateng-boot-realtime` 或在 `ateng-solid-cloud-system` 手写 Redis Pub/Sub 拦截补丁**。
- **核实状态**：- [x] `ateng-boot dev` 已实现并关闭 Issue（[`atengk/ateng-boot#1204`](https://github.com/atengk/ateng-boot/issues/1204)，提交 `e49feca0`，已安装至本地 `1.2.2-SNAPSHOT`；已随 `v1.2.2` 正式发布并锁版 `1.2.2`）

### [B44] 高优先级（第二阶段 Wave 1 · `ateng-boot v1.2.2` 已正式锁版）：`ateng-boot-openapi` 6 个核心定制器改实现 `GlobalOpenApiCustomizer` / `GlobalOperationCustomizer` 生效至 `GroupedOpenApi` 分组

- **涉及组件 / 模块**：`ateng-boot-openapi`（`SaTokenSecurityCustomizer`、`SecuritySchemesCustomizer`、`ResultCodeDictionaryCustomizer`、`GlobalHeaderCustomizer`、`OperationGovernanceCustomizer`、`StandardApiResponseCustomizer`）
- **现状与源码锚点**：`ateng-boot-openapi` 通过 `DynamicGroupedOpenApiRegistrar` 注册默认或配置化 `GroupedOpenApi` 后，SpringDoc `MultipleOpenApiResource` 仅对各分组装配 `GlobalOpenApiCustomizer` 与 `GlobalOperationCustomizer`；原 6 个定制器仅实现非全局 `OpenApiCustomizer` / `OperationCustomizer`，导致 `/v3/api-docs/{group}` 均缺失 `securitySchemes`（含 `satoken-admin`）、全局请求头、治理契约、标准响应说明与状态码字典。
- **目标通用改造**：在 SpringDoc 2.x 中 `GlobalOpenApiCustomizer extends OpenApiCustomizer`、`GlobalOperationCustomizer extends OperationCustomizer`，将上述 6 个定制器分别升级实现对应 `Global*` 接口（100% 向后兼容），并补齐多分组 `/v3/api-docs/{group}` MockMvc 集成测试。
- **关联议题**：[`atengk/ateng-boot#1205`](https://github.com/atengk/ateng-boot/issues/1205)（关联 [`atengk/ateng-solid#153`](https://github.com/atengk/ateng-solid/issues/153) / [`#156`](https://github.com/atengk/ateng-solid/issues/156)）
- **准入纪律**：遵循 [ADR-0004](../adr/0004-foundation-driven-framework-coevolution.md) 与 [底层零补丁 SOP](../agents/foundation-first-gate.md)，**严禁在 `ateng-solid-ext-openapi` 重写分组定制器或包装 `GroupedOpenApi` 打补丁**。
- **核实状态**：- [x] `ateng-boot dev` 已实现并关闭 Issue（[`atengk/ateng-boot#1205`](https://github.com/atengk/ateng-boot/issues/1205)，提交 `cbb98b62` / `9085ee4c`，已安装至本地 `1.2.2-SNAPSHOT`；已随 `v1.2.2` 正式发布并锁版 `1.2.2`）

### [B45] 高优先级（第二阶段 Wave 2 · `ateng-boot v1.2.2` 已正式锁版）：`ateng-boot-sms` 验证码/限流键租户隔离、独立 IP 限流阈值与 `prod` 禁 `mock` 巡检

- **现状与源码锚点**：`RedisSmsVerifyCodeRepository.java:L194-L196` 与 `RedisSmsRateLimiter.java:L25` 缺租户/命名空间维度隔离；`SmsRateLimiter.java:L67-L73` 让 IP 与单手机号共用 `1/分、5/时、10/天` 极严阈值且失败不退还配额；`SmsProperties.java:L31`、`SmsChannelRegistry.java:L185-L193`、`MockSmsProvider.java:L64-L111` 与 `ProductionSanityChecker.java:L83-L111` 在 `prod` 下缺少禁 `mock` 巡检与 Fail-Fast 防呆。
- **目标通用改造**：支持可选 `tenantId`/`namespace` 隔离重载、独立 `ipPerMinute/Hour/Day` 限流参数及 `prod` Profile 禁 `mock` 防呆与启动巡检（上层 `ext-auth-otp` 通过内聚 `OtpCodeStore` + 自检先导并行推进，不阻塞 `Spec 7A`）。
- **核实状态**：- [x] `ateng-boot dev` 已实现并关闭 Issue（[`atengk/ateng-boot#1208`](https://github.com/atengk/ateng-boot/issues/1208)，提交 `1c10b636`，关联 [`atengk/ateng-solid#161`](https://github.com/atengk/ateng-solid/issues/161) / [`#166`](https://github.com/atengk/ateng-solid/issues/166)；已随 `v1.2.2` 正式发布并锁版 `1.2.2`）

### [B46] 中优先级（第二阶段 Wave 2 · `ateng-boot v1.2.2` 已正式锁版）：`ateng-boot-mail` 修复仅开 `sandbox.log-only` 且无真实账号时 `sendInternal` 抛 `MAIL_ACCOUNT_NOT_FOUND`

- **现状与源码锚点**：`MailConfiguredCondition.java:L40-L91` 允许仅配 `sandbox.log-only=true` 或 `allow-empty-accounts=true` 时注册 `MailTemplate`，但 `MailTemplate.java:L259,L426-L435` 在进入 `MailSandboxInterceptor` 短路前先调用 `resolveAccount(message)` 触发 `MailAccountRegistry.java:L133-L142` 抛 `MAIL_ACCOUNT_NOT_FOUND`。
- **目标通用改造**：允许 `sandbox.log-only=true` 在无真实账号时安全短路或使用虚拟占位账号完成日志模拟投递，并补齐单元测试。
- **核实状态**：- [x] `ateng-boot dev` 已实现并关闭 Issue（[`atengk/ateng-boot#1209`](https://github.com/atengk/ateng-boot/issues/1209)，提交 `11815020`，关联 [`atengk/ateng-solid#161`](https://github.com/atengk/ateng-solid/issues/161) / [`#166`](https://github.com/atengk/ateng-solid/issues/166)；已随 `v1.2.2` 正式发布并锁版 `1.2.2`）

### [B47] 中/高优先级（底座质量加固 · `ateng-boot v1.2.2` 已正式锁版）：`ateng-boot-job-snail` 修复假激活 `Health.down()`、默认值覆写、优雅停机顺序倒挂与入参上下文防伪造

- **现状与源码锚点**：`SnailJobProperties.java:L32,L42,L47` 硬编码默认 `server="127.0.0.1:17888"` 引发未配置假激活并令 `SnailJobHealthIndicator` 报 `Health.down()`、`namespace`/`token` 默认值与官方 `1.10.0` 失配、多节点 CSV 被截断；`GracefulDrainStateMachine` 缺失 `PreStop` 且 `ContextClosedEvent` 早于 `SmartLifecycle.stop()` 导致官方强杀 gRPC 并遗留线程；`SnailJobContextAspect.java:L838-L933` `PARAM` 模式直接信任入参覆写上下文。
- **目标通用改造**：`server` 默认改空串并在未配时完整旁路包装与探针、修正默认值覆写、理顺 `PreStop` 与停机排空顺序、增加入参上下文安全开关与空值防护（注：`ext-job-snail` 已裁出 `ateng-solid` 官方扩展，本单用于夯实底座自身质量）。
- **核实状态**：- [x] `ateng-boot dev` 已实现并关闭 Issue（[`atengk/ateng-boot#1210`](https://github.com/atengk/ateng-boot/issues/1210)，提交 `b3e453e6`，关联 [`atengk/ateng-solid#160`](https://github.com/atengk/ateng-solid/issues/160) / [`#165`](https://github.com/atengk/ateng-solid/issues/165) / [`#166`](https://github.com/atengk/ateng-solid/issues/166)；已随 `v1.2.2` 正式发布并锁版 `1.2.2`）

### [B48] 中/高优先级（底座质量加固 · `ateng-boot v1.2.2` 已正式锁版）：`ateng-boot-job-xxl` 修复 GLUE 缺开关、`extractTenantId` 误吞入参、Watchdog 日志失效、Netty 线程池 `core=0` 与高基数指标等 6 项缺陷

- **现状与源码锚点**：① `XxlJobExecutor`（`xxl-job-core:3.5.0`）默认 `glueEnabled = true`，`XxlJobProperties` 与 `AtengXxlJobAutoConfiguration.java:L93-L116` 未暴露并透传关闭开关；② `XxlJobContextAspect.java:L195,L968-L971` 默认 `PARAM` 模式直接将无空格普通单串入参写入 `TenantContextHolder`，且入参提取上下文缺安全开关；③ `LocalWatchdog.java:L95-L98` 在时间轮守护线程调 `XxlJobHelper.handleTimeout/log` 因缺失工作线程 `XxlJobContext` 静默失效；④ `AtengEmbedServer.java:L59-L68` 业务线程池 `corePoolSize = 0` 配 `LinkedBlockingQueue<>(2000)` 导致队列满前单线程串行阻塞；⑤ `XxlJobMetricsBinder.java:L39,L61-L70` 将 `tenant` 纳入 Tag 且缓存无界；⑥ `AtengXxlJobAutoConfiguration.java:L58,L140-L146,L247-L283` 与 `XxlJobHealthIndicator.java:L45-L50` 在未配 `admin-addresses` 时仍挂 ROOT Logback Appender、暴露写端点与报告 `Health.unknown()`。
- **目标通用改造**：暴露并透传 `glue-enabled`（建议默认关闭）、收敛 `extractTenantId` 单串回退并增加上下文提取开关、`LocalWatchdog` 透传绑定 `XxlJobContext`、修正 `AtengEmbedServer` 非零核心线程数、提供指标 `tenant` Tag 开关与有界缓存，以及完善未配置 `admin-addresses` 时的旁路退让边界与单元测试（注：`ext-job-xxl` 经评估已裁出 `ateng-solid` 官方扩展，推荐下游 `biz-*` 服务按需接入 `ateng-boot-job-xxl`，本单用于夯实底座自身质量）。
- **核实状态**：- [x] `ateng-boot dev` 已实现并关闭 Issue（[`atengk/ateng-boot#1211`](https://github.com/atengk/ateng-boot/issues/1211)，提交 `c4c3e9c6`；已随 `v1.2.2` 正式发布并锁版 `1.2.2`）

### [B49] 高优先级（第二阶段 Wave 2 / 全仓错误码唯一性 · `ateng-boot v1.2.2` 已正式锁版）：`ateng-boot-mail` `MailResultCode` 重编至独立号段 `52001~52012` 消除与 `StorageResultCode` / `CommonResultCode` / `HttpResultCode` 冲突

- **现状与源码锚点**：`ateng-solid-server` `ResultCodeSegmentTest.shouldHaveZeroCollisionAcrossSolidAndBoot` 全量唯一性扫描发现 `ateng-boot-mail` `MailResultCode` 原占用的 `50001~50003` 与 `StorageResultCode`（`50001~50003`）及 `HttpResultCode` 碰撞，`40001~40009` 与 `HttpResultCode` / `CommonResultCode.REPEAT_SUBMIT(40003)` 碰撞。
- **实际落地通用改造**：按声明顺序将 `MailResultCode` 12 个枚举常量整体重编至全仓未占用的独立号段 **`52001~52012`**（`MAIL_SEND_ERROR`~`MAIL_IDEMPOTENT_REJECTED`），同步更新 `ateng-boot-mail` 与 `ateng-boot-sample-mail` 单测、`GuardDemoResponse` 注释及文档。
- **关联议题**：[`atengk/ateng-boot#1216`](https://github.com/atengk/ateng-boot/issues/1216)（关联 `Spec 7A` [`atengk/ateng-solid#167`](https://github.com/atengk/ateng-solid/issues/167) 回归测试）
- **准入纪律**：遵循 [ADR-0004](../adr/0004-foundation-driven-framework-coevolution.md) 与 [底层零补丁 SOP](../agents/foundation-first-gate.md)，**严禁在 `ResultCodeSegmentTest` 中屏蔽或跳过 `MailResultCode` 掩盖冲突**。
- **核实状态**：- [x] `ateng-boot dev` 已实现并关闭 Issue（[`atengk/ateng-boot#1216`](https://github.com/atengk/ateng-boot/issues/1216)，提交 `119db7fd`，已安装至本地 `1.2.2-SNAPSHOT`；已随 `v1.2.2` 正式发布并锁版 `1.2.2`）

### [B50] 中/高优先级（第二阶段 Wave 2 / Spec 7C · `ateng-boot v1.2.2` 已正式锁版）：`ateng-boot-social` 支持按次覆写 OAuth2 `callbackRedirectUri` 并在换码阶段一致回放

- **现状与源码锚点**：核查 `ateng-boot-social:1.2.2-SNAPSHOT` 全部 7 个内置适配器（`WecomOAuthProvider`、`DingtalkOAuthProvider`、`FeishuOAuthProvider`、`WechatOpenOAuthProvider`、`GithubOAuthProvider`、`GiteeOAuthProvider`、`OidcOAuthProvider`）及 `SocialAuthorizeContext` / `StateContext` / `SocialAuthTemplate#getAuthorizeUrl` / `SocialRedirectUriValidator` 源码确认，`buildAuthorizeUrl` 与 `exchangeUser` 均硬读取静态 `appConfig.getRedirectUri()`，而 `StateContext.redirectUrl` 仅记录授权完成后的前端站内深链且不会传给第三方 IdP；在双轨管理端（`28000` / `28001`）或多域名 SPA 场景下，同一个 `appKey` 无法按当前来访 Origin 动态切换回调地址。
- **目标通用改造（100% 向后兼容）**：
  1. 在 `SocialAuthorizeContext`、`StateContext`、`SocialExchangeContext`（含 `resolveCallbackRedirectUri()`）与 `SocialAuthTemplate#getAuthorizeUrl` 增加可选字段 `callbackRedirectUri`（缺省 `null` 时回退 `appConfig.getRedirectUri()`）；
  2. 新增 `SocialRedirectUriValidator#validateAbsoluteCallbackUri`（保留原 `validate` 对站内相对路径的兼容行为），当传入非空 `callbackRedirectUri` 时强制校验合法绝对 `http(s)` URL 与 `allowedRedirectDomains` 白名单，拒绝相对路径并随 `StateContext` 固化存续；
  3. 7 个内置 `SocialOAuthProvider` 通过 `AbstractOAuth2Provider#resolveCallbackRedirectUri` 在 `buildAuthorizeUrl` 与 `exchangeUser` 阶段统一按 `firstNonBlank(override, config.getRedirectUri())` 解析 `redirect_uri`，确保授权请求与 Token 换码严格回放同一地址（符合 RFC 6749 §4.1.3）。
- **关联议题**：[`atengk/ateng-boot#1217`](https://github.com/atengk/ateng-boot/issues/1217) · 关联 [`atengk/ateng-solid#163`](https://github.com/atengk/ateng-solid/issues/163)（`Spec 7C`）与 [`atengk/ateng-boot#1207`](https://github.com/atengk/ateng-boot/issues/1207)（`B39`）
- **准入纪律**：遵循 [ADR-0004](../adr/0004-foundation-driven-framework-coevolution.md) 与 [底层零补丁 SOP](../agents/foundation-first-gate.md)，**严禁在 `ateng-solid-ext-auth-social` 中通过 `ThreadLocal` 侵入 `SocialAppConfigProvider` 打临时补丁绕过**；未经用户明确确认严禁直接修改外部 `ateng-boot` 源码。
- **核实状态**：- [x] `ateng-boot dev` 已实现并关闭 Issue（[`atengk/ateng-boot#1217`](https://github.com/atengk/ateng-boot/issues/1217)，提交 `cb775999`）并已刷新至本地 `1.2.2-SNAPSHOT`；已随 `v1.2.2` 正式发布并锁版 `1.2.2`

### [B51] 高优先级（第二阶段 Wave 3 / Spec 8A 前置 · `ateng-boot v1.2.2` 已正式锁版）：新建独立纯 JDK Starter `ateng-boot-mfa`

- **涉及组件 / 模块**：新建 `ateng-boot-mfa`（纳入 BOM，避开既有号段新增 `MfaResultCode` `63001~`）
- **核心通用能力定位**：纯 JDK 实现 RFC 6238 TOTP 生成与校验（`HmacSHA1`/`HmacSHA256`/`HmacSHA512`、可配位数/步长/时间漂移容差、`MessageDigest.isEqual` 常量时间比对）、RFC 3986 安全 `otpauth://totp/` URI 构建器、一次性恢复码生成与加盐单向哈希校验原语，以及同时间步防重放 `MfaReplayGuard` SPI + Redis Lua 原子实现；严禁耦合任何具体业务用户表、租户策略或登录 Controller。
- **关联议题**：[`atengk/ateng-boot#1218`](https://github.com/atengk/ateng-boot/issues/1218)（服务 `ext-auth-mfa`，关联 [Wave 3 P0 蓝图](./phase2-wave3-p0-extensions-blueprint.md)）
- **准入纪律**：遵循 [ADR-0004](../adr/0004-foundation-driven-framework-coevolution.md) 与 [底层零补丁 SOP](../agents/foundation-first-gate.md)，**严禁在 `ateng-solid-ext-auth-mfa` 重复自建 TOTP / 恢复码或重放防线轮子**。
- **核实状态**：- [x] `ateng-boot dev` 已实现并关闭 Issue（[`atengk/ateng-boot#1218`](https://github.com/atengk/ateng-boot/issues/1218)，提交 `00e597d3`，已刷新至本地 `1.2.2-SNAPSHOT`；已随 `v1.2.2` 正式发布并锁版 `1.2.2`）

### [B52] 高优先级（第二阶段 Wave 3 / Spec 8B 前置 · `ateng-boot v1.2.2` 已正式锁版）：新建通用安全出站 Starter `ateng-boot-webhook`

- **涉及组件 / 模块**：新建 `ateng-boot-webhook`（纳入 BOM，新增 `WebhookResultCode` `64001~`）
- **核心通用能力定位**：定义标准出站事件信封 `WebhookEventEnvelope<T>`、主副双密钥平滑轮换 HMAC-SHA256 签名头（`X-Webhook-Id`、`X-Webhook-Timestamp`、`X-Webhook-Signature` `t=...,v1=...,v0=...`）；构建全链路 SSRF 硬防线（强制 HTTPS + 非生产显式开关、禁 3xx 重定向、原子 DNS 解析与 IP Pinning 阻断内网/回环/元数据/CGNAT/ULA/IPv4-mapped IPv6、强制剥离内部上下文头、严格超时与响应体截断）；提供带 Jitter 指数退避延迟计算与投递状态/死信回调 SPI。
- **关联议题**：[`atengk/ateng-boot#1219`](https://github.com/atengk/ateng-boot/issues/1219)（关联拆分子单 [`#1229`](https://github.com/atengk/ateng-boot/issues/1229)~[`#1232`](https://github.com/atengk/ateng-boot/issues/1232)，服务 `ext-open-platform`）
- **准入纪律**：**严禁在 `ateng-solid` 上层自写裸 `HttpClient`/`RestClient` 发起外部租户 Webhook 或复用 `ateng-boot-notification` 代替安全投递**。
- **核实状态**：- [x] `ateng-boot dev` 已实现并关闭 Issue（[`atengk/ateng-boot#1219`](https://github.com/atengk/ateng-boot/issues/1219)，提交 `22fd5f8c`..`428399f9`，已刷新至本地 `1.2.2-SNAPSHOT`；已随 `v1.2.2` 正式发布并锁版 `1.2.2`）

### [B53] 高优先级（第二阶段 Wave 3 / Spec 8A·8B·8D 共用前置 · `ateng-boot v1.2.2` 已正式锁版）：`ateng-boot-core` 新增 `Base32Util`、`NetUtil` SSRF 地址判别与统一防注入 `TemplateRenderUtil`

- **源码锚点**：`CryptoUtil.java#L222-L244`、`NetUtil.java`、`CidrMatcher.java`、`StringUtil.java`、`SimpleMailTemplateRenderer.java#L24-L170`、`SimpleNotificationTemplateRenderer.java#L16-L36`
- **期望通用改造**：① 新增 RFC 4648 `Base32Util`；② `NetUtil` 新增 `isInternalOrReservedAddress(InetAddress)` 统一覆盖回环、RFC1918 私网、Link-Local（含 `169.254.169.254`）、CGNAT、IPv6 ULA/Multicast/IPv4-mapped IPv6；③ 新增零依赖纯原生 `TemplateRenderUtil`（扁平 `${var}` 替换、严禁 `.` 反射 getter 与裸 `$!{var}`、可配缺失策略、分通道 HTML/Header CRLF/Markdown/`<@all>`/SMS 防注入清洗）。
- **关联议题**：[`atengk/ateng-boot#1220`](https://github.com/atengk/ateng-boot/issues/1220)
- **核实状态**：- [x] `ateng-boot dev` 已实现并关闭 Issue（[`atengk/ateng-boot#1220`](https://github.com/atengk/ateng-boot/issues/1220)，提交 `c2bdec50` / `7c25f36b`，已刷新至本地 `1.2.2-SNAPSHOT`；已随 `v1.2.2` 正式发布并锁版 `1.2.2`）

### [B54] 高优先级（第二阶段 Wave 3 / Spec 8A·8C 前置 · `ateng-boot v1.2.2` 已正式锁版）：`ateng-boot-satoken` 支持 Redis Lua 单次原子消费与带试错上限的挑战令牌

- **源码锚点**：`TempTokenHelper.java#L32-L131`
- **期望通用改造**：保留 `parseTempToken` 兼容，新增 `consumeTempToken` 原子读取销毁（`GET`+`DEL` Lua 语义）与 `ChallengeTokenHelper`（Redis Lua 原子递增失败计数、达 `maxAttempts` 自动销毁、验核成功原子核销，非 Redis 支持有界内存回退），服务 MFA 二阶段挑战与 WS 15s 握手短票据。
- **关联议题**：[`atengk/ateng-boot#1221`](https://github.com/atengk/ateng-boot/issues/1221)
- **核实状态**：- [x] `ateng-boot dev` 已实现并关闭 Issue（[`atengk/ateng-boot#1221`](https://github.com/atengk/ateng-boot/issues/1221)，提交 `d76367f0` / `ad891927`，已刷新至本地 `1.2.2-SNAPSHOT`；已随 `v1.2.2` 正式发布并锁版 `1.2.2`）

### [B55] 高优先级（第二阶段 Wave 3 / Spec 8B·8D 前置 · `ateng-boot v1.2.2` 已正式锁版）：`ateng-boot-web` 增强 `@ApiSign`、`@RateLimiter(HEADER)` 与 `ProductionSanityChecker`

- **源码锚点**：`ApiSignAspect.java#L59-L62,L254-L296,L449-L457`、`WebProperties.java#L226`、`SignKeyProvider.java#L20-L62`、`LimitType.java#L9-L30`、`RateLimiterAspect.java#L246-L250`、`ProductionSanityChecker.java#L110-L148`
- **期望通用改造**：① `@ApiSign` 支持关闭 `"default"` 回退、自定义头名（`X-App-Key`）、缺失/禁用报错映射 `401`/`403`、Nonce Fail-Closed 与扩展应用主体/IP/Scope SPI；② `@RateLimiter` 增加 `LimitType.HEADER`；③ `ProductionSanityChecker` 通过 `ObjectProvider<SmsChannelProvider>` 豁免纯 DB 动态短信假告警，并新增 `checkMailSandboxSanity`。
- **关联议题**：[`atengk/ateng-boot#1222`](https://github.com/atengk/ateng-boot/issues/1222)
- **核实状态**：- [x] `ateng-boot dev` 已实现并关闭 Issue（[`atengk/ateng-boot#1222`](https://github.com/atengk/ateng-boot/issues/1222)，提交 `8c168887`，已刷新至本地 `1.2.2-SNAPSHOT`；已随 `v1.2.2` 正式发布并锁版 `1.2.2`）

### [B56] 高优先级（第二阶段 Wave 3 / Spec 8B 前置 · `ateng-boot v1.2.2` 已正式锁版）：`ateng-boot-http` 支持 opt-in 禁 3xx 重定向、安全 `DnsResolver` 与关闭内部上下文透传

- **源码锚点**：`ApacheHttpClient5Factory.java#L116-L169`、`JdkHttpClientFactory.java#L67-L154`、`TraceContextInterceptor.java#L108-L195`
- **期望通用改造**：暴露 opt-in `followRedirects=false`、自定义安全 `DnsResolver`/IP 过滤钩子及按模板/单次请求禁用内部上下文请求头透传。
- **关联议题**：[`atengk/ateng-boot#1223`](https://github.com/atengk/ateng-boot/issues/1223)
- **核实状态**：- [x] `ateng-boot dev` 已实现并关闭 Issue（[`atengk/ateng-boot#1223`](https://github.com/atengk/ateng-boot/issues/1223)，提交 `4b33ec3c` / `7c25f36b`，已刷新至本地 `1.2.2-SNAPSHOT`；已随 `v1.2.2` 正式发布并锁版 `1.2.2`）

### [B57] 高优先级（第二阶段 Wave 3 / Spec 8C 前置 · `ateng-boot v1.2.2` 已正式锁版）：`ateng-boot-realtime` 复合握手、多 WS 端点、租户同步与子协议清洗、群组鉴权及推流预序列化合流

- **源码锚点**：`AtengRealtimeAutoConfiguration.java#L145,L240-L247,L380-L499`、`AtengWebSocketConfigurer.java#L40-L50`、`AtengHandshakeInterceptor.java#L69-L123,L183-L192`、`SaTokenRealtimeAuthProvider.java#L100-L113`、`RealtimeGroupManager.java#L42-L53`、`RealtimeMessageDispatcher.java#L152-L184,L346-L377`、`RealtimeTemplate.java#L1184-L1212`、`RealtimeSession.java#L181-L206`、`RedissonRealtimeClusterBroadcaster.java#L87-L88`
- **期望通用改造**：复合 `List<RealtimeAuthHandshakeProvider>` 链、多 WS 端点注册、WS 握手短票据原语、同步切换租户至 `TENANT_ID_ATTR`、安全收敛 `Sec-WebSocket-Protocol` 防原样回显凭证、`RealtimeGroupAuthProvider` SPI 与会话权限查询辅助、群播预序列化 + 键控时间窗合流（Coalescing）+ 慢连接降级丢帧。
- **关联议题**：[`atengk/ateng-boot#1224`](https://github.com/atengk/ateng-boot/issues/1224)（服务 `ext-screen` 并支持与 `ext-notice` SSE 共存）
- **核实状态**：- [x] `ateng-boot dev` 已实现并关闭 Issue（[`atengk/ateng-boot#1224`](https://github.com/atengk/ateng-boot/issues/1224)，提交 `5dffce60`，已刷新至本地 `1.2.2-SNAPSHOT`；已随 `v1.2.2` 正式发布并锁版 `1.2.2`）

### [B58] 高优先级（第二阶段 Wave 3 / Spec 8D 强前置 · `ateng-boot v1.2.2` 已正式锁版）：`ateng-boot-notification` 直传渠道重载、注册表 LRU+TTL+Redis 驱逐、分布式防风暴与消息体加固

- **源码锚点**：`NotificationOperations.java#L17-L120`、`NotificationChannelRegistry.java#L59-L140`、`AlertStormSuppressor.java#L43,L71-L122,L266-L323`、`NotificationRateLimitProperties.java#L24-L64`、`WeComPayloadBuilder.java#L143-L183`、`DingTalkPayloadBuilder.java#L115-L119`、`WeComMarkdownSanitizer.java#L32-L92`
- **期望通用改造**：① 新增直传 `NotificationChannel` 的 `send`/`sendAsync` 重载（支撑未落库测试发信）；② 注册表静/动分离 + `BoundedLruMap` + TTL + `RedisNotificationChannelEvictBroadcaster`；③ 基于 Redis 的分布式 `AlertStormSuppressor` 选项；④ 省略无按钮卡片假官网 URL、增强 `<@all>` 过滤。
- **关联议题**：[`atengk/ateng-boot#1225`](https://github.com/atengk/ateng-boot/issues/1225)（服务 `ext-message`）
- **核实状态**：- [x] `ateng-boot dev` 已实现并关闭 Issue（[`atengk/ateng-boot#1225`](https://github.com/atengk/ateng-boot/issues/1225)，提交 `3a9c1ee4`，已刷新至本地 `1.2.2-SNAPSHOT`；已随 `v1.2.2` 正式发布并锁版 `1.2.2`）

### [B59] 高优先级（第二阶段 Wave 3 / Spec 8D 强前置 · `ateng-boot v1.2.2` 已正式锁版）：`ateng-boot-sms` 新增 `sendWithChannel`、放行纯 DB `prod` 启动及分 `scope` 日预算

- **源码锚点**：`SmsTemplate.java#L1161-L1177`、`AtengSmsAutoConfiguration.java#L329-L359`、`RedisDailyBudgetBreaker.java#L25,L71-L90`
- **期望通用改造**：① 新增 `SmsTemplate#sendWithChannel(SmsChannel, SmsRequest)` 临时渠道试发；② 修复 `validateProductionSmsSafety`，在存在 `SmsChannelProvider` Bean 且未开 `sandbox`/`allowMock` 时允许 `prod` 零静态 YAML 渠道启动；③ `DailyBudgetBreaker` 支持按 `scope` 隔离租户/渠道日预算。
- **关联议题**：[`atengk/ateng-boot#1226`](https://github.com/atengk/ateng-boot/issues/1226)（服务 `ext-message`）
- **核实状态**：- [x] `ateng-boot dev` 已实现并关闭 Issue（[`atengk/ateng-boot#1226`](https://github.com/atengk/ateng-boot/issues/1226)，提交 `cef8c88d` / `7c25f36b`，已刷新至本地 `1.2.2-SNAPSHOT`；已随 `v1.2.2` 正式发布并锁版 `1.2.2`）

### [B60] 中/高优先级（第二阶段 Wave 3 / Spec 8D · `ateng-boot v1.2.2` 已正式锁版）：`ateng-boot-mail` 动态注册表补齐 TTL 与 Redis Pub/Sub 集群驱逐广播

- **源码锚点**：`MailAccountRegistry.java#L54-L88`、`MailAccountEvictListener.java#L36-L49`
- **期望通用改造**：为 `MailAccountRegistry` 动态 LRU 条目补充可配 TTL 淘汰，并对称补齐 `RedisMailAccountEvictBroadcaster`（带 `nodeId` 防回环），保障集群更新邮箱凭据热失效。
- **关联议题**：[`atengk/ateng-boot#1227`](https://github.com/atengk/ateng-boot/issues/1227)（服务 `ext-message`）
- **核实状态**：- [x] `ateng-boot dev` 已实现并关闭 Issue（[`atengk/ateng-boot#1227`](https://github.com/atengk/ateng-boot/issues/1227)，提交 `24c079b3` / `7c25f36b`，已刷新至本地 `1.2.2-SNAPSHOT`；已随 `v1.2.2` 正式发布并锁版 `1.2.2`）

### [B61] 低/中优先级（第二阶段 Wave 3 / Spec 8D · `ateng-boot v1.2.2` 已正式锁版）：发信探针 `ignore-when-empty` 与 `EncryptTypeHandler` `failOnDecryptError`

- **源码锚点**：`AtengHealthAutoConfiguration.java#L252-L291`、`SmsSafeHealthIndicator.java#L29-L31`、`MailSafeHealthIndicator.java#L24-L26`、`EncryptTypeHandler.java`
- **期望通用改造**：新增 opt-in `ignore-when-empty` 使纯动态模式空静态表健康探针返回 `UP`（附 `mode=dynamic-only`）；`EncryptTypeHandler` 新增 opt-in `failOnDecryptError` 在多节点加密密钥错配时快速显式抛错。
- **关联议题**：[`atengk/ateng-boot#1228`](https://github.com/atengk/ateng-boot/issues/1228)（服务 `ext-message`）
- **核实状态**：- [x] `ateng-boot dev` 已实现并关闭 Issue（[`atengk/ateng-boot#1228`](https://github.com/atengk/ateng-boot/issues/1228)，提交 `1f7c733b` / `b9385cc1`，已刷新至本地 `1.2.2-SNAPSHOT`；已随 `v1.2.2` 正式发布并锁版 `1.2.2`）

### [B62] 高优先级（第二阶段 Wave 3 P1 / Spec 9D 前置 · `ateng-boot v1.2.2` 已正式锁版）：新建轻量持久化审批工作流引擎 `ateng-boot-workflow`

- **涉及组件 / 模块**：新建 `ateng-boot-workflow`（纳入 `ateng-boot-dependencies` / `ateng-boot-bom`，新增 `WorkflowResultCode` `65001 ~ 65999`）
- **核心通用能力定位**：原生面向 JSON 流程图与 JSON Schema 表单的自研轻量审批引擎（严禁引入 Flowable/Activiti/Camunda/Warm-Flow 与完整 BPMN 2.0 XML）；涵盖不可变发布版本、7 类核心节点（`START`/`USER_TASK` 单人・或签・会签/`CC_TASK`/`EXCLUSIVE_GATEWAY`/`PARALLEL_GATEWAY` 令牌汇聚/`SERVICE_TASK`/`END`）与 7 类核心动作、内置零反射纯 Java 结构化条件树 DSL、`@Version` 条件原子更新 + 可选短锁防并发竞态、默认 `ateng-boot-mybatis-plus` 仓储 SPI 与可配 `table-prefix`（默认 `wf_`）及双库对称 `MEDIUMTEXT`/`TEXT`。
- **关联议题**：[`atengk/ateng-boot#1233`](https://github.com/atengk/ateng-boot/issues/1233)（服务 `ext-workflow`，关联 [Wave 3 P1 蓝图](./phase2-wave3-p1-extensions-blueprint.md)）
- **准入纪律**：遵循 [ADR-0004](../adr/0004-foundation-driven-framework-coevolution.md) 与 [底层零补丁 SOP](../agents/foundation-first-gate.md)，**严禁在 `ateng-solid-ext-workflow` 上层自写引擎或引入重型第三方 BPMN 框架**。
- **核实状态**：- [x] `ateng-boot dev` 已实现并关闭 Issue（[`atengk/ateng-boot#1233`](https://github.com/atengk/ateng-boot/issues/1233)，提交 `8295b894..a3c05d60`，已无痕刷新至本地 `1.2.2-SNAPSHOT`；已随 `v1.2.2` 正式发布并锁版 `1.2.2`）

### [B63] 高优先级（第二阶段 Wave 3 P1 / Spec 9B 前置 · `ateng-boot v1.2.2` 已正式锁版）：新建轻量显式对象级变更 Diff Starter `ateng-boot-audit-diff`

- **涉及组件 / 模块**：新建 `ateng-boot-audit-diff`（纳入 `ateng-boot-dependencies` / `ateng-boot-bom`，新增 `AuditDiffResultCode` `66001 ~ 66999`）
- **核心通用能力定位**：纯 Java / Spring 轻量对象 Diff 与脱敏底座 Starter（仅强依赖 `ateng-boot-core` + `spring-boot-autoconfigure`，可选 `spring-tx`，零 ORM / 零 HTTP / 零建表 DDL）；提供 `@DiffObject`/`@DiffField`/`@DiffIgnore` 与编程式 `AuditDiffEngine`、高精度数值与集合差集对比、`IBaseEnum` + `DiffDictResolver` 双存、三道 Fail-Safe 敏感防线（`@FieldSensitive` 脱敏 + `@FieldEncrypt`/口令熔断 `***[ENCRYPTED_CHANGED]` + `DiffFieldRedactor` 动态遮蔽）、截断防爆护栏与主线程快照 + `afterCommit` + `AsyncContext.wrap` 异步分发 SPI。
- **关联议题**：[`atengk/ateng-boot#1234`](https://github.com/atengk/ateng-boot/issues/1234)（服务 `ext-audit-diff`，关联 [Wave 3 P1 蓝图](./phase2-wave3-p1-extensions-blueprint.md)）
- **准入纪律**：**严禁修改 `sys_oper_log` 表结构或复用 `ateng-boot-mybatis-plus` 既有的全表 SQL 自动拦截 `@AuditChange`**。
- **核实状态**：- [x] `ateng-boot dev` 已实现并关闭 Issue（[`atengk/ateng-boot#1234`](https://github.com/atengk/ateng-boot/issues/1234)，提交 `8e875601..c67a5eac`，已无痕刷新至本地 `1.2.2-SNAPSHOT`；已随 `v1.2.2` 正式发布并锁版 `1.2.2`）

### [B64] 高优先级（第二阶段 Wave 3 P1 / Spec 9C 前置 · `ateng-boot v1.2.2` 已正式锁版）：新建纯 JDK 21 OAuth 2.0 / OIDC 1.0 Core 授权服务器 Starter `ateng-boot-oauth2-server`

- **涉及组件 / 模块**：新建 `ateng-boot-oauth2-server`（纳入 `ateng-boot-dependencies` / `ateng-boot-bom`，新增 `OAuth2ServerResultCode` `67001 ~ 67999`）
- **核心通用能力定位**：基于纯 JDK 21 + `ateng-boot-core` + Redis Lua 实现轻量 RFC 6749/7636/7009 & OIDC 1.0 Core 引擎（零 Nimbus/BouncyCastle 重依赖、不魔改 `sa-token-oauth2`），覆盖 `Authorization Code + PKCE S256`、`Refresh Token` 一次一密轮换 + Reuse Detection + Scope 只缩不扩、`Client Credentials`、Discovery、`RS256` 多密钥 JWKS、`id_token`、UserInfo、Revoke、RP-Initiated Logout、零通配严格 `redirect_uri` 校验，以及支持无库跨进程远端校验/代签的 SPI 体系。
- **关联议题**：[`atengk/ateng-boot#1235`](https://github.com/atengk/ateng-boot/issues/1235)（服务 `ext-sso-server`，关联 [Wave 3 P1 蓝图](./phase2-wave3-p1-extensions-blueprint.md)）
- **准入纪律**：**严禁在 `ateng-solid` 上层强套魔改 `sa-token-oauth2` 或降级 `id_token` 至 `HS256`**。
- **核实状态**：- [x] `ateng-boot dev` 已实现并关闭 Issue（[`atengk/ateng-boot#1235`](https://github.com/atengk/ateng-boot/issues/1235)，提交 `695f6a1d..5c916f7a`，已无痕刷新至本地 `1.2.2-SNAPSHOT`；已随 `v1.2.2` 正式发布并锁版 `1.2.2`）

### [B65] 极高优先级 / 阻断（第二阶段 Wave 3 P1 / Spec 9A 前置 · `ateng-boot v1.2.2` 已正式锁版）：`ateng-boot-mybatis-plus` 注册 `DataPermissionAsyncContextSnapshotProvider` 透传数据权限深度上下文

- **源码锚点**：`ateng-boot-mybatis-plus/.../context/DataPermissionContextHolder.java`、`AtengMybatisPlusAutoConfiguration.java`、`ateng-boot-core/.../context/AsyncContext.java`
- **期望通用改造**：新增并自动注册 `DataPermissionAsyncContextSnapshotProvider`（实现 `AsyncContextSnapshotProvider`），在 `AsyncContext.wrap` 跨线程调度时精确捕获、恢复与 `finally` 还原 `IGNORE_DEPTH` 与 `SUPER_ADMIN_DEPTH`，彻底修复切租户异步 `@DataScope` 查询丢失超管/免检态静默查空 0 行缺陷。
- **关联议题**：[`atengk/ateng-boot#1236`](https://github.com/atengk/ateng-boot/issues/1236)（服务 `ext-task-center` 等全仓异步数据权限场景）
- **核实状态**：- [x] `ateng-boot dev` 已实现并关闭 Issue（[`atengk/ateng-boot#1236`](https://github.com/atengk/ateng-boot/issues/1236)，提交 `b2b54eaf`，已无痕刷新至本地 `1.2.2-SNAPSHOT`；已随 `v1.2.2` 正式发布并锁版 `1.2.2`）

### [B66] 高优先级（第二阶段 Wave 3 P1 / Spec 9A 前置 · `ateng-boot v1.2.2` 已正式锁版）：`ateng-boot-excel` 增强流式导出取消探针、物理行号流式回调与抗 OOM 差错导出辅助

- **源码锚点**：`StreamingPageExportTemplate.java#L427-L520`、`BatchValidationListener.java#L225-L263`、`ExcelUtil.java#L1513-L1623`、`ExcelFeedbackUtil.java#L42-L107`
- **期望通用改造**：① `StreamingPageExportTemplate` 新增可选 `cancelledChecker` 批间停写；② `BatchValidationListener` / `ExcelUtil` 流式回调重载暴露 1-based `ExcelRowData<T>`、进度回调与 `hasNext()` 实时取消探针；③ 新增抗 OOM 流式差错导出辅助（规避大文件全量 DOM 爆堆，保持原批注方法向后兼容）。
- **关联议题**：[`atengk/ateng-boot#1237`](https://github.com/atengk/ateng-boot/issues/1237)（服务 `ext-task-center`）
- **核实状态**：- [x] `ateng-boot dev` 已实现并关闭 Issue（[`atengk/ateng-boot#1237`](https://github.com/atengk/ateng-boot/issues/1237)，提交 `8b8b3205`，已无痕刷新至本地 `1.2.2-SNAPSHOT`；已随 `v1.2.2` 正式发布并锁版 `1.2.2`）

### [B67] 中/高优先级（第二阶段 Wave 3 P1 / Spec 9A 前置 · `ateng-boot v1.2.2` 已正式锁版）：`ateng-boot-storage` 新增可配置前缀对象 TTL 过期清理调度

- **源码锚点**：`StorageChunkCleaner.java#L18-L140`、`StorageProperties.java`、`StorageOperations.java#L515-L536`
- **期望通用改造**：对齐 `StorageChunkCleaner` 调度治理，支持多组 `{ prefix, maxAge }` 可配置前缀生命周期清理，`LocalDriver`/`S3Driver` 语义一致且强校非根防误删。
- **关联议题**：[`atengk/ateng-boot#1238`](https://github.com/atengk/ateng-boot/issues/1238)（服务 `ext-task-center`）
- **核实状态**：- [x] `ateng-boot dev` 已实现并关闭 Issue（[`atengk/ateng-boot#1238`](https://github.com/atengk/ateng-boot/issues/1238)，提交 `56f7c285`，已无痕刷新至本地 `1.2.2-SNAPSHOT`；已随 `v1.2.2` 正式发布并锁版 `1.2.2`）

### [B68] 高优先级（第二阶段 Wave 3 P1 / Spec 9C·9D 共用前置 · `ateng-boot v1.2.2` 已正式锁版）：`ateng-boot-core` 增强 `SpelUtil` 只读 `MapAccessor`/ReDoS 护栏与 `RsaUtil` JWK/`kid` 导出

- **源码锚点**：`SpelUtil.java`、`RsaUtil.java#L33-L220`
- **期望通用改造**：① `SpelUtil` 在保留只读防 RCE 基线上增量支持只读 `MapAccessor`、长度上限（`512`）、AST 深度限制与禁用 `.matches(...)` 防 ReDoS；② `RsaUtil` 增补标准无符号大端序 Base64URL `n`/`e` 导出（去符号前导零）及 RFC 7638 JWK SHA-256 Thumbprint（`kid`）计算工具。
- **关联议题**：[`atengk/ateng-boot#1239`](https://github.com/atengk/ateng-boot/issues/1239)（服务 `ext-workflow` 与 `ext-sso-server`）
- **核实状态**：- [x] `ateng-boot dev` 已实现并关闭 Issue（[`atengk/ateng-boot#1239`](https://github.com/atengk/ateng-boot/issues/1239)，提交 `965b1c93` / `03a63c78`，已无痕刷新至本地 `1.2.2-SNAPSHOT`；已随 `v1.2.2` 正式发布并锁版 `1.2.2`）

### [B69] 高优先级（第二阶段 Wave 3 P1 / Spec 9B 前置 · `ateng-boot v1.2.2` 已正式锁版）：`ateng-boot-web` `OperateLogAspect#dispatchLog` 异步提交包裹 `AsyncContext.wrap`

- **源码锚点**：`OperateLogAspect.java#L269-L284`、`AsyncContext.java`
- **期望通用改造**：`OperateLogAspect#dispatchLog` 提交 `safeStore(logModel)` 时显式包裹 `AsyncContext.wrap(...)`，确保自定义未挂载 `TaskDecorator` 线程池仍能完整保留 `MDC("traceId")`、用户与租户上下文。
- **关联议题**：[`atengk/ateng-boot#1240`](https://github.com/atengk/ateng-boot/issues/1240)（服务 `ext-audit-diff`）
- **核实状态**：- [x] `ateng-boot dev` 已实现并关闭 Issue（[`atengk/ateng-boot#1240`](https://github.com/atengk/ateng-boot/issues/1240)，提交 `6b965d32`，已无痕刷新至本地 `1.2.2-SNAPSHOT`；已随 `v1.2.2` 正式发布并锁版 `1.2.2`）

### [B70] 高优先级（第二阶段 Wave 3 P1 / Spec 9C 前置 · `ateng-boot v1.2.2` 已正式锁版）：`ateng-boot-satoken` `SaTokenExceptionHandler` 新增协议路径豁免策略

- **源码锚点**：`SaTokenExceptionHandler.java#L32-L135`、`SaTokenProperties.java`
- **期望通用改造**：允许配置协议豁免路径列表，命中时透传原生异常交由对应标准 HTTP 协议处理器响应，防止全局包装器将 `/oauth2/**` 标准 HTTP `400`/`401` 覆写为 HTTP `200` `Result.fail`。
- **关联议题**：[`atengk/ateng-boot#1241`](https://github.com/atengk/ateng-boot/issues/1241)（服务 `ext-sso-server`）
- **核实状态**：- [x] `ateng-boot dev` 已实现并关闭 Issue（[`atengk/ateng-boot#1241`](https://github.com/atengk/ateng-boot/issues/1241)，提交 `3b5537f6`，已无痕刷新至本地 `1.2.2-SNAPSHOT`；已随 `v1.2.2` 正式发布并锁版 `1.2.2`）

### [B71] 高优先级（第二阶段 Wave 3 P1 / Spec 9C 前置 · `ateng-boot v1.2.2` 已正式锁版）：`ateng-boot-oauth2-server` `OAuth2IdTokenVerifier` 与 `handleLogout` 透传可选 `tenant_id` 声明修复跨租户客户端漏吊销

- **源码锚点**：`ateng-boot-oauth2-server/.../store/RedisOAuth2TokenStore.java#L607-L611`、`.../support/OAuth2IdTokenVerifier.java#L143-L191`、`.../template/OAuth2ServerTemplate.java#L1141-L1157`
- **问题描述与期望通用改造**：`RedisOAuth2TokenStore#subjectFamiliesKey` 按 `(tenantId, subjectId)` 分桶索引令牌家族；当共享/跨租户客户端（`client.tenantId` 为默认全局租户或 `null`）为业务租户 `T` 下用户签发令牌后，匿名 `GET/POST /oauth2/logout?id_token_hint=<jws>` 因 `VerifiedIdTokenHint` 未提取可选 `tenant_id` 声明，导致 `handleLogout` 误用 `targetClient.getTenantId()` 检索并漏吊销活跃令牌家族。期望：① 支持可配租户声明键名（默认 `tenant_id`）并在 `VerifiedIdTokenHint` 增补可选 `tenantId` 字段（兼容字符串/数值型 Claim，保留既有 4 参构造）；② `handleLogout` 按 `currentSubject.tenantId` > `verifiedHint.tenantId` > `targetClient.tenantId` > `TenantContextHolder.getTenantId()` 优先级定位租户桶；③ 补齐跨租户 `TARGET_CLIENT` 与 `ALL_CLIENTS` 回归单测。
- **关联议题**：[`atengk/ateng-boot#1254`](https://github.com/atengk/ateng-boot/issues/1254)（服务 `ext-sso-server`，关联 [Wave 3 P1 蓝图](./phase2-wave3-p1-extensions-blueprint.md) 与 [Spec 9C](./phase2-wave3-spec9c-sso-server.md)）
- **准入纪律**：遵循 [ADR-0004](../adr/0004-foundation-driven-framework-coevolution.md) 与 [底层零补丁 SOP](../agents/foundation-first-gate.md)，**严禁在上层魔改覆盖 `OAuth2LogoutEndpoint`、自写 `OAuth2ServerTemplate` 包装补丁或编写旁路 Redis 扫描清理脚本绕过**。
- **核实状态**：- [x] `ateng-boot dev` 已实现并关闭 Issue（[`atengk/ateng-boot#1254`](https://github.com/atengk/ateng-boot/issues/1254)，提交 `1ab2f20b`；已于隔离副本无痕刷新至本地 `1.2.2-SNAPSHOT` 并经 `javap` 验真 `VerifiedIdTokenHint.tenantId` 与 `LogoutProperties.tenantClaimName`，已随 `v1.2.2` 正式发布并锁版 `1.2.2`）

### [B72] 高优先级（第二阶段 Wave 3 P1 / Spec 9D 前置 · `ateng-boot v1.2.2` 已正式锁版）：`ateng-boot-workflow` 补充 `WorkflowEdge.properties` 扩展属性与 `FieldPermissionGuard` 数组行级二级权限

- **源码锚点**：`ateng-boot-workflow/.../model/graph/WorkflowEdge.java#L20-L65`、`.../core/FieldPermissionGuard.java#L53-L95`
- **问题描述与期望通用改造**：
  1. `WorkflowNode` 已携带 `Map<String, Object> properties` 扩展元数据，而 `WorkflowEdge` 缺少 `properties` 字段，导致可视化流程图设计器（如 `@atengk/flow-vue`）导出的边折线拐点 `pointsList` 与标签偏移坐标 `text.{x,y}` 在落库与快照序列化时被静默丢弃，削弱纯 SVG 只读预览保真度；期望在 `WorkflowEdge` 增加可选 `Map<String, Object> properties = new LinkedHashMap<>()`（100% 向后兼容）；
  2. `FieldPermissionGuard#applyAndValidate` 当前仅对顶层 `merged.get(fieldName)` 做键值查找。当节点权限矩阵配置子表二级列权限（如 `items.unitPrice: READONLY` 或 `items.amount: REQUIRED`，对应前端 `AtengSubForm` 列权限）时，一方面 `REQUIRED` 因顶层无点号键而误报缺失（`65023`），另一方面传入 `items: [{ unitPrice: 999 }]` 数组可完全绕过 `READONLY`/`HIDDEN` 写保护（若修改原有行或新增行）。期望在 `FieldPermissionGuard` 增补标准点路径数组二级列权限识别：对 `<collectionKey>.<childKey>` 的 `READONLY`/`HIDDEN` 禁止在 `incomingDelta` 中篡改或注入（`REJECT` 抛 `65022`，`IGNORE` 剥离，保留既有行原始列值），并对合并后非空/必填集合中的每一行校验子列 `REQUIRED`（缺漏抛 `65023`），同时提供按节点权限矩阵剥离顶层及集合行内 `HIDDEN` 字段的辅助方法，补齐单元回归测试。
- **关联议题**：[`atengk/ateng-boot#1255`](https://github.com/atengk/ateng-boot/issues/1255)（服务 `ext-workflow`，关联 [Wave 3 P1 蓝图](./phase2-wave3-p1-extensions-blueprint.md) 与 [Spec 9D](./phase2-wave3-spec9d-workflow.md)）
- **准入纪律**：遵循 [ADR-0004](../adr/0004-foundation-driven-framework-coevolution.md) 与 [底层零补丁 SOP](../agents/foundation-first-gate.md)，**严禁在上层把边坐标借壳写入 `START` 节点或放弃 `subform.childField` 二级列权限防篡改，且未经用户明确确认严禁直接修改外部 `ateng-boot` 仓库源码**。
- **核实状态**：- [x] `ateng-boot dev` 已实现（[`atengk/ateng-boot#1255`](https://github.com/atengk/ateng-boot/issues/1255)，提交 `e997c440`，`#1255` 已确认 `CLOSED`；已于隔离副本无痕刷新至本地 `1.2.2-SNAPSHOT` 并经 `javap` 验真 `WorkflowEdge.properties`、`FieldPermissionGuard.stripHiddenFields` 及 `WorkflowTemplate.{stripHiddenFields,getTaskVisibleFormData,getInstanceVisibleFormData}`，已随 `v1.2.2` 正式发布并锁版 `1.2.2`）

### [B73] 高优先级（第二阶段 Wave 3 P2 / Spec 10C 核心前置 · `ateng-boot v1.2.2` 已正式锁版）：新建纯技术动态国际化 Starter `ateng-boot-i18n`

- **涉及组件 / 模块**：新建 `ateng-boot-i18n`（纳入 `ateng-boot` / `ateng-boot-bom` / `ateng-boot-all`，新增 `I18nResultCode` `68001 ~ 68999`）
- **核心通用能力定位**：强依赖仅 `ateng-boot-core` + `spring-boot-autoconfigure`（`spring-web`/`ateng-boot-web`/`spring-data-redis`/`ateng-boot-redis`/`jakarta.validation` 可选），零 DB/业务表耦合。包含 `I18nMessageLoader` 与 `I18nScopeResolver` SPI（支持多租户回退链 `["tenantId", "0"]` 而不知晓租户概念）、`DynamicMessageSource`（L1 本地受控缓存 + 可选 Redis L2 Hash + 父级静态 `MessageSource` 回退 + ETag 摘要 + **无 Redis 或 Redis 抖动自动平滑降级**）、`AtengLocaleResolver`（标签归一化、白名单与回退链）、`I18nInvalidationBroadcaster`（含 `instanceId` 回环过滤）与 `ErrorMessageResolver` SPI。
- **关联议题**：[`atengk/ateng-boot#1257`](https://github.com/atengk/ateng-boot/issues/1257)（拆分交付单 `#1271`~`#1274`，服务 `ext-i18n`，关联 [Wave 3 P2 蓝图](./phase2-wave3-p2-extensions-blueprint.md)）
- **准入纪律**：**严禁在上层修改 `sys_menu`/`sys_dict_data` DDL 或在 `ateng-boot-i18n` 写死具体业务表名**。
- **核实状态**：- [x] `ateng-boot dev` 已实现并关闭 Issue（[`atengk/ateng-boot#1257`](https://github.com/atengk/ateng-boot/issues/1257)、`#1271`~`#1274`，提交 `dc75cf5f` / `4a22356f` / `3d1a2e9f` / `1976d97f` / `de06830e`；已于隔离副本无痕刷新至本地 `1.2.2-SNAPSHOT` 并经 `javap` 验真 `DynamicMessageSource`/`I18nMessageLoader`/`I18nScopeResolver`/`AtengLocaleResolver`/`DynamicErrorMessageResolver`/`I18nResultCode` 及 `ateng-boot-bom` 收录，已随 `v1.2.2` 正式发布并锁版 `1.2.2`）

### [B74] 高优先级（第二阶段 Wave 3 P2 / Spec 10C 前置 · `ateng-boot v1.2.2` 已正式锁版）：`ateng-boot-core` 补齐 `LocaleAsyncContextSnapshotProvider`、`ACCEPT_LANGUAGE` 常量与 `BusinessException` 可选 `messageKey`/`args` 载体

- **源码锚点**：`AsyncContext.java#L14-L23,#L181-L241,#L266-L284`、`MessageHeaderConstants.java#L18-L43`、`BusinessException.java#L23-L40,#L90-L96,#L150-L168`、`IResultCode.java#L11-L25`
- **期望通用改造**：① 注册 `LocaleAsyncContextSnapshotProvider` 随 `AsyncContext.wrap` 捕获/恢复 `LocaleContextHolder`；② `MessageHeaderConstants` 新增 `ACCEPT_LANGUAGE = "Accept-Language"`；③ `BusinessException` 增量携带可选 `messageKey`/`Object[] args` 与 `customMessage` 标记（100% 向后兼容）。
- **关联议题**：[`atengk/ateng-boot#1258`](https://github.com/atengk/ateng-boot/issues/1258)（服务 `ext-i18n`）
- **核实状态**：- [x] `ateng-boot dev` 已实现并关闭 Issue（[`atengk/ateng-boot#1258`](https://github.com/atengk/ateng-boot/issues/1258)，提交 `6e40bdc6`；已于隔离副本无痕刷新至本地 `1.2.2-SNAPSHOT` 并经 `javap` 验真 `LocaleAsyncContextSnapshotProvider` 与 `BusinessException.{getMessageKey,getArgs,isCustomMessage}`，已随 `v1.2.2` 正式发布并锁版 `1.2.2`）

### [B75] 高优先级（第二阶段 Wave 3 P2 / Spec 10C 前置 · `ateng-boot v1.2.2` 已正式锁版）：`ateng-boot-web` `GlobalExceptionHandler` 挂载可选 `ErrorMessageResolver` SPI 且 `EnumDictionaryRegistry` 支持按语种清理与刷新事件

- **源码锚点**：`GlobalExceptionHandler.java#L62-L64,#L107-L165,#L198-L263,#L510`、`EnumDictionaryRegistry.java#L43-L59,#L80-L83,#L133,#L158,#L278-L347`
- **期望通用改造**：① `GlobalExceptionHandler` 通过 `ObjectProvider<ErrorMessageResolver>` 可选翻译基于 `IResultCode`（且未传入自定义覆写文案）或显式 `i18n:` 键及 Bean Validation 异常，保留自定义动态拼接文案防误改写；② `EnumDictionaryRegistry` 暴露 `clearLocalizedCache()` / `clearLocalizedCache(Locale)` 并监听通用失效事件实现枚举热刷新。
- **关联议题**：[`atengk/ateng-boot#1259`](https://github.com/atengk/ateng-boot/issues/1259)（服务 `ext-i18n`）
- **核实状态**：- [x] `ateng-boot dev` 已实现并关闭 Issue（[`atengk/ateng-boot#1259`](https://github.com/atengk/ateng-boot/issues/1259)，提交 `34d45c00`；已于隔离副本无痕刷新至本地 `1.2.2-SNAPSHOT` 并经 `javap` 验真 `ErrorMessageResolver` 与 `EnumDictionaryRegistry.clearLocalizedCache`，已随 `v1.2.2` 正式发布并锁版 `1.2.2`）

### [B76] 极高优先级 / 阻断（第二阶段 Wave 3 P2 / Spec 10A 前置 · `ateng-boot v1.2.2` 已正式锁版）：`ateng-boot-pay` `NamedMerchantRegistry` 支持 `PayMerchantConfigProvider` 动态懒加载、按键热驱逐与禁默认商户回退开关

- **源码锚点**：`NamedMerchantRegistry.java#L38-L247`、`WechatPayTemplate.java#L160,#L296-L299,#L3192-L3198`、`AlipayTemplate.java#L87,#L1834-L1857`、`WechatAutoCertificateManager.java#L173-L298`、`PayKeyLoader.java#L51,#L277-L309`
- **期望通用改造**：① `NamedMerchantRegistry` 新增 `PayMerchantConfigProvider` 懒加载 SPI、`unregister`/`evict(key)` 与可选 `fallbackToDefault = false` 开关（消除缺失/停用商户回退默认商户引发的跨租户收款串账隐患）；② `WechatPayTemplate`/`AlipayTemplate`/`WechatAutoCertificateManager`/`PayKeyLoader` 支持按键热驱逐及客户端/平台证书下载任务热重建。
- **关联议题**：[`atengk/ateng-boot#1260`](https://github.com/atengk/ateng-boot/issues/1260)（服务 `ext-pay`）
- **准入纪律**：**严禁在上层长期绕过 `NamedMerchantRegistry` 缓存或放任未命中回退默认商户**。
- **核实状态**：- [x] `ateng-boot dev` 已实现并关闭 Issue（[`atengk/ateng-boot#1260`](https://github.com/atengk/ateng-boot/issues/1260)，提交 `4fd3cbfb` / `502a8e72`；已于隔离副本无痕刷新至本地 `1.2.2-SNAPSHOT` 并经 `javap` 验真 `PayMerchantConfigProvider` 与 `NamedMerchantRegistry.{unregister*,evict*}`，已随 `v1.2.2` 正式发布并锁版 `1.2.2`）

### [B77] 中/高优先级（第二阶段 Wave 3 P2 / Spec 10A 前置 · `ateng-boot v1.2.2` 已正式锁版）：`ateng-boot-pay` 隔离回调防重锁商户维度、支持关闭无参默认回调路由、对齐 `CurrencyUtil` 金额尾零校验与补齐异步上下文透传

- **源码锚点**：`PayCallbackHandler.java#L152,#L245,#L266,#L358,#L680,#L727,#L748,#L1005-L1034`、`PayWebhookController.java#L27-L83`、`CurrencyUtil.java#L109-L119`、`PayContextHolder.java#L68-L74`
- **期望通用改造**：① `PayCallbackHandler` 防重锁拼入 `merchantKey` 并在回调结果透出命中 `merchantKey`；② `PayWebhookController` 可关闭无参数默认兜底路由；③ `CurrencyUtil.validateAmount` 对齐 `PayTemplate` 先执行 `stripTrailingZeros()` 再校验 `scale() > 2`；④ 补齐可选 `PayContextSnapshotProvider` 接入 `AsyncContext`。
- **关联议题**：[`atengk/ateng-boot#1261`](https://github.com/atengk/ateng-boot/issues/1261)（服务 `ext-pay`）
- **核实状态**：- [x] `ateng-boot dev` 已实现并关闭 Issue（[`atengk/ateng-boot#1261`](https://github.com/atengk/ateng-boot/issues/1261)，提交 `f9074193` / `502a8e72`；已于隔离副本无痕刷新至本地 `1.2.2-SNAPSHOT` 并经 `javap` 验真 `PayContextSnapshotProvider`，已随 `v1.2.2` 正式发布并锁版 `1.2.2`）

### [B78] 极高优先级 / 性能缺陷（第二阶段 Wave 3 P2 / Spec 10B 前置 · `ateng-boot v1.2.2` 已正式锁版）：`ateng-boot-document` 修复 `DocumentFontResolver` 单文件 `.ttf`/`.otf` 中文字体未子集嵌入缺陷并支持 `WatermarkOptions` 自定义字体路径

- **源码锚点**：`DocumentFontResolver.java#L393-L437`（`loadType0Font#L401,#L404` vs `loadFromTtc#L431`）、`WatermarkOptions.java#L19-L111`、`PdfTemplate.java#L233`
- **期望通用改造**：将单文件 `.ttf`/`.otf` 字体加载的 `embedSubset` 修复为默认 `true`（对齐 `.ttc` 分支，消除每份 PDF 嵌入 5~25MB 全量字体的膨胀缺陷），并为 `WatermarkOptions` 新增可选 `customFontPath` 透传至字体解析；实测追加 `6f60a110` 同步提供显式 `embedSubset` 重载使 AcroForm 表单中文字体立即嵌入 `FontFile2`。
- **关联议题**：[`atengk/ateng-boot#1262`](https://github.com/atengk/ateng-boot/issues/1262)（服务 `ext-document`）
- **核实状态**：- [x] `ateng-boot dev` 已实现并关闭 Issue（[`atengk/ateng-boot#1262`](https://github.com/atengk/ateng-boot/issues/1262)，提交 `e805b7d7` / `6f60a110`；已于隔离副本无痕刷新至本地 `1.2.2-SNAPSHOT` 并经 `javap` 验真 `DocumentFontResolver` 显式 `embedSubset` 重载，已随 `v1.2.2` 正式发布并锁版 `1.2.2`）

### [B79] 高优先级 / 缺陷修复（第二阶段 Wave 3 P2 / Spec 10B 前置 · `ateng-boot v1.2.2` 已正式锁版）：`ateng-boot-document` 修复 `PdfTemplate` 坐标盖章与骑缝章未适配 `CropBox` 与页面旋转角度缺陷并新增关键字忽略大小写选项

- **源码锚点**：`PdfTemplate.java#L610-L678,#L876-L877,#L897,#L1089-L1100`、`PdfRedactionSupport.java`、`KeywordStampOptions.java#L22-L91`
- **期望通用改造**：① `drawStampImageOnPage` 与 `stampCrossPageSeal` 对齐视觉坐标系变换（适配 `CropBox` 与 `90°/180°/270°` `/Rotate`）；② `KeywordStampOptions` 新增 `ignoreCase` 布尔开关（默认 `false` 兼容）；实测追加 `26c34bcf` 修复 `90°/270°` 旋转页文本纵向坐标换算未使用旋转后页高缺陷。
- **关联议题**：[`atengk/ateng-boot#1263`](https://github.com/atengk/ateng-boot/issues/1263)（服务 `ext-document`）
- **核实状态**：- [x] `ateng-boot dev` 已实现并关闭 Issue（[`atengk/ateng-boot#1263`](https://github.com/atengk/ateng-boot/issues/1263)，提交 `78ab3862` / `26c34bcf`；已于隔离副本无痕刷新至本地 `1.2.2-SNAPSHOT`，已随 `v1.2.2` 正式发布并锁版 `1.2.2`）

### [B80] 高优先级 / 安全加固（第二阶段 Wave 3 P2 / Spec 10B 前置 · `ateng-boot v1.2.2` 已正式锁版）：`ateng-boot-document` 加固 `WordTemplate` OOXML Zip 炸弹守卫、`PdfTemplate` 最大页数上限、重加密源口令与 `RedactOptions` 元数据剥离

- **源码锚点**：`WordTemplate.java#L609-L747`、`PdfTemplate.java#L198-L248,#L568-L680,#L934-L978,#L2495-L2526,#L3333-L3337`、`SecurityOptions.java#L20-L98`、`RedactOptions.java`
- **期望通用改造**：① `WordTemplate` 支持可配 `ZipSecureFile` OOXML 膨胀比与条目上限防爆；② `PdfTemplate` 的 `redact` / `addWatermark` / `stampCrossPageSeal` / `split` / `merge` 补齐最大页数上限保护；③ `SecurityOptions` 增源文档打开口令 `password` 供重加密；④ `RedactOptions` 支持剥离 Info/XMP 元数据。
- **关联议题**：[`atengk/ateng-boot#1264`](https://github.com/atengk/ateng-boot/issues/1264)（服务 `ext-document`）
- **核实状态**：- [x] `ateng-boot dev` 已实现并关闭 Issue（[`atengk/ateng-boot#1264`](https://github.com/atengk/ateng-boot/issues/1264)，提交 `e0f5d9d2` / `26c34bcf`；已于隔离副本无痕刷新至本地 `1.2.2-SNAPSHOT`，已随 `v1.2.2` 正式发布并锁版 `1.2.2`）

### [B81] 中优先级（第二阶段 Wave 3 P2 / Spec 10B 前置 · `ateng-boot v1.2.2` 已正式锁版）：`ateng-boot-document` `DocumentConverter` 新增无异常 `isAvailable()` 探测并加固 `GotenbergDocumentConverter`

- **源码锚点**：`DocumentConverter.java#L11-L30`、`DefaultDocumentConverter.java#L17-L32`、`GotenbergDocumentConverter.java#L65-L176`
- **期望通用改造**：① `DocumentConverter` 新增 `isAvailable()` 默认方法（`DefaultDocumentConverter` 覆写返回 `false`）；② `GotenbergDocumentConverter` 校验返回 PDF `maxDocumentSize` 上限、默认 `RestClient` 禁用 HTTP 3xx 自动重定向并新增透传转换参数重载。
- **关联议题**：[`atengk/ateng-boot#1265`](https://github.com/atengk/ateng-boot/issues/1265)（服务 `ext-document`）
- **核实状态**：- [x] `ateng-boot dev` 已实现并关闭 Issue（[`atengk/ateng-boot#1265`](https://github.com/atengk/ateng-boot/issues/1265)，提交 `3740c25b`；已于隔离副本无痕刷新至本地 `1.2.2-SNAPSHOT` 并经 `javap` 验真 `DocumentConverter.isAvailable` 及带 `Map` options 重载，已随 `v1.2.2` 正式发布并锁版 `1.2.2`）

### [B82] 高优先级（第二阶段 Wave 3 P2 / Spec 10D 前置 · `ateng-boot v1.2.2` 已正式锁版）：`ateng-boot-ai` 增强模型与提示词注册表动态懒加载 SPI、TTL/LRU 驱逐回收 `OkHttpClient`、多租户刷新钩子及百炼重排协议适配

- **源码锚点**：`OpenAiModelFactory.java#L59-L293`、`AiModelRegistry.java#L22-L236`、`EmbeddingModelRegistry.java#L24-L161`、`PromptRegistry.java#L1-L429`
- **期望通用改造**：① `AiModelRegistry` / `EmbeddingModelRegistry` 增加懒加载 `Provider` SPI、TTL/LRU 上限与驱逐销毁回调（释放 `OpenAiModelFactory` 创建的 `OkHttpClient` `Dispatcher`/连接池防线程泄漏）；② `OpenAiModelFactory` 增绑定 `ChatModelListener` 与 `ActiveStreamRegistry` 辅助；③ `PromptRegistry` 支持租户维键 `(tenantId, code)` 与失效刷新钩子；④ 拆分追加 `8c578951`（`#1276`）新增 `RerankProtocol` 并集成阿里百炼 `gte-rerank-v2` 原生重排协议适配。
- **关联议题**：[`atengk/ateng-boot#1266`](https://github.com/atengk/ateng-boot/issues/1266)（含拆分子单 `#1275`~`#1278`，服务 `ext-ai`）
- **核实状态**：- [x] `ateng-boot dev` 已实现并关闭对应交付单（[`atengk/ateng-boot#1266`](https://github.com/atengk/ateng-boot/issues/1266)、`#1276`~`#1278`，提交 `8c578951` / `df903569` / `083393be` / `f47b0dd3`；已于隔离副本无痕刷新至本地 `1.2.2-SNAPSHOT` 并经 `javap` 验真 `AiModelProvider` 与 `RerankProtocol`，已随 `v1.2.2` 正式发布并锁版 `1.2.2`）

### [B83] 高优先级 / 缺陷修复（第二阶段 Wave 3 P2 / Spec 10D 前置 · `ateng-boot v1.2.2` 已正式锁版）：`ateng-boot-ai` 修复 `RedisAiQuotaChecker` 键漏拼 `modelName` 串表缺陷并扩展 `userId` 维度与动态策略/结算 SPI

- **源码锚点**：`AiQuotaChecker.java#L1-L64`、`RedisAiQuotaChecker.java#L21-L133`（`buildKey#L129-L132`）、`AiRateLimiter.java#L1-L52`、`RedisAiRateLimiter.java#L29-L147`
- **期望通用改造**：① 修复 `RedisAiQuotaChecker#buildKey` 忽略 `modelName` 导致的计数串表 Bug（可选保留兼容开关）；② `AiQuotaChecker` 与 `AiRateLimiter` 补齐 `userId` 维度与双层额度校验；③ 新增动态 `AiQuotaPolicyResolver`、`AiRateLimitRuleProvider` 与消费结算 `AiUsageSettlementListener` SPI。
- **关联议题**：[`atengk/ateng-boot#1267`](https://github.com/atengk/ateng-boot/issues/1267)（含拆分交付单 `#1275`/`#1279`，服务 `ext-ai`）
- **核实状态**：- [x] `ateng-boot dev` 已实现并关闭对应交付单（[`atengk/ateng-boot#1267`](https://github.com/atengk/ateng-boot/issues/1267)、`#1279`，提交 `7ba6975c` / `f47b0dd3`；已于隔离副本无痕刷新至本地 `1.2.2-SNAPSHOT` 并经 `javap` 验真 `AiQuotaPolicyResolver`，已随 `v1.2.2` 正式发布并锁版 `1.2.2`）

### [B84] 中/高优先级（第二阶段 Wave 3 P2 / Spec 10D 前置 · `ateng-boot v1.2.2` 已正式锁版）：`ateng-boot-ai` 补齐流式动态路由合规护栏/语义缓存/取消结算、兼容 `delta.reasoning_content` 与 SSE 防缓冲头

- **源码锚点**：`DynamicRoutingStreamingChatLanguageModel.java#L30-L194`、`DynamicRoutingChatLanguageModel.java#L40-L253`、`ReasonerTokenExtractor.java#L17-L145`、`SseTokenStreamBridge.java#L46-L608`
- **期望通用改造**：① 流式动态路由模型补齐 `preGuardrail`、`GuardrailedTokenStream`、语义缓存与 `onError`（含客户端取消）部分 Token 结算回调 `recordUsage`；② 兼容独立 `delta.reasoning_content` 推理增量字段；③ `SseTokenStreamBridge` 支持可配 `X-Accel-Buffering: no` 与 `StreamContextHolder` 透传激活流式 `guardrail_replaced` 事件。
- **关联议题**：[`atengk/ateng-boot#1268`](https://github.com/atengk/ateng-boot/issues/1268)（服务 `ext-ai`）
- **核实状态**：- [x] `ateng-boot dev` 已实现并关闭 Issue（[`atengk/ateng-boot#1268`](https://github.com/atengk/ateng-boot/issues/1268)，提交 `fcdeb171` / `f47b0dd3`；已于隔离副本无痕刷新至本地 `1.2.2-SNAPSHOT`，已随 `v1.2.2` 正式发布并锁版 `1.2.2`）

### [B85] 极高优先级 / 安全缺陷（第二阶段 Wave 3 P2 / Spec 10D 前置 · `ateng-boot v1.2.2` 已正式锁版）：`ateng-boot-ai` 修复 `RagIngestionTemplate` 文档查重与删除漏拼 `tenant_id` 安全缺陷并开放 `VectorStoreProvider` / BM25 分片 SPI

- **源码锚点**：`RagIngestionTemplate.java#L158-L215,#L386-L402,#L636-L673`、`VectorStoreFactory.java#L57-L340`、`Bm25KeywordRetriever.java#L37-L522`
- **期望通用改造**：① 修复 `RagIngestionTemplate#checkDocumentHashExists` 与 `#deleteDocument` 漏拼 `tenant_id` 过滤条件的跨租户串联隐患；② 增配单文档字节大小上限防 OOM；③ `VectorStoreFactory` 开放 `VectorStoreProvider` SPI；④ `Bm25KeywordRetriever` 开放分片 `loadAll` / `clearByFilter` 辅助方法。
- **关联议题**：[`atengk/ateng-boot#1269`](https://github.com/atengk/ateng-boot/issues/1269)（服务 `ext-ai`）
- **准入纪律**：**严禁在上层绕过或重写静态无租户隔离的检索入口**。
- **核实状态**：- [x] `ateng-boot dev` 已实现并关闭 Issue（[`atengk/ateng-boot#1269`](https://github.com/atengk/ateng-boot/issues/1269)，提交 `e0066c6e`；已于隔离副本无痕刷新至本地 `1.2.2-SNAPSHOT` 并经 `javap` 验真 `VectorStoreProvider`，已随 `v1.2.2` 正式发布并锁版 `1.2.2`）

### [B86] 中/高优先级（第二阶段 Wave 3 P2 / Spec 10D 前置 · `ateng-boot v1.2.2` 已正式锁版）：`ateng-boot-milvus` 禁用时不抢占主 `EmbeddingStore` 与健康检查，支持 `(collectionName, dimension)` 动态多集合与原生 `tenant_id` `PartitionKey`

- **源码锚点**：`AtengMilvusProperties.java#L21`、`MilvusHealthIndicator.java#L27-L62`、`MilvusLangChain4jAutoConfiguration.java#L29-L43`、`MilvusTemplate.java#L832-L855`
- **期望通用改造**：① `enabled=false` 或 `langchain4j.enabled=false` 时绝不注册 `@Primary EmbeddingStore` 且不令健康探针报 `DOWN`；② 支持按 `(collectionName, dimension)` 动态创建缓存多集合；③ 可选支持将 `tenant_id` 建为原生静态 `PartitionKey` 字段。
- **关联议题**：[`atengk/ateng-boot#1270`](https://github.com/atengk/ateng-boot/issues/1270)（服务 `ext-ai`）
- **核实状态**：- [x] `ateng-boot dev` 已实现并关闭 Issue（[`atengk/ateng-boot#1270`](https://github.com/atengk/ateng-boot/issues/1270)，提交 `d93e459f` / `f47b0dd3`；已于隔离副本无痕刷新至本地 `1.2.2-SNAPSHOT` 并经 `javap` 验真 `MilvusEmbeddingStoreFactory`，已随 `v1.2.2` 正式发布并锁版 `1.2.2`）

---

### [B87] 高优先级 / 缺陷修复（第二阶段 Wave 3 P2 / Spec 10A 对账实测追加）：`ateng-boot-pay` 修复 `PayBillParser` 留空 `defaultCharset` 未自适应 UTF-8 / GBK（CSV/GZIP/ZIP 混编乱码）

- **源码锚点**：`PayBillParser.java#L45-L185`（`parseCsvStream` / `parseGzipStream` / `parseZipStream`）
- **期望通用改造**：① 显式传入 `defaultCharset != null` 时保持严格按调用方指定字符集解析；② `defaultCharset == null` 时以 `O(1)` 内存窗口（`BufferedInputStream` 预读固定字节后 `reset()` + 严格 UTF-8 `CharsetDecoder` 探测及 BOM 识别）对裸 CSV、GZIP 解压流及 ZIP 内各 `.csv` 条目流自适应识别 UTF-8 / GBK；③ ZIP 条目名兼容官方 GBK 归档与 UTF-8 归档。
- **关联议题**：[`atengk/ateng-boot#1280`](https://github.com/atengk/ateng-boot/issues/1280)（服务 `ext-pay` 手工对账上传场景）
- **核实状态**：- [x] `ateng-boot dev` 已实现并关闭 Issue（[`atengk/ateng-boot#1280`](https://github.com/atengk/ateng-boot/issues/1280)，提交 `72c0272a`，`ateng-boot-pay` 232 项全量单测及上层 `ext-pay` 双态双端 E2E 通过；已于隔离副本无痕刷新至本地 `1.2.2-SNAPSHOT` 并经 `javap` 验真 `detectCsvCharset`，已随 `v1.2.2` 正式发布并锁版 `1.2.2`）

---

### [B88] 高优先级 / 缺陷修复（第二阶段 Wave 3 P2 / 全量门禁实测追加）：`ateng-boot-milvus` 将 `MilvusResultCode` 全部 9 个状态码统一迁至 `69001~69009` 独立号段

- **源码锚点**：`MilvusResultCode.java#L18-L58`
- **现状与缺口**：`MilvusResultCode` 原定义的 `40011`（`COLLECTION_ALREADY_EXISTS`）、`40012`（`COLLECTION_NOT_LOADED`）、`40013`（`VECTOR_DIMENSION_MISMATCH`）与已发版 `StorageResultCode` 冲突，其余 `40310`、`40410`、`40411`、`50010~50012` 亦未落入独立模块号段，导致全应用 `ResultCodeSegmentTest.shouldHaveZeroCollisionAcrossSolidAndBoot` 失败。
- **期望通用改造**：将 `MilvusResultCode` 全部 9 个枚举项统一迁移至空闲专属号段 `69001~69009`（`CLIENT_INIT_FAILED` ➔ `69001` 至 `OPERATION_FAILED` ➔ `69009`），并同步更新单元测试。
- **关联议题**：[`atengk/ateng-boot#1281`](https://github.com/atengk/ateng-boot/issues/1281)
- **核实状态**：- [x] `ateng-boot dev` 已实现并关闭 Issue（[`atengk/ateng-boot#1281`](https://github.com/atengk/ateng-boot/issues/1281)，提交 `cf032a79`，`ateng-boot-milvus` 137 项单测全过；已于隔离副本无痕刷新至本地 `1.2.2-SNAPSHOT` 并经 `javap` 验真 `69001~69009`，已随 `v1.2.2` 正式发布并锁版 `1.2.2`）

---

### [B89] 高优先级 / 缺陷修复（第二阶段 Wave 3 P2 / 全量门禁实测追加）：`ateng-boot-excel` 修复 `BatchValidationListener` 静态缓存已关闭 Spring 上下文 `Validator`

- **源码锚点**：`BatchValidationListener.java#L57-L681`
- **现状与缺口**：`BatchValidationListener` 将优先从 `SpringUtil.getBean(Validator.class)` 获取的容器绑定 `Validator`（持有 `SpringConstraintValidatorFactory`）永久写入 `static volatile Validator defaultValidator`；当单 JVM 跑完多个 Spring 上下文导致早期容器被缓存驱逐关闭后，后续 Excel 校验仍沿用已销毁容器，抛出 `NoSuchBeanDefinitionException: ConfigurationClassPostProcessor.importRegistry` 导致业务接口返回 `100005`。
- **期望通用改造**：仅静态缓存与容器无关的纯 JSR-303 兜底 `Validator`；当 `SpringUtil.isInitialized()` 且目标上下文处于活跃态时每次动态从容器获取 `Validator`（已关闭或未注册时平滑降级到兜底校验器），并补充容器关闭/切换回归单测。
- **关联议题**：[`atengk/ateng-boot#1282`](https://github.com/atengk/ateng-boot/issues/1282)
- **核实状态**：- [x] `ateng-boot dev` 已实现并关闭 Issue（[`atengk/ateng-boot#1282`](https://github.com/atengk/ateng-boot/issues/1282)，提交 `cf032a79`，`ateng-boot-excel` 211 项单测全过；已于隔离副本无痕刷新至本地 `1.2.2-SNAPSHOT` 并经 `javap` 验真 `resolveDefaultValidator`/`fallbackValidator`，已随 `v1.2.2` 正式发布并锁版 `1.2.2`）

---

### [B90] 高优先级 / 新建轻量模块（第三阶段 / `Spec 11A` 前置 · `ateng-boot dev` 已闭环并刷新本地 `1.2.3-SNAPSHOT` 就绪）：新建纯 Spring `RestClient` 零重依赖微信小程序协议 Starter `ateng-boot-wechat-mp`

- **目标模块与号段**：`io.github.atengk:ateng-boot-wechat-mp`（不纳入 `ateng-boot-all`，纳入根 POM 与 `ateng-boot-bom`，配套 `ateng-boot-sample-wechat-mp`）；独占非冲突状态码号段 **`WechatMpResultCode`（`70001 ~ 70999`）**。
- **已落地通用能力（一手核实）**：① `WechatMpConfigProvider` SPI + 动静隔离 `WechatMpConfigRegistry`（有界 LRU+TTL 正负缓存、64 分片 Single-Flight `ReentrantLock`、按键/按 `appId` 路由与热驱逐、`fallback-to-default=false` 防串号、`toString()` 永久掩码）+ 内置 `WechatMpConfigEvictBroadcaster`（有 Redis 自动装配 Pub/Sub 集群热驱逐并发布 `WechatMpConfigEvictedEvent`）；② `WechatMpAccessTokenProvider` / `WechatMpAccessTokenStore` 优先接入微信 `POST /cgi-bin/stable_token`，支持 64 分片 `ReentrantLock` + 可选 `StringRedisTemplate` 分布式 Lua 锁与 `force-refresh-cooldown` 冷却保护 + 遇 `40001`/`40014`/`42001` 自动 CAS 代际重刷重试 1 次；③ 22 方法对称门面 `WechatMpTemplate` 涵盖 `code2Session`、`getPhoneNumber`（强校 `watermark.appid`）、`getUnlimitedQrCode`（流式限额 + JSON 双嗅探）、`sendSubscribeMessage` 与受管逃生舱（`postJsonWithAccessToken` / `getWithAccessToken`）；④ JDK `HttpClient` `Redirect.NEVER`、`prod` 非 HTTPS 启动阻断与低基数 Micrometer 指标 `WechatMpMetrics`。
- **关联议题**：[`atengk/ateng-boot#1285`](https://github.com/atengk/ateng-boot/issues/1285)（服务 `ext-member` 与 `ateng-solid-mp`）
- **准入纪律**：**严禁在上层引入 `WxJava` 全家桶或手写临时微信协议补丁**。
- **核实状态**：- [x] `ateng-boot dev` 已闭环实现并关闭 Issue（[`atengk/ateng-boot#1285`](https://github.com/atengk/ateng-boot/issues/1285)，提交 `efcd3673` / `dbb00be6` / `76741a2f` / `07044a85`；已于隔离副本无痕刷新至本地 `1.2.3-SNAPSHOT` 并经 `javap` 验真 `WechatMpTemplate`/`WechatMpConfigProvider`，合入 `main` 前待发正式版锁版）

---

### [B91] 高优先级 / 通用增强（第三阶段 / `Spec 11A` 前置 · `ateng-boot dev` 已闭环并刷新本地 `1.2.3-SNAPSHOT` 就绪）：`ateng-boot-satoken` `SaTokenProperties.TenantProperties` 新增路径级匿名租户头白名单 `allowAnonymousHeaderPaths`

- **源码锚点**：`SaTokenProperties.java`、`AtengSaTokenInterceptor.java`、`AtengSaTokenAutoConfiguration.java`
- **已落地通用改造（一手核实）**：① `SaTokenProperties.TenantProperties` 新增 `List<String> allowAnonymousHeaderPaths`（与 `allowAnonymousHeader` 保持 OR 增量放行，并存时启动期输出 `WARN`）；② `AtengSaTokenInterceptor` 升级匿名租户头路径判定并叠加原始 URI 与 `lookupPath` 路径遍历风险段 Fail-Closed 防卫，在白名单与非白名单匿名分支对称生效，完整保留 `hasAnyActiveLoginSession()` 防绕过、`isValidTenantIdFormat` 与 `TenantHeaderSwitchValidator` 校验；③ 已补齐单测与 `SampleSaTokenAnonymousTenantPathIntegrationTest` 集成测试。
- **关联议题**：[`atengk/ateng-boot#1286`](https://github.com/atengk/ateng-boot/issues/1286)（服务 `/app/**` C 端游客多租户无感路由）
- **准入纪律**：**严禁通过全局开启 `allow-anonymous-header=true` 放宽 `/admin/**` 安全防线，亦严禁在上层自写低优先级拦截器覆写 `TenantContextHolder`**。
- **核实状态**：- [x] `ateng-boot dev` 已闭环实现并关闭 Issue（[`atengk/ateng-boot#1286`](https://github.com/atengk/ateng-boot/issues/1286)，提交 `211b1f8f`；已于隔离副本无痕刷新至本地 `1.2.3-SNAPSHOT` 并经 `javap` 验真 `getAllowAnonymousHeaderPaths`/`setAllowAnonymousHeaderPaths`，合入 `main` 前待发正式版锁版）

---

### [B92] 高优先级 / 通用增强（第四阶段 / `Spec 12A` 前置 · `ateng-boot dev` 已闭环并刷新本地 `1.2.3-SNAPSHOT` 就绪）：`ateng-boot-pay` `UnifiedPayRequest` 新增可选 `appId` 并在 `PayTemplate` 微信收单分支透传覆写

- **源码锚点**：`ateng-boot-pay/.../UnifiedPayRequest.java#L27`、`PayTemplate.java#L100-L117`、`WechatPayRequest.java#L41`、`WechatPayTemplate.java#L442,#L583,#L717,#L847,#L937`
- **已落地通用改造**：在统一收单入参 `UnifiedPayRequest` 增加可选 `appId` 字段并在 `PayTemplate#pay` 微信分支透传至既有 `WechatPayRequest.appId`（由既有 `WechatPayTemplate#resolveAppId` 生效），留空时 100% 向后兼容回退商户默认 `appId`；使同一微信直连商户号 `mchId` 无需重复录入私钥与证书即可同时服务小程序 `JSAPI` 与原生 App `APP` 收单。
- **关联议题**：[`atengk/ateng-boot#1291`](https://github.com/atengk/ateng-boot/issues/1291)（服务第四阶段 `ext-pay` / `ext-mall` 微信 `JSAPI` + `APP` 双端共存）
- **准入纪律**：**严禁在 `ext-pay` 绕过 `PayTemplate` 直接强转内部客户端，亦严禁强制租户重复录入相同私钥的双商户记录兜底**。
- **核实状态**：- [x] `ateng-boot dev` 已闭环实现并关闭 Issue（[`atengk/ateng-boot#1291`](https://github.com/atengk/ateng-boot/issues/1291)，提交 `233071e6`；已于隔离副本无痕刷新至本地 `1.2.3-SNAPSHOT` 并经 `javap` 验真 `UnifiedPayRequest#getAppId`/`setAppId`，合入 `main` 前待发正式版锁版）

---

### [B93] 极高优先级 / 通用增强（第四阶段 / `Spec 12A` 前置 · `ateng-boot dev` 已闭环并刷新本地 `1.2.3-SNAPSHOT` 就绪）：`ateng-boot-social` 补齐微信 App `directExchangeUser`、Apple 登录与令牌吊销适配器及多 `SocialAppConfigProvider` 链式解析

- **源码锚点**：`ateng-boot-social/.../SocialOAuthProvider.java#L82-L105`、`WechatOpenOAuthProvider.java#L29`、`OidcJwsVerifier.java#L32`、`SocialAppFactory.java#L59-L76`
- **已落地通用改造**：① `WechatOpenOAuthProvider` 覆写 `directExchangeUser` 支持移动 App 授权 `code` 跳过 `state`/`redirect_uri` 直换 `openid`/`unionid`/用户资料；② 新增通用 `AppleOAuthProvider`（`providerType = "APPLE"`），基于纯 JDK 17 `OidcJwsVerifier` + `OidcMetadataManager` 验签原生 `identityToken`、支持 `ES256`（`.p8` 私钥）`private_key_jwt` 动态签发 `client_secret`、以 `authorizationCode` 换取 `refresh_token` 并实现 `revokeToken` 调用 Apple `auth/revoke`（支持端点覆盖供离线测试，严禁日志与 `toString()` 泄漏私钥）；③ `SocialAppFactory#getAppConfig` 将单一 `getIfAvailable()` 升级为 `orderedStream()` 链式遍历，消除同进程多业务域配置供给器共存时的 `NoUniqueBeanDefinitionException` 冲突。
- **关联议题**：[`atengk/ateng-boot#1292`](https://github.com/atengk/ateng-boot/issues/1292)（服务第四阶段 `ext-member` 微信 App 登录、Sign in with Apple 对等合规与注销令牌吊销）
- **准入纪律**：**严禁在 `ext-member-storage` 手写临时微信 App HTTP 客户端或复制 JWKS/ES256 验签补丁绕过 `ateng-boot-social`**。
- **核实状态**：- [x] `ateng-boot dev` 已闭环实现并关闭 Issue（[`atengk/ateng-boot#1292`](https://github.com/atengk/ateng-boot/issues/1292)，提交 `ffb0a854`；已于隔离副本无痕刷新至本地 `1.2.3-SNAPSHOT` 并经 `javap` 验真 `WechatOpenOAuthProvider#directExchangeUser`、`AppleOAuthProvider#directExchangeUser`/`revokeToken` 与 `SocialAppFactory`，合入 `main` 前待发正式版锁版）

---

### [B94] 高优先级 / 通用增强（核心加固兼容性联调发现 · `ateng-boot dev` 已闭环并刷新本地 `1.2.3-SNAPSHOT` 就绪）：`ateng-boot-web` `@Idempotent` 自动指纹支持有界流式 `MultipartFile` 内容摘要防重

- **源码锚点**：`ateng-boot-web/.../idempotent/aspect/IdempotentAspect.java`、`IdempotentProperties.java`
- **现状与缺口**：`ateng-boot-web` 加固提交 `d9f854d8` 将 `@Idempotent(key = ...)` SpEL 全面收敛至 `SpelUtil` 只读安全沙箱（正确阻断 `T(...)` 任意类加载防 RCE），但 `IdempotentAspect#shouldSkipFingerprintArg` 仍直接跳过 `MultipartFile` / `MultipartFile[]`，导致文件上传端点（如批量导入）既无法使用 `T(...)` 计算文件内容指纹，也无法直接采用自动请求指纹区分不同文件或同名不同内容文件。
- **已落地通用改造**：① 在 `IdempotentProperties` 新增强类型 `DataSize maxMultipartFingerprintSize`（默认 `4MB`，`0B` 禁用内容摘要，原生 Spring `Validator` 校验非空且非负）；② 在 `IdempotentAspect` 自动请求指纹中纳管 `MultipartFile` / `MultipartFile[]` / 含文件集合：始终拼入规范化 `originalFilename`、`size` 与 `contentType`，在体积未超限时以 8KB 分块有界流式计算 `SHA-256`（超限、设为 `0B` 或读流异常平滑降级为元数据指纹、防 OOM 且不破坏下游读流）；③ 上层 `SysUserImportExportController#importUsers` 已净切为声明式 `@Idempotent(prefix = "user:import:")` 并移除手工 `buildImportIdempotentKey`。
- **关联议题**：[`atengk/ateng-boot#1293`](https://github.com/atengk/ateng-boot/issues/1293)
- **准入纪律**：**严禁在上层移除 `@Idempotent` 改写手写 `IdempotentKeyStore` 锁补丁，亦严禁退化为仅按文件名+体积（丢失租户/用户与同长异内容区分）绕过**。
- **核实状态**：- [x] `ateng-boot dev` 已闭环实现并关闭 Issue（[`atengk/ateng-boot#1293`](https://github.com/atengk/ateng-boot/issues/1293)，提交 `626b93b8`，远端 `Java CI` Run `#52192685259` Java 17 & Java 21 全绿；已于隔离副本无痕刷新本地 `1.2.3-SNAPSHOT`，`ateng-solid-server` `IdempotentMockMvcTest` 全绿，合入 `main` 前待发正式版锁版）

---

### [B95] 极高优先级 / 阻断 Apple 登录与令牌吊销（第四阶段 E2E 实测缺陷 · `ateng-boot dev` 已闭环并刷新本地 `1.2.3-SNAPSHOT` 就绪）：`ateng-boot-social` `AppleOAuthProvider` 签发 `ES256` `client_secret` JWT 须隔离全局 `longToString` 保持 `iat`/`exp` 为 RFC 7519 数字类型

- **源码锚点**：`ateng-boot-social/src/main/java/io/github/atengk/boot/social/provider/AppleOAuthProvider.java`（`#L69-L74`、`#L378-L381`）、`ateng-boot-web/.../autoconfigure/AtengWebAutoConfiguration.java`（`jsonUtilInitializer`）、`ateng-boot-core/.../jackson/ContextualLongToStringSerializer.java`（参照 `ateng-boot-oauth2-server/.../support/OAuth2ProtocolJsonSupport.java#L30`）
- **现状与缺口**：`AppleOAuthProvider#buildClientSecretJwt` 原直接调用 `JsonUtil.toJsonString(header)` / `JsonUtil.toJsonString(claims)` 序列化 `Map` 中的 `long` 型 `iat`/`exp`。引入 `ateng-boot-web` 且启用默认 `ateng.boot.web.long-to-string=true` 时，`AtengWebAutoConfiguration#jsonUtilInitializer` 会执行 `JsonUtil.init(objectMapper)` 替换全局 `JsonUtil.defaultMapper`，导致 `ContextualLongToStringSerializer` 将无 `BeanProperty` 的 `Map` 中 `Long` 值序列化为 JSON 字符串（`"iat":"..."`、`"exp":"..."`），违反 RFC 7519 Section 2（`NumericDate` 必须为 JSON Number）规范，导致严格校核 `typeof payload.exp === 'number'` 的 Apple `/auth/token` 与 `/auth/revoke`（含本地 `e2e/src/mocks/native-app-social-mock-server.ts` 及真实 Apple 服务端）均返回 HTTP 400 并触发 `SocialHttpException`（`127032`）。
- **已落地通用改造**：① 在 `AppleOAuthProvider` 内持有独立不可变的 `private static final ObjectMapper JWT_OBJECT_MAPPER = JsonUtil.createDefaultObjectMapper();`（不开启 `longToString`，不受全局 `JsonUtil.init(...)` 影响）仅用于序列化 JWT header 与 claims；② 在 `AppleOAuthProviderTest` 新增模拟全局 `JsonUtil.init(JsonUtil.createLongToStringObjectMapper())` 的回归单测（`finally` 与 `@AfterEach` 调 `JsonUtil.reset()`），覆盖 `/auth/token` 与 `/auth/revoke` 双链路并断言 `iat`/`exp` 为标准 JSON 整型数值（`JsonNode#isIntegralNumber()`）；③ 在 `ateng-solid-server` `ExtMemberMonolithIntegrationTest` 同步补强对 `/auth/token` 与 `/auth/revoke` 请求体中 `client_secret` JWT `iat`/`exp` 数值类型的严格校验。
- **关联议题**：[`atengk/ateng-boot#1294`](https://github.com/atengk/ateng-boot/issues/1294)（阻塞第四阶段 `monolith/app` 与 `cloud/app` 端到端 Apple 登录/吊销验收）
- **准入纪律**：**严禁在 `ateng-solid-server` 中通过关闭 `long-to-string` 或写代理补丁绕过，亦严禁放宽 `e2e/src/mocks/native-app-social-mock-server.ts` 对 `typeof payload.exp === 'number'` 的严格校验**。
- **核实状态**：- [x] `ateng-boot dev` 已闭环实现并关闭 Issue（[`atengk/ateng-boot#1294`](https://github.com/atengk/ateng-boot/issues/1294)，提交 `2088dd09`，远端 `Java CI` Run `#52407590490` Java 17 & Java 21 全绿；已于隔离 worktree 副本无痕刷新本地 `ateng-boot-social:1.2.3-SNAPSHOT` 并经 `javap` 验真，`ExtMemberMonolithIntegrationTest` 数值断言全绿，合入 `main` 前待发正式版锁版）

---

### [B96] 极高优先级 / 阻断 Cloud 异步跨壳 Dubbo 审计（第四阶段 E2E 实测缺陷 · `ateng-boot dev` 已闭环并刷新本地 `1.2.3-SNAPSHOT` 就绪）：`ateng-boot-core` `LocaleAsyncContextSnapshotProvider` 捕获快照须提前物化延迟 `LocaleContext` 防止异步线程访问已回收 `HttpServletRequest`

- **源码锚点**：`ateng-boot-core/src/main/java/io/github/atengk/boot/core/context/LocaleAsyncContextSnapshotProvider.java`（`SpringLocaleBridge#capture()` / `#capturePrevious()`）、`ateng-cloud-dubbo/src/main/java/io/github/atengk/cloud/dubbo/support/DubboContextHeaderSupport.java#L206-L217`
- **现状与缺口**：Spring MVC `DispatcherServlet#buildLocaleContext(HttpServletRequest)` 默认向 `LocaleContextHolder` 绑定延迟 Lambda（`() -> this.localeResolver.resolveLocale(request)`），闭包持有 Tomcat `RequestFacade`。`LocaleAsyncContextSnapshotProvider#capture()` 原直接保存该 `LocaleContext` 原始引用而未在 HTTP 请求线程提前求值物化。当 HTTP 响应结束、Tomcat 回收 `RequestFacade` 后，异步工作线程（如 `cloud-auth` 经 `AsyncContext.wrap` 投递 Dubbo `RemoteAuditLogService.recordLoginAudit` 时，由 `DubboContextPropagationFilter` ➔ `DubboContextHeaderSupport#resolveCurrentLocaleTag()` 读取 `localeContext.getLocale()`）触发 `java.lang.IllegalStateException: The request object has been recycled and is no longer associated with this facade`，导致微服务跨壳异步登录审计全部失败。
- **已落地通用改造**：① 在 `LocaleAsyncContextSnapshotProvider#capture()` 中对非不可变值类型（即非 `SimpleLocaleContext.class` / `SimpleTimeZoneAwareLocaleContext.class`）的延迟 `LocaleContext` 于父线程立即求值 `getLocale()`（及 `TimeZoneAwareLocaleContext#getTimeZone()`），包装为新的 `SimpleTimeZoneAwareLocaleContext` 或 `SimpleLocaleContext` 彻底切断对 `HttpServletRequest` 的引用；若捕获瞬间源上下文已异常回收则平滑降级返回 `null`；② `capturePrevious()` 保持原样捕获工作线程既有 `LocaleContext` 以便 `restore()` 无损恢复；③ 在 `LocaleAsyncContextSnapshotProviderTest` 与 `AsyncContextTest` 新增模拟已回收延迟 `LocaleContext` / `TimeZoneAwareLocaleContext` 的跨线程回归单测。
- **关联议题**：[`atengk/ateng-boot#1295`](https://github.com/atengk/ateng-boot/issues/1295)（阻塞第四阶段 `cloud/cloud` 跨壳异步登录审计 E2E 验收）
- **准入纪律**：**严禁在上层 `CloudDomainEventPublisher` 中手工清空 `LocaleContextHolder` 或在 `cloud-auth` 关闭 Dubbo 语种透传绕过**。
- **核实状态**：- [x] `ateng-boot dev` 已闭环实现并关闭 Issue（[`atengk/ateng-boot#1295`](https://github.com/atengk/ateng-boot/issues/1295)，提交 `b5e5224c`，远端 `Java CI` Run `#52434158090` Java 17 & Java 21 全绿；已于隔离 worktree 副本无痕刷新本地 `ateng-boot-core:1.2.3-SNAPSHOT` 并经 `javap` 验真，合入 `main` 前待发正式版锁版）

---

### [B97] 中/高优先级 / 通用增强（第五阶段桌面端 · `ateng-boot dev` 已闭环并刷新本地 `1.2.3-SNAPSHOT` 就绪）：`ateng-boot-web` `CorsProperties` 支持 Opt-in `allowedCustomSchemes` 放行合法非 HTTP 桌面/混合壳 Origin

- **源码锚点**：`ateng-boot-web/.../cors/DefaultCorsOriginProvider.java`、`DynamicCorsConfigurationSource.java`、`WebProperties.java`
- **现状与缺口**：`parseStrictOrigin` 硬编码仅允许 `http` 与 `https` 协议，即使宿主应用在白名单中显式配置或注册自定义 `CorsOriginProvider`，现代跨平台桌面/混合壳 Origin（如 Tauri `tauri://localhost`、Capacitor `capacitor://localhost`）仍会在前置归一化阶段被直接返回 `403`。
- **已落地通用改造**：① `WebProperties.CorsProperties` 新增 `allowedCustomSchemes`（默认空集合 Fail-Closed，100% 向后兼容）与启动期 RFC 3986 协议语法校验；② `DefaultCorsOriginProvider` 与 `DynamicCorsConfigurationSource` 统一经 `parseStrictOrigin(origin, allowedCustomSchemes)` 执行 21 项永久危险协议黑名单拦截，`allow-localhost=true` 严限 `http`/`https`；③ 补齐 `DynamicCorsTest`、`WebPropertiesValidationTest` 与 `WebHardenedFeaturesSampleTest` 端到端测试及 `ADR-0123`。
- **关联议题**：[`atengk/ateng-boot#1296`](https://github.com/atengk/ateng-boot/issues/1296)（与 `ateng-cloud` `[C27]` `#228` 成对）
- **核实状态**：- [x] `ateng-boot dev` 已闭环实现并关闭 Issue（[`atengk/ateng-boot#1296`](https://github.com/atengk/ateng-boot/issues/1296)，提交 `b9307bb5`，远端 `Java CI` Run `#52542943591` Java 17 & Java 21 全绿；已于隔离归档副本无痕刷新本地 `ateng-boot-web:1.2.3-SNAPSHOT` 并经 `javap` 验真 `WebProperties$CorsProperties#{get,set}AllowedCustomSchemes`，合入 `main` 前待发正式版锁版）

---

### [B98] 中优先级 / 通用增强（第五阶段桌面端 · `ateng-boot dev` 已闭环并刷新本地 `1.2.3-SNAPSHOT` 就绪）：`ateng-boot-satoken` `OnlineUser` 与 `OnlineUserQuery` 增量暴露可选 `deviceId`

- **源码锚点**：`ateng-boot-satoken/.../model/OnlineUser.java`、`OnlineUserQuery.java`、`LoginHelper.java`
- **现状与缺口**：底座 `LoginHelper` 已完备支持按 `deviceId` 精确强退（`kickoutByDeviceIdByLoginType`），但 `OnlineUser` 与 `OnlineUserQuery` 尚未暴露 `SaTerminalInfo#getDeviceId()`，导致“在线会话”与外部终端设备台账难以 1:1 关联展示及按设备指纹筛选。
- **已落地通用改造**：① `OnlineUser` 与 `OnlineUserQuery` 末尾增量暴露可选 `deviceId` 并显式保留历史构造器、`hasNoFilterCriteria()` 纳管；② `LoginHelper#buildOnlineUser` 提取 `SaTerminalInfo#getDeviceId()` 并空白归一为 `null`，`matchesOnlineUserQuery` 执行大小写敏感精确匹配且不混入 `keyword`；③ 补齐 `LoginHelperOnlineUserTest`、`SampleSaTokenTenantIsolationIntegrationTest` 与 `ADR-0126`。
- **关联议题**：[`atengk/ateng-boot#1297`](https://github.com/atengk/ateng-boot/issues/1297)
- **核实状态**：- [x] `ateng-boot dev` 已闭环实现并关闭 Issue（[`atengk/ateng-boot#1297`](https://github.com/atengk/ateng-boot/issues/1297)，提交 `588a016c`，远端 `Java CI` Run `#52542943591` Java 17 & Java 21 全绿；已于隔离归档副本无痕刷新本地 `ateng-boot-satoken:1.2.3-SNAPSHOT` 并经 `javap` 验真 `OnlineUser#{get,set}DeviceId` 与 `OnlineUserQuery#{get,set}DeviceId`，合入 `main` 前待发正式版锁版）

---

## 2. `ateng-cloud`（`1.2.0` 正式锁版 · 对齐 `ateng-boot:1.2.2`）

> 经核查，`ateng-cloud` 已于 `2026-11-23` 发布 `v1.1.0`（`a8b9fe4`）、随后发布 `v1.1.1`（`d8d98c5`，对齐 `ateng-boot:1.2.1`），并已于本轮正式发布 **`v1.2.0`**（对齐 `<ateng-boot.version>1.2.2</ateng-boot.version>`，非原预估 `1.1.2`）收口全部 **`C13` ~ `C25`**；`ateng-solid-server` 已正式锁版 `1.2.0`：

- **BOM 基线升级对齐**：- [x] `v1.1.0` 已发布（[`atengk/ateng-cloud#198`](https://github.com/atengk/ateng-cloud/issues/198)，已对齐 `ateng-boot:1.2.0`）
- **`SaTokenGatewayFilter` 多账号与 `LoginUser` 协议修复**：- [x] `v1.1.0` 已发布（[`atengk/ateng-cloud#199`](https://github.com/atengk/ateng-cloud/issues/199)）
- **[C1] `ateng-cloud-feign` 与 `ateng-cloud-sentinel` 共存兼容**：- [x] `v1.1.0` 已发布（[`atengk/ateng-cloud#200`](https://github.com/atengk/ateng-cloud/issues/200)）
- **[C2] `ateng-cloud-gateway` 支持平台超管受控切换 `X-Tenant-Id`**：- [x] `v1.1.0` 已发布（[`atengk/ateng-cloud#201`](https://github.com/atengk/ateng-cloud/issues/201)）
- **[C3] 网关与 Feign 补全注入 `SA-SAME-TOKEN` 请求头**：- [x] `v1.1.0` 已发布（[`atengk/ateng-cloud#202`](https://github.com/atengk/ateng-cloud/issues/202)）
- **[C4] Feign / Dubbo 远端异常 `traceId` 回传与 HTTP `409`/`504` 映射**：- [x] `v1.1.0` 已发布（[`atengk/ateng-cloud#203`](https://github.com/atengk/ateng-cloud/issues/203)）
- **[C5] `AtengDubboExceptionFilter` 剥离非白名单 `cause` 开关**：- [x] `v1.1.0` 已发布（[`atengk/ateng-cloud#204`](https://github.com/atengk/ateng-cloud/issues/204)）
- **[C6] `AtengSentinelEnvironmentPostProcessor` 尊重总开关及限流口径对齐**：- [x] `v1.1.0` 已发布（[`atengk/ateng-cloud#205`](https://github.com/atengk/ateng-cloud/issues/205)）

### [C7] 中优先级（`ateng-cloud v1.1.1` 已发布 ➔ **`ateng-solid-server` 已正式锁版 `1.1.1`**）：`ateng-cloud-gateway` 新增响应式边缘 API 加解密过滤器（`GatewayCryptoFilter`）

- **现状与源码锚点**：`ateng-cloud-gateway` 尚无响应式 HTTP 请求体解密与响应体加密全局过滤器；公网网关边缘统一加解密可避免在微服务东西向重复加解密。
- **目标通用改造（默认关闭 Opt-in，100% 向后兼容）**：新增 `AtengGatewayCryptoProperties`（`ateng.cloud.gateway.crypto.*`，默认 `enabled: false`）、`GatewayCryptoFilter`（定义在 `ORDER_SIGN_GUARD` 之后、`ORDER_SA_TOKEN` 之前的 **Encrypt-then-Sign** 协同顺序，释放 Netty 堆外 `PooledDataBuffer` 并跳过 `multipart/*` / `text/event-stream`）及可插拔 `GatewayCryptoKeyProvider` SPI，协议与 `ateng-boot-web` 混合加密契约一致。
- **核实状态**：- [x] 已随 `ateng-cloud v1.1.1`（`d8d98c5`）正式发布至 Maven Central ➔ **`ateng-solid-server` 已正式锁版 `1.1.1`**（[`atengk/ateng-cloud#207`](https://github.com/atengk/ateng-cloud/issues/207)，提交 `97232a6`；当前保持默认关闭）

### [C8] 中/高优先级（`ateng-cloud v1.1.1` 已发布 ➔ **`ateng-solid-server` 已正式锁版 `1.1.1`**）：`GatewaySignGuardFilter` 升级对齐统一规范签协议、多算法与响应式 Redis Nonce

- **现状与源码锚点**：`GatewaySignGuardFilter#buildCanonicalString` 当前待签串缺失 HTTP Method 与 URI（存在跨接口重放风险）、与 `ateng-boot-web` `SignCanonicalUtil` 规范不兼容、仅硬编码 `HmacSHA256` 无响应加签，且 `GatewayNonceValidator` 为同步接口并缺开箱非阻塞 Redis 实现。
- **目标通用改造（向后兼容旧模式）**：支持对齐 `Method\nURI\nTimestamp\nNonce\nSortedQueryString\nBodySha256` 的 `STANDARD` 规范模式与旧版兼容模式、抽象 `HMAC_SHA256`/`RSA`/`SM2` 验签与可选响应加签、新增 `ReactiveGatewayNonceValidator` 及基于 `ReactiveStringRedisTemplate` 的条件装配实现。
- **核实状态**：- [x] 已随 `ateng-cloud v1.1.1`（`d8d98c5`）正式发布至 Maven Central ➔ **`ateng-solid-server` 已正式锁版 `1.1.1`**（[`atengk/ateng-cloud#208`](https://github.com/atengk/ateng-cloud/issues/208)，提交 `d44b578`）

### [C9] P0（`ateng-cloud v1.1.1` 已发布 ➔ **`ateng-solid-server` 已正式锁版 `1.1.1`**）：`ateng-cloud-gateway` 补齐分布式 `SaTokenDao` Redis 自动装配（对应 `G1`）

- **现状与源码锚点**：`ateng-cloud-gateway` 仅依赖 `sa-token-reactor-spring-boot3-starter`，未引入或装配分布式 Redis 版 `SaTokenDao`，运行期退化为单机内存 `SaTokenDaoDefaultImpl`，与下游 `ateng-boot-satoken` 的 `SaTokenRedisDao` 会话及 `SaSameUtil` 令牌无法跨进程互通。
- **实际落地通用改造（100% 向后兼容）**：
  1. 在 `AtengGatewaySecurityProperties` 新增 `saTokenRedisDaoEnabled`（默认 `true`）与 `saTokenRedisTimeout`（默认 `3s`）；
  2. 新增 `GatewaySaTokenRedisDao`（同步 `StringRedisTemplate`）与 `ReactiveGatewaySaTokenRedisDao`（纯 `ReactiveStringRedisTemplate` 回退实现，内置有界超时并精确映射 `getExpire` 的 `Duration.ZERO` ➔ `NEVER_EXPIRE`），严格对齐“零自定义 Key 前缀 + 纯净 JSON 协议”；
  3. 新增 `AtengGatewaySaTokenRedisAutoConfiguration` 按 `用户自定义 SaTokenDao > GatewaySaTokenRedisDao（不存在自定义 SaTokenDao 且存在 StringRedisTemplate） > ReactiveGatewaySaTokenRedisDao（不存在 SaTokenDao 与 StringRedisTemplate）` 条件装配，不增删强制依赖。
- **准入纪律**：**严禁在 `ateng-solid` 网关壳自写自定义 `SaTokenDao` 绕过补丁**。
- **核实状态**：- [x] 已随 `ateng-cloud v1.1.1`（`d8d98c5`）正式发布至 Maven Central ➔ **`ateng-solid-server` 已正式锁版 `1.1.1`**（[`atengk/ateng-cloud#209`](https://github.com/atengk/ateng-cloud/issues/209)，提交 `500c123`）

### [C10] P1 安全（`ateng-cloud v1.1.1` 已发布 ➔ **`ateng-solid-server` 已正式锁版 `1.1.1`**）：`GatewayPanoramaEndpoint` 收敛至独立 Actuator 装配并移除主端口旁路路由（对应 `G4`）

- **现状与源码锚点**：`AtengGatewayAutoConfiguration` 此前注册 `atengGatewayHyphenatedRouter` 在主业务路由端口直接暴露 `GET /actuator/ateng-gateway`，绕过 `management.server.port` 物理端口隔离与 `management.endpoints.web.exposure.include` 管控，且命中 `/actuator/**` 免登录白名单。
- **实际落地通用改造**：
  1. 新增 `AtengGatewayEndpointProperties`（`ateng.cloud.gateway.endpoint.enabled` 默认 `true`，`hyphenated-path` 默认 `false`）；
  2. 将 `GatewayPanoramaEndpoint` 从主自动配置抽离至独立 `AtengGatewayActuatorAutoConfiguration`，彻底移除主业务端口旁路 `RouterFunction`；
  3. 当 `hyphenated-path=true` 且用户未显式覆盖 `management.endpoints.web.path-mapping.atengGateway` 时，经 Actuator 原生 `PathMapper` 受控重映射至 `/actuator/ateng-gateway`，完全受 `management.server.port` 与 `exposure.include` 管辖。
- **准入纪律**：**网关只读诊断端点严禁通过业务 `RouterFunction` 旁路暴露**。
- **核实状态**：- [x] 已随 `ateng-cloud v1.1.1`（`d8d98c5`）正式发布至 Maven Central ➔ **`ateng-solid-server` 已正式锁版 `1.1.1`**（[`atengk/ateng-cloud#210`](https://github.com/atengk/ateng-cloud/issues/210)，提交 `500c123`）

### [C11] 中优先级（`ateng-cloud v1.1.1` 已发布 ➔ **`ateng-solid-server` 已正式锁版 `1.1.1`**）：`ateng-cloud-nacos` / `gateway` / `traffic` / `dubbo` 负载均衡自动过滤 Nacos 同名服务下非 HTTP 的 Dubbo 应用级实例并补齐注册模式协同防线

- **现状与源码锚点**：
  - `ateng-cloud-dubbo` 中 `AtengDubboApplicationProperties` 默认 `registerMode = "instance"`，当同进程同时启用 Spring Cloud Nacos Discovery（元数据含 `preserved.register.source=SPRING_CLOUD`）与 Dubbo Triple（如默认 `50051` 或 `ADR-0009` `30102`）且共用同名服务名时，Nacos 同名实例池会混入携带 `dubbo.endpoints` / `dubbo.metadata-service.url-params` / `dubbo.metadata.revision` 等元数据的纯 Dubbo 实例；
  - 原 `ateng-cloud-nacos` `ZonePreferenceServiceInstanceListSupplier`、`ateng-cloud-gateway` `GrayLoadBalancerClientConfiguration` 与同构的 `ateng-cloud-traffic` `AtengTrafficLoadBalancerClientConfiguration` 仅按权重与健康状态过滤，未剔除纯 Dubbo 实例，且全灰度场景下存在基线节点误判风险；
  - 原 `AtengDubboConfigBeanCustomizer` 仅设置 `ApplicationConfig#setRegisterMode`，未协同对齐 `RegistryConfig#setRegisterMode` 与 `ApplicationConfig#setProtocol`，也缺乏同名共存诊断告警。
- **实际落地通用改造（100% 向后兼容）**：
  1. **`ateng-cloud-nacos`**：在 `AtengNacosProperties.LoadBalancerProperties` 新增 `excludeNonHttpDubboInstances`（默认 `true`，配置键 `ateng.cloud.nacos.loadbalancer.exclude-non-http-dubbo-instances`）；新增无状态 `NonHttpDubboInstanceGuard` 与前置 `NonHttpDubboServiceInstanceListSupplier`，精准剔除含 `dubbo.metadata-service.url-params`、`dubbo.endpoints`、`dubbo.metadata.revision`、`dubbo.metadata.storage-type` 或 `dubbo.metadata-service.urls` 任意非空白键且 `preserved.register.source` 非 `SPRING_CLOUD` 的实例（全过滤为空严格 Fail-Closed 并打 `WARN`，无误杀普通/第三方 HTTP 实例）；`ZonePreferenceServiceInstanceListSupplier#filterRoutableInstances` 同步接入兜底剥离；
  2. **`ateng-cloud-gateway` 与 `ateng-cloud-traffic`**：`GrayLoadBalancerClientConfiguration` 与同源 `AtengTrafficLoadBalancerClientConfiguration` 均演进为 `DiscoveryClient ➔ Caching ➔ NonHttpDubboServiceInstanceListSupplier ➔ Gray/TrafficTag ➔ ZonePreference ➔ NacosWarmupLoadBalancer`，并通过类加载动态探测与静态 Helper 隔离可选 `ateng-cloud-nacos` 依赖；
  3. **`ateng-cloud-dubbo`**：`AtengDubboConfigBeanCustomizer` 保持最低优先级（不覆写显式声明），在遵循原生 `dubbo.application.register-mode` / `dubbo.protocol.name` 前提下协同对齐 `ApplicationConfig#registerMode`、`ApplicationConfig#protocol` 与 `RegistryConfig#registerMode`；新增 `DubboNacosCoexistenceDiagnostics` 对同应用名、激活 `instance`/`all` 模式且过滤防线失效的场景输出清晰启动 `WARN`；同步更新四模块文档与 ADR。
- **上层现状与准入纪律**：当前 `ateng-solid-server` `Spec 5` 继续保留 `cloud-auth` / `cloud-system` 及 `deploy/nacos/*.yaml` 的显式配置 `dubbo.{application,registry}.register-mode: interface` 与 `dubbo.application.protocol: tri`（网关侧同步享受底座默认 `true` 的 `NonHttpDubboServiceInstanceListSupplier` 纵深防线，零修改自动兼容）；严禁在上层自写定制 `ServiceInstanceListSupplier` 覆盖底座负载均衡链。
- **核实状态**：- [x] 已随 `ateng-cloud v1.1.1`（`d8d98c5`）正式发布至 Maven Central ➔ **`ateng-solid-server` 已正式锁版 `1.1.1`**（[`atengk/ateng-cloud#211`](https://github.com/atengk/ateng-cloud/issues/211)，提交 `b3ca98f`）

### [C12] 中优先级（`ateng-cloud v1.1.1` 已发布 ➔ **`ateng-solid-server` 已正式锁版 `1.1.1`**）：消除 `GatewayTraceFilter` 转发响应头 `X-Trace-Id` 与下游双写重复叠加

- **现状与源码锚点**：`ateng-cloud-gateway` `GatewayTraceFilter#filter` 原在调用 `chain.filter(...)` 前预写 `X-Trace-Id` 响应头，且 `beforeCommit` 仅在 `!containsKey(X_TRACE_ID)` 时写入；当下游服务同样写入 `X-Trace-Id` 时，`NettyRoutingFilter` 合并下游响应头产生双段同值 `X-Trace-Id`（`<traceId>, <traceId>`）且未能归一去重。
- **实际落地通用改造（100% 向后兼容）**：上游提交 `a59261c` 已移除转发前响应头预写并在 `beforeCommit` 中以 `headers.set(X_TRACE_ID, traceId)` 无条件单值归一输出，同步补充 `GatewayTraceFilterTest` 与 `SampleGatewayHttpBoundaryE2EIntegrationTest` 真实 Netty 代理与短路异常单值回归用例。
- **关联议题**：[`atengk/ateng-cloud#212`](https://github.com/atengk/ateng-cloud/issues/212)（关联上层跟进验收单 `atengk/ateng-solid#113`）
- **准入纪律**：**严禁在 `ateng-solid-cloud-gateway` 中通过修改 `DedupeResponseHeader` 配置掩盖底座 `GatewayTraceFilter` 双写问题**。
- **核实状态**：- [x] 已随 `ateng-cloud v1.1.1`（`d8d98c5`）正式发布至 Maven Central ➔ **`ateng-solid-server` 已正式锁版 `1.1.1`**（[`atengk/ateng-cloud#212`](https://github.com/atengk/ateng-cloud/issues/212)，提交 `a59261c`）

### [C13] 高优先级（第二阶段 Wave 1 · `ateng-cloud v1.2.0` 已正式锁版）：修复 `gatewayHttpClientCustomizer` 全局注入 `HttpClient.responseTimeout` 覆盖路由级 `metadata.response-timeout` 并误杀 SSE 长连接

- **涉及组件 / 模块**：`ateng-cloud-gateway`（`AtengGatewayAutoConfiguration`、`AtengGatewayEnvironmentPostProcessor`）
- **现状与源码锚点**：在 `#151` `ext-notice` Cloud 模式黑盒 E2E 实测中，`ateng-solid-cloud-gateway` 虽已配置路由 `solid-ext-notice-stream` 的 `metadata.response-timeout: 1800000`（`30m`），但因底座 `AtengGatewayAutoConfiguration#gatewayHttpClientCustomizer` 调用 `client.responseTimeout(properties.getResponseTimeout())`（默认 `10s`）挂载全局 Reactor Netty `ReadTimeoutHandler`，Spring Cloud Gateway `NettyRoutingFilter` 不会覆盖底层 `HttpClient.responseTimeout`，导致等待 `25s` SSE `:keepalive` 心跳的已提交长连接（`ServerHttpResponse already committed (200 OK)`）与超时放宽路由均在 `10s` 处触发 `ReadTimeoutException` 断连。
- **期望底座能力**：将 `ateng.cloud.gateway.response-timeout` 以最低优先级默认映射至原生 `spring.cloud.gateway.httpclient.response-timeout`，并移除 `gatewayHttpClientCustomizer` 对 Reactor Netty `HttpClient#responseTimeout(...)` 的全局强写，使路由级 `metadata.response-timeout` 与 SSE 零缓冲长连接正常生效。
- **关联议题**：[`atengk/ateng-cloud#214`](https://github.com/atengk/ateng-cloud/issues/214)（关联 [`atengk/ateng-solid#151`](https://github.com/atengk/ateng-solid/issues/151)）
- **准入纪律**：遵循 [ADR-0004](../adr/0004-foundation-driven-framework-coevolution.md) 与 [底层零补丁 SOP](../agents/foundation-first-gate.md)，**严禁在 `ateng-solid-cloud-gateway` 编写自定义 `HttpClientCustomizer` 覆盖或擅自拉大全局 `ateng.cloud.gateway.response-timeout` 掩盖底座缺陷**。
- **核实状态**：- [x] `ateng-cloud dev` 已实现并关闭 Issue（[`atengk/ateng-cloud#214`](https://github.com/atengk/ateng-cloud/issues/214)，提交 `351e50c`，已刷新至本地 `1.1.2-SNAPSHOT`；已随 `v1.2.0`（实际发版非 `1.1.2`）正式发布并锁版 `1.2.0`）

### [C14] 高优先级（第二阶段 Wave 3 / Spec 8B·8C 共用前置 · `ateng-cloud v1.2.0` 已正式锁版）：`SaTokenGatewayFilter` 新增纯匿名通道 `anonymous-only-paths`

- **源码锚点**：`SaTokenGatewayFilter.java#L95-L109,L133-L164`、`GatewayHeaderSanitizeFilter.java#L50-L102`、`GatewayTenantFilter.java#L76-L85`
- **期望通用改造**：在 `exclude-paths` 之外新增 `anonymous-only-paths`（默认空）：命中的外部/匿名通道执行伪造内部头清洗并正常签发微服务间 `Same-Token`，但**强制跳过 `populateAuthHeaders`**，彻底防止请求顺带携带登录态 Cookie/Token 访问 `/open/**` 或 `/public/ext/screen/**` 时向后透传用户/租户身份。
- **关联议题**：[`atengk/ateng-cloud#215`](https://github.com/atengk/ateng-cloud/issues/215)（服务 `ext-open-platform` 与 `ext-screen` 公开投屏端点）
- **准入纪律**：遵循 [ADR-0004](../adr/0004-foundation-driven-framework-coevolution.md) 与 [底层零补丁 SOP](../agents/foundation-first-gate.md)，**严禁在下层服务编写“判断路径忽略网关头”的半吊子补丁掩盖网关泄漏**。
- **核实状态**：- [x] `ateng-cloud dev` 已实现并关闭 Issue（[`atengk/ateng-cloud#215`](https://github.com/atengk/ateng-cloud/issues/215)，提交 `b9e4a1d`，已刷新至本地 `1.1.2-SNAPSHOT`；已随 `v1.2.0`（实际发版非 `1.1.2`）正式发布并锁版 `1.2.0`）

### [C15] 高优先级（第二阶段 Wave 3 / Spec 8B 前置 · `ateng-cloud v1.2.0` 已正式锁版）：`ateng-cloud-gateway` 新增 `HeaderKeyResolver` 与加固 `GatewaySignGuardFilter`

- **源码锚点**：`ApiKeyResolver.java#L1-L39`、`GatewaySignGuardFilter.java#L171-L173`
- **期望通用改造**：新增通用请求头限流解析器 `HeaderKeyResolver`（支持 `X-App-Key` 等 header 令牌桶限流并与 `ateng-solid` 零 Sentinel 三壳限流路线对接）；加固 `GatewaySignGuardFilter`（可禁 `"default"` 回退、自定义头名、规范 `401`/`403` JSON 输出及下游受信头透传钩子）。
- **关联议题**：[`atengk/ateng-cloud#216`](https://github.com/atengk/ateng-cloud/issues/216)（服务 `ext-open-platform`）
- **核实状态**：- [x] `ateng-cloud dev` 已实现并关闭 Issue（[`atengk/ateng-cloud#216`](https://github.com/atengk/ateng-cloud/issues/216)，提交 `7f94835`，已刷新至本地 `1.1.2-SNAPSHOT`；已随 `v1.2.0`（实际发版非 `1.1.2`）正式发布并锁版 `1.2.0`）

### [C16] 高优先级（第二阶段 Wave 3 / Spec 8C 前置 · `ateng-cloud v1.2.0` 已正式锁版）：`ateng-cloud-gateway` WebSocket 网关链路安全与大帧加固

- **源码锚点**：`GatewayQuerySanitizer.java#L53-L66`、`SaTokenGatewayFilter.java#L100-L164`、`GatewayCryptoFilter.java#L135,L221-L236,L594-L613`、`AtengGatewayEnvironmentPostProcessor.java#L47-L54`、`AtengGatewayProperties.java`
- **期望通用改造**：① `GatewayQuerySanitizer.DEFAULT_MASK_KEYS` 补充 `satoken`/`ticket`/`ws_ticket` 等并纳管配置化自定义 token 参数名；② `Upgrade: websocket` 握手期消费 Redis 一次性短票据还原 `X-User-Id`/切换后目标 `X-Tenant-Id`/`Same-Token`；③ `GatewayCryptoFilter` 显式短路绕行 `Upgrade: websocket`；④ 暴露网关 `websocket.max-frame-payload-length`（支持调优至 `256KB~1MB`）。
- **关联议题**：[`atengk/ateng-cloud#217`](https://github.com/atengk/ateng-cloud/issues/217)（服务 `ext-screen`）
- **核实状态**：- [x] `ateng-cloud dev` 已实现并关闭 Issue（[`atengk/ateng-cloud#217`](https://github.com/atengk/ateng-cloud/issues/217)，提交 `321cabe`，已刷新至本地 `1.1.2-SNAPSHOT`；已随 `v1.2.0`（实际发版非 `1.1.2`）正式发布并锁版 `1.2.0`）

### [C17] 低优先级 / 底座备选增强（`ateng-cloud v1.2.0` 已正式锁版）：`ateng-cloud-sentinel` `AtengRequestOriginParser` 支持自定义 `origin-headers`

- **源码锚点**：`AtengRequestOriginParser.java#L35-L77`、`AtengSentinelProperties.java`
- **定位说明**：支持在 Sentinel 来源解析器配置有序自定义请求头列表 `origin-headers`（如提取外部 `X-App-Key` 并解耦内部 `X-Origin-Service`/`X-Gateway-Caller`）。**注**：`ateng-solid` 当前微服务三壳延续 ArchUnit 零 Sentinel 约定，网关限流采用 `HeaderKeyResolver` (`C15`) + 下游 `@RateLimiter(HEADER)` (`B55`)；本单仅作为 `ateng-cloud-sentinel` 通用底座备选能力落地留档。
- **关联议题**：[`atengk/ateng-cloud#218`](https://github.com/atengk/ateng-cloud/issues/218)
- **核实状态**：- [x] `ateng-cloud dev` 已实现并关闭 Issue（[`atengk/ateng-cloud#218`](https://github.com/atengk/ateng-cloud/issues/218)，提交 `09f3a48`，已刷新至本地 `1.1.2-SNAPSHOT`；已随 `v1.2.0`（实际发版非 `1.1.2`）正式发布并锁版 `1.2.0`）

### [C18] 高优先级（第二阶段 Wave 3 / Spec 8B Cloud 模式实测暴露 ➔ `ateng-cloud v1.2.0` 已正式锁版）：修复 `GatewayRateLimitResponseFilter` 误吞下游 `429` 并遗留 `Content-Encoding` 导致客户端 gzip 解压崩溃

- **涉及组件 / 模块**：`ateng-cloud-gateway`（`GatewayRateLimitResponseFilter`）
- **现状与源码锚点**：在 `Spec 8B`（`ext-open-platform`，[`atengk/ateng-solid#206`](https://github.com/atengk/ateng-solid/issues/206)）Cloud 三壳全栈 E2E 实测中，下游 `cloud-system`（开启 `server.compression.enabled=true`）因开放应用动态配额超限以分块 gzip 响应返回业务 `HTTP 429`（`Result` 业务码 `116012` + `Content-Encoding: gzip`）。请求回流至 `ateng-cloud-gateway` 时，[`GatewayRateLimitResponseFilter.java`](../../../ateng-cloud/ateng-cloud-gateway/src/main/java/io/github/atengk/cloud/gateway/filter/GatewayRateLimitResponseFilter.java)（`L59-L88`、`L107-L140`，`Order = -20`）无差别拦截所有 `429` 响应，排空丢弃下游响应体并写出网关未压缩 UTF-8 JSON（`Result.fail(429, "当前访问过于频繁，请稍后重试")`），但既未移除下游复制的 `Content-Encoding: gzip` 响应头也未重算 `Content-Length`，导致客户端收到 `Content-Encoding: gzip` + 明文 JSON 字节，解压直接崩溃（`incorrect header check`），同时吞并了下游业务 `429` 语义。
- **期望底座能力（100% 向后兼容）**：
  1. 区分网关限流与下游透传边界：对已路由至下游并携带响应体返回的 `429`（如 `ServerWebExchangeUtils.isAlreadyRouted(exchange)` 为 `true` 且通过 `writeWith`/`writeAndFlushWith` 写出下游业务体）直接透传保留原始响应头与 `Result` 载荷，仅对网关自身限流（如 `RequestRateLimiter` 触发 `429` 并调用 `setComplete()` 空体）执行统一 JSON 转译包装；
  2. 改写路径响应头卫生防御：在 `writeRateLimitPayload` 写出未压缩 JSON 前显式移除 `HttpHeaders.CONTENT_ENCODING`、`HttpHeaders.TRANSFER_ENCODING` 并调用 `headers.setContentLength(bytes.length)`；
  3. 补充单元/集成回归测试覆盖网关限流 `429` 包装、已路由下游压缩 `429` 透传及 `Content-Encoding` 清理场景。
- **关联议题**：[`atengk/ateng-cloud#219`](https://github.com/atengk/ateng-cloud/issues/219)（关联上层 [`atengk/ateng-solid#206`](https://github.com/atengk/ateng-solid/issues/206)）
- **准入纪律**：遵循 [ADR-0004](../adr/0004-foundation-driven-framework-coevolution.md) 与 [底层零补丁 SOP](../agents/foundation-first-gate.md)，**严禁在 `ateng-solid` 上层通过强写 `Content-Length` 规避压缩或自定义 Bean 覆盖遮掩底座缺陷**；未经用户明确确认严禁擅自修改外部 `ateng-cloud` 仓库源码。
- **核实状态**：- [x] `ateng-cloud dev` 已实现并关闭 Issue（[`atengk/ateng-cloud#219`](https://github.com/atengk/ateng-cloud/issues/219)，提交 `519c804`，`ateng-cloud-gateway` 259 用例、`sample-cloud-gateway` 102 用例及远端 `Java CI` 全通过，已无痕刷新本地 `1.1.2-SNAPSHOT` 并验证 `ext-open-platform` Cloud E2E 全绿；已随 `v1.2.0`（实际发版非 `1.1.2`）正式发布并锁版 `1.2.0`）

### [C19] 中/高优先级（第二阶段 Wave 3 P1 / Spec 9A 前置 · `ateng-cloud v1.2.0` 已正式锁版）：`ateng-cloud-gateway` 补充识别办公文档与归档流式 MIME

- **源码锚点**：`GatewayCryptoFilter.java#L140-L145,L591-L596,L683-L697`、`GatewaySignGuardFilter.java#L88-L91`
- **期望通用改造**：在 `isBinaryOrStreamingContentType` 及对称旁路逻辑中补充识别 `application/vnd.openxmlformats-officedocument.*`、`application/vnd.ms-excel`、`application/zip`、`application/pdf`，防止下游漏设 `Content-Disposition` 导致大导出流响应被缓冲损坏。
- **关联议题**：[`atengk/ateng-cloud#220`](https://github.com/atengk/ateng-cloud/issues/220)（服务 `ext-task-center`）
- **核实状态**：- [x] `ateng-cloud dev` 已实现并关闭 Issue（[`atengk/ateng-cloud#220`](https://github.com/atengk/ateng-cloud/issues/220)，提交 `5a3c9e6`，已无痕刷新至本地 `1.1.2-SNAPSHOT`；已随 `v1.2.0`（实际发版非 `1.1.2`）正式发布并锁版 `1.2.0`）

### [C20] 中/高优先级（第二阶段 Wave 3 P1 / Spec 9B 前置 · `ateng-cloud v1.2.0` 已正式锁版）：`ateng-cloud-gateway` `GatewayTraceFilter` 入站校验对齐下游 `TraceFilter`

- **源码锚点**：`GatewayTraceFilter.java#L36-L81`（对照 `ateng-boot-web` `TraceFilter#isValidTraceId`）
- **期望通用改造**：为 `GatewayTraceFilter#resolveTraceId` 补齐长度上限（`<= 64`）与安全字符集（`[a-zA-Z0-9\-_.:]`）校验，超长或非法 `X-Trace-Id` 丢弃重生成，消除网关与下游 `traceId` 口径裂变隐患。
- **关联议题**：[`atengk/ateng-cloud#221`](https://github.com/atengk/ateng-cloud/issues/221)（服务 `ext-audit-diff`）
- **核实状态**：- [x] `ateng-cloud dev` 已实现并关闭 Issue（[`atengk/ateng-cloud#221`](https://github.com/atengk/ateng-cloud/issues/221)，提交 `0c8c815`，已无痕刷新至本地 `1.1.2-SNAPSHOT`；已随 `v1.2.0`（实际发版非 `1.1.2`）正式发布并锁版 `1.2.0`）

### [C21] 高优先级（第二阶段 Wave 3 P1 / Spec 9C 前置 · `ateng-cloud v1.2.0` 已正式锁版）：`ateng-cloud-gateway` 新增响应式动态路径级 CORS SPI（`ReactiveCorsOriginProvider`）与协议排除诊断

- **源码锚点**：`AtengGatewayProperties.java`、`GatewaySecurityHeadersFilter.java`、`SaTokenGatewayFilter.java`、`GatewayPanoramaEndpoint.java`
- **期望通用改造**：① 新增 `ReactiveCorsOriginProvider` 响应式动态路径级 CORS 来源校验 SPI（支撑 `/.well-known/*` 公开 `GET` 及按运行时白名单精确放行 `/oauth2/*` 合法客户端 Origin）；② 深化 `anonymous-only-paths` 与加解密/验签对标准表单协议端点的排除诊断与单测保障。
- **关联议题**：[`atengk/ateng-cloud#222`](https://github.com/atengk/ateng-cloud/issues/222)（服务 `ext-sso-server`）
- **核实状态**：- [x] `ateng-cloud dev` 已实现并关闭 Issue（[`atengk/ateng-cloud#222`](https://github.com/atengk/ateng-cloud/issues/222)，提交 `89db00e`，已无痕刷新至本地 `1.1.2-SNAPSHOT`；已随 `v1.2.0`（实际发版非 `1.1.2`）正式发布并锁版 `1.2.0`）

### [C22] 高优先级（第二阶段 Wave 3 P2 / Spec 10C 前置 · `ateng-cloud v1.2.0` 已正式锁版）：`ateng-cloud-dubbo` `DubboContextPropagationFilter` 支持双向透传 `LocaleContextHolder` 语种上下文

- **源码锚点**：`DubboContextPropagationFilter.java#L45-L55,#L84-L184`、`AtengDubboContextProperties.java`
- **期望通用改造**：新增可配 `ateng.cloud.dubbo.context.propagate-locale`（默认 `true`），在 Triple Consumer 侧写入 `Accept-Language` attachment 并在 Provider 侧恢复 `LocaleContextHolder`（`finally` 精确还原清理），保障跨服路由与异常返回准确匹配请求语种。
- **关联议题**：[`atengk/ateng-cloud#223`](https://github.com/atengk/ateng-cloud/issues/223)（服务 `ext-i18n`）
- **核实状态**：- [x] `ateng-cloud dev` 已实现并关闭 Issue（[`atengk/ateng-cloud#223`](https://github.com/atengk/ateng-cloud/issues/223)，提交 `12b2c53` / `4dca950`；已于隔离副本无痕刷新至本地 `1.1.2-SNAPSHOT` 并经 `javap` 验真 `AtengDubboContextProperties.{isPropagateLocale,setPropagateLocale}`，已随 `v1.2.0`（实际发版非 `1.1.2`）正式发布并锁版 `1.2.0`）

### [C23] 低/中优先级（第二阶段 Wave 3 P2 / Spec 10C 前置 · `ateng-cloud v1.2.0` 已正式锁版）：`ateng-cloud-gateway` `GatewaySignGuardFilter#shouldSkipResponseSign` 补全跳过 `304 NOT_MODIFIED` 与 `204 NO_CONTENT`

- **源码锚点**：`GatewaySignGuardFilter.java#L613-L624`（对照 `GatewayCryptoFilter.java#L574-L596`）
- **期望通用改造**：对齐 `GatewayCryptoFilter`，明确在响应签名跳过判断中放行 `304` 与 `204` 无体响应，保护 `ETag`/`If-None-Match` 条件协商协议。
- **关联议题**：[`atengk/ateng-cloud#224`](https://github.com/atengk/ateng-cloud/issues/224)（服务 `ext-i18n`）
- **核实状态**：- [x] `ateng-cloud dev` 已实现并关闭 Issue（[`atengk/ateng-cloud#224`](https://github.com/atengk/ateng-cloud/issues/224)，提交 `aff48b1`；已于隔离副本无痕刷新至本地 `1.1.2-SNAPSHOT`，已随 `v1.2.0`（实际发版非 `1.1.2`）正式发布并锁版 `1.2.0`）

### [C24] 中/高优先级（第二阶段 Wave 3 P2 / Spec 10B 前置 · `ateng-cloud v1.2.0` 已正式锁版）：`ateng-cloud-gateway` `GatewayMediaTypeUtils` 补充放行常见非脚本栅格图像白名单与 `application/msword`

- **源码锚点**：`GatewayMediaTypeUtils.java#L36-L87`、`GatewayCryptoFilter.java#L140-L145,#L591-L596`
- **期望通用改造**：在 `isBinaryOrStreamingContentType` 精确放行 `image/png`、`image/jpeg`、`image/gif`、`image/webp`、`image/bmp`（**严禁 `image/*` 通配及 `image/svg+xml`**）与 `application/msword`，防止 `inline` 预览图片流被缓冲加密或受 `2MB` 截断。
- **关联议题**：[`atengk/ateng-cloud#225`](https://github.com/atengk/ateng-cloud/issues/225)（服务 `ext-document`）
- **核实状态**：- [x] `ateng-cloud dev` 已实现并关闭 Issue（[`atengk/ateng-cloud#225`](https://github.com/atengk/ateng-cloud/issues/225)，提交 `69e51b1` / `4dca950`；已于隔离副本无痕刷新至本地 `1.1.2-SNAPSHOT` 并经 `javap` 验真 `GatewayMediaTypeUtils.isBinaryOrStreamingContentType`，已随 `v1.2.0`（实际发版非 `1.1.2`）正式发布并锁版 `1.2.0`）

### [C25] 中优先级（第二阶段 Wave 3 P2 / Spec 10D 前置 · `ateng-cloud v1.2.0` 已正式锁版）：`ateng-cloud-gateway` 为 `text/event-stream` 自动补全防缓冲头并补齐 `POST` SSE 契约测试

- **源码锚点**：`GatewaySecurityHeadersFilter.java#L56-L98`、`GatewayCryptoFilter.java#L140-L146,#L232-L235,#L592-L617`
- **期望通用改造**：网关对下游返回的 `text/event-stream` 自动补全/透传 `X-Accel-Buffering: no` 与 `Cache-Control: no-cache, no-transform` 防 Nginx 缓冲头，并补齐 `POST` SSE 流式兼容契约单测。
- **关联议题**：[`atengk/ateng-cloud#226`](https://github.com/atengk/ateng-cloud/issues/226)（服务 `ext-ai`）
- **核实状态**：- [x] `ateng-cloud dev` 已实现并关闭 Issue（[`atengk/ateng-cloud#226`](https://github.com/atengk/ateng-cloud/issues/226)，提交 `edf47f7`；已于隔离副本无痕刷新至本地 `1.1.2-SNAPSHOT` 并经 `javap` 验真 `AtengGatewaySecurityHeadersProperties.{isSseAntiBufferingEnabled,setSseAntiBufferingEnabled}`，已随 `v1.2.0`（实际发版非 `1.1.2`）正式发布并锁版 `1.2.0`）

### [C26] 高优先级 / 通用增强（第三阶段 / `Spec 11A` 前置 · `ateng-cloud dev` 已闭环并刷新本地 `1.2.1-SNAPSHOT` 就绪）：`ateng-cloud-gateway` `GatewayTenantFilter` 支持路径级匿名租户头放行 `allowHeaderPaths` 并补齐格式校验

- **源码锚点**：`AtengGatewayTenantProperties.java`、`GatewayHeaderSanitizeFilter.java`、`GatewayTenantFilter.java`
- **已落地通用改造（一手核实）**：① `AtengGatewayTenantProperties` 新增 `List<String> allowHeaderPaths`（默认空列表、null 兜底，与 `allowHeader` 取并集）；② `GatewayHeaderSanitizeFilter` 与 `GatewayTenantFilter` 共享基于 `rawPath` 与区分大小写 `AntPathMatcher` 的路径匹配，`allowHeaderPaths` 仅在 `tenant.enabled=true` 时联动免剥离；③ `GatewayTenantFilter` 匿名放行分支补齐控制字符拦截、纯空白剥离、多值冲突 `400` Fail-Fast、格式校验、日志脱敏与单值双写回属性和出站头；④ 已补齐单测与 `GatewayTenantAllowHeaderPathsIntegrationTest` 集成测试。
- **关联议题**：[`atengk/ateng-cloud#227`](https://github.com/atengk/ateng-cloud/issues/227)（服务 Cloud 网关 `/app/**` C 端游客多租户无感路由）
- **准入纪律**：**严禁全局开启 `ateng.cloud.gateway.tenant.allow-header=true` 暴露管理端匿名入口**。
- **核实状态**：- [x] `ateng-cloud dev` 已闭环实现并关闭 Issue（[`atengk/ateng-cloud#227`](https://github.com/atengk/ateng-cloud/issues/227)，提交 `80794a8`；已于隔离副本无痕刷新至本地 `1.2.1-SNAPSHOT`（对齐 `ateng-boot:1.2.3-SNAPSHOT`）并经 `javap` 验真 `getAllowHeaderPaths`/`setAllowHeaderPaths`，合入 `main` 前待发正式版锁版）

### [C27] 中/高优先级 / 通用增强（第五阶段桌面端 · `ateng-cloud dev` 已闭环并刷新本地 `1.2.1-SNAPSHOT` 就绪）：`ateng-cloud-gateway` `GatewayCorsPolicy` 对称支持 Opt-in `allowedCustomSchemes`

- **源码锚点**：`ateng-cloud-gateway/.../model/GatewayCorsPolicy.java`、`properties/AtengGatewayCorsProperties.java`、`filter/GatewayDynamicCorsWebFilter.java`
- **现状与缺口**：`GatewayCorsPolicy#normalizeOrigin` 同样硬编码仅放行 `http`/`https`，导致动态路径级 CORS（含 `ReactiveCorsOriginProvider`）在 `tauri://localhost` 等桌面/混合壳 Origin 上直接返回 `403`，与静态 `globalcors` 行为割裂。
- **已落地通用改造**：① `AtengGatewayCorsProperties` 顶层新增 `allowedCustomSchemes`（默认空集合 Fail-Closed）与启动期校验；② `GatewayCorsPolicy` 内置 23 项永久危险协议黑名单、RFC 3986 校验与 `Builder#allowedCustomScheme(s)` 延迟规范化；③ `GatewayDynamicCorsWebFilter` 与 `PropertiesReactiveCorsOriginProvider` 贯通热更指纹并锁死反代 `X-Forwarded-Proto` 仅限 `http`/`https`；④ `ateng-cloud-gateway` `327/327` + `sample-cloud-gateway` `110/110` 本地全绿并更新 `ADR-0006` 第 32 条。
- **关联议题**：[`atengk/ateng-cloud#228`](https://github.com/atengk/ateng-cloud/issues/228)（与 `ateng-boot` `[B97]` `#1296` 成对）
- **核实状态**：- [x] `ateng-cloud dev` 已闭环实现并关闭 Issue（[`atengk/ateng-cloud#228`](https://github.com/atengk/ateng-cloud/issues/228)，提交 `d185224`；已于隔离归档副本无痕刷新本地 `ateng-cloud-gateway:1.2.1-SNAPSHOT`（对齐 `ateng-boot:1.2.3-SNAPSHOT`）并经 `javap` 验真 `AtengGatewayCorsProperties#{get,set}AllowedCustomSchemes` 与 `GatewayCorsPolicy#isForbiddenScheme`，合入 `main` 前待发正式版锁版）

---

## 3. `ateng-ui`（`1.2.0` 正式锁版）

> 经核查，`ateng-ui` 已于 `2026-11-23` 发布 `v1.1.0`（`c0be02b`）、随后发布 `v1.1.1`（`699d219`），并已于本轮正式发布 **`v1.2.0`**（已核实包含 `2827558` `#417~#419`，全部 11 个消费的 `@atengk/*` npm 包均为 `1.2.0`）；[`ateng-solid-admin-web`](../../ateng-solid-admin-web/package.json) 已将全部 11 个 `@atengk/*` 正式锁版为 **`^1.2.0`**，同步移除 `.yalc/`、`yalc.lock` 与 `overrides` 并更新 [`ateng-solid-admin-web/pnpm-workspace.yaml`](../../ateng-solid-admin-web/pnpm-workspace.yaml) 中的 `minimumReleaseAgeExclude`：

### [U0] `ateng-ui` 核心对齐与隔离修复

- **已发版关闭项（`1.1.0`）**：
  1. [`atengk/ateng-ui#362`](https://github.com/atengk/ateng-ui/issues/362)：分页契约对齐 `current`/`size`/`sorts` 与 `records`/`total`/`pages`（提交 `ea2e643`）；
  2. [`atengk/ateng-ui#363`](https://github.com/atengk/ateng-ui/issues/363)：修复 `v-permission`/`v-role` 在自定义 `AuthManager` 实例下上下文隔离失效（提交 `1e90cd7`）；
  3. [`atengk/ateng-ui#364`](https://github.com/atengk/ateng-ui/issues/364)：支持 `createAtengVue({ superAdminRoles: ['super_admin'] })` 覆写超管角色集合（提交 `48105c4`）。
- **核实状态**：- [x] 已随 `v1.1.0` 发布至 npm ➔ **`ateng-solid-admin-web` 已升级锁定 `1.1.0` 并启用 `superAdminRoles`**

---

### [U1] `AtengProLayout / ProMenuItemNode` 原生字符串图标解析扩展点

- **已发版改造**：`AtengProLayout` / `ProMenu` 支持字符串图标自定义解析回调 `iconResolver`（不写死绑定 `@element-plus/icons-vue`）。
- **核实状态**：- [x] 已随 `v1.1.0` 发布至 npm（[`atengk/ateng-ui#365`](https://github.com/atengk/ateng-ui/issues/365)，提交 `d72e0ba`）

---

### [U2] 纯配置集成：`AtengVue` 显式覆写 `superAdminRoles: ['super_admin']`
- 已于 `ateng-solid-admin-web/src/main.ts` 取消注释并激活 `superAdminRoles: ['super_admin']`，与后端 B2 保持一致。

### [U3] 纯布局集成：`KeepAlive` 多标签缓存联动
- `AtengProLayout` 与 `AtengTabsNav` 负责 UI 布局与页签派发，`ateng-solid-admin-web` 在 `AdminLayout.vue` 组合 `useTabsNav`（`@atengk/vue`）与 `<KeepAlive :include="cachedViews">` 属于标准应用层布局装配，无需改底座。

---

### [U4] 中优先级（已验收解封）：`AtengUpload` 非分片模式支持强类型 `httpRequest` 与 `inheritAttrs: false`

- **现状与源码锚点**：`AtengUploadProps` 未声明 `httpRequest`；`AtengUpload.vue` 模板写死 `:http-request="chunk ? handleCustomHttpRequest : undefined"` 后再接 `v-bind="$attrs"`，且未配置 `inheritAttrs: false`。后端统一返回 HTTP 200 + `Result` 信封，非分片文件上传必须通过 `:http-request` 走 `@atengk/core` `http` 客户端才能正确拦截 HTTP 200 业务失败/401 并自动携带管理端凭据。
- **目标通用改造**：在 `AtengUploadProps` 声明可选 `httpRequest` 类型属性，模板改为 `:http-request="chunk ? handleCustomHttpRequest : httpRequest"`，并在 `defineOptions` 补上 `inheritAttrs: false` 与 `uploaderAttrs` 隔离。
- **准入纪律**：**严禁在上层放弃 `AtengUpload` 退回裸写 `ElUpload` 或绕过类型声明强塞 `$attrs`**。
- **核实状态**：- [x] 已随 `v1.1.0` 正式发布至 npm（提交 `f8838c2`，[`atengk/ateng-ui#367`](https://github.com/atengk/ateng-ui/issues/367)）并通过双轴验收

---

### [U5] 中优先级（`ateng-ui v1.1.1` 已发布 ➔ **`ateng-solid-admin-web` 已正式锁版 `^1.1.1`**）：`AtengProLayout` `'mix'` 模式 `headerRight` 补充 `#headerActions` / `#user` 默认兜底

- **现状与源码锚点**：`AtengProLayout.vue` 在 `'side'`（lines 473–480）与 `'top'`（lines 553–560）模式下均于 `#headerRight` 内提供 `#headerActions` 与 `#user` 默认兜底插槽，但 `'mix'` 模式（lines 625–627）仅渲染 `<slot name="headerRight" />`，导致切至 `'mix'` 模式时顶栏右侧操作区与用户信息消失。
- **目标通用改造**：在 `'mix'` 模式补齐与 `'side'`/`'top'` 完全一致的 `#headerActions` 与 `#user` 默认兜底，100% 向后兼容。
- **核实状态**：- [x] 已随 `ateng-ui v1.1.1`（`699d219`）正式发布至 npm ➔ **`ateng-solid-admin-web` 已正式锁版 `^1.1.1`**（[`atengk/ateng-ui#369`](https://github.com/atengk/ateng-ui/issues/369)，提交 `36da58c`）

---

### [U6] 低/中优先级（`ateng-ui v1.1.1` 已发布 ➔ **`ateng-solid-admin-web` 已正式锁版 `^1.1.1`**）：`AtengDrawer` `#footer` 插槽透传 `{ confirm, cancel, loading }` 作用域参数

- **现状与源码锚点**：`AtengDialog.vue:310` 向 `#footer` 透传 `{ confirm, cancel, loading }` 作用域参数，而 `AtengDrawer.vue:247` 与 `drawer/types.ts:156` 未透传任何作用域参数，不对称导致自定义抽屉页脚无法直接联动 `formRef` 校验与 `beforeConfirm` loading 锁。
- **目标通用改造**：新增 `AtengDrawerFooterScope` 并在 `AtengDrawer.vue` 透传 `{ confirm: handleConfirm, cancel: handleCancel, loading: isLoading }`，100% 向后兼容。
- **核实状态**：- [x] 已随 `ateng-ui v1.1.1`（`699d219`）正式发布至 npm ➔ **`ateng-solid-admin-web` 已正式锁版 `^1.1.1`**（[`atengk/ateng-ui#370`](https://github.com/atengk/ateng-ui/issues/370)，提交 `36da58c`）

---

### [U7] 中优先级（`ateng-ui v1.1.1` 已发布 ➔ **`ateng-solid-admin-web` 已正式锁版 `^1.1.1`**）：`AtengIconSelect` 实现 `types.ts` 已声明的 `#icon` 与 `#footer` 插槽透传

- **现状与源码锚点**：`icon-select/types.ts:148-157` 已公开声明 `icon` 与 `footer` 作用域插槽，但 `AtengIconSelect.vue` 与 `IconPanel.vue` 仅实现了 `#prefix`，`#icon` 与 `#footer` 均未透传及渲染。
- **目标通用改造**：在 `IconPanel.vue` 补齐 `<slot name="icon">` 与 `<slot name="footer">` 渲染并在 `AtengIconSelect.vue` 两个模式中透传，保持默认视图兜底。
- **核实状态**：- [x] 已随 `ateng-ui v1.1.1`（`699d219`）正式发布至 npm ➔ **`ateng-solid-admin-web` 已正式锁版 `^1.1.1`**（[`atengk/ateng-ui#371`](https://github.com/atengk/ateng-ui/issues/371)，提交 `36da58c`）

---

### [U8] 中优先级（`ateng-ui v1.1.1` 已发布 ➔ **`ateng-solid-admin-web` 已正式锁版 `^1.1.1`**）：`AtengExcelExport` 直传 `Blob` 时优先解析 `Content-Disposition` 服务端文件名

- **现状与源码锚点**：`AtengExcelExport.vue:106-111` 在未传 `props.filename` 时直接回退 `export_${Date.now()}.xlsx`，未像同库 `@atengk/vue` `useExcel` 一样优先读取 `@atengk/core` `getBlobDisposition` + `parseContentDispositionFilename` 提取的服务端文件名。
- **目标通用改造**：在 `AtengExcelExport.vue` 接入 `props.filename || parseContentDispositionFilename(getBlobDisposition(result)) || 'export_' + Date.now() + '.xlsx'`，100% 向后兼容。
- **核实状态**：- [x] 已随 `ateng-ui v1.1.1`（`699d219`）正式发布至 npm ➔ **`ateng-solid-admin-web` 已正式锁版 `^1.1.1`**（[`atengk/ateng-ui#372`](https://github.com/atengk/ateng-ui/issues/372)，提交 `36da58c`）

---

### [U9] 高优先级（`ateng-ui v1.1.1` 已发布 ➔ **`ateng-solid-admin-web` 已正式锁版 `^1.1.1`**）：补齐 `@atengk/element-plus` `.vue.d.ts` 与 `GlobalComponents` 声明并修正查询/表格组件泛型约束

- **实际落地通用改造**：升级 `vite-plugin-dts@^4.3.0`，1:1 生成 43 个 `.vue.d.ts` 并导出 39 组 78 项 `GlobalComponents`；放宽 `AtengTable`/`AtengQueryForm`/`AtengDescriptions` 泛型至 `T extends object`，修正 `QueryFormPagination` 零 `any` 契约并引入 `vue-tsc` 门禁。
- **核实状态**：- [x] 已随 `ateng-ui v1.1.1`（`699d219`）正式发布至 npm ➔ **`ateng-solid-admin-web` 已正式锁版 `^1.1.1`**（[`atengk/ateng-ui#373`](https://github.com/atengk/ateng-ui/issues/373)，提交 `758b4c2`）

---

### [U10] 高优先级（`ateng-ui v1.1.1` 已发布 ➔ **`ateng-solid-admin-web` 已正式锁版 `^1.1.1`**）：将 `AtengLoadingBar`、`AtengLoading` 与 `html.is-theme-switching` 基础样式下沉至 `dist/index.css`

- **实际落地通用改造**：抽离 `_loading-base.scss` 与 `_theme-switch.scss` 共用 partial 由 `index.scss`（`dist/index.css`）与 `theme-pro.css` 共同复用（零 `!important`），补齐 `--el-color-primary-rgb` 等 CSS Fallback 与 `:root.dark` / `.dark` 兼容。
- **核实状态**：- [x] 已随 `ateng-ui v1.1.1`（`699d219`）正式发布至 npm ➔ **`ateng-solid-admin-web` 已正式锁版 `^1.1.1`**（[`atengk/ateng-ui#374`](https://github.com/atengk/ateng-ui/issues/374)，提交 `cdab8c3`）

---

### [U11] 中优先级（`ateng-ui v1.1.1` 已发布 ➔ **`ateng-solid-admin-web` 已正式锁版 `^1.1.1`**）：修复 `AtengQueryForm` 嵌套防双发、`AtengExcelFeedback` 文件名解析与 `AtengDictTag` 空 `tagType` 告警

- **实际落地通用改造**：`AtengQueryForm` 支持 `tableContext.loading` 回退、嵌套防双发与重置重入守卫；`AtengExcelFeedback` 对齐显式参数 > `Content-Disposition` > 默认名三级优先级；`AtengDictTag` 经 `resolveElTagType` 将空串/非法 `tagType` 归一化为 `undefined`。
- **核实状态**：- [x] 已随 `ateng-ui v1.1.1`（`699d219`）正式发布至 npm ➔ **`ateng-solid-admin-web` 已正式锁版 `^1.1.1`**（[`atengk/ateng-ui#375`](https://github.com/atengk/ateng-ui/issues/375)，提交 `3434c86`）

---

### [U12] 中优先级（`ateng-ui v1.1.1` 已发布 ➔ **`ateng-solid-admin-web` 已正式锁版 `^1.1.1`**）：完善 `AtengProLayout` 与 `AtengTabsNav` 未接线属性及定制扩展性

- **实际落地通用改造**：`AtengProLayout` 接入 `fixedHeader`/`fixedAside`/`tabsHeight`/`contentPadding`/`escExit` 并全量转发 `update:modelValue`/`batchClose` 与 4 插槽；`AtengTabsNav` 替换 Emoji 为可定制 SVG（`menuIcons`/`#menuIcon`），新增 `@batch-close`/`emitCloseOnBatch` 及 `iconResolver`/`#tabIcon`。
- **核实状态**：- [x] 已随 `ateng-ui v1.1.1`（`699d219`）正式发布至 npm ➔ **`ateng-solid-admin-web` 已正式锁版 `^1.1.1`**（[`atengk/ateng-ui#376`](https://github.com/atengk/ateng-ui/issues/376)，提交 `3cb4d48`）

---

### [U13] 中优先级（`ateng-ui v1.1.1` 已发布 ➔ **`ateng-solid-admin-web` 已正式锁版 `^1.1.1`**）：修复 `AtengTabsNav` `role="tablist"` 作用域与嵌套 ARIA 角色违规

- **现状与源码锚点**：`AtengTabsNav.vue:151` 原将 `role="tablist"` 置于最外层容器，且 `TabsNavItem.vue:79-127` 在 `contextMenu=true` 时导致 `ElDropdown` / `role="tab"` / 关闭按钮触发 ARIA 违规。
- **实际落地通用改造**：上游提交 `a9616d0` 已收口 `role="tablist"` 至 `.at-tabs-nav__track` 并修正 `TabsNavItem` 的 `ElDropdown` / 语义按钮结构，100% 保持视觉与插槽兼容。
- **核实状态**：- [x] 已随 `ateng-ui v1.1.1`（`699d219`）正式发布至 npm ➔ **`ateng-solid-admin-web` 已正式锁版 `^1.1.1`**（[`atengk/ateng-ui#377`](https://github.com/atengk/ateng-ui/issues/377)，提交 `a9616d0`）

---

### [U14] 低/中优先级（`ateng-ui v1.1.1` 已发布 ➔ **`ateng-solid-admin-web` 已正式锁版 `^1.1.1`**）：`AtengExcelFeedback` 透传底层 `AtengDialog` 的 `open`/`opened`/`closed` 生命周期事件

- **现状与源码锚点**：`AtengExcelFeedback.vue:275-287` 与 `excel-feedback/types.ts:113-119` 原未透传底层 `AtengDialog` 的 `open`、`opened`、`closed` 事件。
- **实际落地通用改造**：上游提交 `a9616d0` 已在 `AtengExcelFeedbackEmits` 补全并透传 `open`/`opened`/`closed` 事件，由 [`atengk/ateng-solid#50`](https://github.com/atengk/ateng-solid/issues/50) 接回 `UserImportDialog` 消费。
- **核实状态**：- [x] 已随 `ateng-ui v1.1.1`（`699d219`）正式发布至 npm ➔ **`ateng-solid-admin-web` 已正式锁版 `^1.1.1`**（[`atengk/ateng-ui#378`](https://github.com/atengk/ateng-ui/issues/378)，提交 `a9616d0`）

---

### [U15] 中优先级（`ateng-ui v1.1.1` 已发布 ➔ **`ateng-solid-admin-web` 已正式锁版 `^1.1.1`**）：优化 `AtengTable` 双卡表面容器与分页栏自适应布局能力

- **现状与源码锚点**：
  - `AtengTable.vue`（原 L974-L1242, L1245-L1336 `.at-table` / `.at-table__pagination`）原设白底且 `padding: 0`、无圆角边框，分页仅 `padding: 12px 0 0 0; justify-content: flex-end;` 且缺 `flex-wrap` / `tabular-nums` 与单页/空态自适应；
  - `AtengQueryForm.vue`（原 L411-L417）自带 `padding: 18px 18px 2px` 与 `margin-bottom: 16px`，嵌于 `AtengTable #query` 后导致白隙被吞并、下方工具栏/表格/分页（末字「页」及固定右操作列）左右下 `0px` 贴边，且与 `AtengPageSkeleton.vue` 左总右控分布及侧栏树卡片边框不一致；
  - `AtengExcelFeedback.vue`（原 L317-L325, L384-L388）缺少分页折行与 `tabular-nums` 内置保障。
- **实际落地通用改造**：上游提交 `ee55b3b` / `d255cd8` 已实现并关单：
  1. `AtengTable` 与 `AtengQueryForm` 新增 `surface?: 'card' | 'plain'`（默认 `'card'`）与 `--at-table-card-radius`、`--at-table-card-border`、`--at-table-surface-padding`、`--at-table-query-gap`、`--at-query-form-*` CSS 变量，工具栏+表格+分页收敛至 `.at-table__surface` 独立卡且全屏模式自动去重框；
  2. 新增 `paginationAlign`（默认 `'between'`：`共 N 条` 置左、其余控制置右）、`responsivePagination`（`<640px`/`<480px` 自适应降级与 `flex-wrap: wrap`）、`hidePaginationOnEmpty`（`total === 0` 自动隐藏）、`hideJumperOnSinglePage`（单页收敛 `jumper`），同步对齐 `AtengExcelFeedback` 的 `tabular-nums` 与换行；
  3. 上层 `admin-web` 已在 `tokens.css` / `main.css` 对接细边框/圆角/`12px` 间距与分页视觉令牌，并移除 `dict` 页面的局部 `pagination-layout` 覆盖。
- **核实状态**：- [x] 已随 `ateng-ui v1.1.1`（`699d219`）正式发布至 npm ➔ **`ateng-solid-admin-web` 已正式锁版 `^1.1.1`**（[`atengk/ateng-ui#379`](https://github.com/atengk/ateng-ui/issues/379)，提交 `ee55b3b` / `d255cd8`；关联 `admin-web` [ADR-0004](../../ateng-solid-admin-web/docs/adr/0004-dual-card-table-and-adaptive-pagination.md) 与 [00-overview-and-ux-standards.md](./prd/00-overview-and-ux-standards.md) §3.1–§3.2）

---

### [U16] 中优先级（`ateng-ui v1.1.1` 已发布 ➔ **`ateng-solid-admin-web` 已正式锁版 `^1.1.1`**）：`AtengTable` 扩展 `autoHeightMode?: 'fixed' | 'max'` 弹性封顶滚动能力

- **现状与源码锚点**：
  - `@atengk/element-plus` `AtengTable` 原 `autoHeight?: boolean | number` 仅向 `<el-table>` 绑定固定 `:height="tableHeight"`（少数据或空态下仍会强制撑满视口并留下大片空白），而关闭 `autoHeight` 时大量数据（每页 50/100 条或全展开树表）会触发外层页面容器滚动导致表头与分页栏滚出视口；
  - `useTableLayout` 计算可用高度时原未计入 `.at-table__surface` 底部 `borderBottomWidth`，当上层传入精确底部预留值（如 `:auto-height="16"`）时易产生 `1~2px` 外层滚动条溢出。
- **实际落地通用改造**：上游提交 `19f79a7` / `1365732` 已实现并关单（100% 向后兼容）：
  1. 在 `AtengTableProps` 新增 `autoHeightMode?: TableAutoHeightMode`（`'fixed' | 'max'`，默认 `'fixed'` 保留现有 `:height` 撑满行为）；`'max'` 模式下向 `<el-table>` 互斥绑定 `:max-height="tableHeight"`（`height: undefined`），实现“少数据随内容收缩、超出视口自动封顶并在表格体内部滚动锁定表头与分页栏”；
  2. 在 `useTableLayout` 计入 `.at-table__surface` 底部边框宽度、修正 `:auto-height="0"` 边界并补齐 `#query`/`toolbar`/`pagination`/`expand-change` 联动重算与单测覆盖；
  3. 上层 `admin-web` 已新增 `src/composables/useListTableLayout.ts` 并完成全站 12 个业务页（13 张表）接入与 `ListTableLayout.spec.ts` 全绿验收。
- **核实状态**：- [x] 已随 `ateng-ui v1.1.1`（`699d219`）正式发布至 npm ➔ **`ateng-solid-admin-web` 已正式锁版 `^1.1.1`**（[`atengk/ateng-ui#380`](https://github.com/atengk/ateng-ui/issues/380)，提交 `19f79a7` / `1365732`；注：`admin-web` 已随 `U22` 升级至 `'fill'` 模式，`#380` 通用能力继续保留，关联 [ADR-0005](../../ateng-solid-admin-web/docs/adr/0005-tiered-query-collapse-and-max-auto-height-table.md) 与 [ADR-0007](../../ateng-solid-admin-web/docs/adr/0007-viewport-filled-fixed-height-table.md)）

---

### [U17] 低/中优先级（`ateng-ui v1.1.1` 已发布 ➔ **`ateng-solid-admin-web` 已正式锁版 `^1.1.1`**）：`AtengDictTag` 异步加载期间避免首帧直出原始编码值并实现字典套件同步缓存水合

- **现状与源码锚点**：`@atengk/element-plus` `AtengDictTag.vue` 在 `isLoading === true` 且 `dictItems` 尚未加载完成时，`matchingItems` 原回退构造 `{ label: String(value), value }`，且 `setup()` 未先同步读取 `DictManager.getCache(dictCode)`，导致冷缓存表格/详情组件首帧或微任务期先输出原始码值（如 `"0"`），异步请求返回后再跳变为映射标签。
- **实际落地通用改造**：上游提交 `934135a`（`feat(element-plus): 优化 AtengDictTag 冷加载占位策略并实现字典套件同步缓存水合`）已实现并关单：
  1. 命中 `DictManager.getCache(dictCode)` 时在 `setup()` 同步初始化选项；区分异步加载中与加载完成未命中，支持 `loadingMode?: 'placeholder' | 'raw'` 与 `#loading` 插槽；
  2. 上层 `admin-web` 已结合 `withDictPreload` 与 `useDetailDialogState().detailReady` 骨架门控确保列表与编辑弹窗/抽屉零首帧跳变（关联 [`atengk/ateng-solid#57`](https://github.com/atengk/ateng-solid/issues/57)）。
- **核实状态**：- [x] 已随 `ateng-ui v1.1.1`（`699d219`）正式发布至 npm ➔ **`ateng-solid-admin-web` 已正式锁版 `^1.1.1`**（[`atengk/ateng-ui#381`](https://github.com/atengk/ateng-ui/issues/381)，提交 `934135a`）

---

### [U18] 低/中优先级（`ateng-ui v1.1.1` 已发布 ➔ **`ateng-solid-admin-web` 已正式锁版 `^1.1.1`**）：修复 `AtengQueryForm` 查询加载双图标、补齐防闪烁/刷新旋转与 `ElSwitch` 无 Preflight 护栏

- **现状与源码锚点**：
  - `@atengk/element-plus` `AtengQueryForm.vue`（原 L356–L383）将查询/重置 SVG 图标放入 `<el-button>` 默认插槽而非 `#icon` / `:icon`，导致 `:loading="true"` 时与转圈图标并排渲染；且缺少查询 Loading 防闪烁开关与加载期重置按钮禁用保护；
  - `AtengTable.vue`（原 L1090–L1099, L1410–L1448）刷新工具按钮虽绑定 `.is-loading`，但未定义旋转动画；
  - 禁用 Tailwind Preflight 时 Element Plus `.el-switch__inner` 因缺少 `box-sizing: border-box` 导致内嵌文案与滑块重叠。
- **实际落地通用改造**：上游提交 `8d4c1d1` 已合入 `dev`、`Frontend CI` 全绿通过并关单：
  1. `AtengQueryForm.vue` 查询/重置改用 `<template #icon>` 与 `ElButton` `loading` 互斥切换，移除 `.at-query-form__btn-icon` 手动左间距，默认重置按钮绑定 `:disabled="disabled || displayedSearchLoading"` 并在静默期拦截重复点击/回车；
  2. `AtengQueryFormProps` 新增 Opt-in 防闪烁配置 `loadingDelay`（默认 `0` 保持兼容）与 `loadingMinDuration`（默认 `300`），复用 `@atengk/vue` `useAntiFlicker`；上层 `admin-web` 通过 `useListTableLayout.ts` 统一注入 `QUERY_FORM_LOADING_DELAY = 150`；
  3. `AtengTable.vue` 为 `.at-table__tool-btn.is-loading svg` 补齐 `at-table-spin` 旋转动画并适配 `prefers-reduced-motion`；
  4. 新增 `styles/_switch-base.scss` 在 `index.scss`（`dist/index.css`）与 `theme-pro/_switches.scss`（`dist/theme-pro.css`）共同注入 `.el-switch__core .el-switch__inner { box-sizing: border-box; }`，并从上层 `admin-web/src/styles/main.css` 移除冗余过渡 rule。
- **核实状态**：- [x] 已随 `ateng-ui v1.1.1`（`699d219`）正式发布至 npm ➔ **`ateng-solid-admin-web` 已正式锁版 `^1.1.1`**（[`atengk/ateng-ui#388`](https://github.com/atengk/ateng-ui/issues/388)，提交 `8d4c1d1`）

---

### [U19] 中优先级（`ateng-ui v1.1.1` 已发布 ➔ **`ateng-solid-admin-web` 已正式锁版 `^1.1.1`**，当前管理端暂不启用）：`@atengk/core` 升级 `DefaultRequestSigner` 对齐标准 HMAC-SHA256 统一规范签协议并新增 `RequestCipher`

- **上游实际落地**：[`atengk/ateng-ui#389`](https://github.com/atengk/ateng-ui/issues/389) 已于 `dev` 提交 `53b1aa50` 闭环关闭（远端 CI Run `45953618302` Node 20/22 全通过）：
  1. `DefaultRequestSigner` 默认保持 `canonicalPreset: 'legacy'` 兼容，显式启用 `'standard'` 时使用 WebCrypto `HMAC-SHA256`、`X-App-Id` 与 6 行入站 / 3 行出站标准规范签协议；
  2. 新增基于原生 WebCrypto（`AES-256-GCM + RSA-OAEP-SHA256`）且支持 `CipherAdapter` 国密扩展的 `RequestCipher`，并在 `createHttpClient` 中确立按明文去重、`FormData`/`Blob` 等二进制自动跳过及 **Encrypt-then-Sign** 的拦截流水线。
- **上层兼容性实测**：`ateng-solid-admin-web` 已正式锁版 `@atengk/*@^1.1.1` 并保持默认安全配置通过四合一门禁。
- **后续接入技术边界（当前暂不启用）**：
  1. 当前仅单向请求加密（前端持 `serverPublicKey` 对接服务端 `@ApiDecrypt`）完全就绪；`RequestCipherOptions`（`cipher-types.ts`）目前仍面向静态 `clientPrivateKey` 响应解密，尚无纯 SPA 会话密钥回包模式（对应 `ateng-boot#1181` `REQUEST_SESSION_KEY`）与无体 `GET` 密钥握手，若后续需要纯 SPA 双向加解密须先向 `ateng-ui` 建单补齐；
  2. 未来在 `ateng-solid-admin-web/src/utils/http.ts` 开启 `signer`/`cipher` 时，需同步复核 `transformResponse` 元数据绑定钩子与 `@atengk/core` 安全管道未解析原始响应文本校验顺序的协同。
- **准入纪律**：**严禁在 `ateng-solid-admin-web` 自写 Axios 加密/签名魔改拦截器替代底座插件**。
- **核实状态**：- [x] 已随 `ateng-ui v1.1.1`（`699d219`）正式发布至 npm ➔ **`ateng-solid-admin-web` 已正式锁版 `^1.1.1`**（[`atengk/ateng-ui#389`](https://github.com/atengk/ateng-ui/issues/389)，提交 `53b1aa50`；当前管理端保持默认配置暂不启用）

---

### [U20] 中优先级（`ateng-ui v1.1.1` 已发布 ➔ **`ateng-solid-admin-web` 已正式锁版 `^1.1.1`**）：`AtengTable` 支持插槽模式强类型 `defaultHiddenColumns` 默认隐藏列契约

- **现状与源码锚点**：
  - `AtengTable`（`packages/element-plus/src/components/table/AtengTable.vue` `parseColumnVNodes`）在 `<el-table-column>` 默认插槽模式下已支持解析列并在「列设置」与 `localStorage`（`storageKey`）中持久化列显隐及排序；
  - 但 Element Plus 原生 `TableColumnProps` TypeScript 类型中不含 `visible` 属性，导致 `vue-tsc` 严格模式下无法直接在插槽列声明 `:visible="false"`；同时 `AtengTableProps`（`table/types.ts`）缺少插槽模式可用的默认隐藏列强类型配置项，多列宽表难以在保持列配置一键恢复能力的前提下默认隐藏低频列。
- **实际落地通用改造（100% 向后兼容）**：上游提交 `603d884` 已合入 `dev` 并关单：
  1. `AtengTableProps` 新增可选属性 `defaultHiddenColumns?: readonly TableColumnKey<T>[]`（默认 `undefined`，键名沿用既有 `prop || label || String(type)` 规则），与 `:columns` 配置模式及 `<el-table-column>` 插槽模式共同兼容；
  2. 统一列默认显隐判定（`col.visible === false || defaultHiddenSet.has(key)`），保持 `localStorage[storageKey]` 已保存偏好 > 列默认显隐 > `true` 的优先级，并在点击「重置」时按 `defaultHiddenColumns` 还原默认显隐状态；
  3. 存在默认隐藏列时列设置顶部全选框正确呈现半选（`indeterminate`）并响应 `defaultHiddenColumns` 变更；上层 `admin-web` 已落地 `atengk/ateng-solid#70` 6 页列宽收口。
- **准入纪律**：**严禁在 `ateng-solid-admin-web` 通过 `as any`、`@ts-expect-error` 或强塞无类型 `visible` 属性绕过**。
- **核实状态**：- [x] 已随 `ateng-ui v1.1.1`（`699d219`）正式发布至 npm ➔ **`ateng-solid-admin-web` 已正式锁版 `^1.1.1`**（[`atengk/ateng-ui#390`](https://github.com/atengk/ateng-ui/issues/390)，提交 `603d884`）

### [U21] 中优先级（`ateng-ui v1.1.1` 已发布 ➔ **`ateng-solid-admin-web` 已正式锁版 `^1.1.1`**）：`AtengTable` 插槽模式保持 `ElTable` 直系父子上下文以对齐树形表格叶子节点缩进

- **涉及组件 / 模块**：`ateng-ui`（`@atengk/element-plus` 的 `AtengTable` 组件）
- **当前需求场景**：`ateng-solid-admin-web` 部门管理（`src/views/system/dept/index.vue`）与菜单管理（`src/views/system/menu/index.vue`）均通过 `<AtengTable row-key="id">` 配合 `<el-table-column>` 默认插槽渲染树形表格；当数据同时包含含子节点行与顶层叶子行时，同级顶层叶子行首列文本未与父节点的折叠箭头宽度对齐。
- **底座现状与缺口**：Element Plus 的 `ElTableColumn` 依赖 `instance.parent.store` 判定当前表格是否处于树形模式并决定是否为叶子行渲染 `.el-table__placeholder`（20px 占位）；此前 `AtengTable.vue` 通过 `<component :is="renderFilteredSlotColumns" />` 在 `ElTable` 与插槽 `<el-table-column>` 之间插入了一层函数式包装组件，导致 `instance.parent` 丢失 `store`，从而仅在 `:columns` 配置模式下对齐、插槽模式下顶层叶子行向左偏移 20px。
- **期望底座能力**：`AtengTable` 使用带 `withScopeId` 的渲染函数直接构造 `ElTable` VNode，并将筛选后的默认插槽列直接挂载为 `ElTable` 的 `default` 插槽子节点，保证插槽 `<el-table-column>` 始终以 `ElTable` 为直接父级、稳定继承树形列状态与 `.el-table__placeholder` 占位（上游提交 `449794d` 已合入 `dev` 且 `Frontend CI` `#46455697212` 全绿）。
- **关联议题**：[`atengk/ateng-ui#391`](https://github.com/atengk/ateng-ui/issues/391)
- **上层清理条件**：`@atengk/element-plus` 已正式发布 `1.1.1` 并锁版回写 `ateng-solid-admin-web/package.json`，业务页面零临时补丁。
- **核实状态**：- [x] 已随 `ateng-ui v1.1.1`（`699d219`）正式发布至 npm ➔ **`ateng-solid-admin-web` 已正式锁版 `^1.1.1`**（[`atengk/ateng-ui#391`](https://github.com/atengk/ateng-ui/issues/391)，提交 `449794d`，`Frontend CI` 全绿）

---

### [U22] 低/中优先级（`ateng-ui v1.1.1` 已发布 ➔ **`ateng-solid-admin-web` 已正式锁版 `^1.1.1`**）：`AtengTable` `autoHeight` 支持顶偏动态重算、`<KeepAlive>` 激活校准与纯 CSS Flex 容器满高模式（`'fill'`）

- **涉及组件 / 模块**：`ateng-ui`（`@atengk/element-plus` 的 `AtengTable` 与 `useTableLayout`）
- **当前需求场景**：`ateng-solid-admin-web` 全站 12 个系统列表页（13 张 `<AtengTable>`）按 [ADR-0007](../../ateng-solid-admin-web/docs/adr/0007-viewport-filled-fixed-height-table.md) 要求桌面横排统一铺满视口、分栏左右底边齐平，需同时解决动态横幅/页签偏移重算、`<KeepAlive>` 失活缩放误算与纯 Flex 容器满高能力。
- **实际落地通用改造（100% 向后兼容）**：上游提交 `d883692` 已合入 `dev`、`Frontend CI #46632211197` 全绿通过并关单：
  1. 新增三层顶偏重算监听（弱注入 `ATENG_PRO_LAYOUT_KEY` / `PAGE_CONTAINER_INJECTION_KEY`、前置兄弟 `ResizeObserver` 与父级 `MutationObserver`）及微任务合并调度，并在 `AtengTableExpose` 暴露 `updateLayout()` 手动校准；
  2. 新增不可见态守卫（`onDeactivated`、`!el.isConnected` 与祖先 `display: none`，兼容全屏 `position: fixed`）冻结上次有效高度，在 `onActivated` 时重同步并触发 `ElTable.doLayout()`；
  3. 扩展 `TableAutoHeightMode` 支持 `'fill'` 纯 CSS Flex 容器满高模式（挂载 `.at-table--auto-height-fill` 绑定 `height="100%"`、悬浮 `.at-table__batch-bar`、`--at-table-fill-min-height` 底线并停用多余 JS 视口高度监听）；
  4. 上层 `admin-web` 已将 `useListTableLayout` 升级至 `'fill'` 与 `pageContainerClass` 并打通全站 12 页 `h-full min-h-0` 容器链。
- **关联议题**：[`atengk/ateng-ui#392`](https://github.com/atengk/ateng-ui/issues/392)
- **上层清理条件**：`@atengk/element-plus` 已正式发布 `1.1.1` 并锁版回写 `ateng-solid-admin-web/package.json`，业务代码零临时绕过补丁。
- **核实状态**：- [x] 已随 `ateng-ui v1.1.1`（`699d219`）正式发布至 npm ➔ **`ateng-solid-admin-web` 已正式锁版 `^1.1.1`**（[`atengk/ateng-ui#392`](https://github.com/atengk/ateng-ui/issues/392)，提交 `d883692`，`Frontend CI #46632211197` 全绿）

---

### [U23] 高优先级（`ateng-ui v1.2.0` 已正式锁版）：`@atengk/element-plus` `dist/index.css` 存在裸 `.dark` / `:root.dark` 选择器泄漏污染 `<html>` 根节点

- **涉及组件 / 模块**：`ateng-ui`（`@atengk/element-plus` 的 `AtPageContainer` 与 `AtProLayout`）
- **当前需求场景**：`ateng-solid-admin-web` 全屏无滚动条页面（如 `/login` `100vh` 阶段容器）通过 `initTheme` 切换 `html.dark` 明暗主题时，要求页面保持零垂直溢出与组件零水平跳动。
- **底座现状与缺口**：经核查 `@atengk/element-plus@1.1.1` 的 `dist/index.css` 及浏览器实测，`AtPageContainer`（`.at-page-container__header.has-blur` 之后）与 `AtProLayout`（`.at-pro-layout__drawer-mask` 之后）各泄漏了一条未绑定组件类名的裸规则：`.dark { background-color: ...; border-bottom: 1px solid var(--el-border-color-darker); box-shadow: 0 2px 12px #00000059; }` 与 `:root.dark, .dark { background-color: #07090eb8; }`。当 `<html class="dark">` 生效时，`html` 根元素被意外注入 `1px` `border-bottom`，导致 `html` 高度由 `800px` 变为 `801px`，立即出现 `6px` 垂直滚动条并将整页居中内容向左挤压 `-3px`。
- **期望底座能力**：将两处暗黑样式规则严格限定在组件选择器作用域下（如 `:global(.dark) .at-page-container__header.has-blur` 与 `:global(.dark) .at-pro-layout__drawer-mask`），排查 `dist/index.css` 杜绝任何裸 `.dark` / `:root.dark` 组件样式泄漏，并补充 CSS 构建守卫断言。
- **关联议题**：[`atengk/ateng-ui#394`](https://github.com/atengk/ateng-ui/issues/394)
- **准入纪律**：遵循 [ADR-0004](../adr/0004-foundation-driven-framework-coevolution.md) 与 [底层零补丁 SOP](../agents/foundation-first-gate.md)，**严禁在 `ateng-solid-admin-web` 上层覆写覆盖 `.dark { border-bottom: none }` 掩盖底座 CSS 泄漏**。
- **核实状态**：- [x] `ateng-ui dev` 已实现并关闭 Issue（[`atengk/ateng-ui#394`](https://github.com/atengk/ateng-ui/issues/394)，提交 `f46e11f`，`baseStyleBundle.test.ts`/`AtengPageContainer.test.ts`/`AtengProLayout.test.ts` `72/72` 通过；已随 `v1.2.0` 正式发布并锁版 `^1.2.0`）

### [U24] 高优先级（第二阶段 Wave 3 / Spec 8A 前置 · `ateng-ui v1.2.0` 已正式锁版）：`@atengk/element-plus` 新增纯受控分段输入组件 `AtengOtpInput`

- **源码锚点**：`packages/element-plus/src/index.ts`、`packages/element-plus/src/components/captcha/AtengCaptcha.vue#L1-L100`
- **期望通用改造**：新增纯受控 `AtengOtpInput` 组件（默认 6 格可配、自动跳格、整串粘贴自动拆分、退格回退、支持 `numeric`/`alphanumeric` 恢复码模式、`autocomplete="one-time-code"` 及 `.vue.d.ts` / `GlobalComponents` 导出），服务自研端 MFA 登录验证与绑定交互（VBen 端复用原生 `antdv-next` `InputOTP`）。
- **关联议题**：[`atengk/ateng-ui#395`](https://github.com/atengk/ateng-ui/issues/395)
- **核实状态**：- [x] `ateng-ui dev` 已实现并关闭 Issue（[`atengk/ateng-ui#395`](https://github.com/atengk/ateng-ui/issues/395)，提交 `d1427ca`，已刷新本地 Yalc 并接入 `admin-web` 通过 `pnpm typecheck`；已随 `v1.2.0` 正式发布并锁版 `^1.2.0`）

### [U25] 中/高优先级（第二阶段 Wave 3 / Spec 8A 前置 · `ateng-ui v1.2.0` 已正式锁版）：`@atengk/barcode-vue` 拆分轻量 `./qrcode` 子路径入口

- **源码锚点**：`packages/barcode-vue/package.json#L37-L39`、`src/index.ts`、`vite.config.ts`
- **期望通用改造**：拆分 `@atengk/barcode-vue/qrcode` 独立轻量入口仅保留 `qr-code-styling`，剥离 `jsbarcode` 与 `html5-qrcode` 重依赖（根入口保持 100% 兼容）。
- **关联议题**：[`atengk/ateng-ui#396`](https://github.com/atengk/ateng-ui/issues/396)
- **核实状态**：- [x] `ateng-ui dev` 已实现并关闭 Issue（[`atengk/ateng-ui#396`](https://github.com/atengk/ateng-ui/issues/396)，提交 `9f87cc2`，已推送至本地 Yalc 仓库就绪，待 `Spec 8A` 按需接入；已随 `v1.2.0` 正式发布并锁版 `^1.2.0`）

### [U26] 高优先级（第二阶段 Wave 3 / Spec 8C 前置 · `ateng-ui v1.2.0` 已正式锁版）：`@atengk/core` & `@atengk/vue` WS `event` 字段兼容、抖动重连、自动复订与 `useWebSocket` 修复

- **源码锚点**：`packages/core/src/websocket/client.ts#L154-L159,L542-L645`、`packages/vue/src/websocket/useWebSocket.ts#L59-L143`
- **期望通用改造**：① 兼容后端 `event`（与 `type`）协议字段分发；② 带随机抖动指数退避重连；③ 断线重连自动补发群组订阅；④ 可选 `requestAnimationFrame` 批刷；⑤ 修复 `useWebSocket` 注入 `authManager`/`tenantManager` 并在 `scopeDispose` 完整调用 `destroy()`。
- **关联议题**：[`atengk/ateng-ui#397`](https://github.com/atengk/ateng-ui/issues/397)（服务自研端 `ext-screen`）
- **核实状态**：- [x] `ateng-ui dev` 已实现并关闭 Issue（[`atengk/ateng-ui#397`](https://github.com/atengk/ateng-ui/issues/397)，提交 `8f1c1aa` / `6c30a69` / `a18e1f0` / `4d55db9`，已刷新本地 Yalc 并接入 `admin-web` 通过 `pnpm typecheck`；已随 `v1.2.0` 正式发布并锁版 `^1.2.0`）

### [U27] 高优先级（第二阶段 Wave 3 / Spec 8C 前置 · `ateng-ui v1.2.0` 已正式锁版）：`@atengk/grid-layout-vue` 同步 `props.layout` 与 `scaleRatio` 修正，新增 `AtengScaleBox` 与零 `gridstack` 只读渲染器

- **源码锚点**：`packages/grid-layout-vue/src/components/AtengGridLayout.vue#L122-L156,L365-L501`、`src/types/index.ts#L16-L47`
- **期望通用改造**：① 增加 `watch(() => props.layout, ...)` 与 `scaleRatio` 坐标系矫正；② 包内新增导出 `AtengScaleBox`（等比全屏/宽适应容器）与零 `gridstack` 原生 CSS Grid `AtengGridReadonlyRenderer`（`./readonly` 轻量入口），服务自研端大屏设计器与运行态同源切换。
- **关联议题**：[`atengk/ateng-ui#398`](https://github.com/atengk/ateng-ui/issues/398)
- **核实状态**：- [x] `ateng-ui dev` 已实现并关闭 Issue（[`atengk/ateng-ui#398`](https://github.com/atengk/ateng-ui/issues/398)，提交 `9351e40` / `c821278`，已推送至本地 Yalc 仓库就绪，待 `Spec 8C` 按需接入；已随 `v1.2.0` 正式发布并锁版 `^1.2.0`）

### [U28] 中优先级（第二阶段 Wave 3 / Spec 8C · `ateng-ui v1.2.0` 已正式锁版）：`@atengk/echarts-vue` 新增实时增量预设、时序滑窗缓冲器与 `ateng-screen-dark` 主题

- **源码锚点**：`packages/echarts-vue/src/components/AtengECharts.vue#L40`、`composables/useECharts.ts#L1-L95`
- **期望通用改造**：增加 opt-in `realtime` 增量更新模式（`notMerge: false, lazyUpdate: true`）、定长滑窗追加辅助与透明背景大屏深色主题 `ateng-screen-dark`。
- **关联议题**：[`atengk/ateng-ui#399`](https://github.com/atengk/ateng-ui/issues/399)
- **核实状态**：- [x] `ateng-ui dev` 已实现并关闭 Issue（[`atengk/ateng-ui#399`](https://github.com/atengk/ateng-ui/issues/399)，提交 `1a39679` / `987c549`，已推送至本地 Yalc 仓库就绪，待 `Spec 8C` 按需接入；已随 `v1.2.0` 正式发布并锁版 `^1.2.0`）

### [U29] 低/中优先级（第二阶段 Wave 3 / Spec 8D 可选前置 · `ateng-ui v1.2.0` 已正式锁版）：`@atengk/core` & `@atengk/element-plus` 纯 TS 模板工具与轻量 `<AtengTemplateEditor>`

- **源码锚点**：`packages/core/src/`、`packages/element-plus/src/components/`（排除 `editor-vue` / `code-editor-vue` 重型依赖）
- **期望通用改造**：`@atengk/core` 新增纯 TS `${var}` 解析/校验/光标插入工具；`@atengk/element-plus` 新增 `< 15KB` 轻量受控 `<AtengTemplateEditor>`（仅服务自研端，VBen 端保持零引 `@atengk/*` 在模块内 1:1 对称手写）。
- **关联议题**：[`atengk/ateng-ui#400`](https://github.com/atengk/ateng-ui/issues/400)
- **核实状态**：- [x] `ateng-ui dev` 已实现并关闭 Issue（[`atengk/ateng-ui#400`](https://github.com/atengk/ateng-ui/issues/400)，提交 `1efd0b1`，已刷新本地 Yalc 并接入 `admin-web` 通过 `pnpm typecheck`；已随 `v1.2.0` 正式发布并锁版 `^1.2.0`）

### [U30] 高优先级（第二阶段 Wave 3 / Spec 8C 实机缺陷 · `ateng-ui v1.2.0` 已正式锁版）：`@atengk/grid-layout-vue` 支持任意非 12 列（如 24 列）动态注入 GridStack 栅格列宽与水平偏移 CSS 规则

- **源码锚点**：`packages/grid-layout-vue/src/style/index.css#L8`、`src/components/AtengGridLayout.vue#L255`
- **底座现状与缺口**：`AtengGridLayout` 允许通过 `:column="24"` 或响应式断点传入非 12 列列数（容器挂载 `.gs-24` 与 `--at-grid-columns: 24`），但 `style/index.css` 仅引入 `gridstack/dist/gridstack.min.css`（仅含 `.gs-1` 与 `.gs-12`），GridStack 10.x 运行时仅动态生成 `gs-y` / `gs-h` 而不会生成 `gs-x` / `gs-w` 样式，导致 24 列下所有 `.at-grid-item` 坍缩为 `width: 0` 并堆叠在 `left: 0` 不可见。
- **期望通用改造**：新增 `ensureGridColumnStyles(column)` 工具，在 `AtengGridLayout` 初始化及 `currentColumn` 变更时为 `column >= 2 && column !== 12` 动态幂等注入标准 `.gs-${col} > .grid-stack-item` 百分比列宽与 `[gs-x]`/`[gs-w]` 规则（兼容 SSR，不污染 1/12 列既有样式）。
- **关联议题**：[`atengk/ateng-ui#401`](https://github.com/atengk/ateng-ui/issues/401)
- **核实状态**：- [x] `ateng-ui dev` 已实现并关闭 Issue（[`atengk/ateng-ui#401`](https://github.com/atengk/ateng-ui/issues/401)，提交 `8f240d6`，`Frontend CI #49058400109` 全绿，已刷新本地 Yalc 并接入 `admin-web` 通过全量构建与单测；已随 `v1.2.0` 正式发布并锁版 `^1.2.0`）

### [U31] 高优先级（第二阶段 Wave 3 P1 / Spec 9A 前置 · `ateng-ui v1.2.0` 已正式锁版）：`@atengk/vue` 新增通用异步任务轮询状态机 `useAsyncTask`

- **源码锚点**：`packages/vue/src/index.ts#L1-L24`、`packages/vue/src/request/useRequest.ts#L59-L66,L204-L240`
- **期望通用改造**：新增纯业务中立 `useAsyncTask`，支持 `stopWhen` 终态停轮、失焦暂停与复位立查、渐进退避间隔、取消及 `onScopeDispose` `AbortController` 确定性清理（仅服务自研端，VBen 端保持零 `@atengk/*` 对称自建）。
- **关联议题**：[`atengk/ateng-ui#402`](https://github.com/atengk/ateng-ui/issues/402)（服务 `ext-task-center`）
- **核实状态**：- [x] `ateng-ui dev` 已实现并关闭 Issue（[`atengk/ateng-ui#402`](https://github.com/atengk/ateng-ui/issues/402)，提交 `b7adea6`，已通过 `pnpm pack` + `yalc --replace` 刷新本地 Yalc 并接入 `admin-web` 验证通过；已随 `v1.2.0` 正式发布并锁版 `^1.2.0`）

### [U32] 中/高优先级（第二阶段 Wave 3 P1 / Spec 9A·9C 共用前置 · `ateng-ui v1.2.0` 已正式锁版）：`@atengk/core` 新增 `triggerUrlDownload`、`download` 扩展、`sanitizeRedirectTarget` 与 WebCrypto PKCE 工具

- **源码锚点**：`packages/core/src/file/save-file.ts#L21-L65`、`packages/core/src/http/client.ts#L243-L261`、`packages/core/src/routing/router.ts#L1-L100`、`packages/core/src/auth/auth-manager.ts#L1-L90`
- **期望通用改造**：新增 `triggerUrlDownload`（规避大预签名链接进 `Blob` 内存）、扩展 `download` 可选 `method`/`onDownloadProgress`、下沉安全重定向清洗 `sanitizeRedirectTarget` 与 WebCrypto PKCE S256 工具集。
- **关联议题**：[`atengk/ateng-ui#403`](https://github.com/atengk/ateng-ui/issues/403)（服务 `ext-task-center` 与 `ext-sso-server`）
- **核实状态**：- [x] `ateng-ui dev` 已实现并关闭 Issue（[`atengk/ateng-ui#403`](https://github.com/atengk/ateng-ui/issues/403)，提交 `26b36e7` / `2291625`，已通过 `pnpm pack` + `yalc --replace` 刷新本地 Yalc 并接入 `admin-web` 验证通过；已随 `v1.2.0` 正式发布并锁版 `^1.2.0`）

### [U33] 低/中优先级（第二阶段 Wave 3 P1 / Spec 9A·9C 共用前置 · `ateng-ui v1.2.0` 已正式锁版）：`@atengk/element-plus` 增强 Excel 异步导入导出适配并沉淀一次性凭据弹窗原语

- **源码锚点**：`packages/element-plus/src/components/excel-feedback/AtengExcelFeedback.vue#L35-L83,L297`、`packages/element-plus/src/components/excel-export/AtengExcelExport.vue#L107-L128`
- **期望通用改造**：`AtengExcelFeedback` 增可选 `totalFailCount` 截断计数引导，`AtengExcelExport` 支持异步回执与静默完成提示，并可选沉淀通用一次性明文凭据安全弹窗原语（VBen 端零 `@atengk/*` 对称实现）。
- **关联议题**：[`atengk/ateng-ui#404`](https://github.com/atengk/ateng-ui/issues/404)（服务 `ext-task-center` 与 `ext-sso-server`）
- **核实状态**：- [x] `ateng-ui dev` 已实现并关闭 Issue（[`atengk/ateng-ui#404`](https://github.com/atengk/ateng-ui/issues/404)，提交 `cb87986` / `31894f9`，已通过 `pnpm pack` + `yalc --replace` 刷新本地 Yalc 并接入 `admin-web` 验证通过；已随 `v1.2.0` 正式发布并锁版 `^1.2.0`）

### [U34] 高优先级（第二阶段 Wave 3 P1 / Spec 9B 前置 · `ateng-ui v1.2.0` 已正式锁版）：`@atengk/element-plus` 新建零 Monaco 轻量 `<AtengFieldDiffTable>`

- **源码锚点**：`packages/element-plus/src/index.ts#L26-L68`
- **期望通用改造**：新建零 `monaco-editor` 依赖的结构化字段变更对比表格 `<AtengFieldDiffTable>`（中文字段名、语义标签、`onlyChanged`、集合芯片增删、超长折展/复制、脱敏护盾与暗黑适配；VBen 端基于 `antdv-next` `Table`/`Tag` 1:1 对称自建）。
- **关联议题**：[`atengk/ateng-ui#405`](https://github.com/atengk/ateng-ui/issues/405)（服务 `ext-audit-diff`）
- **核实状态**：- [x] `ateng-ui dev` 已实现并关闭 Issue（[`atengk/ateng-ui#405`](https://github.com/atengk/ateng-ui/issues/405)，提交 `f83fed7` / `4211e10`，已通过 `pnpm pack` + `yalc --replace` 刷新本地 Yalc 并接入 `admin-web` 验证通过；已随 `v1.2.0` 正式发布并锁版 `^1.2.0`）

### [U35] 高优先级（第二阶段 Wave 3 P1 / Spec 9D 阻断前置 · `ateng-ui v1.2.0` 已正式锁版）：`@atengk/flow-vue` 修复节点识别/状态刷新/导出污染并拆分 `./viewer`

- **源码锚点**：`packages/flow-vue/src/components/AtengFlowPropertyPanel.vue#L59-L62,#L155-L192`、`AtengFlowViewer.vue#L118-L140`、`AtengFlowCanvas.vue#L146`
- **期望通用改造**：修复 `isTaskNode` 误匹配 `service-task`/`cc-task` 且漏 `approval-card` 并加属性扩展槽；修复 `AtengFlowViewer` 残留状态清理与边动画实时刷新；导出剥离瞬态保留 `pointsList` 与节点宽高；拆出 `./viewer` 子路径（仅服务自研端）。
- **关联议题**：[`atengk/ateng-ui#406`](https://github.com/atengk/ateng-ui/issues/406)（服务自研端 `ext-workflow`）
- **核实状态**：- [x] `ateng-ui dev` 已实现并关闭 Issue（[`atengk/ateng-ui#406`](https://github.com/atengk/ateng-ui/issues/406)，提交 `1e17214` / `4211e10`，已基于 `4211e10` 重建 `dist` 并通过 `pnpm pack` + `yalc publish --push --replace` 推送至本地 Yalc 仓库就绪，验真 `./viewer` 入口且零 `workspace:*`，待 `Spec 9D` `T5` 接入 `admin-web`；已随 `v1.2.0` 正式发布并锁版 `^1.2.0`）

### [U36] 高优先级（第二阶段 Wave 3 P1 / Spec 9D 阻断前置 · `ateng-ui v1.2.0` 已正式锁版）：`@atengk/form-designer-vue` 统一控件命名/选项、`readonly` 修复、子表列权限与拆分 `./renderer`

- **源码锚点**：`packages/form-designer-vue/src/presets/element-plus/{widgets.ts,ecosystem.ts}`、`src/generator/CodeGenerator.ts`、`src/containers/AtengSubForm.vue`
- **期望通用改造**：统一短名与 `props.options`、补全常用控件适配器、修复 `readonly` 退化及 `elTransferAdapter`、增强 `AtengSubForm` 二级列权限与校验、暴露 `ElUpload` 直传钩子与属性面板、拆出 `./renderer` 纯渲染子路径（仅服务自研端）。
- **关联议题**：[`atengk/ateng-ui#407`](https://github.com/atengk/ateng-ui/issues/407)（服务自研端 `ext-workflow`）
- **核实状态**：- [x] `ateng-ui dev` 已实现并关闭 Issue（[`atengk/ateng-ui#407`](https://github.com/atengk/ateng-ui/issues/407)，提交 `238f043` / `4211e10`，已基于 `4211e10` 重建 `dist` 并通过 `pnpm pack` + `yalc publish --push --replace` 推送至本地 Yalc 仓库就绪，验真 `./renderer` 与 `./presets/element-plus` 入口且零 `workspace:*`，待 `Spec 9D` `T5` 接入 `admin-web`；已随 `v1.2.0` 正式发布并锁版 `^1.2.0`）

### [U37] 高优先级（Wave 3 人工验收实测缺陷 · 待底座修复）：`@atengk/element-plus` 修复 `AtengCodeView` 默认自动换行下固定行高导致文本重叠及行号错位缺陷

- **源码锚点**：`packages/element-plus/src/components/code-view/AtengCodeView.vue#L214-L246`、`packages/element-plus/src/components/code-view/style.scss#L162-L223`
- **底座现状与缺口**：`AtengCodeView` 默认开启 `wordWrap: true`（`white-space: pre-wrap; word-break: break-all`），但 `.at-code-view__line` 硬编码了 `height: 21px; line-height: 21px;` 且 `.at-code-view__gutter` 与 `.at-code-view__content` 为左右独立列渲染；当 JSON/代码含超长无空格字符串（如 RSA JWKS 公钥 `n` 模数、长 URL）触发折行时，后续行直接叠压在折行文本上且左侧行号错位；此外 `__content` 缺少 `min-width: 0`。
- **期望通用改造**：移除 `.at-code-view__line` 固定 `height: 21px`（改为 `min-height: 21px; height: auto`），重构每行行号与代码行对齐结构（`wordWrap: true` 同行同步高度、`wordWrap: false` 保持行号固定且代码列 `min-width: 0` 横向滚动），并补齐 `AtengCodeView` 对应单测回归。
- **关联议题**：[`atengk/ateng-ui#408`](https://github.com/atengk/ateng-ui/issues/408)（服务 `ext-sso-server` 等所有消费 `AtengCodeView` 的页面/弹窗）
- **准入纪律**：遵循 [ADR-0004](../adr/0004-foundation-driven-framework-coevolution.md) 与 [底层零补丁 SOP](../agents/foundation-first-gate.md)，**严禁在 `ateng-solid-admin-web` 上层通过 `:deep()` 样式覆写或临时切换 `:word-wrap="false"` 掩盖底座缺陷**；待底座修复后经 `pnpm pack` + `yalc publish --push --replace` 本地联调验证，发版前锁回正式版本号。
- **核实状态**：- [x] `ateng-ui dev` 已实现并关闭 Issue（[`atengk/ateng-ui#408`](https://github.com/atengk/ateng-ui/issues/408)，提交 `239f49c`，已通过 `pnpm pack` + `yalc publish --push --replace` 刷新至 `ateng-solid-admin-web` 并通过 `pnpm install --force` 与 `vite --force` 本地联调；已随 `v1.2.0` 正式发布并锁版 `^1.2.0`）

### [U38] 中优先级（第二阶段 Wave 3 P2 / Spec 10C 前置 · `ateng-ui v1.2.0` 已正式锁版）：`@atengk/core` & `@atengk/vue` 新增 `HttpClientOptions#getLocale` 与响应式 `locale` 上下文

- **源码锚点**：`packages/core/src/http/types.ts#L81-L156`、`interceptors.ts#L154-L171`、`packages/vue/src/context/context.ts#L27-L35`
- **期望通用改造**：`HttpClientOptions` 新增可选 `getLocale` 自动注入 `Accept-Language`（显式请求头优先）；`@atengk/vue` 全局上下文支持透出可选响应式 `locale`（仅服务自研端，VBen 端已内置且严守零 `@atengk/*`）。
- **关联议题**：[`atengk/ateng-ui#409`](https://github.com/atengk/ateng-ui/issues/409)（服务自研端 `ext-i18n`）
- **核实状态**：- [x] `ateng-ui dev` 已实现并关闭 Issue（[`atengk/ateng-ui#409`](https://github.com/atengk/ateng-ui/issues/409)，提交 `5598f3d`；已重建 `dist` 并经 `pnpm pack` + `yalc publish --push --replace` 刷新至 `admin-web` `.yalc` 与 `node_modules`，验真 `getLocale`/`locale` 导出且零 `workspace:*`，已随 `v1.2.0` 正式发布并锁版 `^1.2.0`）

### [U39] 中优先级（第二阶段 Wave 3 P2 / Spec 10C 前置 · `ateng-ui v1.2.0` 已正式锁版）：`@atengk/element-plus` 新增轻量零依赖 `AtengLocaleContext` 并接入七大核心业务组件

- **源码锚点**：`packages/element-plus/src/installer.ts#L1-L60`、`AtengTable.vue#L1189-L1216,#L1327-L1481`、`AtengUpload.vue#L108`、`AtengQueryForm`、`AtengExcelFeedback`、`AtengExcelExport`、`AtengDialog`、`AtengEmpty`
- **期望通用改造**：新建零外部 `vue-i18n` 依赖的 `AtengLocaleContext` / `provideAtengLocale`（不传时 100% 保持中文默认），实测接入 `AtengEmpty`/`AtengTable`/`AtengQueryForm`/`AtengUpload`/`AtengExcelFeedback`/`AtengExcelExport`/`AtengDialog` 七大核心业务组件。
- **关联议题**：[`atengk/ateng-ui#410`](https://github.com/atengk/ateng-ui/issues/410)（服务自研端 `ext-i18n`）
- **核实状态**：- [x] `ateng-ui dev` 已实现并关闭 Issue（[`atengk/ateng-ui#410`](https://github.com/atengk/ateng-ui/issues/410)，提交 `03d5536`；已重建 `dist` 并经 `pnpm pack` + `yalc publish --push --replace` 刷新至 `admin-web` `.yalc` 与 `node_modules`，验真 `AtengLocale`/`provideAtengLocale` 导出，已随 `v1.2.0` 正式发布并锁版 `^1.2.0`）

### [U40] 高优先级（第二阶段 Wave 3 P2 / Spec 10B 前置 · `ateng-ui v1.2.0` 已正式锁版）：`@atengk/file-viewer-vue` 补齐 `sync-assets` 资源同步、流式 `maxSizeBytes` 中止与同源 `auth: 'auto'`

- **源码锚点**：`packages/file-viewer-vue/scripts/sync-assets.mjs#L111-L183`、`src/utils/assets.ts#L153-L174`、`src/utils/fetcher.ts#L83-L180`、`AtengFileViewer.vue#L475-L504`
- **期望通用改造**：① `sync-assets.mjs` 补齐 PDF 必需的 `cmaps/`、`wasm/`、`standard_fonts/`、`fonts/cjk/` 目录同步；② `fetchRemoteFileStream` 支持 `Content-Length` 与流式累加 `maxSizeBytes` 前哨 `AbortController` 中止及 `FileSizeExceededError`；③ `auth` 支持 `'auto'` 同源模式（跨源 S3 预签名自动剥离会话头防 CORS 失败）。
- **关联议题**：[`atengk/ateng-ui#411`](https://github.com/atengk/ateng-ui/issues/411)（服务自研端 `ext-document`）
- **核实状态**：- [x] `ateng-ui dev` 已实现并关闭 Issue（[`atengk/ateng-ui#411`](https://github.com/atengk/ateng-ui/issues/411)，提交 `66e09ff`；已重建 `dist` 并经 `pnpm pack` 剥离 `workspace:*` 推入本地 Yalc 仓库就绪，验真 `FileSizeExceededError`/`maxSizeBytes`/`RemoteFileAuthMode` 导出，待 `Spec 10B` 按需接入；已随 `v1.2.0` 正式发布并锁版 `^1.2.0`）

### [U41] 中优先级（第二阶段 Wave 3 P2 / Spec 10B 前置 · `ateng-ui v1.2.0` 已正式锁版）：`@atengk/print-vue` `PdfExportDriver` 与 `LodopDriver` 改为按需动态导入或拆分轻量子路径

- **源码锚点**：`packages/print-vue/package.json#L9-L16`、`src/index.ts#L96-L109`、`src/composables/usePrint.ts#L12-L35`
- **期望通用改造**：将 `usePrint.ts` 顶层静态导入及立即实例化的 `PdfExportDriver`（`jspdf` + `html2canvas`）与 `LodopDriver` 改为按需动态 `import()` 并拆分 `./pdf` / `./lodop` 轻量子路径入口，隔离重型包体量。
- **关联议题**：[`atengk/ateng-ui#412`](https://github.com/atengk/ateng-ui/issues/412)（服务自研端 `ext-document`）
- **核实状态**：- [x] `ateng-ui dev` 已实现并关闭 Issue（[`atengk/ateng-ui#412`](https://github.com/atengk/ateng-ui/issues/412)，提交 `53e8c0c` / `5e94456`；已重建 `dist` 并经 `pnpm pack` 剥离 `workspace:*` 推入本地 Yalc 仓库就绪，验真 `./pdf`、`./lodop` 导出及 `usePrint` 剥离 `onSuccess`/`onError` 修复产物，待 `Spec 10B` 按需接入；已随 `v1.2.0` 正式发布并锁版 `^1.2.0`）

### [U42] 极高优先级 / 阻断对接（第二阶段 Wave 3 P2 / Spec 10D 前置 · `ateng-ui v1.2.0` 已正式锁版）：`@atengk/ai-chat-vue` & `@atengk/core` 支持注入自定义 `StreamClient`、动态请求头工厂、修复重发与附件丢失并按命名 SSE 多路分流

- **源码锚点**：`core/src/stream/{client,parser}.ts`、`useAiChat.ts#L13,#L186,#L287,#L354-L366,#L685,#L697,#L729`、`ReasoningDemuxer.ts#L186`
- **期望通用改造**：① `@atengk/core` 新增 `StreamClientOptions.defaultHeaders` 动态请求头工厂（`7540628`），`UseAiChatOptions` 支持注入自定义 `StreamClient` 解除硬编码全局单例依赖；② 修复 `regenerate`/`editMessage` 丢失 `headers`/`extraBody` 与请求体丢弃 `attachments` 缺陷；③ `onMessage` 消费 `SseEvent.event` 按 `reasoning`/`rag_retrieved`/`citation`/`tool_call`/`guardrail_replaced`/`done`/`error` 分流（拦截 `"[DONE]"` 不混入正文）。
- **关联议题**：[`atengk/ateng-ui#413`](https://github.com/atengk/ateng-ui/issues/413)（服务自研端 `ext-ai`）
- **核实状态**：- [x] `ateng-ui dev` 已实现并关闭 Issue（[`atengk/ateng-ui#413`](https://github.com/atengk/ateng-ui/issues/413)，提交 `7540628` / `da35df4` / `1c8020e`；`@atengk/core` 已刷新同步至 `admin-web` 并验真 `defaultHeaders`，`@atengk/ai-chat-vue` 已推入本地 Yalc 仓库就绪并验真 `streamClient` 导出，待 `Spec 10D` 按需接入；已随 `v1.2.0` 正式发布并锁版 `^1.2.0`）

### [U43] 高优先级（第二阶段 Wave 3 P2 / Spec 10D 前置 · `ateng-ui v1.2.0` 已正式锁版）：`@atengk/ai-chat-vue` `ChatMessage` 增补引用溯源模型与插槽并全面支持异步 `Promise` 形态 `StorageAdapter`

- **源码锚点**：`packages/ai-chat-vue/src/types/index.ts#L312-L367`、`AtengAiChat.vue#L45-L59`、`AtengChatMessage.vue#L1-L295`、`useAiChat.ts#L63`、`useAiChatSessions.ts#L56`、`StorageAdapter.ts`
- **期望通用改造**：① `ChatMessage` 增量支持 `citations` 与 `retrievedDocs`，组件补齐 `#citations` 作用域插槽与默认折叠溯源列表；② `useAiChat` / `useAiChatSessions` 全面 `async/await` 兼容 `Promise` 形态 `StorageAdapter` 以接入服务端持久化会话。
- **关联议题**：[`atengk/ateng-ui#414`](https://github.com/atengk/ateng-ui/issues/414)（服务自研端 `ext-ai`）
- **核实状态**：- [x] `ateng-ui dev` 已实现并关闭 Issue（[`atengk/ateng-ui#414`](https://github.com/atengk/ateng-ui/issues/414)，提交 `e20d3ab` / `1c8020e` / `c3e5de4`；已重建 `dist` 并经 `pnpm pack` 剥离 `workspace:*` 推入本地 Yalc 仓库就绪，验真 `citations`/`retrievedDocs` 导出，待 `Spec 10D` 按需接入；已随 `v1.2.0` 正式发布并锁版 `^1.2.0`）

### [U44] 高优先级（第二阶段 Wave 3 P2 / Spec 10B 联调修复 · `ateng-ui v1.2.0` 已正式锁版）：`@atengk/file-viewer-vue` 将 `scripts/sync-assets.mjs` 纳入发布清单并修复 pnpm 符号链接与寻址优先级

- **源码锚点**：`packages/file-viewer-vue/package.json#L17-L20`、`packages/file-viewer-vue/scripts/sync-assets.mjs#L180-L206,#L505-L539`、`packages/file-viewer-vue/test/syncAssets.test.ts`
- **通用修复内容**：① `package.json` `"files"` 增补 `"scripts"`，确保 `pnpm pack` / Yalc / npm 发布产物完整包含离线同步脚本；② `resolveSearchBase()` 无入参时改为消费侧 `process.cwd()/node_modules` 优先，并优先命中含 `.pnpm` 虚拟存储的目录；③ 导出 `isExecutedDirectly(argvPath, modulePath)`，基于 `fs.realpathSync` 归一化（Windows 兼容盘符大小写）修复 pnpm 符号链接下 CLI 静默空跑缺陷。
- **关联议题**：[`atengk/ateng-ui#415`](https://github.com/atengk/ateng-ui/issues/415)（服务自研端 `ext-document` 离线资产构建同步闭环）
- **核实状态**：- [x] `ateng-ui dev` 已实现并关闭 Issue（[`atengk/ateng-ui#415`](https://github.com/atengk/ateng-ui/issues/415)，提交 `222ff57`，单包 `typecheck`/`test`（14 文件 116 项）/`build` 通过，已通过 `pnpm pack` 解压验真包含 `scripts/sync-assets.mjs` 且零 `workspace:*` 并 `yalc publish --push --replace` 刷新本地 Yalc 仓库；已随 `v1.2.0` 正式发布并锁版 `^1.2.0`）

### [U45] 中优先级（第二阶段 Wave 3 P2 / Spec 10B 联调修复 · `ateng-ui v1.2.0` 已正式锁版）：`@atengk/file-viewer-vue` 兼容 `@file-viewer/ppt@1.x` 纯 TS 引擎离线资产同步并修正 `pptWorkerUrl` 映射

- **源码锚点**：`packages/file-viewer-vue/src/utils/assets.ts#L168-L174`、`packages/file-viewer-vue/scripts/sync-assets.mjs`、`packages/file-viewer-vue/test/{assets,syncAssets}.test.ts`
- **通用修复内容**：① `createTieredAssetOptions().presentation.pptWorkerUrl` 从误指的 `pptx.worker.js` 修正为独立的 `ppt.worker.js`；② `sync-assets.mjs` 新增 `resolveFirstInPackage`、`detectPptRuntimeMode` 与 `isPlaceholderAssetFile`，同时兼容 `@file-viewer/ppt@1.x`（`ts-v1`：`dist/pptjs.mjs`、`dist/pptjs.worker.js`）与 `0.3.x`（`native-wasm`），新增同步 `ppt.worker.js`；③ 在 `ts-v1` 模式下将 `ppt-native.wasm` 与 `ppt-font-cjk.otf` 标为非必需并自动清理旧占位文件，`assets-manifest.json` 增记 `pptRuntimeMode` 供独立校验使用；④ CLI 日志输出改用 `process.stdout.write`，消除消费侧 `no-console` 告警。
- **关联议题**：[`atengk/ateng-ui#416`](https://github.com/atengk/ateng-ui/issues/416)（服务自研端 `ext-document` 离线资产 `--strict` 闭环）
- **核实状态**：- [x] `ateng-ui dev` 已实现并关闭 Issue（[`atengk/ateng-ui#416`](https://github.com/atengk/ateng-ui/issues/416)，提交 `74e3e4d`，单包 `typecheck`/`lint`（0 error / 0 warning）/`test`（14 文件 117 项）/`build` 通过，经 `pnpm pack` 解压验真并 `yalc publish --push --replace` 刷新至 `ateng-solid-admin-web` 后实测 `sync-assets.mjs --strict` 退出码 `0`（`pptRuntimeMode: "ts-v1"`、`7/7` 核心文件与 `4/4` 目录全绿且旧占位文件已清理）；已随 `v1.2.0` 正式发布并锁版 `^1.2.0`）

### [U46] 高优先级（Wave 3 P2 走查根治 · `ateng-ui v1.2.0` 已正式锁版）：`@atengk/file-viewer-vue` 外置 `@file-viewer/core` 与 `@file-viewer/renderer-text`

- **源码锚点**：`packages/file-viewer-vue/vite.config.ts#L34-L42`
- **通用修复内容**：`rollupOptions.external` 补齐 `'@file-viewer/core'` 与 `'@file-viewer/renderer-text'`，构建产物从 60+ 内联 chunk（含裸 `require("../api")`）收敛为单入口 `dist/index.{js,cjs}` + `dist/index.css`，消除消费侧 Vite `optimizeDeps` 临时特判。
- **关联议题**：[`atengk/ateng-ui#417`](https://github.com/atengk/ateng-ui/issues/417)
- **核实状态**：- [x] `ateng-ui dev` 已修复并提交（提交 `2827558`，已关闭 [`atengk/ateng-ui#417`](https://github.com/atengk/ateng-ui/issues/417)），已通过 `pnpm pack` + Yalc 推送联调验证（`admin-web` 已移除 `optimizeDeps` 特判，`.docx` 预览正常）；已随 `v1.2.0` 正式发布并锁版 `^1.2.0`

### [U47] 中优先级（Wave 3 P2 走查根治 · `ateng-ui v1.2.0` 已正式锁版）：`@atengk/element-plus` `AtengDrawer` 新增 `showFooter` 属性

- **源码锚点**：`packages/element-plus/src/components/drawer/{types.ts,AtengDrawer.vue}`、`packages/element-plus/test/AtengDrawer.test.ts`
- **通用修复内容**：新增可选属性 `showFooter?: boolean`（默认 `true`，100% 向后兼容）；`AtengDrawer.vue` 为 `<template #footer>` 增加 `v-if="showFooter"`，支持只读详情抽屉彻底隐藏底部操作栏；补充 `showFooter: false` 单元测试。
- **关联议题**：[`atengk/ateng-ui#418`](https://github.com/atengk/ateng-ui/issues/418)
- **核实状态**：- [x] `ateng-ui dev` 已修复并提交（提交 `2827558`，已关闭 [`atengk/ateng-ui#418`](https://github.com/atengk/ateng-ui/issues/418)，`AtengDrawer.test.ts` 17/17 通过），经彻底清旧 Yalc store 后重推联调验证（`admin-web` 抽屉头部关闭图标与只读无底部按钮均已截图复核）；已随 `v1.2.0` 正式发布并锁版 `^1.2.0`

### [U48] 高优先级（Wave 3 P2 走查根治 · `ateng-ui v1.2.0` 已正式锁版）：`@atengk/ai-chat-vue` 修复流式写入非响应式对象与气泡末尾多余换行

- **源码锚点**：`packages/ai-chat-vue/src/composables/useAiChat.ts#L345-L355`、`packages/ai-chat-vue/src/styles/index.css#L270-L275`
- **通用修复内容**：① `useAiChat.ts` 在 `messages.value.push(rawAssistantMessage)` 后取回数组内 Vue reactive Proxy 引用再写入流式增量，修复流式输出无法实时逐字刷新缺陷；② `styles/index.css` 将 `.at-ai-chat__bubble` 的 `white-space: pre-wrap` 改为 `normal`，消除 Markdown `<p>...</p>\n` 末尾换行撑高气泡问题。
- **关联议题**：[`atengk/ateng-ui#419`](https://github.com/atengk/ateng-ui/issues/419)
- **核实状态**：- [x] `ateng-ui dev` 已修复并提交（提交 `2827558`，已关闭 [`atengk/ateng-ui#419`](https://github.com/atengk/ateng-ui/issues/419)，`useAiChat.test.ts` 13/13 通过），经彻底清旧 Yalc store 后重推联调验证（`admin-web` 真流式逐字刷新、思考链折叠与气泡紧凑排版均已复核）；已随 `v1.2.0` 正式发布并锁版 `^1.2.0`

---

## 4. 发版前历史弃用写法净切清理追踪（`v1.2.0` / `v1.1.0` 已全部随正式版生效）

以下净切移除 `@Deprecated` 与旧版兼容包装的 Issue 已全部随三座底座本次正式版发布生效：

- [x] **`ateng-boot` (`v1.2.0`)**：[`#1135`](https://github.com/atengk/ateng-boot/issues/1135)（`core`/`web`/`mybatis-plus`/`excel`/`observability`/`openapi`，提交 `d7bd5a29`）、[`#1136`](https://github.com/atengk/ateng-boot/issues/1136)（`redis`/`satoken`，提交 `db051125`）、[`#1137`](https://github.com/atengk/ateng-boot/issues/1137)（`job`/`ai`/`notification`/`tcp`，提交 `3a9794a5`）
- [x] **`ateng-cloud` (`v1.1.0`)**：[`#206`](https://github.com/atengk/ateng-cloud/issues/206)（`dubbo`/`nacos`，提交 `f5e54848`）
- [x] **`ateng-ui` (`v1.1.0`)**：[`#366`](https://github.com/atengk/ateng-ui/issues/366)（`@atengk/vue` `superAdminRole`、`@atengk/element-plus` `filterColumnVNodes` 旧签名，提交 `96b7845a`）
