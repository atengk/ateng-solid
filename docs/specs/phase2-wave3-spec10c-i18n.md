# 第二阶段 Wave 3 详细实施规格 — Spec 10C：企业动态多语言国际化治理 (`ext-i18n`)

> **文档状态**：`已定稿 · B73~B75 (ateng-boot 1.2.2-SNAPSHOT)、C22~C23 (ateng-cloud 1.1.2-SNAPSHOT) 与 U38~U39 (ateng-ui local yalc) 已在三底座 dev 闭环刷新就绪，可按 T0 ~ T6 依次推进实现（合入 main 前仍须锁回底座正式版）`（依据 [`AGENTS.md`](../../AGENTS.md) 重型任务门禁）。
>
> **上游蓝图与决策真源**：[Wave 3 (P2) 总蓝图](./phase2-wave3-p2-extensions-blueprint.md) · [P2-3 企业动态多语言国际化三底座调研](./_research/phase2-wave3-p2-i18n-foundations.md) · [`ADR-0005`（可插拔扩展模型）](../adr/0005-kernel-plus-pluggable-extensions.md) · [`ADR-0008`（脚手架脱壳与引用计数裁剪）](../adr/0008-scaffold-customization-and-agent-handoff.md) · [`ADR-0010`（双轨管理端架构）](../adr/0010-dual-admin-web-vben-architecture.md) · [`ADR-0026`（企业动态多语言国际化治理架构决策）](../../ateng-solid-server/docs/adr/0026-ext-i18n-dynamic-multilingual-architecture.md) · [`contracts.md`](../agents/contracts.md) · [`foundation-enhancements-checklist.md`](./foundation-enhancements-checklist.md)
>
> **关联路线图与上游底座单**：Spec 主工单 [`atengk/ateng-solid#298`](https://github.com/atengk/ateng-solid/issues/298) · 总路线图 [`atengk/ateng-solid#190`](https://github.com/atengk/ateng-solid/issues/190) · 调研单 [`#273`](https://github.com/atengk/ateng-solid/issues/273) · Wave 3 P2 收口单 [`#279`](https://github.com/atengk/ateng-solid/issues/279) · 后端底座 [`B73` (`atengk/ateng-boot#1257` / `#1271`~`#1274`)](https://github.com/atengk/ateng-boot/issues/1257)、[`B74` (`#1258`)](https://github.com/atengk/ateng-boot/issues/1258)、[`B75` (`#1259`)](https://github.com/atengk/ateng-boot/issues/1259) · 云底座 [`C22` (`atengk/ateng-cloud#223`)](https://github.com/atengk/ateng-cloud/issues/223)、[`C23` (`#224`)](https://github.com/atengk/ateng-cloud/issues/224) · 前端底座 [`U38` (`atengk/ateng-ui#409`)](https://github.com/atengk/ateng-ui/issues/409)、[`U39` (`#410`)](https://github.com/atengk/ateng-ui/issues/410)

---

## 1. 范围收敛、模块边界与明确非目标

### 1.1 本期交付范围（Spec 10C）

1. **共享内核最小增量与读侧边缘接缝（`ateng-solid-common` + `ateng-solid-system`）**：
   - 在 `ateng-solid-common` 新增 `io.github.atengk.solid.common.spi.i18n` 包与 `I18nCommonAutoConfiguration`（纯 Java 零底座/Servlet/ORM 依赖），暴露 `SolidI18nTranslator` 与默认 `NoopSolidI18nTranslator`；`ateng-solid-system-api` 保持**零增量**；
   - 在 `RemotePermissionServiceImpl#toRouteMenuDTO`（`/admin/auth/routes`）与 `SysDictQueryService#listActiveDataByType`（`/admin/system/dict/data/type/{dictType}`）接入读侧只读拷贝翻译（零改 `sys_menu`/`sys_dict_data` DDL、严禁污染 `DictDataCache` 与管理态 CRUD 原文）；
   - 静态枚举 `/admin/system/enums` 直接复用底座 `B75` `EnumDictionaryRegistry` 自动监听 `*MessageRefreshEvent`（匹配 `I18nMessageRefreshEvent`）实现跨实例热刷新。
2. **双模块后端切片（`ateng-solid-ext-i18n-runtime` + `ateng-solid-ext-i18n`）**：
   - **`ateng-solid-ext-i18n-runtime`**（零 DB / 零 MyBatis / 零 Flyway / 零 Dubbo，同源装配至 `bootstrap`、`cloud-auth`、`cloud-system`）：承载 `SolidExtI18nProperties`、`ExtI18nEnvironmentPostProcessor`、`SolidI18nExtensionDescriptor`（`exposeBeforeLogin=true`、`isTenantPackageGated=false`）、`TenantAwareI18nScopeResolver`、`DynamicSolidI18nTranslator`、**只读 L2 消费壳防空哨兵投毒适配器 `ReadOnlyRedisI18nL2CacheStore`** 与 `ExtI18nProdFailFastGuard`；
   - **`ateng-solid-ext-i18n`**（同源装配至 `bootstrap`、`cloud-system`，严守 `requiresExtensions: []`）：独立双库 Flyway（`ExtensionFlywayConventions`：`ext_i18n`，历史表 `flyway_schema_history_ext_i18n`，顺位 `order = 240`）独占 **2 张无软删物理表**（`ext_i18n_language`、`ext_i18n_message`），在 `2000 基础配置` 下幂等写入确定性菜单与权限种子 **`64000 ~ 64009`**（其中 `64002 ext:i18n:lang-manage` 标记 `platform_only = 1`），预置 Day-1 开箱基线种子（`64101 ~ 64102`、`64200 ~ 64599`），独占业务错误码段 **`125000 ~ 125999`**（实际使用 `125001 ~ 125016`）；承载 `DbI18nMessageLoader`、`ExtI18nWarmupRunner`、合并视图与缺失译文行内补译、JSON/Excel 批量导入导出及全量 **22 个 REST 端点**（2 个公开 + 20 个管理）。
3. **Cloud 双网关路由、安全排除、Compose 与裁剪清册**：
   - `ateng-solid-cloud-gateway` 与 Nacos 模板及 `gateway-routes.json` 三处同源新增双路由：`solid-ext-i18n-public`（`order: -10`，`/public/ext/i18n/**`）与 `solid-ext-i18n`（`order: 0`，`/admin/ext/i18n/**`）；
   - `/public/ext/i18n/**` 纳入网关 **`security.exclude-paths`（严禁纳入 `anonymous-only-paths`）** 并同步加入 `crypto.exclude-paths` 与 `sign.exclude-paths`（吃透 `C22` Dubbo 透传 `LocaleContextHolder` 与 `C23` 跳过 `304`/`204` 响应签名）；
   - `deploy/compose/.env.example` 与 `compose*.yaml` 新增 `EXT:I18N_COMPOSE` 围栏与 `SOLID_EXT_I18N_ENABLED=false`；
   - `scripts/customize/extensions-manifest.mjs` 新增 `id: 'i18n'` 完整声明式裁剪条目（双模块、3 宿主 POM、`ateng-boot-i18n` 专属底座、双网关路由与排除路径、双端模块目录与 `I18N_COMPOSE`）。
4. **双轨 1:1 管理端交付与离线 E2E**：
   - 双轨新增第 7 标准核心壳位 **`'login-header-right'`**（同步纳入 `SOLID_SLOT_TARGETS` 与 `useExtensionSlots` `'login'` 模式），登录后主顶栏复用 `'header-right'`（`order: 20`）；
   - 自研端（`admin-web`）保持零 `vue-i18n` 依赖，新增核心薄桥 `src/utils/locale.ts` 串联 `<el-config-provider>`、`U38`（`getLocale` / `createAtengVue({ locale })`）与 `U39`（`provideAtengLocale`）；
   - VBen 端（`admin-web-vben`）零修改 `packages/*`、保持 `widget.languageToggle = false`，通过 `<AuthPageLayout #toolbar>` 挂载 `'login-header-right'`，并在 `createAppMessageLoader` 增加远端动态词条覆写钩子规避 `setLocaleMessage` 全量覆写暗坑，同时补齐 `clearDictCache()` 全量清空通知与 `useEnum` 订阅能力；
   - 双轨 1:1 交付 `64000 多语言管理` 双 Tab 与原地无刷新热切换，根仓 `e2e/` 落地零外网/零密钥双态双端验收与裁剪回归。

### 1.2 明确非目标（Out of Scope）

1. **不做存量页面全量静态中文抽取改造**：不改造 `ateng-solid-admin-web` 第一阶段与 Wave 1~3（P0/P1）既定业务页面的存量静态中文文案。
2. **严禁修改内核表 DDL 与污染共享缓存**：严禁为 `sys_menu`、`sys_dict_data` 等内核表新增多语言列；严禁将单语种译文原地回写进无语种键的 `DictDataCache`（`dict:{dictType}`）；严禁改写管理态菜单树、套餐树、角色树与字典 CRUD 接口返回的原文。
3. **严禁破坏 `cloud-auth` 零 DB / 零登录前 RPC 红线与膨胀模块**：严禁在 `cloud-auth` 接入数据库、MyBatis 或 Flyway，严禁在 `listBeforeLoginDescriptors()` 发起 Dubbo RPC，严禁为 `ext-i18n` 拆分第 3 个 `-api` 模块。
4. **严禁公开端点泄漏内部词条或越权篡改平台数据**：严禁 `/public/ext/i18n/bundle` 下发 `ERROR`/`MENU`/`DICT`/`ENUM` 内部后端词条；严禁普通租户及超管跨租户观察态增删改停平台语种或篡改 `tenant_id = 0` 平台基线词条。
5. **严禁跨扩展强耦合与越界修改底座/第三方源码**：严禁强依赖其他扩展（`requiresExtensions: []`）；严禁在自研端引入 `vue-i18n`；严禁在 VBen 端引入 `@atengk/*` 或修改 VBen `packages/*` 源码；严禁修改外部 `ateng-boot`/`ateng-cloud`/`ateng-ui` 三底座源码。

---

## 2. 共享内核、读侧接缝与架构守卫最小增量

### 2.1 `ateng-solid-common` 纯 Java `spi/i18n` 契约与 `Noop` 自动装配

在 `ateng-solid-common` 的 `io.github.atengk.solid.common.spi.i18n` 包下新增以下纯 Java 契约（仅依赖 JDK 标准库与 Spring 条件装配，**严禁引用 `ateng-boot-i18n`、`jakarta.servlet`、ORM 或 Dubbo 类型**）：

```java
package io.github.atengk.solid.common.spi.i18n;

import java.util.Collection;
import java.util.Locale;
import java.util.Map;

/**
 * 动态国际化读侧翻译扩展口（缺省安全退避为 Noop 原文直出）。
 *
 * @author Ateng
 * @since 2026-12-17
 */
public interface SolidI18nTranslator {

    /**
     * 当前运行时是否已装配并启用动态国际化翻译能力。
     *
     * @return 启用返回 {@code true}，缺省 {@code false}
     */
    default boolean isEnabled() {
        return false;
    }

    /**
     * 使用当前线程请求语种翻译单个键，未命中时返回默认文案。
     *
     * @param key            词条键
     * @param defaultMessage 未命中时的兜底原文
     * @return 翻译结果或兜底原文
     */
    String translate(String key, String defaultMessage);

    /**
     * 使用指定语种翻译单个键，未命中时返回默认文案。
     *
     * @param key            词条键
     * @param defaultMessage 未命中时的兜底原文
     * @param locale         目标语种（为 {@code null} 时取当前线程语种）
     * @return 翻译结果或兜底原文
     */
    String translate(String key, String defaultMessage, Locale locale);

    /**
     * 使用当前线程请求语种批量翻译键集合（防 N+1，无匹配返回空集合，严禁返回 {@code null}）。
     *
     * @param keys 待翻译词条键集合
     * @return 命中的键值映射
     */
    Map<String, String> translateBatch(Collection<String> keys);

    /**
     * 使用指定语种批量翻译键集合（无匹配返回空集合，严禁返回 {@code null}）。
     *
     * @param keys   待翻译词条键集合
     * @param locale 目标语种（为 {@code null} 时取当前线程语种）
     * @return 命中的键值映射
     */
    Map<String, String> translateBatch(Collection<String> keys, Locale locale);
}
```

- **`NoopSolidI18nTranslator`**：`isEnabled()` 返回 `false`，`translate(...)` 原样返回 `defaultMessage`，`translateBatch(...)` 返回 `Collections.emptyMap()`。
- **`I18nCommonAutoConfiguration`**：通过 `@ConditionalOnMissingBean(SolidI18nTranslator.class)` 注册 `NoopSolidI18nTranslator`，并登记至 `ateng-solid-common/src/main/resources/META-INF/spring/org.springframework.boot.autoconfigure.AutoConfiguration.imports`。

### 2.2 内核读侧边缘接缝（零改 DDL、零污染缓存）

| 对象域 | 管理态接口（严禁翻译，保持原文） | 运行态消费接口（按请求语种只读映射） | 接入点、键规则与防污染约束 |
| :--- | :--- | :--- | :--- |
| **动态菜单** | `SysMenuService`（菜单树、详情、套餐勾选树、角色授权树） | `GET /admin/auth/routes` | `RemotePermissionServiceImpl` 构造注入 `SolidI18nTranslator`；在 `getRouteMenusByUserId` / `toRouteMenuDTO` 阶段，仅当 `isEnabled()` 为真时收集全部可见菜单 ID 生成 `menu.{id}.title`，单次调用 `translateBatch`（防 N+1）并写入新构造的 `RouteMenuDTO.title`（未命中回退 `menu.getTitle()`）。Cloud 态由 `C22` `DubboContextPropagationFilter`（`propagate-locale=true`）将 `LocaleContextHolder` 从 `cloud-auth` 双向透传至 `cloud-system` 并于 `finally` 还原。 |
| **动态字典** | `SysDictQueryService#pageDictData`、`getDictDataDetail` | `GET /admin/system/dict/data/type/{dictType}` | `SysDictQueryService#listActiveDataByType` 命中 `DictDataCache.getOrLoad` 后，若 `!isEnabled()` 原样返回；若启用，收集 `dict.{dictType}.{dictValue}` 单次 `translateBatch`，**构造全新 `DictDataVO` 拷贝列表**替换 `dictLabel`（未命中回退原文），**严禁原地修改 `DictDataCache` L1 缓存内的原始 `DictDataVO` 实例**。 |
| **静态枚举** | 代码定义 | `GET /admin/system/enums/**` | 直接复用 `B75` `EnumDictionaryRegistry`：已内置 `enum.{SimpleName}.{NAME}` 查询及按 `Locale` 隔离的 `localizedDictCache`，且自动监听 `*MessageRefreshEvent`（匹配 `I18nMessageRefreshEvent`）调用 `clearLocalizedCache(locale)` 实现跨实例热刷新，零额外桥接代码。 |
| **业务错码与校验错误** | — | `GlobalExceptionHandler` | 由 `B74`（`BusinessException.{getMessageKey,getArgs,isCustomMessage}`、`IResultCode#getMessageKey()` 默认 `error.{code}`、`LocaleAsyncContextSnapshotProvider`）与 `B75`（`GlobalExceptionHandler` 接入 `DynamicErrorMessageResolver`）自动协同：仅对带 `messageKey` / `i18n:` / `{i18n:...}` 或 `!isCustomMessage()` 的 `BusinessException` 及 Bean Validation 校验消息做动态翻译；**保留业务层显式传入的自定义动态拼接文案**，防止误覆写与跨服双重改写。 |

### 2.3 ArchUnit 与错误码守卫增量

1. **`ArchitectureGuardTest`**：
   - 纳入 `ateng-solid-ext-i18n-runtime` 纯净性守卫：严禁依赖 `system` 实现（除 `system.api`）、`auth`、`security`、`cloud`、`bootstrap` 及 `com.baomidou..`/`org.flywaydb..`/`javax.sql..`/`org.springframework.jdbc..`/`jakarta.persistence..`；
   - 纳入 `ateng-solid-ext-i18n` 隔离守卫：仅允许依赖 `common`、`system-api`、`ext-i18n-runtime` 及 `ateng-boot-i18n`/`ateng-boot-excel` 等声明底座；
   - 强制 `/public/ext/i18n/**` 控制器方法显式标注 `@Anonymous`。
2. **`CloudAuthArchitectureGuardTest`**：确认 `ateng-solid-cloud-auth` 挂载 `ateng-solid-ext-i18n-runtime` 后依然 100% 满足零 DB、零 Flyway、零 `@DubboService`、零系统实现依赖与零字段注入红线。
3. **`ResultCodeSegmentTest`**：纳入 `ExtI18nResultCode`（`125000 ~ 125999`）独占守卫，并校验全类路径 `io.github.atengk`（含底座 `I18nResultCode` `68001 ~ 68999`）零码值碰撞。

---

## 3. 后端双切片架构、只读 L2 防投毒、配置属性与 `prod` 守卫

### 3.1 双模块切片职责与宿主装配

| 模块 | 装配宿主 | 持久层 / Flyway / RPC | 核心组件 |
| :--- | :--- | :--- | :--- |
| **`ateng-solid-ext-i18n-runtime`** | `bootstrap`、`cloud-auth`、`cloud-system` | **零 DB / 零 MyBatis / 零 Flyway / 零 Dubbo** | `SolidExtI18nProperties`、`ExtI18nEnvironmentPostProcessor`、`SolidI18nExtensionDescriptor`、`TenantAwareI18nScopeResolver`、`DynamicSolidI18nTranslator`、`ReadOnlyRedisI18nL2CacheStore`、`ExtI18nProdFailFastGuard` |
| **`ateng-solid-ext-i18n`** | `bootstrap`、`cloud-system` | Flyway `ext_i18n`（`order = 240`）、2 张物理表、零 Dubbo 接口 | `DbI18nMessageLoader`、`ExtI18nWarmupRunner`、`I18nLanguageController`/`Service`、`I18nMessageController`/`Service`、`I18nPublicController`、`I18nCacheController`、`I18nJsonCodec`、`I18nExcelHandler` |

### 3.2 `SolidExtI18nProperties`（`@ConfigurationProperties(prefix = "ateng.solid.ext.i18n")`）

严禁使用 `@Value` 与 `@RefreshScope`：

```java
@Data
@ConfigurationProperties(prefix = "ateng.solid.ext.i18n")
public class SolidExtI18nProperties {

    /** 运行期总开关（默认关闭，遵守双层可选规约） */
    private boolean enabled = false;

    /** 系统默认兜底语种（归一化 BCP-47） */
    private String defaultLocale = "zh-CN";

    /** 单次 JSON 导入最大字节数（默认 2MB） */
    private long maxJsonImportBytes = 2_097_152L;

    /** 单次 JSON 嵌套导入最大层级深度（默认 10） */
    private int maxJsonImportDepth = 10;

    /** 单次 JSON/Excel 批量导入最大条数（默认 5,000） */
    private int maxImportRows = 5000;

    /** 单次 Excel 导入最大字节数（默认 5MB） */
    private long maxExcelImportBytes = 5_242_880L;

    /** 词条键名最大字符长度（默认 191，对齐唯一索引长度） */
    private int maxKeyLength = 191;

    /** 词条值最大字符长度（默认 4,000） */
    private int maxValueLength = 4000;

    /** 持有 DB Loader 的宿主是否在启动就绪后异步预热 L2 缓存（默认开启） */
    private boolean warmupOnStartup = true;
}
```

### 3.3 `ExtI18nEnvironmentPostProcessor`（单开关联动与 Redis 命名空间隔离）

置于 `ateng-solid-ext-i18n-runtime`，注册于 `META-INF/spring.factories`（仅补充默认属性源，显式 YAML/环境变量优先）：

1. **`ateng.boot.i18n.enabled`**：推导为 `${ateng.solid.ext.i18n.enabled:false}`，默认关闭下确保零 `DynamicMessageSource` / `AtengLocaleResolver` / `DynamicErrorMessageResolver` / Redis PubSub 副作用；
2. **`ateng.boot.i18n.default-scope`**：推导为 `"0"`（对齐平台默认租户 ID）；
3. **`ateng.boot.i18n.default-locale`**：推导为 `${ateng.solid.ext.i18n.default-locale:zh-CN}`；
4. **Redis 命名空间隔离**：
   - `ateng.boot.i18n.cache.redis-key-prefix` = `${SOLID_REDIS_KEY_PREFIX:solid:}i18n:`
   - `ateng.boot.i18n.cluster.topic` = `${SOLID_REDIS_KEY_PREFIX:solid:}i18n:cache:invalidate`
   避免多环境共用同一 Redis 实例时发生词条缓存碰撞或跨环境误发失效广播；
5. **`ateng.boot.i18n.locale-resolver.supported-locales`**：保持默认空集合，由 `ext-i18n` 运行期基于 `ext_i18n_language` 启用表动态匹配与回退，支持后台热增语种无需重启服务。

### 3.4 `SolidI18nExtensionDescriptor` 与 `TenantAwareI18nScopeResolver`

- **`SolidI18nExtensionDescriptor`**（`@ConditionalOnProperty(prefix = "ateng.solid.ext.i18n", name = "enabled", havingValue = "true")`）：
  - `getExtensionId()` 返回 `"i18n"`；
  - `exposeBeforeLogin()` 返回 `true`（让 `GET /admin/auth/login-config` 原生透出 `"i18n"`，零跨服 RPC）；
  - `isTenantPackageGated()` 返回 **`false`**（解耦“全员顶栏切语能力”与“后台 `64000` 菜单套餐/RBAC 授权”，防止未勾套餐的租户员工登录后切换器突然消失）；
  - `getBeforeLoginMetadata()` 仅返回无库无 RPC 静态运行元数据：
    ```json
    {
      "defaultLocale": "zh-CN",
      "languagesPath": "/public/ext/i18n/languages",
      "bundlePath": "/public/ext/i18n/bundle"
    }
    ```
- **`TenantAwareI18nScopeResolver`**（实现 `I18nScopeResolver`）：读取 `TenantContextHolder.getTenantId()`；为空、空白或等于 `"0"` 时返回 `List.of("0")`，否则返回 `List.of(tenantId, "0")`。配合 `DynamicMessageSource#getEffectiveMessages` 倒序 `putAll`，精确实现“租户覆写压在平台基线之上”。
- **`DynamicSolidI18nTranslator`**（实现 `SolidI18nTranslator`，`@Primary`）：委托 `I18nTemplate` / `DynamicMessageSource` 实现单键与批量翻译，`isEnabled()` 返回 `true`。

### 3.5 只读 L2 消费壳防空哨兵投毒（`ReadOnlyRedisI18nL2CacheStore`）

> **实证风险根源**：核查 `ateng-boot-i18n` `DynamicMessageSource#getOrLoadBucket` 字节码确认，当 Redis L2 未命中时，即便是默认 `NoOpI18nMessageLoader` 也会返回 `cacheable=true` 的空 `Map`，进而触发 `RedisI18nL2CacheStore#put` 向共享 Redis 写入 `__ATENG_I18N_EMPTY__` 空哨兵（`5m` TTL），并在本机 L1 驻留 `10m`。若 Cloud 态 `cloud-auth` 先于 `cloud-system` 收到请求或遇缓存失效，将向集群投毒。

基于 `ateng-boot-i18n` 已开放的 `@ConditionalOnMissingBean(I18nL2CacheStore.class)` 官方 SPI：

1. **零 DB 只读消费壳（`cloud-auth`）**：在 `ateng-solid-ext-i18n-runtime` 中，当容器**不存在权威 DB `I18nMessageLoader` Bean**（即非 `bootstrap`/`cloud-system` 写端壳）且存在 `StringRedisTemplate` 且 `ateng.boot.i18n.cache.redis-enabled=true` 时，自动装配 **`ReadOnlyRedisI18nL2CacheStore`**——组合持有 `RedisI18nL2CacheStore` 委托执行 `get(scope, localeTag)`，而 `put`/`evict`/`evictScope`/`evictLocale`/`evictAll` **全部为 no-op**，从根源阻断 `cloud-auth` 写空哨兵污染集群。
2. **权威写端启动预热与竞态清除（`ExtI18nWarmupRunner`）**：在 `ateng-solid-ext-i18n` 中监听 `ApplicationReadyEvent`；当 `warmupOnStartup = true` 且 Redis 可用时，异步将全部启用语种的平台基线（`scope = "0"`）及库中存在有效词条的活跃租户桶写入 Redis L2，预热完成后通过 `I18nInvalidationBroadcaster#broadcast(null, null)` 广播一次全量失效（清除 `cloud-auth` 启动竞态期可能已写入自身 L1 的空桶）。若无 Redis 则静默跳过。
3. **写后事务提交同步（`afterCommit`）**：所有语种启停/改默认、词条增删改/覆写/还原/导入操作，一律通过 `TransactionSynchronizationManager.registerSynchronization(afterCommit)` 在数据库事务提交后刷新受影响 `(scope, locale)` L2 缓存并广播 Pub/Sub 失效；同时提供管理台「刷新缓存」按钮（`POST /admin/ext/i18n/cache/refresh`）兜底 Redis 意外清空等运维场景。

### 3.6 `ExtI18nProdFailFastGuard`（`prod` 且 `enabled = true` 守卫）

1. **Cloud 态（`cloud-auth` & `cloud-system`）**：检测到非单体分布式部署态（如 `spring.cloud.nacos.discovery.enabled=true` 或存在 `Dubbo` 运行特征）时，强制校验：
   - 容器中存在可用 `StringRedisTemplate`；
   - `ateng.boot.i18n.cache.redis-enabled = true`；
   - `ateng.boot.i18n.cluster.enabled = true`。
   缺失任一项立即抛出 `IllegalStateException` 启动 Fail-Fast，杜绝 `cloud-auth` 失明或跨壳缓存分裂。
2. **单体态（`bootstrap`）**：无 Redis 或关闭 L2/PubSub 时允许平滑降级为 L1 + DB 启动，但必须输出醒目 `WARN` 日志提示多副本水平扩容时须开启 Redis L2 与集群广播。

---

## 4. 持久层双库模型与 Flyway (`ext_i18n`, `order = 240`)

### 4.1 Flyway 注册与双库规则

- 遵循 `ExtensionFlywayConventions`：模块名 `ext_i18n`，历史表 `flyway_schema_history_ext_i18n`（自动注册至 MyBatis-Plus `tenant.ignore-tables`），基线 `"0"`，执行顺位 **`240`**；
- 双目录完全对称：`classpath:db/migration/ext_i18n/mysql/` 与 `classpath:db/migration/ext_i18n/postgresql/`，均含 `V1.0.0__ext_i18n_init_schema.sql` 与 `V1.0.1__ext_i18n_init_seed.sql`；
- **`ext_i18n_language` 同步注册至 `mybatis-plus.tenant.ignore-tables`**（平台全局共享语种表，不携带 `tenant_id` 列）。

### 4.2 两张独占无软删物理表 DDL（MySQL 8.x / PostgreSQL 15+）

两表均继承 `BaseEntity`（**无 `deleted` 逻辑删除列**，由 `@OperateLog` 留存变更审计），彻底避免“租户覆写 ➔ 删除还原基线 ➔ 再次覆写 ➔ 再次删除”以及“删语种重建”在联合唯一索引下的 `deleted=0/1` 二次碰撞问题；开关与状态列统一小整型 `0/1`（ORM Entity 映射 `Integer`，对外 DTO/VO 暴露 `Boolean`/`Integer`，`status` 严格对齐 `CommonStatusEnum` `0=启用 / 1=停用`）。

#### （1）`ext_i18n_language`（平台全局语种表）

| 列名 | MySQL 类型 | PostgreSQL 类型 | 约束 | 语义说明 |
| :--- | :--- | :--- | :--- | :--- |
| `id` | `BIGINT` | `BIGINT` | `PRIMARY KEY` | 雪花主键或确定性种子 ID（`64101+`） |
| `locale_code` | `VARCHAR(32)` | `VARCHAR(32)` | `NOT NULL` | 归一化 BCP-47 语种标签（如 `zh-CN`、`en-US`、`ja-JP`） |
| `display_name` | `VARCHAR(64)` | `VARCHAR(64)` | `NOT NULL` | 母语展示名称（如 `简体中文`、`English`） |
| `english_name` | `VARCHAR(64)` | `VARCHAR(64)` | `NULL` | 英文辅助名称（如 `Chinese (Simplified)`） |
| `is_default` | `TINYINT` | `SMALLINT` | `NOT NULL DEFAULT 0` | 是否系统默认语种（`0=否, 1=是`；任意时刻仅一条启用默认） |
| `sort` | `INT` | `INTEGER` | `NOT NULL DEFAULT 0` | 排序号（升序） |
| `status` | `TINYINT` | `SMALLINT` | `NOT NULL DEFAULT 0` | 启停状态（`0=启用, 1=停用`） |
| `remark` | `VARCHAR(255)` | `VARCHAR(255)` | `NULL` | 备注 |
| `create_by` | `VARCHAR(64)` | `VARCHAR(64)` | `NULL` | 创建人 |
| `create_time` | `DATETIME` | `TIMESTAMP` | `NULL` | 创建时间 |
| `update_by` | `VARCHAR(64)` | `VARCHAR(64)` | `NULL` | 更新人 |
| `update_time` | `TIMESTAMP` / `DATETIME` | `TIMESTAMP` | `NULL` | 更新时间 |

- **索引**：`uk_ext_i18n_lang_code (locale_code)`（唯一）、`idx_ext_i18n_lang_status_sort (status, sort)`。

#### （2）`ext_i18n_message`（平台基线 + 租户覆写词条表，实现 `TenantAware<Long>`）

| 列名 | MySQL 类型 | PostgreSQL 类型 | 约束 | 语义说明 |
| :--- | :--- | :--- | :--- | :--- |
| `id` | `BIGINT` | `BIGINT` | `PRIMARY KEY` | 雪花主键或确定性种子 ID（`64200+`） |
| `tenant_id` | `BIGINT` | `BIGINT` | `NOT NULL DEFAULT 0` | `0` 为平台基线词条，`> 0` 为租户覆写或租户自建词条 |
| `locale_code` | `VARCHAR(32)` | `VARCHAR(32)` | `NOT NULL` | 归一化 BCP-47 语种标签（逻辑关联 `ext_i18n_language.locale_code`） |
| `category` | `VARCHAR(16)` | `VARCHAR(16)` | `NOT NULL` | 固定 5 类枚举：`UI` / `ERROR` / `MENU` / `DICT` / `ENUM`（不实现 `IBaseEnum` 防污染内核枚举） |
| `message_key` | `VARCHAR(191)` | `VARCHAR(191)` | `NOT NULL` | 扁平唯一词条键名（同 `(tenant_id, locale_code)` 下全局唯一） |
| `message_value` | `TEXT` | `TEXT` | `NOT NULL` | 译文内容（应用层限长 `<= 4000` 字符） |
| `status` | `TINYINT` | `SMALLINT` | `NOT NULL DEFAULT 0` | 启停状态（`0=启用, 1=停用`） |
| `remark` | `VARCHAR(255)` | `VARCHAR(255)` | `NULL` | 备注 |
| `create_by` | `VARCHAR(64)` | `VARCHAR(64)` | `NULL` | 创建人 |
| `create_time` | `DATETIME` | `TIMESTAMP` | `NULL` | 创建时间 |
| `update_by` | `VARCHAR(64)` | `VARCHAR(64)` | `NULL` | 更新人 |
| `update_time` | `DATETIME` | `TIMESTAMP` | `NULL` | 更新时间 |

- **索引**：
  - `uk_ext_i18n_msg_tenant_locale_key (tenant_id, locale_code, message_key)`（唯一）
  - `idx_ext_i18n_msg_tenant_locale_cat (tenant_id, locale_code, category, status)`
  - `idx_ext_i18n_msg_locale_key (locale_code, message_key)`（加速基准语种差集与合并视图）

> 注：两表时间审计列 MySQL 均统一用 `DATETIME`，PostgreSQL 统一用 `TIMESTAMP`（与既有扩展保持一致）。

### 4.3 `sys_menu` 确定性种子规划（`64000 ~ 64009`，挂于 `2000 基础配置` 下）

| ID | 父 ID | 类型 | 标题 | 路由名 / 路径 / 组件 | 权限码 | `platform_only` | 说明 |
| :---: | :---: | :---: | :--- | :--- | :--- | :---: | :--- |
| `64000` | `2000` | `C` | 多语言管理 | `ExtI18n` / `/ext/i18n` / `ext/i18n/index`（`icon='Guide'`, `sort=8`, `keep_alive=1`） | — | `0` | 多语言治理双 Tab 主入口 |
| `64001` | `64000` | `F` | 语种查询 | — | `ext:i18n:lang-list` | `0` | 查询语种列表与详情 |
| `64002` | `64000` | `F` | 语种管理 | — | `ext:i18n:lang-manage` | **`1`** | 仅平台可见可授，管控语种增删改/启停/设默认 |
| `64003` | `64000` | `F` | 词条查询 | — | `ext:i18n:message-list` | `0` | 分页合并视图、缺失汇总与详情 |
| `64004` | `64000` | `F` | 词条新增 | — | `ext:i18n:message-create` | `0` | 新增词条、租户覆写、行内补译 |
| `64005` | `64000` | `F` | 词条修改 | — | `ext:i18n:message-update` | `0` | 修改词条与行内更新 |
| `64006` | `64000` | `F` | 词条删除 | — | `ext:i18n:message-delete` | `0` | 删除词条 / 租户一键还原基线 |
| `64007` | `64000` | `F` | 词条导入 | — | `ext:i18n:message-import` | `0` | JSON / Excel 批量导入 |
| `64008` | `64000` | `F` | 词条导出 | — | `ext:i18n:message-export` | `0` | JSON / Excel 导出与缺失模板导出 |
| `64009` | `64000` | `F` | 缓存刷新 | — | `ext:i18n:cache-refresh` | `0` | 手动预热刷新 L2 并广播集群失效 |

### 4.4 Day-1 开箱基线种子（`V1.0.1__ext_i18n_init_seed.sql`，`tenant_id = 0`）

1. **语种种子（`64101 ~ 64102`）**：
   - `64101`：`zh-CN` / `简体中文` / `Chinese (Simplified)` / `is_default = 1` / `sort = 1` / `status = 0`
   - `64102`：`en-US` / `English` / `English (US)` / `is_default = 0` / `sort = 2` / `status = 0`
2. **词条种子（`64200 ~ 64599`，保证开启后切 `en-US` 立即可感可测）**：
   - **`ERROR` 类（`en-US`）**：覆盖 `CommonResultCode`（`400`/`401`/`403`/`404`/`409`/`429`/`500`）、`CommonBizResultCode`（`100001 ~ 100005`）、`AuthResultCode`（`101001 ~ 101007`）、`SystemResultCode`（`102001 ~ 102007`）与 `ExtI18nResultCode`（`125001 ~ 125016`）；
   - **`MENU` 类（`en-US`）**：覆盖全部核心目录与菜单 `menu.{1000,1100,1200,1300,1400,1500,2000,2100,2200,3000,3100,3200,4000,4100,4200,4300,64000}.title`；
   - **`DICT` 类（`en-US`）**：覆盖 `dict.sys_user_gender.{0,1,2}` 与 `dict.sys_yes_no.{Y,N}`；
   - **`ENUM` 类（`en-US`）**：覆盖 6 个核心 `IBaseEnum`：`enum.CommonStatusEnum.{NORMAL,DISABLED}`、`enum.LogStatusEnum.{SUCCESS,FAIL}`、`enum.ConfigTypeEnum.{SYSTEM,BUSINESS}`、`enum.MenuTypeEnum.{DIRECTORY,MENU,BUTTON}`、`enum.VisibleStatusEnum.{VISIBLE,HIDDEN}`、`enum.DataScopeType.{ALL,CUSTOM,DEPT,DEPT_AND_CHILD,SELF}`；
   - **`UI` 类（`zh-CN` + `en-US`）**：覆盖登录页核心按钮/标题、语言切换器提示及多语言管理双 Tab 关键文案（`ui.login.*`、`ui.i18n.*`）。

---

## 5. 核心引擎、安全护栏与运行态协议详细设计

### 5.1 语种生命周期与运行态回退协商

- **归一化**：写入前经 `AtengLocaleResolver.parseAndNormalize` 统一转换为标准 BCP-47（非法标签抛 `125002`）。
- **默认语种不变量**：系统任意时刻有且仅有一条 `is_default = 1 && status = 0` 的默认语种；切换默认语种时同事务内先置原默认 `0` 再置新目标 `1`（目标须为启用态，否则抛 `125005`）；禁止停用或删除默认语种（`125004`）；禁止停用最后一条启用语种（`125016`）；禁止物理删除仍被 `ext_i18n_message` 引用的语种（`125006`）。
- **平台排他写校验**：语种全部写接口在 `ext:i18n:lang-manage`（`platform_only = 1`）权限校验之上叠加服务端硬校验 `ownerTenantId == 0 && effectiveTenantId == 0`（普通租户与超管跨租户观察态一律抛 `125007`）。
- **协商回退链**：优先取请求指定语种（`?lang=` / `X-Locale` / `Accept-Language`）并按 ① 精确命中启用 `locale_code` ➔ ② 同语族主语言前缀匹配（如 `en-GB` ➔ `en-US`、`zh-Hans` ➔ `zh-CN`）➔ ③ 当前平台默认语种 回退。

### 5.2 公开语言包协议（`/public/ext/i18n/languages` & `/bundle`）

1. **命名空间隔离**：`/public/ext/i18n/bundle` **仅抽取并下发 `category = UI` 且 `status = 0` 的词条**，绝不向匿名端暴露 `ERROR`/`MENU`/`DICT`/`ENUM` 内部结构与业务错误表（同时避免后端改一条错误码导致全站前端缓存失效）。
2. **多租户解析与失效容错**：
   - 未登录匿名调用：受 `allow-anonymous-header = false` 保护，固定锁定 `effectiveTenantId = 0`，忽略任何伪造 `X-Tenant-Id`；
   - 已登录调用（因网关配置为 `exclude-paths` 而非 `anonymous-only-paths`，`satoken-admin` 会话透传至下游）：按 `TenantContextHolder` 已校验的生效工作租户合并 `[effectiveTenantId, "0"]`（支持平台 `super_admin` 跨租户观察态切入租户后即时预览其定制 `UI` 词条）；若登录态所属租户经 `RemoteTenantService#isTenantAvailable` 判定已不可用，平滑退回平台基线 `"0"` 而不抛 `101005` 阻塞登录页。
3. **强 `ETag` 与防跨租户串缓存响应头**：
   - `ETag` 生成算法：`"\"v1-" + sha256Hex(effectiveTenantId + "|" + resolvedLocale + "|" + contentDigest).substring(0, 24) + "\""`；
   - 请求携带 `If-None-Match` 且命中时直接返回 HTTP **`304 Not Modified`**（空体；配合 `C23` 跳过响应签名、原生跳过响应加密）；
   - `200` 与 `304` 统一响应头：`Cache-Control: private, no-cache`、`Vary: Accept-Language, X-Locale, satoken-admin, X-Tenant-Id`、`X-I18n-Locale: <resolvedLocale>`。
   - `200` 响应体结构：`Result<I18nBundleVO>`（`locale`、`defaultLocale`、`tenantId`、`etag`、`messages: Map<String, String>` 扁平键值对）。

### 5.3 词条合并视图、分类前缀校验与缺失译文筛查

- **键名与原型污染防护正则**：
  - 合法格式：`^[a-zA-Z0-9][a-zA-Z0-9._-]{0,190}$`，禁止首尾 `.`、禁止连续 `..`；
  - 按 `.` 分段逐段（忽略大小写）严禁出现 `__proto__`、`constructor`、`prototype`（违规抛 `125009`）。
- **5 类分类前缀强校验（违规抛 `125010`）**：
  - `ERROR`：必须以 `error.` 开头；
  - `MENU`：必须以 `menu.` 开头；
  - `DICT`：必须以 `dict.` 开头；
  - `ENUM`：必须以 `enum.` 开头；
  - `UI`：禁止以 `error.` / `menu.` / `dict.` / `enum.` 开头。
- **双视角合并视图（`I18nMessageMergedVO`）**：
  - 平台租户（`effectiveTenantId == 0`）：维护 `tenant_id = 0` 平台基线；支持选择「基准语种（默认系统默认语种）」与「目标语种」，开启 `missingOnly = true` 筛查目标语种缺失或空白项并通过 `PUT /messages/upsert` 行内补译；
  - 普通租户 / 超管观察态（`effectiveTenantId > 0`）：返回目标语种下「平台基线 + 本租户覆写 + 租户专属 `UI`」合并视图，明确标注 `source`（`PLATFORM` | `OVERRIDE` | `TENANT_ONLY`）、`baselineValue`、`platformValue`、`overrideValue`、`effectiveValue`、`missing`；
  - 租户写越界拦截：普通租户或观察态尝试修改/删除 `tenant_id = 0` 基线行一律抛 `125012`；“还原基线”直接物理删除该租户对应覆写行并在 `afterCommit` 刷新 L2 + 广播 Pub/Sub。

### 5.4 JSON 与 Excel 批量导入导出防线

1. **JSON 导入（`POST /admin/ext/i18n/messages/import/json`）**：
   - 同时兼容平铺 `{ "ui.login.title": "Sign In" }` 与嵌套 JSON（服务端递归展平）；
   - 硬限制：单次大小 `<= 2MB`、最大嵌套深度 `<= 10`、最大展平条数 `<= 5,000`（超限抛 `125014`）、键长 `<= 191`、值长 `<= 4,000`、值仅允许非空白 `String` 标量（拒绝数组/布尔/数值/null 等异常结构，违规抛 `125015`）；同步校验原型污染段与目标 `category` 前缀；
   - 冲突策略 `I18nImportConflictStrategy`：`OVERWRITE`（默认，覆写当前作用域已有键） / `SKIP`（跳过已有键仅补缺失）；
   - **整批原子校验**：任一条校验失败则零入库，返回 `I18nImportResultVO`（`totalCount`、`createdCount`、`updatedCount`、`skippedCount`、`failCount`、`errors[]` 含键路径与原因）；全量通过则在单事务落库并于 `afterCommit` 刷新 L2 + 广播一次 Pub/Sub。
2. **JSON 导出（`GET /admin/ext/i18n/messages/export/json`）**：支持 `format = FLAT | NESTED`（`NESTED` 仅适用 `UI` 或合规点分键安全展开）与 `scope = EFFECTIVE | OVERRIDE_ONLY`，设置 `Content-Disposition: attachment` 与 UTF-8 JSON 输出。
3. **Excel 导入导出（对齐 [`contracts.md`](../agents/contracts.md) §5，复用 `ateng-boot-excel`）**：
   - 导出支持 `mode = ALL`（导出当前筛选集）与 `mode = MISSING_TEMPLATE`（预填基准语种原文 + 留空目标语种译文列）；
   - 导入限 `<= 5MB` / `<= 5,000` 行，支持 `OVERWRITE` / `SKIP` 与整批原子校验；存在行级错误时零入库并经 `ExcelFeedbackUtil` 生成标红批注 `.xlsx` 暂存（短 TTL + 操作人与租户归属校验），返回 `ImportResultVO`（含 `feedbackToken`）供前端 `AtengExcelFeedback` 展示与下载。

---

## 6. 业务错误码明细（`125001 ~ 125016`）与全量 REST API 契约

### 6.1 `ExtI18nResultCode` 错误码明细（严格归属 `125000 ~ 125999`）

| 码值 | 枚举名 | 默认中文提示文案 |
| :---: | :--- | :--- |
| `125001` | `LANGUAGE_NOT_FOUND` | 目标语种不存在 |
| `125002` | `INVALID_LOCALE_CODE` | 语种标签格式不合法，须符合 BCP-47 规范（如 zh-CN、en-US） |
| `125003` | `LANGUAGE_ALREADY_EXISTS` | 语种标签已存在 |
| `125004` | `DEFAULT_LANGUAGE_PROTECTED` | 默认语种受保护，禁止停用或删除 |
| `125005` | `DISABLED_LANGUAGE_CANNOT_BE_DEFAULT` | 已停用语种不可设为默认语种 |
| `125006` | `LANGUAGE_IN_USE` | 该语种下仍存在词条记录，禁止删除（请先停用或清理词条） |
| `125007` | `PLATFORM_LANGUAGE_ONLY` | 仅平台默认租户（非观察态）可维护语种配置 |
| `125008` | `MESSAGE_NOT_FOUND` | 目标词条不存在 |
| `125009` | `INVALID_MESSAGE_KEY` | 词条键名格式不合法或包含禁止的原型污染段 |
| `125010` | `CATEGORY_PREFIX_MISMATCH` | 词条键名前缀与所属分类不匹配 |
| `125011` | `MESSAGE_ALREADY_EXISTS` | 当前语种与作用域下已存在相同词条键名 |
| `125012` | `PLATFORM_MESSAGE_PROTECTED` | 普通租户或跨租户观察态禁止修改或删除平台基线词条 |
| `125013` | `LANGUAGE_DISABLED` | 目标语种未启用，无法执行词条导入或发布 |
| `125014` | `IMPORT_LIMIT_EXCEEDED` | 导入文件大小、嵌套深度或条数超出安全上限 |
| `125015` | `INVALID_IMPORT_PAYLOAD` | 导入 JSON 或 Excel 格式非法、存在非文本值或校验未通过 |
| `125016` | `LAST_ENABLED_LANGUAGE_PROTECTED` | 系统至少须保留一个启用态语种 |

### 6.2 全量 REST API 端点矩阵（22 端点：2 公开 + 20 管理）

#### （1）公开运行态端点（`/public/ext/i18n/**`，`@Anonymous` + IP `@RateLimiter`）

| 方法 | 路径 | 权限 / 限流 | 核心说明 |
| :---: | :--- | :--- | :--- |
| `GET` | `/public/ext/i18n/languages` | `@Anonymous` · IP `120/60s` | 返回启用态语种列表（`localeCode`/`displayName`/`englishName`/`isDefault`/`sort`）及当前协商语种 |
| `GET` | `/public/ext/i18n/bundle` | `@Anonymous` · IP `120/60s` | 仅下发 `UI` 分类启用词条；支持 `lang` Query / `X-Locale` / `Accept-Language`、登录态租户合并、强 `ETag` / `If-None-Match` ➔ `304` 与 `private, no-cache` + `Vary` |

#### （2）管理台端点（`/admin/ext/i18n/**`，全部 `@SaCheckLogin` + `@SaCheckPermission`；写操作强制 `@OperateLog`）

| 方法 | 路径 | 权限码 | 核心说明 |
| :---: | :--- | :--- | :--- |
| `GET` | `/admin/ext/i18n/languages` | `ext:i18n:lang-list` | 查询全部语种列表（含启停状态与默认标记） |
| `GET` | `/admin/ext/i18n/languages/{id}` | `ext:i18n:lang-list` | 查询语种详情 |
| `POST` | `/admin/ext/i18n/languages` | `ext:i18n:lang-manage` | 新增语种（校验平台非观察态 + BCP-47） |
| `PUT` | `/admin/ext/i18n/languages/{id}` | `ext:i18n:lang-manage` | 修改语种名称/排序/备注（`localeCode` 创建后不可改） |
| `PUT` | `/admin/ext/i18n/languages/{id}/status` | `ext:i18n:lang-manage` | 启停语种（保护默认与最后启用语种） |
| `PUT` | `/admin/ext/i18n/languages/{id}/default` | `ext:i18n:lang-manage` | 切换默认语种（仅启用态可设） |
| `DELETE` | `/admin/ext/i18n/languages/{id}` | `ext:i18n:lang-manage` | 物理删除无词条引用的非默认语种 |
| `GET` | `/admin/ext/i18n/messages/page` | `ext:i18n:message-list` | 双视角合并分页（`targetLocale`/`baseLocale`/`category`/`keyword`/`source`/`missingOnly`/`status`） |
| `GET` | `/admin/ext/i18n/messages/missing-summary` | `ext:i18n:message-list` | 按目标语种与分类统计缺失译文数量（驱动 Tab 徽标） |
| `GET` | `/admin/ext/i18n/messages/{id}` | `ext:i18n:message-list` | 查询单条词条详情 |
| `POST` | `/admin/ext/i18n/messages` | `ext:i18n:message-create` | 新增词条（平台基线或租户专属/覆写） |
| `PUT` | `/admin/ext/i18n/messages/{id}` | `ext:i18n:message-update` | 修改当前作用域词条（拦截越权改平台基线） |
| `PUT` | `/admin/ext/i18n/messages/upsert` | `ext:i18n:message-create` | 缺失行内补译 / 一键租户覆写幂等 Upsert（含 `afterCommit` 广播） |
| `DELETE` | `/admin/ext/i18n/messages/{ids}` | `ext:i18n:message-delete` | 批量物理删除当前作用域词条（租户视角下即为“一键还原基线”） |
| `POST` | `/admin/ext/i18n/messages/import/json` | `ext:i18n:message-import` | 原子校验 JSON 导入（平铺/嵌套，`OVERWRITE`/`SKIP`） |
| `GET` | `/admin/ext/i18n/messages/export/json` | `ext:i18n:message-export` | 导出 JSON 语言包（`FLAT`/`NESTED`，`EFFECTIVE`/`OVERRIDE_ONLY`） |
| `POST` | `/admin/ext/i18n/messages/import/excel` | `ext:i18n:message-import` | Fesod 整批原子校验 Excel 导入（失败返回 `feedbackToken`） |
| `GET` | `/admin/ext/i18n/messages/export/excel` | `ext:i18n:message-export` | 流式导出 Excel（`ALL` / `MISSING_TEMPLATE`） |
| `GET` | `/admin/ext/i18n/messages/import/feedback/{token}` | `ext:i18n:message-import` | 下载标红批注纠错工作簿（强校操作人与租户归属） |
| `POST` | `/admin/ext/i18n/cache/refresh` | `ext:i18n:cache-refresh` | 手动重载预热 L2 并广播集群失效（支持指定语种或全量） |

---

## 7. Cloud 网关、Nacos、Compose 与 `extensions-manifest.mjs` 裁剪契约

### 7.1 Cloud 双网关路由与三处同源配置

同步维护 `ateng-solid-cloud-gateway/src/main/resources/application.yml`、`deploy/nacos/ateng-solid-cloud-gateway.yaml` 与 `deploy/nacos/gateway-routes.json`（均以 `# === EXT:I18N_CFG:START/END ===` 围栏包裹）：

```yaml
# === EXT:I18N_CFG:START ===
- id: solid-ext-i18n-public
  uri: lb://ateng-solid-cloud-system
  order: -10
  predicates:
    - Path=/public/ext/i18n/**
  metadata:
    response-timeout: 15000
- id: solid-ext-i18n
  uri: lb://ateng-solid-cloud-system
  order: 0
  predicates:
    - Path=/admin/ext/i18n/**
  metadata:
    response-timeout: 30000
# === EXT:I18N_CFG:END ===
```

- **`ateng.cloud.gateway.security.exclude-paths`** 追加 `/public/ext/i18n/**`（**严禁放入 `anonymous-only-paths`**，确保已登录携带 `satoken-admin` 时仍可识别租户合并覆写包）；
- **`ateng.cloud.gateway.crypto.exclude-paths`** 与 **`ateng.cloud.gateway.sign.exclude-paths`** 同步追加 `/public/ext/i18n/**`（配合 `C23` 护航 `ETag`/`304`）；
- 宿主 POM 围栏 `I18N_DEP`：
  - `ateng-solid-bootstrap/pom.xml`：`ateng-solid-ext-i18n-runtime` + `ateng-solid-ext-i18n`；
  - `ateng-solid-cloud/ateng-solid-cloud-auth/pom.xml`：仅 **`ateng-solid-ext-i18n-runtime`**；
  - `ateng-solid-cloud/ateng-solid-cloud-system/pom.xml`：`ateng-solid-ext-i18n-runtime` + `ateng-solid-ext-i18n`。

### 7.2 Compose 编排围栏（`deploy/compose/`）

在 `.env.example` 与 `compose*.yaml` 新增 `EXT:I18N_COMPOSE` 围栏：

```dotenv
# === EXT:I18N_COMPOSE:START ===
SOLID_EXT_I18N_ENABLED=false
# === EXT:I18N_COMPOSE:END ===
```

同步透传 `SOLID_EXT_I18N_ENABLED` 至单体壳、`cloud-auth` 与 `cloud-system` 服务环境变量（无需额外外部重型容器）。

### 7.3 `scripts/customize/extensions-manifest.mjs` 声明式裁剪条目（`id: 'i18n'`）

- `id`: `'i18n'`，`requiresExtensions`: `[]`，`requiresServer`: `true`；
- `runtimeToggleConfigKeys`: `['ateng.solid.ext.i18n.enabled']`，`runtimeToggleEnvVars`: `['SOLID_EXT_I18N_ENABLED']`；
- `server`:
  - `mavenModules`: `['ateng-solid-ext-i18n-runtime', 'ateng-solid-ext-i18n']`
  - `hostDependencies`: 3 个宿主 POM 对应 `I18N_DEP`（含专属底座 `ateng-boot-i18n` 撤除）
  - `anchorsExclusionMarkerIds`: `['I18N_DEP', 'I18N_CFG']`
  - `anchorsExclusionPatterns`: `[/ateng\.boot\.i18n\./g, /ateng-boot-i18n/g]`
  - `gatewayRouteIds`: `['solid-ext-i18n-public', 'solid-ext-i18n']`
  - `gatewayExcludePaths`: `['/public/ext/i18n/**']`
  - `yamlMarkerBlocks`: 网关/Nacos/单体/认证/系统五处 `I18N_CFG` 围栏
- `adminWeb.moduleDirs`: `['src/modules/ext-i18n']`；
- `adminWebVben.moduleDirs`: `['apps/web-solid/src/modules/ext-i18n']`；
- `compose.markerIds`: `['I18N_COMPOSE']`。
- 内核 `'login-header-right'` 壳位与自研 `src/utils/locale.ts` 薄桥保留在内核中，完整物理裁剪 `ext-i18n` 后零报错、零渲染、零网络请求。

---

## 8. 双轨 1:1 管理端交互规格 (`admin-web` & `admin-web-vben`)

### 8.1 第 7 核心壳位 `'login-header-right'` 与插槽门禁

- 双轨 `SOLID_SLOT_TARGETS` 同步增补 `'login-header-right'`（由 6 处扩为 7 处）；
- `useExtensionSlots` 将 `'login-header-right'` 归为 `'login'` 模式（读取 `authStore.loginExtensions`）；仅当 `hasLoginExtension('i18n')` 为真时才渲染切换器并请求 `/public/ext/i18n/languages` & `/bundle`（`ext=off` 时零网络请求、零占位 DOM）；
- **登录页挂载点**：
  - 自研端：`src/views/login/index.vue` 右上角顶栏 `<ThemeToggle />` 旁；
  - VBen 端：`apps/web-solid/src/layouts/auth.vue` 通过 `<AuthPageLayout #toolbar>` 渲染原生色板/布局/主题按钮与 `<SolidSlotOutlet target="login-header-right" />`（**零修改 VBen `packages/*`**，保持 `widget.languageToggle = false`）；
- **登录后主顶栏**：双轨均复用 `'header-right'`（`order: 20`，位于 `ext-notice: 10` 与 `ext-task-center: 15` 之后）。

### 8.2 原地无刷新热切换编排（双轨 1:1 对称）

严禁 `location.reload()` 整页刷新；切换语种时严格按以下 5 步原地编排：
1. 更新本地持久化语种偏好与当前响应式 `locale`；
2. 携带 `If-None-Match` 请求 `GET /public/ext/i18n/bundle?lang=<target>`（命中 `304` 直接复用本地缓存快照）；
3. 同步更新 UI 组件库 Locale（Element Plus / `antdv-next` + `dayjs` + `vxe-table`）；
4. 清空并触发当前已挂载字典/枚举缓存重拉；
5. 已登录态原地重建动态路由（自研 `permissionStore.buildRoutes(router)` / VBen `refreshAccessAndRoutes(router)`），刷新侧栏菜单与页签标题，保留当前路由不重载页面。

当触发 **登录成功、注销登出、平台超管切换工作租户（`X-Tenant-Id`）** 时，同步按新身份/租户重拉 `/public/ext/i18n/bundle`（利用新 `ETag` 自动更新租户覆写词条）。

### 8.3 自研端（`admin-web`）零 `vue-i18n` 薄桥与 `U38`/`U39` 接入

- **核心薄桥 `src/utils/locale.ts`**（不静态导入 `ext-i18n`，保证物理裁剪安全）：
  - 维护响应式 `currentLocale`（默认 `'zh-CN'`，持久化于独立命名空间键），提供 `setSolidLocale`、`registerDynamicMessages`、`useSolidI18n()`（返回 `{ locale, t(key, fallback?, params?) }`）；
  - 串联 `src/main.ts`、`src/App.vue` `<el-config-provider :locale="currentElementLocale">`、`src/utils/http.ts` `adminHttpClient({ getLocale: () => currentLocale.value })`（`U38`）、`createAtengVue({ locale: currentLocale, onLocaleChange })`（`U38`）及 `provideAtengLocale(currentAtengLocale)`（`U39` 实测导出符号为 `zhCN`、`enUS`、`provideAtengLocale`、`ATENG_LOCALE_KEY`，无 `AtengLocaleContext`）。
- **第三语种组件库平滑降级**：Element Plus 内置按需懒加载映射 `zh-CN` / `en-US` / `zh-TW` / `ja-JP` / `ko-KR`，未命中按语族回退 `en`；`@atengk/element-plus` 按 `zh* ➔ zhCN`、其余 `➔ enUS` 映射。
- **`src/modules/ext-i18n/`**：复用 `@atengk/core` `CacheStorage` 按 `${tenantId}:${locale}` 持久化 ETag 与词条快照。

### 8.4 VBen 端（`admin-web-vben`）动态覆写钩子与字典通知修复

- **规避 `setLocaleMessage` 全量覆盖暗坑**：在 `apps/web-solid/src/locales/extension-locales.ts` 为 `createAppMessageLoader` 增加可选动态远端覆写钩子（`registerDynamicMessageOverlay(loader)`）：切语加载时先获取远端 `UI` 动态词条（原型污染安全过滤 + 点分键展开，冲突时**优先覆盖本地静态 JSON**）再交由 `@vben/locales` `setLocaleMessage` 写入；管理台保存词条后立即调用 `i18n.global.mergeLocaleMessage` 热更新当前语种。
- **动态语种列表同步**：调用 `@vben/constants` `setSupportLanguages(...)` 动态同步启用语种清单；第三语种适配器按 `zh* ➔ zh-CN`、其余 `➔ en-US` 回退，确保热增第三语种不崩溃。
- **全局字典/枚举失效联动补齐**：修复 `apps/web-solid/src/utils/dict.ts` 中 `clearDictCache()` 无参全量清空未遍历通知 `dictInvalidationListeners` 的缺口，并为 `use-dict.ts` 的 `useEnum` 开启缓存失效订阅，确保原地切语后已打开页面的字典标签与枚举下拉立即重新拉取新语种文案。

### 8.5 `64000 多语言管理` 双 Tab 信息架构与双轨对称 `data-testid`

严格遵守 `Dual-Card` 与 `Viewport-Filled` 规范：
1. **Tab 1 — 语种管理**：平台默认租户非观察态展示新增/编辑/启停/设默认/删除操作（`ext:i18n:lang-manage`）；普通租户与观察态只读展示启用语种与提示条。
2. **Tab 2 — 词条管理**：顶部支持目标语种、基准对照语种、分类（`UI`/`ERROR`/`MENU`/`DICT`/`ENUM`）、来源（`PLATFORM`/`OVERRIDE`/`TENANT_ONLY`）、关键词与「仅看缺失」开关（含缺失计数徽标）；表格支持行内补译保存、租户一键覆写与「还原基线」、JSON/Excel 导入导出、缺失模板导出及「刷新缓存」；Excel 校验失败直接弹出 `AtengExcelFeedback`（VBen 对等错误明细弹窗）。

双轨对称 `data-testid` 清单：
- 切换器：`i18n-locale-switcher`、`i18n-locale-option-<localeCode>`
- 主页面与 Tab：`i18n-page`、`i18n-tab-languages`、`i18n-tab-messages`
- 语种操作：`i18n-lang-create-btn`、`i18n-lang-status-switch-<localeCode>`、`i18n-lang-default-btn-<localeCode>`、`i18n-lang-delete-btn-<localeCode>`
- 词条筛选与操作：`i18n-target-locale-select`、`i18n-base-locale-select`、`i18n-missing-only-switch`、`i18n-msg-create-btn`、`i18n-inline-save-<key>`、`i18n-override-btn-<key>`、`i18n-restore-baseline-btn-<key>`、`i18n-import-json-btn`、`i18n-export-json-btn`、`i18n-import-excel-btn`、`i18n-export-excel-btn`、`i18n-export-missing-btn`、`i18n-cache-refresh-btn`

---

## 9. 离线零外网 E2E 验收矩阵、裁剪回归与 `T0 ~ T6` 实施工单

### 9.1 离线双态双端黑盒 `e2e/` 验收矩阵（零外网 / 零外部密钥需求）

| 验证配置档 | 核心验收场景与断言 |
| :--- | :--- |
| **`ext=off`（纯内核零回归）** | `64000 多语言管理` 菜单隐身；`GET /admin/auth/login-config` `loginExtensions` 不含 `"i18n"`；登录页与顶栏无 `i18n-locale-switcher` 且零请求 `/public/ext/i18n/**`；`/admin/ext/i18n/**` 与 `/public/ext/i18n/**` 不可达；核心认证、字典、枚举、组织 RBAC 全绿。 |
| **`ext=on`（单体 + Cloud 三壳 × 双轨前端）** | ① 登录页 `'login-header-right'` 切 `en-US` 错密触发 `cloud-auth` 零 DB 英文报错（且带自定义动态文案的 `BusinessException` 不被误覆盖）；② 登录后 `C22` Dubbo 透传 `Locale` 返回英文菜单；③ `/admin/system/dict/data/type/sys_user_gender` 读侧返回英文且切回 `zh-CN` 证 `DictDataCache` 零污染；④ 修改 `enum.CommonStatusEnum.NORMAL` 译文并 `afterCommit` 广播后枚举接口实时生效；⑤ 平台新增 `ja-JP` 语种切语组件库平滑降级不崩、缺失筛查 + 行内补译；⑥ 普通租户覆写 `UI` 词条、切超管观察态即时可见、一键还原基线并重复覆写/再还原验证零唯一键冲突；⑦ 匿名调用 `/public/ext/i18n/bundle` 不含 `ERROR`/`MENU`/`DICT`/`ENUM` 且忽略伪造 `X-Tenant-Id`、`If-None-Match` 命中返回 `304`（含网关 `C23` 验真）；⑧ JSON 原型污染/超深/非文本拦截与 Excel 失败 `feedbackToken` 原子回滚；⑨ `cloud-auth` 先启动时确认只读 L2 零写 `__ATENG_I18N_EMPTY__` 哨兵；⑩ `prod` Cloud 态缺 Redis/关闭集群广播触发 Fail-Fast；⑪ 双轨原地切语不整页 reload、VBen 切语不覆写动态词条。 |
| **`customize.sh --mode full` 物理裁剪回归** | 单独裁掉 `i18n`：验证 `ext-i18n-runtime` 与 `ext-i18n` 双模块、3 宿主 POM、`ateng-boot-i18n`、网关双路由与 `exclude-paths`/`crypto`/`sign` 排除路径、双端 `modules/ext-i18n` 及 `EXT:I18N_COMPOSE` 全净除；保留的 `'login-header-right'` 壳位与 `src/utils/locale.ts` 零报错零占位，全端构建与 ArchUnit 守卫全绿。 |

### 9.2 有序实施工单拆解（Tickets `T0 ~ T6`）

| 顺位 | 工单 | 核心交付物与验收锚点 |
| :---: | :---: | :--- |
| **`T0`** | **共享内核与读侧接缝** | `ateng-solid-common/spi/i18n` + `Noop` 自动装配；`RemotePermissionServiceImpl` 与 `SysDictQueryService` 读侧拷贝翻译（零污染 `DictDataCache`）；`ArchitectureGuardTest` 与 `ResultCodeSegmentTest` 守卫基线。 |
| **`T1`** | **无库运行时切片 (`ext-i18n-runtime`)** | `SolidExtI18nProperties`、`ExtI18nEnvironmentPostProcessor`、`SolidI18nExtensionDescriptor`、`TenantAwareI18nScopeResolver`、`DynamicSolidI18nTranslator`、`ReadOnlyRedisI18nL2CacheStore`、`ExtI18nProdFailFastGuard` 及 `bootstrap`/`cloud-auth`/`cloud-system` 挂载 + `CloudAuthArchitectureGuardTest` 通过。 |
| **`T2`** | **主扩展模块 (`ext-i18n`)** | 双库 Flyway `240`（2 表 + `64000~64009` + Day-1 基线种子）、`DbI18nMessageLoader`、`ExtI18nWarmupRunner`、语种/词条/合并视图/缺失补译/JSON & Excel 导入导出与 22 个 REST 端点 + 单测与 H2 双模集成测试。 |
| **`T3`** | **网关、Compose 与裁剪清册** | 网关三处双路由及 `exclude-paths`/`crypto`/`sign` 排除；`EXT:I18N_COMPOSE`；`scripts/customize/extensions-manifest.mjs` `id: 'i18n'` 注册并同步工具脚本。 |
| **`T4`** | **自研端 (`admin-web`)** | 第 7 壳位 `'login-header-right'`、核心薄桥 `src/utils/locale.ts` + `U38`/`U39` 接入、`src/modules/ext-i18n/` 双 Tab 与切换器 + 组件/Store 单测。 |
| **`T5`** | **VBen 端 (`admin-web-vben`)** | `#toolbar` 第 7 壳位、`createAppMessageLoader` 远端动态覆写钩子、`clearDictCache()` 全量通知 + `useEnum` 订阅、`apps/web-solid/src/modules/ext-i18n/` 双 Tab 与切换器 + 单测。 |
| **`T6`** | **离线 E2E、裁剪回归与文档收口** | 根仓 `e2e/` `ext=off`、`ext=on`（单体 + Cloud × 双轨）验收与 `customize.sh --mode full` 裁剪回归；沉淀模块 `README.md`、`CONTEXT-MAP.md` 与 `llms.txt`。 |

---

## 10. 领域词汇表定稿锚点

同步沉淀至对应领域文档：
- **`ateng-solid-server/ateng-solid-common/CONTEXT.md`**：`动态翻译口 (SolidI18nTranslator)`、`平台基线与租户覆写词条 (Platform Baseline vs Tenant Override)`、`只读 L2 消费壳 (Read-Only L2 Consumer Shell)`、`读侧无污染翻译 (Read-Side Cache-Safe Translation)`；
- **`ateng-solid-admin-web/CONTEXT.md`**：将 `扩展插槽注册表 (Extension Slot Registry)` 由 6 处核心壳位增量修订为 7 处（补齐 `'login-header-right'`）。
