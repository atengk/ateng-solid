import fs from 'node:fs';
import path from 'node:path';

/**
 * 脚手架 1.2 声明式可插拔扩展清单（Extension Manifest）与无残留物理裁剪/开关调优原语（零第三方依赖）。
 *
 * 本模块由根仓单源维护，并通过 `scripts/workspace.sh sync-tools` 单向分发至各独立子仓，
 * 保障工作区全景模式与单仓独立脱壳模式共享完全一致的扩展裁剪契约。
 *
 * @author Ateng
 * @since 2026-12-03
 */

/**
 * 单个可插拔扩展声明契约结构（供后续 Spec 6B/6C/6D 逐项追加官方扩展）。
 *
 * @typedef {object} ExtensionSpec
 * @property {string} id 扩展唯一标识（小写 kebab-case，如 'file' | 'notice' | 'openapi'）
 * @property {string} label 交互式向导与预览摘要展示名称
 * @property {string} [description] 扩展用途说明
 * @property {string[]} [requiresExtensions] 前置强依赖的其他扩展 ID 列表
 * @property {boolean} [requiresServer] 是否强依赖后端扩展服务（纯前端脱壳时触发提示告警）
 * @property {boolean} [skipProdFiles] brand 模式下是否跳过改写 prod 运行配置（防误开开发文档开关）
 * @property {string[]} [anchorsExclusionPaths] 底座快照采集阶段额外跳过的 POSIX 路径片段
 * @property {string[]} [anchorsExclusionMarkerIds] 底座快照在保留宿主文件中额外预剥离的围栏标记 ID
 * @property {Array<string|RegExp>} [anchorsExclusionPatterns] 底座快照在保留宿主文件中额外预剥离的扩展专属底座引用模式
 * @property {string[]} [runtimeToggleConfigKeys] YAML 点分开关配置键（如 'ateng.solid.ext.file.enabled'）
 * @property {string[]} [runtimeToggleEnvVars] Compose/Env 运行期开关变量名（如 'SOLID_EXT_FILE_ENABLED'）
 * @property {object} [server] 后端资产声明
 * @property {string[]} [server.mavenModules] 后端 Maven 模块相对目录与根 pom `<module>` 名
 * @property {Array<{ pomRelPath: string, artifactId: string, markerId?: string }>} [server.hostDependencies] 宿主 POM 依赖项
 * @property {string[]} [server.extraPaths] 需随扩展一并删除的后端额外文件/目录相对路径
 * @property {string[]} [server.classSuffixes] 需要按 classPrefix 重命名并纳入 full 残留扫描的 `Solid*` 类名后缀（或完整 `Solid*` 类名）
 * @property {Array<{ fileRelPath: string, markerId: string }>} [server.yamlMarkerBlocks] YAML 围栏块定位清单
 * @property {Array<{ fileRelPath: string, markerId: string }>} [server.javaMarkerBlocks] Java 测试/配置类注释围栏块定位清单
 * @property {string[]} [server.gatewayRouteIds] `deploy/nacos/gateway-routes.json` 中独立网关路由 ID
 * @property {string[]} [server.gatewayExcludePaths] 网关 `exclude-paths` 与 `anonymous-only-paths`（含 Nacos 网关模板）中的匿名放行路径
 * @property {string[]} [server.securityExcludePaths] 共享安全配置中的 MVC 拦截器排除路径
 * @property {object} [adminWeb] 自研前端资产声明
 * @property {string[]} [adminWeb.moduleDirs] 自研前端模块目录列表（如 `['src/modules/ext-file']`）
 * @property {string[]} [adminWeb.extraPaths] 自研前端额外文件/目录列表
 * @property {Array<{ fileRelPath: string, markerId: string }>} [adminWeb.jsMarkerBlocks] 前端 JS/TS 注释围栏块定位清单（`// === EXT:<MARKER>:START/END ===`）
 * @property {Array<{ fileRelPath: string, markerId: string }>} [adminWeb.nginxMarkerBlocks] 前端容器 Nginx 模板 `# === EXT:<MARKER>:START/END ===` 围栏块定位清单
 * @property {string[]} [adminWeb.packageDependencies] 仅归属该扩展的自研前端可选 npm 依赖包名列表（裁剪时从 `package.json` 精准移除）
 * @property {string[]} [adminWeb.packageScripts] 仅归属该扩展的自研前端 `package.json` `scripts` 键名列表（裁剪时精准移除）
 * @property {object} [adminWebVben] VBen 生态前端资产声明
 * @property {string[]} [adminWebVben.moduleDirs] VBen 前端模块目录列表（如 `['apps/web-solid/src/modules/ext-file']`）
 * @property {string[]} [adminWebVben.extraPaths] VBen 前端额外文件/目录列表
 * @property {Array<{ fileRelPath: string, markerId: string }>} [adminWebVben.jsMarkerBlocks] VBen 前端 JS/TS 注释围栏块定位清单
 * @property {Array<{ fileRelPath: string, markerId: string }>} [adminWebVben.nginxMarkerBlocks] VBen 前端容器 Nginx 模板 `# === EXT:<MARKER>:START/END ===` 围栏块定位清单
 * @property {string[]} [adminWebVben.cspellWords] 需从 VBen `cspell.json` 清理的扩展专有词条
 * @property {string[]} [adminWebVben.packageDependencies] 仅归属该扩展的 VBen 前端可选 npm 依赖包名列表（裁剪时从 `package.json` 与 `apps/web-solid/package.json` 精准移除）
 * @property {string[]} [adminWebVben.packageScripts] 仅归属该扩展的 VBen 前端 `package.json` `scripts` 键名列表（裁剪时从 `package.json` 与 `apps/web-solid/package.json` 精准移除）
 * @property {object} [mp] 移动端小程序与 H5 消费端资产声明
 * @property {object} [app] 跨平台原生 App 消费端资产声明（Flutter Android + iOS）
 * @property {string[]} [app.moduleDirs] 原生 App 模块目录列表（如 `['lib/features/mall', 'test/features/mall']`）
 * @property {string[]} [app.extraPaths] 原生 App 额外文件/目录列表
 * @property {Array<{ fileRelPath: string, markerId: string }>} [app.dartMarkerBlocks] Dart `// === EXT:<MARKER>:START/END ===` 围栏块清单
 * @property {Array<{ fileRelPath: string, markerId: string }>} [app.yamlMarkerBlocks] YAML `# === EXT:<MARKER>:START/END ===` 围栏块清单
 * @property {object} [desktop] 跨平台桌面工作台资产声明（Tauri v2 Rust + React 19）
 * @property {string[]} [desktop.moduleDirs] 桌面端模块目录列表（如 `['src/modules/ext-file']`）
 * @property {string[]} [desktop.extraPaths] 桌面端额外文件/目录列表（含桥接、Rust 模块、独立 Capability 与单测）
 * @property {Array<{ fileRelPath: string, markerId: string }>} [desktop.jsMarkerBlocks] 桌面前端 JS/TS `// === EXT:<MARKER>:START/END ===` 围栏块清单
 * @property {Array<{ fileRelPath: string, markerId: string }>} [desktop.rustMarkerBlocks] 桌面 Rust `// === EXT:<MARKER>:START/END ===` 围栏块清单
 * @property {Array<{ fileRelPath: string, markerId: string }>} [desktop.tomlMarkerBlocks] 桌面 Cargo.toml `# === EXT:<MARKER>:START/END ===` 围栏块清单
 * @property {string[]} [desktop.packageDependencies] 仅归属该扩展的桌面端独占 npm 依赖包名列表
 * @property {object} [compose] 容器编排资产声明
 * @property {string[]} [compose.markerIds] Compose/Env 围栏标记 ID（`# === EXT:<MARKER>:START ===`）
 * @property {string[]} [compose.envVars] 需从 `.env.example` 清理的扩展专属环境变量名
 * @property {Record<string, string>} [compose.envDefaults] 非布尔开关类环境变量在生成 `.env.example` 时的安全默认值映射
 * @property {object} [e2e] E2E 测试套件扩展资产声明
 * @property {string[]} [e2e.extraPaths] 需随扩展一并删除的 E2E 文件/目录列表（相对于仓库根目录，如 `e2e/src/mocks/oidc-mock-idp.ts`）
 */

/**
 * 多扩展共用的底层共享基础设施资产声明契约（引用计数裁剪模型，ADR-0008）。
 *
 * 仅当 `owners` 列举的全部扩展均未选中（引用计数归零）时，裁剪引擎才允许移除共享底座依赖、配置块并放行底座快照检查。
 *
 * @typedef {object} SharedFoundationAssetSpec
 * @property {string} id 共享基础设施资产唯一标识（如 `'realtime'`）
 * @property {string} label 展示名称
 * @property {string[]} owners 归属消费该共享资产的扩展 ID 列表
 * @property {string[]} [anchorsExclusionPaths] 归零时底座快照扫描需跳过的路径片段
 * @property {string[]} [anchorsExclusionMarkerIds] 归零时底座快照需预剥离的围栏标记 ID
 * @property {Array<string|RegExp>} [anchorsExclusionPatterns] 归零时底座快照需预剥离的底座正则匹配模式
 * @property {Array<{ pomRelPath: string, artifactId: string, markerId?: string }>} [hostDependencies] 归零时需移除的宿主 POM 依赖
 * @property {Array<{ fileRelPath: string, markerId: string }>} [yamlMarkerBlocks] 归零时需剥离的 YAML/配置围栏块
 * @property {Array<{ fileRelPath: string, markerId: string }>} [javaMarkerBlocks] 归零时需剥离的 Java 围栏块
 * @property {string[]} [adminWebPackageDependencies] 归零时需从自研前端 package.json 移除的共享 npm 依赖包名列表
 * @property {string[]} [adminWebVbenPackageDependencies] 归零时需从 VBen 前端 package.json 移除的共享 npm 依赖包名列表
 * @property {string[]} [adminWebVbenCspellWords] 归零时需从 VBen 前端 cspell.json 移除的共享拼写词条列表
 */

/**
 * 多扩展共享底座资产清单（引用计数归零方可物理净除）。
 *
 * @type {readonly SharedFoundationAssetSpec[]}
 */
export const SHARED_FOUNDATION_ASSETS = Object.freeze([
  {
    id: 'realtime',
    label: '共享实时通信基础设施 (ateng-boot-realtime)',
    owners: ['notice', 'screen'],
    anchorsExclusionPaths: [],
    anchorsExclusionMarkerIds: ['REALTIME_SHARED_DEP', 'REALTIME_SHARED_CFG'],
    anchorsExclusionPatterns: [/ateng\.boot\.realtime\./g, /ateng-boot-realtime/g],
    hostDependencies: [
      {
        pomRelPath: 'ateng-solid-bootstrap/pom.xml',
        artifactId: 'ateng-boot-realtime',
        markerId: 'REALTIME_SHARED_DEP',
      },
      {
        pomRelPath: 'ateng-solid-cloud/ateng-solid-cloud-system/pom.xml',
        artifactId: 'ateng-boot-realtime',
        markerId: 'REALTIME_SHARED_DEP',
      },
    ],
    yamlMarkerBlocks: [
      { fileRelPath: 'ateng-solid-bootstrap/src/main/resources/application.yml', markerId: 'REALTIME_SHARED_CFG' },
      {
        fileRelPath: 'ateng-solid-bootstrap/src/main/resources/application-local.example.yml',
        markerId: 'REALTIME_SHARED_CFG',
      },
      {
        fileRelPath: 'ateng-solid-cloud/ateng-solid-cloud-system/src/main/resources/application.yml',
        markerId: 'REALTIME_SHARED_CFG',
      },
      {
        fileRelPath: 'ateng-solid-cloud/ateng-solid-cloud-system/src/main/resources/application-local.example.yml',
        markerId: 'REALTIME_SHARED_CFG',
      },
      { fileRelPath: 'ateng-solid-cloud/application-cloud-local.example.yml', markerId: 'REALTIME_SHARED_CFG' },
      { fileRelPath: 'deploy/nacos/ateng-solid-cloud-system.yaml', markerId: 'REALTIME_SHARED_CFG' },
    ],
    javaMarkerBlocks: [],
  },
  {
    id: 'sms-mail',
    label: '共享短信与邮件发送基础设施 (ateng-boot-sms / ateng-boot-mail)',
    owners: ['auth-otp', 'message', 'member'],
    anchorsExclusionPaths: [],
    anchorsExclusionMarkerIds: ['SMS_MAIL_SHARED_DEP', 'SMS_MAIL_SHARED_CFG'],
    anchorsExclusionPatterns: [/ateng\.boot\.(?:sms|mail)\./g, /ateng-boot-(?:sms|mail)/g],
    hostDependencies: [
      {
        pomRelPath: 'ateng-solid-bootstrap/pom.xml',
        artifactId: 'ateng-boot-sms',
        markerId: 'SMS_MAIL_SHARED_DEP',
      },
      {
        pomRelPath: 'ateng-solid-bootstrap/pom.xml',
        artifactId: 'ateng-boot-mail',
        markerId: 'SMS_MAIL_SHARED_DEP',
      },
      {
        pomRelPath: 'ateng-solid-cloud/ateng-solid-cloud-auth/pom.xml',
        artifactId: 'ateng-boot-sms',
        markerId: 'SMS_MAIL_SHARED_DEP',
      },
      {
        pomRelPath: 'ateng-solid-cloud/ateng-solid-cloud-auth/pom.xml',
        artifactId: 'ateng-boot-mail',
        markerId: 'SMS_MAIL_SHARED_DEP',
      },
      {
        pomRelPath: 'ateng-solid-cloud/ateng-solid-cloud-system/pom.xml',
        artifactId: 'ateng-boot-sms',
        markerId: 'SMS_MAIL_SHARED_DEP',
      },
      {
        pomRelPath: 'ateng-solid-cloud/ateng-solid-cloud-system/pom.xml',
        artifactId: 'ateng-boot-mail',
        markerId: 'SMS_MAIL_SHARED_DEP',
      },
    ],
    yamlMarkerBlocks: [
      { fileRelPath: 'ateng-solid-bootstrap/src/main/resources/application.yml', markerId: 'SMS_MAIL_SHARED_CFG' },
      {
        fileRelPath: 'ateng-solid-bootstrap/src/main/resources/application-local.example.yml',
        markerId: 'SMS_MAIL_SHARED_CFG',
      },
      {
        fileRelPath: 'ateng-solid-cloud/ateng-solid-cloud-auth/src/main/resources/application.yml',
        markerId: 'SMS_MAIL_SHARED_CFG',
      },
      {
        fileRelPath: 'ateng-solid-cloud/ateng-solid-cloud-auth/src/main/resources/application-local.example.yml',
        markerId: 'SMS_MAIL_SHARED_CFG',
      },
      {
        fileRelPath: 'ateng-solid-cloud/ateng-solid-cloud-system/src/main/resources/application.yml',
        markerId: 'SMS_MAIL_SHARED_CFG',
      },
      {
        fileRelPath: 'ateng-solid-cloud/ateng-solid-cloud-system/src/main/resources/application-local.example.yml',
        markerId: 'SMS_MAIL_SHARED_CFG',
      },
      { fileRelPath: 'ateng-solid-cloud/application-cloud-local.example.yml', markerId: 'SMS_MAIL_SHARED_CFG' },
      { fileRelPath: 'deploy/nacos/ateng-solid-cloud-auth.yaml', markerId: 'SMS_MAIL_SHARED_CFG' },
      { fileRelPath: 'deploy/nacos/ateng-solid-cloud-system.yaml', markerId: 'SMS_MAIL_SHARED_CFG' },
    ],
    javaMarkerBlocks: [],
  },
  {
    id: 'barcode-qrcode',
    label: '共享前端二维码渲染依赖 (@atengk/barcode-vue)',
    owners: ['auth-mfa', 'pay'],
    anchorsExclusionPaths: [],
    anchorsExclusionMarkerIds: ['BARCODE_QRCODE_SHARED_DEP'],
    anchorsExclusionPatterns: [/@atengk\/barcode-vue/g],
    hostDependencies: [],
    yamlMarkerBlocks: [],
    javaMarkerBlocks: [],
    adminWebPackageDependencies: ['@atengk/barcode-vue'],
    adminWebVbenPackageDependencies: [],
  },
  {
    id: 'document',
    label: '共享文档解析与 PDF 基础设施 (ateng-boot-document)',
    owners: ['ai', 'document'],
    anchorsExclusionPaths: [],
    anchorsExclusionMarkerIds: ['DOCUMENT_SHARED_DEP', 'DOCUMENT_SHARED_CFG'],
    anchorsExclusionPatterns: [/ateng\.boot\.document\./g, /ateng-boot-document/g],
    hostDependencies: [
      {
        pomRelPath: 'ateng-solid-bootstrap/pom.xml',
        artifactId: 'ateng-boot-document',
        markerId: 'DOCUMENT_SHARED_DEP',
      },
      {
        pomRelPath: 'ateng-solid-cloud/ateng-solid-cloud-system/pom.xml',
        artifactId: 'ateng-boot-document',
        markerId: 'DOCUMENT_SHARED_DEP',
      },
    ],
    yamlMarkerBlocks: [
      { fileRelPath: 'ateng-solid-bootstrap/src/main/resources/application.yml', markerId: 'DOCUMENT_SHARED_CFG' },
      {
        fileRelPath: 'ateng-solid-bootstrap/src/main/resources/application-local.example.yml',
        markerId: 'DOCUMENT_SHARED_CFG',
      },
      {
        fileRelPath: 'ateng-solid-cloud/ateng-solid-cloud-system/src/main/resources/application.yml',
        markerId: 'DOCUMENT_SHARED_CFG',
      },
      {
        fileRelPath: 'ateng-solid-cloud/ateng-solid-cloud-system/src/main/resources/application-local.example.yml',
        markerId: 'DOCUMENT_SHARED_CFG',
      },
      { fileRelPath: 'ateng-solid-cloud/application-cloud-local.example.yml', markerId: 'DOCUMENT_SHARED_CFG' },
      { fileRelPath: 'deploy/nacos/ateng-solid-cloud-system.yaml', markerId: 'DOCUMENT_SHARED_CFG' },
    ],
    javaMarkerBlocks: [],
    adminWebPackageDependencies: [],
    adminWebVbenPackageDependencies: [],
  },
  {
    id: 'vben-markdown-sanitize',
    label: '共享 VBen Markdown 渲染与安全清洗依赖 (markdown-it / dompurify)',
    owners: ['ai', 'portal'],
    anchorsExclusionPaths: [],
    anchorsExclusionMarkerIds: [],
    anchorsExclusionPatterns: [],
    hostDependencies: [],
    yamlMarkerBlocks: [],
    javaMarkerBlocks: [],
    adminWebPackageDependencies: [],
    adminWebVbenPackageDependencies: ['markdown-it', 'dompurify'],
    adminWebVbenCspellWords: ['dompurify'],
  },
]);

/**
 * 当前官方已落盘可插拔扩展清单（Wave 1 各扩展 Spec 落地时依次登记）。
 *
 * @type {readonly ExtensionSpec[]}
 */
export const OFFICIAL_EXTENSIONS = Object.freeze([
  {
    id: 'file',
    label: '文件与附件管理中心',
    description: '不可变附件台账、三态自适应上传、四步 Fail-Closed 安全闸与原生安全预览',
    requiresServer: true,
    skipProdFiles: false,
    anchorsExclusionMarkerIds: ['FILE_DEP', 'FILE_CFG', 'FILE_COMPOSE'],
    runtimeToggleConfigKeys: ['ateng.solid.ext.file.enabled'],
    runtimeToggleEnvVars: ['SOLID_EXT_FILE_ENABLED'],
    server: {
      mavenModules: ['ateng-solid-ext-file'],
      hostDependencies: [
        {
          pomRelPath: 'ateng-solid-bootstrap/pom.xml',
          artifactId: 'ateng-solid-ext-file',
          markerId: 'FILE_DEP',
        },
        {
          pomRelPath: 'ateng-solid-cloud/ateng-solid-cloud-system/pom.xml',
          artifactId: 'ateng-solid-ext-file',
          markerId: 'FILE_DEP',
        },
      ],
      extraPaths: [
        'ateng-solid-bootstrap/src/test/java/io/github/atengk/solid/ExtFileLifecycleAndApiIntegrationTest.java',
        'ateng-solid-bootstrap/src/test/java/io/github/atengk/solid/ExtFileUploadProtocolIntegrationTest.java',
        'ateng-solid-cloud/ateng-solid-cloud-system/src/test/java/io/github/atengk/solid/cloud/system/CloudSystemExtFileEnabledIntegrationTest.java',
        'ateng-solid-cloud/ateng-solid-cloud-system/src/test/java/io/github/atengk/solid/cloud/system/CloudSystemExtFileAssemblyIntegrationTest.java',
        'ateng-solid-cloud/ateng-solid-cloud-gateway/src/test/java/io/github/atengk/solid/cloud/gateway/CloudGatewayExtFileContractTest.java',
        'ateng-solid-cloud/ateng-solid-cloud-gateway/src/test/java/io/github/atengk/solid/cloud/gateway/CloudGatewayExtFileRouteIntegrationTest.java',
      ],
      classSuffixes: ['ExtFileProperties', 'ExtFilePropertiesTest'],
      yamlMarkerBlocks: [
        { fileRelPath: 'ateng-solid-bootstrap/src/main/resources/application.yml', markerId: 'FILE_CFG' },
        {
          fileRelPath: 'ateng-solid-bootstrap/src/main/resources/application-local.example.yml',
          markerId: 'FILE_CFG',
        },
        {
          fileRelPath: 'ateng-solid-cloud/ateng-solid-cloud-system/src/main/resources/application.yml',
          markerId: 'FILE_CFG',
        },
        {
          fileRelPath: 'ateng-solid-cloud/ateng-solid-cloud-system/src/main/resources/application-local.example.yml',
          markerId: 'FILE_CFG',
        },
        {
          fileRelPath: 'ateng-solid-cloud/ateng-solid-cloud-gateway/src/main/resources/application.yml',
          markerId: 'FILE_CFG',
        },
        { fileRelPath: 'ateng-solid-cloud/application-cloud-local.example.yml', markerId: 'FILE_CFG' },
        { fileRelPath: 'deploy/nacos/ateng-solid-cloud-system.yaml', markerId: 'FILE_CFG' },
        { fileRelPath: 'deploy/nacos/ateng-solid-cloud-gateway.yaml', markerId: 'FILE_CFG' },
      ],
      javaMarkerBlocks: [
        {
          fileRelPath:
            'ateng-solid-cloud/ateng-solid-cloud-gateway/src/test/java/io/github/atengk/solid/cloud/gateway/CloudConfigTemplatesContractTest.java',
          markerId: 'FILE_CFG',
        },
        {
          fileRelPath:
            'ateng-solid-cloud/ateng-solid-cloud-gateway/src/test/java/io/github/atengk/solid/cloud/gateway/GatewayYamlBaselineTest.java',
          markerId: 'FILE_CFG',
        },
      ],
      gatewayRouteIds: ['solid-ext-file', 'solid-ext-file-public'],
      gatewayExcludePaths: ['/public/ext/file/share/**'],
      securityExcludePaths: [],
    },
    adminWeb: {
      moduleDirs: ['src/modules/ext-file'],
      extraPaths: ['tests/extensions/extFileViews.spec.ts', 'tests/extensions/useExtFileUpload.spec.ts'],
    },
    adminWebVben: {
      moduleDirs: ['apps/web-solid/src/modules/ext-file'],
      extraPaths: [],
      cspellWords: ['extfile'],
    },
    desktop: {
      moduleDirs: ['src/modules/ext-file'],
      extraPaths: [
        'src/bridge/ext-file.ts',
        'src-tauri/src/modules/ext_file.rs',
        'src-tauri/capabilities/ext-file.json',
        'test/modules/ext-file.test.tsx',
      ],
      jsMarkerBlocks: [
        { fileRelPath: 'src/app/extension-wiring.ts', markerId: 'FILE' },
        { fileRelPath: 'src/bridge/index.ts', markerId: 'FILE' },
      ],
      rustMarkerBlocks: [
        { fileRelPath: 'src-tauri/src/modules/mod.rs', markerId: 'FILE' },
        { fileRelPath: 'src-tauri/src/lib.rs', markerId: 'FILE' },
      ],
      tomlMarkerBlocks: [{ fileRelPath: 'src-tauri/Cargo.toml', markerId: 'FILE' }],
      packageDependencies: [],
    },
    e2e: {
      extraPaths: [
        'e2e/src/clients/ext-file-api-client.ts',
        'e2e/src/core/ext-file-rules.ts',
        'e2e/src/pages/ext-file-actions.ts',
        'e2e/tests/e2e/ext-file.spec.ts',
        'e2e/tests/e2e/ext-file-longtail.spec.ts',
        'e2e/tests/e2e/ext-file-desktop.spec.ts',
        'e2e/tests/unit/ext-file-rules.spec.ts',
      ],
    },
    compose: {
      markerIds: ['FILE_COMPOSE'],
      envVars: [
        'SOLID_EXT_FILE_ENABLED',
        'SOLID_EXT_FILE_PUBLIC_BASE_URL',
        'SOLID_EXT_FILE_SHARE_GW_REPLENISH',
        'SOLID_EXT_FILE_SHARE_GW_BURST',
      ],
      envDefaults: {
        SOLID_EXT_FILE_SHARE_GW_REPLENISH: '30',
        SOLID_EXT_FILE_SHARE_GW_BURST: '60',
      },
    },
  },
  {
    id: 'notice',
    label: '通知公告与站内信中心',
    description: '平台公告、个人站内信双视角隔离、全员零扇出惰性回执与可控 SSE 实时推送通道',
    requiresServer: true,
    skipProdFiles: false,
    anchorsExclusionMarkerIds: ['NOTICE_DEP', 'NOTICE_CFG', 'NOTICE_COMPOSE'],
    runtimeToggleConfigKeys: ['ateng.solid.ext.notice.enabled', 'ateng.solid.ext.notice.realtime-enabled'],
    runtimeToggleEnvVars: ['SOLID_EXT_NOTICE_ENABLED', 'SOLID_EXT_NOTICE_REALTIME_ENABLED'],
    server: {
      mavenModules: ['ateng-solid-ext-notice'],
      hostDependencies: [
        {
          pomRelPath: 'ateng-solid-bootstrap/pom.xml',
          artifactId: 'ateng-solid-ext-notice',
          markerId: 'NOTICE_DEP',
        },
        {
          pomRelPath: 'ateng-solid-cloud/ateng-solid-cloud-system/pom.xml',
          artifactId: 'ateng-solid-ext-notice',
          markerId: 'NOTICE_DEP',
        },
      ],
      extraPaths: [
        'ateng-solid-bootstrap/src/test/java/io/github/atengk/solid/ExtNoticeLifecycleAndFlywayIntegrationTest.java',
        'ateng-solid-bootstrap/src/test/java/io/github/atengk/solid/ExtNoticeInboxAndSseIntegrationTest.java',
        'ateng-solid-cloud/ateng-solid-cloud-system/src/test/java/io/github/atengk/solid/cloud/system/CloudSystemExtNoticeAssemblyIntegrationTest.java',
        'ateng-solid-cloud/ateng-solid-cloud-system/src/test/java/io/github/atengk/solid/cloud/system/CloudSystemExtNoticeEnabledIntegrationTest.java',
        'ateng-solid-cloud/ateng-solid-cloud-gateway/src/test/java/io/github/atengk/solid/cloud/gateway/CloudGatewayExtNoticeContractTest.java',
        'ateng-solid-cloud/ateng-solid-cloud-gateway/src/test/java/io/github/atengk/solid/cloud/gateway/CloudGatewayExtNoticeRouteIntegrationTest.java',
      ],
      classSuffixes: ['ExtNoticeProperties', 'ExtNoticePropertiesTest'],
      yamlMarkerBlocks: [
        { fileRelPath: 'ateng-solid-bootstrap/src/main/resources/application.yml', markerId: 'NOTICE_CFG' },
        {
          fileRelPath: 'ateng-solid-bootstrap/src/main/resources/application-local.example.yml',
          markerId: 'NOTICE_CFG',
        },
        {
          fileRelPath: 'ateng-solid-cloud/ateng-solid-cloud-system/src/main/resources/application.yml',
          markerId: 'NOTICE_CFG',
        },
        {
          fileRelPath: 'ateng-solid-cloud/ateng-solid-cloud-system/src/main/resources/application-local.example.yml',
          markerId: 'NOTICE_CFG',
        },
        {
          fileRelPath: 'ateng-solid-cloud/ateng-solid-cloud-gateway/src/main/resources/application.yml',
          markerId: 'NOTICE_CFG',
        },
        { fileRelPath: 'ateng-solid-cloud/application-cloud-local.example.yml', markerId: 'NOTICE_CFG' },
        { fileRelPath: 'deploy/nacos/ateng-solid-cloud-system.yaml', markerId: 'NOTICE_CFG' },
        { fileRelPath: 'deploy/nacos/ateng-solid-cloud-gateway.yaml', markerId: 'NOTICE_CFG' },
      ],
      gatewayRouteIds: ['solid-ext-notice', 'solid-ext-notice-stream'],
      gatewayExcludePaths: [],
      securityExcludePaths: [],
    },
    adminWeb: {
      moduleDirs: ['src/modules/ext-notice'],
      extraPaths: [
        'tests/extensions/extNoticeRealtime.spec.ts',
        'tests/extensions/extNoticeSlotAndViews.spec.ts',
      ],
    },
    adminWebVben: {
      moduleDirs: ['apps/web-solid/src/modules/ext-notice'],
      extraPaths: [],
      cspellWords: [],
    },
    desktop: {
      moduleDirs: ['src/modules/ext-notice'],
      extraPaths: [
        'src/bridge/ext-notice.ts',
        'src-tauri/src/modules/ext_notice.rs',
        'src-tauri/capabilities/ext-notice.json',
        'test/modules/ext-notice.test.tsx',
      ],
      jsMarkerBlocks: [
        { fileRelPath: 'src/app/extension-wiring.ts', markerId: 'NOTICE' },
        { fileRelPath: 'src/bridge/index.ts', markerId: 'NOTICE' },
      ],
      rustMarkerBlocks: [
        { fileRelPath: 'src-tauri/src/modules/mod.rs', markerId: 'NOTICE' },
        { fileRelPath: 'src-tauri/src/lib.rs', markerId: 'NOTICE' },
      ],
      tomlMarkerBlocks: [{ fileRelPath: 'src-tauri/Cargo.toml', markerId: 'NOTICE' }],
      packageDependencies: [],
    },
    e2e: {
      extraPaths: [
        'e2e/src/clients/ext-notice-api-client.ts',
        'e2e/src/core/ext-notice-rules.ts',
        'e2e/src/pages/ext-notice-actions.ts',
        'e2e/tests/e2e/ext-notice.spec.ts',
        'e2e/tests/e2e/ext-notice-degraded.spec.ts',
        'e2e/tests/e2e/ext-notice-desktop.spec.ts',
        'e2e/tests/unit/ext-notice-rules.spec.ts',
      ],
    },
    compose: {
      markerIds: ['NOTICE_COMPOSE'],
      envVars: ['SOLID_EXT_NOTICE_ENABLED', 'SOLID_EXT_NOTICE_REALTIME_ENABLED'],
    },
  },
  {
    id: 'openapi',
    label: '开发期接口文档开关',
    description: '单开关收敛 Springdoc / Swagger UI、prod 三重物理熔断、动态三分组与超管 B1 同源内嵌文档',
    requiresServer: true,
    skipProdFiles: true,
    anchorsExclusionMarkerIds: ['OPENAPI_DEP', 'OPENAPI_CFG', 'OPENAPI_COMPOSE', 'OPENAPI_PROXY'],
    runtimeToggleConfigKeys: ['ateng.solid.ext.openapi.enabled'],
    runtimeToggleEnvVars: ['SOLID_EXT_OPENAPI_ENABLED'],
    server: {
      mavenModules: ['ateng-solid-ext-openapi'],
      hostDependencies: [
        {
          pomRelPath: 'ateng-solid-bootstrap/pom.xml',
          artifactId: 'ateng-solid-ext-openapi',
          markerId: 'OPENAPI_DEP',
        },
        {
          pomRelPath: 'ateng-solid-cloud/ateng-solid-cloud-auth/pom.xml',
          artifactId: 'ateng-solid-ext-openapi',
          markerId: 'OPENAPI_DEP',
        },
        {
          pomRelPath: 'ateng-solid-cloud/ateng-solid-cloud-system/pom.xml',
          artifactId: 'ateng-solid-ext-openapi',
          markerId: 'OPENAPI_DEP',
        },
      ],
      extraPaths: [
        'ateng-solid-bootstrap/src/test/java/io/github/atengk/solid/ExtOpenApiLifecycleAndGuardIntegrationTest.java',
        'ateng-solid-cloud/ateng-solid-cloud-auth/src/test/java/io/github/atengk/solid/cloud/auth/CloudAuthExtOpenApiIntegrationTest.java',
        'ateng-solid-cloud/ateng-solid-cloud-system/src/test/java/io/github/atengk/solid/cloud/system/CloudSystemExtOpenApiIntegrationTest.java',
        'ateng-solid-cloud/ateng-solid-cloud-gateway/src/test/java/io/github/atengk/solid/cloud/gateway/CloudGatewayExtOpenApiContractTest.java',
      ],
      classSuffixes: ['ExtOpenApiProperties'],
      yamlMarkerBlocks: [
        { fileRelPath: 'ateng-solid-bootstrap/src/main/resources/application.yml', markerId: 'OPENAPI_CFG' },
        { fileRelPath: 'ateng-solid-bootstrap/src/main/resources/application-dev.yml', markerId: 'OPENAPI_CFG' },
        { fileRelPath: 'ateng-solid-bootstrap/src/main/resources/application-test.yml', markerId: 'OPENAPI_CFG' },
        { fileRelPath: 'ateng-solid-bootstrap/src/main/resources/application-prod.yml', markerId: 'OPENAPI_CFG' },
        {
          fileRelPath: 'ateng-solid-bootstrap/src/main/resources/application-local.example.yml',
          markerId: 'OPENAPI_CFG',
        },
        {
          fileRelPath: 'ateng-solid-cloud/ateng-solid-cloud-auth/src/main/resources/application.yml',
          markerId: 'OPENAPI_CFG',
        },
        {
          fileRelPath: 'ateng-solid-cloud/ateng-solid-cloud-auth/src/main/resources/application-dev.yml',
          markerId: 'OPENAPI_CFG',
        },
        {
          fileRelPath: 'ateng-solid-cloud/ateng-solid-cloud-auth/src/main/resources/application-test.yml',
          markerId: 'OPENAPI_CFG',
        },
        {
          fileRelPath: 'ateng-solid-cloud/ateng-solid-cloud-auth/src/main/resources/application-prod.yml',
          markerId: 'OPENAPI_CFG',
        },
        {
          fileRelPath: 'ateng-solid-cloud/ateng-solid-cloud-auth/src/main/resources/application-local.example.yml',
          markerId: 'OPENAPI_CFG',
        },
        {
          fileRelPath: 'ateng-solid-cloud/ateng-solid-cloud-system/src/main/resources/application.yml',
          markerId: 'OPENAPI_CFG',
        },
        {
          fileRelPath: 'ateng-solid-cloud/ateng-solid-cloud-system/src/main/resources/application-dev.yml',
          markerId: 'OPENAPI_CFG',
        },
        {
          fileRelPath: 'ateng-solid-cloud/ateng-solid-cloud-system/src/main/resources/application-test.yml',
          markerId: 'OPENAPI_CFG',
        },
        {
          fileRelPath: 'ateng-solid-cloud/ateng-solid-cloud-system/src/main/resources/application-prod.yml',
          markerId: 'OPENAPI_CFG',
        },
        {
          fileRelPath: 'ateng-solid-cloud/ateng-solid-cloud-system/src/main/resources/application-local.example.yml',
          markerId: 'OPENAPI_CFG',
        },
        { fileRelPath: 'ateng-solid-cloud/application-cloud-local.example.yml', markerId: 'OPENAPI_CFG' },
        { fileRelPath: 'deploy/nacos/ateng-solid-cloud-auth.yaml', markerId: 'OPENAPI_CFG' },
        { fileRelPath: 'deploy/nacos/ateng-solid-cloud-system.yaml', markerId: 'OPENAPI_CFG' },
      ],
      gatewayRouteIds: [],
      gatewayExcludePaths: [],
      securityExcludePaths: [],
    },
    adminWeb: {
      moduleDirs: ['src/modules/ext-openapi'],
      extraPaths: ['tests/extensions/extOpenApiSlotAndViews.spec.ts'],
      jsMarkerBlocks: [{ fileRelPath: 'vite.config.ts', markerId: 'OPENAPI_PROXY' }],
    },
    adminWebVben: {
      moduleDirs: ['apps/web-solid/src/modules/ext-openapi'],
      extraPaths: [],
      jsMarkerBlocks: [{ fileRelPath: 'apps/web-solid/vite.config.ts', markerId: 'OPENAPI_PROXY' }],
      cspellWords: [],
    },
    compose: {
      markerIds: ['OPENAPI_COMPOSE'],
      envVars: ['SOLID_EXT_OPENAPI_ENABLED'],
    },
  },
  {
    id: 'auth-otp',
    label: '双通道验证码登录',
    description: '基于短信与邮箱的统一验证码登录，共享多租户隔离存储与防爆破锁定',
    requiresExtensions: [],
    requiresServer: true,
    skipProdFiles: false,
    anchorsExclusionPaths: [],
    anchorsExclusionMarkerIds: ['AUTH_OTP_DEP', 'AUTH_OTP_CFG', 'AUTH_OTP_COMPOSE'],
    anchorsExclusionPatterns: [],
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
        {
          pomRelPath: 'ateng-solid-bootstrap/pom.xml',
          artifactId: 'ateng-solid-ext-auth-otp',
          markerId: 'AUTH_OTP_DEP',
        },
        {
          pomRelPath: 'ateng-solid-cloud/ateng-solid-cloud-auth/pom.xml',
          artifactId: 'ateng-solid-ext-auth-otp',
          markerId: 'AUTH_OTP_DEP',
        },
      ],
      extraPaths: [
        'ateng-solid-bootstrap/src/test/java/io/github/atengk/solid/ExtAuthOtpLifecycleAndApiIntegrationTest.java',
        'ateng-solid-cloud/ateng-solid-cloud-auth/src/test/java/io/github/atengk/solid/cloud/auth/CloudAuthExtAuthOtpIntegrationTest.java',
        'ateng-solid-cloud/ateng-solid-cloud-gateway/src/test/java/io/github/atengk/solid/cloud/gateway/CloudGatewayExtAuthOtpContractTest.java',
        'ateng-solid-cloud/ateng-solid-cloud-gateway/src/test/java/io/github/atengk/solid/cloud/gateway/CloudGatewayExtAuthOtpRouteIntegrationTest.java',
      ],
      classSuffixes: ['ExtAuthOtpProperties'],
      yamlMarkerBlocks: [
        { fileRelPath: 'ateng-solid-bootstrap/src/main/resources/application.yml', markerId: 'AUTH_OTP_CFG' },
        {
          fileRelPath: 'ateng-solid-bootstrap/src/main/resources/application-local.example.yml',
          markerId: 'AUTH_OTP_CFG',
        },
        {
          fileRelPath: 'ateng-solid-cloud/ateng-solid-cloud-auth/src/main/resources/application.yml',
          markerId: 'AUTH_OTP_CFG',
        },
        {
          fileRelPath: 'ateng-solid-cloud/ateng-solid-cloud-auth/src/main/resources/application-local.example.yml',
          markerId: 'AUTH_OTP_CFG',
        },
        {
          fileRelPath: 'ateng-solid-cloud/ateng-solid-cloud-gateway/src/main/resources/application.yml',
          markerId: 'AUTH_OTP_CFG',
        },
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
      jsMarkerBlocks: [],
    },
    adminWebVben: {
      moduleDirs: ['apps/web-solid/src/modules/ext-auth-otp'],
      extraPaths: [],
      jsMarkerBlocks: [],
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
  },
  {
    id: 'job-local',
    label: '轻量定时任务管理',
    description: '平台级静态与白名单动态定时任务台账、异步手动触发、集群同步与分批清理执行日志',
    requiresExtensions: [],
    requiresServer: true,
    skipProdFiles: false,
    anchorsExclusionPaths: [],
    anchorsExclusionMarkerIds: ['JOB_LOCAL_DEP', 'JOB_LOCAL_CFG', 'JOB_LOCAL_COMPOSE'],
    anchorsExclusionPatterns: [/ateng\.boot\.job\.local\./g, /ateng-boot-job-local/g],
    runtimeToggleConfigKeys: ['ateng.solid.ext.job-local.enabled', 'ateng.boot.job.local.cluster-sync.enabled'],
    runtimeToggleEnvVars: ['SOLID_EXT_JOB_LOCAL_ENABLED', 'SOLID_EXT_JOB_LOCAL_CLUSTER_SYNC_ENABLED'],
    server: {
      mavenModules: ['ateng-solid-ext-job-local'],
      hostDependencies: [
        {
          pomRelPath: 'ateng-solid-bootstrap/pom.xml',
          artifactId: 'ateng-solid-ext-job-local',
          markerId: 'JOB_LOCAL_DEP',
        },
        {
          pomRelPath: 'ateng-solid-cloud/ateng-solid-cloud-system/pom.xml',
          artifactId: 'ateng-solid-ext-job-local',
          markerId: 'JOB_LOCAL_DEP',
        },
      ],
      extraPaths: [
        'ateng-solid-bootstrap/src/test/java/io/github/atengk/solid/ExtJobLocalLifecycleAndApiIntegrationTest.java',
        'ateng-solid-cloud/ateng-solid-cloud-system/src/test/java/io/github/atengk/solid/cloud/system/CloudSystemExtJobLocalAssemblyIntegrationTest.java',
        'ateng-solid-cloud/ateng-solid-cloud-system/src/test/java/io/github/atengk/solid/cloud/system/CloudSystemExtJobLocalEnabledIntegrationTest.java',
        'ateng-solid-cloud/ateng-solid-cloud-gateway/src/test/java/io/github/atengk/solid/cloud/gateway/CloudGatewayExtJobLocalContractTest.java',
        'ateng-solid-cloud/ateng-solid-cloud-gateway/src/test/java/io/github/atengk/solid/cloud/gateway/CloudGatewayExtJobLocalRouteIntegrationTest.java',
      ],
      classSuffixes: ['ExtJobLocalProperties', 'LocalJobHandler'],
      yamlMarkerBlocks: [
        { fileRelPath: 'ateng-solid-bootstrap/src/main/resources/application.yml', markerId: 'JOB_LOCAL_CFG' },
        { fileRelPath: 'ateng-solid-bootstrap/src/main/resources/application-dev.yml', markerId: 'JOB_LOCAL_CFG' },
        { fileRelPath: 'ateng-solid-bootstrap/src/main/resources/application-test.yml', markerId: 'JOB_LOCAL_CFG' },
        { fileRelPath: 'ateng-solid-bootstrap/src/main/resources/application-prod.yml', markerId: 'JOB_LOCAL_CFG' },
        {
          fileRelPath: 'ateng-solid-bootstrap/src/main/resources/application-local.example.yml',
          markerId: 'JOB_LOCAL_CFG',
        },
        {
          fileRelPath: 'ateng-solid-cloud/ateng-solid-cloud-system/src/main/resources/application.yml',
          markerId: 'JOB_LOCAL_CFG',
        },
        {
          fileRelPath: 'ateng-solid-cloud/ateng-solid-cloud-system/src/main/resources/application-dev.yml',
          markerId: 'JOB_LOCAL_CFG',
        },
        {
          fileRelPath: 'ateng-solid-cloud/ateng-solid-cloud-system/src/main/resources/application-test.yml',
          markerId: 'JOB_LOCAL_CFG',
        },
        {
          fileRelPath: 'ateng-solid-cloud/ateng-solid-cloud-system/src/main/resources/application-prod.yml',
          markerId: 'JOB_LOCAL_CFG',
        },
        {
          fileRelPath: 'ateng-solid-cloud/ateng-solid-cloud-system/src/main/resources/application-local.example.yml',
          markerId: 'JOB_LOCAL_CFG',
        },
        {
          fileRelPath: 'ateng-solid-cloud/ateng-solid-cloud-gateway/src/main/resources/application.yml',
          markerId: 'JOB_LOCAL_CFG',
        },
        { fileRelPath: 'ateng-solid-cloud/application-cloud-local.example.yml', markerId: 'JOB_LOCAL_CFG' },
        { fileRelPath: 'deploy/nacos/ateng-solid-cloud-system.yaml', markerId: 'JOB_LOCAL_CFG' },
        { fileRelPath: 'deploy/nacos/ateng-solid-cloud-gateway.yaml', markerId: 'JOB_LOCAL_CFG' },
      ],
      gatewayRouteIds: ['solid-ext-job-local'],
      gatewayExcludePaths: [],
      securityExcludePaths: [],
    },
    adminWeb: {
      moduleDirs: ['src/modules/ext-job-local'],
      extraPaths: ['tests/extensions/extJobLocalViews.spec.ts'],
      jsMarkerBlocks: [],
    },
    adminWebVben: {
      moduleDirs: ['apps/web-solid/src/modules/ext-job-local'],
      extraPaths: [],
      jsMarkerBlocks: [],
      cspellWords: [],
    },
    compose: {
      markerIds: ['JOB_LOCAL_COMPOSE'],
      envVars: [
        'SOLID_EXT_JOB_LOCAL_ENABLED',
        'SOLID_EXT_JOB_LOCAL_LOG_RETENTION_DAYS',
        'SOLID_EXT_JOB_LOCAL_CLUSTER_SYNC_ENABLED',
        'SOLID_EXT_JOB_LOCAL_DEMO_HANDLER_ENABLED',
      ],
      envDefaults: {
        SOLID_EXT_JOB_LOCAL_LOG_RETENTION_DAYS: '30',
        SOLID_EXT_JOB_LOCAL_DEMO_HANDLER_ENABLED: 'false',
      },
    },
  },
  {
    id: 'auth-social',
    label: '第三方社交登录与账号绑定',
    description: '基于 ateng-boot-social 的 7 平台 OAuth2/OIDC 登录、一次票据绑定与双壳绑定解绑管理',
    requiresExtensions: [],
    requiresServer: true,
    skipProdFiles: false,
    anchorsExclusionPaths: [],
    anchorsExclusionMarkerIds: ['AUTH_SOCIAL_DEP', 'AUTH_SOCIAL_CFG', 'AUTH_SOCIAL_COMPOSE'],
    anchorsExclusionPatterns: [/ateng\.boot\.social\./g, /ateng-boot-social/g],
    runtimeToggleConfigKeys: ['ateng.solid.ext.auth-social.enabled', 'ateng.boot.social.enabled'],
    runtimeToggleEnvVars: ['SOLID_EXT_AUTH_SOCIAL_ENABLED', 'SOLID_SOCIAL_BOOT_ENABLED'],
    server: {
      mavenModules: [
        'ateng-solid-ext-auth-social-api',
        'ateng-solid-ext-auth-social-auth',
        'ateng-solid-ext-auth-social-storage',
      ],
      hostDependencies: [
        {
          pomRelPath: 'ateng-solid-bootstrap/pom.xml',
          artifactId: 'ateng-solid-ext-auth-social-auth',
          markerId: 'AUTH_SOCIAL_DEP',
        },
        {
          pomRelPath: 'ateng-solid-bootstrap/pom.xml',
          artifactId: 'ateng-solid-ext-auth-social-storage',
          markerId: 'AUTH_SOCIAL_DEP',
        },
        {
          pomRelPath: 'ateng-solid-cloud/ateng-solid-cloud-auth/pom.xml',
          artifactId: 'ateng-solid-ext-auth-social-auth',
          markerId: 'AUTH_SOCIAL_DEP',
        },
        {
          pomRelPath: 'ateng-solid-cloud/ateng-solid-cloud-system/pom.xml',
          artifactId: 'ateng-solid-ext-auth-social-storage',
          markerId: 'AUTH_SOCIAL_DEP',
        },
      ],
      extraPaths: [
        'ateng-solid-cloud/ateng-solid-cloud-auth/src/main/java/io/github/atengk/solid/cloud/auth/config/ExtAuthSocialDubboReferenceConfiguration.java',
        'ateng-solid-cloud/ateng-solid-cloud-system/src/main/java/io/github/atengk/solid/cloud/system/facade/RemoteSocialBindingDubboFacade.java',
        'ateng-solid-bootstrap/src/test/java/io/github/atengk/solid/ExtAuthSocialLifecycleAndApiIntegrationTest.java',
        'ateng-solid-cloud/ateng-solid-cloud-auth/src/test/java/io/github/atengk/solid/cloud/auth/CloudAuthExtAuthSocialIntegrationTest.java',
        'ateng-solid-cloud/ateng-solid-cloud-system/src/test/java/io/github/atengk/solid/cloud/system/CloudSystemExtAuthSocialAssemblyIntegrationTest.java',
        'ateng-solid-cloud/ateng-solid-cloud-system/src/test/java/io/github/atengk/solid/cloud/system/CloudSystemExtAuthSocialEnabledIntegrationTest.java',
        'ateng-solid-cloud/ateng-solid-cloud-gateway/src/test/java/io/github/atengk/solid/cloud/gateway/CloudGatewayExtAuthSocialContractTest.java',
        'ateng-solid-cloud/ateng-solid-cloud-gateway/src/test/java/io/github/atengk/solid/cloud/gateway/CloudGatewayExtAuthSocialRouteIntegrationTest.java',
      ],
      classSuffixes: ['ExtAuthSocialProperties', 'SocialAppConfigProvider'],
      yamlMarkerBlocks: [
        { fileRelPath: 'ateng-solid-bootstrap/src/main/resources/application.yml', markerId: 'AUTH_SOCIAL_CFG' },
        {
          fileRelPath: 'ateng-solid-bootstrap/src/main/resources/application-local.example.yml',
          markerId: 'AUTH_SOCIAL_CFG',
        },
        {
          fileRelPath: 'ateng-solid-cloud/ateng-solid-cloud-auth/src/main/resources/application.yml',
          markerId: 'AUTH_SOCIAL_CFG',
        },
        {
          fileRelPath: 'ateng-solid-cloud/ateng-solid-cloud-auth/src/main/resources/application-local.example.yml',
          markerId: 'AUTH_SOCIAL_CFG',
        },
        {
          fileRelPath: 'ateng-solid-cloud/ateng-solid-cloud-system/src/main/resources/application.yml',
          markerId: 'AUTH_SOCIAL_CFG',
        },
        {
          fileRelPath: 'ateng-solid-cloud/ateng-solid-cloud-system/src/main/resources/application-local.example.yml',
          markerId: 'AUTH_SOCIAL_CFG',
        },
        {
          fileRelPath: 'ateng-solid-cloud/ateng-solid-cloud-gateway/src/main/resources/application.yml',
          markerId: 'AUTH_SOCIAL_CFG',
        },
        { fileRelPath: 'ateng-solid-cloud/application-cloud-local.example.yml', markerId: 'AUTH_SOCIAL_CFG' },
        { fileRelPath: 'deploy/nacos/ateng-solid-cloud-auth.yaml', markerId: 'AUTH_SOCIAL_CFG' },
        { fileRelPath: 'deploy/nacos/ateng-solid-cloud-system.yaml', markerId: 'AUTH_SOCIAL_CFG' },
        { fileRelPath: 'deploy/nacos/ateng-solid-cloud-gateway.yaml', markerId: 'AUTH_SOCIAL_CFG' },
      ],
      gatewayRouteIds: ['solid-ext-auth-social-bindings', 'solid-ext-auth-social'],
      gatewayExcludePaths: ['/admin/ext/auth-social/authorize', '/admin/ext/auth-social/callback'],
      securityExcludePaths: ['/admin/ext/auth-social/authorize', '/admin/ext/auth-social/callback'],
    },
    adminWeb: {
      moduleDirs: ['src/modules/ext-auth-social'],
      extraPaths: ['tests/extensions/extAuthSocialViews.spec.ts'],
      jsMarkerBlocks: [],
    },
    adminWebVben: {
      moduleDirs: ['apps/web-solid/src/modules/ext-auth-social'],
      extraPaths: [],
      jsMarkerBlocks: [],
      cspellWords: ['dingtalk', 'feishu', 'gitee', 'oidc', 'wecom'],
    },
    e2e: {
      extraPaths: [
        'e2e/src/mocks/oidc-mock-idp.ts',
        'e2e/src/clients/ext-auth-social-api-client.ts',
        'e2e/src/core/ext-auth-social-rules.ts',
        'e2e/src/pages/ext-auth-social-actions.ts',
        'e2e/tests/e2e/ext-auth-social.spec.ts',
        'e2e/tests/unit/ext-auth-social-rules.spec.ts',
      ],
    },
    compose: {
      markerIds: ['AUTH_SOCIAL_COMPOSE'],
      envVars: [
        'SOLID_EXT_AUTH_SOCIAL_ENABLED',
        'SOLID_SOCIAL_BOOT_ENABLED',
        'SOLID_EXT_AUTH_SOCIAL_ALLOWED_REDIRECT_ORIGINS',
        'SOLID_SOCIAL_GITHUB_CLIENT_ID',
        'SOLID_SOCIAL_GITHUB_CLIENT_SECRET',
        'SOLID_SOCIAL_GITEE_CLIENT_ID',
        'SOLID_SOCIAL_GITEE_CLIENT_SECRET',
        'SOLID_SOCIAL_WECOM_CORP_ID',
        'SOLID_SOCIAL_WECOM_AGENT_ID',
        'SOLID_SOCIAL_WECOM_CLIENT_SECRET',
        'SOLID_SOCIAL_DINGTALK_CLIENT_ID',
        'SOLID_SOCIAL_DINGTALK_CLIENT_SECRET',
        'SOLID_SOCIAL_DINGTALK_CORP_ID',
        'SOLID_SOCIAL_FEISHU_CLIENT_ID',
        'SOLID_SOCIAL_FEISHU_CLIENT_SECRET',
        'SOLID_SOCIAL_WECHAT_OPEN_CLIENT_ID',
        'SOLID_SOCIAL_WECHAT_OPEN_CLIENT_SECRET',
        'SOLID_SOCIAL_OIDC_ISSUER_URI',
        'SOLID_SOCIAL_OIDC_CLIENT_ID',
        'SOLID_SOCIAL_OIDC_CLIENT_SECRET',
      ],
      envDefaults: {
        SOLID_EXT_AUTH_SOCIAL_ALLOWED_REDIRECT_ORIGINS: '',
        SOLID_SOCIAL_GITHUB_CLIENT_ID: 'YOUR_SOCIAL_GITHUB_CLIENT_ID',
        SOLID_SOCIAL_GITHUB_CLIENT_SECRET: 'YOUR_SOCIAL_GITHUB_CLIENT_SECRET',
        SOLID_SOCIAL_GITEE_CLIENT_ID: 'YOUR_SOCIAL_GITEE_CLIENT_ID',
        SOLID_SOCIAL_GITEE_CLIENT_SECRET: 'YOUR_SOCIAL_GITEE_CLIENT_SECRET',
        SOLID_SOCIAL_WECOM_CORP_ID: 'YOUR_SOCIAL_WECOM_CORP_ID',
        SOLID_SOCIAL_WECOM_AGENT_ID: 'YOUR_SOCIAL_WECOM_AGENT_ID',
        SOLID_SOCIAL_WECOM_CLIENT_SECRET: 'YOUR_SOCIAL_WECOM_CLIENT_SECRET',
        SOLID_SOCIAL_DINGTALK_CLIENT_ID: 'YOUR_SOCIAL_DINGTALK_CLIENT_ID',
        SOLID_SOCIAL_DINGTALK_CLIENT_SECRET: 'YOUR_SOCIAL_DINGTALK_CLIENT_SECRET',
        SOLID_SOCIAL_DINGTALK_CORP_ID: '',
        SOLID_SOCIAL_FEISHU_CLIENT_ID: 'YOUR_SOCIAL_FEISHU_CLIENT_ID',
        SOLID_SOCIAL_FEISHU_CLIENT_SECRET: 'YOUR_SOCIAL_FEISHU_CLIENT_SECRET',
        SOLID_SOCIAL_WECHAT_OPEN_CLIENT_ID: 'YOUR_SOCIAL_WECHAT_OPEN_CLIENT_ID',
        SOLID_SOCIAL_WECHAT_OPEN_CLIENT_SECRET: 'YOUR_SOCIAL_WECHAT_OPEN_CLIENT_SECRET',
        SOLID_SOCIAL_OIDC_ISSUER_URI: '',
        SOLID_SOCIAL_OIDC_CLIENT_ID: 'YOUR_SOCIAL_OIDC_CLIENT_ID',
        SOLID_SOCIAL_OIDC_CLIENT_SECRET: 'YOUR_SOCIAL_OIDC_CLIENT_SECRET',
      },
    },
  },
  {
    id: 'auth-mfa',
    label: 'TOTP 多因素认证与恢复码',
    description: 'RFC 6238 TOTP 动态口令、一次性恢复码、二阶段挑战短路、强制首绑闭环与台账重置',
    requiresExtensions: [],
    requiresServer: true,
    skipProdFiles: false,
    anchorsExclusionPaths: [],
    anchorsExclusionMarkerIds: ['AUTH_MFA_DEP', 'AUTH_MFA_CFG', 'AUTH_MFA_COMPOSE'],
    anchorsExclusionPatterns: [/ateng\.boot\.mfa\./g, /ateng-boot-mfa/g],
    runtimeToggleConfigKeys: ['ateng.solid.ext.auth-mfa.enabled', 'ateng.boot.mfa.enabled'],
    runtimeToggleEnvVars: ['SOLID_EXT_AUTH_MFA_ENABLED'],
    server: {
      mavenModules: [
        'ateng-solid-ext-auth-mfa-api',
        'ateng-solid-ext-auth-mfa-auth',
        'ateng-solid-ext-auth-mfa-storage',
      ],
      hostDependencies: [
        {
          pomRelPath: 'ateng-solid-bootstrap/pom.xml',
          artifactId: 'ateng-solid-ext-auth-mfa-auth',
          markerId: 'AUTH_MFA_DEP',
        },
        {
          pomRelPath: 'ateng-solid-bootstrap/pom.xml',
          artifactId: 'ateng-solid-ext-auth-mfa-storage',
          markerId: 'AUTH_MFA_DEP',
        },
        {
          pomRelPath: 'ateng-solid-cloud/ateng-solid-cloud-auth/pom.xml',
          artifactId: 'ateng-solid-ext-auth-mfa-auth',
          markerId: 'AUTH_MFA_DEP',
        },
        {
          pomRelPath: 'ateng-solid-cloud/ateng-solid-cloud-system/pom.xml',
          artifactId: 'ateng-solid-ext-auth-mfa-storage',
          markerId: 'AUTH_MFA_DEP',
        },
      ],
      extraPaths: [
        'ateng-solid-cloud/ateng-solid-cloud-auth/src/main/java/io/github/atengk/solid/cloud/auth/config/ExtAuthMfaDubboReferenceConfiguration.java',
        'ateng-solid-cloud/ateng-solid-cloud-system/src/main/java/io/github/atengk/solid/cloud/system/facade/RemoteMfaCredentialDubboFacade.java',
        'ateng-solid-cloud/ateng-solid-cloud-auth/src/test/java/io/github/atengk/solid/cloud/auth/CloudAuthExtAuthMfaIntegrationTest.java',
        'ateng-solid-cloud/ateng-solid-cloud-system/src/test/java/io/github/atengk/solid/cloud/system/RemoteMfaCredentialDubboFacadeTest.java',
        'ateng-solid-cloud/ateng-solid-cloud-gateway/src/test/java/io/github/atengk/solid/cloud/gateway/CloudGatewayExtAuthMfaContractTest.java',
      ],
      classSuffixes: ['ExtAuthMfaProperties'],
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
      packageDependencies: [],
    },
    adminWebVben: {
      moduleDirs: ['apps/web-solid/src/modules/ext-auth-mfa'],
      extraPaths: [],
      jsMarkerBlocks: [],
      cspellWords: ['otpauth', 'totp'],
    },
    e2e: {
      extraPaths: [
        'e2e/src/clients/ext-auth-mfa-api-client.ts',
        'e2e/src/core/ext-auth-mfa-rules.ts',
        'e2e/src/pages/ext-auth-mfa-actions.ts',
        'e2e/src/utils/totp.ts',
        'e2e/tests/e2e/ext-auth-mfa.spec.ts',
        'e2e/tests/unit/ext-auth-mfa-rules.spec.ts',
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
  },
  {
    id: 'open-platform',
    label: '对外开放平台与出站 Webhook',
    description: 'HMAC-SHA256 开放 API 验权、单应用动态限流、双密钥宽限轮换与 SSRF 防护出站 Webhook',
    requiresExtensions: [],
    requiresServer: true,
    skipProdFiles: false,
    anchorsExclusionPaths: [],
    anchorsExclusionMarkerIds: ['OPEN_PLATFORM_DEP', 'OPEN_PLATFORM_CFG', 'OPEN_PLATFORM_COMPOSE'],
    anchorsExclusionPatterns: [/ateng\.boot\.webhook\./g, /ateng-boot-webhook/g],
    runtimeToggleConfigKeys: ['ateng.solid.ext.open-platform.enabled', 'ateng.boot.webhook.enabled'],
    runtimeToggleEnvVars: ['SOLID_EXT_OPEN_PLATFORM_ENABLED'],
    server: {
      mavenModules: ['ateng-solid-ext-open-platform'],
      hostDependencies: [
        {
          pomRelPath: 'ateng-solid-bootstrap/pom.xml',
          artifactId: 'ateng-solid-ext-open-platform',
          markerId: 'OPEN_PLATFORM_DEP',
        },
        {
          pomRelPath: 'ateng-solid-cloud/ateng-solid-cloud-system/pom.xml',
          artifactId: 'ateng-solid-ext-open-platform',
          markerId: 'OPEN_PLATFORM_DEP',
        },
      ],
      extraPaths: [
        'ateng-solid-bootstrap/src/test/java/io/github/atengk/solid/ExtOpenPlatformLifecycleAndApiIntegrationTest.java',
        'ateng-solid-bootstrap/src/test/java/io/github/atengk/solid/ExtOpenPlatformWebhookIntegrationTest.java',
        'ateng-solid-cloud/ateng-solid-cloud-system/src/test/java/io/github/atengk/solid/cloud/system/CloudSystemExtOpenPlatformAssemblyIntegrationTest.java',
        'ateng-solid-cloud/ateng-solid-cloud-system/src/test/java/io/github/atengk/solid/cloud/system/CloudSystemExtOpenPlatformEnabledIntegrationTest.java',
        'ateng-solid-cloud/ateng-solid-cloud-gateway/src/test/java/io/github/atengk/solid/cloud/gateway/CloudGatewayExtOpenPlatformContractTest.java',
        'ateng-solid-cloud/ateng-solid-cloud-gateway/src/test/java/io/github/atengk/solid/cloud/gateway/CloudGatewayExtOpenPlatformRouteIntegrationTest.java',
      ],
      classSuffixes: ['ExtOpenPlatformProperties'],
      yamlMarkerBlocks: [
        { fileRelPath: 'ateng-solid-bootstrap/src/main/resources/application.yml', markerId: 'OPEN_PLATFORM_CFG' },
        { fileRelPath: 'ateng-solid-bootstrap/src/main/resources/application-prod.yml', markerId: 'OPEN_PLATFORM_CFG' },
        {
          fileRelPath: 'ateng-solid-bootstrap/src/main/resources/application-local.example.yml',
          markerId: 'OPEN_PLATFORM_CFG',
        },
        {
          fileRelPath: 'ateng-solid-cloud/ateng-solid-cloud-system/src/main/resources/application.yml',
          markerId: 'OPEN_PLATFORM_CFG',
        },
        {
          fileRelPath: 'ateng-solid-cloud/ateng-solid-cloud-system/src/main/resources/application-prod.yml',
          markerId: 'OPEN_PLATFORM_CFG',
        },
        {
          fileRelPath: 'ateng-solid-cloud/ateng-solid-cloud-system/src/main/resources/application-local.example.yml',
          markerId: 'OPEN_PLATFORM_CFG',
        },
        {
          fileRelPath: 'ateng-solid-cloud/ateng-solid-cloud-gateway/src/main/resources/application.yml',
          markerId: 'OPEN_PLATFORM_CFG',
        },
        { fileRelPath: 'ateng-solid-cloud/application-cloud-local.example.yml', markerId: 'OPEN_PLATFORM_CFG' },
        { fileRelPath: 'deploy/nacos/ateng-solid-cloud-system.yaml', markerId: 'OPEN_PLATFORM_CFG' },
        { fileRelPath: 'deploy/nacos/ateng-solid-cloud-gateway.yaml', markerId: 'OPEN_PLATFORM_CFG' },
      ],
      javaMarkerBlocks: [
        {
          fileRelPath:
            'ateng-solid-cloud/ateng-solid-cloud-gateway/src/test/java/io/github/atengk/solid/cloud/gateway/CloudConfigTemplatesContractTest.java',
          markerId: 'OPEN_PLATFORM_CFG',
        },
        {
          fileRelPath:
            'ateng-solid-cloud/ateng-solid-cloud-gateway/src/test/java/io/github/atengk/solid/cloud/gateway/GatewayYamlBaselineTest.java',
          markerId: 'OPEN_PLATFORM_CFG',
        },
      ],
      gatewayRouteIds: ['solid-ext-open-platform-admin', 'solid-ext-open-platform-ingress'],
      gatewayExcludePaths: ['/open/**'],
      securityExcludePaths: [],
    },
    adminWeb: {
      moduleDirs: ['src/modules/ext-open-platform'],
      extraPaths: ['tests/extensions/extOpenPlatformViews.spec.ts'],
      jsMarkerBlocks: [],
    },
    adminWebVben: {
      moduleDirs: ['apps/web-solid/src/modules/ext-open-platform'],
      extraPaths: [],
      jsMarkerBlocks: [],
      cspellWords: ['hmac', 'ssrf', 'whsec'],
    },
    e2e: {
      extraPaths: [
        'e2e/src/clients/ext-open-platform-api-client.ts',
        'e2e/src/core/ext-open-platform-rules.ts',
        'e2e/src/mocks/webhook-mock-receiver.ts',
        'e2e/src/pages/ext-open-platform-actions.ts',
        'e2e/tests/e2e/ext-open-platform.spec.ts',
        'e2e/tests/unit/ext-open-platform-rules.spec.ts',
      ],
    },
    compose: {
      markerIds: ['OPEN_PLATFORM_COMPOSE'],
      envVars: [
        'SOLID_EXT_OPEN_PLATFORM_ENABLED',
        'SOLID_EXT_OPEN_PLATFORM_LOG_RETENTION_DAYS',
        'SOLID_EXT_OPEN_PLATFORM_DEFAULT_RL_PER_MIN',
      ],
      envDefaults: {
        SOLID_EXT_OPEN_PLATFORM_LOG_RETENTION_DAYS: '30',
        SOLID_EXT_OPEN_PLATFORM_DEFAULT_RL_PER_MIN: '600',
      },
    },
  },
  {
    id: 'screen',
    label: '实时数据大屏',
    description: '24 列拖拽编排大屏、白名单指标单点去重采样、双端点 WebSocket 实时推流与两步受控公开投屏',
    requiresExtensions: [],
    requiresServer: true,
    skipProdFiles: false,
    anchorsExclusionPaths: [],
    anchorsExclusionMarkerIds: ['SCREEN_DEP', 'SCREEN_CFG', 'SCREEN_PROXY', 'SCREEN_COMPOSE'],
    anchorsExclusionPatterns: [/@atengk\/(?:grid-layout-vue|echarts-vue)/g],
    runtimeToggleConfigKeys: ['ateng.solid.ext.screen.enabled', 'ateng.solid.ext.screen.realtime-enabled'],
    runtimeToggleEnvVars: ['SOLID_EXT_SCREEN_ENABLED', 'SOLID_EXT_SCREEN_REALTIME_ENABLED'],
    server: {
      mavenModules: ['ateng-solid-ext-screen'],
      hostDependencies: [
        {
          pomRelPath: 'ateng-solid-bootstrap/pom.xml',
          artifactId: 'ateng-solid-ext-screen',
          markerId: 'SCREEN_DEP',
        },
        {
          pomRelPath: 'ateng-solid-cloud/ateng-solid-cloud-system/pom.xml',
          artifactId: 'ateng-solid-ext-screen',
          markerId: 'SCREEN_DEP',
        },
      ],
      extraPaths: [
        'ateng-solid-bootstrap/src/test/java/io/github/atengk/solid/ExtScreenLifecycleAndApiIntegrationTest.java',
        'ateng-solid-bootstrap/src/test/java/io/github/atengk/solid/ExtScreenShareAndRealtimeIntegrationTest.java',
        'ateng-solid-cloud/ateng-solid-cloud-system/src/test/java/io/github/atengk/solid/cloud/system/CloudSystemExtScreenAssemblyIntegrationTest.java',
        'ateng-solid-cloud/ateng-solid-cloud-gateway/src/test/java/io/github/atengk/solid/cloud/gateway/CloudGatewayExtScreenContractTest.java',
        'ateng-solid-cloud/ateng-solid-cloud-gateway/src/test/java/io/github/atengk/solid/cloud/gateway/CloudGatewayExtScreenRouteIntegrationTest.java',
      ],
      classSuffixes: ['ExtScreenProperties', 'MetricDataProvider'],
      yamlMarkerBlocks: [
        { fileRelPath: 'ateng-solid-bootstrap/src/main/resources/application.yml', markerId: 'SCREEN_CFG' },
        { fileRelPath: 'ateng-solid-bootstrap/src/main/resources/application-dev.yml', markerId: 'SCREEN_CFG' },
        { fileRelPath: 'ateng-solid-bootstrap/src/main/resources/application-prod.yml', markerId: 'SCREEN_CFG' },
        {
          fileRelPath: 'ateng-solid-bootstrap/src/main/resources/application-local.example.yml',
          markerId: 'SCREEN_CFG',
        },
        {
          fileRelPath: 'ateng-solid-cloud/ateng-solid-cloud-system/src/main/resources/application.yml',
          markerId: 'SCREEN_CFG',
        },
        {
          fileRelPath: 'ateng-solid-cloud/ateng-solid-cloud-system/src/main/resources/application-dev.yml',
          markerId: 'SCREEN_CFG',
        },
        {
          fileRelPath: 'ateng-solid-cloud/ateng-solid-cloud-system/src/main/resources/application-prod.yml',
          markerId: 'SCREEN_CFG',
        },
        {
          fileRelPath: 'ateng-solid-cloud/ateng-solid-cloud-system/src/main/resources/application-local.example.yml',
          markerId: 'SCREEN_CFG',
        },
        {
          fileRelPath: 'ateng-solid-cloud/ateng-solid-cloud-gateway/src/main/resources/application.yml',
          markerId: 'SCREEN_CFG',
        },
        { fileRelPath: 'ateng-solid-cloud/application-cloud-local.example.yml', markerId: 'SCREEN_CFG' },
        { fileRelPath: 'deploy/nacos/ateng-solid-cloud-system.yaml', markerId: 'SCREEN_CFG' },
        { fileRelPath: 'deploy/nacos/ateng-solid-cloud-gateway.yaml', markerId: 'SCREEN_CFG' },
      ],
      javaMarkerBlocks: [
        {
          fileRelPath:
            'ateng-solid-cloud/ateng-solid-cloud-gateway/src/test/java/io/github/atengk/solid/cloud/gateway/CloudConfigTemplatesContractTest.java',
          markerId: 'SCREEN_CFG',
        },
        {
          fileRelPath:
            'ateng-solid-cloud/ateng-solid-cloud-gateway/src/test/java/io/github/atengk/solid/cloud/gateway/GatewayYamlBaselineTest.java',
          markerId: 'SCREEN_CFG',
        },
      ],
      gatewayRouteIds: ['solid-ext-screen-ws', 'solid-ext-screen-public', 'solid-ext-screen'],
      gatewayExcludePaths: ['/admin/ext/screen/ws', '/public/ext/screen/**'],
      securityExcludePaths: ['/admin/ext/screen/ws'],
    },
    adminWeb: {
      moduleDirs: ['src/modules/ext-screen'],
      extraPaths: ['tests/extensions/extScreenViews.spec.ts'],
      jsMarkerBlocks: [{ fileRelPath: 'vite.config.ts', markerId: 'SCREEN_PROXY' }],
      nginxMarkerBlocks: [{ fileRelPath: 'deploy/docker/default.conf.template', markerId: 'SCREEN_PROXY' }],
      packageDependencies: ['@atengk/grid-layout-vue', '@atengk/echarts-vue', 'echarts'],
    },
    adminWebVben: {
      moduleDirs: ['apps/web-solid/src/modules/ext-screen'],
      extraPaths: [],
      jsMarkerBlocks: [{ fileRelPath: 'apps/web-solid/vite.config.ts', markerId: 'SCREEN_PROXY' }],
      nginxMarkerBlocks: [{ fileRelPath: 'deploy/docker/default.conf.template', markerId: 'SCREEN_PROXY' }],
      cspellWords: ['droppable', 'gridstack', 'passcode', 'rtkt', 'scalebox'],
    },
    e2e: {
      extraPaths: [
        'e2e/src/clients/ext-screen-api-client.ts',
        'e2e/src/core/ext-screen-rules.ts',
        'e2e/src/pages/ext-screen-actions.ts',
        'e2e/tests/e2e/ext-screen.spec.ts',
        'e2e/tests/e2e/ext-screen-degraded.spec.ts',
        'e2e/tests/unit/ext-screen-rules.spec.ts',
      ],
    },
    compose: {
      markerIds: ['SCREEN_COMPOSE'],
      envVars: [
        'SOLID_EXT_SCREEN_ENABLED',
        'SOLID_EXT_SCREEN_REALTIME_ENABLED',
        'SOLID_EXT_SCREEN_DEMO_METRICS_ENABLED',
      ],
      envDefaults: {
        SOLID_EXT_SCREEN_DEMO_METRICS_ENABLED: 'false',
      },
    },
  },
  {
    id: 'message',
    label: '多通道消息模板与触达中心',
    description: '五类外部触达渠道加密托管、模板变量防注入预览、零 PII 混发与根行 CAS 不可变重发台账',
    requiresExtensions: [],
    requiresServer: true,
    skipProdFiles: false,
    anchorsExclusionPaths: [],
    anchorsExclusionMarkerIds: ['MESSAGE_DEP', 'MESSAGE_CFG', 'MESSAGE_COMPOSE'],
    anchorsExclusionPatterns: [/ateng\.boot\.notification\./g, /ateng-boot-notification/g],
    runtimeToggleConfigKeys: ['ateng.solid.ext.message.enabled'],
    runtimeToggleEnvVars: ['SOLID_EXT_MESSAGE_ENABLED'],
    server: {
      mavenModules: ['ateng-solid-ext-message'],
      hostDependencies: [
        {
          pomRelPath: 'ateng-solid-bootstrap/pom.xml',
          artifactId: 'ateng-solid-ext-message',
          markerId: 'MESSAGE_DEP',
        },
        {
          pomRelPath: 'ateng-solid-cloud/ateng-solid-cloud-system/pom.xml',
          artifactId: 'ateng-solid-ext-message',
          markerId: 'MESSAGE_DEP',
        },
      ],
      extraPaths: [
        'ateng-solid-bootstrap/src/test/java/io/github/atengk/solid/ExtMessageLifecycleAndApiIntegrationTest.java',
        'ateng-solid-bootstrap/src/test/java/io/github/atengk/solid/ExtMessageSendResendAndCleanupIntegrationTest.java',
        'ateng-solid-cloud/ateng-solid-cloud-system/src/test/java/io/github/atengk/solid/cloud/system/CloudSystemExtMessageAssemblyIntegrationTest.java',
        'ateng-solid-cloud/ateng-solid-cloud-gateway/src/test/java/io/github/atengk/solid/cloud/gateway/CloudGatewayExtMessageContractTest.java',
        'ateng-solid-cloud/ateng-solid-cloud-gateway/src/test/java/io/github/atengk/solid/cloud/gateway/CloudGatewayExtMessageRouteIntegrationTest.java',
      ],
      classSuffixes: ['ExtMessageProperties'],
      yamlMarkerBlocks: [
        { fileRelPath: 'ateng-solid-bootstrap/src/main/resources/application.yml', markerId: 'MESSAGE_CFG' },
        { fileRelPath: 'ateng-solid-bootstrap/src/main/resources/application-prod.yml', markerId: 'MESSAGE_CFG' },
        {
          fileRelPath: 'ateng-solid-bootstrap/src/main/resources/application-local.example.yml',
          markerId: 'MESSAGE_CFG',
        },
        {
          fileRelPath: 'ateng-solid-cloud/ateng-solid-cloud-system/src/main/resources/application.yml',
          markerId: 'MESSAGE_CFG',
        },
        {
          fileRelPath: 'ateng-solid-cloud/ateng-solid-cloud-system/src/main/resources/application-prod.yml',
          markerId: 'MESSAGE_CFG',
        },
        {
          fileRelPath: 'ateng-solid-cloud/ateng-solid-cloud-system/src/main/resources/application-local.example.yml',
          markerId: 'MESSAGE_CFG',
        },
        {
          fileRelPath: 'ateng-solid-cloud/ateng-solid-cloud-gateway/src/main/resources/application.yml',
          markerId: 'MESSAGE_CFG',
        },
        { fileRelPath: 'ateng-solid-cloud/application-cloud-local.example.yml', markerId: 'MESSAGE_CFG' },
        { fileRelPath: 'deploy/nacos/ateng-solid-cloud-system.yaml', markerId: 'MESSAGE_CFG' },
        { fileRelPath: 'deploy/nacos/ateng-solid-cloud-gateway.yaml', markerId: 'MESSAGE_CFG' },
      ],
      javaMarkerBlocks: [
        {
          fileRelPath:
            'ateng-solid-cloud/ateng-solid-cloud-gateway/src/test/java/io/github/atengk/solid/cloud/gateway/CloudConfigTemplatesContractTest.java',
          markerId: 'MESSAGE_CFG',
        },
      ],
      gatewayRouteIds: ['solid-ext-message'],
      gatewayExcludePaths: [],
      securityExcludePaths: [],
    },
    adminWeb: {
      moduleDirs: ['src/modules/ext-message'],
      extraPaths: ['tests/extensions/extMessageViews.spec.ts'],
      jsMarkerBlocks: [],
    },
    adminWebVben: {
      moduleDirs: ['apps/web-solid/src/modules/ext-message'],
      extraPaths: [],
      jsMarkerBlocks: [],
      cspellWords: [
        'aliyun',
        'chuanglan',
        'cloopen',
        'ctyun',
        'dingtalk',
        'extmsg',
        'feishu',
        'jdcloud',
        'qiniu',
        'retryable',
        'starttls',
        'unisms',
        'wathet',
        'wecom',
        'xoauth',
        'yunpian',
        'zhutong',
      ],
    },
    e2e: {
      extraPaths: [
        'e2e/src/clients/ext-message-api-client.ts',
        'e2e/src/core/ext-message-rules.ts',
        'e2e/src/mocks/message-webhook-mock-receiver.ts',
        'e2e/src/pages/ext-message-actions.ts',
        'e2e/tests/e2e/ext-message.spec.ts',
        'e2e/tests/unit/ext-message-rules.spec.ts',
      ],
    },
    compose: {
      markerIds: ['MESSAGE_COMPOSE'],
      envVars: ['SOLID_EXT_MESSAGE_ENABLED', 'SOLID_EXT_MESSAGE_ALLOW_PLATFORM_FALLBACK'],
      envDefaults: {
        SOLID_EXT_MESSAGE_ALLOW_PLATFORM_FALLBACK: 'false',
      },
    },
  },
  {
    id: 'task-center',
    label: '异步任务与大文件导入导出中心',
    description: 'DB + Redis 协同异步任务引擎、三模一步安全上传、租户与节点双层配额及万级流式 Excel 纠错闭环',
    requiresExtensions: [],
    requiresServer: true,
    skipProdFiles: false,
    anchorsExclusionPaths: [],
    anchorsExclusionMarkerIds: ['TASK_CENTER_DEP', 'TASK_CENTER_CFG', 'TASK_CENTER_COMPOSE'],
    anchorsExclusionPatterns: [/ateng\.solid\.ext\.task-center\./g, /ateng-solid-ext-task-center/g],
    runtimeToggleConfigKeys: ['ateng.solid.ext.task-center.enabled'],
    runtimeToggleEnvVars: ['SOLID_EXT_TASK_CENTER_ENABLED'],
    server: {
      mavenModules: ['ateng-solid-ext-task-center'],
      hostDependencies: [
        {
          pomRelPath: 'ateng-solid-bootstrap/pom.xml',
          artifactId: 'ateng-solid-ext-task-center',
          markerId: 'TASK_CENTER_DEP',
        },
        {
          pomRelPath: 'ateng-solid-cloud/ateng-solid-cloud-system/pom.xml',
          artifactId: 'ateng-solid-ext-task-center',
          markerId: 'TASK_CENTER_DEP',
        },
      ],
      extraPaths: [
        'ateng-solid-bootstrap/src/test/java/io/github/atengk/solid/ExtTaskCenterLifecycleAndApiIntegrationTest.java',
        'ateng-solid-bootstrap/src/test/java/io/github/atengk/solid/SysUserAsyncTaskIntegrationTest.java',
        'ateng-solid-cloud/ateng-solid-cloud-system/src/test/java/io/github/atengk/solid/cloud/system/CloudSystemExtTaskCenterAssemblyIntegrationTest.java',
        'ateng-solid-cloud/ateng-solid-cloud-system/src/test/java/io/github/atengk/solid/cloud/system/CloudSystemExtTaskCenterEnabledIntegrationTest.java',
        'ateng-solid-cloud/ateng-solid-cloud-gateway/src/test/java/io/github/atengk/solid/cloud/gateway/CloudGatewayExtTaskCenterContractTest.java',
        'ateng-solid-cloud/ateng-solid-cloud-gateway/src/test/java/io/github/atengk/solid/cloud/gateway/CloudGatewayExtTaskCenterRouteIntegrationTest.java',
      ],
      classSuffixes: ['ExtTaskCenterProperties', 'ExtTaskCenterPropertiesTest'],
      yamlMarkerBlocks: [
        { fileRelPath: 'ateng-solid-bootstrap/src/main/resources/application.yml', markerId: 'TASK_CENTER_CFG' },
        {
          fileRelPath: 'ateng-solid-bootstrap/src/main/resources/application-local.example.yml',
          markerId: 'TASK_CENTER_CFG',
        },
        {
          fileRelPath: 'ateng-solid-cloud/ateng-solid-cloud-system/src/main/resources/application.yml',
          markerId: 'TASK_CENTER_CFG',
        },
        {
          fileRelPath: 'ateng-solid-cloud/ateng-solid-cloud-system/src/main/resources/application-local.example.yml',
          markerId: 'TASK_CENTER_CFG',
        },
        {
          fileRelPath: 'ateng-solid-cloud/ateng-solid-cloud-gateway/src/main/resources/application.yml',
          markerId: 'TASK_CENTER_CFG',
        },
        { fileRelPath: 'ateng-solid-cloud/application-cloud-local.example.yml', markerId: 'TASK_CENTER_CFG' },
        { fileRelPath: 'deploy/nacos/ateng-solid-cloud-system.yaml', markerId: 'TASK_CENTER_CFG' },
        { fileRelPath: 'deploy/nacos/ateng-solid-cloud-gateway.yaml', markerId: 'TASK_CENTER_CFG' },
      ],
      javaMarkerBlocks: [
        {
          fileRelPath:
            'ateng-solid-cloud/ateng-solid-cloud-gateway/src/test/java/io/github/atengk/solid/cloud/gateway/CloudConfigTemplatesContractTest.java',
          markerId: 'TASK_CENTER_CFG',
        },
      ],
      gatewayRouteIds: ['solid-ext-task-center'],
      gatewayExcludePaths: [],
      securityExcludePaths: [],
    },
    adminWeb: {
      moduleDirs: ['src/modules/ext-task-center'],
      extraPaths: ['tests/extensions/extTaskCenterViews.spec.ts'],
      jsMarkerBlocks: [],
    },
    adminWebVben: {
      moduleDirs: ['apps/web-solid/src/modules/ext-task-center'],
      extraPaths: [],
      jsMarkerBlocks: [],
      cspellWords: ['taskcenter'],
    },
    desktop: {
      moduleDirs: ['src/modules/ext-task-center'],
      extraPaths: [
        'src/bridge/ext-task-center.ts',
        'src-tauri/src/modules/ext_task_center.rs',
        'src-tauri/capabilities/ext-task-center.json',
        'test/modules/ext-task-center.test.tsx',
      ],
      jsMarkerBlocks: [
        { fileRelPath: 'src/app/extension-wiring.ts', markerId: 'TASK_CENTER' },
        { fileRelPath: 'src/bridge/index.ts', markerId: 'TASK_CENTER' },
      ],
      rustMarkerBlocks: [
        { fileRelPath: 'src-tauri/src/modules/mod.rs', markerId: 'TASK_CENTER' },
        { fileRelPath: 'src-tauri/src/lib.rs', markerId: 'TASK_CENTER' },
      ],
      tomlMarkerBlocks: [{ fileRelPath: 'src-tauri/Cargo.toml', markerId: 'TASK_CENTER' }],
      packageDependencies: [],
    },
    e2e: {
      extraPaths: [
        'e2e/src/clients/ext-task-center-api-client.ts',
        'e2e/src/core/ext-task-center-rules.ts',
        'e2e/src/pages/ext-task-center-actions.ts',
        'e2e/tests/e2e/ext-task-center.spec.ts',
        'e2e/tests/unit/ext-task-center-rules.spec.ts',
      ],
    },
    compose: {
      markerIds: ['TASK_CENTER_COMPOSE'],
      envVars: ['SOLID_EXT_TASK_CENTER_ENABLED', 'SOLID_EXT_TASK_CENTER_UPLOAD_MODE'],
      envDefaults: {
        SOLID_EXT_TASK_CENTER_UPLOAD_MODE: 'AUTO',
      },
    },
  },
  {
    id: 'audit-diff',
    label: '字段级数据变更 Diff 审计',
    description: '基于 ateng-boot-audit-diff 与核心 SPI 的字段级数据变更审计（默认关闭、支持脱敏与同 trace 关联）',
    requiresExtensions: [],
    requiresServer: true,
    skipProdFiles: false,
    anchorsExclusionPaths: [],
    anchorsExclusionMarkerIds: ['AUDIT_DIFF_DEP', 'AUDIT_DIFF_CFG', 'AUDIT_DIFF_COMPOSE'],
    anchorsExclusionPatterns: [
      /ateng\.boot\.audit-diff\./g,
      /ateng-boot-audit-diff/g,
      /ateng\.solid\.ext\.audit-diff\./g,
      /ateng-solid-ext-audit-diff/g,
    ],
    runtimeToggleConfigKeys: ['ateng.solid.ext.audit-diff.enabled'],
    runtimeToggleEnvVars: ['SOLID_EXT_AUDIT_DIFF_ENABLED'],
    server: {
      mavenModules: ['ateng-solid-ext-audit-diff'],
      hostDependencies: [
        {
          pomRelPath: 'ateng-solid-bootstrap/pom.xml',
          artifactId: 'ateng-solid-ext-audit-diff',
          markerId: 'AUDIT_DIFF_DEP',
        },
        {
          pomRelPath: 'ateng-solid-cloud/ateng-solid-cloud-system/pom.xml',
          artifactId: 'ateng-solid-ext-audit-diff',
          markerId: 'AUDIT_DIFF_DEP',
        },
      ],
      extraPaths: [
        'ateng-solid-bootstrap/src/test/java/io/github/atengk/solid/ExtAuditDiffLifecycleAndApiIntegrationTest.java',
        'ateng-solid-bootstrap/src/test/java/io/github/atengk/solid/SystemGovernanceAuditDiffIntegrationTest.java',
        'ateng-solid-cloud/ateng-solid-cloud-system/src/test/java/io/github/atengk/solid/cloud/system/CloudSystemExtAuditDiffAssemblyIntegrationTest.java',
        'ateng-solid-cloud/ateng-solid-cloud-system/src/test/java/io/github/atengk/solid/cloud/system/CloudSystemExtAuditDiffEnabledIntegrationTest.java',
        'ateng-solid-cloud/ateng-solid-cloud-gateway/src/test/java/io/github/atengk/solid/cloud/gateway/CloudGatewayExtAuditDiffContractTest.java',
        'ateng-solid-cloud/ateng-solid-cloud-gateway/src/test/java/io/github/atengk/solid/cloud/gateway/CloudGatewayExtAuditDiffRouteIntegrationTest.java',
      ],
      classSuffixes: ['AuditDiffOperatorProvider', 'ExtAuditDiffProperties', 'ExtAuditDiffPropertiesTest'],
      yamlMarkerBlocks: [
        { fileRelPath: 'ateng-solid-bootstrap/src/main/resources/application.yml', markerId: 'AUDIT_DIFF_CFG' },
        {
          fileRelPath: 'ateng-solid-bootstrap/src/main/resources/application-local.example.yml',
          markerId: 'AUDIT_DIFF_CFG',
        },
        {
          fileRelPath: 'ateng-solid-cloud/ateng-solid-cloud-system/src/main/resources/application.yml',
          markerId: 'AUDIT_DIFF_CFG',
        },
        {
          fileRelPath: 'ateng-solid-cloud/ateng-solid-cloud-system/src/main/resources/application-local.example.yml',
          markerId: 'AUDIT_DIFF_CFG',
        },
        {
          fileRelPath: 'ateng-solid-cloud/ateng-solid-cloud-gateway/src/main/resources/application.yml',
          markerId: 'AUDIT_DIFF_CFG',
        },
        { fileRelPath: 'ateng-solid-cloud/application-cloud-local.example.yml', markerId: 'AUDIT_DIFF_CFG' },
        { fileRelPath: 'deploy/nacos/ateng-solid-cloud-system.yaml', markerId: 'AUDIT_DIFF_CFG' },
        { fileRelPath: 'deploy/nacos/ateng-solid-cloud-gateway.yaml', markerId: 'AUDIT_DIFF_CFG' },
      ],
      javaMarkerBlocks: [
        {
          fileRelPath:
            'ateng-solid-cloud/ateng-solid-cloud-gateway/src/test/java/io/github/atengk/solid/cloud/gateway/CloudConfigTemplatesContractTest.java',
          markerId: 'AUDIT_DIFF_CFG',
        },
      ],
      gatewayRouteIds: ['solid-ext-audit-diff'],
      gatewayExcludePaths: [],
      securityExcludePaths: [],
    },
    adminWeb: {
      moduleDirs: ['src/modules/ext-audit-diff'],
      extraPaths: ['tests/extensions/extAuditDiffViews.spec.ts'],
    },
    adminWebVben: {
      moduleDirs: ['apps/web-solid/src/modules/ext-audit-diff'],
      extraPaths: [],
      cspellWords: ['auditdiff'],
    },
    e2e: {
      extraPaths: [
        'e2e/src/clients/ext-audit-diff-api-client.ts',
        'e2e/src/core/ext-audit-diff-rules.ts',
        'e2e/src/pages/ext-audit-diff-actions.ts',
        'e2e/tests/e2e/ext-audit-diff.spec.ts',
        'e2e/tests/unit/ext-audit-diff-rules.spec.ts',
      ],
    },
    compose: {
      markerIds: ['AUDIT_DIFF_COMPOSE'],
      envVars: ['SOLID_EXT_AUDIT_DIFF_ENABLED', 'SOLID_EXT_AUDIT_DIFF_RETENTION_DAYS'],
      envDefaults: {
        SOLID_EXT_AUDIT_DIFF_RETENTION_DAYS: '180',
      },
    },
  },
  {
    id: 'sso-server',
    label: '企业统一身份源（OAuth 2.0 / OIDC IdP）',
    description:
      '基于 ateng-boot-oauth2-server 与三切片双装配的企业统一身份源（Discovery/JWKS、两阶段授权确认、托管 JWK 轮换与路径级动态 CORS）',
    requiresExtensions: [],
    requiresServer: true,
    skipProdFiles: false,
    anchorsExclusionPaths: [],
    anchorsExclusionMarkerIds: ['SSO_SERVER_DEP', 'SSO_SERVER_CFG', 'SSO_SERVER_PROXY', 'SSO_SERVER_COMPOSE'],
    anchorsExclusionPatterns: [
      /ateng\.boot\.oauth2\.server\./g,
      /ateng-boot-oauth2-server/g,
      /ateng\.solid\.ext\.sso-server\./g,
      /ateng-solid-ext-sso-server(?:-(?:api|auth|storage))?/g,
    ],
    runtimeToggleConfigKeys: ['ateng.solid.ext.sso-server.enabled'],
    runtimeToggleEnvVars: ['SOLID_EXT_SSO_SERVER_ENABLED'],
    server: {
      mavenModules: [
        'ateng-solid-ext-sso-server-api',
        'ateng-solid-ext-sso-server-auth',
        'ateng-solid-ext-sso-server-storage',
      ],
      hostDependencies: [
        {
          pomRelPath: 'ateng-solid-bootstrap/pom.xml',
          artifactId: 'ateng-solid-ext-sso-server-auth',
          markerId: 'SSO_SERVER_DEP',
        },
        {
          pomRelPath: 'ateng-solid-bootstrap/pom.xml',
          artifactId: 'ateng-solid-ext-sso-server-storage',
          markerId: 'SSO_SERVER_DEP',
        },
        {
          pomRelPath: 'ateng-solid-cloud/ateng-solid-cloud-auth/pom.xml',
          artifactId: 'ateng-solid-ext-sso-server-auth',
          markerId: 'SSO_SERVER_DEP',
        },
        {
          pomRelPath: 'ateng-solid-cloud/ateng-solid-cloud-system/pom.xml',
          artifactId: 'ateng-solid-ext-sso-server-storage',
          markerId: 'SSO_SERVER_DEP',
        },
      ],
      extraPaths: [
        'ateng-solid-cloud/ateng-solid-cloud-auth/src/main/java/io/github/atengk/solid/cloud/auth/config/ExtSsoServerDubboReferenceConfiguration.java',
        'ateng-solid-cloud/ateng-solid-cloud-system/src/main/java/io/github/atengk/solid/cloud/system/facade/RemoteSsoServerRuntimeDubboFacade.java',
        'ateng-solid-cloud/ateng-solid-cloud-gateway/src/main/java/io/github/atengk/solid/cloud/gateway/config/SsoServerGatewayCorsOriginProvider.java',
        'ateng-solid-cloud/ateng-solid-cloud-auth/src/test/java/io/github/atengk/solid/cloud/auth/CloudAuthExtSsoServerIntegrationTest.java',
        'ateng-solid-cloud/ateng-solid-cloud-system/src/test/java/io/github/atengk/solid/cloud/system/RemoteSsoServerRuntimeDubboFacadeTest.java',
        'ateng-solid-cloud/ateng-solid-cloud-gateway/src/test/java/io/github/atengk/solid/cloud/gateway/CloudGatewayExtSsoServerContractAndRouteTest.java',
      ],
      classSuffixes: [
        'ExtSsoServerProperties',
        'SsoClientLoader',
        'SsoConsentStore',
        'SsoJwkSetProvider',
        'SsoJwsSigner',
        'SsoSubjectResolver',
        'SsoUserClaimsProvider',
      ],
      yamlMarkerBlocks: [
        { fileRelPath: 'ateng-solid-bootstrap/src/main/resources/application.yml', markerId: 'SSO_SERVER_CFG' },
        {
          fileRelPath: 'ateng-solid-cloud/ateng-solid-cloud-auth/src/main/resources/application.yml',
          markerId: 'SSO_SERVER_CFG',
        },
        {
          fileRelPath: 'ateng-solid-cloud/ateng-solid-cloud-system/src/main/resources/application.yml',
          markerId: 'SSO_SERVER_CFG',
        },
        {
          fileRelPath: 'ateng-solid-cloud/ateng-solid-cloud-gateway/src/main/resources/application.yml',
          markerId: 'SSO_SERVER_CFG',
        },
        { fileRelPath: 'deploy/nacos/ateng-solid-cloud-auth.yaml', markerId: 'SSO_SERVER_CFG' },
        { fileRelPath: 'deploy/nacos/ateng-solid-cloud-system.yaml', markerId: 'SSO_SERVER_CFG' },
        { fileRelPath: 'deploy/nacos/ateng-solid-cloud-gateway.yaml', markerId: 'SSO_SERVER_CFG' },
      ],
      javaMarkerBlocks: [
        {
          fileRelPath:
            'ateng-solid-cloud/ateng-solid-cloud-gateway/src/test/java/io/github/atengk/solid/cloud/gateway/CloudConfigTemplatesContractTest.java',
          markerId: 'SSO_SERVER_CFG',
        },
        {
          fileRelPath:
            'ateng-solid-cloud/ateng-solid-cloud-gateway/src/test/java/io/github/atengk/solid/cloud/gateway/GatewayYamlBaselineTest.java',
          markerId: 'SSO_SERVER_CFG',
        },
      ],
      gatewayRouteIds: [
        'solid-ext-sso-server-wellknown',
        'solid-ext-sso-server-protocol',
        'solid-ext-sso-server-auth-admin',
        'solid-ext-sso-server-manage',
      ],
      gatewayExcludePaths: ['/.well-known/*', '/oauth2/*'],
      securityExcludePaths: [],
    },
    adminWeb: {
      moduleDirs: ['src/modules/ext-sso-server'],
      extraPaths: ['tests/extensions/extSsoServerViews.spec.ts'],
      jsMarkerBlocks: [{ fileRelPath: 'vite.config.ts', markerId: 'SSO_SERVER_PROXY' }],
      nginxMarkerBlocks: [{ fileRelPath: 'deploy/docker/default.conf.template', markerId: 'SSO_SERVER_PROXY' }],
    },
    adminWebVben: {
      moduleDirs: ['apps/web-solid/src/modules/ext-sso-server'],
      extraPaths: [],
      jsMarkerBlocks: [{ fileRelPath: 'apps/web-solid/vite.config.ts', markerId: 'SSO_SERVER_PROXY' }],
      nginxMarkerBlocks: [{ fileRelPath: 'deploy/docker/default.conf.template', markerId: 'SSO_SERVER_PROXY' }],
      cspellWords: [
        'authreq',
        'jwks',
        'oidc',
        'openid',
        'pkce',
        'reauth',
        'rememberable',
        'ssocli',
        'ssosec',
        'userinfo',
      ],
    },
    e2e: {
      extraPaths: [
        'e2e/src/clients/ext-sso-server-api-client.ts',
        'e2e/src/core/ext-sso-server-rules.ts',
        'e2e/src/pages/ext-sso-server-actions.ts',
        'e2e/tests/e2e/ext-sso-server.spec.ts',
        'e2e/tests/unit/ext-sso-server-rules.spec.ts',
      ],
    },
    compose: {
      markerIds: ['SSO_SERVER_COMPOSE'],
      envVars: [
        'SOLID_EXT_SSO_SERVER_ENABLED',
        'SOLID_EXT_SSO_SERVER_ISSUER',
        'SOLID_EXT_SSO_SERVER_ADMIN_ORIGIN',
        'SOLID_EXT_SSO_SERVER_ALLOW_INSECURE_HTTP',
        'SOLID_EXT_SSO_SERVER_ALLOWED_CUSTOM_SCHEMES',
      ],
      envDefaults: {
        SOLID_EXT_SSO_SERVER_ISSUER: '',
        SOLID_EXT_SSO_SERVER_ADMIN_ORIGIN: 'http://localhost:28000',
        SOLID_EXT_SSO_SERVER_ALLOW_INSECURE_HTTP: 'false',
        SOLID_EXT_SSO_SERVER_ALLOWED_CUSTOM_SCHEMES: '',
      },
    },
  },
  {
    id: 'workflow',
    label: '轻量审批工作流引擎',
    description:
      '基于 ateng-boot-workflow 的声明式审批流程引擎、双轨规范表单、三模安全附件防嫁接、多视角 HIDDEN 仲裁与内置风险打标处理器',
    requiresExtensions: [],
    requiresServer: true,
    skipProdFiles: false,
    anchorsExclusionPaths: [],
    anchorsExclusionMarkerIds: ['WORKFLOW_DEP', 'WORKFLOW_CFG', 'WORKFLOW_COMPOSE', 'WORKFLOW_CHUNK'],
    anchorsExclusionPatterns: [
      /ateng\.boot\.workflow\./g,
      /ateng-boot-workflow/g,
      /ateng\.solid\.ext\.workflow\./g,
      /ateng-solid-ext-workflow(?:-api)?/g,
      /@atengk\/(?:flow-vue|form-designer-vue)/g,
    ],
    runtimeToggleConfigKeys: ['ateng.solid.ext.workflow.enabled'],
    runtimeToggleEnvVars: ['SOLID_EXT_WORKFLOW_ENABLED'],
    server: {
      mavenModules: ['ateng-solid-ext-workflow-api', 'ateng-solid-ext-workflow'],
      hostDependencies: [
        {
          pomRelPath: 'ateng-solid-bootstrap/pom.xml',
          artifactId: 'ateng-solid-ext-workflow-api',
          markerId: 'WORKFLOW_DEP',
        },
        {
          pomRelPath: 'ateng-solid-bootstrap/pom.xml',
          artifactId: 'ateng-solid-ext-workflow',
          markerId: 'WORKFLOW_DEP',
        },
        {
          pomRelPath: 'ateng-solid-cloud/ateng-solid-cloud-system/pom.xml',
          artifactId: 'ateng-solid-ext-workflow-api',
          markerId: 'WORKFLOW_DEP',
        },
        {
          pomRelPath: 'ateng-solid-cloud/ateng-solid-cloud-system/pom.xml',
          artifactId: 'ateng-solid-ext-workflow',
          markerId: 'WORKFLOW_DEP',
        },
      ],
      extraPaths: [
        'ateng-solid-bootstrap/src/test/java/io/github/atengk/solid/ExtWorkflowLifecycleAndApiIntegrationTest.java',
        'ateng-solid-cloud/ateng-solid-cloud-system/src/main/java/io/github/atengk/solid/cloud/system/facade/RemoteWorkflowDubboFacade.java',
        'ateng-solid-cloud/ateng-solid-cloud-gateway/src/test/java/io/github/atengk/solid/cloud/gateway/CloudGatewayExtWorkflowContractTest.java',
        'ateng-solid-cloud/ateng-solid-cloud-gateway/src/test/java/io/github/atengk/solid/cloud/gateway/CloudGatewayExtWorkflowRouteIntegrationTest.java',
      ],
      classSuffixes: [
        'ExtWorkflowProperties',
        'WorkflowServiceTaskHandler',
        'WorkflowAssigneeResolver',
        'WorkflowAssigneeResolverTest',
        'WorkflowOperatorProvider',
        'WorkflowTenantProvider',
      ],
      yamlMarkerBlocks: [
        { fileRelPath: 'ateng-solid-bootstrap/src/main/resources/application.yml', markerId: 'WORKFLOW_CFG' },
        {
          fileRelPath: 'ateng-solid-cloud/ateng-solid-cloud-system/src/main/resources/application.yml',
          markerId: 'WORKFLOW_CFG',
        },
        {
          fileRelPath: 'ateng-solid-cloud/ateng-solid-cloud-gateway/src/main/resources/application.yml',
          markerId: 'WORKFLOW_CFG',
        },
        { fileRelPath: 'deploy/nacos/ateng-solid-cloud-system.yaml', markerId: 'WORKFLOW_CFG' },
        { fileRelPath: 'deploy/nacos/ateng-solid-cloud-gateway.yaml', markerId: 'WORKFLOW_CFG' },
      ],
      gatewayRouteIds: ['solid-ext-workflow'],
      gatewayExcludePaths: [],
      securityExcludePaths: [],
    },
    adminWeb: {
      moduleDirs: ['src/modules/ext-workflow'],
      extraPaths: ['tests/extensions/extWorkflowViews.spec.ts'],
      jsMarkerBlocks: [{ fileRelPath: 'vite.config.ts', markerId: 'WORKFLOW_CHUNK' }],
      packageDependencies: [
        '@atengk/flow-vue',
        '@atengk/form-designer-vue',
        '@logicflow/core',
        '@logicflow/extension',
      ],
    },
    adminWebVben: {
      moduleDirs: ['apps/web-solid/src/modules/ext-workflow'],
      extraPaths: [],
      jsMarkerBlocks: [],
      cspellWords: ['jscode', 'spel'],
    },
    desktop: {
      moduleDirs: ['src/modules/ext-workflow'],
      extraPaths: [
        'src/bridge/ext-workflow.ts',
        'src-tauri/src/modules/ext_workflow.rs',
        'src-tauri/capabilities/ext-workflow.json',
        'test/modules/ext-workflow.test.tsx',
      ],
      jsMarkerBlocks: [
        { fileRelPath: 'src/app/extension-wiring.ts', markerId: 'WORKFLOW' },
        { fileRelPath: 'src/bridge/index.ts', markerId: 'WORKFLOW' },
      ],
      rustMarkerBlocks: [
        { fileRelPath: 'src-tauri/src/modules/mod.rs', markerId: 'WORKFLOW' },
        { fileRelPath: 'src-tauri/src/lib.rs', markerId: 'WORKFLOW' },
      ],
      tomlMarkerBlocks: [{ fileRelPath: 'src-tauri/Cargo.toml', markerId: 'WORKFLOW' }],
      packageDependencies: [],
    },
    e2e: {
      extraPaths: [
        'e2e/src/clients/ext-workflow-api-client.ts',
        'e2e/src/core/ext-workflow-rules.ts',
        'e2e/src/pages/ext-workflow-actions.ts',
        'e2e/tests/e2e/ext-workflow.spec.ts',
        'e2e/tests/e2e/ext-workflow-desktop.spec.ts',
        'e2e/tests/unit/ext-workflow-rules.spec.ts',
      ],
    },
    compose: {
      markerIds: ['WORKFLOW_COMPOSE'],
      envVars: [
        'SOLID_EXT_WORKFLOW_ENABLED',
        'SOLID_EXT_WORKFLOW_UPLOAD_MODE',
        'SOLID_EXT_WORKFLOW_NOTICE_ENABLED',
      ],
      envDefaults: {
        SOLID_EXT_WORKFLOW_UPLOAD_MODE: 'AUTO',
        SOLID_EXT_WORKFLOW_NOTICE_ENABLED: 'true',
      },
    },
  },
  {
    id: 'pay',
    label: '多租户统一商业支付中心',
    description:
      '基于 ateng-boot-pay 的多租户微信支付 V3 / 支付宝 / MOCK 沙箱统一收单、退款、防伪单入口回调、三源流式对账与差异复核闭环',
    requiresExtensions: [],
    requiresServer: true,
    skipProdFiles: false,
    anchorsExclusionPaths: [],
    anchorsExclusionMarkerIds: ['PAY_DEP', 'PAY_CFG', 'PAY_COMPOSE'],
    anchorsExclusionPatterns: [
      /ateng\.boot\.pay\./g,
      /ateng-boot-pay/g,
      /ateng\.solid\.ext\.pay\./g,
      /ateng-solid-ext-pay/g,
    ],
    runtimeToggleConfigKeys: ['ateng.solid.ext.pay.enabled'],
    runtimeToggleEnvVars: ['SOLID_EXT_PAY_ENABLED'],
    server: {
      mavenModules: ['ateng-solid-ext-pay'],
      hostDependencies: [
        {
          pomRelPath: 'ateng-solid-bootstrap/pom.xml',
          artifactId: 'ateng-solid-ext-pay',
          markerId: 'PAY_DEP',
        },
        {
          pomRelPath: 'ateng-solid-cloud/ateng-solid-cloud-system/pom.xml',
          artifactId: 'ateng-solid-ext-pay',
          markerId: 'PAY_DEP',
        },
      ],
      extraPaths: [
        'ateng-solid-bootstrap/src/test/java/io/github/atengk/solid/ExtPayMerchantLifecycleAndApiIntegrationTest.java',
        'ateng-solid-bootstrap/src/test/java/io/github/atengk/solid/ExtPayTradeAndNotifyIntegrationTest.java',
        'ateng-solid-bootstrap/src/test/java/io/github/atengk/solid/ExtPayReconcileIntegrationTest.java',
        'ateng-solid-cloud/ateng-solid-cloud-system/src/test/java/io/github/atengk/solid/cloud/system/CloudSystemExtPayDualModeIntegrationTest.java',
        'ateng-solid-cloud/ateng-solid-cloud-gateway/src/test/java/io/github/atengk/solid/cloud/gateway/CloudGatewayExtPayContractTest.java',
        'ateng-solid-cloud/ateng-solid-cloud-gateway/src/test/java/io/github/atengk/solid/cloud/gateway/CloudGatewayExtPayRouteIntegrationTest.java',
      ],
      classSuffixes: ['ExtPayProperties'],
      yamlMarkerBlocks: [
        { fileRelPath: 'ateng-solid-bootstrap/src/main/resources/application.yml', markerId: 'PAY_CFG' },
        {
          fileRelPath: 'ateng-solid-cloud/ateng-solid-cloud-system/src/main/resources/application.yml',
          markerId: 'PAY_CFG',
        },
        {
          fileRelPath: 'ateng-solid-cloud/ateng-solid-cloud-gateway/src/main/resources/application.yml',
          markerId: 'PAY_CFG',
        },
        { fileRelPath: 'deploy/nacos/ateng-solid-cloud-system.yaml', markerId: 'PAY_CFG' },
        { fileRelPath: 'deploy/nacos/ateng-solid-cloud-gateway.yaml', markerId: 'PAY_CFG' },
      ],
      javaMarkerBlocks: [
        {
          fileRelPath:
            'ateng-solid-cloud/ateng-solid-cloud-gateway/src/test/java/io/github/atengk/solid/cloud/gateway/CloudConfigTemplatesContractTest.java',
          markerId: 'PAY_CFG',
        },
        {
          fileRelPath:
            'ateng-solid-cloud/ateng-solid-cloud-gateway/src/test/java/io/github/atengk/solid/cloud/gateway/GatewayYamlBaselineTest.java',
          markerId: 'PAY_CFG',
        },
      ],
      gatewayRouteIds: ['solid-ext-pay-notify', 'solid-ext-pay-admin'],
      gatewayExcludePaths: ['/public/ext/pay/notify/**'],
      securityExcludePaths: [],
    },
    adminWeb: {
      moduleDirs: ['src/modules/ext-pay'],
      extraPaths: ['tests/extensions/extPayViews.spec.ts'],
      jsMarkerBlocks: [],
      packageDependencies: [],
    },
    adminWebVben: {
      moduleDirs: ['apps/web-solid/src/modules/ext-pay'],
      extraPaths: [],
      jsMarkerBlocks: [],
      cspellWords: ['alipay', 'extpay', 'jsapi', 'mchid', 'notifytoken', 'wechatpay'],
    },
    e2e: {
      extraPaths: [
        'e2e/src/clients/ext-pay-api-client.ts',
        'e2e/src/core/ext-pay-rules.ts',
        'e2e/src/pages/ext-pay-actions.ts',
        'e2e/tests/e2e/ext-pay.spec.ts',
        'e2e/tests/unit/ext-pay-rules.spec.ts',
      ],
    },
    compose: {
      markerIds: ['PAY_COMPOSE'],
      envVars: [
        'SOLID_EXT_PAY_ENABLED',
        'SOLID_EXT_PAY_ALLOW_MOCK_IN_PROD',
        'SOLID_EXT_PAY_PUBLIC_NOTIFY_BASE_URL',
      ],
      envDefaults: {
        SOLID_EXT_PAY_ALLOW_MOCK_IN_PROD: 'false',
        SOLID_EXT_PAY_PUBLIC_NOTIFY_BASE_URL: 'https://pay-notify.example.com',
      },
    },
  },
  {
    id: 'document',
    label: '文档模板套打与 PDF 安全治理中心',
    description:
      '基于 ateng-boot-document 的多租户 Word/PDF 模板安全套打、双域视觉印章、固定六步 PDF 治理管道、可选 Gotenberg 转换与三档正交归档台账',
    requiresExtensions: [],
    requiresServer: true,
    skipProdFiles: false,
    anchorsExclusionPaths: [],
    anchorsExclusionMarkerIds: ['DOCUMENT_DEP', 'DOCUMENT_CFG', 'DOCUMENT_COMPOSE', 'DOCUMENT_CHUNK', 'DOCUMENT_NGINX'],
    anchorsExclusionPatterns: [
      /ateng\.solid\.ext\.document\./g,
      /ateng-solid-ext-document/g,
      /@atengk\/file-viewer-vue/g,
      /@atengk\/print-vue/g,
    ],
    runtimeToggleConfigKeys: ['ateng.solid.ext.document.enabled'],
    runtimeToggleEnvVars: ['SOLID_EXT_DOCUMENT_ENABLED'],
    server: {
      mavenModules: ['ateng-solid-ext-document'],
      hostDependencies: [
        {
          pomRelPath: 'ateng-solid-bootstrap/pom.xml',
          artifactId: 'ateng-solid-ext-document',
          markerId: 'DOCUMENT_DEP',
        },
        {
          pomRelPath: 'ateng-solid-cloud/ateng-solid-cloud-system/pom.xml',
          artifactId: 'ateng-solid-ext-document',
          markerId: 'DOCUMENT_DEP',
        },
      ],
      extraPaths: [
        'ateng-solid-bootstrap/src/test/java/io/github/atengk/solid/ExtDocumentTemplateAndSealIntegrationTest.java',
        'ateng-solid-bootstrap/src/test/java/io/github/atengk/solid/ExtDocumentRenderGovernAndCleanupIntegrationTest.java',
        'ateng-solid-cloud/ateng-solid-cloud-system/src/test/java/io/github/atengk/solid/cloud/system/CloudSystemExtDocumentDualModeIntegrationTest.java',
        'ateng-solid-cloud/ateng-solid-cloud-gateway/src/test/java/io/github/atengk/solid/cloud/gateway/CloudGatewayExtDocumentContractTest.java',
        'ateng-solid-cloud/ateng-solid-cloud-gateway/src/test/java/io/github/atengk/solid/cloud/gateway/CloudGatewayExtDocumentRouteIntegrationTest.java',
      ],
      classSuffixes: ['ExtDocumentProperties'],
      yamlMarkerBlocks: [
        { fileRelPath: 'ateng-solid-bootstrap/src/main/resources/application.yml', markerId: 'DOCUMENT_CFG' },
        {
          fileRelPath: 'ateng-solid-bootstrap/src/main/resources/application-local.example.yml',
          markerId: 'DOCUMENT_CFG',
        },
        {
          fileRelPath: 'ateng-solid-cloud/ateng-solid-cloud-system/src/main/resources/application.yml',
          markerId: 'DOCUMENT_CFG',
        },
        {
          fileRelPath: 'ateng-solid-cloud/ateng-solid-cloud-system/src/main/resources/application-local.example.yml',
          markerId: 'DOCUMENT_CFG',
        },
        {
          fileRelPath: 'ateng-solid-cloud/ateng-solid-cloud-gateway/src/main/resources/application.yml',
          markerId: 'DOCUMENT_CFG',
        },
        { fileRelPath: 'ateng-solid-cloud/application-cloud-local.example.yml', markerId: 'DOCUMENT_CFG' },
        { fileRelPath: 'deploy/nacos/ateng-solid-cloud-system.yaml', markerId: 'DOCUMENT_CFG' },
        { fileRelPath: 'deploy/nacos/ateng-solid-cloud-gateway.yaml', markerId: 'DOCUMENT_CFG' },
      ],
      javaMarkerBlocks: [
        {
          fileRelPath:
            'ateng-solid-cloud/ateng-solid-cloud-gateway/src/test/java/io/github/atengk/solid/cloud/gateway/CloudConfigTemplatesContractTest.java',
          markerId: 'DOCUMENT_CFG',
        },
      ],
      gatewayRouteIds: ['solid-ext-document'],
      gatewayExcludePaths: [],
      securityExcludePaths: [],
    },
    adminWeb: {
      moduleDirs: ['src/modules/ext-document'],
      extraPaths: ['tests/extensions/extDocumentViews.spec.ts', 'public/file-viewer'],
      jsMarkerBlocks: [{ fileRelPath: 'vite.config.ts', markerId: 'DOCUMENT_CHUNK' }],
      nginxMarkerBlocks: [{ fileRelPath: 'deploy/docker/default.conf.template', markerId: 'DOCUMENT_NGINX' }],
      packageDependencies: ['@atengk/file-viewer-vue', '@atengk/print-vue'],
      packageScripts: ['predev', 'prebuild'],
    },
    adminWebVben: {
      moduleDirs: ['apps/web-solid/src/modules/ext-document'],
      extraPaths: [],
      jsMarkerBlocks: [],
      nginxMarkerBlocks: [],
      cspellWords: ['acroform', 'extdoc', 'gotenberg'],
      packageDependencies: [],
      packageScripts: [],
    },
    desktop: {
      moduleDirs: ['src/modules/ext-document'],
      extraPaths: [
        'src/bridge/ext-document.ts',
        'src-tauri/src/modules/ext_document.rs',
        'src-tauri/capabilities/ext-document.json',
        'test/modules/ext-document.test.tsx',
      ],
      jsMarkerBlocks: [
        { fileRelPath: 'src/app/extension-wiring.ts', markerId: 'DOCUMENT' },
        { fileRelPath: 'src/bridge/index.ts', markerId: 'DOCUMENT' },
      ],
      rustMarkerBlocks: [
        { fileRelPath: 'src-tauri/src/modules/mod.rs', markerId: 'DOCUMENT' },
        { fileRelPath: 'src-tauri/src/lib.rs', markerId: 'DOCUMENT' },
      ],
      tomlMarkerBlocks: [{ fileRelPath: 'src-tauri/Cargo.toml', markerId: 'DOCUMENT' }],
      packageDependencies: ['pdfjs-dist'],
    },
    e2e: {
      extraPaths: [
        'e2e/src/mocks/gotenberg-mock-server.ts',
        'e2e/src/clients/ext-document-api-client.ts',
        'e2e/src/core/ext-document-rules.ts',
        'e2e/src/pages/ext-document-actions.ts',
        'e2e/tests/e2e/ext-document.spec.ts',
        'e2e/tests/e2e/ext-document-desktop.spec.ts',
        'e2e/tests/unit/ext-document-rules.spec.ts',
      ],
    },
    compose: {
      markerIds: ['DOCUMENT_COMPOSE'],
      envVars: [
        'SOLID_EXT_DOCUMENT_ENABLED',
        'SOLID_DOCUMENT_GOTENBERG_ENABLED',
        'SOLID_DOCUMENT_GOTENBERG_URL',
      ],
      envDefaults: {
        SOLID_DOCUMENT_GOTENBERG_ENABLED: 'false',
        SOLID_DOCUMENT_GOTENBERG_URL: '',
      },
    },
  },
  {
    id: 'i18n',
    label: '企业动态多语言国际化治理',
    description:
      '基于 ateng-boot-i18n 的双切片零库认证只读 L2、读侧拷贝翻译、多租户物理删除还原基线、强 ETag/304 公开语言包与双轨原地无刷新热切换',
    requiresExtensions: [],
    requiresServer: true,
    skipProdFiles: false,
    anchorsExclusionPaths: [],
    anchorsExclusionMarkerIds: ['I18N_DEP', 'I18N_CFG', 'I18N_COMPOSE'],
    anchorsExclusionPatterns: [
      /ateng\.boot\.i18n\./g,
      /ateng-boot-i18n/g,
      /ateng\.solid\.ext\.i18n\./g,
      /ateng-solid-ext-i18n(?:-runtime)?/g,
    ],
    runtimeToggleConfigKeys: ['ateng.solid.ext.i18n.enabled'],
    runtimeToggleEnvVars: ['SOLID_EXT_I18N_ENABLED'],
    server: {
      mavenModules: ['ateng-solid-ext-i18n-runtime', 'ateng-solid-ext-i18n'],
      hostDependencies: [
        {
          pomRelPath: 'ateng-solid-bootstrap/pom.xml',
          artifactId: 'ateng-solid-ext-i18n-runtime',
          markerId: 'I18N_DEP',
        },
        {
          pomRelPath: 'ateng-solid-bootstrap/pom.xml',
          artifactId: 'ateng-solid-ext-i18n',
          markerId: 'I18N_DEP',
        },
        {
          pomRelPath: 'ateng-solid-bootstrap/pom.xml',
          artifactId: 'ateng-boot-i18n',
          markerId: 'I18N_DEP',
        },
        {
          pomRelPath: 'ateng-solid-cloud/ateng-solid-cloud-auth/pom.xml',
          artifactId: 'ateng-solid-ext-i18n-runtime',
          markerId: 'I18N_DEP',
        },
        {
          pomRelPath: 'ateng-solid-cloud/ateng-solid-cloud-auth/pom.xml',
          artifactId: 'ateng-boot-i18n',
          markerId: 'I18N_DEP',
        },
        {
          pomRelPath: 'ateng-solid-cloud/ateng-solid-cloud-system/pom.xml',
          artifactId: 'ateng-solid-ext-i18n-runtime',
          markerId: 'I18N_DEP',
        },
        {
          pomRelPath: 'ateng-solid-cloud/ateng-solid-cloud-system/pom.xml',
          artifactId: 'ateng-solid-ext-i18n',
          markerId: 'I18N_DEP',
        },
        {
          pomRelPath: 'ateng-solid-cloud/ateng-solid-cloud-system/pom.xml',
          artifactId: 'ateng-boot-i18n',
          markerId: 'I18N_DEP',
        },
      ],
      extraPaths: [
        'ateng-solid-bootstrap/src/test/java/io/github/atengk/solid/ExtI18nLifecycleAndPublicProtocolIntegrationTest.java',
        'ateng-solid-bootstrap/src/test/java/io/github/atengk/solid/ExtI18nMessageGovernanceAndTransferIntegrationTest.java',
        'ateng-solid-cloud/ateng-solid-cloud-auth/src/test/java/io/github/atengk/solid/cloud/auth/CloudAuthExtI18nIntegrationTest.java',
        'ateng-solid-cloud/ateng-solid-cloud-gateway/src/test/java/io/github/atengk/solid/cloud/gateway/CloudGatewayExtI18nContractTest.java',
        'ateng-solid-cloud/ateng-solid-cloud-gateway/src/test/java/io/github/atengk/solid/cloud/gateway/CloudGatewayExtI18nRouteIntegrationTest.java',
      ],
      classSuffixes: ['ExtI18nProperties', 'I18nExtensionDescriptor'],
      yamlMarkerBlocks: [
        { fileRelPath: 'ateng-solid-bootstrap/src/main/resources/application.yml', markerId: 'I18N_CFG' },
        {
          fileRelPath: 'ateng-solid-cloud/ateng-solid-cloud-auth/src/main/resources/application.yml',
          markerId: 'I18N_CFG',
        },
        {
          fileRelPath: 'ateng-solid-cloud/ateng-solid-cloud-system/src/main/resources/application.yml',
          markerId: 'I18N_CFG',
        },
        {
          fileRelPath: 'ateng-solid-cloud/ateng-solid-cloud-gateway/src/main/resources/application.yml',
          markerId: 'I18N_CFG',
        },
        { fileRelPath: 'deploy/nacos/ateng-solid-cloud-gateway.yaml', markerId: 'I18N_CFG' },
      ],
      javaMarkerBlocks: [
        {
          fileRelPath:
            'ateng-solid-cloud/ateng-solid-cloud-gateway/src/test/java/io/github/atengk/solid/cloud/gateway/GatewayYamlBaselineTest.java',
          markerId: 'I18N_CFG',
        },
      ],
      gatewayRouteIds: ['solid-ext-i18n-public', 'solid-ext-i18n'],
      gatewayExcludePaths: ['/public/ext/i18n/**'],
      securityExcludePaths: [],
    },
    adminWeb: {
      moduleDirs: ['src/modules/ext-i18n'],
      extraPaths: ['tests/extensions/extI18nViews.spec.ts'],
      jsMarkerBlocks: [],
      nginxMarkerBlocks: [],
      packageDependencies: [],
      packageScripts: [],
    },
    adminWebVben: {
      moduleDirs: ['apps/web-solid/src/modules/ext-i18n'],
      extraPaths: [],
      jsMarkerBlocks: [],
      nginxMarkerBlocks: [],
      cspellWords: [],
      packageDependencies: [],
      packageScripts: [],
    },
    e2e: {
      extraPaths: [
        'e2e/src/clients/ext-i18n-api-client.ts',
        'e2e/src/core/ext-i18n-rules.ts',
        'e2e/src/pages/ext-i18n-actions.ts',
        'e2e/tests/e2e/ext-i18n.spec.ts',
        'e2e/tests/unit/ext-i18n-rules.spec.ts',
      ],
    },
    compose: {
      markerIds: ['I18N_COMPOSE'],
      envVars: ['SOLID_EXT_I18N_ENABLED'],
      envDefaults: {},
    },
  },
  {
    id: 'ai',
    label: 'AI 知识库与企业助手',
    description:
      '企业级多模型加密托管、版本化提示词、双模 RAG 知识库与命名 SSE 流式企业助手扩展（默认关闭，db/milvus 双模，复用共享 ateng-boot-document 底座）',
    requiresExtensions: [],
    requiresServer: true,
    skipProdFiles: false,
    anchorsExclusionPaths: [],
    anchorsExclusionMarkerIds: ['AI_DEP', 'AI_CFG', 'AI_COMPOSE', 'AI_PROXY', 'AI_CHUNK'],
    anchorsExclusionPatterns: [
      /ateng\.solid\.ext\.ai\./g,
      /ateng-solid-ext-ai/g,
      /ateng\.boot\.(?:ai|milvus)\./g,
      /ateng-boot-(?:ai|milvus)/g,
      /@atengk\/ai-chat-vue/g,
    ],
    runtimeToggleConfigKeys: ['ateng.solid.ext.ai.enabled'],
    runtimeToggleEnvVars: ['SOLID_EXT_AI_ENABLED'],
    server: {
      mavenModules: ['ateng-solid-ext-ai'],
      hostDependencies: [
        {
          pomRelPath: 'ateng-solid-bootstrap/pom.xml',
          artifactId: 'ateng-solid-ext-ai',
          markerId: 'AI_DEP',
        },
        {
          pomRelPath: 'ateng-solid-cloud/ateng-solid-cloud-system/pom.xml',
          artifactId: 'ateng-solid-ext-ai',
          markerId: 'AI_DEP',
        },
      ],
      extraPaths: [
        'ateng-solid-bootstrap/src/test/java/io/github/atengk/solid/ExtAiModelAndPromptIntegrationTest.java',
        'ateng-solid-bootstrap/src/test/java/io/github/atengk/solid/ExtAiKnowledgeBaseIntegrationTest.java',
        'ateng-solid-bootstrap/src/test/java/io/github/atengk/solid/ExtAiAssistantChatQuotaAuditIntegrationTest.java',
        'ateng-solid-cloud/ateng-solid-cloud-system/src/test/java/io/github/atengk/solid/cloud/system/CloudSystemExtAiDualModeIntegrationTest.java',
        'ateng-solid-cloud/ateng-solid-cloud-gateway/src/test/java/io/github/atengk/solid/cloud/gateway/CloudGatewayExtAiContractTest.java',
        'ateng-solid-cloud/ateng-solid-cloud-gateway/src/test/java/io/github/atengk/solid/cloud/gateway/CloudGatewayExtAiRouteIntegrationTest.java',
      ],
      classSuffixes: ['ExtAiProperties'],
      yamlMarkerBlocks: [
        { fileRelPath: 'ateng-solid-bootstrap/src/main/resources/application.yml', markerId: 'AI_CFG' },
        {
          fileRelPath: 'ateng-solid-bootstrap/src/main/resources/application-local.example.yml',
          markerId: 'AI_CFG',
        },
        {
          fileRelPath: 'ateng-solid-cloud/ateng-solid-cloud-system/src/main/resources/application.yml',
          markerId: 'AI_CFG',
        },
        {
          fileRelPath: 'ateng-solid-cloud/ateng-solid-cloud-system/src/main/resources/application-local.example.yml',
          markerId: 'AI_CFG',
        },
        {
          fileRelPath: 'ateng-solid-cloud/ateng-solid-cloud-gateway/src/main/resources/application.yml',
          markerId: 'AI_CFG',
        },
        { fileRelPath: 'ateng-solid-cloud/application-cloud-local.example.yml', markerId: 'AI_CFG' },
        { fileRelPath: 'deploy/nacos/ateng-solid-cloud-system.yaml', markerId: 'AI_CFG' },
        { fileRelPath: 'deploy/nacos/ateng-solid-cloud-gateway.yaml', markerId: 'AI_CFG' },
      ],
      javaMarkerBlocks: [
        {
          fileRelPath:
            'ateng-solid-cloud/ateng-solid-cloud-gateway/src/test/java/io/github/atengk/solid/cloud/gateway/CloudConfigTemplatesContractTest.java',
          markerId: 'AI_CFG',
        },
      ],
      gatewayRouteIds: ['solid-ext-ai-stream', 'solid-ext-ai'],
      gatewayExcludePaths: [],
      securityExcludePaths: [],
    },
    adminWeb: {
      moduleDirs: ['src/modules/ext-ai'],
      extraPaths: ['tests/extensions/extAiViews.spec.ts'],
      jsMarkerBlocks: [
        { fileRelPath: 'vite.config.ts', markerId: 'AI_PROXY' },
        { fileRelPath: 'vite.config.ts', markerId: 'AI_CHUNK' },
      ],
      nginxMarkerBlocks: [{ fileRelPath: 'deploy/docker/default.conf.template', markerId: 'AI_PROXY' }],
      packageDependencies: ['@atengk/ai-chat-vue'],
      packageScripts: [],
    },
    adminWebVben: {
      moduleDirs: ['apps/web-solid/src/modules/ext-ai'],
      extraPaths: [],
      jsMarkerBlocks: [{ fileRelPath: 'apps/web-solid/vite.config.ts', markerId: 'AI_PROXY' }],
      nginxMarkerBlocks: [{ fileRelPath: 'deploy/docker/default.conf.template', markerId: 'AI_PROXY' }],
      cspellWords: ['dashscope', 'extai', 'linkify', 'milvus', 'ollama', 'rerank', 'vllm'],
      packageDependencies: [],
      packageScripts: [],
    },
    e2e: {
      extraPaths: [
        'e2e/src/mocks/openai-mock-server.ts',
        'e2e/src/clients/ext-ai-api-client.ts',
        'e2e/src/core/ext-ai-rules.ts',
        'e2e/src/pages/ext-ai-actions.ts',
        'e2e/tests/e2e/ext-ai.spec.ts',
        'e2e/tests/unit/ext-ai-rules.spec.ts',
      ],
    },
    compose: {
      markerIds: ['AI_COMPOSE'],
      envVars: ['SOLID_EXT_AI_ENABLED', 'SOLID_EXT_AI_VECTOR_MODE'],
      envDefaults: {
        SOLID_EXT_AI_VECTOR_MODE: 'db',
      },
    },
  },
  {
    id: 'member',
    label: 'C 端会员底座与多端认证',
    description:
      '面向小程序与多端 C 端消费者的行业中立会员底座（ext-member-{api,auth,storage} 三切片零密钥、微信小程序/短信/模拟登录、独立与平台聚合租户路由、个人中心与双轨管理台，共享 sms-mail 基础设施）',
    requiresExtensions: [],
    requiresServer: true,
    skipProdFiles: false,
    anchorsExclusionPaths: [],
    anchorsExclusionMarkerIds: ['MEMBER_DEP', 'MEMBER_CFG', 'MEMBER_COMPOSE'],
    anchorsExclusionPatterns: [
      /ateng\.boot\.wechat\.mp\./g,
      /ateng-boot-wechat-mp/g,
      /ateng\.solid\.ext\.member\./g,
      /ateng-solid-ext-member(?:-(?:api|auth|storage))?/g,
    ],
    runtimeToggleConfigKeys: ['ateng.solid.ext.member.enabled'],
    runtimeToggleEnvVars: ['SOLID_EXT_MEMBER_ENABLED'],
    server: {
      mavenModules: [
        'ateng-solid-ext-member-api',
        'ateng-solid-ext-member-auth',
        'ateng-solid-ext-member-storage',
      ],
      hostDependencies: [
        {
          pomRelPath: 'ateng-solid-bootstrap/pom.xml',
          artifactId: 'ateng-solid-ext-member-api',
          markerId: 'MEMBER_DEP',
        },
        {
          pomRelPath: 'ateng-solid-bootstrap/pom.xml',
          artifactId: 'ateng-solid-ext-member-auth',
          markerId: 'MEMBER_DEP',
        },
        {
          pomRelPath: 'ateng-solid-bootstrap/pom.xml',
          artifactId: 'ateng-solid-ext-member-storage',
          markerId: 'MEMBER_DEP',
        },
        {
          pomRelPath: 'ateng-solid-cloud/ateng-solid-cloud-auth/pom.xml',
          artifactId: 'ateng-solid-ext-member-auth',
          markerId: 'MEMBER_DEP',
        },
        {
          pomRelPath: 'ateng-solid-cloud/ateng-solid-cloud-system/pom.xml',
          artifactId: 'ateng-solid-ext-member-storage',
          markerId: 'MEMBER_DEP',
        },
      ],
      extraPaths: [
        'ateng-solid-cloud/ateng-solid-cloud-auth/src/main/java/io/github/atengk/solid/cloud/auth/config/ExtMemberDubboReferenceConfiguration.java',
        'ateng-solid-cloud/ateng-solid-cloud-system/src/main/java/io/github/atengk/solid/cloud/system/facade/RemoteMemberAuthDubboFacade.java',
        'ateng-solid-cloud/ateng-solid-cloud-system/src/main/java/io/github/atengk/solid/cloud/system/facade/RemoteMemberDubboFacade.java',
        'ateng-solid-bootstrap/src/test/java/io/github/atengk/solid/ExtMemberMonolithIntegrationTest.java',
        'ateng-solid-cloud/ateng-solid-cloud-auth/src/test/java/io/github/atengk/solid/cloud/auth/CloudAuthExtMemberIntegrationTest.java',
        'ateng-solid-cloud/ateng-solid-cloud-system/src/test/java/io/github/atengk/solid/cloud/system/RemoteMemberDubboFacadesTest.java',
        'ateng-solid-cloud/ateng-solid-cloud-gateway/src/test/java/io/github/atengk/solid/cloud/gateway/CloudGatewayExtMemberContractTest.java',
        'ateng-solid-cloud/ateng-solid-cloud-gateway/src/test/java/io/github/atengk/solid/cloud/gateway/CloudGatewayExtMemberRouteIntegrationTest.java',
      ],
      classSuffixes: ['ExtMemberProperties'],
      yamlMarkerBlocks: [
        { fileRelPath: 'ateng-solid-bootstrap/src/main/resources/application.yml', markerId: 'MEMBER_CFG' },
        {
          fileRelPath: 'ateng-solid-bootstrap/src/main/resources/application-local.example.yml',
          markerId: 'MEMBER_CFG',
        },
        {
          fileRelPath: 'ateng-solid-cloud/ateng-solid-cloud-auth/src/main/resources/application.yml',
          markerId: 'MEMBER_CFG',
        },
        {
          fileRelPath: 'ateng-solid-cloud/ateng-solid-cloud-auth/src/main/resources/application-local.example.yml',
          markerId: 'MEMBER_CFG',
        },
        {
          fileRelPath: 'ateng-solid-cloud/ateng-solid-cloud-system/src/main/resources/application.yml',
          markerId: 'MEMBER_CFG',
        },
        {
          fileRelPath: 'ateng-solid-cloud/ateng-solid-cloud-system/src/main/resources/application-local.example.yml',
          markerId: 'MEMBER_CFG',
        },
        {
          fileRelPath: 'ateng-solid-cloud/ateng-solid-cloud-gateway/src/main/resources/application.yml',
          markerId: 'MEMBER_CFG',
        },
        { fileRelPath: 'ateng-solid-cloud/application-cloud-local.example.yml', markerId: 'MEMBER_CFG' },
        { fileRelPath: 'deploy/nacos/ateng-solid-cloud-auth.yaml', markerId: 'MEMBER_CFG' },
        { fileRelPath: 'deploy/nacos/ateng-solid-cloud-system.yaml', markerId: 'MEMBER_CFG' },
        { fileRelPath: 'deploy/nacos/ateng-solid-cloud-gateway.yaml', markerId: 'MEMBER_CFG' },
      ],
      javaMarkerBlocks: [
        {
          fileRelPath:
            'ateng-solid-cloud/ateng-solid-cloud-gateway/src/test/java/io/github/atengk/solid/cloud/gateway/CloudConfigTemplatesContractTest.java',
          markerId: 'MEMBER_CFG',
        },
        {
          fileRelPath:
            'ateng-solid-cloud/ateng-solid-cloud-gateway/src/test/java/io/github/atengk/solid/cloud/gateway/GatewayYamlBaselineTest.java',
          markerId: 'MEMBER_CFG',
        },
        {
          fileRelPath:
            'ateng-solid-cloud/ateng-solid-cloud-system/src/test/java/io/github/atengk/solid/cloud/system/CloudSystemExtAuthSocialAssemblyIntegrationTest.java',
          markerId: 'MEMBER_CFG',
        },
      ],
      gatewayRouteIds: ['solid-ext-member-app-auth', 'solid-ext-member-app', 'solid-ext-member-admin'],
      gatewayExcludePaths: [
        '/app/auth/boot-config',
        '/app/auth/tenants',
        '/app/auth/wx-mp/login',
        '/app/auth/wx-app/login',
        '/app/auth/apple/login',
        '/app/auth/sms/send',
        '/app/auth/sms/login',
        '/app/auth/mock/login',
        '/app/auth/app-version/check',
      ],
      securityExcludePaths: [
        '/app/auth/boot-config',
        '/app/auth/tenants',
        '/app/auth/wx-mp/login',
        '/app/auth/wx-app/login',
        '/app/auth/apple/login',
        '/app/auth/sms/send',
        '/app/auth/sms/login',
        '/app/auth/mock/login',
        '/app/auth/app-version/check',
        '/app/auth/logout',
      ],
    },
    adminWeb: {
      moduleDirs: ['src/modules/ext-member'],
      extraPaths: ['tests/extensions/extMemberViews.spec.ts'],
      jsMarkerBlocks: [],
      nginxMarkerBlocks: [],
      packageDependencies: [],
      packageScripts: [],
    },
    adminWebVben: {
      moduleDirs: ['apps/web-solid/src/modules/ext-member'],
      extraPaths: [],
      jsMarkerBlocks: [],
      nginxMarkerBlocks: [],
      cspellWords: [],
      packageDependencies: [],
      packageScripts: [],
    },
    e2e: {
      extraPaths: [
        'e2e/src/mocks/wechat-mp-mock-server.ts',
        'e2e/src/mocks/native-app-social-mock-server.ts',
        'e2e/src/clients/ext-member-api-client.ts',
        'e2e/src/core/ext-member-rules.ts',
        'e2e/src/pages/ext-member-actions.ts',
        'e2e/tests/e2e/ext-member.spec.ts',
        'e2e/tests/e2e/ext-member-app.spec.ts',
        'e2e/tests/unit/ext-member-rules.spec.ts',
        'e2e/tests/unit/wechat-mp-mock-server.spec.ts',
        'e2e/tests/unit/native-app-social-mock-server.spec.ts',
      ],
    },
    compose: {
      markerIds: ['MEMBER_COMPOSE'],
      envVars: [
        'SOLID_EXT_MEMBER_ENABLED',
        'SOLID_EXT_MEMBER_MOCK_LOGIN_ENABLED',
        'SOLID_EXT_MEMBER_ALLOW_MOCK_IN_PROD',
      ],
      envDefaults: {
        SOLID_EXT_MEMBER_MOCK_LOGIN_ENABLED: 'false',
        SOLID_EXT_MEMBER_ALLOW_MOCK_IN_PROD: 'false',
      },
    },
  },
  {
    id: 'mall',
    label: '精简示范精品商城',
    description:
      '面向 C 端小程序/H5 与双轨管理台的精简示范精品商城单模块（单多规格 SPU/SKU、纯结构化详情块、直购/购物车结算与并发原子扣库、弱耦合 PayGatewayService SPI 支付回调、三合一 60s 扫表、整单仅退款/退货退款与双层独立媒体存储）',
    requiresExtensions: ['member'],
    requiresServer: true,
    skipProdFiles: false,
    anchorsExclusionPaths: [],
    anchorsExclusionMarkerIds: ['MALL_DEP', 'MALL_CFG', 'MALL_COMPOSE'],
    anchorsExclusionPatterns: [/ateng\.solid\.ext\.mall\./g, /ateng-solid-ext-mall/g],
    runtimeToggleConfigKeys: ['ateng.solid.ext.mall.enabled'],
    runtimeToggleEnvVars: ['SOLID_EXT_MALL_ENABLED'],
    server: {
      mavenModules: ['ateng-solid-ext-mall'],
      hostDependencies: [
        {
          pomRelPath: 'ateng-solid-bootstrap/pom.xml',
          artifactId: 'ateng-solid-ext-mall',
          markerId: 'MALL_DEP',
        },
        {
          pomRelPath: 'ateng-solid-cloud/ateng-solid-cloud-system/pom.xml',
          artifactId: 'ateng-solid-ext-mall',
          markerId: 'MALL_DEP',
        },
      ],
      extraPaths: [
        'ateng-solid-cloud/ateng-solid-cloud-gateway/src/test/java/io/github/atengk/solid/cloud/gateway/CloudGatewayExtMallContractAndRouteTest.java',
      ],
      classSuffixes: ['ExtMallProperties'],
      yamlMarkerBlocks: [
        { fileRelPath: 'ateng-solid-bootstrap/src/main/resources/application.yml', markerId: 'MALL_CFG' },
        {
          fileRelPath: 'ateng-solid-bootstrap/src/main/resources/application-local.example.yml',
          markerId: 'MALL_CFG',
        },
        {
          fileRelPath: 'ateng-solid-cloud/ateng-solid-cloud-system/src/main/resources/application.yml',
          markerId: 'MALL_CFG',
        },
        {
          fileRelPath: 'ateng-solid-cloud/ateng-solid-cloud-system/src/main/resources/application-local.example.yml',
          markerId: 'MALL_CFG',
        },
        {
          fileRelPath: 'ateng-solid-cloud/ateng-solid-cloud-gateway/src/main/resources/application.yml',
          markerId: 'MALL_CFG',
        },
        { fileRelPath: 'ateng-solid-cloud/application-cloud-local.example.yml', markerId: 'MALL_CFG' },
        { fileRelPath: 'deploy/nacos/ateng-solid-cloud-system.yaml', markerId: 'MALL_CFG' },
        { fileRelPath: 'deploy/nacos/ateng-solid-cloud-gateway.yaml', markerId: 'MALL_CFG' },
      ],
      javaMarkerBlocks: [
        {
          fileRelPath:
            'ateng-solid-cloud/ateng-solid-cloud-gateway/src/test/java/io/github/atengk/solid/cloud/gateway/GatewayYamlBaselineTest.java',
          markerId: 'MALL_CFG',
        },
      ],
      gatewayRouteIds: ['solid-ext-mall-public', 'solid-ext-mall-app', 'solid-ext-mall-admin'],
      gatewayExcludePaths: ['/app/mall/public/**'],
      securityExcludePaths: [],
    },
    adminWeb: {
      moduleDirs: ['src/modules/ext-mall'],
      extraPaths: ['tests/extensions/extMallViews.spec.ts'],
      jsMarkerBlocks: [],
      nginxMarkerBlocks: [],
      packageDependencies: [],
      packageScripts: [],
    },
    adminWebVben: {
      moduleDirs: ['apps/web-solid/src/modules/ext-mall'],
      extraPaths: [],
      jsMarkerBlocks: [],
      nginxMarkerBlocks: [],
      cspellWords: ['skus'],
      packageDependencies: [],
      packageScripts: [],
    },
    mp: {
      moduleDirs: ['src/pages/category', 'src/pages/cart', 'src/pages-mall'],
      extraPaths: [
        'src/api/mall.ts',
        'src/stores/cart.ts',
        'src/utils/sku.ts',
        '__tests__/cart.spec.ts',
        '__tests__/sku-selector.spec.ts',
        '__tests__/checkout-and-pay.spec.ts',
        '__tests__/fulfillment-and-after-sale.spec.ts',
        'src/pages.json',
        'src/manifest.json',
        'src/types/uni-pages.d.ts',
      ],
      jsMarkerBlocks: [
        { fileRelPath: 'vite.config.ts', markerId: 'MALL' },
        { fileRelPath: 'pages.config.ts', markerId: 'MALL' },
        { fileRelPath: 'scripts/ensure-base-files.mjs', markerId: 'MALL' },
        { fileRelPath: 'src/tabbar/config.ts', markerId: 'MALL' },
        { fileRelPath: 'src/App.vue', markerId: 'MALL' },
        { fileRelPath: 'src/pages/home/index.vue', markerId: 'MALL' },
        { fileRelPath: 'src/pages/mine/index.vue', markerId: 'MALL' },
      ],
      htmlMarkerBlocks: [
        { fileRelPath: 'src/pages/home/index.vue', markerId: 'MALL' },
        { fileRelPath: 'src/pages/mine/index.vue', markerId: 'MALL' },
      ],
    },
    app: {
      moduleDirs: ['lib/features/mall', 'test/features/mall'],
      extraPaths: ['test/live/live_mall_smoke_test.dart'],
      dartMarkerBlocks: [
        { fileRelPath: 'lib/app/mall_wiring.dart', markerId: 'MALL' },
        { fileRelPath: 'lib/app/router/app_routes.dart', markerId: 'MALL' },
        { fileRelPath: 'lib/app/router/app_router.dart', markerId: 'MALL' },
        { fileRelPath: 'lib/features/member/providers/legal_docs_provider.dart', markerId: 'MALL' },
      ],
      yamlMarkerBlocks: [{ fileRelPath: 'pubspec.yaml', markerId: 'MALL' }],
    },
    e2e: {
      extraPaths: [
        'e2e/src/clients/ext-mall-api-client.ts',
        'e2e/src/core/ext-mall-rules.ts',
        'e2e/src/pages/ext-mall-actions.ts',
        'e2e/tests/e2e/ext-mall.spec.ts',
        'e2e/tests/e2e/ext-mall-app.spec.ts',
        'e2e/tests/unit/ext-mall-rules.spec.ts',
      ],
    },
    compose: {
      markerIds: ['MALL_COMPOSE'],
      envVars: [
        'SOLID_EXT_MALL_ENABLED',
        'SOLID_EXT_MALL_MOCK_PAY_ENABLED',
        'SOLID_EXT_MALL_ALLOW_MOCK_IN_PROD',
      ],
      envDefaults: {
        SOLID_EXT_MALL_MOCK_PAY_ENABLED: 'false',
        SOLID_EXT_MALL_ALLOW_MOCK_IN_PROD: 'false',
      },
    },
  },
  {
    id: 'desktop',
    label: '跨平台桌面端发版与终端治理',
    description:
      '面向企业内部员工跨平台桌面工作台的平台统一发版、Tauri v2 Ed25519 签名热更新清单与终端信任/离职穿透远程擦除治理扩展（默认关闭，非租户套餐门控）',
    requiresExtensions: [],
    requiresServer: true,
    skipProdFiles: false,
    anchorsExclusionPaths: [],
    anchorsExclusionMarkerIds: ['DESKTOP_DEP', 'DESKTOP_CFG', 'DESKTOP_COMPOSE'],
    anchorsExclusionPatterns: [/ateng\.solid\.ext\.desktop\./g, /ateng-solid-ext-desktop/g],
    runtimeToggleConfigKeys: ['ateng.solid.ext.desktop.enabled'],
    runtimeToggleEnvVars: ['SOLID_EXT_DESKTOP_ENABLED'],
    server: {
      mavenModules: ['ateng-solid-ext-desktop'],
      hostDependencies: [
        {
          pomRelPath: 'ateng-solid-bootstrap/pom.xml',
          artifactId: 'ateng-solid-ext-desktop',
          markerId: 'DESKTOP_DEP',
        },
        {
          pomRelPath: 'ateng-solid-cloud/ateng-solid-cloud-system/pom.xml',
          artifactId: 'ateng-solid-ext-desktop',
          markerId: 'DESKTOP_DEP',
        },
      ],
      extraPaths: [
        'ateng-solid-bootstrap/src/test/java/io/github/atengk/solid/ExtDesktopLifecycleAndApiIntegrationTest.java',
        'ateng-solid-cloud/ateng-solid-cloud-system/src/test/java/io/github/atengk/solid/cloud/system/CloudSystemExtDesktopEnabledIntegrationTest.java',
        'ateng-solid-cloud/ateng-solid-cloud-gateway/src/test/java/io/github/atengk/solid/cloud/gateway/CloudGatewayExtDesktopContractTest.java',
        'ateng-solid-cloud/ateng-solid-cloud-gateway/src/test/java/io/github/atengk/solid/cloud/gateway/CloudGatewayExtDesktopRouteIntegrationTest.java',
      ],
      classSuffixes: ['ExtDesktopProperties'],
      yamlMarkerBlocks: [
        { fileRelPath: 'ateng-solid-bootstrap/src/main/resources/application.yml', markerId: 'DESKTOP_CFG' },
        {
          fileRelPath: 'ateng-solid-bootstrap/src/main/resources/application-local.example.yml',
          markerId: 'DESKTOP_CFG',
        },
        {
          fileRelPath: 'ateng-solid-cloud/ateng-solid-cloud-system/src/main/resources/application.yml',
          markerId: 'DESKTOP_CFG',
        },
        {
          fileRelPath: 'ateng-solid-cloud/ateng-solid-cloud-system/src/main/resources/application-local.example.yml',
          markerId: 'DESKTOP_CFG',
        },
        {
          fileRelPath: 'ateng-solid-cloud/ateng-solid-cloud-gateway/src/main/resources/application.yml',
          markerId: 'DESKTOP_CFG',
        },
        { fileRelPath: 'ateng-solid-cloud/application-cloud-local.example.yml', markerId: 'DESKTOP_CFG' },
        { fileRelPath: 'deploy/nacos/ateng-solid-cloud-system.yaml', markerId: 'DESKTOP_CFG' },
        { fileRelPath: 'deploy/nacos/ateng-solid-cloud-gateway.yaml', markerId: 'DESKTOP_CFG' },
      ],
      javaMarkerBlocks: [
        {
          fileRelPath:
            'ateng-solid-cloud/ateng-solid-cloud-gateway/src/test/java/io/github/atengk/solid/cloud/gateway/CloudConfigTemplatesContractTest.java',
          markerId: 'DESKTOP_CFG',
        },
        {
          fileRelPath:
            'ateng-solid-cloud/ateng-solid-cloud-gateway/src/test/java/io/github/atengk/solid/cloud/gateway/GatewayYamlBaselineTest.java',
          markerId: 'DESKTOP_CFG',
        },
      ],
      gatewayRouteIds: ['solid-ext-desktop-public', 'solid-ext-desktop'],
      gatewayExcludePaths: ['/public/ext/desktop/**'],
      securityExcludePaths: [],
    },
    adminWeb: {
      moduleDirs: ['src/modules/ext-desktop'],
      extraPaths: ['tests/extensions/extDesktopViews.spec.ts'],
      jsMarkerBlocks: [],
      nginxMarkerBlocks: [],
      packageDependencies: [],
      packageScripts: [],
    },
    adminWebVben: {
      moduleDirs: ['apps/web-solid/src/modules/ext-desktop'],
      extraPaths: [],
      jsMarkerBlocks: [],
      nginxMarkerBlocks: [],
      cspellWords: ['tauri'],
      packageDependencies: [],
      packageScripts: [],
    },
    desktop: {
      moduleDirs: ['src/modules/ext-desktop'],
      extraPaths: [
        'src/bridge/ext-desktop.ts',
        'src-tauri/src/modules/ext_desktop.rs',
        'src-tauri/capabilities/ext-desktop.json',
        'test/modules/ext-desktop.test.tsx',
      ],
      jsMarkerBlocks: [
        { fileRelPath: 'src/app/extension-wiring.ts', markerId: 'DESKTOP' },
        { fileRelPath: 'src/bridge/index.ts', markerId: 'DESKTOP' },
      ],
      rustMarkerBlocks: [
        { fileRelPath: 'src-tauri/src/modules/mod.rs', markerId: 'DESKTOP' },
        { fileRelPath: 'src-tauri/src/lib.rs', markerId: 'DESKTOP' },
      ],
      tomlMarkerBlocks: [{ fileRelPath: 'src-tauri/Cargo.toml', markerId: 'DESKTOP' }],
      packageDependencies: [],
    },
    e2e: {
      extraPaths: [
        'e2e/src/clients/ext-desktop-api-client.ts',
        'e2e/src/core/ext-desktop-rules.ts',
        'e2e/src/pages/ext-desktop-actions.ts',
        'e2e/tests/e2e/ext-desktop.spec.ts',
        'e2e/tests/e2e/desktop-core-session.spec.ts',
        'e2e/tests/e2e/desktop-collab.spec.ts',
        'e2e/tests/unit/ext-desktop-rules.spec.ts',
      ],
    },
    compose: {
      markerIds: ['DESKTOP_COMPOSE'],
      envVars: [
        'SOLID_EXT_DESKTOP_ENABLED',
        'SOLID_EXT_DESKTOP_ALLOW_HTTP_DOWNLOAD_URL',
        'SOLID_EXT_DESKTOP_PUBLIC_GW_REPLENISH',
        'SOLID_EXT_DESKTOP_PUBLIC_GW_BURST',
      ],
      envDefaults: {
        SOLID_EXT_DESKTOP_ALLOW_HTTP_DOWNLOAD_URL: 'false',
        SOLID_EXT_DESKTOP_PUBLIC_GW_REPLENISH: '30',
        SOLID_EXT_DESKTOP_PUBLIC_GW_BURST: '60',
      },
    },
  },
  {
    id: 'workspace',
    label: '个人效率工作空间与全局检索',
    description:
      '面向企业内部员工的 Local-First 双向增量同步工作空间（Markdown 便签、待办看板、常用文本片段）、全员只读脱敏同事通讯录与 6 源并发全局聚合检索扩展（默认关闭，零管理端页面，非租户套餐门控）',
    requiresExtensions: [],
    requiresServer: true,
    skipProdFiles: false,
    anchorsExclusionPaths: [],
    anchorsExclusionMarkerIds: ['WORKSPACE_DEP', 'WORKSPACE_CFG', 'WORKSPACE_COMPOSE'],
    anchorsExclusionPatterns: [/ateng\.solid\.ext\.workspace\./g, /ateng-solid-ext-workspace/g],
    runtimeToggleConfigKeys: ['ateng.solid.ext.workspace.enabled'],
    runtimeToggleEnvVars: ['SOLID_EXT_WORKSPACE_ENABLED'],
    server: {
      mavenModules: ['ateng-solid-ext-workspace'],
      hostDependencies: [
        {
          pomRelPath: 'ateng-solid-bootstrap/pom.xml',
          artifactId: 'ateng-solid-ext-workspace',
          markerId: 'WORKSPACE_DEP',
        },
        {
          pomRelPath: 'ateng-solid-cloud/ateng-solid-cloud-system/pom.xml',
          artifactId: 'ateng-solid-ext-workspace',
          markerId: 'WORKSPACE_DEP',
        },
      ],
      extraPaths: [
        'ateng-solid-bootstrap/src/test/java/io/github/atengk/solid/ExtWorkspaceLifecycleAndApiIntegrationTest.java',
        'ateng-solid-cloud/ateng-solid-cloud-system/src/test/java/io/github/atengk/solid/cloud/system/CloudSystemExtWorkspaceEnabledIntegrationTest.java',
        'ateng-solid-cloud/ateng-solid-cloud-gateway/src/test/java/io/github/atengk/solid/cloud/gateway/CloudGatewayExtWorkspaceContractTest.java',
        'ateng-solid-cloud/ateng-solid-cloud-gateway/src/test/java/io/github/atengk/solid/cloud/gateway/CloudGatewayExtWorkspaceRouteIntegrationTest.java',
      ],
      classSuffixes: ['ExtWorkspaceProperties'],
      yamlMarkerBlocks: [
        { fileRelPath: 'ateng-solid-bootstrap/src/main/resources/application.yml', markerId: 'WORKSPACE_CFG' },
        {
          fileRelPath: 'ateng-solid-bootstrap/src/main/resources/application-local.example.yml',
          markerId: 'WORKSPACE_CFG',
        },
        {
          fileRelPath: 'ateng-solid-cloud/ateng-solid-cloud-system/src/main/resources/application.yml',
          markerId: 'WORKSPACE_CFG',
        },
        {
          fileRelPath: 'ateng-solid-cloud/ateng-solid-cloud-system/src/main/resources/application-local.example.yml',
          markerId: 'WORKSPACE_CFG',
        },
        {
          fileRelPath: 'ateng-solid-cloud/ateng-solid-cloud-gateway/src/main/resources/application.yml',
          markerId: 'WORKSPACE_CFG',
        },
        { fileRelPath: 'ateng-solid-cloud/application-cloud-local.example.yml', markerId: 'WORKSPACE_CFG' },
        { fileRelPath: 'deploy/nacos/ateng-solid-cloud-system.yaml', markerId: 'WORKSPACE_CFG' },
        { fileRelPath: 'deploy/nacos/ateng-solid-cloud-gateway.yaml', markerId: 'WORKSPACE_CFG' },
      ],
      javaMarkerBlocks: [
        {
          fileRelPath:
            'ateng-solid-cloud/ateng-solid-cloud-gateway/src/test/java/io/github/atengk/solid/cloud/gateway/CloudConfigTemplatesContractTest.java',
          markerId: 'WORKSPACE_CFG',
        },
      ],
      gatewayRouteIds: ['solid-ext-workspace'],
      gatewayExcludePaths: [],
      securityExcludePaths: [],
    },
    adminWeb: {
      moduleDirs: [],
      extraPaths: [],
      jsMarkerBlocks: [],
      nginxMarkerBlocks: [],
      packageDependencies: [],
      packageScripts: [],
    },
    adminWebVben: {
      moduleDirs: [],
      extraPaths: [],
      jsMarkerBlocks: [],
      nginxMarkerBlocks: [],
      cspellWords: [],
      packageDependencies: [],
      packageScripts: [],
    },
    desktop: {
      moduleDirs: ['src/modules/ext-workspace'],
      extraPaths: [
        'src/bridge/ext-workspace.ts',
        'src-tauri/src/modules/ext_workspace.rs',
        'src-tauri/capabilities/ext-workspace.json',
        'test/modules/ext-workspace.test.tsx',
      ],
      jsMarkerBlocks: [
        { fileRelPath: 'src/app/extension-wiring.ts', markerId: 'WORKSPACE' },
        { fileRelPath: 'src/bridge/index.ts', markerId: 'WORKSPACE' },
      ],
      rustMarkerBlocks: [
        { fileRelPath: 'src-tauri/src/modules/mod.rs', markerId: 'WORKSPACE' },
        { fileRelPath: 'src-tauri/src/lib.rs', markerId: 'WORKSPACE' },
      ],
      tomlMarkerBlocks: [{ fileRelPath: 'src-tauri/Cargo.toml', markerId: 'WORKSPACE' }],
      packageDependencies: [
        '@atlaskit/pragmatic-drag-and-drop',
        '@tiptap/extension-link',
        '@tiptap/extension-task-item',
        '@tiptap/extension-task-list',
        '@tiptap/react',
        '@tiptap/starter-kit',
      ],
    },
    e2e: {
      extraPaths: [
        'e2e/src/clients/ext-workspace-api-client.ts',
        'e2e/src/core/ext-workspace-rules.ts',
        'e2e/src/pages/ext-workspace-actions.ts',
        'e2e/tests/e2e/ext-workspace.spec.ts',
        'e2e/tests/e2e/desktop-collab.spec.ts',
        'e2e/tests/unit/ext-workspace-rules.spec.ts',
      ],
    },
    compose: {
      markerIds: ['WORKSPACE_COMPOSE'],
      envVars: ['SOLID_EXT_WORKSPACE_ENABLED'],
      envDefaults: {},
    },
  },
  {
    id: 'portal',
    label: '企业官网与多租户 CMS 内容门户',
    description:
      '多租户独立域名企业官网与 CMS 内容门户后端扩展（站群域名绑定、首页区块、文档目录树、资讯与白皮书下载、公开留资防刷及零反射 SSR 快照，复用共享 vben-markdown-sanitize 依赖）',
    requiresExtensions: [],
    requiresServer: true,
    skipProdFiles: false,
    anchorsExclusionPaths: [],
    anchorsExclusionMarkerIds: ['PORTAL_DEP', 'PORTAL_CFG', 'PORTAL_COMPOSE'],
    anchorsExclusionPatterns: [/@atengk\/editor-vue/g],
    runtimeToggleConfigKeys: ['ateng.solid.ext.portal.enabled'],
    runtimeToggleEnvVars: ['SOLID_EXT_PORTAL_ENABLED'],
    server: {
      mavenModules: ['ateng-solid-ext-portal'],
      hostDependencies: [
        {
          pomRelPath: 'ateng-solid-bootstrap/pom.xml',
          artifactId: 'ateng-solid-ext-portal',
          markerId: 'PORTAL_DEP',
        },
        {
          pomRelPath: 'ateng-solid-cloud/ateng-solid-cloud-system/pom.xml',
          artifactId: 'ateng-solid-ext-portal',
          markerId: 'PORTAL_DEP',
        },
      ],
      extraPaths: [
        'ateng-solid-bootstrap/src/test/java/io/github/atengk/solid/ExtPortalLifecycleAndSiteSecurityIntegrationTest.java',
        'ateng-solid-bootstrap/src/test/java/io/github/atengk/solid/ExtPortalCmsPreviewAndSearchIntegrationTest.java',
        'ateng-solid-bootstrap/src/test/java/io/github/atengk/solid/ExtPortalMediaDownloadAndLeadAntiSpamIntegrationTest.java',
        'ateng-solid-cloud/ateng-solid-cloud-system/src/test/java/io/github/atengk/solid/cloud/system/CloudSystemExtPortalAssemblyIntegrationTest.java',
        'ateng-solid-cloud/ateng-solid-cloud-system/src/test/java/io/github/atengk/solid/cloud/system/CloudSystemExtPortalEnabledIntegrationTest.java',
        'ateng-solid-cloud/ateng-solid-cloud-gateway/src/test/java/io/github/atengk/solid/cloud/gateway/CloudGatewayExtPortalContractTest.java',
        'ateng-solid-cloud/ateng-solid-cloud-gateway/src/test/java/io/github/atengk/solid/cloud/gateway/CloudGatewayExtPortalRouteIntegrationTest.java',
      ],
      classSuffixes: ['ExtPortalProperties'],
      yamlMarkerBlocks: [
        { fileRelPath: 'ateng-solid-bootstrap/src/main/resources/application.yml', markerId: 'PORTAL_CFG' },
        { fileRelPath: 'ateng-solid-bootstrap/src/main/resources/application-dev.yml', markerId: 'PORTAL_CFG' },
        { fileRelPath: 'ateng-solid-bootstrap/src/main/resources/application-test.yml', markerId: 'PORTAL_CFG' },
        {
          fileRelPath: 'ateng-solid-bootstrap/src/main/resources/application-local.example.yml',
          markerId: 'PORTAL_CFG',
        },
        {
          fileRelPath: 'ateng-solid-cloud/ateng-solid-cloud-auth/src/main/resources/application.yml',
          markerId: 'PORTAL_CFG',
        },
        {
          fileRelPath: 'ateng-solid-cloud/ateng-solid-cloud-system/src/main/resources/application.yml',
          markerId: 'PORTAL_CFG',
        },
        {
          fileRelPath: 'ateng-solid-cloud/ateng-solid-cloud-system/src/main/resources/application-local.example.yml',
          markerId: 'PORTAL_CFG',
        },
        {
          fileRelPath: 'ateng-solid-cloud/ateng-solid-cloud-gateway/src/main/resources/application.yml',
          markerId: 'PORTAL_CFG',
        },
        { fileRelPath: 'ateng-solid-cloud/application-cloud-local.example.yml', markerId: 'PORTAL_CFG' },
        { fileRelPath: 'deploy/nacos/ateng-solid-cloud-auth.yaml', markerId: 'PORTAL_CFG' },
        { fileRelPath: 'deploy/nacos/ateng-solid-cloud-system.yaml', markerId: 'PORTAL_CFG' },
        { fileRelPath: 'deploy/nacos/ateng-solid-cloud-gateway.yaml', markerId: 'PORTAL_CFG' },
      ],
      javaMarkerBlocks: [
        {
          fileRelPath:
            'ateng-solid-cloud/ateng-solid-cloud-gateway/src/test/java/io/github/atengk/solid/cloud/gateway/GatewayYamlBaselineTest.java',
          markerId: 'PORTAL_CFG',
        },
        {
          fileRelPath:
            'ateng-solid-cloud/ateng-solid-cloud-gateway/src/test/java/io/github/atengk/solid/cloud/gateway/CloudConfigTemplatesContractTest.java',
          markerId: 'PORTAL_CFG',
        },
      ],
      gatewayRouteIds: ['solid-ext-portal-public-write', 'solid-ext-portal-public-read', 'solid-ext-portal-admin'],
      gatewayExcludePaths: ['/portal/**'],
      securityExcludePaths: [],
    },
    adminWeb: {
      moduleDirs: ['src/modules/ext-portal'],
      extraPaths: ['tests/extensions/extPortalViews.spec.ts'],
      jsMarkerBlocks: [{ fileRelPath: 'tests/extensions/extensionArchitecture.spec.ts', markerId: 'PORTAL_CFG' }],
      nginxMarkerBlocks: [],
      packageDependencies: ['@atengk/editor-vue'],
      packageScripts: [],
    },
    adminWebVben: {
      moduleDirs: ['apps/web-solid/src/modules/ext-portal'],
      extraPaths: [],
      jsMarkerBlocks: [],
      nginxMarkerBlocks: [],
      cspellWords: [],
      packageDependencies: [],
      packageScripts: [],
    },
    e2e: {
      extraPaths: [
        'e2e/src/clients/ext-portal-api-client.ts',
        'e2e/src/core/ext-portal-rules.ts',
        'e2e/src/pages/ext-portal-actions.ts',
        'e2e/tests/unit/ext-portal-rules.spec.ts',
        'e2e/tests/e2e/ext-portal.spec.ts',
        'e2e/tests/e2e/portal-core.spec.ts',
        'e2e/tests/e2e/portal-collab.spec.ts',
      ],
    },
    compose: {
      markerIds: ['PORTAL_COMPOSE'],
      envVars: [
        'SOLID_EXT_PORTAL_ENABLED',
        'SOLID_EXT_PORTAL_ALLOW_SITE_CODE_FALLBACK',
        'SOLID_EXT_PORTAL_ALLOW_LOCAL_TEST_DOMAINS',
        'SOLID_EXT_PORTAL_PUBLIC_BASE_URL',
        'SOLID_EXT_PORTAL_LEAD_ENABLED',
        'SOLID_EXT_PORTAL_LEAD_CAPTCHA_ENABLED',
        'SOLID_EXT_PORTAL_PUBLIC_GW_REPLENISH',
        'SOLID_EXT_PORTAL_PUBLIC_GW_BURST',
        'SOLID_EXT_PORTAL_LEAD_GW_REPLENISH',
        'SOLID_EXT_PORTAL_LEAD_GW_BURST',
      ],
      envDefaults: {
        SOLID_EXT_PORTAL_ALLOW_SITE_CODE_FALLBACK: 'false',
        SOLID_EXT_PORTAL_ALLOW_LOCAL_TEST_DOMAINS: 'false',
        SOLID_EXT_PORTAL_PUBLIC_BASE_URL: '',
        SOLID_EXT_PORTAL_LEAD_ENABLED: 'true',
        SOLID_EXT_PORTAL_LEAD_CAPTCHA_ENABLED: 'true',
        SOLID_EXT_PORTAL_PUBLIC_GW_REPLENISH: '60',
        SOLID_EXT_PORTAL_PUBLIC_GW_BURST: '120',
        SOLID_EXT_PORTAL_LEAD_GW_REPLENISH: '5',
        SOLID_EXT_PORTAL_LEAD_GW_BURST: '15',
      },
    },
  },
  {
    id: 'job',
    label: '分布式任务调度中心',
    description:
      'ateng-job 分布式任务调度中心双装配模块（原生支持 embedded 默认内嵌单进程与 remote 外接独立服务端双模式切换、同源受权控制面与零缓冲 SSE 及双 PC 管理端免登嵌入）',
    requiresExtensions: [],
    requiresServer: true,
    skipProdFiles: false,
    anchorsExclusionPaths: [],
    anchorsExclusionMarkerIds: ['JOB_DEP', 'JOB_CFG', 'JOB_COMPOSE', 'JOB_PROXY', 'JOB_CHUNK'],
    anchorsExclusionPatterns: [
      /ateng-job\.version/g,
      /ateng-job-bom/g,
      /ateng-job-spring-boot-starter/g,
      /ateng-job-ui/g,
      /ateng-job-worker-spring-boot-starter/g,
      /@atengk\/job-embed/g,
    ],
    runtimeToggleConfigKeys: ['ateng.solid.ext.job.enabled'],
    runtimeToggleEnvVars: ['SOLID_EXT_JOB_ENABLED'],
    server: {
      mavenModules: ['ateng-solid-ext-job'],
      hostDependencies: [
        {
          pomRelPath: 'ateng-solid-bootstrap/pom.xml',
          artifactId: 'ateng-solid-ext-job',
          markerId: 'JOB_DEP',
        },
        {
          pomRelPath: 'ateng-solid-cloud/ateng-solid-cloud-system/pom.xml',
          artifactId: 'ateng-solid-ext-job',
          markerId: 'JOB_DEP',
        },
      ],
      extraPaths: [
        'ateng-solid-cloud/ateng-solid-cloud-gateway/src/test/java/io/github/atengk/solid/cloud/gateway/CloudGatewayExtJobContractTest.java',
        'ateng-solid-cloud/ateng-solid-cloud-gateway/src/test/java/io/github/atengk/solid/cloud/gateway/CloudGatewayExtJobRouteIntegrationTest.java',
      ],
      classSuffixes: ['ExtJobProperties', 'JobDemoEchoHandler', 'JobDemoShardingHandler', 'JobDemoShowcaseHandlers'],
      yamlMarkerBlocks: [
        { fileRelPath: 'ateng-solid-bootstrap/src/main/resources/application.yml', markerId: 'JOB_CFG' },
        {
          fileRelPath: 'ateng-solid-bootstrap/src/main/resources/application-local.example.yml',
          markerId: 'JOB_CFG',
        },
        {
          fileRelPath: 'ateng-solid-cloud/ateng-solid-cloud-auth/src/main/resources/application.yml',
          markerId: 'JOB_CFG',
        },
        {
          fileRelPath: 'ateng-solid-cloud/ateng-solid-cloud-system/src/main/resources/application.yml',
          markerId: 'JOB_CFG',
        },
        {
          fileRelPath: 'ateng-solid-cloud/ateng-solid-cloud-system/src/main/resources/application-local.example.yml',
          markerId: 'JOB_CFG',
        },
        {
          fileRelPath: 'ateng-solid-cloud/ateng-solid-cloud-gateway/src/main/resources/application.yml',
          markerId: 'JOB_CFG',
        },
        { fileRelPath: 'ateng-solid-cloud/application-cloud-local.example.yml', markerId: 'JOB_CFG' },
        { fileRelPath: 'deploy/nacos/ateng-solid-cloud-auth.yaml', markerId: 'JOB_CFG' },
        { fileRelPath: 'deploy/nacos/ateng-solid-cloud-system.yaml', markerId: 'JOB_CFG' },
        { fileRelPath: 'deploy/nacos/ateng-solid-cloud-gateway.yaml', markerId: 'JOB_CFG' },
      ],
      javaMarkerBlocks: [
        {
          fileRelPath:
            'ateng-solid-cloud/ateng-solid-cloud-gateway/src/test/java/io/github/atengk/solid/cloud/gateway/GatewayYamlBaselineTest.java',
          markerId: 'JOB_CFG',
        },
        {
          fileRelPath:
            'ateng-solid-cloud/ateng-solid-cloud-gateway/src/test/java/io/github/atengk/solid/cloud/gateway/CloudConfigTemplatesContractTest.java',
          markerId: 'JOB_CFG',
        },
      ],
      gatewayRouteIds: ['solid-ext-job-stream', 'solid-ext-job'],
      gatewayExcludePaths: [
        '/admin/ext/job/console/ateng-job',
        '/admin/ext/job/console/ateng-job/',
        '/admin/ext/job/console/ateng-job/index.html',
        '/admin/ext/job/console/ateng-job/assets/**',
        '/admin/ext/job/console/ateng-job/favicon.svg',
        '/admin/ext/job/console/ateng-job/embed-sdk.js',
      ],
      securityExcludePaths: [],
    },
    adminWeb: {
      moduleDirs: ['src/modules/ext-job'],
      extraPaths: ['tests/extensions/extJobViews.spec.ts'],
      jsMarkerBlocks: [
        { fileRelPath: 'vite.config.ts', markerId: 'JOB_PROXY' },
        { fileRelPath: 'vite.config.ts', markerId: 'JOB_CHUNK' },
        { fileRelPath: 'tests/extensions/extensionArchitecture.spec.ts', markerId: 'JOB_CFG' },
      ],
      nginxMarkerBlocks: [{ fileRelPath: 'deploy/docker/default.conf.template', markerId: 'JOB_PROXY' }],
      packageDependencies: ['@atengk/job-embed'],
      packageScripts: [],
    },
    adminWebVben: {
      moduleDirs: ['apps/web-solid/src/modules/ext-job'],
      extraPaths: [],
      jsMarkerBlocks: [{ fileRelPath: 'apps/web-solid/vite.config.ts', markerId: 'JOB_PROXY' }],
      nginxMarkerBlocks: [{ fileRelPath: 'deploy/docker/default.conf.template', markerId: 'JOB_PROXY' }],
      cspellWords: [],
      packageDependencies: [],
      packageScripts: [],
    },
    e2e: {
      extraPaths: [
        'e2e/src/mocks/mock-ateng-job-server.ts',
        'e2e/src/clients/ext-job-api-client.ts',
        'e2e/src/core/ext-job-rules.ts',
        'e2e/src/pages/ext-job-actions.ts',
        'e2e/tests/e2e/ext-job.spec.ts',
        'e2e/tests/unit/ext-job-rules.spec.ts',
      ],
    },
    compose: {
      markerIds: ['JOB_COMPOSE'],
      envVars: [
        'SOLID_EXT_JOB_ENABLED',
        'SOLID_EXT_JOB_MODE',
        'SOLID_EXT_JOB_SCHEDULER_ENABLED',
        'SOLID_EXT_JOB_SERVER_URLS',
        'SOLID_EXT_JOB_WORKER_GROUP',
        'SOLID_EXT_JOB_WORKER_ENABLED',
        'SOLID_EXT_JOB_WORKER_AUTH_MODE',
        'SOLID_EXT_JOB_WORKER_HMAC_SECRET',
        'SOLID_EXT_JOB_WORKER_STATIC_TOKEN',
        'SOLID_EXT_JOB_CONSOLE_UPSTREAM_URL',
        'SOLID_EXT_JOB_CONSOLE_UPSTREAM_BASE_PATH',
        'SOLID_EXT_JOB_CONSOLE_PROXY_SECRET',
        'SOLID_EXT_JOB_DEMO_HANDLERS_ENABLED',
      ],
      envDefaults: {
        SOLID_EXT_JOB_MODE: 'embedded',
        SOLID_EXT_JOB_SCHEDULER_ENABLED: 'true',
        SOLID_EXT_JOB_SERVER_URLS: '',
        SOLID_EXT_JOB_WORKER_GROUP: 'solid-server',
        SOLID_EXT_JOB_WORKER_ENABLED: 'true',
        SOLID_EXT_JOB_WORKER_AUTH_MODE: 'HMAC_SHA256',
        SOLID_EXT_JOB_WORKER_HMAC_SECRET: '',
        SOLID_EXT_JOB_WORKER_STATIC_TOKEN: '',
        SOLID_EXT_JOB_CONSOLE_UPSTREAM_URL: '',
        SOLID_EXT_JOB_CONSOLE_UPSTREAM_BASE_PATH: '/ateng-job',
        SOLID_EXT_JOB_CONSOLE_PROXY_SECRET: '',
        SOLID_EXT_JOB_DEMO_HANDLERS_ENABLED: 'false',
      },
    },
  },
]);

const EXTENSION_ID_REGEX = /^[a-z0-9][a-z0-9-]*$/;

/**
 * 转义正则表达式特殊字符，供全仓适配器与守卫模块共享复用。
 *
 * @param {string} text 原始字符串
 * @returns {string} 转义后的安全正则文本
 */
export function escapeRegExp(text) {
  return String(text).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function collapseExcessBlankLines(text) {
  const sep = text.includes('\r\n') ? '\r\n\r\n' : '\n\n';
  return text.replace(/(?:\r?\n[ \t]*){3,}/g, sep);
}

function toStringArray(val) {
  if (!Array.isArray(val)) return [];
  return val.map(v => String(v ?? '').trim()).filter(Boolean);
}

function normalizeClassSuffix(rawName) {
  const trimmed = String(rawName || '').trim();
  if (!trimmed) return '';
  return trimmed.startsWith('Solid') && trimmed.length > 5 ? trimmed.slice(5) : trimmed;
}

/**
 * 归一化扩展声明清单，补齐默认值并保证零缺省空字段。
 *
 * @param {ExtensionSpec[]} [manifest] 外部注入清单（缺省读取 `OFFICIAL_EXTENSIONS`）
 * @returns {ExtensionSpec[]} 归一化后的只读扩展定义列表
 */
export function normalizeExtensionsManifest(manifest = OFFICIAL_EXTENSIONS) {
  if (!Array.isArray(manifest)) {
    throw new Error('extensionsManifest 必须为数组');
  }
  const seen = new Set();
  const normalized = [];
  for (const raw of manifest) {
    if (!raw || typeof raw !== 'object') {
      throw new Error('extensionsManifest 中存在非法的空或非对象定义');
    }
    const id = String(raw.id || '').trim().toLowerCase();
    if (!EXTENSION_ID_REGEX.test(id)) {
      throw new Error(`extensionsManifest 包含非法扩展 id: "${raw.id}"`);
    }
    if (seen.has(id)) {
      throw new Error(`extensionsManifest 存在重复扩展 id: "${id}"`);
    }
    seen.add(id);

    const server = raw.server && typeof raw.server === 'object' ? raw.server : {};
    const adminWeb = raw.adminWeb && typeof raw.adminWeb === 'object' ? raw.adminWeb : {};
    const adminWebVben = raw.adminWebVben && typeof raw.adminWebVben === 'object' ? raw.adminWebVben : {};
    const mp = raw.mp && typeof raw.mp === 'object' ? raw.mp : {};
    const app = raw.app && typeof raw.app === 'object' ? raw.app : {};
    const desktop = raw.desktop && typeof raw.desktop === 'object' ? raw.desktop : {};
    const e2e = raw.e2e && typeof raw.e2e === 'object' ? raw.e2e : {};
    const compose = raw.compose && typeof raw.compose === 'object' ? raw.compose : {};

    const hostDependencies = Array.isArray(server.hostDependencies)
      ? server.hostDependencies
          .filter(d => d && d.pomRelPath && d.artifactId)
          .map(d => ({
            pomRelPath: String(d.pomRelPath).trim(),
            artifactId: String(d.artifactId).trim(),
            markerId: d.markerId ? String(d.markerId).trim() : '',
          }))
      : [];

    const yamlMarkerBlocks = Array.isArray(server.yamlMarkerBlocks)
      ? server.yamlMarkerBlocks
          .filter(b => b && b.fileRelPath && b.markerId)
          .map(b => ({
            fileRelPath: String(b.fileRelPath).trim(),
            markerId: String(b.markerId).trim(),
          }))
      : [];

    const javaMarkerBlocks = Array.isArray(server.javaMarkerBlocks)
      ? server.javaMarkerBlocks
          .filter(b => b && b.fileRelPath && b.markerId)
          .map(b => ({
            fileRelPath: String(b.fileRelPath).trim(),
            markerId: String(b.markerId).trim(),
          }))
      : [];

    const normalizeMarkerBlocks = (section, fieldKey) =>
      Array.isArray(section[fieldKey])
        ? section[fieldKey]
            .filter(b => b && b.fileRelPath && b.markerId)
            .map(b => ({
              fileRelPath: String(b.fileRelPath).trim(),
              markerId: String(b.markerId).trim(),
            }))
        : [];
    const adminWebJsMarkers = normalizeMarkerBlocks(adminWeb, 'jsMarkerBlocks');
    const adminWebNginxMarkers = normalizeMarkerBlocks(adminWeb, 'nginxMarkerBlocks');
    const adminWebVbenJsMarkers = normalizeMarkerBlocks(adminWebVben, 'jsMarkerBlocks');
    const adminWebVbenNginxMarkers = normalizeMarkerBlocks(adminWebVben, 'nginxMarkerBlocks');
    const mpJsMarkers = normalizeMarkerBlocks(mp, 'jsMarkerBlocks');
    const mpHtmlMarkers = normalizeMarkerBlocks(mp, 'htmlMarkerBlocks');
    const appDartMarkers = normalizeMarkerBlocks(app, 'dartMarkerBlocks');
    const appYamlMarkers = normalizeMarkerBlocks(app, 'yamlMarkerBlocks');
    const desktopJsMarkers = normalizeMarkerBlocks(desktop, 'jsMarkerBlocks');
    const desktopRustMarkers = normalizeMarkerBlocks(desktop, 'rustMarkerBlocks');
    const desktopTomlMarkers = normalizeMarkerBlocks(desktop, 'tomlMarkerBlocks');

    const classSuffixes = toStringArray(server.classSuffixes || server.classNames).map(normalizeClassSuffix).filter(Boolean);
    const runtimeToggleEnvVars = toStringArray(raw.runtimeToggleEnvVars);
    const composeEnvVars = Array.from(new Set([...toStringArray(compose.envVars), ...runtimeToggleEnvVars]));
    const composeEnvDefaults = {};
    if (compose.envDefaults && typeof compose.envDefaults === 'object' && !Array.isArray(compose.envDefaults)) {
      for (const [rawKey, rawVal] of Object.entries(compose.envDefaults)) {
        const cleanKey = String(rawKey || '').trim();
        if (!cleanKey || rawVal === undefined || rawVal === null) continue;
        composeEnvDefaults[cleanKey] = String(rawVal);
      }
    }
    const markerIds = Array.from(
      new Set([
        ...toStringArray(raw.anchorsExclusionMarkerIds),
        ...hostDependencies.map(d => d.markerId).filter(Boolean),
        ...yamlMarkerBlocks.map(b => b.markerId).filter(Boolean),
        ...javaMarkerBlocks.map(b => b.markerId).filter(Boolean),
        ...adminWebJsMarkers.map(b => b.markerId).filter(Boolean),
        ...adminWebNginxMarkers.map(b => b.markerId).filter(Boolean),
        ...adminWebVbenJsMarkers.map(b => b.markerId).filter(Boolean),
        ...adminWebVbenNginxMarkers.map(b => b.markerId).filter(Boolean),
        ...mpJsMarkers.map(b => b.markerId).filter(Boolean),
        ...mpHtmlMarkers.map(b => b.markerId).filter(Boolean),
        ...appDartMarkers.map(b => b.markerId).filter(Boolean),
        ...appYamlMarkers.map(b => b.markerId).filter(Boolean),
        ...desktopJsMarkers.map(b => b.markerId).filter(Boolean),
        ...desktopRustMarkers.map(b => b.markerId).filter(Boolean),
        ...desktopTomlMarkers.map(b => b.markerId).filter(Boolean),
        ...toStringArray(compose.markerIds),
      ]),
    );

    const exclusions = Array.isArray(raw.anchorsExclusionPatterns) ? raw.anchorsExclusionPatterns.filter(Boolean) : [];

    normalized.push({
      id,
      label: String(raw.label || `ext-${id}`).trim(),
      description: String(raw.description || '').trim(),
      requiresExtensions: toStringArray(raw.requiresExtensions).map(dep => dep.toLowerCase()),
      requiresServer: Boolean(raw.requiresServer),
      skipProdFiles: Boolean(raw.skipProdFiles),
      anchorsExclusionPaths: toStringArray(raw.anchorsExclusionPaths),
      anchorsExclusionMarkerIds: markerIds,
      anchorsExclusionPatterns: exclusions,
      runtimeToggleConfigKeys: toStringArray(raw.runtimeToggleConfigKeys),
      runtimeToggleEnvVars,
      server: {
        mavenModules: toStringArray(server.mavenModules),
        hostDependencies,
        extraPaths: toStringArray(server.extraPaths),
        classSuffixes,
        yamlMarkerBlocks,
        javaMarkerBlocks,
        gatewayRouteIds: toStringArray(server.gatewayRouteIds),
        gatewayExcludePaths: toStringArray(server.gatewayExcludePaths),
        securityExcludePaths: toStringArray(server.securityExcludePaths),
      },
      adminWeb: {
        moduleDirs: toStringArray(adminWeb.moduleDirs),
        extraPaths: toStringArray(adminWeb.extraPaths),
        jsMarkerBlocks: adminWebJsMarkers,
        nginxMarkerBlocks: adminWebNginxMarkers,
        packageDependencies: toStringArray(adminWeb.packageDependencies),
        packageScripts: toStringArray(adminWeb.packageScripts),
      },
      adminWebVben: {
        moduleDirs: toStringArray(adminWebVben.moduleDirs),
        extraPaths: toStringArray(adminWebVben.extraPaths),
        jsMarkerBlocks: adminWebVbenJsMarkers,
        nginxMarkerBlocks: adminWebVbenNginxMarkers,
        cspellWords: toStringArray(adminWebVben.cspellWords),
        packageDependencies: toStringArray(adminWebVben.packageDependencies),
        packageScripts: toStringArray(adminWebVben.packageScripts),
      },
      mp: {
        moduleDirs: toStringArray(mp.moduleDirs),
        extraPaths: toStringArray(mp.extraPaths),
        jsMarkerBlocks: mpJsMarkers,
        htmlMarkerBlocks: mpHtmlMarkers,
      },
      app: {
        moduleDirs: toStringArray(app.moduleDirs),
        extraPaths: toStringArray(app.extraPaths),
        dartMarkerBlocks: appDartMarkers,
        yamlMarkerBlocks: appYamlMarkers,
      },
      desktop: {
        moduleDirs: toStringArray(desktop.moduleDirs),
        extraPaths: toStringArray(desktop.extraPaths),
        jsMarkerBlocks: desktopJsMarkers,
        rustMarkerBlocks: desktopRustMarkers,
        tomlMarkerBlocks: desktopTomlMarkers,
        packageDependencies: toStringArray(desktop.packageDependencies),
      },
      e2e: {
        extraPaths: toStringArray(e2e.extraPaths),
      },
      compose: {
        markerIds: toStringArray(compose.markerIds),
        envVars: composeEnvVars,
        envDefaults: composeEnvDefaults,
      },
    });
  }
  return normalized;
}

/**
 * 解析并校验 `--extensions` / 清单 `extensions` 选择参数。
 *
 * @param {string|string[]|undefined|null} rawExtensions 原始入参
 * @param {ExtensionSpec[]} [manifest] 扩展定义清单
 * @param {{ defaultMode?: 'all'|'none' }} [options] 缺省行为（非交互与 1.1 兼容默认 all，交互默认 none）
 * @returns {{ valid: boolean, errors: string[], selectionMode: 'all'|'none'|'custom', selectedIds: string[], prunedIds: string[], explicit: boolean }} 解析结果
 */
export function parseExtensionSelection(rawExtensions, manifest = OFFICIAL_EXTENSIONS, options = {}) {
  const specs = normalizeExtensionsManifest(manifest);
  const allIds = specs.map(s => s.id);
  const specMap = new Map(specs.map(s => [s.id, s]));
  const defaultMode = options.defaultMode === 'none' ? 'none' : 'all';
  const errors = [];

  if (rawExtensions === undefined || rawExtensions === null) {
    const selectedIds = defaultMode === 'none' ? [] : [...allIds];
    const prunedIds = defaultMode === 'none' ? [...allIds] : [];
    return {
      valid: true,
      errors,
      selectionMode: defaultMode,
      selectedIds,
      prunedIds,
      explicit: false,
    };
  }

  let selectionMode = 'custom';
  let parsedIds = [];

  if (typeof rawExtensions === 'string') {
    const trimmed = rawExtensions.trim();
    if (!trimmed) {
      errors.push('extensions 不能为空字符串（请传入 all、none 或逗号分隔的扩展标识）');
      return {
        valid: false,
        errors,
        selectionMode: 'custom',
        selectedIds: [],
        prunedIds: [...allIds],
        explicit: true,
      };
    }
    const lower = trimmed.toLowerCase();
    if (lower === 'all') {
      selectionMode = 'all';
      parsedIds = [...allIds];
    } else if (lower === 'none') {
      selectionMode = 'none';
      parsedIds = [];
    } else {
      const tokens = trimmed.split(',').map(item => item.trim().toLowerCase());
      if (tokens.some(t => !t)) {
        errors.push(`extensions 包含空白条目（请检查多余逗号）: ${rawExtensions}`);
      } else if (tokens.includes('all') || tokens.includes('none')) {
        errors.push(`extensions 中 all / none 不能与具体扩展标识混用: ${rawExtensions}`);
      } else {
        parsedIds = Array.from(new Set(tokens));
      }
    }
  } else if (Array.isArray(rawExtensions)) {
    const cleaned = [];
    for (const entry of rawExtensions) {
      if (typeof entry !== 'string' || !entry.trim()) {
        errors.push('extensions 数组元素必须为非空字符串');
        continue;
      }
      cleaned.push(entry.trim().toLowerCase());
    }
    if (errors.length === 0) {
      if (cleaned.length === 0) {
        selectionMode = 'none';
        parsedIds = [];
      } else if (cleaned.length === 1 && cleaned[0] === 'all') {
        selectionMode = 'all';
        parsedIds = [...allIds];
      } else if (cleaned.length === 1 && cleaned[0] === 'none') {
        selectionMode = 'none';
        parsedIds = [];
      } else if (cleaned.includes('all') || cleaned.includes('none')) {
        errors.push(`extensions 数组中 all / none 不能与其他标识混用: ${JSON.stringify(rawExtensions)}`);
      } else {
        parsedIds = Array.from(new Set(cleaned));
      }
    }
  } else {
    errors.push('extensions 必须为字符串（all / none / 逗号分隔列表）或字符串数组');
  }

  for (const id of parsedIds) {
    if (!specMap.has(id)) {
      const supportedHint = allIds.length > 0 ? `支持: ${allIds.join(', ')}` : '当前扩展清单为空（仅支持 all 或 none）';
      errors.push(`未知的可插拔扩展标识 "${id}"（${supportedHint}）`);
    }
  }

  const selectedSet = new Set(parsedIds.filter(id => specMap.has(id)));
  if (errors.length === 0) {
    for (const id of selectedSet) {
      const spec = specMap.get(id);
      for (const depId of spec.requiresExtensions) {
        if (!selectedSet.has(depId)) {
          errors.push(`扩展 "${id}" 强依赖扩展 "${depId}"，请同步选中 "${depId}"`);
        }
      }
    }
  }

  const selectedIds = allIds.filter(id => selectedSet.has(id));
  const prunedIds = allIds.filter(id => !selectedSet.has(id));
  if (allIds.length > 0 && errors.length === 0 && selectionMode === 'custom') {
    if (selectedIds.length === 0) selectionMode = 'none';
    else if (selectedIds.length === allIds.length) selectionMode = 'all';
  }

  return {
    valid: errors.length === 0,
    errors,
    selectionMode,
    selectedIds,
    prunedIds,
    explicit: true,
  };
}

/**
 * 按 ID 集合提取匹配的归一化扩展定义列表（保持清单原序）。
 *
 * @param {string[]} ids 扩展 ID 列表
 * @param {ExtensionSpec[]} [manifest] 扩展定义清单
 * @returns {ExtensionSpec[]} 匹配的扩展定义列表
 */
export function getExtensionSpecsByIds(ids, manifest = OFFICIAL_EXTENSIONS) {
  const specs = normalizeExtensionsManifest(manifest);
  const idSet = new Set(toStringArray(ids).map(id => id.toLowerCase()));
  return specs.filter(spec => idSet.has(spec.id));
}

/**
 * 归一化多扩展共享底座资产声明清单（用于引用计数归零裁剪判定）。
 *
 * @param {SharedFoundationAssetSpec[]} [assets] 共享资产清单（缺省读取 `SHARED_FOUNDATION_ASSETS`）
 * @returns {SharedFoundationAssetSpec[]} 归一化后的只读共享资产列表
 */
export function normalizeSharedFoundationAssets(assets = SHARED_FOUNDATION_ASSETS) {
  if (!Array.isArray(assets)) {
    throw new Error('sharedFoundationAssets 必须为数组');
  }
  const seen = new Set();
  const normalized = [];
  const normalizeDepList = rawDeps =>
    Array.isArray(rawDeps)
      ? rawDeps
          .filter(d => d && d.pomRelPath && d.artifactId)
          .map(d => ({
            pomRelPath: String(d.pomRelPath).trim(),
            artifactId: String(d.artifactId).trim(),
            markerId: d.markerId ? String(d.markerId).trim() : '',
          }))
      : [];
  const normalizeBlockList = rawBlocks =>
    Array.isArray(rawBlocks)
      ? rawBlocks
          .filter(b => b && b.fileRelPath && b.markerId)
          .map(b => ({
            fileRelPath: String(b.fileRelPath).trim(),
            markerId: String(b.markerId).trim(),
          }))
      : [];

  for (const raw of assets) {
    if (!raw || typeof raw !== 'object') {
      throw new Error('sharedFoundationAssets 中存在非法的空或非对象定义');
    }
    const id = String(raw.id || '').trim().toLowerCase();
    if (!EXTENSION_ID_REGEX.test(id)) {
      throw new Error(`sharedFoundationAssets 包含非法资产 id: "${raw.id}"`);
    }
    if (seen.has(id)) {
      throw new Error(`sharedFoundationAssets 存在重复资产 id: "${id}"`);
    }
    seen.add(id);

    const owners = toStringArray(raw.owners).map(owner => owner.toLowerCase());
    const hostDependencies = normalizeDepList(raw.hostDependencies);
    const yamlMarkerBlocks = normalizeBlockList(raw.yamlMarkerBlocks);
    const javaMarkerBlocks = normalizeBlockList(raw.javaMarkerBlocks);
    const markerIds = Array.from(
      new Set([
        ...toStringArray(raw.anchorsExclusionMarkerIds),
        ...hostDependencies.map(d => d.markerId).filter(Boolean),
        ...yamlMarkerBlocks.map(b => b.markerId).filter(Boolean),
        ...javaMarkerBlocks.map(b => b.markerId).filter(Boolean),
      ]),
    );
    const exclusions = Array.isArray(raw.anchorsExclusionPatterns) ? raw.anchorsExclusionPatterns.filter(Boolean) : [];

    normalized.push({
      id,
      label: String(raw.label || `shared-${id}`).trim(),
      owners,
      anchorsExclusionPaths: toStringArray(raw.anchorsExclusionPaths),
      anchorsExclusionMarkerIds: markerIds,
      anchorsExclusionPatterns: exclusions,
      hostDependencies,
      yamlMarkerBlocks,
      javaMarkerBlocks,
      adminWebPackageDependencies: toStringArray(raw.adminWebPackageDependencies),
      adminWebVbenPackageDependencies: toStringArray(raw.adminWebVbenPackageDependencies),
      adminWebVbenCspellWords: toStringArray(raw.adminWebVbenCspellWords),
    });
  }
  return normalized;
}

/**
 * 基于引用计数判定可物理净除的共享基础设施资产（仅当全部 `owners` 均未选中时返回）。
 *
 * @param {string[]} [selectedIds] 已保留的扩展 ID 列表
 * @param {SharedFoundationAssetSpec[]} [sharedAssets] 共享资产清单
 * @param {{ allExtensionIds?: string[] }} [options] 若传入当前工作清单全部扩展 ID，则自动忽略零交集的合成清单资产
 * @returns {SharedFoundationAssetSpec[]} 引用计数归零、允许执行物理净除的共享资产列表
 */
export function resolvePrunedSharedAssets(selectedIds = [], sharedAssets = SHARED_FOUNDATION_ASSETS, options = {}) {
  const specs = normalizeSharedFoundationAssets(sharedAssets);
  const selectedSet = new Set(toStringArray(selectedIds).map(id => id.toLowerCase()));
  const knownExtensionIds = Array.isArray(options.allExtensionIds)
    ? new Set(toStringArray(options.allExtensionIds).map(id => id.toLowerCase()))
    : null;

  return specs.filter(asset => {
    if (asset.owners.length === 0) return false;
    if (knownExtensionIds && knownExtensionIds.size > 0 && !asset.owners.some(ownerId => knownExtensionIds.has(ownerId))) {
      return false;
    }
    return asset.owners.every(ownerId => !selectedSet.has(ownerId));
  });
}

/**
 * 收集待裁剪扩展需要跳过的底座快照扫描路径片段列表（支持按端精准隔离作用域与归零共享底座资产）。
 *
 * @param {ExtensionSpec[]} prunedSpecs 待物理裁剪扩展定义列表
 * @param {'all'|'server'|'adminWeb'|'adminWebVben'|'mp'|'app'|'desktop'} [targetScope] 目标端作用域
 * @param {SharedFoundationAssetSpec[]} [prunedSharedAssets] 引用计数归零的共享底座资产列表
 * @returns {string[]} 归一化 POSIX 路径片段列表
 */
export function collectExtensionExclusionPaths(prunedSpecs = [], targetScope = 'all', prunedSharedAssets = []) {
  const paths = new Set();
  const addPath = raw => {
    if (!raw) return;
    const norm = String(raw).replaceAll('\\', '/').replace(/^\/+|\/+$/g, '');
    if (norm) {
      paths.add(`/${norm}`);
    }
  };
  for (const spec of prunedSpecs) {
    if (!spec) continue;
    for (const p of spec.anchorsExclusionPaths || []) addPath(p);
    if (targetScope === 'all' || targetScope === 'server') {
      for (const m of spec.server?.mavenModules || []) addPath(m);
      for (const p of spec.server?.extraPaths || []) addPath(p);
    }
    if (targetScope === 'all' || targetScope === 'adminWeb') {
      for (const d of spec.adminWeb?.moduleDirs || []) addPath(d);
      for (const p of spec.adminWeb?.extraPaths || []) addPath(p);
    }
    if (targetScope === 'all' || targetScope === 'adminWebVben') {
      for (const d of spec.adminWebVben?.moduleDirs || []) addPath(d);
      for (const p of spec.adminWebVben?.extraPaths || []) addPath(p);
    }
    if (targetScope === 'all' || targetScope === 'mp') {
      for (const d of spec.mp?.moduleDirs || []) addPath(d);
      for (const p of spec.mp?.extraPaths || []) addPath(p);
    }
    if (targetScope === 'all' || targetScope === 'app') {
      for (const d of spec.app?.moduleDirs || []) addPath(d);
      for (const p of spec.app?.extraPaths || []) addPath(p);
    }
    if (targetScope === 'all' || targetScope === 'desktop') {
      for (const d of spec.desktop?.moduleDirs || []) addPath(d);
      for (const p of spec.desktop?.extraPaths || []) addPath(p);
    }
  }
  for (const asset of prunedSharedAssets) {
    if (!asset) continue;
    for (const p of asset.anchorsExclusionPaths || []) addPath(p);
  }
  return Array.from(paths);
}

/**
 * 收集待裁剪扩展及归零共享底座资产在宿主保留文件中需预剥离的围栏标记 ID。
 *
 * @param {ExtensionSpec[]} prunedSpecs 待物理裁剪扩展定义列表
 * @param {SharedFoundationAssetSpec[]} [prunedSharedAssets] 引用计数归零的共享底座资产列表
 * @returns {string[]} 去重围栏标记 ID 列表
 */
export function collectExtensionExclusionMarkerIds(prunedSpecs = [], prunedSharedAssets = []) {
  const markers = new Set();
  for (const spec of prunedSpecs) {
    if (!spec) continue;
    for (const marker of spec.anchorsExclusionMarkerIds || []) {
      if (marker) markers.add(marker);
    }
  }
  for (const asset of prunedSharedAssets) {
    if (!asset) continue;
    for (const marker of asset.anchorsExclusionMarkerIds || []) {
      if (marker) markers.add(marker);
    }
  }
  return Array.from(markers);
}

/**
 * 收集待裁剪扩展及归零共享底座资产在宿主保留文件中需预剥离的扩展专属底座引用匹配模式。
 *
 * @param {ExtensionSpec[]} prunedSpecs 待物理裁剪扩展定义列表
 * @param {SharedFoundationAssetSpec[]} [prunedSharedAssets] 引用计数归零的共享底座资产列表
 * @returns {Array<string|RegExp>} 模式列表
 */
export function collectExtensionExclusionPatterns(prunedSpecs = [], prunedSharedAssets = []) {
  const patterns = [];
  for (const spec of prunedSpecs) {
    if (!spec) continue;
    for (const pattern of spec.anchorsExclusionPatterns || []) {
      patterns.push(pattern);
    }
  }
  for (const asset of prunedSharedAssets) {
    if (!asset) continue;
    for (const pattern of asset.anchorsExclusionPatterns || []) {
      patterns.push(pattern);
    }
  }
  return patterns;
}

/**
 * 汇总扩展声明的 `Solid*` 类后缀列表（供 full 模式类名迁移与残留扫描复用）。
 *
 * @param {ExtensionSpec[]} specs 扩展定义列表
 * @returns {string[]} 按长度降序去重的类后缀列表
 */
export function collectExtensionClassSuffixes(specs = []) {
  const suffixes = new Set();
  for (const spec of specs) {
    for (const suffix of spec?.server?.classSuffixes || []) {
      if (suffix) suffixes.add(suffix);
    }
  }
  return Array.from(suffixes).sort((a, b) => b.length - a.length);
}

/**
 * 从 Maven POM 文本移除指定 `<module>` 行（保留其余模块结构）。
 *
 * @param {string} pomText 原始 `pom.xml` 内容
 * @param {string[]} moduleNames 待移除模块名列表
 * @returns {string} 处理后 POM 内容
 */
export function removeMavenModules(pomText, moduleNames = []) {
  if (!pomText || !Array.isArray(moduleNames) || moduleNames.length === 0) return pomText;
  let next = pomText;
  for (const modName of moduleNames) {
    if (!modName) continue;
    const pattern = new RegExp(`^[ \\t]*<module>\\s*${escapeRegExp(modName)}\\s*<\\/module>[ \\t]*\\r?\\n?`, 'gm');
    next = next.replace(pattern, '');
  }
  return next;
}

/**
 * 从 Maven POM `<dependencies>` / `<dependencyManagement>` 中移除指定 `artifactId` 的 `<dependency>` 块
 * （显式排除 `<exclusions>` 内部嵌套 `<artifactId>`，避免误删保留依赖）。
 *
 * @param {string} pomText 原始 `pom.xml` 内容
 * @param {string[]} artifactIds 待移除构件 ID 列表
 * @returns {string} 处理后 POM 内容
 */
export function removeMavenDependencies(pomText, artifactIds = []) {
  if (!pomText || !Array.isArray(artifactIds) || artifactIds.length === 0) return pomText;
  let next = pomText;
  for (const artifactId of artifactIds) {
    if (!artifactId) continue;
    const idRe = escapeRegExp(artifactId);
    const depBlockRe = new RegExp(
      `[ \\t]*<dependency>\\s*(?:(?!(?:<\\/dependency>|<dependency>|<exclusions>))[\\s\\S])*?<artifactId>\\s*${idRe}\\s*<\\/artifactId>(?:(?!<\\/dependency>)[\\s\\S])*?<\\/dependency>[ \\t]*\\r?\\n?`,
      'g',
    );
    next = next.replace(depBlockRe, '');
  }
  return collapseExcessBlankLines(next);
}

/**
 * 剥离 XML 中的扩展声明围栏注释块（`<!-- === EXT:<MARKER>:START === --> ... <!-- === EXT:<MARKER>:END === -->`）。
 *
 * @param {string} xmlText XML 原文
 * @param {string[]} markerIds 围栏标记 ID 列表
 * @returns {string} 剥离后文本
 */
export function stripXmlMarkerBlocks(xmlText, markerIds = []) {
  if (!xmlText || !Array.isArray(markerIds) || markerIds.length === 0) return xmlText;
  let next = xmlText;
  for (const markerId of markerIds) {
    if (!markerId) continue;
    const idRe = escapeRegExp(markerId);
    const blockRe = new RegExp(
      `^[ \\t]*<!--\\s*===\\s*EXT:${idRe}:START\\s*===\\s*-->[\\s\\S]*?<!--\\s*===\\s*EXT:${idRe}:END\\s*===\\s*-->[ \\t]*\\r?\\n?`,
      'gim',
    );
    next = next.replace(blockRe, '');
  }
  return collapseExcessBlankLines(next);
}

/**
 * 剥离 YAML 或 `.env` 文件中的扩展围栏块（`# === EXT:<MARKER>:START === ... # === EXT:<MARKER>:END ===`）。
 *
 * @param {string} text YAML 或 Env 文本
 * @param {string[]} markerIds 围栏标记 ID 列表
 * @returns {string} 剥离后文本
 */
export function stripYamlMarkerBlocks(text, markerIds = []) {
  if (!text || !Array.isArray(markerIds) || markerIds.length === 0) return text;
  let next = text;
  for (const markerId of markerIds) {
    if (!markerId) continue;
    const idRe = escapeRegExp(markerId);
    const blockRe = new RegExp(
      `^[ \\t]*#\\s*===\\s*EXT:${idRe}:START\\s*===[ \\t]*\\r?\\n[\\s\\S]*?^[ \\t]*#\\s*===\\s*EXT:${idRe}:END\\s*===[ \\t]*(?:\\r?\\n)?`,
      'gim',
    );
    next = next.replace(blockRe, '');
  }
  return collapseExcessBlankLines(next);
}

/**
 * 剥离 JS/TS 文件中的扩展声明注释围栏块（`// === EXT:<MARKER>:START === ... // === EXT:<MARKER>:END ===`）。
 *
 * @param {string} text JS/TS 源码原文
 * @param {string[]} markerIds 围栏标记 ID 列表
 * @returns {string} 剥离后文本
 */
export function stripJsMarkerBlocks(text, markerIds = []) {
  if (!text || !Array.isArray(markerIds) || markerIds.length === 0) return text;
  let next = text;
  for (const markerId of markerIds) {
    if (!markerId) continue;
    const idRe = escapeRegExp(markerId);
    const blockRe = new RegExp(
      `^[ \\t]*\\/\\/\\s*===\\s*EXT:${idRe}:START\\s*===[ \\t]*\\r?\\n[\\s\\S]*?^[ \\t]*\\/\\/\\s*===\\s*EXT:${idRe}:END\\s*===[ \\t]*(?:\\r?\\n)?`,
      'gim',
    );
    next = next.replace(blockRe, '');
  }
  return collapseExcessBlankLines(next);
}

/**
 * 基于 `JSON.parse` 从 Nacos `gateway-routes.json` 精准剔除未选扩展路由对象。
 *
 * @param {string} jsonText 原始路由配置 JSON 文本
 * @param {string[]} routeIds 待剔除的路由 `id` 列表
 * @returns {string} 格式化后的 JSON 文本
 */
export function removeGatewayRoutesByIds(jsonText, routeIds = []) {
  if (!jsonText || !String(jsonText).trim() || !Array.isArray(routeIds) || routeIds.length === 0) return jsonText;
  let parsed;
  try {
    parsed = JSON.parse(jsonText);
  } catch (err) {
    throw new Error(`解析 Nacos 路由配置 JSON 失败（removeGatewayRoutesByIds）: ${err.message}`, { cause: err });
  }
  if (!Array.isArray(parsed)) {
    return jsonText;
  }
  const routeSet = new Set(routeIds);
  const filtered = parsed.filter(route => !routeSet.has(route?.id));
  if (filtered.length === parsed.length) {
    return jsonText;
  }
  return `${JSON.stringify(filtered, null, 2)}\n`;
}

/**
 * 从网关 YAML `exclude-paths:` 与 `anonymous-only-paths:` 缩进块中精确移除指定路径条目
 * （兼容紧凑序列缩进；当 `anonymous-only-paths:` 因移除条目而清空全部列表项时一并净除该空键头）。
 *
 * @param {string} yamlText 网关 YAML 原文
 * @param {string[]} pathsToRemove 待移除匿名白名单路径
 * @returns {string} 处理后 YAML 原文
 */
export function removeYamlExcludePaths(yamlText, pathsToRemove = []) {
  if (!yamlText || !Array.isArray(pathsToRemove) || pathsToRemove.length === 0) return yamlText;
  const removeSet = new Set(pathsToRemove.map(p => String(p).trim()).filter(Boolean));
  const useCrlf = yamlText.includes('\r\n');
  const lines = yamlText.replace(/\r\n/g, '\n').split('\n');
  const out = [];
  let inPathBlock = false;
  let activeKey = '';
  let blockIndent = -1;
  let pendingHeader = null;
  let bufferedLines = [];
  const flushPendingBlock = () => {
    if (pendingHeader === null) return;
    const hasRemainingItem = bufferedLines.some(l => l.trim().startsWith('-'));
    if (!(activeKey === 'anonymous-only-paths' && !hasRemainingItem)) {
      out.push(pendingHeader, ...bufferedLines);
    }
    pendingHeader = null;
    bufferedLines = [];
  };

  for (const line of lines) {
    const headerMatch = line.match(/^([ \t]*)(exclude-paths|anonymous-only-paths):\s*(?:#.*)?$/);
    if (headerMatch) {
      flushPendingBlock();
      inPathBlock = true;
      activeKey = headerMatch[2];
      blockIndent = headerMatch[1].length;
      if (activeKey === 'anonymous-only-paths') {
        pendingHeader = line;
        bufferedLines = [];
      } else {
        out.push(line);
      }
      continue;
    }

    if (inPathBlock) {
      const trimmed = line.trim();
      const indent = line.match(/^([ \t]*)/)[1].length;
      if (
        trimmed !== '' &&
        !trimmed.startsWith('#') &&
        (indent < blockIndent || (indent === blockIndent && !trimmed.startsWith('-')))
      ) {
        flushPendingBlock();
        inPathBlock = false;
        activeKey = '';
      } else if (trimmed.startsWith('-')) {
        const itemMatch = trimmed.match(/^-\s+(['"]?)([^'"#\s]+)\1\s*(?:#.*)?$/);
        if (itemMatch && removeSet.has(itemMatch[2])) {
          continue;
        }
      }
    }

    if (pendingHeader !== null) {
      bufferedLines.push(line);
    } else {
      out.push(line);
    }
  }
  flushPendingBlock();
  return out.join(useCrlf ? '\r\n' : '\n');
}

/**
 * 从 Java `excludePathPatterns(...)` 多行字面量列表精准移除指定路径并保持合法逗号语法。
 *
 * @param {string} javaText Java 源码文本
 * @param {string[]} pathsToRemove 待移除路径字面量
 * @returns {string} 处理后 Java 源码
 */
export function removeJavaExcludePaths(javaText, pathsToRemove = []) {
  if (!javaText || !Array.isArray(pathsToRemove) || pathsToRemove.length === 0) return javaText;
  let next = javaText;
  for (const targetPath of pathsToRemove) {
    if (!targetPath) continue;
    const escaped = escapeRegExp(targetPath);
    next = next.replace(new RegExp(`^[ \\t]*"${escaped}"[ \\t]*,?[ \\t]*\\r?\\n?`, 'gm'), '');
  }
  return next.replace(/,([ \t]*\r?\n[ \t]*\))/g, '$1');
}

/**
 * 基于 `JSON.parse` 从 VBen `cspell.json` 的 `words` 词表精准移除扩展专有词条。
 *
 * @param {string} jsonText 原始 `cspell.json` 文本
 * @param {string[]} wordsToRemove 待移除词条列表
 * @returns {string} 处理后 JSON 文本
 */
export function removeCspellWords(jsonText, wordsToRemove = []) {
  if (!jsonText || !String(jsonText).trim() || !Array.isArray(wordsToRemove) || wordsToRemove.length === 0) return jsonText;
  let parsed;
  try {
    parsed = JSON.parse(jsonText);
  } catch (err) {
    throw new Error(`解析 VBen cspell.json 失败（removeCspellWords）: ${err.message}`, { cause: err });
  }
  if (!parsed || !Array.isArray(parsed.words)) {
    return jsonText;
  }
  const removeSet = new Set(wordsToRemove);
  const nextWords = parsed.words.filter(word => !removeSet.has(word));
  if (nextWords.length === parsed.words.length) {
    return jsonText;
  }
  parsed.words = nextWords;
  return `${JSON.stringify(parsed, null, 2)}\n`;
}

const PKG_DEPENDENCY_SECTIONS = ['dependencies', 'devDependencies', 'optionalDependencies', 'peerDependencies'];

/**
 * 基于 `JSON.parse` 从前端 `package.json` 精准移除未选扩展专属可选 npm 依赖包。
 *
 * @param {string} pkgJsonText 原始 `package.json` 文本
 * @param {string[]} [packageNames] 待移除依赖包名列表
 * @returns {string} 处理后 `package.json` 文本（未命中移除项时保持原文不变）
 */
export function removePackageDependencies(pkgJsonText, packageNames = []) {
  if (!pkgJsonText || !String(pkgJsonText).trim() || !Array.isArray(packageNames) || packageNames.length === 0) {
    return pkgJsonText;
  }
  let parsed;
  try {
    parsed = JSON.parse(pkgJsonText);
  } catch (err) {
    throw new Error(`解析前端 package.json 失败（removePackageDependencies）: ${err.message}`, { cause: err });
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return pkgJsonText;
  }
  const removeSet = new Set(packageNames.map(name => String(name || '').trim()).filter(Boolean));
  if (removeSet.size === 0) {
    return pkgJsonText;
  }
  let changed = false;
  for (const sectionKey of PKG_DEPENDENCY_SECTIONS) {
    const section = parsed[sectionKey];
    if (!section || typeof section !== 'object' || Array.isArray(section)) continue;
    for (const pkgName of removeSet) {
      if (Object.hasOwn(section, pkgName)) {
        delete section[pkgName];
        changed = true;
      }
    }
  }
  if (!changed) {
    return pkgJsonText;
  }
  return `${JSON.stringify(parsed, null, 2)}\n`;
}

/**
 * 基于 `JSON.parse` 从前端 `package.json` 的 `scripts` 中精准移除未选扩展专属脚本键名。
 *
 * @param {string} pkgJsonText 原始 `package.json` 文本
 * @param {string[]} [scriptNames] 待移除脚本键名列表
 * @returns {string} 处理后 `package.json` 文本（未命中移除项时保持原文不变）
 */
export function removePackageScripts(pkgJsonText, scriptNames = []) {
  if (!pkgJsonText || !String(pkgJsonText).trim() || !Array.isArray(scriptNames) || scriptNames.length === 0) {
    return pkgJsonText;
  }
  let parsed;
  try {
    parsed = JSON.parse(pkgJsonText);
  } catch (err) {
    throw new Error(`解析前端 package.json 失败（removePackageScripts）: ${err.message}`, { cause: err });
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return pkgJsonText;
  }
  const scripts = parsed.scripts;
  if (!scripts || typeof scripts !== 'object' || Array.isArray(scripts)) {
    return pkgJsonText;
  }
  const removeSet = new Set(scriptNames.map(name => String(name || '').trim()).filter(Boolean));
  if (removeSet.size === 0) {
    return pkgJsonText;
  }
  let changed = false;
  for (const scriptName of removeSet) {
    if (Object.hasOwn(scripts, scriptName)) {
      delete scripts[scriptName];
      changed = true;
    }
  }
  if (!changed) {
    return pkgJsonText;
  }
  return `${JSON.stringify(parsed, null, 2)}\n`;
}

/**
 * 从 VBen `pnpm-workspace.yaml` 顶层 `catalog:` 区块中精准移除指定包名条目（不影响 `overrides:` 等其他区块）。
 *
 * @param {string} yamlText 原始 `pnpm-workspace.yaml` 文本
 * @param {string[]} [packageNames] 待移除依赖包名列表
 * @returns {string} 处理后 YAML 文本（未命中移除项时保持原文不变）
 */
export function removePnpmCatalogDependencies(yamlText, packageNames = []) {
  if (!yamlText || !Array.isArray(packageNames) || packageNames.length === 0) {
    return yamlText;
  }
  const targetSet = new Set(packageNames.map(name => String(name || '').trim()).filter(Boolean));
  if (targetSet.size === 0) {
    return yamlText;
  }
  const useCrlf = yamlText.includes('\r\n');
  const lines = yamlText.replace(/\r\n/g, '\n').split('\n');
  const out = [];
  let inCatalog = false;
  let changed = false;

  for (const line of lines) {
    if (/^catalog:\s*(?:#.*)?$/.test(line)) {
      inCatalog = true;
      out.push(line);
      continue;
    }
    if (inCatalog && /^[^\s#]/.test(line)) {
      inCatalog = false;
    }
    if (inCatalog) {
      const entryMatch = line.match(/^[ \t]+(?:'([^']+)'|"([^"]+)"|([^:\s#]+))\s*:/);
      const pkgName = entryMatch ? (entryMatch[1] ?? entryMatch[2] ?? entryMatch[3] ?? '').trim() : '';
      if (pkgName && targetSet.has(pkgName)) {
        changed = true;
        continue;
      }
    }
    out.push(line);
  }
  if (!changed) {
    return yamlText;
  }
  return out.join(useCrlf ? '\r\n' : '\n');
}

/**
 * 从 `.env.example` 中移除指定的扩展环境变量配置行。
 *
 * @param {string} envText 原始 `.env.example` 内容
 * @param {string[]} envVarNames 待移除环境变量名列表
 * @returns {string} 处理后内容
 */
export function removeEnvVars(envText, envVarNames = []) {
  if (!envText || !Array.isArray(envVarNames) || envVarNames.length === 0) return envText;
  let next = envText;
  for (const varName of envVarNames) {
    if (!varName) continue;
    const lineRe = new RegExp(`^[ \\t]*(?:#[ \\t]*)?(?:export[ \\t]+)?${escapeRegExp(varName)}=.*\\r?\\n?`, 'gm');
    next = next.replace(lineRe, '');
  }
  return collapseExcessBlankLines(next);
}

/**
 * 在 `--mode brand` 下调整 YAML 文件中声明的扩展 `enabled` 默认值（支持字面量及 `${VAR:false}` 占位默认）。
 *
 * @param {string} yamlText 原始 YAML 文本
 * @param {ExtensionSpec[]} allSpecs 全量扩展定义列表
 * @param {Set<string>} selectedIdSet 当前选中的扩展 ID 集合
 * @param {{ isProdFile?: boolean }} [options] 文件场景选项
 * @returns {string} 处理后 YAML 文本
 */
export function applyExtensionRuntimeTogglesToYaml(yamlText, allSpecs = [], selectedIdSet = new Set(), options = {}) {
  if (!yamlText || !Array.isArray(allSpecs) || allSpecs.length === 0) return yamlText;
  const isProdFile = Boolean(options.isProdFile);
  const toggleMap = new Map();
  for (const spec of allSpecs) {
    if (isProdFile && spec.skipProdFiles) {
      continue;
    }
    const desired = selectedIdSet.has(spec.id);
    for (const key of spec.runtimeToggleConfigKeys || []) {
      toggleMap.set(key, desired);
    }
  }
  if (toggleMap.size === 0) {
    return yamlText;
  }

  const useCrlf = yamlText.includes('\r\n');
  const lines = yamlText.replace(/\r\n/g, '\n').split('\n');
  const stack = [];
  const out = [];

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#') || trimmed.startsWith('-')) {
      out.push(line);
      continue;
    }
    const kvMatch = line.match(/^([ ]*)([a-zA-Z0-9_.-]+):(?=\s|$)(.*)$/);
    if (!kvMatch) {
      out.push(line);
      continue;
    }
    const indent = kvMatch[1].length;
    const key = kvMatch[2];
    const rest = kvMatch[3];
    while (stack.length > 0 && stack.at(-1).indent >= indent) {
      stack.pop();
    }
    stack.push({ indent, key });
    const fullPath = stack.map(item => item.key).join('.');

    if (!toggleMap.has(fullPath)) {
      out.push(line);
      continue;
    }

    const targetBool = toggleMap.get(fullPath) ? 'true' : 'false';
    const placeholderMatch = rest.match(/^(\s*\$\{[^:}]+:)(?:true|false)(\}\s*(?:#.*)?)$/);
    if (placeholderMatch) {
      out.push(`${kvMatch[1]}${key}:${placeholderMatch[1]}${targetBool}${placeholderMatch[2]}`);
      continue;
    }
    const boolMatch = rest.match(/^(\s*)(?:true|false)(\s*(?:#.*)?)$/);
    if (boolMatch) {
      out.push(`${kvMatch[1]}${key}:${boolMatch[1]}${targetBool}${boolMatch[2]}`);
      continue;
    }
    out.push(line);
  }
  return out.join(useCrlf ? '\r\n' : '\n');
}

/**
 * 在 `--mode brand` 下调整 `.env.example` 中的扩展运行期开关默认值。
 *
 * @param {string} envText 原始 `.env.example` 内容
 * @param {ExtensionSpec[]} allSpecs 全量扩展定义列表
 * @param {Set<string>} selectedIdSet 当前选中扩展 ID 集合
 * @returns {string} 处理后内容
 */
export function applyExtensionRuntimeTogglesToEnv(envText, allSpecs = [], selectedIdSet = new Set()) {
  if (!envText || !Array.isArray(allSpecs) || allSpecs.length === 0) return envText;
  let next = envText;
  for (const spec of allSpecs) {
    const targetBool = selectedIdSet.has(spec.id) ? 'true' : 'false';
    for (const varName of spec.runtimeToggleEnvVars || []) {
      const varRe = new RegExp(`^([ \\t]*(?:export[ \\t]+)?${escapeRegExp(varName)}=)(?:true|false)([ \\t]*(?:#.*)?)$`, 'gm');
      next = next.replace(varRe, `$1${targetBool}$2`);
    }
  }
  return next;
}

/**
 * 构建保留扩展声明的网关路由与模块短标识替换规则（将 `solid-*` 前缀收敛为 `<projectSlug>-*`）。
 *
 * @param {ExtensionSpec[]} [specs] 保留的扩展定义列表
 * @param {string} [projectSlug] 目标项目代号
 * @returns {Array<[RegExp, string]>} 正则替换对列表
 */
export function buildExtensionRouteReplacements(specs = [], projectSlug = '') {
  if (!Array.isArray(specs) || !projectSlug) return [];
  const routeIds = Array.from(
    new Set(specs.flatMap(spec => spec?.server?.gatewayRouteIds || []).filter(Boolean)),
  ).sort((a, b) => b.length - a.length);
  return routeIds.map(routeId => [
    new RegExp(`(?<![-.\\w])${escapeRegExp(routeId)}(?![-.\\w])`, 'g'),
    routeId.startsWith('solid-') ? `${projectSlug}-${routeId.slice('solid-'.length)}` : routeId,
  ]);
}

/**
 * 按声明式配置批量物理裁剪前端工程中未选扩展模块目录、附带路径及引用计数归零的共享 npm 依赖。
 *
 * @param {string} frontendDir 前端工程根目录
 * @param {ExtensionSpec[]} prunedSpecs 待物理裁剪扩展定义列表
 * @param {'adminWeb'|'adminWebVben'|'mp'|'app'|'desktop'} targetKey 前端声明字段名
 * @param {import('./fs-ops.mjs').OpRecorder} ops 操作记录器
 * @param {SharedFoundationAssetSpec[]} [prunedSharedAssets] 引用计数归零的共享底座资产列表
 */
export function pruneFrontendExtensionAssets(frontendDir, prunedSpecs, targetKey, ops, prunedSharedAssets = []) {
  const hasPrunedSpecs = Array.isArray(prunedSpecs) && prunedSpecs.length > 0;
  const hasPrunedSharedAssets = Array.isArray(prunedSharedAssets) && prunedSharedAssets.length > 0;
  if (!frontendDir || (!hasPrunedSpecs && !hasPrunedSharedAssets)) return;
  const jsMarkersByFile = new Map();
  const htmlMarkersByFile = new Map();
  const nginxMarkersByFile = new Map();
  const packageDepsToRemove = [];
  const packageScriptsToRemove = [];
  for (const spec of prunedSpecs || []) {
    const section = spec?.[targetKey];
    if (!section) continue;
    for (const dirRel of section.moduleDirs || []) {
      const absDir = path.join(frontendDir, dirRel);
      if (ops.isAlive(absDir)) {
        ops.deleteDir(absDir);
      }
    }
    for (const extraRel of section.extraPaths || []) {
      const absExtra = path.join(frontendDir, extraRel);
      if (!ops.isAlive(absExtra)) continue;
      if (fs.existsSync(absExtra) && fs.statSync(absExtra).isDirectory()) {
        ops.deleteDir(absExtra);
      } else {
        ops.deleteFile(absExtra);
      }
    }
    for (const blk of section.jsMarkerBlocks || []) {
      if (!blk?.fileRelPath || !blk?.markerId) continue;
      const list = jsMarkersByFile.get(blk.fileRelPath) || [];
      list.push(blk.markerId);
      jsMarkersByFile.set(blk.fileRelPath, list);
    }
    for (const blk of section.dartMarkerBlocks || []) {
      if (!blk?.fileRelPath || !blk?.markerId) continue;
      const list = jsMarkersByFile.get(blk.fileRelPath) || [];
      list.push(blk.markerId);
      jsMarkersByFile.set(blk.fileRelPath, list);
    }
    for (const blk of section.rustMarkerBlocks || []) {
      if (!blk?.fileRelPath || !blk?.markerId) continue;
      const list = jsMarkersByFile.get(blk.fileRelPath) || [];
      list.push(blk.markerId);
      jsMarkersByFile.set(blk.fileRelPath, list);
    }
    for (const blk of section.htmlMarkerBlocks || []) {
      if (!blk?.fileRelPath || !blk?.markerId) continue;
      const list = htmlMarkersByFile.get(blk.fileRelPath) || [];
      list.push(blk.markerId);
      htmlMarkersByFile.set(blk.fileRelPath, list);
    }
    for (const blk of section.nginxMarkerBlocks || []) {
      if (!blk?.fileRelPath || !blk?.markerId) continue;
      const list = nginxMarkersByFile.get(blk.fileRelPath) || [];
      list.push(blk.markerId);
      nginxMarkersByFile.set(blk.fileRelPath, list);
    }
    for (const blk of section.yamlMarkerBlocks || []) {
      if (!blk?.fileRelPath || !blk?.markerId) continue;
      const list = nginxMarkersByFile.get(blk.fileRelPath) || [];
      list.push(blk.markerId);
      nginxMarkersByFile.set(blk.fileRelPath, list);
    }
    for (const blk of section.tomlMarkerBlocks || []) {
      if (!blk?.fileRelPath || !blk?.markerId) continue;
      const list = nginxMarkersByFile.get(blk.fileRelPath) || [];
      list.push(blk.markerId);
      nginxMarkersByFile.set(blk.fileRelPath, list);
    }
    for (const depName of section.packageDependencies || []) {
      if (depName) packageDepsToRemove.push(depName);
    }
    for (const scriptName of section.packageScripts || []) {
      if (scriptName) packageScriptsToRemove.push(scriptName);
    }
  }
  for (const asset of prunedSharedAssets || []) {
    const sharedDeps =
      targetKey === 'adminWeb'
        ? asset?.adminWebPackageDependencies
        : targetKey === 'adminWebVben'
          ? asset?.adminWebVbenPackageDependencies
          : [];
    for (const depName of sharedDeps || []) {
      if (depName) packageDepsToRemove.push(depName);
    }
  }
  for (const [fileRel, markerIds] of jsMarkersByFile.entries()) {
    const absFile = path.join(frontendDir, fileRel);
    if (!ops.isAlive(absFile)) continue;
    ops.writeText(absFile, stripJsMarkerBlocks(ops.readText(absFile), markerIds));
  }
  for (const [fileRel, markerIds] of htmlMarkersByFile.entries()) {
    const absFile = path.join(frontendDir, fileRel);
    if (!ops.isAlive(absFile)) continue;
    ops.writeText(absFile, stripXmlMarkerBlocks(ops.readText(absFile), markerIds));
  }
  for (const [fileRel, markerIds] of nginxMarkersByFile.entries()) {
    const absFile = path.join(frontendDir, fileRel);
    if (!ops.isAlive(absFile)) continue;
    ops.writeText(absFile, stripYamlMarkerBlocks(ops.readText(absFile), markerIds));
  }
  const uniquePackageDeps = Array.from(new Set(packageDepsToRemove));
  const uniquePackageScripts = Array.from(new Set(packageScriptsToRemove));
  if (uniquePackageDeps.length > 0 || uniquePackageScripts.length > 0) {
    const pkgCandidates = [path.join(frontendDir, 'package.json')];
    if (targetKey === 'adminWebVben') {
      pkgCandidates.push(path.join(frontendDir, 'apps', 'web-solid', 'package.json'));
    }
    for (const pkgPath of pkgCandidates) {
      if (!ops.isAlive(pkgPath)) continue;
      const rawPkg = ops.readText(pkgPath);
      let nextPkg = rawPkg;
      if (uniquePackageDeps.length > 0) {
        nextPkg = removePackageDependencies(nextPkg, uniquePackageDeps);
      }
      if (uniquePackageScripts.length > 0) {
        nextPkg = removePackageScripts(nextPkg, uniquePackageScripts);
      }
      if (nextPkg !== rawPkg) {
        ops.writeText(pkgPath, nextPkg);
      }
    }
    if (targetKey === 'adminWebVben' && uniquePackageDeps.length > 0) {
      const wsYamlPath = path.join(frontendDir, 'pnpm-workspace.yaml');
      if (ops.isAlive(wsYamlPath)) {
        const rawWsYaml = ops.readText(wsYamlPath);
        const nextWsYaml = removePnpmCatalogDependencies(rawWsYaml, uniquePackageDeps);
        if (nextWsYaml !== rawWsYaml) {
          ops.writeText(wsYamlPath, nextWsYaml);
        }
      }
    }
  }
}
