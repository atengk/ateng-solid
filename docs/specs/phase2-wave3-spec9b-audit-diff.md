# 第二阶段 Wave 3 详细实施规格 — Spec 9B：字段级数据变更 Diff 审计 (`ext-audit-diff`)

> **文档状态**：`已定稿 · B63 / B69 (ateng-boot 1.2.2-SNAPSHOT)、C20 (ateng-cloud 1.1.2-SNAPSHOT) 与 U34 (ateng-ui yalc) 均已在底座 dev 闭环并刷新本地联调环境，可按 T1 ~ T6 依次推进实现（合入 main 前仍须锁回底座正式版）`（依据 [`AGENTS.md`](../../AGENTS.md) 重型任务门禁）。
>
> **上游蓝图与决策真源**：[Wave 3 (P1) 总蓝图](./phase2-wave3-p1-extensions-blueprint.md) · [P1-3 字段级变更 Diff 审计三底座调研](./_research/phase2-wave3-p1-audit-diff-foundations.md) · [`ADR-0005`（可插拔扩展模型）](../adr/0005-kernel-plus-pluggable-extensions.md) · [`ADR-0007`（列表脱敏与详情真明文契约）](../adr/0007-api-list-masking-and-detail-plaintext-contract.md) · [`ADR-0008`（脚手架脱壳与引用计数裁剪）](../adr/0008-scaffold-customization-and-agent-handoff.md) · [`ADR-0010`（双轨管理端架构）](../adr/0010-dual-admin-web-vben-architecture.md) · [`ADR-0021`（字段级变更审计架构与脱敏隔离决策）](../../ateng-solid-server/docs/adr/0021-ext-audit-diff-architecture.md) · [`contracts.md`](../agents/contracts.md) · [`foundation-enhancements-checklist.md`](./foundation-enhancements-checklist.md)
>
> **关联路线图与上游底座单**：Spec 主工单 [`atengk/ateng-solid#246`](https://github.com/atengk/ateng-solid/issues/246) · 总路线图 [`atengk/ateng-solid#190`](https://github.com/atengk/ateng-solid/issues/190) · 调研单 [`#231`](https://github.com/atengk/ateng-solid/issues/231) · 确立单 [`#235`](https://github.com/atengk/ateng-solid/issues/235) · P1 收口单 [`#237`](https://github.com/atengk/ateng-solid/issues/237) · 后端底座 [`B63` (`atengk/ateng-boot#1234`)](https://github.com/atengk/ateng-boot/issues/1234)、[`B69` (`#1240`)](https://github.com/atengk/ateng-boot/issues/1240) · 网关底座 [`C20` (`atengk/ateng-cloud#221`)](https://github.com/atengk/ateng-cloud/issues/221) · 前端底座 [`U34` (`atengk/ateng-ui#405`)](https://github.com/atengk/ateng-ui/issues/405)

---

## 1. 范围收敛、模块边界与明确非目标

### 1.1 本期交付范围（Spec 9B）

1. **共享内核纯 Java 声明式 SPI（`ateng-solid-common/spi/audit`）**：
   - 新增零 `ateng-boot-audit-diff`、零 ORM、零 Web 依赖的纯 Java 契约包 `io.github.atengk.solid.common.spi.audit`：`AuditDiffService`（含 `default boolean isEnabled() { return false; }`、`record(AuditDiffCommand)` 与供二开或简单 POJO 复用的 `recordObjectDiff(...)`）、不可变指令载体 `AuditDiffCommand` / `AuditDiffFieldSpec` / `AuditDiffCollectionSpec` / `AuditDiffLabeledValue`、`AuditDiffBizTypes` 常量集、`NoopAuditDiffService` 及 `@ConditionalOnMissingBean` 自动装配类 `AuditDiffCommonAutoConfiguration`。
   - 保证 `ext-audit-diff` 停用或被 `customize.sh --mode full` 物理裁剪后，核心业务代码零快照组装、零关联标签查表、零反射与零数据库写入开销，且 100% 遵守 `ArchitectureGuardTest` 规则 11/16/18。
2. **官方可插拔扩展 `ateng-solid-ext-audit-diff`（纯单模块 · 双态同源）**：
   - 同源装配至 `ateng-solid-bootstrap` 与 **`ateng-solid-cloud-system`**（因 `ProfileController` 写库全部经 `RemoteUserServiceImpl` 落在 `system`，不拆分 `-api` 模块，不挂载 `cloud-auth`），坚守 `requiresExtensions: []`；
   - 新增 `ExtAuditDiffEnvironmentPostProcessor` 自动将 `ateng.boot.audit-diff.enabled` 推导对齐 `ateng.solid.ext.audit-diff.enabled`（默认 `false`），并锁定默认 `after-commit=true`、`async=true`、`record-when-unchanged=false`；`SolidExtensionDescriptor` 声明 `audit-diff`、`isTenantPackageGated() = true`；
   - 独立双库 Flyway（`ExtensionFlywayConventions`：`ext_audit_diff`，历史表 `flyway_schema_history_ext_audit_diff`，顺位 `order = 200`）独占只读单表 **`ext_audit_diff`**（`BaseIdEntity` + `TenantAware<Long>`，无软删/无乐观锁，`trace_id` 可空配非唯一组合索引，增设 `biz_label VARCHAR(128)`、`operate_type SMALLINT` 对齐 `OperateTypeEnum`，`diff_items_json` 为 MySQL `MEDIUMTEXT` / PostgreSQL `TEXT`）；在 `4000 审计安全` 下幂等写入确定性菜单与权限种子 **`60000 ~ 60001`**（`platform_only = 0`）；独占业务错误码段 **`121000 ~ 121999`**（首期收敛 `121001 ~ 121006`）；
   - 桥接 `ateng-boot-audit-diff` 落地三道永久不可逆防线（PII 显式 `SensitiveType` 掩码、口令/加密熔断 `***[ENCRYPTED_CHANGED]`、`SysConfigDiffFieldRedactor` 动态遮蔽 `***[PROTECTED]`）、重名菜单上下文译文固化、落盘保真/详情出参集合芯片归并（且 `ENCRYPTED`/`REDACTED` 纵深置空 `rawValue`）、4 个纯只读端点（`@SaCheckPermission("ext:audit-diff:list")`）、每日 `03:50` 分布式锁 ANSI 两步批 `1000` 物理清理，以及仅在开启自动清理（`retention-days > 0`）时检查 `StringRedisTemplate` 的 `ExtAuditDiffProdFailFastGuard`。
3. **`ateng-solid-system` 8 大核心治理域（10 项 `bizType`）与个人中心接入**：
   - 在 `SysUserService`、`RemoteUserServiceImpl`、`SysRoleService`、`SysMenuService`、`SysDeptService`、`SysPostService`、`SysTenantService`、`SysTenantPackageService`、`SysConfigService`、`SysDictService` 精确接入 `if (auditDiffService.isEnabled())` 声明式变更记录，覆盖用户、角色、菜单、部门、岗位、租户、租户套餐、系统参数、字典类型与字典数据；
   - 严格贯彻个人中心 `ownerTenantId` 防泄漏（跳过 `upgradePasswordHash` 静默升级）、显式批量删改拆 N 条共享 `traceId`、同步/异步 Excel 导入与 4 类隐式级联不拆写、休眠扩展菜单 `preservedDisabledIds` 零误报零泄漏。
4. **Cloud 网关、Compose 围栏、裁剪清单与双轨前端第 6 壳位联动**：
   - Cloud 网关与 Nacos 模板新增 `solid-ext-audit-diff`（`/admin/ext/audit-diff/**` ➔ `lb://ateng-solid-cloud-system`，强制登录零白名单），与 `[C20]` `GatewayTraceFilter` 入站校准协同对齐跨壳 `traceId`；
   - `deploy/compose/.env.example` 与 `scripts/customize/extensions-manifest.mjs` 注册 `id: 'audit-diff'`（无新增 `SHARED_FOUNDATION_ASSETS`，`ateng-boot-audit-diff` 随 `audit-diff` 同步物理裁剪）；
   - 双轨管理端同步扩充 `SOLID_SLOT_TARGETS` 新增第 6 核心壳位 **`'oper-log-detail'`** 并挂载至 `OperLogDetailDrawer`（静默双门控、首条展开/余项折叠、`inline` 默认/切换分列、超限导流），独立落地 `/ext/audit-diff`（1440px 列宽预算、`880px` 详情抽屉 `split` 默认、双向 `?traceId=` 跳转闭环及双轨 `oper-log/index.vue` 读取初始 `route.query.traceId`）：自研端消费 `[U34]` `<AtengFieldDiffTable>`，VBen 端严守 `ADR-0010` 零 `@atengk/*` 以 `antdv-next` `Table`/`Tag` 1:1 对称自建。

### 1.2 明确非目标（Out of Scope）

1. **严禁修改 `sys_oper_log` 等任何内核系统表结构**：不改动既有操作日志实体与 DDL，坚持 `trace_id` 可空弱关联；
2. **严禁启用 `ateng-boot-mybatis-plus` 既有的 `@AuditChange` / `DataChangeAuditInterceptor`**：保持其默认关闭，不做全表 SQL 拦截回查；
3. **严禁修改外部三大底座（`ateng-boot`、`ateng-cloud`、`ateng-ui`）源码**；
4. **严禁拆分 `-api` 切片或挂载至 `cloud-auth`**：个人中心业务写库均在 `system` `RemoteUserServiceImpl` 完成，认证壳保持零增量依赖；
5. **严禁逐行审计 Excel 批量导入及隐式级联副产物，严禁记录登录期静默哈希升级**：同步/异步用户导入不写入 `ext_audit_diff`；`createTenant` 初始化派生对象、套餐/菜单/部门/字典默认标志级联不拆子记录；`upgradePasswordHash` 不记 Diff；
6. **严禁向任何角色开放敏感/加密审计值的明文回看后门**：`MASKED`、`ENCRYPTED`、`REDACTED` 对超级管理员同样永久不可逆；
7. **严禁开放后台手工增删改审计记录接口或首期 Excel 导出接口**；
8. **自研端严禁引入 `monaco-editor` / `@atengk/code-editor-vue`，VBen 端严禁引入任何 `@atengk/*` 依赖包**。

---

## 2. 共享内核最小增量深接缝（`ateng-solid-common/spi/audit`）

### 2.1 纯 Java 声明式契约与无害 `Noop` 自动装配

在 `ateng-solid-common` 的 `io.github.atengk.solid.common.spi.audit` 包下新增以下纯 Java 契约（仅依赖 JDK 与 `ateng-boot-core` 的 `OperateTypeEnum`、`SensitiveType`、`AsyncContext`，**严禁引用 `ateng-boot-audit-diff`、ORM 或 Web 类**；所有载荷 `record` / DTO 实现 `Serializable`；**严禁向任何辅助枚举实现 `IBaseEnum`** 防污染内核 `/admin/system/enums`）：

1. **核心 10 项标准 `bizType` 常量（`AuditDiffBizTypes`）**：
   ```java
   package io.github.atengk.solid.common.spi.audit;

   /**
    * 核心系统域标准字段变更审计业务类型编码常量（非 IBaseEnum，避免污染内核静态枚举接口）。
    */
   public final class AuditDiffBizTypes {

       public static final String SYS_USER = "sys_user";
       public static final String SYS_ROLE = "sys_role";
       public static final String SYS_MENU = "sys_menu";
       public static final String SYS_DEPT = "sys_dept";
       public static final String SYS_POST = "sys_post";
       public static final String SYS_TENANT = "sys_tenant";
       public static final String SYS_TENANT_PACKAGE = "sys_tenant_package";
       public static final String SYS_CONFIG = "sys_config";
       public static final String SYS_DICT_TYPE = "sys_dict_type";
       public static final String SYS_DICT_DATA = "sys_dict_data";

       private AuditDiffBizTypes() {
       }
   }
   ```

2. **结构化声明式字段与集合明细（`AuditDiffFieldSpec`、`AuditDiffLabeledValue`、`AuditDiffCollectionSpec`）**：
   ```java
   package io.github.atengk.solid.common.spi.audit;

   import io.github.atengk.boot.core.enums.SensitiveType;
   import java.io.Serializable;

   /**
    * 显式字段变更对比描述（在业务核零注解声明脱敏策略、加密标记与同步译文）。
    */
   public record AuditDiffFieldSpec(
           String fieldName,
           String fieldLabel,
           Object oldValue,
           Object newValue,
           SensitiveType sensitiveType,
           boolean encrypted,
           String dictType,
           Class<?> enumClass,
           String oldDisplayValue,
           String newDisplayValue,
           int order
   ) implements Serializable {

       public static AuditDiffFieldSpec of(String fieldName, String fieldLabel,
                                             Object oldValue, Object newValue, int order) {
           return new AuditDiffFieldSpec(
                   fieldName, fieldLabel, oldValue, newValue,
                   SensitiveType.NONE, false, null, null, null, null, order
           );
       }

       public static AuditDiffFieldSpec withDisplay(String fieldName, String fieldLabel,
                                                      Object oldValue, Object newValue,
                                                      String oldDisplayValue, String newDisplayValue,
                                                      int order) {
           return new AuditDiffFieldSpec(
                   fieldName, fieldLabel, oldValue, newValue,
                   SensitiveType.NONE, false, null, null, oldDisplayValue, newDisplayValue, order
           );
       }

       public static AuditDiffFieldSpec sensitive(String fieldName, String fieldLabel,
                                                    Object oldValue, Object newValue,
                                                    SensitiveType sensitiveType, int order) {
           return new AuditDiffFieldSpec(
                   fieldName, fieldLabel, oldValue, newValue,
                   sensitiveType == null ? SensitiveType.NONE : sensitiveType,
                   false, null, null, null, null, order
           );
       }

       public static AuditDiffFieldSpec encrypted(String fieldName, String fieldLabel,
                                                    Object oldValue, Object newValue, int order) {
           return new AuditDiffFieldSpec(
                   fieldName, fieldLabel, oldValue, newValue,
                   SensitiveType.NONE, true, null, null, null, null, order
           );
       }

       public static AuditDiffFieldSpec withEnum(String fieldName, String fieldLabel,
                                                   Object oldValue, Object newValue,
                                                   Class<?> enumClass, int order) {
           return new AuditDiffFieldSpec(
                   fieldName, fieldLabel, oldValue, newValue,
                   SensitiveType.NONE, false, null, enumClass, null, null, order
           );
       }

       public static AuditDiffFieldSpec withDict(String fieldName, String fieldLabel,
                                                   Object oldValue, Object newValue,
                                                   String dictType, int order) {
           return new AuditDiffFieldSpec(
                   fieldName, fieldLabel, oldValue, newValue,
                   SensitiveType.NONE, false, dictType, null, null, null, order
           );
       }
   }
   ```

   ```java
   package io.github.atengk.solid.common.spi.audit;

   import java.io.Serializable;
   import java.util.Collections;
   import java.util.List;

   /**
    * 同步固化译文的集合元素值对（rawValue 仅留底 machine-readable，displayLabel 用于展示芯片）。
    */
   public record AuditDiffLabeledValue(
           String rawValue,
           String displayLabel
   ) implements Serializable {
   }

   /**
    * 显式集合关联字段对比描述（如 roleIds / postIds / menuIds / deptIds）。
    */
   public record AuditDiffCollectionSpec(
           String fieldName,
           String fieldLabel,
           List<AuditDiffLabeledValue> oldItems,
           List<AuditDiffLabeledValue> newItems,
           int order
   ) implements Serializable {

       public AuditDiffCollectionSpec {
           oldItems = oldItems == null ? Collections.emptyList() : List.copyOf(oldItems);
           newItems = newItems == null ? Collections.emptyList() : List.copyOf(newItems);
       }
   }
   ```

3. **聚合上报指令与公共服务门面（`AuditDiffCommand`、`AuditDiffService`、`NoopAuditDiffService`、`AuditDiffCommonAutoConfiguration`）**：
   ```java
   package io.github.atengk.solid.common.spi.audit;

   import io.github.atengk.boot.core.audit.OperateTypeEnum;
   import java.io.Serializable;
   import java.util.Collections;
   import java.util.LinkedHashMap;
   import java.util.List;
   import java.util.Map;

   /**
    * 结构化字段变更上报指令（支持聚合单实体基本字段 + 关联集合 + 平台/个人中心租户覆盖）。
    */
   public record AuditDiffCommand(
           String bizType,
           String bizName,
           String bizId,
           String bizLabel,
           OperateTypeEnum operateType,
           Long tenantIdOverride,
           List<AuditDiffFieldSpec> fields,
           List<AuditDiffCollectionSpec> collections,
           Map<String, Object> extra
   ) implements Serializable {

       public AuditDiffCommand {
           fields = fields == null ? Collections.emptyList() : List.copyOf(fields);
           collections = collections == null ? Collections.emptyList() : List.copyOf(collections);
           extra = extra == null ? Collections.emptyMap() : Collections.unmodifiableMap(new LinkedHashMap<>(extra));
       }
   }
   ```

   ```java
   package io.github.atengk.solid.common.spi.audit;

   import io.github.atengk.boot.core.audit.OperateTypeEnum;
   import java.util.Map;

   /**
    * 字段级数据变更 Diff 审计公共 SPI（停用或物理裁剪时自动由 NoopAuditDiffService 零开销退避）。
    */
   public interface AuditDiffService {

       /**
        * 返回字段变更审计能力是否激活。核心域调用方在组装改前/改后快照与关联译文前必须先检查此开关。
        *
        * @return 启用返回 {@code true}，默认 {@code false}
        */
       default boolean isEnabled() {
           return false;
       }

       /**
        * 显式提交结构化字段与集合变更对比指令（同步计算与脱敏冻结上下文，提交后异步落库）。
        *
        * @param command 结构化变更指令
        */
       void record(AuditDiffCommand command);

       /**
        * 面向二开或轻量 POJO 对象的通用对象对比与记录快捷入口（底层直连引擎对比）。
        *
        * @param bizType     业务类型编码
        * @param bizName     业务展示名
        * @param bizId       业务主键字符串
        * @param bizLabel    目标对象当时可读名称
        * @param operateType 操作类型枚举
        * @param before      变更前对象（创建时为 null）
        * @param after       变更后对象（删除时为 null）
        * @param extra       可选扩展上下文（支持传入 tenantIdOverride 等）
        */
       default void recordObjectDiff(String bizType, String bizName, String bizId, String bizLabel,
                                     OperateTypeEnum operateType, Object before, Object after,
                                     Map<String, Object> extra) {
       }
   }
   ```

   - **`NoopAuditDiffService`**：实现 `AuditDiffService`，`isEnabled()` 恒返回 `false`，`record(...)` 与 `recordObjectDiff(...)` 为空操作；
   - **`AuditDiffCommonAutoConfiguration`**（注册于 `ateng-solid-common` `AutoConfiguration.imports`）：`@AutoConfiguration` + `@Bean @ConditionalOnMissingBean(AuditDiffService.class)` 注册 `NoopAuditDiffService`。

4. **二开扩展业务类型元数据 SPI（可选扩展点）**：
   - 在 `io.github.atengk.solid.common.spi.audit` 定义只读契约 `AuditDiffBizTypeProvider`（`Map<String, String> getBizTypes()`，仅包含 `bizType -> bizName`），`ext-audit-diff` 启动时自动聚合所有 Bean（含内置 10 项系统域与二开 `biz-*` 自定义项）供 `/admin/ext/audit-diff/biz-types` 展示。

### 2.2 ArchUnit 架构守卫边界

- `ateng-solid-common/spi/audit` **严禁**引用 `ateng-boot-audit-diff`、`ateng-solid-system`、`ateng-solid-auth`、`ateng-solid-security` 或任何 Spring Web/MyBatis 类；
- `ateng-solid-ext-audit-diff` 严格位于 `io.github.atengk.solid.ext.auditdiff..`，受 `ArchitectureGuardTest` 规则 18 约束：**严禁依赖 `ateng-solid-system`、`ateng-solid-auth`、`ateng-solid-security` 或任何其他 `ext-*` 模块**；规则 15 约束 `service`/`support`/`scheduler`/`redactor` 零 `jakarta.servlet` 导入；规则 13 约束 Controller 全部显式标 `@SaCheckPermission`；
- `ateng-solid-cloud-auth` 保持零 `ext-audit-diff` 依赖（`CloudAuthArchitectureGuardTest`）。

---

## 3. `ateng-solid-ext-audit-diff` 后端详细设计与 8 大治理域接入

### 3.1 模块坐标、依赖边界、单开关自动推导与自动装配

1. **模块坐标与依赖白名单**：
   - Maven 坐标：`io.github.atengk:ateng-solid-ext-audit-diff`，同源挂载至 `ateng-solid-bootstrap/pom.xml` 与 `ateng-solid-cloud/ateng-solid-cloud-system/pom.xml`（均包裹 `<!-- === EXT:AUDIT_DIFF_DEP:START === -->` 围栏）。
   - **允许依赖**：`ateng-solid-common`、`ateng-solid-system-api`（按需引用基础异常/上下文或无须强引）、`ateng-boot-audit-diff`（`[B63]`，随扩展同裁）、`ateng-boot-web`、`ateng-boot-mybatis-plus`、`ateng-boot-satoken`、`ateng-boot-flyway`（`<optional>true</optional>`）、`ateng-boot-redis`（`<optional>true</optional>`）。
   - **绝对禁止依赖**：`ateng-solid-system`、`ateng-solid-auth`、`ateng-solid-security` 及其他任何 `ext-*` 模块。

2. **单开关联动 `ExtAuditDiffEnvironmentPostProcessor`**：
   - 注册于 `ateng-solid-ext-audit-diff` `META-INF/spring.factories`（`org.springframework.boot.env.EnvironmentPostProcessor`），优先级置于配置加载之后：
     - 读取 `ateng.solid.ext.audit-diff.enabled`（缺省按 `false` 处理）；
     - 若用户/测试未显式配置 `ateng.boot.audit-diff.enabled`，自动通过最低优先级 `MapPropertySource` 注入 **`ateng.boot.audit-diff.enabled = <solidExtEnabled>`**；
     - 同步以低优先级默认锁死底座协同基线：`ateng.boot.audit-diff.dispatch.after-commit = true`、`ateng.boot.audit-diff.dispatch.async = true`、`ateng.boot.audit-diff.record-when-unchanged = false`、`ateng.boot.audit-diff.max-value-length = 2048`、`ateng.boot.audit-diff.max-diff-items = 200`；
   - 效果：当 `ateng.solid.ext.audit-diff.enabled=false` 时，底座 `AtengAuditDiffAutoConfiguration` 与扩展运行时 Bean 均完全不装配，零后台线程池开销、零 Flyway 迁移、零路由暴露。

3. **`SolidExtensionDescriptor` 与 `ExtAuditDiffAutoConfiguration`**：
   - `@AutoConfiguration(beforeName = "io.github.atengk.solid.common.autoconfigure.AuditDiffCommonAutoConfiguration", afterName = "com.baomidou.mybatisplus.autoconfigure.MybatisPlusAutoConfiguration")` + `@EnableConfigurationProperties(SolidExtAuditDiffProperties.class)`；
   - 内置 `EnabledAuditDiffConfiguration` 受 `@ConditionalOnProperty(prefix = "ateng.solid.ext.audit-diff", name = "enabled", havingValue = "true")` 守卫：
     - **`SolidExtensionDescriptor`**：`getExtensionId() = "audit-diff"`、`exposeBeforeLogin() = false`、`isMonolithOnlyForFrontend() = false`、**`isTenantPackageGated() = true`**；
     - **`FlywayModuleRegistration`**（`@ConditionalOnClass(FlywayModuleRegistration.class)` 守卫）：
       - `moduleName`: `ExtensionFlywayConventions.moduleName("audit-diff")`（`ext_audit_diff`）
       - `historyTable`: `ExtensionFlywayConventions.historyTableName("audit-diff")`（`flyway_schema_history_ext_audit_diff`）
       - `locations`: `ExtensionFlywayConventions.migrationLocation("audit-diff")`（`classpath:db/migration/ext_audit_diff/{vendor}`）
       - `order`: `ExtensionFlywayConventions.DEFAULT_MODULE_ORDER + 100`（即 **`200`**）
       - `baselineVersion`: `ExtensionFlywayConventions.DEFAULT_BASELINE_VERSION`（`"0"`）；
     - 注册 `AuditDiffOperatorProvider`（读取 `UserContextHolder` 的 `userId`/`username`/`originalUserId`/`runAs`，并配合 `AuditDiffServiceImpl` 处理平台/个人中心覆写）、`AuditDiffStorageProvider`（落盘 `ext_audit_diff` 表）、`SysConfigDiffFieldRedactor`、`AuditDiffServiceImpl`（覆盖 `NoopAuditDiffService`）、`AuditDiffQueryController`、`AuditDiffQueryService`、`AuditDiffCleanupScheduler`（受 `@EnableScheduling` 独立配置类 + `retention-days > 0` 调度，或者调度方法内判断 `retentionDays <= 0` 跳过且 `ProdFailFastGuard` 对齐）与 `ExtAuditDiffProdFailFastGuard`。

### 3.2 双库 Flyway DDL 与确定性菜单种子（`V1.0.0__ext_audit_diff_init.sql`）

1. **实体基类与多租户规则**：
   - `ExtAuditDiff` 实体继承 `io.github.atengk.boot.mybatisplus.entity.BaseIdEntity`（无 `deleted`、无 `version`）并实现 `TenantAware<Long>`，严禁向 `TenantIgnoreTableProvider` 注册 `ext_audit_diff`；
   - 标志位列 `run_as`、`truncated` 在持久层统一存储 `0`/`1`（Entity 为 `Integer`），对外 VO 映射为 `Boolean`；
   - `operate_type` 列采用 `SMALLINT`（Entity 为 `Integer`），与 `OperateTypeEnum.getCode()` 及 `sys_oper_log.operate_type` 编码完全一致。

2. **MySQL 8.x 完整建表与种子脚本**（`classpath:db/migration/ext_audit_diff/mysql/V1.0.0__ext_audit_diff_init.sql`）：

   ```sql
   -- ============================================================================
   -- ext-audit-diff 字段级数据变更 Diff 审计 MySQL 初始化脚本 (V1.0.0)
   -- 独占只读单表 ext_audit_diff（行级多租户隔离）与 60000 ~ 60001 确定性菜单权限种子
   -- ============================================================================

   CREATE TABLE IF NOT EXISTS ext_audit_diff (
       id                 BIGINT        NOT NULL COMMENT '主键ID（雪花ID）',
       tenant_id          BIGINT        NOT NULL DEFAULT 0 COMMENT '记录归属租户ID（平台共享表固定0，个人中心固定用户ownerTenantId，其余为工作租户ID）',
       trace_id           VARCHAR(64)   NULL COMMENT '全链路追踪ID（允许为空；1:N共享同一trace_id，禁止建唯一键）',
       biz_type           VARCHAR(64)   NOT NULL COMMENT '业务对象类型编码（如 sys_user / sys_role / sys_config）',
       biz_name           VARCHAR(64)   NOT NULL COMMENT '业务对象中文名称（如 用户 / 角色 / 系统参数）',
       biz_id             VARCHAR(64)   NOT NULL COMMENT '业务主键字符串（如雪花ID字符串）',
       biz_label          VARCHAR(128)  NULL COMMENT '变更瞬间目标对象可读名称（如 zhangsan (张三) / sys.user.initPassword）',
       operate_type       SMALLINT      NOT NULL DEFAULT 0 COMMENT '操作类型整型编码（严格对齐 OperateTypeEnum.code）',
       operator_user_id   BIGINT        NULL COMMENT '操作人用户ID',
       operator_user_name VARCHAR(64)   NULL COMMENT '操作人账号/昵称快照',
       original_user_id   BIGINT        NULL COMMENT 'RunAs/代理前原始用户ID',
       run_as             TINYINT       NOT NULL DEFAULT 0 COMMENT '是否处于模拟/代理态（0否 1是）',
       changed_count      INT           NOT NULL DEFAULT 0 COMMENT '本次保留落盘的变更字段条目数',
       total_changed_count INT          NOT NULL DEFAULT 0 COMMENT '截断前实际发生变更的总条目数',
       truncated          TINYINT       NOT NULL DEFAULT 0 COMMENT '是否触发单值/条目/摘要截断（0否 1是）',
       change_summary     VARCHAR(512)  NOT NULL COMMENT '人类可读变更摘要',
       diff_items_json    MEDIUMTEXT    NOT NULL COMMENT '标准 List<AuditDiffItem> 结构化对比明细 JSON（含三道安全防线与双存译文）',
       extra_json         TEXT          NULL COMMENT '脱敏扩展元数据 JSON',
       occurred_at        DATETIME      NOT NULL COMMENT '业务线程冻结的变更发生时间',
       create_by          VARCHAR(64)   NOT NULL DEFAULT 'SYSTEM' COMMENT '创建人',
       create_time        DATETIME      NOT NULL COMMENT '创建时间',
       update_time        DATETIME      NOT NULL COMMENT '更新时间',
       PRIMARY KEY (id),
       KEY idx_ext_diff_tenant_time (tenant_id, occurred_at),
       KEY idx_ext_diff_tenant_trace (tenant_id, trace_id),
       KEY idx_ext_diff_tenant_biz (tenant_id, biz_type, biz_id, occurred_at),
       KEY idx_ext_diff_tenant_operator (tenant_id, operator_user_name, occurred_at),
       KEY idx_ext_diff_occurred_at (occurred_at)
   ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci COMMENT='字段级数据变更Diff审计表';

   -- ----------------------------------------------------------------------------
   -- ext-audit-diff 确定性菜单与按钮权限种子（60000 ~ 60001，挂于 4000 审计安全目录，platform_only=0）
   -- ----------------------------------------------------------------------------

   INSERT INTO sys_menu (
       id, parent_id, menu_type, title, name, path, component, redirect, perms, icon,
       sort, visible, status, keep_alive, is_external, platform_only,
       create_by, create_time, update_by, update_time, deleted
   )
   SELECT 60000, 4000, 'C', '数据变更审计', 'ExtAuditDiff', '/ext/audit-diff', 'ext/audit-diff/index', NULL, NULL, 'Document',
          4, 0, 0, 0, 0, 0,
          'SYSTEM', '2026-01-01 00:00:00', 'SYSTEM', '2026-01-01 00:00:00', 0
   FROM (SELECT 1 AS seed_anchor) t
   WHERE NOT EXISTS (SELECT 1 FROM sys_menu WHERE id = 60000);

   INSERT INTO sys_menu (
       id, parent_id, menu_type, title, name, path, component, redirect, perms, icon,
       sort, visible, status, keep_alive, is_external, platform_only,
       create_by, create_time, update_by, update_time, deleted
   )
   SELECT 60001, 60000, 'F', '变更审计查询', NULL, NULL, NULL, NULL, 'ext:audit-diff:list', NULL,
          1, 0, 0, 0, 0, 0,
          'SYSTEM', '2026-01-01 00:00:00', 'SYSTEM', '2026-01-01 00:00:00', 0
   FROM (SELECT 1 AS seed_anchor) t
   WHERE NOT EXISTS (SELECT 1 FROM sys_menu WHERE id = 60001);
   ```

   > **菜单种子对齐说明**：挂于 `4000 审计安全`（与 `4100 操作日志`、`4200 登录日志`、`4300 在线会话` 同级，`sort = 4`，`keep_alive = 0`，`platform_only = 0`）；采用 `1 C (perms=NULL) + 1 F (perms='ext:audit-diff:list')` 极简结构，图标沿用内核标准 `Document`（VBen 端双向兼容映射 `ep:document`）。

3. **PostgreSQL 15+/18（兼容 H2 PG 模式）对称映射要点**（`classpath:db/migration/ext_audit_diff/postgresql/V1.0.0__ext_audit_diff_init.sql`）：
   - `TINYINT` ➔ `SMALLINT`（`run_as`、`truncated`）；
   - `DATETIME` ➔ `TIMESTAMP`（`occurred_at`、`create_time`、`update_time`）；
   - `MEDIUMTEXT` ➔ `TEXT`（`diff_items_json`）；
   - 建表体内仅保留 `PRIMARY KEY (id)`，独立使用 `CREATE INDEX IF NOT EXISTS idx_ext_diff_* ON ext_audit_diff (...);`（5 个索引名与列名 1:1 一致）及 `COMMENT ON TABLE / COLUMN`；
   - `sys_menu` 种子使用与 MySQL 完全一致的标准 ANSI `INSERT INTO sys_menu ... SELECT ... FROM (SELECT 1 AS seed_anchor) t WHERE NOT EXISTS (...)`。

### 3.3 引擎桥接、三道永久不可逆防线、动态配置遮蔽与服务端集合归并

```mermaid
flowchart LR
    BIZ["1. system 写服务<br/>if (auditDiffService.isEnabled())"] --> CMD["2. 构造 AuditDiffCommand<br/>(FieldSpec / CollectionSpec / tenantIdOverride)"]
    CMD --> BUILD["3. AuditDiffServiceImpl<br/>精确判等 + 防线1/2前置裁决 + Builder组装"]
    BUILD --> ENGINE["4. ateng-boot-audit-diff<br/>SysConfigRedactor(防线3) + 批量字典 + 三级截断 + 摘要"]
    ENGINE --> FREEZE["5. 主线程冻结上下文<br/>(traceId / tenantId / operator / occurredAt)"]
    FREEZE --> TX["6. TransactionUtil#afterCommit + AsyncContext.wrap<br/>(异常回滚零幻影 · 异步故障旁路隔离)"]
    TX --> DB[("ext_audit_diff<br/>diff_items_json 保真落盘")]
```

1. **精确桥接 `AuditDiffTemplate` / `AuditDiffBuilder`（确保三道防线与拦截合流）**：
   - **字段对比（`AuditDiffFieldSpec`）**：
     - 显式声明 `encrypted = true` 时：先在内存中对真实 `oldValue` / `newValue` 执行归一化判等（忽略空白按选项）；仅当确实变化时构建 `AuditDiffItem` 并置 `protectionMode = DiffProtectionMode.ENCRYPTED`、`oldRawValue = oldValue == null ? null : "***[ENCRYPTED_CHANGED]"`、`newRawValue = newValue == null ? null : "***[ENCRYPTED_CHANGED]"`（`displayValue` 同上）交由 `builder.addItem(...)` 纳入引擎汇总与截断；
     - 显式声明 `sensitiveType != NONE` 时：先完成真实内存值判等；确有变更后调用 `SensitiveType#mask(str, ...)`（底层 `DesensitizeUtil`）计算脱敏前/后串，设置 `protectionMode = DiffProtectionMode.MASKED`，`oldRawValue`/`newRawValue`/`oldDisplayValue`/`newDisplayValue` 全部写入**脱敏后掩码串**（确保任何存储与摘要环节零接触明文）交由 `builder.addItem(...)`；
     - 指定 `enumClass`（实现 `IBaseEnum`）时：判等后调用 `EnumUtil` 同步解析原始编码与中文标签双存（`oldRawValue`/`newRawValue` 存编码字符串，`oldDisplayValue`/`newDisplayValue` 存中文标签），`protectionMode = NONE`；
     - 其余普通字段（或带 `dictType` / 已传 `oldDisplayValue`・`newDisplayValue` 的字段）：若需经过底座动态条件遮蔽钩子（如 `SysConfig.configValue`）或自动高精度/日期对比，**保持 `protectionMode = NONE` 并委托 `builder.compareField(...)` 或 `builder.addItem(...)`**（实证 `AuditDiffEngine#collectManualItem` 对 `NONE` 条目会自动执行 `DiffSecurityGuard.protect(...)` 从而触发防线 2 词尾检测与防线 3 `DiffFieldRedactor`）。
   - **集合对比（`AuditDiffCollectionSpec`）**：
     - 对 `oldItems`、`newItems` 按 `rawValue` 计算无序多重集差集（新增集合 / 移除集合），为每个增删元素构建 1 条 `AuditDiffItem`（`changeType = ADDED / REMOVED`，`oldRawValue`/`newRawValue` 存 `rawValue`，`oldDisplayValue`/`newDisplayValue` 存同步固化的可读译文 `displayLabel`，`protectionMode = NONE`）注入 `builder.addItem(...)`，由 `DefaultDiffSummaryFormatter` 自动按同 `fieldPath` 归并生成紧凑中文摘要。
   - **上下文覆写与 `bizLabel` 透传**：
     - 将 `bizLabel` 与 `tenantIdOverride` 写入 `AuditDiffOptions.extra`（`__solidBizLabel`、`__solidTenantIdOverride`）及 `AuditDiffCommand.extra`（仅在需要留存额外审计元数据时落盘过滤掉内部控制键）；
     - `AuditDiffStorageProvider#store(AuditDiffRecord)` 实现读取 `tenantIdOverride` 决定落库 `ext_audit_diff.tenant_id`（缺省取 `record.getTenantId()` 兜底 `0L`），并读取 `bizLabel` 写入 `ext_audit_diff.biz_label`（超过 `128` 字符安全截断），其余字段保真序列化 `record.getItems()` 至 `diff_items_json`（异常仅记 `WARN` 日志，绝不反向抛出阻断主事务）。

2. **防线 3：`SysConfigDiffFieldRedactor` 动态遮蔽精确规则**：
   - 在 `ext-audit-diff` 注册 `DiffFieldRedactor` Bean（`Fail-Closed`）：
     - 当 `AuditDiffBizTypes.SYS_CONFIG.equals(context.getBizType())` 且 `"configValue".equals(context.getFieldName())` 时触发判定（配置 `configKey` 通过 `AuditDiffOptions.extra` 注入 `ThreadLocal` / `oldOwner` / `bizLabel` 等可靠载体透传给 `Redactor`）：
       1. 精确命中 `SolidConstants.INIT_PASSWORD_CONFIG_KEY`（`"sys.user.initPassword"`）或命中配置列表 `ateng.solid.ext.audit-diff.redacted-config-keys`（忽略大小写）；
       2. 对 `configKey` 按 `.` / `_` / `-` / 驼峰切分末段及分段词尾，命中敏感词集合（`password`、`pwd`、`secret`、`token`、`key`、`private`、`credential`、`salt`，且按既定非敏元数据词尾规则豁免 `count`、`time`、`enabled`、`length`、`expire`、`mode`、`flag`、`size`、`limit`、`ttl`、`days` 等后缀，避免误伤如 `sys.login.maxRetryCount` / `tokenExpireMinutes`）时返回 `true`；
     - 一旦返回 `true`（或判定抛异常 Fail-Closed），底座 `DiffSecurityGuard` 强制输出 `protectionMode = REDACTED` 与固定占位 `***[PROTECTED]`。

3. **服务端详情出参集合芯片归并与纵深脱敏（`AuditDiffItemAssembler`）**：
   - 持久化落盘保真保留 `List<AuditDiffItem>` 原始条项；
   - 在查询单条详情 `GET /admin/ext/audit-diff/{id}` 与按链路查询 `GET /admin/ext/audit-diff/by-trace` 组装响应 `List<AuditDiffItemVO>` 时，按 `(fieldPath)` 保序分组归并：
     - **单字段条目**：`addedItems = []`、`removedItems = []`；
     - **同 `fieldPath` 的集合增删条目（存在多条元素差集）**：合并为 1 行 `AuditDiffItemVO`——`changeType` 规则：仅含 `ADDED` 为 `"ADDED"`、仅含 `REMOVED` 为 `"REMOVED"`、同时含新增与移除为 `"MODIFIED"`；`addedItems` 收集新增项 `newDisplayValue`（缺省回退 `newRawValue`）、`removedItems` 收集移除项 `oldDisplayValue`（缺省回退 `oldRawValue`）；`oldDisplayValue` / `newDisplayValue` 与 `rawValue` 设为 `null`（避免前端误当作长字符串重绘）；
     - **纵深防泄不变量**：若 `protectionMode` 为 `ENCRYPTED` 或 `REDACTED`，输出 `AuditDiffItemVO` 时**强制设置 `oldRawValue = null`、`newRawValue = null`、`masked = true`**；若为 `MASKED`，设置 `masked = true` 且 `rawValue` 仅含脱敏后值。

### 3.4 全量管理端只读 HTTP 端点契约（`/admin/ext/audit-diff/**`）

> 全部端点严格位于 `/admin/ext/audit-diff/**`，**零 `@Anonymous` 端点**、**零增删改端点**、**零导出端点**；所有查询均经 `TenantContextHolder.requireTenantId()` + 显式 `.eq(ExtAuditDiff::getTenantId, tenantId)` 双重强锁当前有效工作租户（100% 对齐 `SysLogQueryService`）。

| 端点 | 鉴权与切面 | 请求入参 | 响应契约与字段说明 |
| :--- | :--- | :--- | :--- |
| **`GET /admin/ext/audit-diff/page`** | `@SaCheckPermission("ext:audit-diff:list")` | `AuditDiffPageQuery`（继承 `PageQuery`，含 `bizType?`、`bizId?`、`operateType?`、`traceId?`、`operatorUserName?`、`keyword?`、`beginTime?`、`endTime?`） | 返回 `PageResult<AuditDiffSummaryVO>`；按 `occurred_at DESC, id DESC` 倒序；`keyword` 走标准 ANSI `LIKE ESCAPE '!'` 匹配 `biz_label` 或 `change_summary`；**严禁返回 `diffItemsJson`/`items` 重字段** |
| **`GET /admin/ext/audit-diff/{id}`** | `@SaCheckPermission("ext:audit-diff:list")` | Path `id: Long` | 校验当前工作租户归属（越权或不存在抛 `121001`）；返回完整 `AuditDiffDetailVO`（含服务端归并后的 `items: List<AuditDiffItemVO>`、`extra`） |
| **`GET /admin/ext/audit-diff/by-trace`** | `@SaCheckPermission("ext:audit-diff:list")` | Query `traceId: String`（必填，复用 `TraceFilter` 合法字符集校验，`<= 64`）、`limit?: Integer`（默认 `20`，夹逼 `[1, 50]`） | **用 Query 参数规避 `:` 字符路径歧义**；按当前工作租户统计 `totalCount` 并按 `occurred_at ASC, id ASC` 返回前 `limit` 条详情集合 `AuditDiffTraceListVO(traceId, totalCount, truncated, records: List<AuditDiffDetailVO>)`（`0` 条时返回空集合而非报错） |
| **`GET /admin/ext/audit-diff/biz-types`** | `@SaCheckPermission("ext:audit-diff:list")` | 无 | 返回已注册业务类型下拉列表 `List<AuditDiffBizTypeVO(bizType, bizName)>`（包含标准 10 项及二开 `AuditDiffBizTypeProvider` 扩展项） |

- **响应 VO 字段与跨端类型约定**（所有雪花 ID 字段 Jackson 序列化为 `string`）：
  - `AuditDiffSummaryVO`：`id: string`、`traceId?: string`、`bizType: string`、`bizName: string`、`bizId: string`、`bizLabel?: string`、`operateType: number`（整型编码）、`operatorUserId?: string`、`operatorUserName?: string`、`originalUserId?: string`、`runAs: boolean`、`changedCount: number`、`totalChangedCount: number`、`truncated: boolean`、`changeSummary: string`、`occurredAt: string`；
  - `AuditDiffDetailVO`：继承/包含 `AuditDiffSummaryVO` 全部字段，追加 `items: List<AuditDiffItemVO>`、`extra: Record<string, unknown>`；
  - `AuditDiffItemVO`：`fieldPath: string`、`fieldName: string`、`fieldLabel: string`、`changeType: 'ADDED' | 'MODIFIED' | 'REMOVED'`、`protectionMode: 'NONE' | 'MASKED' | 'ENCRYPTED' | 'REDACTED'`、`masked: boolean`、`truncated: boolean`、`order: number`、`oldDisplayValue?: string | null`、`newDisplayValue?: string | null`、`oldRawValue?: string | null`、`newRawValue?: string | null`、`addedItems: string[]`、`removedItems: string[]`；
  - **时间范围校验**：同 `SysLogQueryService`，若 `beginTime > endTime` 抛出 `121002`（`ExtAuditDiffResultCode.INVALID_TIME_RANGE`）。

### 3.5 `ateng-solid-system` 8 大治理域（10 项 `bizType`）与个人中心接入矩阵

> 核心原则：**写链路执行变更前先判断 `if (auditDiffService.isEnabled())`**；对使用了 `LambdaUpdateWrapper#set` 加密（如 `SysUser`/`SysDept` `phone`/`email`）的路径，**严禁拿加密后的密文串传给 `AuditDiffService`**，必须使用请求传入的原始明文与 `selectOne` 解密后的内存明文对比，再由 `SensitiveType` 在落盘前掩码。

| 序号 | `bizType` / `bizName` | 接入服务与写方法 | 落库租户归属 & `bizLabel` 规则 | 监控字段、三道安全防线与同步译文格式 | 排除项与特殊保护边界 |
| :---: | :--- | :--- | :--- | :--- | :--- |
| **1** | `sys_user`<br>（用户） | `SysUserService`（`createUser`、`updateUser`、`updateUserStatus`、`resetPassword`、`deleteUsers`）<br>`RemoteUserServiceImpl`（`updatePersonalProfile`、`uploadAvatar`、`updatePassword`） | `SysUserService`：当前工作租户；<br>`RemoteUserServiceImpl`：强制 `tenantIdOverride = ownerTenantId`；<br>`bizLabel`：`"{username} ({nickname})"` | 常规字段（`username`/`nickname`/`gender` 字典 `sys_user_gender`、`deptId`+部门名称译文、`status` `CommonStatus`、`avatar`、`remark`）；<br>`phone`/`email` 标 `SensitiveType.MOBILE_PHONE` / `EMAIL`；<br>`password`（建号/重置/改密）标 `encrypted=true` 输出 `***[ENCRYPTED_CHANGED]`；<br>聚合集合：`roleIds`（角色名称译文）、`postIds`（岗位名称译文） | **严禁审计**：`SysUserExcelService#importUsers`（同步导入）、`SysUserAsyncImportHandler`（`Spec 9A` 异步导入）、`RemoteUserServiceImpl#upgradePasswordHash`（静默升级）；<br>`deleteUsers` 按 `id` 拆为 N 条共享 `traceId`；个人中心观察态严禁泄漏给租户 `T` |
| **2** | `sys_role`<br>（角色） | `SysRoleService`（`createRole`、`updateRole`、`updateRoleStatus`、`updateRoleDataScope`、`deleteRoles`） | 当前工作租户；<br>`bizLabel`：`"{roleName} ({roleKey})"` | 常规字段（`roleName`、`roleKey`、`sort`、`status`、`menuCheckStrictly`、`deptCheckStrictly`、`remark`）；<br>`dataScope` 绑定 `DataScopeType` 枚举；<br>聚合集合：`menuIds`（上下文译文 **`父菜单 / 菜单名 [perms]`** 或 `父菜单 / 菜单名`）、`deptIds`（部门名称译文） | **休眠扩展菜单零误报零泄漏**：`updateRole` 比对 `existingMenuIds` vs 合并 `preservedDisabledIds` 后的 `finalMenuIds`；`create`/`delete` 同步过滤当前停用扩展菜单 ID；`deleteRoles` 按 `id` 拆 N 条 |
| **3** | `sys_menu`<br>（菜单） | `SysMenuService`（`createMenu`、`updateMenu`、`updateMenuStatus`、`deleteMenu`） | 平台共享表，强制 `tenantIdOverride = 0L`；<br>`bizLabel`：`perms` 非空记 `"{title} [{perms}]"`，否则 `title` | 全部业务字段：`parentId`（同步解析上下文父路径）、`menuType`（`MenuType` 枚举或标签）、`title`、`name`、`path`、`component`、`redirect`、`perms`、`icon`、`sort`、`visible`、`status`、`keepAlive`、`isExternal`、`platformOnly` | `updateMenu` 将 `platformOnly` 收紧为 `true` 时触发的级联子树修改及删 `sys_tenant_package_menu`/`sys_role_menu` **不拆写派生子记录** |
| **4** | `sys_dept`<br>（部门） | `SysDeptService`（`createDept`、`updateDept`、`updateDeptStatus`、`deleteDept`） | 当前工作租户；<br>`bizLabel`：`deptName` | 常规字段：`parentId`（同步解析上级部门名）、`deptName`、`sort`、`leaderUserId`（同步解析负责人姓名/账号）、`status`；<br>`phone`/`email` 标 `SensitiveType.MOBILE_PHONE` / `EMAIL` | **排除 `ancestors` 底层字段**，改由 `parentId` 表达层级调动；`updateDept` 触发 `cascadeUpdateChildrenAncestors` **不展开写子孙部门记录** |
| **5** | `sys_post`<br>（岗位） | `SysPostService`（`createPost`、`updatePost`、`updatePostStatus`、`deletePosts`） | 当前工作租户；<br>`bizLabel`：`"{postName} ({postCode})"` | `postCode`、`postName`、`sort`、`status`（`CommonStatus`）、`remark` | `deletePosts` 按 `id` 拆 N 条共享 `traceId` |
| **6** | `sys_tenant`<br>（租户） | `SysTenantService`（`createTenant`、`updateTenant`、`updateTenantStatus`、`deleteTenants`） | 平台共享表，强制 `tenantIdOverride = 0L`；<br>`bizLabel`：`"{tenantName} ({tenantCode})"` | `tenantCode`、`tenantName`、`packageId`（同步解析套餐名称）、`expireTime`、`accountCount`、`status`、`remark` | **`createTenant` 不记 `adminPassword`**，且内部自动初始化的根部门/`tenant_admin`/管理员用户**不拆写子 Diff**；换套餐缩窄菜单级联裁剪租户角色菜单**不拆写**；`deleteTenants` 拆 N 条 |
| **7** | `sys_tenant_package`<br>（租户套餐） | `SysTenantPackageService`（`createPackage`、`updatePackage`、`updatePackageStatus`、`deletePackages`） | 平台共享表，强制 `tenantIdOverride = 0L`；<br>`bizLabel`：`packageName` | 常规字段：`packageName`、`menuCheckStrictly`、`status`、`remark`；<br>聚合集合：`menuIds`（上下文译文 **`父菜单 / 菜单名 [perms]`** 或 `父菜单 / 菜单名`） | 同 `SysRole` 执行**休眠扩展菜单零误报零泄漏**；`updatePackage` 缩容级联 `pruneRoleMenusForTenants` **不拆写各租户 `sys_role_menu` Diff**；`deletePackages` 拆 N 条 |
| **8** | `sys_config`<br>（系统参数） | `SysConfigService`（`createConfig`、`updateConfig`、`deleteConfigs`） | 当前工作租户；<br>`bizLabel`：`"{configName} ({configKey})"` | `configName`、`configKey`、`configValue`、`configType`、`remark`；<br>`configValue` 交由防线 3 **`SysConfigDiffFieldRedactor`** 动态裁决是否遮蔽为 `***[PROTECTED]` | 常规参数（如开关/名称）保留前后对比；命中 `sys.user.initPassword`、敏感词尾或 `redacted-config-keys` 时强制永久不可逆遮蔽；`deleteConfigs` 拆 N 条 |
| **9** | `sys_dict_type`<br>（字典类型） | `SysDictService`（`createDictType`、`updateDictType`、`updateDictTypeStatus`、`deleteDictTypes`） | 平台共享表，强制 `tenantIdOverride = 0L`；<br>`bizLabel`：`"{dictName} ({dictType})"` | `dictName`、`dictType`、`status`、`remark` | 实证 `dictType` 编辑锁定只读；`deleteDictTypes` 按 `id` 拆 N 条 |
| **10** | `sys_dict_data`<br>（字典数据） | `SysDictService`（`createDictData`、`updateDictData`、`updateDictDataStatus`、`deleteDictData`） | 平台共享表，强制 `tenantIdOverride = 0L`；<br>`bizLabel`：`"{dictType}: {dictLabel} ({dictValue})"` | `dictType`、`dictLabel`、`dictValue`、`tagType`、`cssClass`、`sort`、`isDefault`、`status`、`remark` | `createDictData`/`updateDictData` 设 `isDefault=1` 触发 `clearOtherDefaultsInTx` 清除同组其他默认标志时，**不拆写同组其他字典项 Diff**；`deleteDictData` 拆 N 条 |

### 3.6 低峰清理调度、配置 Schema、`ProdFailFastGuard` 与业务错误码

1. **低峰物理清理调度（`AuditDiffCleanupScheduler`）**：
   - 受 `@ConditionalOnProperty(prefix = "ateng.solid.ext.audit-diff", name = "enabled", havingValue = "true")` 与独立 `@EnableScheduling` 配置激活，默认 Cron `ateng.solid.ext.audit-diff.cleanup-cron = "0 50 3 * * ?"`（`03:50` 错开 `task-center`/`message` 的 `03:45`）；
   - 当 `properties.getRetentionDays() <= 0` 时：调度入口直接短路返回 `0` 清理数（永久保留模式）；
   - 当 `properties.getRetentionDays() > 0` 时：抢占分布式锁 `solid:ext:audit-diff:cleanup-lock`（`TTL = 30m`，存在 `StringRedisTemplate` 时走 `SET NX + Lua` 原子释放，`dev`/`test` 无 Redis 降级单机直跑），在 `TenantContextHolder.runWithoutTenant` 下按 `occurred_at < now - retentionDays` 执行 **ANSI 两步分批物理删除**（`BATCH_SIZE = 1000`、`MAX_BATCHES = 500`、`Page(1, 1000, false)` 先查 `id` 升序再 `deleteByIds`）。

2. **配置 Schema（`SolidExtAuditDiffProperties` · 前缀 `ateng.solid.ext.audit-diff`）**：

   | 配置路径 | 类型 | 默认值 | 说明与边界 |
   | :--- | :--- | :--- | :--- |
   | `enabled` | `boolean` | `false` | 扩展总开关（对应 `SOLID_EXT_AUDIT_DIFF_ENABLED`，自动推导联动 `ateng.boot.audit-diff.enabled`） |
   | `retention-days` | `int` | `180` | 审计流水保留天数（`<= 0` 表示永久保留并关闭自动清理） |
   | `cleanup-cron` | `String` | `"0 50 3 * * ?"` | 低峰分批物理清理 Cron 表达式 |
   | `max-trace-query-limit` | `int` | `50` | `by-trace` 接口硬上限（范围 `1 ~ 100`，默认请求取 `20`） |
   | `redacted-config-keys` | `Set<String>` | `[]` | 除内置 `sys.user.initPassword` 与敏感词尾外额外强制遮蔽的 `SysConfig.configKey` 清单（忽略大小写） |

3. **`ExtAuditDiffProdFailFastGuard`（生产按需 Redis 校验）**：
   - 当 `ateng.solid.ext.audit-diff.enabled=true` 且处于 `prod` / `production` / `prod-*` / `prod_*` Profile 时：
     - **核心写/查全程零 Redis 依赖**；
     - **仅当 `properties.getRetentionDays() > 0` 且容器内缺少 `StringRedisTemplate` Bean 时**抛出 `IllegalStateException` 中止启动（避免生产多节点定时清理退化为单机无锁竞争；若生产运维明确配 `retention-days <= 0` 永久保留或交由离线归档，允许零 Redis 启动）。

4. **独占业务错误码（`ExtAuditDiffResultCode`，`121001 ~ 121006`）**：

   | 错误码 | 枚举常量 | HTTP 建议映射 | 触发场景与说明 |
   | :---: | :--- | :---: | :--- |
   | `121001` | `AUDIT_DIFF_NOT_FOUND` | `404` | 变更审计记录不存在，或不属于当前工作租户（防 IDOR 越权探测） |
   | `121002` | `AUDIT_DIFF_TIME_RANGE_INVALID` | `400` | 查询起始时间晚于截止时间 |
   | `121003` | `AUDIT_DIFF_QUERY_INVALID` | `400` | 分页筛选参数或业务类型参数不合法 |
   | `121004` | `AUDIT_DIFF_TRACE_ID_INVALID` | `400` | 传入 `by-trace` 的 `traceId` 为空、超 `64` 字符或含非法字符 |
   | `121005` | `AUDIT_DIFF_CONFIG_INVALID` | `500` | 扩展运行期参数配置非法 |
   | `121006` | `AUDIT_DIFF_DESERIALIZE_FAILED` | `500` | 变更明细 JSON 反序列化解析失败 |

---

## 4. Cloud 网关路由、Compose 与 `extensions-manifest.mjs` 裁剪规范

### 4.1 Cloud 网关路由与 Nacos 模板同步

> 全部归属变更审计的路由与配置段均包裹 `# === EXT:AUDIT_DIFF_CFG:START/END ===`。

| 配置载体 | 同步变更明细 |
| :--- | :--- |
| `ateng-solid-cloud/ateng-solid-cloud-gateway/src/main/resources/application.yml` | 在 `EXT:AUDIT_DIFF_CFG` 内新增 `id: solid-ext-audit-diff`（`uri: lb://ateng-solid-cloud-system`、`order: 0`、`predicates: Path=/admin/ext/audit-diff/**`），**零匿名白名单** |
| `deploy/nacos/ateng-solid-cloud-gateway.yaml` | 同步新增 `EXT:AUDIT_DIFF_CFG` 下的 `solid-ext-audit-diff` 路由 |
| `deploy/nacos/gateway-routes.json` | 同步新增 `solid-ext-audit-diff` 路由条目 |
| `deploy/nacos/ateng-solid-cloud-system.yaml` | 同步新增 `EXT:AUDIT_DIFF_CFG` 配置段（`ateng.solid.ext.audit-diff.enabled: ${SOLID_EXT_AUDIT_DIFF_ENABLED:false}` 及默认 `retention-days: 180`） |
| `bootstrap` & `cloud-system` `application*.yml` | 在 `application.yml` 与 `application-local.example.yml` 挂接 `EXT:AUDIT_DIFF_CFG` 默认配置段 |
| **`[C20]` 跨壳链路联动检验** | 依托 `ateng-cloud-gateway` `1.1.2-SNAPSHOT` 的 `[C20]` 修复，在网关路由集成测试中校验超长/含非法字符 `X-Trace-Id` 被网关清洗重生成后，与 `cloud-auth` `ProfileController`（`@OperateLog`）及 `cloud-system` `ext_audit_diff` 保持 100% 同号 |

### 4.2 Compose 围栏（`deploy/compose/.env.example` & `compose*.yaml`）

```dotenv
# === EXT:AUDIT_DIFF_COMPOSE:START ===
SOLID_EXT_AUDIT_DIFF_ENABLED=false
# === EXT:AUDIT_DIFF_COMPOSE:END ===
```

### 4.3 `scripts/customize/extensions-manifest.mjs` 注册规格

在 `extensions-manifest.mjs` 的 `OFFICIAL_EXTENSIONS` 注册 `id: 'audit-diff'`，完成后执行 `workspace.sh sync-tools` 单向分发各子仓副本：
- `requiresExtensions`: `[]`、`requiresServer`: `true`、`skipProdFiles`: `false`（**不向 `SHARED_FOUNDATION_ASSETS` 新增任何条目**，`ateng-boot-audit-diff` 仅归属本扩展并随其同裁）；
- `anchorsExclusionMarkerIds`: `['AUDIT_DIFF_DEP', 'AUDIT_DIFF_CFG', 'AUDIT_DIFF_COMPOSE']`；
- `anchorsExclusionPatterns`: `[/ateng\.solid\.ext\.audit-diff\./g, /ateng-solid-ext-audit-diff/g, /ateng\.boot\.audit-diff\./g, /ateng-boot-audit-diff/g]`；
- `runtimeToggleConfigKeys`: `['ateng.solid.ext.audit-diff.enabled']`、`runtimeToggleEnvVars`: `['SOLID_EXT_AUDIT_DIFF_ENABLED']`；
- `server`:
  - `mavenModules`: `['ateng-solid-ext-audit-diff']`
  - `hostDependencies`: `ateng-solid-bootstrap/pom.xml` 与 `ateng-solid-cloud/ateng-solid-cloud-system/pom.xml` 中的 `ateng-solid-ext-audit-diff`（`markerId: 'AUDIT_DIFF_DEP'`）
  - `extraPaths`: 审计扩展在 `bootstrap` / `cloud-system` / `cloud-gateway` 中的专属集成测试与契约测试类路径（如 `ExtAuditDiffLifecycleAndApiIntegrationTest.java`、`SystemGovernanceAuditDiffIntegrationTest.java`、`CloudSystemExtAuditDiff{Assembly,Enabled}IntegrationTest.java`、`CloudGatewayExtAuditDiff{Contract,RouteIntegration}Test.java`）
  - `classSuffixes`: `['ExtAuditDiffProperties', 'ExtAuditDiffPropertiesTest']`
  - `yamlMarkerBlocks`: 覆盖 `bootstrap/{application,application-local.example}.yml`、`cloud-system/{application,application-local.example}.yml`、`cloud-gateway/application.yml`、`application-cloud-local.example.yml`、`deploy/nacos/{ateng-solid-cloud-system,ateng-solid-cloud-gateway}.yaml`（均为 `AUDIT_DIFF_CFG`）
  - `javaMarkerBlocks`: `CloudConfigTemplatesContractTest.java` 中的 `AUDIT_DIFF_CFG` 围栏
  - `gatewayRouteIds`: `['solid-ext-audit-diff']`、`gatewayExcludePaths`: `[]`、`securityExcludePaths`: `[]`
- `adminWeb`:
  - `moduleDirs`: `['src/modules/ext-audit-diff']`
  - `extraPaths`: `['tests/extensions/extAuditDiffViews.spec.ts']`
  - `jsMarkerBlocks`: `[]`（`OperLogDetailDrawer.vue` 仅通过核心标准 `'oper-log-detail'` 插槽与 `oper-log/index.vue` 通用 `?traceId=` 参数挂载，零静态引入 `ext-audit-diff` 源码，裁剪后零报错）
- `adminWebVben`:
  - `moduleDirs`: `['apps/web-solid/src/modules/ext-audit-diff']`
  - `extraPaths`: `[]`
  - `jsMarkerBlocks`: `[]`
  - `cspellWords`: `['auditdiff']`
- `e2e.extraPaths`: `['e2e/src/clients/ext-audit-diff-api-client.ts', 'e2e/tests/e2e/ext-audit-diff.spec.ts']`
- `compose`: `markerIds: ['AUDIT_DIFF_COMPOSE']`、`envVars: ['SOLID_EXT_AUDIT_DIFF_ENABLED']`。

---

## 5. 双轨管理端第 6 核心壳位 `'oper-log-detail'` 与 `modules/ext-audit-diff/` 对称规格

> 两套管理端均保持零私有共享代码包、手写强类型 `api.ts`、所有雪花 ID 字段声明为 `string`。

### 5.1 双轨核心壳位增补与 `oper-log` 最小内核增强

1. **第 6 核心壳位 `'oper-log-detail'`（同步更新双轨 `extensions/types.ts` 与 `SolidSlotOutlet`）**：
   - 将双轨 `SOLID_SLOT_TARGETS` 统一扩展为 6 项：
     `['login-tab', 'login-extra', 'login-challenge', 'header-right', 'profile-tab', 'oper-log-detail'] as const`；
   - 双轨 `SolidSlotOutlet.vue` / `solid-slot-outlet.vue` 的 `props.target` 类型放宽至 `Exclude<SolidSlotTarget, 'login-tab' | 'login-challenge' | 'profile-tab'>`（即允许 `'login-extra' | 'header-right' | 'oper-log-detail'`），并在 `OUTLET_STYLE_MAP` / `OUTLET_TESTID_MAP` 注册 `'oper-log-detail'`（`data-testid="extension-slot-oper-log-detail"`，样式 `'flex flex-col gap-3'`）；当 `resolvedSlots.length === 0` 时保持零 DOM 渲染。
2. **`OperLogDetailDrawer` 内嵌第 6 壳位与 `oper-log/index.vue` 初始 `traceId` 支持**：
   - 在自研端 `OperLogDetailDrawer.vue` 与 VBen 端 `oper-log-detail-drawer.vue` 内，置于 `<AtengDescriptions>` / `<Descriptions>` 下方、`payloadPanels`（请求参数/响应结果）之前，增加轻量插槽占位（仅当 `detail.id` 加载就绪且抽屉处于打开态时渲染）：
     `<SolidSlotOutlet target="oper-log-detail" :slot-props="{ traceId: detail.traceId, operLogId: detail.id, module: detail.module }" />`；
   - 在双轨 `views/system/oper-log/index.vue` 中读取初始 `route.query.traceId`（去除空白且不为空时写入分页初始查询条件 `traceId` 并触发查询），支撑 `/ext/audit-diff` 详情抽屉的一键双向跳回；当 `ext-audit-diff` 关闭或被裁剪时，该逻辑对既有操作日志 100% 无害兼容。

### 5.2 自研管理端（`ateng-solid-admin-web` · 消费 `[U34]` `<AtengFieldDiffTable>`）

1. **`'oper-log-detail'` 静默双门控插槽组件（`src/modules/ext-audit-diff/components/OperLogAuditDiffPanel.vue`）**：
   - **注册条件（`isAvailable`）**：`context.hasExtension('audit-diff') && context.hasPermission('ext:audit-diff:list')`（缺乏任一条件时不仅不渲染，甚至不触发异步懒加载 `loader()`，**彻底杜绝向后端发出 `403` 请求或弹出错误提示**）；
   - **懒加载与竞态取消**：监听 `props.traceId` 变化（或抽屉切换），仅当 `traceId?.trim()` 非空时调用 `GET /admin/ext/audit-diff/by-trace?traceId=...&limit=20`（内部使用 `AbortController` / 请求代次守卫防止快速切换行引发旧响应覆盖新行）；
   - **卡片折叠与紧凑展示规则**：
     - `records.length === 0`：展示轻量一行中性空态“本次操作未产生受审计字段变更”（如因事务回滚、未改值或个人中心跨租户归属 `ownerTenantId` 导致的合法 `1:0`）；
     - `records.length >= 1`：第 1 条记录默认展开，使用 **`[U34]` `<AtengFieldDiffTable>`** 渲染，默认 `:layout="'inline'"`（适合 `720px` 抽屉宽度）、`:show-layout-toggle="true"` 允许用户切换至 `'split'`、`:only-changed="true"`、`:expand-mode="'dialog'"`；存在多条记录（`records.length > 1`）时，其余记录默认折叠展示标题栏（`bizName` 标签 + `bizLabel || bizId` + `changeSummary` + 变更项计数），点击即可展开对照；
     - 若后端返回 `truncated === true`（`totalCount > records.length`），面板底部展示提示条「当前关联共 N 条变更，仅预览前 20 条」+「查看全部变更」按钮，点击跳转 `/ext/audit-diff?traceId=...`。
   - **前端薄映射适配器**：将服务端 `AuditDiffItemVO` 映射为 `<AtengFieldDiffTable>` 的 `FieldDiffItem`：
     - `changeType`：`'ADDED' -> 'ADDED'`、`'MODIFIED' -> 'UPDATED'`、`'REMOVED' -> 'REMOVED'`；当 `protectionMode === 'ENCRYPTED' || protectionMode === 'REDACTED'` 时可保留 `'REDACTED'` 语义标签（或通过 `actionMap` / `masked: true` 显式呈锁盾标识并强制禁用复制）；
     - 集合项直接透传服务端已归并的 `addedItems` / `removedItems`；`oldDisplayValue`/`newDisplayValue`/`oldRawValue`/`newRawValue`/`truncated` 1:1 透传（前端不做二次正则脱敏或集合分组）。

2. **独立只读页面（`60000` `/ext/audit-diff` · `src/modules/ext-audit-diff/views/index.vue`）**：
   - **路由与参数初始化**：`defineOptions({ name: 'ExtAuditDiff' })`；挂载时读取 `route.query.traceId`（若非空自动回填检索条件 `traceId` 并随分页请求下发；支持 `watch(() => route.query.traceId, ...)` 响应同页路由变化刷新）；
   - **`1440px` 列宽预算与默认隐藏列**：
     - `DEFAULT_HIDDEN_COLUMNS = ['id', 'bizId', 'traceId'] as const`（`traceId` 列使用内核 `<AuditTraceCell>` 风格复制单元格）；
     - 默认可见列：业务类型（`bizName` Tag）、业务对象（`bizLabel || bizId`）、操作类型（`<AtengDictTag code="operateType" :value="row.operateType" />`，100% 复用内核静态枚举）、变更摘要（`changeSummary` + `truncated` 截断徽标）、变更项数（`changedCount` / `totalChangedCount`）、操作人（`operatorUserName` + `runAs` 代理徽章）、发生时间（`occurredAt`）、操作列（「详情」按钮）；
     - 检索区（折叠条件）：业务类型下拉（来自 `GET /biz-types`）、业务主键/对象关键字、操作类型（`operateType`）、`TraceId`、操作人、发生时间区间；严格只读，**工具栏无任何新增/删除/导出按钮**。
   - **880px 变更详情抽屉**：
     - 点击「详情」调用 `GET /admin/ext/audit-diff/{id}`；
     - 头部 `<AtengDescriptions>` 展示业务类型、业务主键、业务对象名称、操作类型、操作人（含代理前用户 `originalUserId`）、发生时间与 `TraceId`（附带复制按钮及**双向闭环按钮**：「查看关联操作日志」，仅当 `detail.traceId && authStore.hasPermission('system:oper-log:list')` 时显示，点击跳转 `/system/oper-log?traceId=...`）；
     - 下方主体使用 **`<AtengFieldDiffTable>`**，默认 `:layout="'split'"`（标准四列）、`:show-layout-toggle="true"`、`:expand-mode="'dialog'"`（长文本弹窗全文对照）。

### 5.3 VBen 生态端（`ateng-solid-admin-web-vben` · 严守 `ADR-0010` 零 `@atengk/*`）

1. **零 `@atengk/*` 对称结构化字段对比表格组件（`apps/web-solid/src/modules/ext-audit-diff/components/field-diff-table.vue`）**：
   - 基于 `antdv-next` `Table`、`Tag`、`Switch`、`Segmented`（分列/紧凑切换）、`Modal`（全文对照弹窗）与 `IconifyIcon`（`ep:lock` 锁盾、`ep:copy-document` 复制）在扩展模块内部原生实现，**严禁导入任何 `@atengk/*` 或经典 `ant-design-vue` API**；
   - 1:1 复刻 `<AtengFieldDiffTable>` 交互契约：`split`（4 列）/ `inline`（3 列）切换、`onlyChanged` 过滤开关与汇总统计、集合 `+ 项` / `- 项` 增删芯片（超 `8` 项折叠 `+N` 展开）、超长文本（`> 120` 字符或 `> 3` 行）折叠与弹窗美化 JSON 对照、脱敏/受保护字段展示锁盾标识且强制禁用复制按钮、`truncated` 已截断徽标与空态引导。
2. **1:1 对称页面、第 6 壳位与双向跳转**：
   - `modules/ext-audit-diff/index.ts` 注册 `'oper-log-detail'` 插槽（同款 `hasExtension('audit-diff') && hasPermission('ext:audit-diff:list')` 静默双门控，默认 `inline` + 首条展开 + 余项折叠 + 超 20 条跳 `/ext/audit-diff?traceId=...`）；
   - `modules/ext-audit-diff/views/index.vue` 使用 `useVbenVxeGrid` + `useVbenDrawer`（`880px` 详情抽屉默认 `split`）1:1 对称落地，默认隐藏 `id` / `bizId` / `traceId`，图标 `Document` 自动双向适配，操作类型使用 VBen `DictTag code="operateType"`，权限按钮统一走 `useAccess().hasAccessByCodes`。

### 5.4 双轨对称 `data-testid` 契约

| 区域 | 对称 `data-testid` 标识 |
| :--- | :--- |
| **第 6 核心壳位与操作日志内嵌卡片** | `extension-slot-oper-log-detail`、`audit-diff-oper-log-panel`、`audit-diff-oper-log-empty`、`audit-diff-oper-log-item-<index>`、`audit-diff-oper-log-more-link` |
| **独立页与检索/表格** | `ext-audit-diff-page`、`audit-diff-query-trace`、`audit-diff-query-biz-type`、`audit-diff-query-keyword`、`audit-diff-table`、`audit-diff-detail-btn-<id>` |
| **详情抽屉与双向 Trace** | `audit-diff-detail-drawer`、`audit-diff-jump-oper-log`、`audit-diff-copy-trace` |
| **字段 Diff 对比表格** | `field-diff-table`、`field-diff-only-changed`、`field-diff-layout-toggle`、`field-diff-row-<fieldName>`、`field-diff-masked-badge-<fieldName>`、`field-diff-copy-<fieldName>-<side>`、`field-diff-expand-<fieldName>` |

---

## 6. 测试接缝、验证门禁、双端双态 `e2e/` 验收与裁剪回归矩阵

> 执行时机严格遵守 [`AGENTS.md`](../../AGENTS.md) 规范：日常增量开发按需跑受影响测试，不每次跑全量门禁；最终准备推送至远端前严格**串行独占 CPU** 执行一次后端与双前端全量验证门禁。

1. **后端单体全栈与 HTTP 边界接缝（主接缝：`SpringBootTest + MockMvc + H2 MySQL/PG 双模 + ArchUnit`）**：
   - 先例：`AuditLogIntegrationAndMockMvcTest`、`ExtensionFlywayAndMenuLifecycleIntegrationTest`、`ExtTaskCenterLifecycleAndApiIntegrationTest`、`ArchitectureGuardTest`、`ResultCodeSegmentTest`。
   - 经由 `/admin/system/**` 与 `/admin/auth/profile/**` 真实 HTTP 入口穿透事务提交与异步写库，再通过 `/admin/ext/audit-diff/**` 与表数据验证：10 项 `bizType`、三道永久不可逆防线（PII 掩码、口令 `***[ENCRYPTED_CHANGED]`、动态系统参数词尾/清单遮蔽 `***[PROTECTED]`）、重名菜单上下文译文、服务端集合芯片归并及 `ENCRYPTED`/`REDACTED` `rawValue` 置空、异常回滚零幻影、未改动保存零空记录、显式批量操作拆 N 条共享 `traceId`、同步/异步 Excel 导入与 4 类隐式级联不拆写、静默 `upgradePasswordHash` 跳过、个人中心跨租户观察态强归属 `ownerTenantId`、`SysRole`/`SysTenantPackage` 休眠扩展菜单零误报零泄漏、`isTenantPackageGated=true` 与全局留痕正交、低峰清理两步删与 `prod` 仅在 `retention-days > 0` 强校验 `StringRedisTemplate`、`enabled=false` 联动关闭底座引擎且 `Noop` 零开销退避、H2 MySQL/PG 双模迁移（`200` / `60000~60001`）、`121001~121006` 错误码分段及 `ArchitectureGuardTest` 规则 11/13/15/16/18；仅对 `NoopAuditDiffService`、`SysConfigDiffFieldRedactor` 词尾规则及 `AuditDiffItemAssembler` 集合归并补充极薄纯单元测试。
2. **Cloud 微服务双壳装配与网关链路接缝（复用 `ateng-solid-cloud` 既有 `ContractTest` / `RouteIntegrationTest` / `Assembly/EnabledIntegrationTest`）**：
   - 先例：`CloudSystemExtTaskCenter{Assembly,Enabled}IntegrationTest`、`CloudGatewayExtTaskCenter{Contract,RouteIntegration}Test`、`GatewayYamlBaselineTest`、`CloudConfigTemplatesContractTest`、`CloudSystemArchitectureGuardTest`、`CloudAuthArchitectureGuardTest`。
   - 验证 `cloud-system` 停/启双态装配、`cloud-auth` 零依赖隔离、`solid-ext-audit-diff` 强制登录零白名单路由与 Nacos/YAML 对齐，以及 `[C20]` 网关清洗非法/超长 `X-Trace-Id` 后与下游 `cloud-auth` `ProfileController` ➔ Dubbo ➔ `cloud-system` 保持一致。
3. **双轨管理端页面与插槽守卫接缝（复用双端 Vitest + 源码级架构守卫）**：
   - 先例：自研端 `tests/extensions/extTaskCenterViews.spec.ts` + `extensionArchitecture.spec.ts`；VBen 端 `apps/web-solid/src/modules/ext-task-center/__tests__/ext-task-center.spec.ts` + `extension-architecture.spec.ts`。
   - 仅验证页面/插槽外部行为：`'oper-log-detail'` 在 `ext=off` 或缺 `ext:audit-diff:list` 时静默零渲染且零发起 `403` 请求；有权限时按 `traceId` 懒加载、首条展开/余项折叠、`inline` 默认与切换 `split`、超限导流；`/ext/audit-diff` 读取初始 `?traceId=`、默认隐藏列、`880px` 详情抽屉 `split` 默认（脱敏锁盾禁复制、集合芯片）、具备 `system:oper-log:list` 时双向跳转 `/system/oper-log?traceId=...`（及双轨 `oper-log/index.vue` 读取初始 `?traceId=`）；VBen 端同步通过零 `@atengk/*` 源码守卫。
4. **脚手架物理裁剪黑盒接缝（复用 `scripts/customize` 隔离工作区 `--mode full` 回归套件）**：
   - 先例：`extensions-pruning.test.mjs`、`guards.test.mjs`、`pruning-and-vben.test.mjs`。
   - 验证 `--mode full` 单裁 `audit-diff` 后后端模块、`ateng-boot-audit-diff` 依赖、YAML/网关/Compose 围栏及双轨前端目录零残留，且保留内核 `'oper-log-detail'` 壳位与 `AuditDiffCommonAutoConfiguration`（`Noop`）零报错、零触发底座快照误杀。
5. **全栈黑盒双驱动 `e2e/` 最高层闭环接缝（复用 Playwright + DB 探针）**：
   - **`ext=off`**：菜单无 `60000`、`OperLogDetailDrawer` 对 `/admin/ext/audit-diff/**` 零请求、直调端点拒止；
   - **`ext=on`（单体 + Cloud 三壳双态 × 自研 + VBen 双端）**：用户更新（PII 掩码 + 角色/岗位芯片）、重置密码（`***[ENCRYPTED_CHANGED]`）、角色修改（保留休眠扩展菜单零误报 + 重名菜单上下文译文）、改 `sys.user.initPassword`（`***[PROTECTED]`）、个人中心跨服更新（Cloud `cloud-auth ➔ Dubbo ➔ cloud-system` `traceId` 一致及超管观察态归属平台 `0` 不泄给租户 `T`）、异常事务回滚零幻影，并在 `OperLogDetailDrawer` 验证 `'oper-log-detail'` 渲染及 `/ext/audit-diff` ⇄ `/system/oper-log` 双向 Trace 闭环。

---

## 7. 有序实施工单拆解（Tickets `T0 ~ T6`）

| 顺位 | 工单标题与归属仓 | 前置依赖 | 核心交付物与完成后准入线 |
| :---: | :--- | :---: | :--- |
| **`T0`** | **上游底座 `B63`、`B69`、`C20`、`U34` 本地联调就绪**（外部底座） | 无 | **本地联调已就绪**：`ateng-boot` `1.2.2-SNAPSHOT`（`B63`, `B69`）、`ateng-cloud` `1.1.2-SNAPSHOT`（`C20`）与 `ateng-ui` Yalc（`U34`）已刷新就绪（外部底座源码维持只读；合入 `main` 前仍须待三底座正式发版锁回正式版本号） |
| **`T1`** | **共享内核声明式 `common/spi/audit` 契约与 `Noop` 自动装配**（`ateng-solid-server`） | `T0` | `common` 新增 `io.github.atengk.solid.common.spi.audit.*`（`AuditDiffService`、`AuditDiffCommand`、`AuditDiffFieldSpec`、`AuditDiffCollectionSpec`、`AuditDiffLabeledValue`、`AuditDiffBizTypes`、`AuditDiffBizTypeProvider`、`NoopAuditDiffService`）与 `AuditDiffCommonAutoConfiguration`；补齐轻量单测与 `ArchitectureGuardTest` 校验 |
| **`T2`** | **`ateng-solid-ext-audit-diff` 后端全栈、8 大域接入与 Cloud 网关配置**（`ateng-solid-server`） | `T1` | 新建单模块 `ateng-solid-ext-audit-diff`（单开关推导 `EnvironmentPostProcessor`、双库 Flyway `200` + `60000~60001` 种子、`121001~121006` 错误码、桥接 `ateng-boot-audit-diff`、三道不可逆防线 + `SysConfigDiffFieldRedactor`、服务端集合芯片归并、4 个只读端点、`03:50` 清理调度 + 按需 `ProdFailFastGuard`、模块 `CONTEXT.md`）；`system` 8 大治理域（10 项 `bizType`）及 `RemoteUserServiceImpl` 接入；挂载 `bootstrap` & `cloud-system`；配置 `solid-ext-audit-diff` 网关/Nacos 路由并补齐双态全套集成测试 |
| **`T3`** | **自研管理端第 6 壳位与 `modules/ext-audit-diff/`（消费 `U34`）**（`ateng-solid-admin-web`） | `T2` | 扩展 `SOLID_SLOT_TARGETS` & `SolidSlotOutlet` 新增 `'oper-log-detail'` 并改造 `OperLogDetailDrawer` + `oper-log/index.vue`（支持初始 `?traceId=`）；消费 `[U34]` `<AtengFieldDiffTable>` 落地第 6 壳位静默双门控插槽与 `/ext/audit-diff` 独立页及双向 Trace 闭环；补齐 Vitest 测试 |
| **`T4`** | **VBen 生态端第 6 壳位与 `modules/ext-audit-diff/`（纯 `antdv-next` 对称自建）**（`ateng-solid-admin-web-vben`） | `T2` | 严守 `ADR-0010` 零 `@atengk/*`；对等扩展第 6 壳位 `'oper-log-detail'`、`oper-log-detail-drawer.vue` 与 `oper-log/index.vue`；模块内手写 1:1 对称 `field-diff-table.vue`、操作日志内嵌面板与 `/ext/audit-diff` 独立页；补齐 Vitest 架构与功能测试 |
| **`T5`** | **Compose 围栏与 `extensions-manifest.mjs` 裁剪注册及回归**（根仓 + 分发各子仓） | `T2`–`T4` | `deploy/compose/.env.example` 增加 `EXT:AUDIT_DIFF_COMPOSE`；`extensions-manifest.mjs` 注册 `id: 'audit-diff'`（无新增共享资产）；运行 `workspace.sh sync-tools` 分发各仓并跑通单裁 `audit-diff` 与全保留 `--mode full` 裁剪回归 |
| **`T6`** | **全栈 `e2e/` 闭环验收与文档 1:1 逆向沉淀**（全仓） | `T5` | 落地 `ext-audit-diff` E2E 测试（`ext=off` + `ext=on` 单体/Cloud 双态 × 自研/VBen 双端）；推送前串行独占 CPU 跑通四仓全量门禁；按 [`documentation-specification.md`](../agents/documentation-specification.md) 补齐 `ateng-solid-ext-audit-diff/README.md` 并刷新子仓/根仓 `llms.txt` |

---

## 8. 领域词汇表定稿锚点（待 `T2` 建模块时落盘至 `ateng-solid-ext-audit-diff/CONTEXT.md`）

> 以下 6 项领域术语经两轮 `/grill-with-docs` 访谈收敛定稿，待 `T2` 创建 `ateng-solid-ext-audit-diff` 模块时同步落盘至 `ateng-solid-ext-audit-diff/CONTEXT.md`；编码落地时严禁漂移至 `_Avoid_` 反模式词：

- **显式对象级 Diff (Explicit Object-Level Diff)**：由领域写服务主动判断开关激活后，显式上报改前/改后结构化字段与聚合集合快照计算变更的路线 A 审计模型。（_Avoid_: MyBatis 底层 SQL 拦截 `@AuditChange` 自动回查、在核心 Entity 上硬加底层引擎注解或改写 `sys_oper_log` 表结构）
- **落盘保真与出参归并 (Persisted Fidelity vs Response Grouping)**：在单表 JSON 列中原始持久化底层引擎生成的结构化变更条项，而在详情查询响应中按字段路径将集合增删条项合并为单行增删芯片集合，并对受保护字段纵深置空原始值的分层契约。（_Avoid_: 前端双端各自重复分组计算或直接暴露加密字段原始值）
- **永久不可逆三道防线 (Permanent Irreversible Three-Line Defense)**：针对个人联系 PII 掩码（`MASKED`）、口令/加密列占位熔断（`ENCRYPTED`）与动态系统参数关键字遮蔽（`REDACTED`）执行的永久单向保护机制，对包括平台超级管理员在内的任何角色不提供明文回看入口。（_Avoid_: 审计表存明文口令/密文/AES 散列、在日志表保留未脱敏默认初始密码、或给超管开明文查看后门）
- **同步上下文译文双存 (Synchronous Contextual Snapshot Label)**：在变更计算瞬间同步解析并同时留存原始编码/主键与可读名称（其中重名菜单按钮按 `父菜单 / 菜单名 [perms]` 格式保留父级与权限上下文）的历史溯源策略，防止关联对象改名或删除后历史记录退化为孤儿编码。（_Avoid_: 仅存数字主键依赖前端动态反查字典、把 19 位雪花 ID 混入前端展示芯片、或只存孤立按钮名 `新增`/`删除`）
- **套餐门控与全量留痕正交 (Package-Gated Visibility vs Global Retention)**：在开启多租户时，依据租户套餐决定管理端菜单与操作日志详情壳位是否向租户界面开放展示，而全局开启扩展期间所有租户的治理写操作照常留痕以支撑观察态排障与升级回溯的隔离原则。（_Avoid_: 写操作每笔额外查套餐裁撤留痕或未获套餐授权的租户界面暴露审计入口）
- **静默双门控 Trace 闭环 (Silently Gated Bidirectional Trace Loop)**：操作日志详情抽屉第 6 核心壳位 `'oper-log-detail'` 仅在扩展启用、持有只读审计权限且追踪号非空时静默拉取并折叠展示，同时独立审计详情支持一键跳回操作日志按同追踪号排查的双向溯源交互。（_Avoid_: 无审计权限时发请求触发 `403` 提示、用路径参数传含冒号的追踪号，或全量平铺数十条变更撑爆操作日志抽屉）
