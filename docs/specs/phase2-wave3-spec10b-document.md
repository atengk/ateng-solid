# 第二阶段 Wave 3 详细实施规格 — Spec 10B：文档模板套打与 PDF 治理 (`ext-document`)

> **文档状态**：`已定稿 · B78~B81/B67 (ateng-boot 1.2.2-SNAPSHOT)、C24 (ateng-cloud 1.1.2-SNAPSHOT) 与 U40~U41 (ateng-ui local yalc) 已在三底座 dev 闭环刷新就绪，可按 T1 ~ T6 依次推进实现（合入 main 前仍须锁回底座正式版）`（依据 [`AGENTS.md`](../../AGENTS.md) 重型任务门禁）。
>
> **上游蓝图与决策真源**：[Wave 3 (P2) 总蓝图](./phase2-wave3-p2-extensions-blueprint.md) · [P2-2 文档模板套打与 PDF 治理三底座调研](./_research/phase2-wave3-p2-document-foundations.md) · [`ADR-0005`（可插拔扩展模型）](../adr/0005-kernel-plus-pluggable-extensions.md) · [`ADR-0008`（脚手架脱壳与引用计数裁剪）](../adr/0008-scaffold-customization-and-agent-handoff.md) · [`ADR-0010`（双轨管理端架构）](../adr/0010-dual-admin-web-vben-architecture.md) · [`ADR-0025`（文档模板套打与 PDF 治理架构决策）](../../ateng-solid-server/docs/adr/0025-ext-document-template-and-pdf-governance-architecture.md) · [`contracts.md`](../agents/contracts.md) · [`foundation-enhancements-checklist.md`](./foundation-enhancements-checklist.md)
>
> **关联路线图与上游底座单**：Spec 主工单 [`atengk/ateng-solid#289`](https://github.com/atengk/ateng-solid/issues/289) · 总路线图 [`atengk/ateng-solid#190`](https://github.com/atengk/ateng-solid/issues/190) · 调研单 [`#272`](https://github.com/atengk/ateng-solid/issues/272) · Wave 3 P2 收口单 [`#279`](https://github.com/atengk/ateng-solid/issues/279) · 后端底座 [`B67` (`atengk/ateng-boot#1238`)](https://github.com/atengk/ateng-boot/issues/1238)、[`B78` (`#1262`)](https://github.com/atengk/ateng-boot/issues/1262)、[`B79` (`#1263`)](https://github.com/atengk/ateng-boot/issues/1263)、[`B80` (`#1264`)](https://github.com/atengk/ateng-boot/issues/1264)、[`B81` (`#1265`)](https://github.com/atengk/ateng-boot/issues/1265) · 网关底座 [`C24` (`atengk/ateng-cloud#225`)](https://github.com/atengk/ateng-cloud/issues/225) · 前端底座 [`U40` (`atengk/ateng-ui#411`)](https://github.com/atengk/ateng-ui/issues/411)、[`U41` (`#412`)](https://github.com/atengk/ateng-ui/issues/412)

---

## 1. 范围收敛、模块边界与明确非目标

### 1.1 本期交付范围（Spec 10B）

1. **共享内核纯 Java 文档 SPI 与宿主机安全围栏（`ateng-solid-common` + 三壳宿主）**：
   - 在 `ateng-solid-common` 新增 `io.github.atengk.solid.common.spi.document` 包与 `DocumentCommonAutoConfiguration`（零 `ateng-boot-document`、`jakarta.servlet`、ORM 或 Dubbo 依赖；所有枚举严禁实现 `IBaseEnum`），暴露 `SolidDocumentService`（`isEnabled()`、`isPdfConvertAvailable()`、`renderTemplate(...)`、`governPdf(...)`、`convertDocxToPdf(...)`）、不可变值对象与默认 `NoopSolidDocumentService`；
   - 在三壳（`bootstrap`、`cloud-system` 与 Nacos `ateng-solid-cloud-system.yaml`）`ateng.boot.web.operate-log.default-exclude-params` 追加 7 个 PDF 口令字段；在 `ArchitectureGuardTest` 与 `ResultCodeSegmentTest` 纳入 `ateng-solid-ext-document` 隔离、错码段及禁用 `SpringEL` 守卫。
2. **官方可插拔扩展 `ateng-solid-ext-document`（单模块 · 双态同源）**：
   - 同源装配至 `ateng-solid-bootstrap` 与 **`ateng-solid-cloud-system`**（不拆分 `-api` 切片，不挂载 `cloud-auth`，严守 `requiresExtensions: []`）；
   - 新增 `ExtDocumentEnvironmentPostProcessor` 通过纯字符串键读取 `ateng.solid.ext.document.enabled` 与 `ateng.solid.ext.ai.enabled` 实现 `ateng.boot.document.enabled` 幂等布尔 OR 推导，并**永久锁死 `ateng.boot.document.word.spring-el-enabled = false`**；`SolidExtensionDescriptor` 声明 `id = "document"`、`exposeBeforeLogin = false`、`isTenantPackageGated() = true`；
   - 独立双库 Flyway（`ExtensionFlywayConventions`：`ext_document`，历史表 `flyway_schema_history_ext_document`，顺位 `order = 230`）独占 **3 表**：`ext_doc_template`、`ext_doc_seal`、`ext_doc_record`（无软删、只读不可篡改）；在 `2000 基础配置` 下幂等写入确定性菜单与权限种子 **`63000 ~ 63012`**（`platform_only = 0`）；独占业务错误码段 **`124000 ~ 124999`**（实际使用 `124001 ~ 124022`）；
   - 落地安全模板套打（`WORD_DOCX` 逆向 Schema + 非预设动态策略绑定 + `sealId` 防 SSRF + `PDF_FORM` 展平 + 覆写递增 `templateRevision` + 平台共享只读消费与克隆）、视觉印章库（`TENANT_PUBLIC`/`PERSONAL` 双域隔离 + 个人印章绝对隐私 + `UserDeletedEvent` 自动清理）、固定安全治理管道 + 独立 `DECRYPT` 高危权限、大 PDF（`<= 20MB`）三模上传一步消费与已有记录二次治理、同步（`<= 20` 份）/可选异步 `ext_doc_batch_render`（`<= 200` 份禁传口令）批量套打、外置可选 Gotenberg 一步转 PDF 管线、6 分层对象键前缀与 `03:55` 三档正交归档清理（含 `B67` 兜底）、零凭据同源预览流（含单页栅格定位图）及 `prod` 3 项 Fail-Fast 守卫。
3. **Cloud 单路由、Compose 可选 Gotenberg 与共享底座引用计数提前落位**：
   - `ateng-solid-cloud-gateway` 与 Nacos 模板声明单条鉴权路由 `solid-ext-document`（`Path=/admin/ext/document/**`，`order: 0`，`metadata.response-timeout: 60000`，零匿名白名单），吃透 `[C24]` 对 `image/png` 等栅格预览图的零加密穿透能力；
   - `deploy/compose/.env.example` 与 `compose*.yaml` 新增 `EXT:DOCUMENT_COMPOSE`（可选 `profiles: ["document-convert"]` 挂载关闭 Chromium 路由的 `gotenberg/gotenberg:8`）；
   - 在 `scripts/customize/extensions-manifest.mjs` 提前新增后端共享资产 **`document`（`owners: ['ai', 'document']`）** 托管 `ateng-boot-document`，并注册 `id: 'document'` 扩展声明及 `e2e/src/mocks/gotenberg-mock-server.ts` 资产。
4. **分层双轨管理端交付（`63000 文档中心` 4 Tab）与离线 E2E**：
   - `admin-web` 与 `admin-web-vben` 对等交付 4 Tab 文档中心（模板管理 / 视觉印章库 / PDF 治理工作台 / 生成与治理台账）及双端对称 `data-testid`；自研端按需异步拆包接入 `@atengk/file-viewer-vue` + 轻量 `@atengk/print-vue`（构建期自动同步 `public/file-viewer/` + Nginx `try_files $uri =404`），VBen 端坚持零 `@atengk/*` 以 `Blob -> createObjectURL -> <iframe>` 原生预览打印；
   - 根仓 `e2e/` 落地离线 Mock Gotenberg 双态双端验收与全量/共享资产裁剪回归。

### 1.2 明确非目标（Out of Scope）

1. **严禁提供法定 CA / PKCS#7 数字签名及第三方电子签对接**：本期仅承载视觉印章（`DocVisualSeal`）辅助排版与盖章，绝不伪造法定数字签名或接入 e 签宝 / 法大大等第三方电签平台；印章管理台与绑定提示必须显式声明「仅作视觉盖章，不具备《电子签名法》规定的可靠电子签名法律效力」。
2. **严禁在 JVM 或服务容器镜像中捆绑无头 LibreOffice**：Word 转 PDF 仅通过外置可选 Gotenberg（默认 `gotenberg.enabled = false`）承载；未启用时纯 PDF 治理与 `.docx` 套打必须 100% 独立可用。
3. **永久禁止开启 `SpringEL` 与任意 URL 印章拉取**：后台上传与渲染 `.docx` 模板强制永久锁死 `spring-el-enabled = false` 阻断 RCE；模板内 `IMAGE`/`FLOATING_SEAL` 与治理盖章动作仅允许传入受鉴权校验归属的 `sealId`，严禁入参传入外部 HTTP 图片 URL（阻断 SSRF）。
4. **首期不做多文件 PDF 合并（`merge`）与拆分（`split`）**：治理工作台聚焦展平、涂黑、盖章、水印、加密与独立去密 6 项高频企业能力，规避首期多文件排序与页面范围拆分交互复杂度。
5. **严禁视觉印章跨租户 `platform_shared` 与管理员窥探他人个人印章**：`ext_doc_seal` 不设平台共享机制；`PERSONAL` 印章严格限定本人上传、本人查看原图、本人删除与本人调用，禁止租户管理员与平台超管观察态窥视或代用他人个人印章。
6. **严禁强耦合其他扩展、改内核 DDL 或修改三底座源码**：严禁依赖 `ext-file`、`ext-task-center`、`ext-job-local`、`ext-audit-diff`（`requiresExtensions: []`，异步批量仅通过 `common/spi/task` 软桥接）；严禁修改任何 `sys_*` 内核表 DDL；严禁修改外部 `ateng-boot`/`ateng-cloud`/`ateng-ui` 三底座源码；VBen 端严禁引入任何 `@atengk/*` 依赖。

---

## 2. 共享内核与安全守卫最小增量深接缝

### 2.1 `ateng-solid-common` 纯 Java `spi/document` 契约与 `Noop` 自动装配

在 `ateng-solid-common` 的 `io.github.atengk.solid.common.spi.document` 包下新增以下纯 Java 契约（仅依赖 JDK 与标准验证/序列化类型，**严禁引用 `ateng-boot-document`、`jakarta.servlet`、ORM 或 Dubbo 类型**；全部模型实现 `Serializable`；**全部枚举严禁实现 `IBaseEnum`** 防止停用/裁剪污染内核 `/admin/system/enums`）：

1. **正交文档领域枚举**：
   ```java
   package io.github.atengk.solid.common.spi.document;

   /**
    * 文档模板源格式类型（非 IBaseEnum）。
    */
   public enum DocumentTemplateType {
       WORD_DOCX,
       PDF_FORM
   }

   /**
    * 文档处理与治理操作台账分类。
    */
   public enum DocumentOperationType {
       TEMPLATE_RENDER,
       TEMPLATE_TRIAL,
       BATCH_RENDER,
       DOCX_TO_PDF,
       PDF_GOVERN,
       PDF_DECRYPT
   }

   /**
    * 生成产物保留策略（与审计台账正交）。
    */
   public enum DocumentRetentionPolicy {
       TRIAL_TEMP,
       STANDARD,
       PERMANENT
   }

   /**
    * 模板套打输出格式。
    */
   public enum DocumentOutputFormat {
       ORIGINAL,
       PDF
   }

   /**
    * PDF 水印叠加层级。
    */
   public enum DocumentWatermarkLayer {
       OVERLAY,
       UNDERLAY
   }

   /**
    * 视觉印章定位模式。
    */
   public enum DocumentSealPositionMode {
       COORDINATE,
       KEYWORD,
       CROSS_PAGE
   }

   /**
    * 关键字盖章命中模式。
    */
   public enum DocumentSealMatchMode {
       FIRST,
       LAST,
       ALL
   }
   ```

2. **命令、治理选项与结果契约（不可变 `record`）**：
   ```java
   package io.github.atengk.solid.common.spi.document;

   import java.io.Serial;
   import java.io.Serializable;
   import java.util.List;
   import java.util.Map;

   public record DocumentWatermarkSpec(
           String text,
           Long imageSealId,
           DocumentWatermarkLayer layer,
           Float opacity,
           Float rotation,
           Float fontSize,
           String colorHex,
           List<Integer> targetPages,
           List<Integer> skipPages
   ) implements Serializable {
       @Serial
       private static final long serialVersionUID = 1L;
   }

   public record DocumentSealSpec(
           Long sealId,
           DocumentSealPositionMode positionMode,
           Integer pageNo,
           Float x,
           Float y,
           Float widthPt,
           Float heightPt,
           String keyword,
           Boolean ignoreCase,
           DocumentSealMatchMode matchMode,
           Float offsetX,
           Float offsetY,
           List<Integer> targetPages
   ) implements Serializable {
       @Serial
       private static final long serialVersionUID = 1L;
   }

   public record DocumentRedactAreaSpec(
           Integer pageNo,
           Float x,
           Float y,
           Float width,
           Float height
   ) implements Serializable {
       @Serial
       private static final long serialVersionUID = 1L;
   }

   public record DocumentRedactSpec(
           List<String> keywords,
           Boolean ignoreCase,
           List<DocumentRedactAreaSpec> areas,
           Boolean stripMetadata
   ) implements Serializable {
       @Serial
       private static final long serialVersionUID = 1L;
   }

   /**
    * PDF 口令与权限控制（覆写 toString 严禁输出任何口令明文）。
    */
   public record DocumentSecuritySpec(
           String ownerPassword,
           String userPassword,
           Boolean allowPrint,
           Boolean allowCopy,
           Boolean allowModify
   ) implements Serializable {
       @Serial
       private static final long serialVersionUID = 1L;

       @Override
       public String toString() {
           return "DocumentSecuritySpec[hasOwnerPassword=" + (ownerPassword != null && !ownerPassword.isBlank())
                   + ", hasUserPassword=" + (userPassword != null && !userPassword.isBlank())
                   + ", allowPrint=" + allowPrint
                   + ", allowCopy=" + allowCopy
                   + ", allowModify=" + allowModify + "]";
       }
   }

   /**
    * PDF 治理组合管线参数（服务端按固定安全顺序依次执行，覆写 toString 剥离口令）。
    */
   public record DocumentGovernanceSpec(
           String sourcePassword,
           Boolean flattenForms,
           DocumentRedactSpec redact,
           List<DocumentSealSpec> seals,
           DocumentWatermarkSpec watermark,
           DocumentSecuritySpec security
   ) implements Serializable {
       @Serial
       private static final long serialVersionUID = 1L;

       @Override
       public String toString() {
           return "DocumentGovernanceSpec[hasSourcePassword=" + (sourcePassword != null && !sourcePassword.isBlank())
                   + ", flattenForms=" + flattenForms
                   + ", hasRedact=" + (redact != null)
                   + ", sealCount=" + (seals != null ? seals.size() : 0)
                   + ", hasWatermark=" + (watermark != null)
                   + ", security=" + security + "]";
       }
   }

   public record DocumentRenderCommand(
           Long tenantId,
           Long operatorUserId,
           String operatorUsername,
           String templateCode,
           Map<String, Object> variables,
           Map<String, Long> sealBindings,
           DocumentOutputFormat outputFormat,
           DocumentGovernanceSpec governance,
           DocumentRetentionPolicy retentionPolicy,
           Boolean persistRecord,
           Boolean returnBytes,
           String bizType,
           String bizNo
   ) implements Serializable {
       @Serial
       private static final long serialVersionUID = 1L;
   }

   public record DocumentGovernCommand(
           Long tenantId,
           Long operatorUserId,
           String operatorUsername,
           byte[] sourcePdfBytes,
           String sourceFilename,
           DocumentGovernanceSpec governance,
           DocumentRetentionPolicy retentionPolicy,
           Boolean persistRecord,
           Boolean returnBytes,
           String bizType,
           String bizNo
   ) implements Serializable {
       @Serial
       private static final long serialVersionUID = 1L;

       @Override
       public String toString() {
           return "DocumentGovernCommand[tenantId=" + tenantId
                   + ", operatorUserId=" + operatorUserId
                   + ", sourceFilename=" + sourceFilename
                   + ", sourceSize=" + (sourcePdfBytes != null ? sourcePdfBytes.length : 0)
                   + ", retentionPolicy=" + retentionPolicy
                   + ", persistRecord=" + persistRecord
                   + ", returnBytes=" + returnBytes
                   + ", bizType=" + bizType
                   + ", bizNo=" + bizNo + "]";
       }
   }

   public record DocumentConvertCommand(
           Long tenantId,
           Long operatorUserId,
           String operatorUsername,
           byte[] sourceDocxBytes,
           String sourceFilename,
           DocumentGovernanceSpec governance,
           DocumentRetentionPolicy retentionPolicy,
           Boolean persistRecord,
           Boolean returnBytes,
           String bizType,
           String bizNo
   ) implements Serializable {
       @Serial
       private static final long serialVersionUID = 1L;
   }

   public record DocumentOperationResult(
           boolean available,
           Long recordId,
           String recordNo,
           String objectKey,
           String filename,
           String contentType,
           long fileSize,
           String sha256,
           int pageCount,
           DocumentRetentionPolicy retentionPolicy,
           byte[] content
   ) implements Serializable {
       @Serial
       private static final long serialVersionUID = 1L;

       public static DocumentOperationResult unavailable() {
           return new DocumentOperationResult(
                   false, null, null, null, null, null, 0L, null, 0, null, null);
       }
   }
   ```

3. **门面接口与 `Noop` 自动装配**：
   ```java
   package io.github.atengk.solid.common.spi.document;

   /**
    * 面向内核与行业扩展（如工作流成文、业务单据导出）开放的纯 Java 文档服务 SPI。
    */
   public interface SolidDocumentService {

       default boolean isEnabled() {
           return false;
       }

       default boolean isPdfConvertAvailable() {
           return false;
       }

       DocumentOperationResult renderTemplate(DocumentRenderCommand command);

       DocumentOperationResult governPdf(DocumentGovernCommand command);

       DocumentOperationResult convertDocxToPdf(DocumentConvertCommand command);
   }
   ```
   - `NoopSolidDocumentService`：`isEnabled()` 与 `isPdfConvertAvailable()` 返回 `false`，其余方法统一返回 `DocumentOperationResult.unavailable()`；
   - `DocumentCommonAutoConfiguration`：注册至 `ateng-solid-common` `META-INF/spring/org.springframework.boot.autoconfigure.AutoConfiguration.imports`，通过 `@ConditionalOnMissingBean(SolidDocumentService.class)` 装配 `NoopSolidDocumentService`。

### 2.2 宿主机审计脱敏清单与 ArchUnit 守卫增量

1. **三壳审计排除参数增量**：
   - 在 `ateng-solid-bootstrap/src/main/resources/application.yml`、`ateng-solid-cloud/ateng-solid-cloud-system/src/main/resources/application.yml` 与 `deploy/nacos/ateng-solid-cloud-system.yaml` 的 `ateng.boot.web.operate-log.default-exclude-params` 追加全部 7 个 PDF 口令键名：
     `sourcePassword`、`ownerPassword`、`userPassword`、`newOwnerPassword`、`newUserPassword`、`pdfPassword`、`decryptPassword`。
2. **`ArchitectureGuardTest` 与 `ResultCodeSegmentTest` 增量守卫**：
   - `ResultCodeSegmentTest` 校验 `io.github.atengk.solid.ext.document..` 下全部 `IResultCode` 枚举严格落入 `124000 ~ 124999`，且其余模块严禁占用该号段；
   - `ArchitectureGuardTest` 将 `ateng-solid-ext-document` 纳入既定规则（仅依赖 `common`/`system-api`、Controller 不泄漏 Entity、非 `controller` 包严禁 `jakarta.servlet`、Controller 方法必标 `@SaCheck*` 或 `@Anonymous`、严禁 `@Autowired`/`@Resource`/`@Value`/`@RefreshScope`），同时增加静态规范检查确保无处硬编码开启 `SpringEL`。

---

## 3. 后端单模块架构、配置属性与 `prod` Fail-Fast 守卫 (`ateng-solid-ext-document`)

### 3.1 模块装配、`SolidExtensionDescriptor` 与软桥接契约

- 新建 Maven 模块 `ateng-solid-ext-document`，纳入 `ateng-solid-server/pom.xml` `<modules>`，并通过 `EXT:DOCUMENT_DEP` 围栏同源装配至 `ateng-solid-bootstrap/pom.xml` 与 `ateng-solid-cloud/ateng-solid-cloud-system/pom.xml`（不装配 `cloud-auth`）。
- **共享底座依赖托管**：由于 `ateng-boot-document` 纳入 `SHARED_FOUNDATION_ASSETS`（`owners: ['ai', 'document']`），两启动壳 `pom.xml` 通过 `EXT:DOCUMENT_SHARED_DEP` 围栏显式引入 `ateng-boot-document`；`ateng-solid-ext-document/pom.xml` 中可声明 `ateng-boot-document` 为 `<optional>true</optional>` 或消费管理版本，配合裁剪引擎在 `ai` 与 `document` 均裁出时物理净除 `DOCUMENT_SHARED_DEP` 与 `DOCUMENT_SHARED_CFG`。
- **允许内部依赖**：`ateng-solid-common`、`ateng-solid-system-api`（`RemoteTenantService`、`RemotePermissionService`）、`ateng-boot-web`、`ateng-boot-mybatis-plus`、`ateng-boot-flyway`、`ateng-boot-satoken`、`ateng-boot-storage`、`ateng-boot-excel`、`ateng-boot-document` 以及可选 `ateng-boot-redis`（`<optional>true</optional>`）；**严禁依赖 `ateng-solid-system`、`ateng-solid-auth`、`ateng-solid-security`、`ateng-solid-ext-*`（严格 `requiresExtensions: []`）**。
- **`SolidExtensionDescriptor`**：
  - `getExtensionId()` = `"document"`
  - `exposeBeforeLogin()` = `false`
  - `isTenantPackageGated()` = `true`（多租户下受租户套餐内 `63000` 菜单边界约束）
- **跨模块事件与可选 SPI 桥接**：
  - 监听 `UserDeletedEvent`（`common/event`）：异步/事务后清理该用户在目标租户下的 `PERSONAL` 视觉印章记录与对象存储文件；
  - 若 `SolidAsyncTaskSubmitter#isAvailable()` 为 `true`（零直接依赖 `ext-task-center`），注册实现 `SolidAsyncTaskHandler`（`taskCode = "ext_doc_batch_render"`）承载 `<= 200` 份异步批量套打打包 ZIP 任务。

### 3.2 `SolidExtDocumentProperties`（`@ConfigurationProperties(prefix = "ateng.solid.ext.document")`，严禁 `@Value`/`@RefreshScope`）

| 配置键 | 类型 | 默认值 | 说明与硬约束 |
| :--- | :---: | :---: | :--- |
| `enabled` | `boolean` | `false` | 扩展总开关（默认关闭） |
| `upload-mode` | `UploadMode` | `AUTO` | 大 PDF 上传裁决策略：`AUTO`（S3 直传 / Local 代理）\| `SERVER_PROXY` |
| `max-template-bytes` | `long` | `5242880` | 模板 `.docx`/`.pdf` 上传上限（默认 `5MB`，严格匹配 Multipart 上限） |
| `max-seal-bytes` | `long` | `2097152` | 视觉印章 `PNG`/`WEBP` 上传上限（默认 `2MB`） |
| `max-pdf-input-bytes` | `long` | `20971520` | 待治理 PDF 最大输入字节数（默认 `20MB`） |
| `max-pdf-pages` | `int` | `50` | 单次同步 PDF 治理 / 栅格页图渲染上限页数（默认 `50` 页） |
| `max-watermark-text-length` | `int` | `200` | 文本水印最大字符数上限（防长文本撑爆绘制层） |
| `watermark-font-path` | `String` | `""` | 可选服务端运维级中文字体路径（严禁从请求参数透传） |
| `preview-image-max-dpi` | `int` | `150` | 单页栅格定位图（`previewImage`）允许的最大 DPI 上限 |
| `sync-batch-max-count` | `int` | `20` | 同步批量套打最大份数上限 |
| `async-batch-max-count` | `int` | `200` | 接入 `ext-task-center` 后的异步批量套打最大份数上限 |
| `trial-retention-hours` | `int` | `24` | `TRIAL_TEMP` 试渲染产物保留小时数 |
| `standard-retention-days` | `int` | `7` | `STANDARD` 常规产物保留天数 |
| `record-retention-days` | `int` | `180` | 非 `PERMANENT` 归档台账物理清理天数（`<= 0` 永久保留） |
| `tmp-input-orphan-ttl` | `Duration` | `24h` | `doc/tmp-input/` 临时上传大 PDF 前缀 `B67` 孤儿清理窗口 |
| `cleanup-cron` | `String` | `0 55 3 * * ?` | 每日低峰正交清理 Cron（默认凌晨 `03:55`） |
| `cleanup-batch-size` | `int` | `1000` | 清理单批最大扫描行数（`<= 2000`） |
| `download-url-expire-seconds` | `int` | `300` | 正式下载现签预签名链接 TTL（默认 `5m`） |
| `gotenberg.enabled` | `boolean` | `false` | 是否启用外置可选 Gotenberg（默认关闭） |
| `gotenberg.base-url` | `String` | `""` | Gotenberg 服务基址（如 `http://gotenberg:3000`） |
| `gotenberg.connect-timeout` | `Duration` | `5s` | 连接超时 |
| `gotenberg.read-timeout` | `Duration` | `60s` | 转换读取超时（对齐网关 `60s` 路由超时） |

### 3.3 `ExtDocumentEnvironmentPostProcessor`（双扩展 OR 推导与 `SpringEL` 物理锁死）

- 注册于 `META-INF/spring.factories`（`Ordered.LOWEST_PRECEDENCE - 16`，与远期 `Spec 10D` `ExtAiEnvironmentPostProcessor` 约定共享低优先级默认属性源名 `atengSolidSharedDocumentDefaults`）：
  1. 仅通过纯字符串键探测 `ateng.solid.ext.document.enabled` 与 `ateng.solid.ext.ai.enabled`（零编译耦合 `ext-ai`），执行幂等布尔 OR 推导：`ateng.boot.document.enabled = docOn || aiOn`；
  2. **无论扩展是否开启，强制注入不可越界安全基线**：
     - `ateng.boot.document.word.spring-el-enabled = false`
     - `ateng.boot.document.word.spring-el-strict = false`
  3. 当 `docOn == true` 时默认映射（外部显式覆盖优先）：
     - `ateng.boot.document.max-document-size` = `20MB`（或同步 `max-pdf-input-bytes`）
     - `ateng.boot.document.pdf.default-max-render-pages` = `50`
     - `ateng.boot.document.word.zip-secure.enabled` = `true`（`min-inflate-ratio: 0.01`、`max-entry-size: 50MB`、`max-text-size: 50MB` 等 OOXML Zip 炸弹防线对齐 `[B80]`）
     - `ateng.boot.document.converter.gotenberg.enabled` = `gotenbergOn`
     - 若 `gotenbergOn == true` 且 `gotenberg.base-url` 非空，映射 `ateng.boot.document.converter.gotenberg.{base-url,connect-timeout,read-timeout}`。

### 3.4 `ExtDocumentProdFailFastGuard`（`prod` 且 `enabled = true` 3 项硬守卫）

当 Spring Active Profiles 包含 `prod` 且 `ateng.solid.ext.document.enabled = true` 时，启动期强制校验以下 3 项，任一不满足直接抛出 `IllegalStateException` 阻断启动：

1. **宿主机可用 CJK 字体探活**：调用 `DocumentFontResolver` 探测系统/配置字体路径，必须存在可用中文字体（`FONT_NOT_FOUND` `57003` 直接阻断启动，防止运行时加印水印/AcroForm 展平报错）；
2. **Gotenberg 地址合规检查**：当 `gotenberg.enabled = true` 时，`gotenberg.baseUrl` 必须非空、为合法 `http` 或 `https` URI、**严禁包含 `userInfo` 明文凭据（如 `http://user:pass@host`）**（允许内网主机名 `gotenberg` 与私网 IP）；
3. **分布式协调 `StringRedisTemplate` 就绪**：Spring 上下文必须存在 `StringRedisTemplate`，确保多副本部署下 `<= 20MB` 上传会话令牌与 `03:55` 清理锁不退化为单机内存。

---

## 4. 持久层双库模型、6 分层对象键与 Flyway (`ext_document`, `order = 230`)

### 4.1 Flyway 注册与双库规则

- `ExtensionFlywayConventions`：`EXTENSION_ID = "document"`，历史表 `flyway_schema_history_ext_document`，脚本路径 `classpath:db/migration/ext_document/{vendor}`（`mysql/` 与 `postgresql/` 独立自洽维护），执行顺位 **`DOCUMENT_FLYWAY_ORDER = ExtensionFlywayConventions.DEFAULT_MODULE_ORDER + 130`（即 `230`）**，`baselineVersion = "0"`、`validateOnMigrate = true`、`outOfOrder = false`。
- 所有 3 张业务表强制携带 `tenant_id BIGINT NOT NULL DEFAULT 0` 并受 `TenantLineInnerInterceptor` 守护（**严禁加入 `ignore-tables`**；跨平台共享读取模板时受控在 `TenantContextHolder.runWithoutTenant` 下按显式 SQL 条件 `(tenant_id = #{workTenantId} OR (tenant_id = 0 AND platform_shared = 1))` 查询）；
- 所有 0/1 开关列 MySQL 使用 `TINYINT`、PostgreSQL 使用 `SMALLINT`，Java Entity 映射 `Integer`，DTO/VO 映射 `Boolean`；所有索引名统一携带 `ext_doc_*` 前缀兼容 H2 全局索引空间。

### 4.2 三张独占表详细结构（MySQL 8.x / PostgreSQL 15+）

#### 表 1：`ext_doc_template`（文档模板定义表 · `BaseFullEntity` + `TenantAware<Long>`）

| 列名 | MySQL 类型 | PostgreSQL 类型 | 约束与语义说明 |
| :--- | :--- | :--- | :--- |
| `id` | `BIGINT` | `BIGINT` | PK（雪花 ID） |
| `tenant_id` | `BIGINT` | `BIGINT` | `NOT NULL DEFAULT 0`，归属租户主键 |
| `template_code` | `VARCHAR(64)` | `VARCHAR(64)` | `NOT NULL`，租户内唯一编码（创建后不可变） |
| `template_name` | `VARCHAR(120)` | `VARCHAR(120)` | `NOT NULL`，模板显示名称 |
| `template_type` | `VARCHAR(32)` | `VARCHAR(32)` | `NOT NULL`，`WORD_DOCX` / `PDF_FORM`（创建后不可变） |
| `category` | `VARCHAR(64)` | `VARCHAR(64)` | `NULL`，业务分类标签（如合同、证明、票据） |
| `description` | `VARCHAR(500)` | `VARCHAR(500)` | `NULL`，说明摘要 |
| `object_key` | `VARCHAR(255)` | `VARCHAR(255)` | `NOT NULL`，模板源对象存储键（`doc/template/...`） |
| `original_filename` | `VARCHAR(255)` | `VARCHAR(255)` | `NOT NULL`，原始上传文件名 |
| `file_size` | `BIGINT` | `BIGINT` | `NOT NULL DEFAULT 0`，源文件字节数 |
| `file_sha256` | `VARCHAR(64)` | `VARCHAR(64)` | `NOT NULL`，源文件 SHA-256 摘要 |
| `template_revision` | `INT` | `INT` | `NOT NULL DEFAULT 1`，覆盖上传模板文件时递增 |
| `field_schema_json` | `TEXT` | `TEXT` | `NOT NULL`，逆向抽取与管理员配置后的变量元数据 JSON 数组 |
| `default_retention_policy` | `VARCHAR(32)` | `VARCHAR(32)` | `NOT NULL DEFAULT 'STANDARD'`，默认产物保留策略 |
| `platform_shared` | `TINYINT` | `SMALLINT` | `NOT NULL DEFAULT 0`，是否向租户只读共享（仅 `workTenantId == 0` 可置 `1`） |
| `status` | `TINYINT` | `SMALLINT` | `NOT NULL DEFAULT 0`，状态（`0`启用 `1`停用） |
| `version` | `INT` | `INT` | `NOT NULL DEFAULT 0`，乐观锁 |
| `create_by`/`create_time`/`update_by`/`update_time` | 标准审计列 | 标准审计列 | `BaseFullEntity` 标准字段 |
| `deleted` | `BIGINT` | `BIGINT` | `NOT NULL DEFAULT 0`，逻辑删除标识 |

- 索引：`uk_ext_doc_tpl_code_deleted (tenant_id, template_code, deleted)`、`idx_ext_doc_tpl_shared (platform_shared, status, deleted)`、`idx_ext_doc_tpl_tenant_type (tenant_id, template_type, status)`。

#### 表 2：`ext_doc_seal`（视觉印章素材库 · `BaseFullEntity` + `TenantAware<Long>`）

| 列名 | MySQL 类型 | PostgreSQL 类型 | 约束与语义说明 |
| :--- | :--- | :--- | :--- |
| `id` | `BIGINT` | `BIGINT` | PK（雪花 ID） |
| `tenant_id` | `BIGINT` | `BIGINT` | `NOT NULL DEFAULT 0`，严禁跨租户 `platform_shared` |
| `seal_code` | `VARCHAR(64)` | `VARCHAR(64)` | `NOT NULL`，印章编码（创建后不可变） |
| `seal_name` | `VARCHAR(120)` | `VARCHAR(120)` | `NOT NULL`，印章名称 |
| `seal_scope` | `VARCHAR(32)` | `VARCHAR(32)` | `NOT NULL`，`TENANT_PUBLIC`（租户公章）\| `PERSONAL`（个人签名章） |
| `owner_user_id` | `BIGINT` | `BIGINT` | `NOT NULL DEFAULT 0`，`TENANT_PUBLIC` 恒 `0`；`PERSONAL` 锁定为归属用户 ID |
| `object_key` | `VARCHAR(255)` | `VARCHAR(255)` | `NOT NULL`，印章图对象存储键（`doc/seal/...`） |
| `content_type` | `VARCHAR(64)` | `VARCHAR(64)` | `NOT NULL`，严格限定 `image/png` 或 `image/webp` |
| `file_size` | `BIGINT` | `BIGINT` | `NOT NULL DEFAULT 0`，印章文件字节数（`<= 2MB`） |
| `image_width` | `INT` | `INT` | `NOT NULL DEFAULT 0`，像素宽度（服务端 `ImageIO` 实测写入） |
| `image_height` | `INT` | `INT` | `NOT NULL DEFAULT 0`，像素高度 |
| `file_sha256` | `VARCHAR(64)` | `VARCHAR(64)` | `NOT NULL`，图片 SHA-256 摘要 |
| `default_width_pt` | `DECIMAL(8,2)` | `NUMERIC(8,2)` | `NOT NULL DEFAULT 119.00`，PDF 默认盖章宽度（磅，约 42mm 公章标准） |
| `default_height_pt` | `DECIMAL(8,2)` | `NUMERIC(8,2)` | `NOT NULL DEFAULT 119.00`，PDF 默认盖章高度（磅） |
| `status` | `TINYINT` | `SMALLINT` | `NOT NULL DEFAULT 0`，状态（`0`启用 `1`停用） |
| `remark` | `VARCHAR(500)` | `VARCHAR(500)` | `NULL`，备注 |
| `version` / `create_*` / `update_*` / `deleted` | 标准列 | 标准列 | `BaseFullEntity` 标准字段 |

- 索引：**`uk_ext_doc_seal_owner_code_del (tenant_id, seal_scope, owner_user_id, seal_code, deleted)`**（防不同员工个人印章编码冲突且禁止互相探测存在性）、`idx_ext_doc_seal_owner (tenant_id, owner_user_id, seal_scope, status)`。

#### 表 3：`ext_doc_record`（文档生成与治理只读归档台账 · `BaseIdEntity` + `TenantAware<Long>`，无软删、不可篡改）

| 列名 | MySQL 类型 | PostgreSQL 类型 | 约束与语义说明 |
| :--- | :--- | :--- | :--- |
| `id` | `BIGINT` | `BIGINT` | PK（雪花 ID） |
| `tenant_id` | `BIGINT` | `BIGINT` | `NOT NULL DEFAULT 0` |
| `record_no` | `VARCHAR(64)` | `VARCHAR(64)` | `NOT NULL`，全局唯一记录编号 |
| `biz_type` | `VARCHAR(64)` | `VARCHAR(64)` | `NULL`，关联业务域标签（SPI 传入或管理台固定值） |
| `biz_no` | `VARCHAR(64)` | `VARCHAR(64)` | `NULL`，关联业务单据号 |
| `operation_type` | `VARCHAR(32)` | `VARCHAR(32)` | `NOT NULL`，`TEMPLATE_RENDER`/`TEMPLATE_TRIAL`/`BATCH_RENDER`/`DOCX_TO_PDF`/`PDF_GOVERN`/`PDF_DECRYPT` |
| `template_id` | `BIGINT` | `BIGINT` | `NULL`，关联模板主键快照 |
| `template_code` | `VARCHAR(64)` | `VARCHAR(64)` | `NULL`，模板编码快照 |
| `template_name` | `VARCHAR(120)` | `VARCHAR(120)` | `NULL`，模板名称快照 |
| `template_revision` | `INT` | `INT` | `NULL`，渲染时命中模板版本号快照 |
| `source_record_id` | `BIGINT` | `BIGINT` | `NULL`，基于既有 `DocRecord` 二次治理时记录来源记录 ID |
| `operator_user_id` | `BIGINT` | `BIGINT` | `NOT NULL DEFAULT 0`，发起操作人用户主键 |
| `operator_username` | `VARCHAR(64)` | `VARCHAR(64)` | `NOT NULL`，操作人账号快照 |
| `source_filename` | `VARCHAR(255)` | `VARCHAR(255)` | `NULL`，治理源文件名 |
| `source_sha256` | `VARCHAR(64)` | `VARCHAR(64)` | `NULL`，治理源文件 SHA-256（大 PDF 原件不留存，仅留指纹） |
| `source_file_size` | `BIGINT` | `BIGINT` | `NULL`，治理源文件字节数 |
| `artifact_object_key` | `VARCHAR(255)` | `VARCHAR(255)` | `NULL`，产物对象存储键（`doc/artifact/...`） |
| `artifact_filename` | `VARCHAR(255)` | `VARCHAR(255)` | `NULL`，产物下载展示文件名 |
| `artifact_content_type` | `VARCHAR(128)` | `VARCHAR(128)` | `NULL`，产物 MIME（`.pdf`/`.docx`/`.zip`） |
| `artifact_file_size` | `BIGINT` | `BIGINT` | `NOT NULL DEFAULT 0`，产物字节数 |
| `artifact_sha256` | `VARCHAR(64)` | `VARCHAR(64)` | `NULL`，产物 SHA-256 摘要 |
| `page_count` | `INT` | `INT` | `NOT NULL DEFAULT 0`，PDF 页数（非 PDF 为 0） |
| `retention_policy` | `VARCHAR(32)` | `VARCHAR(32)` | `NOT NULL`，`TRIAL_TEMP` / `STANDARD` / `PERMANENT` |
| `artifact_expire_time` | `DATETIME` | `TIMESTAMP` | `NULL`，产物到期时间（`PERMANENT` 为 `NULL` 永不过期） |
| `artifact_cleaned` | `TINYINT` | `SMALLINT` | `NOT NULL DEFAULT 0`，产物是否已清理（`0`有效 `1`已清理，清理不改 `status`） |
| `params_snapshot_json` | `TEXT` | `TEXT` | `NULL`，脱敏截断参数摘要 JSON（剥离全部口令、变量值 `<= 512` 字截断） |
| `status` | `VARCHAR(32)` | `VARCHAR(32)` | `NOT NULL`，`SUCCESS` / `FAILED` |
| `error_message` | `VARCHAR(500)` | `VARCHAR(500)` | `NULL`，失败摘要 |
| `duration_ms` | `BIGINT` | `BIGINT` | `NOT NULL DEFAULT 0`，处理耗时（毫秒） |
| `trace_id` | `VARCHAR(64)` | `VARCHAR(64)` | `NULL`，全链路追踪号 |
| `create_time` | `DATETIME` | `TIMESTAMP` | `NOT NULL` |

- 索引：`uk_ext_doc_rec_no (record_no)`、`idx_ext_doc_rec_tenant_time (tenant_id, create_time)`、`idx_ext_doc_rec_operator (tenant_id, operator_user_id, create_time)`、`idx_ext_doc_rec_op_status (tenant_id, operation_type, status)`、`idx_ext_doc_rec_clean_exp (artifact_cleaned, retention_policy, artifact_expire_time)`、`idx_ext_doc_rec_ret_time (retention_policy, create_time)`。

### 4.3 6 分层对象键前缀物理隔离矩阵（严禁使用 `.tmp` 伪后缀）

| 分层用途 | 对象键前缀与格式（保留真实小写扩展名） | DB 清理 | `B67` 孤儿 TTL 兜底 |
| :--- | :--- | :---: | :---: |
| **文档模板** | `doc/template/{tenantId}/{yyyyMMdd}/{uuid}.{docx\|pdf}` | 仅替换/删模板时清理 | 永久排除 |
| **视觉印章** | `doc/seal/{tenantId}/{yyyyMMdd}/{uuid}.{png\|webp}` | 删印章/删人时清理 | 永久排除 |
| **大 PDF 临时源** | `doc/tmp-input/{tenantId}/{yyyyMMdd}/{uuid}.pdf` | 治理消费后即刻清理 | **`24h`** (`tmpInputOrphanTtl`) |
| **试渲染临时产物** | `doc/artifact/trial/{tenantId}/{yyyyMMdd}/{uuid}.{ext}` | 到期（默认 `24h`）清产物置 `artifact_cleaned=1` | **`48h`** (`trialRetentionHours * 2`) |
| **常规标准产物** | `doc/artifact/standard/{tenantId}/{yyyyMMdd}/{uuid}.{ext}` | 到期（默认 `7d`）清产物置 `artifact_cleaned=1` | **`standardRetentionDays + 1d`** |
| **永久归档产物** | `doc/artifact/permanent/{tenantId}/{yyyyMMdd}/{uuid}.{ext}` | **永不自动清理** | **永久排除（禁入 `B67` 前缀）** |

### 4.4 `sys_menu` 确定性种子规划（`63000 ~ 63012`，`platform_only = 0`）

| 主键 ID | 父级 ID | 类型 | 标题 / 权限标识 | 前端路由 / 组件 | 排序 |
| :---: | :---: | :---: | :--- | :--- | :---: |
| `63000` | `2000` | `C` | **文档中心** | `/ext/document` · `ext/document/index` (`ExtDocument` · `Document`) | `11` |
| `63001` | `63000` | `F` | 模板查询 (`ext:document:template:query`) | — | `1` |
| `63002` | `63000` | `F` | 模板管理 (`ext:document:template:manage`) | — | `2` |
| `63003` | `63000` | `F` | 套打与批量生成 (`ext:document:template:render`) | — | `3` |
| `63004` | `63000` | `F` | 印章查询 (`ext:document:seal:query`) | — | `4` |
| `63005` | `63000` | `F` | 个人印章自管 (`ext:document:seal:personal`) | — | `5` |
| `63006` | `63000` | `F` | 租户公章管理 (`ext:document:seal:manage`) | — | `6` |
| `63007` | `63000` | `F` | PDF 保护治理 (`ext:document:govern:execute`) | — | `7` |
| `63008` | `63000` | `F` | PDF 去密操作 (`ext:document:govern:decrypt`) | — | `8` |
| `63009` | `63000` | `F` | 本人记录与下载 (`ext:document:record:query`) | — | `9` |
| `63010` | `63000` | `F` | 全租户台账审计 (`ext:document:record:list-all`) | — | `10` |
| `63011` | `63000` | `F` | 跨人产物下载 (`ext:document:record:download-any`) | — | `11` |
| `63012` | `63000` | `F` | 永久归档授权 (`ext:document:record:permanent`) | — | `12` |

---

## 5. 核心引擎、安全防线与管线编排详细设计

### 5.1 模板管理与安全解析引擎（`DocTemplate`）

1. **格式、大小与 Zip 炸弹校验**：
   - 模板上传严格走标准 Multipart 且体积 `<= maxTemplateBytes`（`5MB`）；
   - 上传 `.docx` 时先执行 `8KB` ZIP 魔数验证并检查内含 `word/document.xml`，随后经配置了 `[B80]` `ZipSecureFile` 防炸弹阈值的 `WordTemplate` 在**强制 `springElEnabled = false`** 下逆向提取去重变量清单（`listVariableNames`）；
   - 上传 `.pdf`（`PDF_FORM`）时校验 `%PDF-` 魔数及页数 `<= maxPdfPages`（`50` 页），通过 `PdfTemplate` 抽取 AcroForm 字段名与字段类型。
2. **结构化 `fieldSchemaJson` 与动态策略绑定**：
   - 变量清单元素结构：`{ name, label, renderKind, required, defaultValue, exampleValue, childFields[] }`；
   - `WORD_DOCX` 支持 `renderKind`：`TEXT` / `IMAGE` / `FLOATING_SEAL` / `LOOP_ROW` / `LOOP_COLUMN` / `CONDITION`；渲染期基于 `Configure.builder()` 永久关闭 `SpringEL`，按每个字段声明的 `renderKind` 动态绑定 `LoopRowTableRenderPolicy(true)`、`LoopColumnTableRenderPolicy(true)` 或 `FloatingPictureRenderPolicy`（不局限于预设名称 `items`/`seal`）；
   - **防 SSRF 强制 `sealId` 绑定**：当变量为 `FLOATING_SEAL` 或 `IMAGE` 时，前端与 SPI 传入 `sealId`（校验该印章处于启用状态且为本租户 `TENANT_PUBLIC` 或操作人本人 `PERSONAL`），由服务端直接通过 `StorageOperations` 读取安全字节流后传给 `poi-tl` `PictureRenderData`，**严禁接收或请求任何外部 HTTP/HTTPS URL**；
   - `PDF_FORM` 填充后默认启用展平（`flatten = true`），防止接收方继续篡改表单域，并依托 `[B78]` 自动开启中文字体子集嵌入。
3. **版本覆写、`platform_shared` 隔离与克隆**：
   - `templateCode` 创建后不可变；调用覆写接口更新模板文件时递增 `template_revision`、按变量 `name` 保留已填写的 `label`/`required`/`defaultValue`/`exampleValue` 配置，并在**事务提交后异步/安全删除被替换的旧 `object_key`**；
   - 仅当发起方工作租户 `workTenantId == 0L` 时允许设置 `platform_shared = 1`（超管切入非 `0` 租户观察态严禁设置共享）；普通租户列表可见平台共享模板（只读标识），禁止修改/删改/覆写平台模板（违者抛 `124006`），提供一键「克隆到本租户」生成本租户独立副本；
   - 按 `templateCode` 渲染（含 `SolidDocumentService`）遵循**「本租户启用模板优先 ➔ 平台共享启用模板兜底」**解析；模板停用或软删仅拒止新套打，不影响历史 `DocRecord` 的查看与下载。

### 5.2 视觉印章引擎（`DocVisualSeal`）与隐私隔离

1. **魔数、尺寸与法效声明**：
   - 仅允许 `PNG` / `WEBP`（`8KB` 魔数拦截 `SVG`/`HTML`/伪装脚本，`<= 2MB`），通过 `ImageIO` 读取真实像素宽高落库校验并计算推荐点阵尺寸；
   - 所有接口及页面明确标识视觉印章非电子签名，严禁与 CA/PKCS#7 混淆。
2. **双域绝对隔离与 `UserDeletedEvent` 自动回收**：
   - `TENANT_PUBLIC`（`owner_user_id = 0`）：仅持有 `ext:document:seal:manage` 的租户管理员可增删启停；本租户启用成员均可在套打与治理时选用；
   - `PERSONAL`（`owner_user_id = currentUserId`）：仅本人上传、查看列表、拉取印章图像、启停删除与使用；**即使平台超管或拥有 `seal:manage` 的租户管理员，也严禁在任何接口读取、预览或代用他人 `PERSONAL` 印章**（越权返回 `124010`）；
   - 监听 `UserDeletedEvent`：删除用户时自动逻辑删除其名下全部 `PERSONAL` 印章并删除对象存储原图。

### 5.3 固定安全治理管道（`Fixed Security Governance Pipeline`）与独立去密

```mermaid
flowchart LR
    IN["源 PDF（上传 <=20MB 或既有 DocRecord）<br/>校验 %PDF- 魔数 & <= 50 页"] --> STEP1["1. 源口令解开<br/>sourcePassword（审计脱敏排除）"]
    STEP1 --> STEP2["2. AcroForm 展平<br/>flattenForms（固化填报值防篡改）"]
    STEP2 --> STEP3["3. 物理涂黑脱敏<br/>redact（200 DPI 光栅化 + 剥离 Info/XMP）"]
    STEP3 --> STEP4["4. 视觉盖章<br/>坐标 / 关键字(ignoreCase) / 骑缝章<br/>[B79] CropBox + Rotate 坐标修正"]
    STEP4 --> STEP5["5. 防泄密物理水印<br/>动态宏(<=200字) / 印章Logo平铺<br/>[B78] CJK 子集嵌入 + YAML 字体路径"]
    STEP5 --> STEP6["6. 256-AES 权限加密<br/>ownerPassword / userPassword & 打印复制限制"]
```

- **不可打乱管线顺序**：单次治理允许自由组合勾选步骤 1–6（可只选其一或全选），但服务端始终严格按上述安全拓扑序一次流式完成落盘，杜绝涂黑阶段把后盖的视觉印章与动态水印重新光栅压扁或遮挡，确保加密为最后不可绕过封口动作。
- **独立高危「PDF 去密」**：`POST /admin/ext/document/govern/decrypt` 独立校验高危权限 `ext:document:govern:decrypt`（`63008`），须输入正确 `sourcePassword` 剥离密码与权限限制，强制写入 `@OperateLog` 与 `DocRecord(operation_type = 'PDF_DECRYPT')`。
- **水印宏安全快照**：仅注入登录会话既有的非敏感字段 `user.username`、`user.nickname`、`tenantId`、`traceId` 与 `now`；不再额外跨服反查手机号明文（交由宏兜底 `#{user.phone!'--'}`），文案严格限长 `<= 200` 字符；`customFontPath` 仅读取后端 YAML `ateng.solid.ext.document.watermark-font-path`，忽略任何来自前端的字体路径输入。

### 5.4 大 PDF（`<= 20MB`）三模自适应上传一步消费与二次治理

1. **三模自适应上传一步消费**：
   - 初始化 `POST /admin/ext/document/govern/upload-init`（声明 `filename`、`fileSize <= 20MB`、`contentType`），按 `upload-mode` 与存储驱动（S3 vs Local）自动裁决返回 `PRESIGNED_SINGLE`、`PRESIGNED_MULTIPART` 或 `SERVER_PROXY`（单片 `<= 4MB` 通过 `PUT /govern/upload-parts/{uploadToken}/{partNumber}` 发送原始二进制流 `application/octet-stream`，不碰全局 `5MB` Multipart 与 Nginx `15m` 限额）；
   - 上传会话强绑定 `(tenantId, operatorUserId)`，优先存 Redis（启用 Redis 故障 Fail-Closed）；**取消空洞的 `/upload-confirm` 端点**，改为在调用 `POST /govern/execute`、`POST /govern/decrypt` 或请求会话单页栅格图时原子执行四步安全闸：**① 原子抢占上传令牌 ➔ ② S3/Local 分片合并并存入 `doc/tmp-input/` ➔ ③ 校验真实落盘字节数与 `<= 20MB` ➔ ④ 校验前 `8KB` `%PDF-` 魔数与 `<= 50` 页**；
   - 为支持治理工作台「上传后可视化选取页面底图坐标再点执行」交互，允许上传完分片后由首张页图请求先完成一次幂等收敛（转存至 `doc/tmp-input/` 绑定该会话 `uploadToken`，状态标记为 `READY`，有效期与源临时对象一致为 `24h`），治理提交再原子消费 `uploadToken` 并在执行完毕后立即记录 `sourceSha256`、删除 `doc/tmp-input/` 临时文件（兜底由 `B67` 按 `24h` 清扫）。
2. **既有 `DocRecord` 二次治理**：
   - 治理接口同样允许直接传 `sourceRecordId`（校验属同租户、未清理、`artifact_content_type == application/pdf` 且本人有权或具备 `record:download-any`）；执行结果始终新建一条独立 `DocRecord`（写入 `source_record_id`），绝不覆盖篡改原归档记录。

### 5.5 批量套打同步/异步双轨与 Gotenberg 一步编排

- **Gotenberg 一步管线**：当 `gotenberg.enabled == true` 且请求 `outputFormat = PDF` 时，服务层在单次调用内无缝执行：**`WordTemplate` 安全渲染 `.docx`（无 SpringEL）➔ `GotenbergDocumentConverter` 转 PDF（禁 3xx 重定向 + 校验响应体积 `<= 20MB`）➔ 固定安全治理管道（按需附加水印/盖章/256-AES 加密）➔ 落盘并写入单个 `DocRecord`**；若 `gotenberg.enabled == false` 而请求要求转 PDF，立即 Fail-Fast 抛出 `124017`。
- **批量套打数据输入**：
  - 接口 A（`POST /templates/{id}/batch-render`）：接收 JSON 行数组（适用于前端表格多行直编或代码联调）；
  - 接口 B（`POST /templates/{id}/batch-render-file`）：接收 `.xlsx`（`ateng-boot-excel` Fesod）或 `.csv`（UTF-8）文件上传（`<= 5MB`），按首行表头名称匹配模板变量名，输出每行对应独立文档后打包标准 UTF-8 ZIP 归档；
- **同步 vs 可选异步桥接**：
  - 当 `SolidAsyncTaskSubmitter#isAvailable() == false`（未开启或裁剪 `ext-task-center`）：强制走同步流式打 ZIP 返回单个 `DocRecord`，上限硬锁 **`<= syncBatchMaxCount`（`20` 份）**；
  - 当 `SolidAsyncTaskSubmitter#isAvailable() == true` 且勾选异步提交（或份数介于 `21 ~ 200`）：提交至 `SolidAsyncTaskSubmitter` 执行 `ext_doc_batch_render` 异步任务（`<= 200` 份），并在提交前**硬拦截任何携带 `sourcePassword`/`ownerPassword`/`userPassword` 的请求（抛 `124019`）**，防止敏感文档口令进入任务中心持久化参数表。

### 5.6 零凭据同源预览流、单页栅格定位图、`03:55` 正交清理与跨人下载审计

1. **零凭据同源预览流与 5 分钟下载短链**：
   - `GET /admin/ext/document/records/{id}/preview`：校验租户与归属（跨人须额外校验 `ext:document:record:download-any` 并记 `@OperateLog`）、校验 `artifact_cleaned == 0`，由控制器设置 `Content-Disposition: inline`、`Cache-Control: no-store`、`X-Frame-Options: SAMEORIGIN` 与 `X-Content-Type-Options: nosniff` 流式输出（依托 `[C24]` 网关零加密放行 `application/pdf`/`docx`/`image/png` 等），**严禁任何 URL Query 参数传递 Sa-Token**；
   - `GET /admin/ext/document/records/{id}/download-url`：同权校验后签发 `downloadUrlExpireSeconds`（`5m`）短 TTL `attachment` 预签名外链（跨人下载强制 `@OperateLog`）。
2. **单页栅格定位图（`previewImage`）**：
   - `GET /admin/ext/document/records/{id}/pages/{pageNo}/image` 与 `GET /admin/ext/document/govern/upload-sessions/{uploadToken}/pages/{pageNo}/image`：限制 `dpi <= previewImageMaxDpi`（`150`）与 `1 <= pageNo <= min(totalPages, maxPdfPages)`，调用 `PdfWebUtil.previewImage` 输出 `image/png` + `inline`，在网关启用加密时由 `[C24]` 精准放行。
3. **`03:55` 三档正交归档清理（`DocumentCleanupScheduler` + `B67`）**：
   - 每日 `03:55` 通过 Redis 分布式锁（`solid:ext:document:cleanup-lock`）单节点执行：
     1. 扫描 `artifact_cleaned = 0 AND retention_policy IN ('TRIAL_TEMP', 'STANDARD') AND artifact_expire_time < now` 批删对象存储文件并置 `artifact_cleaned = 1`（**绝不修改 `status`、保留 SHA-256 与审计上下文**）；
     2. 按 `recordRetentionDays`（默认 `180d`，`<= 0` 跳过）分批物理删超期非 `PERMANENT` 历史台账行；`PERMANENT` 记录**产物与台账均永久免疫自动清理**；
     3. 编程式调用 `[B67]` `StorageOperations#cleanExpiredObjects` 清扫 `doc/tmp-input/`（`24h`）、`doc/artifact/trial/`（`48h`）与 `doc/artifact/standard/`（`standardRetentionDays + 1d`）孤儿对象，**严禁将 `doc/artifact/permanent/`、`doc/template/`、`doc/seal/` 传入 `cleanExpiredObjects`**。

---

## 6. 业务错误码明细（`124001 ~ 124022`）与全量 REST API 契约

### 6.1 `ExtDocumentResultCode` 错误码明细（严格归属 `124000 ~ 124999`）

| 错码 | 常量名 | HTTP 映射 | 默认中文文案 | 触发场景说明 |
| :---: | :--- | :---: | :--- | :--- |
| `124001` | `DOC_TEMPLATE_NOT_FOUND` | `404` | 文档模板不存在或无权访问 | 按 ID/编码查找本租户及平台共享模板未命中 |
| `124002` | `DOC_TEMPLATE_DISABLED` | `400` | 当前文档模板已停用 | 对停用态模板发起套打或克隆 |
| `124003` | `DOC_TEMPLATE_CODE_EXISTS` | `409` | 模板编码在当前租户下已存在 | 新增/克隆时同租户 `templateCode` 冲突 |
| `124004` | `DOC_TEMPLATE_FILE_INVALID` | `400` | 模板文件格式不合法、超过体积限制或存在压缩炸弹风险 | 非法 `.docx`/`.pdf` 魔数、超 `5MB` 或触发 POI Zip 炸弹守卫 |
| `124005` | `DOC_TEMPLATE_SCHEMA_INVALID` | `400` | 模板变量配置或印章引用不合法 | 循环/浮动图字段绑定无效、`sealId` 无效或含非法 URL |
| `124006` | `DOC_PLATFORM_TEMPLATE_READONLY` | `403` | 平台共享模板仅平台管理员可编辑或删除，请先克隆至本租户 | 普通租户/观察态试图修改、覆写、启停或删除 `platform_shared` 原模板 |
| `124007` | `DOC_SEAL_NOT_FOUND` | `404` | 视觉印章不存在 | 按 ID 查找印章未命中 |
| `124008` | `DOC_SEAL_DISABLED` | `400` | 当前视觉印章已停用 | 引用已停用印章执行套打或盖章 |
| `124009` | `DOC_SEAL_CODE_EXISTS` | `409` | 印章编码在当前作用域下已存在 | 同租户公章或本人个人印章编码冲突 |
| `124010` | `DOC_SEAL_FORBIDDEN` | `403` | 无权访问或使用他人个人视觉印章 | 非本人试图查看、删改或调用他人 `PERSONAL` 印章 |
| `124011` | `DOC_SEAL_FILE_INVALID` | `400` | 视觉印章图片仅支持 2MB 以内的 PNG 或 WEBP 格式 | 魔数非 PNG/WEBP、拦截 SVG/HTML 伪装或超 `2MB` |
| `124012` | `DOC_UPLOAD_SESSION_INVALID` | `400` | PDF 上传会话不存在、已过期或归属无效 | 治理上传会话缺失、越权、分片残缺或已被消费 |
| `124013` | `DOC_PDF_FILE_INVALID` | `400` | 输入文件非合法 PDF 文档或超出 20MB 大小限制 | 魔数非 `%PDF-`、文件损坏或真实字节超 `maxPdfInputBytes` |
| `124014` | `DOC_PDF_PAGE_LIMIT_EXCEEDED` | `400` | PDF 页数超出单次处理上限（50 页） | 输入 PDF 页数或单页预览页码超 `maxPdfPages` |
| `124015` | `DOC_PDF_PASSWORD_INCORRECT` | `400` | PDF 源文档口令缺失或校验失败 | 已加密文档未传或传错 `sourcePassword` |
| `124016` | `DOC_PDF_KEYWORD_NOT_FOUND` | `400` | 未在 PDF 中检索到目标盖章或涂黑关键字 | 启用 `failIfNotFound` 时关键字未命中 |
| `124017` | `DOC_PDF_CONVERT_UNAVAILABLE` | `503` | 当前未启用外置文档转换服务（Gotenberg）或转换失败 | `gotenberg.enabled=false` 时转 PDF，或转换器超时/超限/拒收 |
| `124018` | `DOC_BATCH_COUNT_EXCEEDED` | `400` | 批量套打份数超出当前模式允许上限 | 同步超 `20` 份或异步超 `200` 份、空数据批 |
| `124019` | `DOC_ASYNC_BATCH_PASSWORD_FORBIDDEN` | `400` | 异步批量套打模式禁止传递 PDF 加密口令 | 提交至 `ext-task-center` 异步批量时携带口令字段 |
| `124020` | `DOC_RECORD_NOT_FOUND` | `404` | 文档处理记录不存在或无权访问 | 记录缺失或非本人且无 `list-all` / `download-any` 权限 |
| `124021` | `DOC_RECORD_ARTIFACT_CLEANED` | `410` | 该文档产物已过期并被系统清理 | `artifact_cleaned == 1` 时请求预览、页图或下载短链 |
| `124022` | `DOC_PERMANENT_ARCHIVE_FORBIDDEN` | `403` | 缺少永久归档授权，无法指定 PERMANENT 保留策略 | 无 `ext:document:record:permanent` 权限请求 `PERMANENT` |

### 6.2 全量 REST API 端点矩阵（`/admin/ext/document/**` · 零匿名白名单，全部 `@SaCheckLogin` + `@SaCheckPermission`）

| 分组 | 方法与路径 | 权限标识 | 核心说明与 `@OperateLog` |
| :--- | :--- | :--- | :--- |
| **能力** | `GET /admin/ext/document/capabilities` | `ext:document:template:query` \|\| `ext:document:govern:execute` | 返回 `pdfConvertAvailable`、`asyncBatchAvailable`、体积/页数/批量上限 |
| **模板** | `GET /admin/ext/document/templates/page` | `ext:document:template:query` | 分页（默认含平台共享模板，标记 `canManage` / `isShared`） |
| **模板** | `GET /admin/ext/document/templates/options` | `ext:document:template:render` | 本租户及平台共享启用模板轻量下拉选项（含解析字段 Schema） |
| **模板** | `GET /admin/ext/document/templates/{id}` | `ext:document:template:query` | 详情（含 `fieldSchemaJson`、`templateRevision`） |
| **模板** | `POST /admin/ext/document/templates` | `ext:document:template:manage` | Multipart 上传新建模板（`<= 5MB`、逆向抽字段 + `@OperateLog`） |
| **模板** | `PUT /admin/ext/document/templates/{id}` | `ext:document:template:manage` | 更新名称/分类/字段 Schema/共享开关（`@OperateLog`） |
| **模板** | `POST /admin/ext/document/templates/{id}/file` | `ext:document:template:manage` | Multipart 覆写模板文件递增值 `templateRevision` 并重抽变量（`@OperateLog`） |
| **模板** | `POST /admin/ext/document/templates/{id}/clone` | `ext:document:template:manage` | 一键克隆平台共享模板为本租户独立模板（`@OperateLog`） |
| **模板** | `PUT /admin/ext/document/templates/{id}/status` | `ext:document:template:manage` | 启停切换（`0`/`1` + `@OperateLog`） |
| **模板** | `DELETE /admin/ext/document/templates/{ids}` | `ext:document:template:manage` | 软删模板（严禁删平台模板 + `@OperateLog`） |
| **套打** | `POST /admin/ext/document/templates/{id}/render` | `ext:document:template:render` | 试渲染/正式套打（可一步 Gotenberg 转 PDF + 水印/盖章/加密） |
| **套打** | `POST /admin/ext/document/templates/{id}/batch-render` | `ext:document:template:render` | JSON 数组批量套打（同步 `<= 20` / 异步 `<= 200` 禁口令 + `@OperateLog`） |
| **套打** | `POST /admin/ext/document/templates/{id}/batch-render-file` | `ext:document:template:render` | Multipart 上传 `.xlsx`/`.csv` 按表头映射批量套打（`@OperateLog`） |
| **印章** | `GET /admin/ext/document/seals/page` | `ext:document:seal:query` | 分页（仅返本租户 `TENANT_PUBLIC` + 本人 `PERSONAL`，绝对屏蔽他人个人章） |
| **印章** | `GET /admin/ext/document/seals/available` | `ext:document:template:render` \|\| `ext:document:govern:execute` | 套打/盖章下拉可用启用印章（公章 + 本人个人章） |
| **印章** | `GET /admin/ext/document/seals/{id}/image` | `ext:document:seal:query` | 同源鉴权流输出印章 `PNG`/`WEBP`（吃透 `[C24]`，越权他人个人章抛 `124010`） |
| **印章** | `POST /admin/ext/document/seals` | `ext:document:seal:personal` (`PERSONAL`) / `ext:document:seal:manage` (`TENANT_PUBLIC`) | Multipart 上传视觉印章（`<= 2MB`、`8KB` 魔数拦截 + `@OperateLog`） |
| **印章** | `PUT /admin/ext/document/seals/{id}` | 同对应作用域权限 | 修改名称、默认磅值尺寸与备注（`@OperateLog`） |
| **印章** | `PUT /admin/ext/document/seals/{id}/status` | 同对应作用域权限 | 启停切换（`@OperateLog`） |
| **印章** | `DELETE /admin/ext/document/seals/{ids}` | 同对应作用域权限 | 软删印章并清理图片对象（`@OperateLog`） |
| **上传** | `POST /admin/ext/document/govern/upload-init` | `ext:document:govern:execute` \|\| `ext:document:govern:decrypt` | 初始化待治理大 PDF 上传会话（`<= 20MB` 三模裁决） |
| **上传** | `PUT /admin/ext/document/govern/upload-parts/{uploadToken}/{partNumber}` | `ext:document:govern:execute` \|\| `ext:document:govern:decrypt` | `SERVER_PROXY` 原始二进制分片上传（`application/octet-stream`，`<= 4MB`/片） |
| **上传** | `GET /admin/ext/document/govern/upload-sessions/{uploadToken}/pages/{pageNo}/image` | `ext:document:govern:execute` | 幂等收敛会话文件并输出指定页 `image/png` 栅格定位底图（`DPI <= 150`） |
| **治理** | `POST /admin/ext/document/govern/execute` | `ext:document:govern:execute` | 按固定安全管道一次编排保护动作（支持 `uploadToken` 或 `sourceRecordId` + `@OperateLog`） |
| **治理** | `POST /admin/ext/document/govern/decrypt` | `ext:document:govern:decrypt` | 独立高危 PDF 去密输出明文 PDF（强制 `@OperateLog`） |
| **台账** | `GET /admin/ext/document/records/page` | `ext:document:record:query` | 记录分页（无 `record:list-all` 时后端强锁仅查本人 `operator_user_id`） |
| **台账** | `GET /admin/ext/document/records/{id}` | `ext:document:record:query` | 台账详情（脱敏参数快照、源指纹、产物状态与保留策略） |
| **预览** | `GET /admin/ext/document/records/{id}/preview` | `ext:document:record:query` | 零凭据同源预览流（`inline` + `no-store` + `SAMEORIGIN`；跨人校 `download-any` + `@OperateLog`） |
| **预览** | `GET /admin/ext/document/records/{id}/pages/{pageNo}/image` | `ext:document:record:query` | 既有 PDF 记录单页栅格底图（`image/png` + `inline`，`DPI <= 150`，吃透 `[C24]`） |
| **下载** | `GET /admin/ext/document/records/{id}/download-url` | `ext:document:record:query` | 现签 `5m` 短 TTL `attachment` 下载链接（跨人校 `download-any` + `@OperateLog`） |

---

## 7. Cloud 网关、Nacos、Compose 与 `SHARED_FOUNDATION_ASSETS` 引用计数裁剪

### 7.1 Cloud 单路由与网关三处同源配置

1. 在 `ateng-solid-cloud/ateng-solid-cloud-gateway/src/main/resources/application.yml`、`deploy/nacos/ateng-solid-cloud-gateway.yaml` 与 `deploy/nacos/gateway-routes.json` 新增 `EXT:DOCUMENT_CFG` 围栏内的单条受保护路由（**零 `exclude-paths` / `anonymous-only-paths` 放行**）：
   ```yaml
   # === EXT:DOCUMENT_CFG:START ===
   - id: solid-ext-document
     uri: lb://ateng-solid-cloud-system
     order: 0
     predicates:
       - Path=/admin/ext/document/**
     metadata:
       response-timeout: 60000
   # === EXT:DOCUMENT_CFG:END ===
   ```
2. 配套新增 `CloudGatewayExtDocumentContractTest` 与 `CloudGatewayExtDocumentRouteIntegrationTest`，验证路由转发、未登录拦截 `401` 以及启用 `GatewayCryptoFilter` 时 `[C24]` 对 `application/pdf`、`.docx` 与 `image/png` 栅格页图流的零加密直通穿透。

### 7.2 Compose 编排围栏（`deploy/compose/`）

在 `deploy/compose/.env.example`、`compose.yaml` 与 `compose.cloud.yaml` 增加 `EXT:DOCUMENT_COMPOSE` 围栏：

- 默认关闭、不拉起重型转换容器：
  ```dotenv
  # === EXT:DOCUMENT_COMPOSE:START ===
  SOLID_EXT_DOCUMENT_ENABLED=false
  SOLID_DOCUMENT_GOTENBERG_ENABLED=false
  SOLID_DOCUMENT_GOTENBERG_URL=
  # === EXT:DOCUMENT_COMPOSE:END ===
  ```
- 在 `compose.yaml` 与 `compose.cloud.yaml` 内使用 `profiles: ["document-convert"]` 声明可选内网容器 `gotenberg`（镜像 `gotenberg/gotenberg:8`），启动命令显式追加 **`--chromium-disable-routes=true`** 关闭 Chromium 页面/PDF 抓取路由以阻断 SSRF（仅开放 LibreOffice Word 转 PDF 面），且不向宿主机暴露公网端口。

### 7.3 `scripts/customize/extensions-manifest.mjs` 共享底座引用计数提前升格

1. **在 `SHARED_FOUNDATION_ASSETS` 提前新增共享资产 `id: 'document'`**（为后续 `Spec 10D (ext-ai)` 复用 `ateng-boot-document` 铺路）：
   - `id: 'document'`、`label: '共享文档解析与 PDF 基础设施 (ateng-boot-document)'`
   - **`owners: ['ai', 'document']`**（注意：由于当前 `ai` 尚未落地，若裁剪未选 `document` 时应仅按已登记扩展判定归零，完全契合既定 `resolvePrunedSharedAssets` 中 `knownExtensionIds` 过滤逻辑）；
   - `anchorsExclusionMarkerIds: ['DOCUMENT_SHARED_DEP', 'DOCUMENT_SHARED_CFG']`
   - `anchorsExclusionPatterns: [/ateng\.boot\.document\./g, /ateng-boot-document/g]`
   - `hostDependencies`: `ateng-solid-bootstrap/pom.xml` 与 `ateng-solid-cloud/ateng-solid-cloud-system/pom.xml` 内的 `ateng-boot-document`（`markerId: 'DOCUMENT_SHARED_DEP'`）；
   - `yamlMarkerBlocks`: 宿主 `application.yml` / `application-local.example.yml` / Nacos `ateng-solid-cloud-system.yaml` 中的 `DOCUMENT_SHARED_CFG`。
2. **注册 `OFFICIAL_EXTENSIONS` 条目 `id: 'document'`**：
   - `requiresExtensions: []`、`requiresServer: true`、`skipProdFiles: false`
   - `anchorsExclusionMarkerIds: ['DOCUMENT_DEP', 'DOCUMENT_CFG', 'DOCUMENT_COMPOSE', 'DOCUMENT_CHUNK', 'DOCUMENT_NGINX']`
   - `anchorsExclusionPatterns: [/ateng\.solid\.ext\.document\./g, /ateng-solid-ext-document/g, /@atengk\/file-viewer-vue/g, /@atengk\/print-vue/g]`
   - `runtimeToggleConfigKeys: ['ateng.solid.ext.document.enabled']`、`runtimeToggleEnvVars: ['SOLID_EXT_DOCUMENT_ENABLED']`
   - `server`：`mavenModules: ['ateng-solid-ext-document']`、`hostDependencies`（`bootstrap` 与 `cloud-system` 的 `DOCUMENT_DEP`）、`gatewayRouteIds: ['solid-ext-document']`、`gatewayExcludePaths: []`、`securityExcludePaths: []`；
   - `adminWeb`：`moduleDirs: ['src/modules/ext-document']`、`packageDependencies: ['@atengk/file-viewer-vue', '@atengk/print-vue']`、`jsMarkerBlocks`（`vite.config.ts` `DOCUMENT_CHUNK`）、`nginxMarkerBlocks`（`default.conf.template` `DOCUMENT_NGINX`）；
   - `adminWebVben`：`moduleDirs: ['apps/web-solid/src/modules/ext-document']`、`cspellWords: ['gotenberg', 'acroform', 'extdoc']`；
   - `e2e`：`extraPaths: ['e2e/src/mocks/gotenberg-mock-server.ts']`；
   - 同步运行 `bash scripts/workspace.sh sync-tools` 并在 `extensions-pruning.test.mjs` 补充单裁与后续与 `ai` 组合裁剪测试。

---

## 8. 分层双轨管理端 1:1 交互规格 (`admin-web` & `admin-web-vben`)

> 自研端路径 `ateng-solid-admin-web/src/modules/ext-document/`；VBen 端路径 `ateng-solid-admin-web-vben/apps/web-solid/src/modules/ext-document/`（严守 `ADR-0010` 零 `@atengk/*` 约束）。两端所有套打、转换、批量打包与 PDF 治理请求均须在单次请求覆写 **`timeout: 60_000`**（匹配网关 `60s` 超时与 Nginx `120s` 读取超时）。

### 8.1 页面骨架：`63000 文档中心`（4 Tab 统一信息架构）

1. **顶部能力提示区**：页面加载即调用 `GET /capabilities` 感知 `pdfConvertAvailable` 与 `asyncBatchAvailable`；未接入 Gotenberg 时显著展示友好静态提示「当前未连接外置文档转换器，Word 套打仅输出 `.docx`，纯 PDF 治理不受影响」，并禁用 `.docx ➔ PDF` 切换开关。
2. **Tab 1 — 文档模板管理**：
   - 列表支持按编码/名称、类型（`WORD_DOCX`/`PDF_FORM`）、状态、来源（本租户/平台共享）筛选；展示修订号 `v{templateRevision}` 与「平台共享」只读徽标；
   - 工具栏与行操作：新建模板（拖拽上传 `<= 5MB`，保存后自动展示逆向抽取的变量 Schema 编辑抽屉支持配置中文标签/类型/`renderKind`/必填/示例值）、覆写模板文件（保留已有字段语义）、一键克隆平台模板、启用/停用、试渲染/套打弹窗（浮动印章/图片仅从受权印章下拉选择 `sealId`；若 `pdfConvertAvailable` 允许勾选一步转 PDF 并附加水印/盖章/加密）、批量套打弹窗（支持表格式动态增删行 + 上传 `.xlsx`/`.csv` 按表头映射；未接 `ext-task-center` 强限 `<= 20` 份；已接开放异步选项 `<= 200` 份并禁用口令输入）。
3. **Tab 2 — 视觉印章库**：
   - 顶部常驻高可见合规提示横幅：**「视觉印章仅用于版式辅助盖章与电子归档标识，不具备《电子签名法》规定的可靠 CA 数字签名法律效力」**；
   - 分为「租户企业公章（`TENANT_PUBLIC`）」与「我的个人签名章（`PERSONAL`）」双视角分组；上传限制 `PNG`/`WEBP` `<= 2MB` 并实时拉取同源 `/seals/{id}/image` 展示缩略图（严格仅本人可见个人章，管理端绝无他人个人章）。
4. **Tab 3 — PDF 治理工作台（可视化坐标拾取 + 固定顺序管道）**：
   - 输入源双模式切换：① 上传新 PDF（`<= 20MB` 自适应三模上传）；② 选择已有未清理 PDF `DocRecord`；
   - 中间主工作区左侧加载单页栅格定位底图（调用 `/pages/{pageNo}/image`），支持翻页、点击画布直接拾取盖章 `(x, y)` 坐标或框选矩形物理涂黑区域 `(x, y, width, height)`；
   - 右侧保护治理编排表单按安全管道顺序展示折叠分组（源口令 ➔ AcroForm 展平 ➔ 物理涂黑脱敏 ➔ 视觉盖章[坐标/关键字/骑缝] ➔ 防泄密物理水印[支持宏变量快捷芯片] ➔ 256-AES 加密保护），底部分离独立「高危：PDF 去密导出」弹窗入口（受 `ext:document:govern:decrypt` 控制并强制二次确认）；
   - 处理完成即刻回显摘要并支持一键进入预览弹窗或下载。
5. **Tab 4 — 生成与治理台账**：
   - 只读台账列表（查询维度：记录号、操作类型、模板/源文件名、状态、保留期、产物状态、创建时间，有 `list-all` 权限可见操作人）；
   - 行动作：同源安全预览（`artifactCleaned === false`）、现签下载（5 分钟短链；跨人记录依据 `canDownload` 即 `download-any` 门控）、二次治理（对有效 PDF 记录直接一键带入 Tab 3）、详情抽屉（展示源与产物 SHA-256、剥离口令后的参数摘要快照及追踪 `traceId`）。

### 8.2 自研端（`admin-web`）特有工程隔离与资产闭环

1. **按需引入 `@atengk/file-viewer-vue`（`U40`）与轻量 `@atengk/print-vue`（`U41`）**：
   - 在预览弹窗使用 `<AtengFileViewer>` 直览同源 `.pdf` 与 `.docx`（`auth: 'auto'`、`maxSizeBytes` 匹配后端限制、`assetBaseUrl: '/file-viewer/'`），结合前端水印警示；
   - 仅在预览弹窗与记录详情接入 `@atengk/print-vue` 默认轻量 `BrowserIframeDriver` 提供即时打印（严禁顶层静态引入 `./pdf` 或 `./lodop` 重型子包）。
2. **`vite.config.ts`、`package.json`、`.gitignore` 与 Nginx 闭环**：
   - `vite.config.ts` 新增 `EXT:DOCUMENT_CHUNK` 拆包围栏（`@atengk/file-viewer-vue`、`@atengk/print-vue`、`@file-viewer/*`、`pdfjs-dist` 返回 `undefined` 随动态路由懒加载，不打入首屏包）；
   - `ateng-solid-admin-web/.gitignore` 追加 `public/file-viewer/`（不把 `cmaps/`、`wasm/` 等三方二进制离线资产提交入 Git 污染代码库）；
   - `ateng-solid-admin-web/package.json` 增设 `"predev"` / `"prebuild"` 脚本（调用 `node node_modules/@atengk/file-viewer-vue/scripts/sync-assets.mjs` 同步至 `public/file-viewer/`），保障本地开发及容器 `Dockerfile` `pnpm run build` 自动打入 `dist/file-viewer/`；
   - `ateng-solid-admin-web/deploy/docker/default.conf.template` 在 `location /` 之前增加 `# === EXT:DOCUMENT_NGINX:START/END ===` 块：
     ```nginx
     # === EXT:DOCUMENT_NGINX:START ===
     location ^~ /file-viewer/ {
       add_header X-Content-Type-Options "nosniff" always;
       add_header X-Frame-Options "SAMEORIGIN" always;
       try_files $uri =404;
     }
     # === EXT:DOCUMENT_NGINX:END ===
     ```

### 8.3 VBen 端（`admin-web-vben`）特有实现规范

- 严守 `ADR-0010` 零 `@atengk/*`：
  - 预览弹窗通过 `requestClient` 以 `responseType: 'blob'` 请求 `/admin/ext/document/records/{id}/preview`（自动携带 `satoken-admin` + `X-Tenant-Id` + 双态 JSON 错误嗅探），校验 MIME 后使用 `URL.createObjectURL(blob)` 喂入受 `SAMEORIGIN` 保护的 `<iframe :src="blobUrl">` 实现 PDF 内联预览与浏览器原生打印（组件卸载或切页立即调用 `URL.revokeObjectURL` 释放内存）；
  - 当扩展未接入 Gotenberg 且记录产物为 `.docx` 或 `.zip` 时，预览弹窗展示友好的「当前格式建议直接下载查看」空态引导按钮与文件摘要。

### 8.4 双轨对称 `data-testid` 契约

| 区域 | 对称 `data-testid` 标识 |
| :--- | :--- |
| **主页面与 Tabs** | `ext-document-page`、`ext-document-tabs`、`ext-document-gotenberg-badge` |
| **模板管理** | `doc-tpl-table`、`doc-tpl-add-btn`、`doc-tpl-drawer`、`doc-tpl-clone-btn-<id>`、`doc-tpl-overwrite-btn-<id>`、`doc-tpl-render-btn-<id>`、`doc-tpl-batch-btn-<id>` |
| **套打与批量弹窗** | `doc-render-dialog`、`doc-render-submit-btn`、`doc-batch-dialog`、`doc-batch-file-upload`、`doc-batch-async-switch` |
| **视觉印章库** | `doc-seal-disclaimer`、`doc-seal-scope-tabs`、`doc-seal-table`、`doc-seal-add-btn`、`doc-seal-drawer`、`doc-seal-preview-img-<id>` |
| **PDF 治理工作台** | `doc-govern-workbench`、`doc-govern-source-tabs`、`doc-govern-upload-input`、`doc-govern-page-canvas`、`doc-govern-execute-btn`、`doc-govern-open-decrypt-btn`、`doc-govern-decrypt-dialog` |
| **台账与预览弹窗** | `doc-record-table`、`doc-record-preview-btn-<id>`、`doc-record-download-btn-<id>`、`doc-record-regovern-btn-<id>`、`doc-preview-dialog` |

---

## 9. 离线零容器 E2E 验收矩阵、裁剪回归与 `T0 ~ T6` 实施工单

### 9.1 离线双态双端黑盒 `e2e/` 验收矩阵（零外网/重型容器依赖）

1. **`ext=off`（纯内核零回归）**：菜单隐藏 `63000 文档中心`、直调 `/admin/ext/document/**` 均未挂载/拒止、核心业务零回归。
2. **`ext=on`（单体 + Cloud 三壳双态 × 自研 + VBen 双端）**：
   - **安全红线对抗**：上传 `.docx` 模板禁用 `SpringEL` 验证 `{{T(java.lang.System)...}}` 原样文本输出不执行；非 `PNG`/`WEBP`（含 SVG 伪装 `.png`）印章拦截（`124011`）；用户 B 无法查询、拉图（`124010`）或盖章调用用户 A 的 `PERSONAL` 印章；普通租户无法编辑/删除平台共享模板（`124006`），可克隆至本租户后编辑覆写递增值 `templateRevision`；
   - **纯 PDF 治理与 `[C24]` 栅格穿透**：通过三模分片上传本地 `<= 20MB` PDF（拦截非 `%PDF-` 魔数 `124013` 与超 50 页 `124014`）➔ 在工作台拉取单页栅格定位底图（Cloud 开启网关加密下直通 `200 image/png`）➔ 一次编排物理涂黑 + 坐标/关键字/骑缝视觉盖章 + 宏文本平铺水印 + 256-AES 加密 ➔ 验证 `ext_doc_record.params_snapshot_json` 与 `sys_oper_log` 零口令明文、产物可读且受口令保护 ➔ 验证无 `govern:decrypt` 权限被拒 `403`，授权后独立去密成功并记录高危日志；
   - **本地 Node Mock Gotenberg 双态转换**：未接 Gotenberg 时禁用一步转 PDF；启动 `e2e/src/mocks/gotenberg-mock-server.ts` 后验证「`.docx` 套打 ➔ Gotenberg 转 PDF ➔ 水印盖章加密」一步成文，并验证 Mock 返回 HTTP `302` 重定向或超限响应时触发 `[B81]` 安全拒止（`124017`）；
   - **批量、预览、清理与 `prod` 守卫**：验证同步批量（`<= 20` 份打包 ZIP，超限 `124018`）、同源 `/preview` 与 `/file-viewer/` 资产（自研端）/`<iframe>` Blob 预览（VBen 端）、`03:55` 调度清理置 `artifact_cleaned = 1`（`410`/`124021`）且 `PERMANENT` 记录完好免疫、以及 `prod` 下合法 CJK 字体/非明文凭据 Gotenberg URL 守卫。
3. **`customize.sh --mode full` 裁剪回归**：
   - 验证独立裁出 `document` 时（当前共享资产 `document` `owners` 中其余扩展 `ai` 尚未落地），`ateng-solid-ext-document`、`ateng-boot-document`、`@atengk/file-viewer-vue`、`@atengk/print-vue`、`DOCUMENT_CHUNK`、`DOCUMENT_NGINX`、`DOCUMENT_COMPOSE` 与 `e2e/src/mocks/gotenberg-mock-server.ts` 100% 净除且全端构建与 ArchUnit 全绿；
   - 同步提供 `resolvePrunedSharedAssets` 针对 `owners: ['ai', 'document']` 的单裁保留/双裁净除单元测试（为 `Spec 10D` 铺垫）。

### 9.2 有序实施工单拆解（Tickets `T0 ~ T6`）

| 顺位 | 工单标题与归属仓 | 前置依赖 | 核心交付物与完成后准入线 |
| :---: | :--- | :---: | :--- |
| **`T0`** | **上游三底座 `B78~B81`/`B67`、`C24`、`U40~U41` 本地联调就绪**（外部三底座） | 无 | **已完成刷新验真**：`ateng-boot-document:1.2.2-SNAPSHOT`、`ateng-boot-storage:1.2.2-SNAPSHOT`、`ateng-cloud-gateway:1.1.2-SNAPSHOT` 与 `@atengk/{file-viewer-vue,print-vue}` 本地 Yalc 已全部在隔离副本无痕安装验真（外部三底座源码保持只读，合入 `main` 前仍须锁回正式版） |
| **`T1`** | **共享内核 `common/spi/document` 与宿主机口令脱敏/守卫**（`ateng-solid-server`） | `T0` | `common` 新增 `io.github.atengk.solid.common.spi.document.*`（枚举/值对象/`SolidDocumentService`/`Noop`/`DocumentCommonAutoConfiguration`）；三壳 `operate-log.default-exclude-params` 追加 7 个 PDF 口令字段；`ArchitectureGuardTest` 与 `ResultCodeSegmentTest` 补齐 `ext-document` 隔离、禁用 `SpringEL` 与 `124000~124999` 守卫 |
| **`T2`** | **`ateng-solid-ext-document` 骨架、Flyway `230` 三表、模板与印章引擎**（`ateng-solid-server`） | `T1` | 新建 `ateng-solid-ext-document` 挂入 `bootstrap` 与 `cloud-system`（`DOCUMENT_DEP` + 共享 `DOCUMENT_SHARED_DEP`）；双库 `ext_document` `V1.0.0` 3 表 + `63000~63012` 种子；`SolidExtDocumentProperties`、`ExtDocumentEnvironmentPostProcessor`（布尔 OR 推导 + 锁死 `spring-el-enabled=false`）、`ExtDocumentProdFailFastGuard`（3 项硬守卫）、`SolidExtensionDescriptor`、`ExtDocumentResultCode`（`124001~124022`）；模板解析/覆写/共享克隆、`TENANT_PUBLIC`/`PERSONAL` 印章防越权隔离、`UserDeletedEvent` 清理及模块 `CONTEXT.md`/`CONTEXT-MAP.md` |
| **`T3`** | **固定治理管道、大 PDF 上传一步消费、批量套打与 `03:55` 清理**（`ateng-solid-server`） | `T2` | 实现 `SolidDocumentService`、6 步固定安全治理管道与独立 `DECRYPT`、Gotenberg 一步转 PDF、大 PDF 三模上传一步消费 + 二次治理、`.xlsx`/`.csv`/JSON 批量套打（同步 `<= 20` + 可选 `SolidAsyncTaskHandler` `<= 200` 禁口令）、零凭据同源 `/preview` + 单页栅格 `/pages/{pageNo}/image`（`DPI <= 150`）+ 5m 下载短链、6 分层前缀 + `03:55` 三档正交清理（含 `B67` 兜底）及全套 H2 MySQL/PG 集成测试 |
| **`T4`** | **Cloud 单路由、Compose 可选 Gotenberg 与 `document` 共享资产裁剪**（`server` + 根仓） | `T2`–`T3` | `cloud-gateway` YAML、Nacos 模板与 `gateway-routes.json` 新增 `solid-ext-document`（`60s`）及网关契约/路由集成测试（验 `[C24]` 栅格穿透）；`deploy/compose/.env.example` 与 `compose*.yaml` 新增 `EXT:DOCUMENT_COMPOSE`（可选 `profiles: ["document-convert"]` 含 `--chromium-disable-routes=true`）；`extensions-manifest.mjs` 新增 `SHARED_FOUNDATION_ASSETS` `document`（`owners: ['ai', 'document']`）与 `OFFICIAL_EXTENSIONS` `document`，运行 `workspace.sh sync-tools` 并落地裁剪单测 |
| **`T5`** | **分层双轨管理端 4 Tab 文档中心与构建资产闭环**（`admin-web` + `admin-web-vben`） | `T3` | 两端对称落地 `modules/ext-document/` 4 Tab（含 `timeout: 60_000`、可视化底图坐标拾取、防泄密声明、独立去密弹层）；自研端接入 `@atengk/file-viewer-vue` + 轻量 `@atengk/print-vue`、配置 `vite.config.ts` `EXT:DOCUMENT_CHUNK`、`package.json` `predev`/`prebuild` 同步 `public/file-viewer/`（写 `.gitignore`）与 Nginx `EXT:DOCUMENT_NGINX`；VBen 端实现零 `@atengk/*` `Blob -> <iframe>` 预览打印；补齐双端 Vitest 单测 |
| **`T6`** | **全栈离线 Mock Gotenberg `e2e/` 验收与四仓文档 1:1 收口**（全仓） | `T4`–`T5` | 新增 `e2e/src/mocks/gotenberg-mock-server.ts` 并落地 `ext=off`、`ext=on`（单体/Cloud × 双端）与 `customize.sh --mode full` 裁剪回归；推送前串行独占 CPU 执行后端与双前端全量门禁；按 [`documentation-specification.md`](../agents/documentation-specification.md) 补齐 `ateng-solid-ext-document/README.md` 与四仓 `llms.txt` |

---

## 10. 领域词汇表定稿锚点（同步沉淀至 `ateng-solid-common/CONTEXT.md`）

> 以下 7 项核心文档领域术语已在本轮 `/grill-with-docs` 访谈定稿并同步落盘至 [`ateng-solid-common/CONTEXT.md`](../../ateng-solid-server/ateng-solid-common/CONTEXT.md)；开发落地时严禁退化或混用 `_Avoid_` 反模式词：

- **文档服务口 (Document Service SPI)**：定义于公共层的纯抽象文档套打、格式转换与 PDF 治理边界（含缺省安全退避空实现），向内核及行业扩展开放无底层库与无 Servlet 依赖的文档生成与保护契约。（_Avoid_: 上游业务模块直接依赖 `ateng-boot-document` 引擎类或跨模块注入文档扩展持久层服务）
- **文档模板 (DocTemplate)**：租户内以不可变编码标识、严格禁用表达式执行引擎并以显式变量元数据绑定表格循环与受权印章引用的标准化 Word 或表单 PDF 套打蓝图，每次覆写文件单调递增修订版本。（_Avoid_: 允许模板内嵌 `SpringEL` 脚本、在模板参数中直接传入外部图片 URL 或原地无痕覆盖版本）
- **平台共享模板 (Platform Shared Template)**：仅由平台默认租户显式标记共享、向业务租户只读开放直接套打消费或一键克隆至本租户二次演进的公共模板资产。（_Avoid_: 允许业务租户直接改删平台原模板，或在非零观察态下将模板标记为平台共享）
- **视觉印章 (Visual Seal)**：按租户企业公章与个人绝对隐私签名章双域隔离托管、仅用于 PDF 版式可视化盖章与视觉归档的透明通道栅格印章资产，显式排除任何法定数字签名效力。（_Avoid_: 法定电子签章、CA 数字签名、允许跨租户共享或由管理员查看代用他人个人印章）
- **固定安全治理管道 (Fixed Security Governance Pipeline)**：按「源口令解开 ➔ 表单展平 ➔ 物理涂黑并剥离元数据 ➔ 视觉盖章 ➔ 防泄密水印 ➔ 256-AES 加密」不可逆拓扑顺序执行的一次性 PDF 保护编排管道，并将移除口令输出明文拆为独立高危去密操作。（_Avoid_: 允许自由重排治理顺序导致涂黑覆损新压印水印、或将高危去密与常规保护混同授权）
- **三档正交归档台账 (Three-Tier Orthogonal Archive Ledger)**：区分试渲染临时件（24h）、常规标准件（7d）与永久归档件的不可变文档处理台账体系，存储产物按层级前缀定时清理且仅标记产物失效，绝不改写历史台账事实，永久归档物理免疫自动清扫。（_Avoid_: 清理过期文件时删除或篡改任务状态，或将永久归档文件存入通用临时清理前缀）
- **零凭据同源预览流 (Token-Free Same-Origin Preview Stream)**：前端仅通过请求头鉴权拉取的同源内联文档响应流或前端本地内存对象流，确保认证令牌与对象存储内部地址永不出现在浏览器地址栏、URL 查询串或跨源外链中。（_Avoid_: 通过 URL Query 参数拼接 `satoken-admin` 供 `<iframe>` 加载预览）
