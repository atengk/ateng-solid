# Phase 2 Wave 3 / P2-2 文档模板套打与 PDF 治理（`ext-document`）三大底座与全端接缝一手调研报告

> **调研基准日**：`2026-12-16`  
> **对应议题**：`ateng-solid` #272（`ext-document` 文档模板套打与 PDF 治理——水印 / 视觉盖章 / 脱敏加密）  
> **各仓当前分支与基线**：
> - `ateng-boot`：`dev` @ `af4e1993`（`ateng-boot/pom.xml` 父版 `1.2.1`；`ateng-solid-server/pom.xml#L62` 消费 `1.2.2-SNAPSHOT`）
> - `ateng-cloud`：`dev` @ `89db00e`（`ateng-solid-server/pom.xml#L63` 消费 `1.1.2-SNAPSHOT`）
> - `ateng-ui`：`dev` @ `239f49c`
> - `ateng-solid`：`dev` @ `0007ccb`
> - `ateng-solid-server`：`dev` @ `bb8988d`
> - `ateng-solid-admin-web`：`dev` @ `7ed92a3`
> - `ateng-solid-admin-web-vben`：`dev` @ `a83976e`
>
> **号段与清单接续基准**（核实 `docs/agents/contracts.md` 与 `docs/specs/foundation-enhancements-checklist.md`）：
> - `ateng-boot` 错码：现已预留/占用至 `67xxx`，**`68001 ~ 68999` 空闲**（`ateng-boot-document` 既有错码占 `57000 ~ 57014`）；
> - `ateng-solid` 业务错码：**`123000 ~ 126999` 空闲**；
> - `ateng-solid` `sys_menu` 确定性种子：**`62000 ~ 65999` 空闲**；
> - `ateng-solid` 扩展 Flyway 执行顺位：**`220+` 空闲**（基于 `ExtensionFlywayConventions.DEFAULT_MODULE_ORDER = 100`）；
> - 底座增强清单现行编号：已登记至 `[B72]` / `[C21]` / `[U37]`，本次接续 **`[B73+]` / `[C22+]` / `[U38+]`**。
>
> **已锁定边界**：明确裁出法定 CA / PKCS#7 密码学数字签名及第三方电子签平台（e 签宝 / 法大大）；Word ➔ PDF 转换坚持外置可选 **Gotenberg**，严禁在 JVM 或服务镜像中捆绑无头 LibreOffice；模板、印章图片与渲染产物直连 `ateng-boot-storage`，与 `ext-file` 零耦合。

---

## 核心调研结论摘要

1. **`ateng-boot-document`（`poi-tl 1.12.2` + `PDFBox 3.0.4`）能力完备度极高，无需新建 `ateng-boot-*` 模块，但存在 4 处高影响底座缺陷需优先补齐**：
   - `WordTemplate` 与 `PdfTemplate` 已覆盖模板变量逆向提取、循环表与浮动印章渲染（含 `ThreadLocal` 确定性清理）、动态宏文本/图片平铺水印、坐标/关键字/骑缝盖章、光栅化物理涂黑脱敏、256-AES 权限加解密、AcroForm 展平及 Gotenberg 外置转换适配器。
   - 一手核查暴露出 4 处底座隐蔽缺口：`DocumentFontResolver` 对独立 `.ttf`/`.otf` 中文字体未启用子集嵌入（`embedSubset=false`），每份输出 PDF 整包嵌入 5~25MB 全量字体；`PdfTemplate` 坐标盖章与骑缝章未做页面 `/Rotate` 坐标变换且关键字盖章缺少 `ignoreCase`；`WordTemplate` 缺乏不可信 `.docx` 模板的 OOXML Zip 炸弹校验、`PdfTemplate` 缺涂黑/水印/拆分最大页数防爆守卫及已加密 PDF 重加密入口；`DocumentConverter` 缺无异常能力探测接口且 Gotenberg 返回体缺 `maxDocumentSize` 上限校验。
2. **`ateng-boot-storage` 已完备支持直连与 `inline`/`attachment` 双态预签名，与 `ext-file` 可实现 100% 解耦**：
   - `S3Driver` 与 `LocalDriver` 的 `getPresignedUrl(PresignedDownloadRequest)` 均已原生透传并签名校验 `responseContentType` 与 `responseContentDisposition`；`StorageFileType` 已覆盖 `pdf`、`docx`/`xlsx`/`pptx`（`ZIP`）、`doc`/`xls`/`ppt`（`OLE2`）及各类栅格图，仅需遵循 `bootstrap`/`cloud-system` 全局 `multipart.max-file-size = 5MB` 上限（超限大 PDF 须走预签名直传或分片代理）。
3. **`C19` 后边缘网关已放行 PDF 与 DOCX，但遗漏 `image/*` 栅格预览流响应**：
   - `GatewayMediaTypeUtils.isBinaryOrStreamingContentType` 已涵盖 `application/pdf` 与 `application/vnd.openxmlformats-officedocument.*`（含 `.docx`），但未覆盖 `image/png`、`image/jpeg`、`image/webp` 等；当调用 `PdfWebUtil.previewImage`（`Content-Disposition: inline`）输出 PDF 页面渲染图穿透启用 `GatewayCryptoFilter` 的网关时，将被误缓冲加密或受 `max-in-memory-size = 2MB` 截断，须补齐 `[C22]`。此外网关全局 `response-timeout = 10s`，新路由 `/admin/ext/document/**` 须配置 `metadata.response-timeout: 60000`。
4. **`@atengk/file-viewer-vue` 与 `@atengk/print-vue` 具备强能力但存在资产同步断层、流式堆溢出与重型依赖静态捆绑**：
   - `@atengk/file-viewer-vue@1.1.1` 在 `sync-assets.mjs` 仅同步 6 个文件，漏同步 `assets.ts` 引用的 `cmaps/`、`wasm/`、`standard_fonts/` 等目录；`fetcher.ts` 默认 `auth: true`（直接请求跨源 S3 预签名短链会触发 CORS 预检失败）且会先将整份远端文件读入内存 `Blob` 后才触发 `sizeGuard` 拦截；`@atengk/print-vue@1.1.1` 在 `usePrint.ts` 顶层静态引入 `jspdf` + `html2canvas` 与 `LodopDriver`，缺乏子路径/按需拆包。
   - 双轨前端当前均尚未接入上述两个 `@atengk/*` 包（VBen 端严守零 `@atengk/*` 约束）：建议管理台全量能力双端对称实现，自研端额外消费 `@atengk/file-viewer-vue`（DOCX/PDF 在线阅览与防复制水印）+ 按需 `@atengk/print-vue`（轻型票据打印），VBen 端坚持浏览器原生 `<iframe>` 预览 PDF（Word 需 Gotenberg 就绪时转 PDF 预览）。
5. **底座模块划分建议**：
   - **建议新建底座模块：`0` 项**（`ateng-boot-document` + `ateng-boot-storage` 已直接承接全部文档与存储原语，无需新建 `ateng-boot`/`ateng-cloud`/`ateng-ui` 模块；`ateng-boot` `68001 ~ 68999` 错码号段保持空闲备用）。
   - **现有模块通用增强**：`ateng-boot` 4 项（`[B73]` ~ `[B76]`，并复用既定存储 TTL 清理能力 `[B64]`）、`ateng-cloud` 1 项（`[C22]`）、`ateng-ui` 3 项（`[U38]` ~ `[U40]`）。

---

## 1. `ateng-boot` 底座一手源码核查

### 1.1 `ateng-boot-document`：自动装配、错码与 `DocumentConverter`

核查 `ateng-boot/pom.xml#L58,#L103-L104,#L331-L341`、`ateng-boot/ateng-boot-bom/pom.xml#L122,#L273-L279` 与 `ateng-boot/ateng-boot-document/pom.xml#L1-L86`：

1. **依赖栈与合规性**：`ateng-boot-document` 声明引入 `ateng-boot-core`、`spring-boot-autoconfigure`、`com.deepoove:poi-tl`（`1.12.2`）与 `org.apache.pdfbox:pdfbox`（`3.0.4`），`jakarta.servlet-api` / `spring-web` / `spring-webmvc` 均为可选依赖；`poi-tl` 与 `PDFBox 3` 均采用 `Apache-2.0` 许可证。
2. **自动装配与默认行为（`AtengDocumentAutoConfiguration.java#L26-L64`）**：
   - 顶层由 `@ConditionalOnProperty(prefix = "ateng.boot.document", name = "enabled", havingValue = "true", matchIfMissing = true)` 控制（即只要类路径存在即默认激活 `WordTemplate`、`PdfTemplate`、`DocumentFontResolver` 与 `DocumentConverter`）。
   - `DocumentProperties.java#L16-L73` 默认配置：`inMemoryThreshold = 10MB`、`maxDocumentSize = 100MB`、`tempDir = ""`（回退 `FileUtil.getAppTempDirectory("ateng-boot-document")`）。
   - `GotenbergConverterConfiguration`（`AtengDocumentAutoConfiguration.java#L37-L53`）仅在 `@ConditionalOnClass(RestClient.class)` 且 `ateng.boot.document.converter.gotenberg.enabled=true` 时注册 `GotenbergDocumentConverter`；否则兜底 `documentConverter()`（`#L60-L64`）注册 `DefaultDocumentConverter`。
   - **启动 Fail-Fast 约束**：`GotenbergDocumentConverter.java#L65-L68` 与 `AtengDocumentAutoConfigurationTest.java#L135-L139` 证实，一旦配置 `gotenberg.enabled=true` 但 `base-url` 为空（或非 `http`/`https` 合法 URI，`#L80-L87`），构造期立即抛出 `IllegalArgumentException` 阻断启动；因此 `ateng-solid` 启动壳必须维持 `gotenberg.enabled: false` 默认值，仅由运维显式注入有效 `SOLID_DOCUMENT_GOTENBERG_URL` 时才激活。
3. **`DocumentConverter` 与 `GotenbergDocumentConverter` 缺口核查**：
   - `DocumentConverter.java#L11-L30` 仅定义 `byte[] docxToPdf(InputStream)` 与 `byte[] htmlToPdf(InputStream)`，**缺少非异常探测方法**（如 `default boolean isAvailable()`）；`DefaultDocumentConverter.java#L17-L32` 直接抛出 `UnsupportedConversionException(DocumentResultCode.UNSUPPORTED_CONVERSION)`（错码 `57004`，见 `DocumentResultCode.java#L1-L94`）。业务层如模板管理台需要向前端返回“当前是否已接入 Gotenberg 转换能力”开关状态，目前只能依赖 `instanceof GotenbergDocumentConverter` 判断或被动捕获 `57004`。
   - `GotenbergDocumentConverter.java#L96-L147` 通过 `DocumentWebHelper.readBytesBounded(sourceStream, maxBytes)`（`#L112`、`DocumentWebHelper.java#L62-L72`）对输入流落实 `maxDocumentSize` 上限保护，并校验 `connectTimeout`（默认 `5s`）与 `readTimeout`（默认 `60s`，`DocumentConverterProperties.java#L15-L52`），**但存在三处工程改进点**：
     1. 收到 Gotenberg 响应 `byte[] pdfBytes`（`#L130-L140`）后**未校验返回 PDF 体积是否超出 `maxDocumentSize`**，仅判空后直接返回；
     2. `createDefaultRestClient`（`#L165-L176`）使用原生 `SimpleClientHttpRequestFactory`，未禁用 HTTP 3xx 自动重定向；
     3. 端点请求体仅提交 `files`（`#L126-L127`），未提供透传 Gotenberg 原生转换参数（如 LibreOffice `nativePageRanges` / `pdfa`，Chromium `landscape` / `emulateMediaType` 等）的选项重载，且输入全部打包为 `ByteArrayResource` 全量驻留内存。

### 1.2 `WordTemplate`：占位符逆向解析、动态表与安全边界

核查 `ateng-boot/ateng-boot-document/src/main/java/io/github/atengk/boot/document/word/WordTemplate.java` 与 `word/policy/FloatingPictureRenderPolicy.java`、`WordTemplateTest.java`：

1. **占位符逆向提取（可直接支撑模板上传字段识别）**：
   - `WordTemplate.java#L364-L418` 提供 `listVariableNames(source)` / `listVariableNames(source, configure)`：编译 `XWPFTemplate` 后递归遍历 `ElementTemplate.getTagName()`、`MetaTemplate.variable()` 与 `BlockTemplate.getStartMark().getTagName()` + 子模板集合，返回去重保序列表（`WordTemplateTest.java#L413-L422` 覆盖普通变量、条件区块 `showSecret`、循环表 `items` 与图片 `seal`）。
2. **预绑定策略与自定义标签注意事项**：
   - `WordTemplate.java#L467-L485` 的 `configureBuilder(boolean enableSpringEl)` 预绑定两类常用策略：① `LoopRowTableRenderPolicy(true)` 绑定至 `"items"`、`"rows"`、`"list"`；② `FloatingPictureRenderPolicy` 绑定至 `"seal"`、`"stamp"`、`"sign"`；同时暴露 `bindLoopRow`、`bindLoopColumn`、`bindFloatingPicture`（`#L503-L554`）。
   - **线程安全保障**：`render` 与 `renderToBytes` 均在外层 `finally` 中调用 `clearFloatingPicturePolicies(configToUse)`（`#L232,#L292,#L556-L565`）清理 `FloatingPictureRenderPolicy` 内部 `ThreadLocal`（`WordTemplateTest.java#L570-L615`），无虚拟线程/线程池污染隐患。
   - **⚠️ 业务集成注意点**：若下游业务模板使用了非预设名称的列表区块（例如 `{{#orderLines}}...{{/orderLines}}`），默认 `Configure` 不会自动套用行循环策略（见 `WordTemplateTest.java#L337` 显式 `.bind("customItems", new LoopRowTableRenderPolicy(true))`）。因此 `ext-document` 必须支持在模板变量元数据中标记循环表/列循环/浮动图字段，并在渲染前动态组装 `ConfigureBuilder`。
3. **SpringEL 安全开关与输入边界**：
   - `DocumentWordProperties.java#L12-L28` 默认 `springElEnabled = false`、`springElStrict = false`（`WordTemplateTest.java#L540-L567` 验证默认状态阻断 `{{T(java.lang.System).getProperty('java.version')}}` 静态类执行）；`resolveInputStream`（`#L609-L747`）使用 `DocumentWebHelper.wrapBoundedInputStream(is, maxBytes)` 防超限并经 `FileUtil.cleanPath` / `FileUtil.resolveSafePath` 防路径穿越。
   - **⚠️ OOXML Zip 炸弹防护空白**：全包 `ateng-boot-document` 源码未显式配置 Apache POI `ZipSecureFile.setMinInflateRatio(...)`、最大解压单条目上限或条目数阈值，仅靠压缩态输入流 `maxDocumentSize`（默认 `100MB`）拦截。若业务允许租户管理员上传 `.docx` 模板（经裁剪后压缩率极高的小文件），在解析编译前须补齐 POI/OOXML 解压膨胀比与 XML 安全防护（`[B75]`）。
4. **Word 水印与保护的合理使用边界**：
   - `WordTemplate.stitch`（`#L854-L938`）支持 `NiceXWPFDocument` 多段拼接；`protect`/`unprotect`（`ReadonlyProtection`）与 `encrypt`/`decrypt`（Agile AES-256 + SHA-512）严格区分（`#L1076-L1369`）。
   - **⚠️ Word 水印局限（`WordTemplate.java#L1399-L1441`）**：`addWatermark` 解析宏文本后仅执行 `headerFooterPolicy.createWatermark(resolvedText)`（`#L1424`），未使用 `WatermarkOptions` 的 `color`/`opacity`/`rotation`/`fontSize`/图片平铺配置，且不支持加密态 DOCX；因此企业套打场景的防泄密平铺水印、视觉公章、骑缝章与只读加密保护应统一在 **Word 转 PDF 之后或直接针对 PDF 产物执行**。

### 1.3 `PdfTemplate` & `DocumentFontResolver`：字体子集缺陷、视觉盖章与涂黑边界

核查 `ateng-boot/ateng-boot-document/src/main/java/io/github/atengk/boot/document/pdf/PdfTemplate.java`、`PdfRedactionSupport.java`、`WatermarkMacroParser.java`、`DocumentFontResolver.java` 及 `pdf/model/*.java`：

1. **🚨 阻断/高优先级性能发现：`DocumentFontResolver` 对 `.ttf`/`.otf` 字体关闭子集嵌入导致 PDF 体积膨胀**：
   - `DocumentFontResolver.java#L102-L119,#L192-L213` 通过 `AtomicReference<ResolvedFont>` + `ReentrantLock` 实现三级 CJK 字体解析：Tier 1 `ateng.boot.document.pdf.font-path`（支持 `classpath:` 与本地文件）➔ Tier 2 扫描 `/usr/share/fonts`、`/usr/local/share/fonts`、`~/.fonts`、`~/.local/share/fonts`（匹配 `preferredFontNames` 列表，默认深度 5）➔ Tier 3 Fail-Fast 抛出 `57003 FONT_NOT_FOUND` 并附 Docker 安装指引（`#L477-L497`）；纯 ASCII 文本走 `HELVETICA` 回退。
   - **核实容器运行镜像**：`ateng-solid-server/deploy/docker/Dockerfile#L10,#L47-L49` 已采用自建运行镜像 `ghcr.io/atengk/openjdk21-jre:21-bookworm`（源码注释明确其已内置中文字体），Linux 生产环境默认可命中 Tier 2。
   - **⚠️ 核心缺陷（`DocumentFontResolver.java#L393-L437`）**：`.ttc` 集合分支（`loadFromTtc#L431`）调用 `PDType0Font.load(document, matched[0], true)` 开启子集嵌入；而独立 `.ttf`/`.otf` 分支（`loadType0Font#L401,#L404`）硬编码传入 **`false`**（`PDType0Font.load(document, ..., false)`）！若容器或自定义字体使用常见开源单文件字体（如思源黑体 `.otf` 或文泉驿微米黑 `.ttf`），每次仅加印十几个中文水印字就会向 PDF 嵌入 **完整 5~25MB 全量字体文件**，引发转换耗时飙升与对象存储空间浪费，必须在 `[B73]` 改为支持子集嵌入（`true`）。
   - 同时，`WatermarkOptions.java#L19-L111` 缺少自定义字体路径配置项（`PdfTemplate.java#L233` 固定传入 `null` 触发全局 `resolveFontForText`）。
2. **防泄密平铺水印与宏解析**：
   - `PdfTemplate.addWatermark`（`#L198-L248`）与 `WatermarkOptions.java` 完整支持文本多行平铺、图片/Logo 平铺、`WatermarkLayer.OVERLAY`/`UNDERLAY`、`skipPages`、`targetPages`、`password`；`WatermarkMacroParser.java#L39-L155` 支持 `#{user.nickname}`、`#{user.username}`、`#{user.phone}`（自动调用 `DesensitizeUtil.mobilePhone` 脱敏）、`#{tenantId}`、`#{traceId}`、`#{now('pattern')}` 与 `#{expr!'default'}` 兜底，已开箱适配多租户审计溯源水印。
3. **⚠️ 视觉盖章/骑缝章旋转页坐标缺陷与关键字大小写限制**：
   - `PdfTemplate.stampCrossPageSeal`（`#L610-L678`）对印章按页数切分后通过 `cs.drawImage(...)` 压印；`drawStampImageOnPage`（`#L1089-L1100`，供坐标盖章 `addImageStamp` 与关键字盖章 `stampAtKeyword#L897` 复用）同样直接 `cs.drawImage(...)`。两者**均未调用 `PdfRedactionSupport.applyVisualCoordinateTransform`**（而 `addWatermark` 与页码绘制已做 `CropBox` + `rotation` 变换），导致存在 `90°`/`180°`/`270°` 页面旋转的扫描合同/横向文档在压印视觉印章或骑缝章时发生方向倒置或位置偏移（`[B74]`）。
   - `KeywordStampOptions.java#L22-L91` 支持 `FIRST`/`LAST`/`ALL`、`offsetX`/`offsetY`、`targetPages`、`failIfNotFound`（默认 `true`，错码 `KEYWORD_NOT_FOUND`），但未提供 `ignoreCase` 开关（`stampAtKeyword#L876-L877` 写死区分大小写），对比 `RedactOptions.java#L75-L78` 存在设计不对称（`[B74]`）。
4. **物理涂黑脱敏（Redaction）、安全加密与防爆缺失**：
   - `PdfTemplate.redact` + `PdfRedactionSupport.java#L213-L301`（`RedactOptions` + `RedactArea`）对命中页以 `redactionDpi = 200.0f` 光栅化 ➔ `Graphics2D.fillRect` 绘制不可逆色块 ➔ 清理 `page.setAnnotations(Collections.emptyList())`（`#L294`）➔ `AppendMode.OVERWRITE` 重写内容流并保留未命中页矢量精度。
   - **安全/防爆缺口（`[B75]`）**：① `defaultMaxRenderPages = 50` 仅守卫 `renderAllPagesToBytes`（`PdfTemplate.java#L3333-L3337`），`redact`（整页高 DPI 光栅化与 PNG 编码最耗内存）、`addWatermark`、`stampCrossPageSeal`、`split`/`merge` 均**无最大页数守卫**；② `AppendMode.OVERWRITE` 仅替换页面 `/Contents`，原页面 `/Resources` 残留字体/图片子对象及文档级 `PDDocumentInformation`/XMP 元数据未剥离；③ `PdfTemplate.protect`（`#L2495-L2526`）调用单参 `loadDocument(source)` 且 `SecurityOptions.java#L20-L98` 缺少源文档 `password` 字段，无法对已设打开口令或管理口令的 PDF 执行权限重锁。

### 1.4 直连 `ateng-boot-storage` 与 Web 流式输出工具核查

1. **魔数安全与零耦合 `ext-file`**：
   - `ateng-boot-storage` 的 `StorageFileType.java#L17-L34` 已包含 `PNG`/`JPEG`/`GIF`/`WEBP`/`BMP`、`PDF`（`application/pdf`）、`ZIP`（覆盖 `docx`/`xlsx`/`pptx`）、`OLE2`（覆盖 `doc`/`xls`/`ppt`）。`ateng-solid-bootstrap/application.yml#L308-L311` 与 `cloud-system/application.yml#L367-L370` 均已开启 `ateng.boot.storage.guard`（`strict-magic-check: true`、`max-file-size: 500MB`）。
   - 参考 `ExtFileSecurityGuard.java#L25-L112`，`ext-document` 仅需实例化独立局部 `StorageGuard`（放行 `.docx`/`.pdf` 及印章图 `.png`/`.jpg`/`.webp` 并拦截伪装 HTML/SVG/XML/可执行载荷），模板文件、视觉印章图与治理产物直接通过 `StorageOperations` 读写，**无需引用 `ext-file` 模块或共享其数据库表**。
2. **`inline` 预览与 `attachment` 下载预签名支持核实**：
   - `S3Driver.java#L1230-L1256`、`LocalDriver.java#L682-L718` 与 `LocalStorageDownloadController.java#L169-L188` 均已完整实现 `PresignedDownloadRequest` 的 `responseContentType` 与 `responseContentDisposition` 透传、HMAC-SHA256 签名防篡改与 `\r`/`\n` CRLF 防注入，可直接签发 `inline` 预签名链接用于内联 PDF 展示或 `attachment` 下载链接。
3. **Web 响应工具与上传体积限制**：
   - `WordWebUtil.java#L33-L100` 与 `PdfWebUtil.java#L31-L52,#L78-L99,#L186-L251` 遵循 RFC 6266 / RFC 5987 UTF-8 文件名编码，并已区分 `download`（`attachment`）、`preview`（`inline`）与 `previewImage`（自动识别 `.png`/`.jpg`/`.webp` 等 MIME + `inline`）。
   - 注意：`ateng-solid-bootstrap/application.yml#L38-L40` 与 `cloud-system/application.yml#L38-L40` 设定了全局 `spring.servlet.multipart.max-file-size: 5MB`、`max-request-size: 10MB`；普通 `.docx` 模板与印章图可直走 Multipart 上传，但若 PDF 治理工作台需支持上传 `>5MB`（如 20~100MB）外部 PDF 原件，必须复用预签名直传 S3 或应用层流式分片代理模式。

---

## 2. `ateng-cloud` 与网关层一手源码核查

核查 `ateng-cloud/ateng-cloud-gateway` 与 `ateng-solid-server/ateng-solid-cloud/ateng-solid-cloud-gateway`：

1. **`C19` 流式穿透覆盖与 `image/*` 遗漏点（`[C22]`）**：
   - `GatewayMediaTypeUtils.java#L36-L87` 在 `C19` 后严格拒绝通配符绕过，已精准放行：`multipart/*`、`*octet-stream*`、`*event-stream*`、`application/vnd.openxmlformats-officedocument.*`（**已完整覆盖 `.docx` 导出流**）、`application/vnd.ms-excel`、`application/zip`、`application/x-zip-compressed` 与 **`application/pdf`**；同时通过 `isAttachmentDisposition` 放行 `Content-Disposition: attachment`。
   - **遗漏项暴露**：`isBinaryOrStreamingContentType` **未涵盖常见栅格图像类型（`image/png`、`image/jpeg`、`image/gif`、`image/webp`、`image/bmp`）及 `application/msword`**。由于 `PdfWebUtil.previewImage(..., inline=true)` 下发 `Content-Disposition: inline`（`isAttachmentDisposition` 返回 `false`），一旦网关开启 `GatewayCryptoFilter` 出站加密（默认 `max-in-memory-size = 2MB`，`AtengGatewayCryptoProperties.java#L49`、`ateng-solid-cloud-gateway/application.yml#L250`），PDF 页面渲染预览图或印章内联图流将被当作 JSON 缓冲/加密甚至 OOM 截断！必须在 `[C22]` 精准放行非通配且非脚本的常见栅格图片 MIME（规避 `image/*` 通配及高危 `image/svg+xml`）与 `application/msword`。
2. **网关超时、`SAMEORIGIN` 响应头与预签名下载路径**：
   - `ateng-solid-cloud-gateway/src/main/resources/application.yml` 全局 `connect-timeout: 3s`、`response-timeout: 10s`（`#L248-L249`）、`max-in-memory-size: 2MB`（`#L250`）。
   - `solid-storage-local`（`Path=/storage/local/download`）已配置 `metadata.response-timeout: 60000`（`GatewayYamlBaselineTest.java#L58-L63`）并位于 `security.exclude-paths`（`application.yml#L300`）。
   - `security-headers` 开启 `content-type-options: nosniff` 与 `frame-options: SAMEORIGIN`（`application.yml#L274-L279`、`AtengGatewaySecurityHeadersProperties.java#L24`），与双前端 Nginx `X-Frame-Options "SAMEORIGIN"` 对齐，同源内嵌 `<iframe>` PDF 预览完全兼容。
   - **新路由装配要求**：Word 转 PDF（经 Gotenberg）、百页文档水印或脱敏操作耗时可能超过 `10s`，后续在 `ateng-solid-cloud-gateway/src/main/resources/application.yml` 与 `deploy/nacos/gateway-routes.json` 新增 `solid-ext-document`（`Path=/admin/ext/document/**`）时，须参照 `solid-ext-task-center`（`#L153-L160`）与 `solid-ext-workflow`（`#L191-L198`）显式声明 `metadata.response-timeout: 60000`。

---

## 3. `ateng-ui` 与双轨前端核查

### 3.1 `@atengk/file-viewer-vue@1.1.1`：底层依赖、资产寻址与流式安全拦截

核查 `ateng-ui/packages/file-viewer-vue` 源码：

1. **底层渲染核与 Worker 资产依赖**：
   - `package.json#L38-L41` 封装 `@file-viewer/core@^3.2.2`、`@file-viewer/preset-office@^3.2.2`、`@file-viewer/renderer-text@^3.2.2`、`@file-viewer/vue3@^3.2.2`；`vite.config.ts#L33-L39` 将后两者设为 external。
   - **⚠️ 静态资产同步与 Nginx 回退隐患（`[U38]`）**：`src/utils/assets.ts#L41-L47,#L147-L195` 提供三级解析（`assetBaseUrl` ➔ `configureFileViewer` ➔ 默认 `'local'` `/file-viewer/` 或 `'cdn'`），其中 `createTieredAssetOptions`（`#L154-L174`）配置 PDF 加载 `pdf.worker.js`、`cmaps/`、`wasm/`、`standard_fonts/`、`fonts/cjk/`，PPT 加载 `pptx.module.js`、`ppt-native.wasm`、`ppt-font-cjk.otf`；但 `scripts/sync-assets.mjs#L111-L183` 当前**仅拷贝 `docx.worker.js`、`jszip.min.js`、`pptx.worker.js`、`ppt-native.wasm`、`sheet.worker.js`、`pdf.worker.js` 共 6 个单文件**，遗漏了 `cmaps/`、`wasm/`、`standard_fonts/` 等关键目录（遇到非嵌入字体 PDF 或特定 CJK CMap 时将发起缺失请求）。更致命的是，宿主管端 `default.conf.template#L175-L181` 的 `location /` 默认 `try_files $uri $uri/ /index.html`，任何缺失的 `/file-viewer/*` 文件都会返回 HTTP `200 text/html` 并在 `X-Content-Type-Options: nosniff`（`#L177`）下导致 Worker 启动失败。若自研端引入该包，除补全底座 `[U38]` 外，还须在 Nginx 增配 `location ^~ /file-viewer/ { try_files $uri =404; ... }`。
2. **⚠️ 鉴权头与流式大小拦截缺陷（`[U39]`）**：
   - **CORS/预签名短链冲突**：`src/utils/fetcher.ts#L83-L105` 与 `AtengFileViewerDialog.vue#L55` 默认 `auth = true`，自动注入 `authManager.getHeaders()`（`satoken-admin` 等）到 `GET` 请求；若直接传入跨源 S3 预签名 URL 且业务层漏传 `:auth="false"`，浏览器将发送 CORS Preflight 预检而失败（同时跨源暴露会话头风险高）。
   - **大文件先全量进堆后拦截**：`AtengFileViewer.vue#L475-L504` 在 `await fetchRemoteFileStream(...)` **将整个文件流读入 `chunks` 并构造完整内存 `Blob` 后，才执行 `isFileSizeExceeded(result.file.size, limit)`（默认 100MB）校验**；`fetcher.ts#L139-L174` 既未在拿到 `Content-Length` 响应头时提前拒收，也未在流式读取累计 `loaded > limit` 时中止 `AbortController`，大 PDF 仍有前端标签页内存飙升风险。
   - **正面能力**：`fetcher.ts#L111-L135` 已对齐 ADR-0004 双态 JSON 异常解析（可在 HTTP 200/4xx 下把 `application/json` 错误体还原为携带 `traceId` 的 `BusinessException`）；`diagnostic.ts#L17-L65` 内置加密文档输入密码重解、早期 `.doc/.xls/.ppt` 提示等 5 类结构化诊断。
3. **前端水印与 DLP 防护定位**：
   - `watermark.ts#L174-L263` 使用 `data:image/svg+xml` SVG 背景叠加 `MutationObserver` 防 DOM 摘除/改样式；`dlp.ts#L45-L100` 拦截 `Ctrl/Cmd+S`、`Ctrl/Cmd+P` 及复制事件。若后续部署启用严格 CSP，须放行 `worker-src 'self' blob:`、`img-src 'self' data: blob:` 与 `script-src 'self' 'wasm-unsafe-eval'`；同时业务规范须明确前端水印与 DLP 仅防普通用户截图误操作，真正防泄密必须依赖后端 `PdfTemplate` 物理水印与 256-AES 权限保护。

### 3.2 `@atengk/print-vue@1.1.1`：驱动架构与拆包隔离

核查 `ateng-ui/packages/print-vue` 源码：

1. **驱动矩阵与印章控件**：支持 `AtengPrintSheet`、`AtengPrintSeal` 等精准套打/票据排版组件与三大驱动：`BrowserIframeDriver`（同源 iframe 样式收割打印）、`PdfExportDriver`（基于 `html2canvas@^1.4.1` + `jspdf@^2.5.2`，`PdfExportDriver.ts#L11-L12`）、`LodopDriver`（`LodopDriver.ts#L264-L288` 探测 `127.0.0.1:{8443,8000,18000}/CLodopfuncs.js`，支持 `fallbackToBrowser`）。
2. **🚨 打包体量与依赖隔离缺陷（`[U40]`）**：
   - `package.json#L9-L16` 仅配置 `.` 与 `./style.css` 两个导出入口；`src/index.ts#L96-L109` 顶层导出全量驱动与 `usePrint`；而 `src/composables/usePrint.ts#L12-L35` 在模块顶层**同步静态 `import` 并立即实例化 `new PdfExportDriver()` 与 `new LodopDriver()`**！
   - 后果：即便仅需按需引入局部表单打印或只依赖浏览器原生打印，主构建包也会把 `jspdf`、`html2canvas`（重型依赖）与 `LodopDriver` 一并打入，且 `ateng-solid-admin-web/vite.config.ts#L210-L212` 默认将全部 `@atengk/*` 合并入 `vendor-ateng-ui`。引入自研端时除需推动底座 `[U40]` 改为按需动态 `import()` / 子路径导出外，还须在 `ateng-solid-admin-web/vite.config.ts` 中参照 `WORKFLOW_CHUNK`（`#L200-L209`）为 `@atengk/file-viewer-vue`、`@atengk/print-vue` 及其重型子包配置 `DOCUMENT_CHUNK` 独立拆包边界（`return undefined` 让 Vite 随动态路由按需加载）。
3. **工程定位收敛**：`ext-document` 的正式模板套打（合同/证明/报表导出）由后端 `WordTemplate` / `PdfTemplate` 保证确定性版式与防篡改治理；`@atengk/print-vue` 仅作为自研端可选“轻型表单/套打单据本地即时打印”辅助能力，避免全量强依赖 `Lodop` 外设环境。

### 3.3 双轨管理端现状与落地策略

1. **现状盘点**：
   - `ateng-solid-admin-web/package.json#L25-L42` **尚未引入 `@atengk/file-viewer-vue` 与 `@atengk/print-vue`**；当前 `ext-file` 预览（`ExtFilePreviewDialog.vue#L194-L219`）仅使用原生 `<img>`、`<iframe>` 与 `<pre>`。请求层 `src/utils/http.ts#L6,#L225,#L253` 已对接 `@atengk/core` `checkBlobForJsonError` 双态错误识别，但默认 `VITE_API_TIMEOUT` 为 `15_000ms`（`#L197`），高耗时文档渲染下载接口必须在 API 调用局部覆盖超时（例如 `60_000ms`），以匹配 Nginx `/admin/` 代理的 `120s` 读取超时（`default.conf.template#L108-L109`）。
   - `ateng-solid-admin-web-vben/apps/web-solid/package.json#L28-L51` 严守**零 `@atengk/*` 依赖**，现行 `ext-file` 预览（`ext-file-preview-modal.vue#L150-L250`）同样采用获取 `inline` 链接后内嵌 `<iframe>` 渲染 PDF；`src/api/request.ts#L174-L215,#L390-L433` 与 `download.ts#L80-L165` 已内置完整的 Blob-JSON 双态嗅探与安全下载能力。
2. **双轨收敛策略**：
   - **治理与管理能力双端 100% 对等**：Word 模板台账与占位符映射预览、视觉印章库管理、PDF 治理（水印/视觉盖章/骑缝章/关键词盖章/物理涂黑/权限加密）在线工作台与执行记录审计、生成结果 PDF 同源原生预览与下载，均在 `admin-web` 与 `admin-web-vben` 对齐实现。
   - **前端组件分层**：仅 `admin-web` 可选挂载 `@atengk/file-viewer-vue`（补齐 `.docx` 在线预览、PDF 大纲与前端水印防护）及按需拆包的 `@atengk/print-vue`；`admin-web-vben` 坚持浏览器原生 `<iframe>` 预览 PDF（未接入 Gotenberg 时对 `.docx` 产物提供下载与能力未就绪引导）。

---

## 4. `ateng-solid-server` 架构接缝与裁剪围栏核查

### 4.1 `SHARED_FOUNDATION_ASSETS` 与 `ateng-boot-document` 共享策略

1. **当前依赖图谱实证**：
   - 核查 `ateng-boot/ateng-boot-ai/pom.xml#L34-L38`：`ateng-boot-ai` 对 `ateng-boot-document` 声明为 `<optional>true</optional>`（Java 源码尚未直接调用）；
   - `ateng-solid-server` 全仓（`pom.xml`、`bootstrap/pom.xml`、`cloud-system/pom.xml`）当前既无 `ext-ai`，也未引入 `ateng-boot-document`。
2. **裁剪机制（`scripts/customize/extensions-manifest.mjs#L82-L188,#L2099-L2114`）**：
   - `SHARED_FOUNDATION_ASSETS` 与 `resolvePrunedSharedAssets` **已内置完整的 `owners` 引用计数净除能力**（参考 `realtime` 的 `owners: ['notice', 'screen']` 与 `sms-mail` 的 `owners: ['auth-otp', 'message']`）：仅当 `owners` 数组中全部拥有者均被裁剪时，才移除 `hostDependencies`、`yamlMarkerBlocks` 及禁止锚点扫描规则。
   - **推荐落位**：若本期仅 `ext-document` 消费 `ateng-boot-document`，最干净的方式是由 `ateng-solid-ext-document/pom.xml` 直接依赖 `ateng-boot-document`（不放在启动壳直连依赖中），通过 `DOCUMENT_DEP` 围栏注入 `ateng-solid-bootstrap` 与 `ateng-solid-cloud-system`；若未来 `ext-ai` 需共同消费 `ateng-boot-document` 或需在宿主 YAML 抽取公共 `ateng.boot.document.*` 围栏，再将共享片段迁入 `SHARED_FOUNDATION_ASSETS`（`owners: ['document', 'ai']` + `DOCUMENT_SHARED_CFG`），彻底杜绝单裁其一误删底座依赖的风险。

### 4.2 外置可选 Gotenberg 与容器编排围栏

核查 `deploy/compose/compose.yaml`、`compose.cloud.yaml`、`.env.example` 与 `ateng-solid-server/deploy/docker/Dockerfile`、`scripts/customize/adapters/server.mjs#L282-L365`：

1. **基础镜像纯净性**：`ateng-solid-server/deploy/docker/Dockerfile#L10,#L47-L68` 仅基于 `openjdk21-jre:21-bookworm` 构建单应用 FAT JAR，与“严禁捆绑 LibreOffice”完全契合。
2. **容器编排可选围栏现状**：
   - 当前 `compose.yaml` 与 `compose.cloud.yaml` 遵循“单应用容器边界（外置中间件通过 `.env` 注入）”，`extensions-manifest.mjs#L52-L55,#L202` 与 `server.mjs#L295-L349` 已支持按扩展 `compose.markerIds`（`# === EXT:<MARKER>:START ===`）自动剔除 `compose.yaml`、`compose.cloud.yaml` 与 `.env.example` 中的环境变量与配置片段。
   - 后续接入可选 Gotenberg 时，可在 `.env.example`（含根仓与 `server/deploy/compose/` 同步模板）通过 `# === EXT:DOCUMENT_COMPOSE:START ===` 暴露 `SOLID_EXT_DOCUMENT_ENABLED=false`、`SOLID_DOCUMENT_GOTENBERG_ENABLED=false`、`SOLID_DOCUMENT_GOTENBERG_URL=`；若决定在 Compose 中内置可选服务，应绑定 Docker Compose `profiles: ["document-convert"]` 防止默认拖起重型 Chromium/LibreOffice 容器。

### 4.3 `ateng-solid-common` 轻量文档 SPI 与 `cloud-system` 双装配边界

1. **`common` 零耦合 SPI 模式**：`ateng-solid-common/pom.xml#L17-L53` 仅依赖 `ateng-boot-core` 与 `jakarta.validation-api`，严禁引入 `ateng-boot-document` 或 `jakarta.servlet`。可参照 `TaskCommonAutoConfiguration.java#L15-L28` 与 `SolidAsyncTaskSubmitter.java#L9-L27` 模式，在 `ateng-solid-common` 预留轻量 `SolidDocumentRenderService` SPI + `NoopSolidDocumentRenderService` + `DocumentCommonAutoConfiguration`（入参/返参仅使用基本类型、`byte[]`、`Map` 与 `Serializable` 值对象），供后续业务扩展（如 `ext-workflow` 归档成文或业务导出单据）在不强依赖 `ext-document` 的前提下调用，且遵循 `ArchitectureGuardTest` 全部红线。
2. **双装配与 Flyway / ArchUnit 守卫**：
   - `ateng-solid-ext-document` 仅装配进 `ateng-solid-bootstrap`（单体）与 `ateng-solid-cloud-system`（Cloud 系统壳），`ateng-solid-cloud-auth` 无需引入；
   - Flyway 独立迁移表 `flyway_schema_history_ext_document`、路径 `classpath:db/migration/ext_document/{vendor}`、执行顺位 **`220`**（遵循 `ExtensionFlywayConventions.java#L18-L35`）；
   - `ArchitectureGuardTest` 严禁非 Web 包出现 `jakarta.servlet`，故 `ext-document` 内部渲染/治理 `service`/`support` 层必须以纯流/字节/`StorageOperations` 交互，仅 Controller 层使用 `StreamingResponseBody` 或委托 `WordWebUtil` / `PdfWebUtil` 输出响应。

---

## 5. 三大底座（`ateng-boot` / `ateng-cloud` / `ateng-ui`）缺口清单

> 编号延续 `docs/specs/foundation-enhancements-checklist.md`（现行至 `[B72]` / `[C21]` / `[U37]`）。遵循 **Zero Workaround, Lock on `main`** 原则：所有增强均保持 100% 向后兼容，严禁写入任何 `ateng-solid` 专属表名、路径或租户默认值。

### 5.1 `ateng-boot` 缺口清单

#### A. 建议新建底座模块（`0` 项）

- **评估结论**：**不建议**为 `ext-document` 新建独立 `ateng-boot-*` 模块（`ateng-boot` 错码号段 `68001 ~ 68999` 保持空闲备用）。`ateng-boot-document` 与 `ateng-boot-storage` 已经涵盖 Word 套打、PDF 治理、CJK 字体解析、Gotenberg 适配与对象存储直连；`ext-document` 的增量价值在于业务侧模板台账、印章素材库、租户治理策略审计、鉴权与可选任务对接。

#### B. 现有模块通用增强（4 项：`[B73]` ~ `[B76]`；另依赖既有存储 TTL 清理能力 `[B64]`）

| 拟定编号 | 所属模块 | 源码缺口锚点 | 期望通用增强（100% 向后兼容） | 严格排除的上层业务逻辑 |
| :--- | :--- | :--- | :--- | :--- |
| **`[B73]`** | **`ateng-boot-document`** | `DocumentFontResolver.java#L393-L437`<br/>`WatermarkOptions.java#L19-L111`<br/>`PdfTemplate.java#L233` | **【极高优先级 / 性能必改】** 修复独立 `.ttf`/`.otf` 中文字体输出体积膨胀缺陷：<br/>1. `DocumentFontResolver.loadType0Font`（`#L401,#L404`）将 `PDType0Font.load` 的 `embedSubset` 从硬编码 `false` 修复为 `true`（与 `.ttc` 分支 `#L431` 保持一致），或提供全局配置项默认开启子集嵌入，消除每页加印水印/表单整包塞入 5~25MB CJK 字体的问题；<br/>2. `WatermarkOptions` 新增可选 `customFontPath` 字段并在 `PdfTemplate#L233` 透传给 `resolveFontForText`。 | 不含业务默认字体文件捆绑（`openjdk21-jre` 镜像已有系统字体）、不含租户水印文案模板。 |
| **`[B74]`** | **`ateng-boot-document`** | `PdfTemplate.java#L610-L678,L876-L877,L1089-L1100`<br/>`KeywordStampOptions.java#L22-L91` | **【高优先级 / 视觉正确性】** 补齐旋转页面盖章坐标变换与关键字大小写控制：<br/>1. `drawStampImageOnPage`（`#L1089-L1100`）与 `stampCrossPageSeal`（`#L610-L678`）对齐 `PdfRedactionSupport.applyVisualCoordinateTransform` / 水印与页码逻辑，正确处理 `CropBox` 及 `90°/180°/270°` 页面 `/Rotate` 变换，防止横向扫描件盖章与骑缝章错位；<br/>2. `KeywordStampOptions` 增加 `ignoreCase` 布尔开关（默认 `false` 保持向后兼容），在 `stampAtKeyword`（`#L876-L877`）调用支持忽略大小写的文本定位重载。 | 不含电子印章业务审批流、不含 CA/PKCS#7 密码学签章。 |
| **`[B75]`** | **`ateng-boot-document`** | `WordTemplate.java#L609-L747`<br/>`PdfTemplate.java#L198-L248,L568-L680,L934-L978,L2495-L2526`<br/>`SecurityOptions.java#L20-L98` | **【高优先级 / 安全防爆】** 强化不可信模板解析与大 PDF 操作防 OOM 防线：<br/>1. `WordTemplate` 在读取/编译用户上传 `.docx` 前支持可配置 OOXML Zip 炸弹守卫（POI `ZipSecureFile` 最小膨胀率/单条目体积阈值与安全提示转译，防小压缩包解压耗尽 JVM 堆内存）；<br/>2. `PdfTemplate` 的 `redact`、`addWatermark`、`stampCrossPageSeal`、`split`/`merge` 补齐最大页数上限保护（复用 `DocumentPdfProperties.defaultMaxRenderPages` 或配置保护阈值）；<br/>3. `SecurityOptions` 新增可选源文档打开口令 `password` 字段供 `PdfTemplate.protect`（`#L2500`）重加密已设密码的 PDF；`RedactOptions` 评估增加可选剥离文档元信息（Info/XMP）选项。 | 不含扩展模块上传大小策略（如 5MB/50MB）、不含多租户存储配额。 |
| **`[B76]`** | **`ateng-boot-document`** | `DocumentConverter.java#L11-L30`<br/>`DefaultDocumentConverter.java#L17-L32`<br/>`GotenbergDocumentConverter.java#L96-L176` | **【中优先级 / SPI 稳健性】** 增强外置文档转换适配契约：<br/>1. `DocumentConverter` 新增 `default boolean isAvailable() { return true; }`（`DefaultDocumentConverter` 覆写返回 `false`），支持业务层零异常探测 Word 转 PDF 能力是否可用；<br/>2. `GotenbergDocumentConverter.executeMultipartConvert` 对 Gotenberg 返回的 `pdfBytes`（`#L130-L140`）补充 `maxDocumentSize` 上限保护，禁用默认 `RestClient` 的 HTTP 重定向，并新增携带可选转换参数的重载（如页码范围、横向、PDF/A）。 | 不含容器编排启停、不含业务级转换排队与重试表。 |

> **注**：渲染临时产物与过期导出件的按前缀 TTL 自动清理，直接协同复用既有待落地项 **`[B64]`（`ateng-boot-storage` 通用前缀过期清理调度器）**，本表不再重复立项。

---

### 5.2 `ateng-cloud` 缺口清单

#### A. 建议新建底座模块（`0` 项）

- 无需新建 `ateng-cloud-*` 模块。

#### B. 现有模块通用增强（1 项：`[C22]`）

| 拟定编号 | 所属模块 | 源码缺口锚点 | 期望通用增强（100% 向后兼容） | 严格排除的上层业务逻辑 |
| :--- | :--- | :--- | :--- | :--- |
| **`[C22]`** | **`ateng-cloud-gateway`** | `GatewayMediaTypeUtils.java#L36-L72` | **【中/高优先级】** 继 `C19` 已覆盖 `application/pdf` 与 `application/vnd.openxmlformats-officedocument.*` 后，在 `isBinaryOrStreamingContentType` 中补全内联图像预览与传统 Word 文档媒体类型放行（精准枚举 `image/png`、`image/jpeg`、`image/gif`、`image/webp`、`image/bmp` 与 `application/msword`，继续严禁 `image/*` 通配与脚本型 `image/svg+xml` 盲目绕过），保障 `PdfWebUtil.previewImage(..., inline=true)` 穿透启用了 `GatewayCryptoFilter` 的网关不被缓冲加密或受 `2MB` `max-in-memory-size` 截断。 | 不含 `/admin/ext/document/**` 专属路由硬编码（路由归 `ateng-solid-cloud-gateway` 与 Nacos 配置维护）。 |

---

### 5.3 `ateng-ui` 缺口清单

#### A. 建议新建底座包（`0` 项）

- 无需新建 `@atengk/*` npm 包。

#### B. 现有包通用增强（3 项：`[U38]` ~ `[U40]`）

| 拟定编号 | 所属包 | 源码缺口锚点 | 期望通用增强（100% 向后兼容） | 严格排除的上层业务逻辑 |
| :--- | :--- | :--- | :--- | :--- |
| **`[U38]`** | **`@atengk/file-viewer-vue`** | `scripts/sync-assets.mjs#L111-L183`<br/>`src/utils/assets.ts#L153-L174` | **【高优先级 / 离线可靠性】** 修复静态离线资产同步清单与运行时寻址不一致问题：<br/>补齐 `sync-assets.mjs` 对 PDF.js 必需的 `cmaps/`、`wasm/`、`standard_fonts/` 目录及按需字体资源同步，消除 `assets.ts` 声明路径在宿主管端缺失导致的 CJK PDF 乱码与 Nginx SPA fallback 触发 Worker MIME 报错风险。 | 不含宿主 Nginx 配置文件修改（宿主自行添加 `location ^~ /file-viewer/`）、不含 CDN 私有域名写死。 |
| **`[U39]`** | **`@atengk/file-viewer-vue`** | `src/utils/fetcher.ts#L83-L180`<br/>`src/components/AtengFileViewer.vue#L475-L504` | **【中/高优先级】** 优化大文件前哨中断与跨源预签名鉴权策略：<br/>1. `fetchRemoteFileStream` 接收可选 `maxSizeBytes` 参数，在读取 `Content-Length` 响应头及流式 `reader.read()` 累加字节越限时立即中止 `AbortController` 并通知 `sizeGuard`，避免整份超大文件读进内存 `Blob` 后才做拦截；<br/>2. 增强 `auth` 策略支持按同源判定（如 `'auto'` 模式：同源自动附带 `authManager.getHeaders()`，跨源 URL 自动剥离避免破坏 S3 预签名短链 CORS 预检），保持 `boolean` 向后兼容。 | 不含 `satoken-admin` 名称硬编码、不含后端预签名刷新 API 调用。 |
| **`[U40]`** | **`@atengk/print-vue`** | `package.json#L9-L16`<br/>`src/index.ts#L96-L109`<br/>`src/composables/usePrint.ts#L12-L35` | **【中优先级 / 性能优化】** 拆包隔离重型 PDF 导出与本地 C-Lodop 驱动：<br/>改造 `usePrint.ts` 顶层静态 `import` 与立即实例化的 `PdfExportDriver`（`jspdf` + `html2canvas`）及 `LodopDriver`，转为按需动态 `import()` 或补齐 `package.json` 子路径导出（如 `./lodop`、`./pdf`），避免仅引入基础单据组件或浏览器打印时把重型 PDF 导出库静态捆绑进主包。 | 不含业务套打模板字段绑定或具体打印机资产台账。 |

---

## 6. 留待下游 Grilling 拍板的关键决策点

以下 8 项核心架构与产品边界决策须在进入 Spec 与编码前由下游 Grilling 会话拍板：

1. **决策点 1：外置可选 Gotenberg 缺失时的服务边界与串联方式**
   - 核实确认未启用 `gotenberg.enabled=true` 时 `DefaultDocumentConverter` 会抛 `57004`；建议拍板：未接入 Gotenberg 时**禁用“Word 模板转 PDF / 浏览器转图预览”按钮并由 `isAvailable()` 明确提示仅支持 `.docx` 下载（自研端仍可用 `@atengk/file-viewer-vue` 原生直览 `.docx`）**，而纯 PDF 治理功能（水印/视觉盖章/骑缝章/涂黑/加密）100% 独立可用；当 Gotenberg 就绪时，套打接口是否支持“一次请求完成 `.docx` 套打 ➔ 转 PDF ➔ 叠加水印/盖章/加密”的一步流式编排？
2. **决策点 2：重型 PDF 治理与批量套打的同步 vs 异步边界**
   - 核实单个 `.docx` 套打与常规页数 PDF 处理可在 `60s` 网关超时内完成，但多份合同批量套打打包或百页全页光栅化涂黑/转图存在超时与 512MB 容器 OOM 风险。需拍板：① 同步 API 强制页数与单次数量上限（如复用 `defaultMaxRenderPages = 50` 保护）；② 批量套打/大文档全页处理是否通过 `ateng-solid-common` 的 `SolidAsyncTaskSubmitter` SPI 可选桥接 `ext-task-center`（物理裁剪 `ext-task-center` 时自动退回同步有界上限模式，保证 `requiresExtensions: []`）？
3. **决策点 3：在线预览流通道——同源流代理 vs Storage 预签名短链（及 `>5MB` 上传策略）**
   - 核实 `S3Driver`/`LocalDriver` 均已支持 `inline` 预签名外链，但存在 `iframe` 跨域、`X-Frame-Options`、S3 CORS 预检（需 `:auth="false"`）及签名泄漏暴露真实桶地址的风险。需确认：① 受控敏感预览文档（如待水印/已脱敏 PDF）是由 `ext-document` 校验权限后走同源后端流输出（利用 `PdfWebUtil` + `SAMEORIGIN` + 网关 `application/pdf` 豁免 + `Solid` 审计记录），还是直接下发 5 分钟短 TTL 预签名链接？② 若允许用户上传 `>5MB`（例如 10~50MB）PDF 进治理工作台，是否按 `ext-task-center` 模式采用“S3 预签名直传 + Local 限额放宽/分片代理”？
4. **决策点 4：Word 模板占位符安全治理（禁止任意 SpEL vs 受控结构化占位符）**
   - 鉴于 `WordTemplate` 默认关闭 `SpringEL`（`springElEnabled=false`）以阻断模板注入风险，需拍板：**多租户后台上传自定义 `.docx` 模板时是否严格禁止开启 `SpringEL`**，仅开放 `poi-tl` 安全标签（文本、图片、条件块、循环表/列，并在渲染期按变量元数据自动绑定自定义标签名到 `LoopRowTableRenderPolicy`/`FloatingPictureRenderPolicy`）？变量 Schema 是上传后通过 `listVariableNames` 自动抽取再由管理员配置字段类型/示例值？
5. **决策点 5：视觉印章隔离范围、高危操作审计与防滥用边界**
   - 在已确认不包含 CA/PKCS#7 法定电签的前提下，需确定：① 电子印章库是否支持按“平台公共印章 vs 租户企业公章 vs 个人授权签名章”分层隔离，且上传严格限定带透明通道的 `PNG`/`WEBP` 并经 8KB 魔数防 SVG/HTML 伪装？② 物理涂黑脱敏、去密/重加密、盖章是否强制写入结构化操作日志（留存操作人、租户、源文档与产物存储键/SHA-256 摘要及参数快照），并分拆细粒度权限码（如 `ext:document:template:*`、`ext:document:seal:*`、`ext:document:govern:*`）？
6. **决策点 6：双轨前端的能力分层与工程构建隔离细节**
   - 确认自研端（`admin-web`）是否随 `ext-document` 首次引入 `@atengk/file-viewer-vue` 与按需拆包的 `@atengk/print-vue`（须在 `vite.config.ts` 新增 `DOCUMENT_CHUNK` 防打入首屏包、在构建流水线同步 `public/file-viewer/` 资产并在 Nginx 增配 `location ^~ /file-viewer/ { try_files $uri =404; }`）；同时确认 `admin-web-vben` 严守零 `@atengk/*` 前提下，管理台功能 100% 落地且文档预览统一采用浏览器原生 `<iframe>` 渲染 PDF。
7. **决策点 7：`deploy/compose/` 中 Gotenberg 伴生编排与共享依赖策略**
   - 需拍板 Gotenberg 的容器编排方式：① 在 `compose.yaml` / `compose.cloud.yaml` 内使用 `# === EXT:DOCUMENT_COMPOSE:START ===` + `profiles: ["document-convert"]` 声明可选 `gotenberg/gotenberg:8` 容器（限制内网不可互访或禁用危险路由），还是完全不写进 Compose service 仅在 `.env.example` 留配置占位？② 确认 `ateng-boot-document` 本期暂由 `ateng-solid-ext-document/pom.xml` 独占引入（暂不升格 `SHARED_FOUNDATION_ASSETS`，后续 `ext-ai` 落地时再按 `owners: ['document', 'ai']` 迁入）。
8. **决策点 8：号段锁定、模板缓存与产物生命周期策略**
   - 锁定错码号段 `123000 ~ 123999`、`sys_menu` 种子 `62000 ~ 62999`、Flyway 顺位 `220`（`flyway_schema_history_ext_document`）；并确定两类临时对象保留期默认值：试渲染/在线转 PDF 预览缓存产物（如 `24h` 后由清理任务/存储 TTL 回收）与治理工作台输出产物（如默认 `7d` 或允许绑定业务归档永不自动删）。
