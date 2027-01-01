# 脚手架脱壳定制、架构形态裁剪与 AI Agent 二开交接设计规格

> 本文档为 [`ADR-0008`](../adr/0008-scaffold-customization-and-agent-handoff.md) 的工程落地施工蓝图（`v1.2 ~ v1.6` 全量基线：在既有 `serverMode × adminWebVariant × mpVariant × appVariant × desktopVariant` 五端裁剪与 22 项扩展基础上，升级至 **`SCHEMA_VERSION = '1.6'`**，纳入 **`portalWebVariant`** / `single-portal-web` 第 6 位前置正交探测 / `adapters/portal-web.mjs` / 3 项门户标识覆写（`PORTAL_PUBLIC_ORIGIN` 留空零反射默认）/ 第 23 项官方扩展 `portal` / 第 5 项 VBen 共享资产 `vben-markdown-sanitize` / 根仓 `deploy/compose/` 留存放宽及纯后端+门户自动去 Profile 规则 / `PORTAL_WEB_ANCHORS` / `--verify` 门户四合一与 `REAL-EXT-51 ~ 54`，全量覆盖 **23 项官方扩展**、**5 项共享底座引用计数**与 **7 个业务子仓**），定义集中式品牌单源重构（Track 1）、零依赖内置脱壳与形态/扩展裁剪引擎（Track 2）、AI Agent 原生交接与双态治理切换及全链路门禁验收矩阵。

---

## 1. 架构全景与领域边界

### 1.1 双轨交付、形态裁剪与三层隔离拓扑

```mermaid
flowchart LR
    INPUT["核心输入 + serverMode × adminWebVariant × mpVariant × appVariant × desktopVariant × portalWebVariant × extensions"] --> DERIVE["参数校验与全栈标识派生 (含 App 三域 / Desktop 四域 / Portal 三项覆写)"]
    DERIVE --> PRE["前置防呆: Git 洁净度 + 拟保留底座锁版检查 (含 pubspec / Cargo path / portal-web)"]
    PRE --> T1["Track 1: 实例品牌单一真源同步"]
    PRE --> T2["Track 2: 项目身份脱壳 + 形态/扩展裁剪 (Adapters + Manifest)"]
    PRE --> AI["AI 治理双态切换: 上游维护态 -> 下游二开态"]
    T1 --> GUARD["双红线自检: 保留域底座完整性 + 残留零漏网"]
    T2 --> GUARD
    AI --> GUARD
    GUARD --> VERIFY["可选 --verify: mvn test + PC 四合一 + MP 五步 + 自适应 App 四步 + 双阶段 Desktop 8 步 + Portal 四合一"]
    VERIFY --> CLEAN["full 态自清理一次性定制器与引导 Skill"]
```

### 1.2 三层概念正交边界

| 概念层级 | 归属载体 | 定制可改范围 | 代表标识 |
| :--- | :--- | :--- | :--- |
| **上游通用底座（Upstream Foundation）** | `ateng-boot`、`ateng-cloud`、`ateng-ui`、VBen 内核、小程序开源基座、Flutter 核心栈、Tauri v2 / Base UI 桌面核、React Router v8 SSR 门户核与通用基础运行镜像 | **绝对只读，零篡改** | `io.github.atengk:ateng-boot-bom`、`io.github.atengk.boot.*`、`io.github.atengk.cloud.*`、`@atengk/*`、`Ateng*`、`@vben/*`、`@vben-core/*`、`@wot-ui/ui`、`@dcloudio/uni-app`、`sdk: flutter`/`flutter_riverpod`/`go_router`/`dio`、`@tauri-apps/api`/`@base-ui/react`/`tauri =`/`tauri-build`、`react`/`react-dom`/`react-router`/`@react-router/node`/`@react-router/express`、小程序 `NOTICE`、`LICENSE`、`openjdk21-jre`、`nginx-unprivileged` |
| **项目身份（Project Identity）** | 构建配置、包目录、环境变量、仓库脚本 | 仅 `full` 模式全量改写（`brand` 模式仅改库名/Redis/应用名） | `projectSlug`、Maven 坐标、Java 根包、`Solid*` 业务类、`ateng.solid.*`、`SOLID_*`、浏览器存储前缀、`mpStoragePrefix`、`<slug>-mp`、`appDartPackage`/`appAndroidId`/`appIosBundleId`/`appUrlScheme`/`appStoragePrefix`/`<slug>-app`、`desktopIdentifier`/`desktopRustLib`/`desktopUrlScheme`/`desktopStoragePrefix`/`<slug>-desktop`、`portalStoragePrefix`/`<slug>-portal-web`、VBen `apps/web-admin` 与内部包名、业务镜像坐标 |
| **实例品牌（Instance Brand）** | 前端界面入口、登录品牌区、视觉令牌、种子文案 | `full` 与 `brand` 均支持单源改写（仅限开发/构建/部署期静态配置） | `brandShortName`、`appTitle`、`desktopProductName`、`portalSiteTitle`、`portalPublicOrigin`、标语、页脚、Logo/Favicon、主色、`initPassword` |

### 1.3 双档改造深度、三种拓扑与架构形态裁剪

| 维度 | 取值 | 适用场景与核心差异 |
| :--- | :--- | :--- |
| **改造深度（`mode`）** | `full`（默认） | 全量白标脱壳：改写**实例品牌** + **项目身份**（Maven 坐标、模块目录、Java 根包与类前缀、VBen 应用包名与命名空间、移动端/桌面端标识、配置与环境变量前缀、种子口令、工作区脚本、容器业务镜像及 AI 双态文档），验收后自清理定制工具 |
| | `brand` | 轻度换标：改写**实例品牌**、应用名、Redis 前缀、DB 名与种子初始口令；保留 Java 根包、Maven 模块名、Rust crate/lib 与 `Solid*` 类名，默认保留定制器；仍支持按显式参数执行形态裁剪 |
| **目标拓扑（`topology`）** | `polyrepo`（默认） | 保持根仓与留存子仓独立 Git 仓库；按新 `projectSlug` 重命名保留子仓目录并重写工作区同步地址 |
| | `monorepo` | 将根仓与保留子仓扁平合并为单一 Git 仓库，清理嵌套 `.git`、重复副本并生成按保留端过滤路径的聚合 CI |
| | `single` | 支持对单独检出的 `server`（`--server-mode monolith\|cloud\|both`）、`admin-web`、`admin-web-vben`、`mp`（`single-mp`）、`app`（`single-app`）、`desktop`（`single-desktop`）或 `portal-web`（`single-portal-web`，第 6 位排在 `single-admin-web` 之前正交探测，不强制 `extensions` 包含 `portal`）就地脱壳 |
| **后端形态（`serverMode`）** | `both`（非交互缺省） / `monolith`（交互推荐） / `cloud` / `none` | `monolith` 保留 6 模块删 Cloud；`cloud` 保留 5 共享核 + Cloud 三壳 + `<slug>-core-tests` 纯测试模块；`none` 移除后端（**六端禁止同时为 `none`**） |
| **管理端形态（`adminWebVariant`）** | `both`（非交互缺省） / `admin-web`（交互推荐） / `admin-web-vben` / `none` | 单选 `admin-web-vben` 时仓名收敛为 `<slug>-admin-web`（保留端口 `28001`）；裁掉自研版时自动移除 `solid-admin-ux` Skill；`none` 移除全部 PC 管理端 |
| **移动端小程序形态（`mpVariant`，`v1.3`）** | `mp` / `none`（交互与 `--init-config` 推荐 `none`） | 显式传入 `--mp mp` 且保留后端时强校选中 `member` 扩展；未显式传入且消费 `1.0 ~ 1.2` 旧清单时，若存在 `ateng-solid-mp/` 且后端未显式排除 `member` 则默认 `'mp'` 防误删，若显式排除 `member` 则自动收敛 `'none'` 并记录告警 `MP_AUTO_PRUNED_WITHOUT_MEMBER` |
| **跨平台原生 App 形态（`appVariant`，`v1.4`）** | `app` / `none`（交互与 `--init-config` 推荐 `none`） | 显式传入 `--app app` 且保留后端时强校选中 `member` 扩展；未显式传入且消费 `1.0 ~ 1.3` 旧清单时，若存在 `ateng-solid-app/` 且后端未显式排除 `member` 则默认 `'app'` 防误删，若显式排除 `member` 则自动收敛 `'none'` 并记录告警 `APP_AUTO_PRUNED_WITHOUT_MEMBER` |
| **跨平台桌面端形态（`desktopVariant`，`v1.5`）** | `desktop` / `none`（交互与 `--init-config` 推荐 `none`） | **独立于 `member`/`mall`**，支持 `--extensions none` 纯内核脱壳并按 `extensions` 双向裁齐 7 项零耦合桌面扩展；消费显式 `schemaVersion <= '1.4'` 旧清单且未显式传入时自动收敛 `'none'` 并记录 `DESKTOP_PRUNED_FOR_LEGACY_SCHEMA`；省略版本号或 `>= '1.5'` 且存在 `ateng-solid-desktop/` 时默认保留 |
| **对外官网门户形态（`portalWebVariant`，`v1.6`）** | `portal` / `none`（交互与 `--init-config` 推荐 `none`） | 显式传入 `--portal-web portal` 且保留后端时强校 `extensions` 包含 `portal`（反方向允许仅留后端 `portal` 扩展、裁掉门户仓）；消费 `schemaVersion <= '1.5'` 清单或未显式传入且后端排除 `portal` 扩展时双重隐式收敛 `'none'`（`PORTAL_WEB_PRUNED_FOR_LEGACY_SCHEMA` / `PORTAL_WEB_AUTO_PRUNED_WITHOUT_PORTAL`） |
| **可插拔扩展（`extensions`，`v1.2 ~ v1.6`）** | `'all'`（非交互默认） / `'none'`（交互与 `--init-config` 推荐） / CSV / 数组 | 统一由 `extensions-manifest.mjs` 声明全部 **23 项官方扩展**与 **5 项共享底座引用计数**（新增 VBen `vben-markdown-sanitize`，`owners: ['ai', 'portal']`）；`full` 模式执行全端无残留物理裁剪；`brand` 模式仅调优非 `prod` 配置与 `.env.example` 开关默认值 |

**根工作区 `deploy/` 与 `e2e/` 联动规则**：
- **`deploy/compose/`**：留存条件放宽为 **`keepServer && (keepAdminWeb || keepAdminWebVben || keepPortalWeb)`**；重写条件纳入 `portalWebVariant !== 'portal'`（确保 `brand` 单裁门户亦净除 `portal-web` 服务）；与任意管理端共存时 `portal-web` 绑定 `profiles: ["portal"]` 与 `deploy.sh` Profile 守卫，纯「后端 + 门户（`adminWebVariant=none`）」独留时**自动移除 `profiles: ["portal"]` 与守卫**，支持 `./deploy.sh start` 一步拉起全栈；纯「后端 + 小程序/App」或单端留存时移除根仓 `deploy/compose/`。
- **`e2e/`**：`full` 模式默认整目录删除（传入 `--keep-e2e` 时保留并按形态与扩展清单同步裁剪；仅留后端 `portal` 扩展而裁 `portal-web` 时保留 `ext-portal.spec.ts` 并精准剔除 `portal-{core,collab}.spec.ts`）；同步从 `scripts/<slug>.sh` 与根仓 `ci.yml` 移除 `test` 子命令与 E2E Job。

---

## 2. 输入契约与核心 5 项自动派生规则

### 2.1 三合一调用入口与 Bash 薄壳

引擎核心以**零第三方依赖 Node.js（>= 22）ESM** 实现，外层保留跨端 Bash 薄壳入口：
- **工作区入口**：`bash scripts/workspace.sh customize [options]`（或 `node scripts/customize/index.mjs [options]`）
- **单仓独立入口**：`bash scripts/customize.sh [options]`（由根仓单向分发至 `ateng-solid-server/scripts/`、`ateng-solid-admin-web/scripts/`、`ateng-solid-admin-web-vben/scripts/`、`ateng-solid-mp/scripts/`、`ateng-solid-app/scripts/`、`ateng-solid-desktop/scripts/` 与 `ateng-solid-portal-web/scripts/`）
- **无 Node 环境兜底（纯后端宿主场景）**：当检测到本机未安装 Node >= 22 时，Bash 薄壳立即中断并提示零安装容器命令：
  ```bash
  docker run --rm -v "$PWD:/work" -w /work node:22-alpine node scripts/customize/index.mjs --config customize.json
  ```

支持三种等价输入模式：
1. **声明式清单模式（推荐 AI Agent 使用）**：`--config <path/to/customize.json>`，配套 `--init-config [output]` 导出含完整注释与默认值的样例清单；
2. **非交互 CLI 参数模式**：直接传入 `--slug`、`--package`、`--brand`、`--title`、`--topology` 等参数，配合 `--dry-run --json` 预演；
3. **人类交互向导模式**：`--interactive`（使用 `node:readline/promises` 逐项确认；未传此标志时**严禁阻塞等待 stdin**）。

### 2.2 核心 5 参数与完整 JSON Manifest Schema

核心仅需确认 **5 项基础参数**，其余 15+ 工程标识自动派生并支持任意单项显式覆写：

| 参数键名 | 层级 | 必填性 | 校验约束与默认值 | 示例 |
| :--- | :--- | :---: | :--- | :--- |
| `projectSlug` | 项目身份 | 核心必填 | 小写 `kebab-case`：`^[a-z][a-z0-9-]{1,30}[a-z0-9]$`，禁含 `ateng-solid` | `"acme-erp"` |
| `javaPackage` | 项目身份 | 核心（`full`+含后端必填） | 合法 Java 包名（2~5 段小写字母数字，不含 Java 保留字），禁 `io.github.atengk.boot`/`cloud` | `"com.acme.erp"` |
| `brandShortName` | 实例品牌 | 核心必填 | 1~32 字符非空显示短名（用于侧栏组合标与登录面板） | `"Acme ERP"` |
| `appTitle` | 实例品牌 | 核心必填 | 1~64 字符非空应用全称（用于浏览器标题与环境变量） | `"星辰 ERP 管理后台"` |
| `topology` | 工程拓扑 | 核心（默认 `polyrepo`） | 枚举：`polyrepo` / `monorepo` / `single` | `"polyrepo"` |
| `serverMode` | 架构形态 | 裁剪维度（非交互缺省 `both`） | 枚举：`monolith` / `cloud` / `both` / `none`（交互推荐 `monolith`） | `"monolith"` |
| `adminWebVariant` | 架构形态 | 裁剪维度（非交互缺省 `both`） | 枚举：`admin-web` / `admin-web-vben` / `both` / `none`（交互推荐 `admin-web`） | `"admin-web"` |
| `mpVariant` | 架构形态 | 裁剪维度（交互/`--init-config` 推荐 `none`） | 枚举：`mp` / `none`；显式 `'mp'` 且含后端时强校 `member` 扩展 | `"none"` |
| `appVariant` | 架构形态 | 裁剪维度（交互/`--init-config` 推荐 `none`） | 枚举：`app` / `none`；显式 `'app'` 且含后端时强校 `member` 扩展 | `"none"` |
| `desktopVariant` | 架构形态 | 裁剪维度（交互/`--init-config` 推荐 `none`） | 枚举：`desktop` / `none`；独立于 `member`/`mall`，旧清单 `<= 1.4` 自动收敛 `'none'` | `"none"` |
| `portalWebVariant` | 架构形态 | 裁剪维度（交互/`--init-config` 推荐 `none`） | 枚举：`portal` / `none`；显式 `'portal'` 且含后端时强校 `portal` 扩展，旧清单 `<= 1.5` 或排除 `portal` 时双重隐式收敛 `'none'` | `"none"` |
| `extensions` | 扩展裁剪 | 可选（非交互默认 `'all'`；交互/`--init-config` 推荐 `'none'`） | `'all'` / `'none'` / 逗号分隔短 ID / `string[]`（全量 **23 项**） | `"none"` |

完整 Manifest JSON Schema 附加可选覆写字段（`schemaVersion` 现为 `"1.6"`，向下兼容 `"1.0"` ~ `"1.5"`）：

```json
{
  "schemaVersion": "1.6",
  "mode": "full",
  "topology": "polyrepo",
  "serverMode": "monolith",
  "adminWebVariant": "admin-web",
  "mpVariant": "none",
  "appVariant": "none",
  "desktopVariant": "none",
  "portalWebVariant": "none",
  "extensions": "none",
  "projectSlug": "acme-erp",
  "javaPackage": "com.acme.erp",
  "brandShortName": "Acme ERP",
  "appTitle": "星辰 ERP 管理后台",
  "overrides": {
    "groupId": "com.acme",
    "artifactPrefix": "acme-erp",
    "modulePrefix": "acme-erp",
    "adminWebRepoName": "",
    "adminWebVbenRepoName": "",
    "mpRepoName": "",
    "mpAppTitle": "",
    "mpAppId": "",
    "appRepoName": "",
    "appDartPackage": "",
    "appDisplayName": "",
    "appId": "",
    "appAndroidId": "",
    "appIosBundleId": "",
    "appUrlScheme": "",
    "desktopRepoName": "",
    "desktopProductName": "",
    "desktopIdentifier": "",
    "desktopRustLib": "",
    "desktopUrlScheme": "",
    "desktopUpdaterPubkey": "",
    "portalWebRepoName": "",
    "portalSiteTitle": "",
    "portalPublicOrigin": "",
    "classPrefix": "AcmeErp",
    "configPrefix": "acme.erp",
    "envPrefix": "ACME_ERP",
    "redisKeyPrefix": "acme_erp:",
    "dbName": "acme_erp",
    "storagePrefix": "acme-erp",
    "gitBaseUrl": "https://github.com/acme-org",
    "authorName": "Acme Team",
    "primaryColor": "#0f766e",
    "slogan": "精密业务底座 · 高效协同治理",
    "subSlogan": "面向企业级业务的统一认证、权限控制与运营管理平台。",
    "footerText": "星辰科技 · 企业运营平台",
    "logoPath": "",
    "faviconPath": "",
    "initPassword": "ChangeMe@2026",
    "superAdminUsername": "superadmin",
    "defaultTenantName": "平台默认租户",
    "rootDeptName": "平台总部"
  },
  "options": {
    "resetGit": false,
    "replaceAuthor": false,
    "keepUpstreamDocs": false,
    "keepCustomizer": false,
    "keepE2e": false,
    "allowPrerelease": false,
    "verify": false,
    "force": false
  }
}
```

> **`mpAppId` 零凭据规则**：`overrides.mpAppId`（CLI `--mp-appid`）非空时强制校验 `^wx[0-9a-f]{16}$`，**严格仅写入 `.gitignore` 忽略的 `ateng-solid-mp/.env.local`**（`VITE_WX_APPID=<mpAppId>`），严禁写入任何受 Git 跟踪的文件或报告回显。
>
> **原生 App 三域应用 ID 交集派生与无后端强校规则**：
> - `appDartPackage` 强制 `^[a-z][a-z0-9_]{1,63}$` 并拦截 Dart 保留关键字及上游标识；
> - `appId` 统一双端包名仅允许 2~5 段纯小写字母数字交集（严禁 `-` / `_` / Java 与 Kotlin 关键字 / `com.example.*` / `io.github.atengk.*`）；存在 `javaPackage` 时自动移除各段 `_`，末段非 `app` 且段数 `< 5` 时追加 `.app`；
> - `appAndroidId` 独立覆写允许 `_`、**严禁 `-`**；`appIosBundleId` 独立覆写允许 `-`、**严禁 `_`**（防 App Store 拒收）；
> - `full` 模式保留 `app` 且无 `javaPackage`（`serverMode === 'none'` 或 `single-app`）时，**强校验必填 `--app-id`（或同时显式提供 `--app-android-id` 与 `--app-ios-bundle-id`）**，严禁默放 `com.example.*` 流入商店构建；
> - `appUrlScheme` 校验 `^[a-z][a-z0-9]{2,31}$` 且 `full` 模式禁含 `atengsolid`；`appStoragePrefix` 在 `full` 模式派生为 `${slugToSnake(storagePrefix)}_app`。
>
> **跨平台桌面端四域标识校验与无静态更新源边界**：
> - `desktopIdentifier` 强制 2~5 段反向域名（严禁 `_`、`com.tauri.*`、`com.example.*`、`io.github.atengk.*`）；存在 `javaPackage` 时自动派生 `.desktop`，`full` 模式无 `javaPackage`（`serverMode === 'none'` 或 `single-desktop`）时**必填 `--desktop-id`**；
> - `desktopRustLib` 强制严格 `snake_case` 且拦截 Rust 保留关键字与上游标识（默认 `${slugSnake}_desktop_lib`，crate 名 `${slug}_desktop`）；
> - `desktopUrlScheme` 允许单个连字符 `-`，硬拦截 23 项高危保留 Scheme（`http`/`https`/`file`/`javascript`/`tauri` 等），`full` 模式禁含 `solid-desktop`；
> - `desktopUpdaterPubkey` 仅接受合法 Minisign Base64 公钥（硬拦截私钥头）；更新源 URL 在运行期按工作区配置，不设静态 `desktopUpdaterEndpoint`。

### 2.3 全栈工程标识确定性派生规则

以 `projectSlug = "acme-erp"`、`javaPackage = "com.acme.erp"` 为例：

| 派生标识 | 派生公式 | `acme-erp` 示例输出 | 说明 |
| :--- | :--- | :--- | :--- |
| `groupId` | 取 `javaPackage` 前 2 段（不足 2 段取全量） | `com.acme` | Maven `<groupId>` |
| `artifactPrefix` | `projectSlug` | `acme-erp` | 服务/前端工程目录与 `artifactId` 前缀 |
| `serverRepoName` | `${artifactPrefix}-server` | `acme-erp-server` | 后端仓库与根 POM `artifactId` |
| `adminWebRepoName` | `overrides.adminWebRepoName \|\| ${artifactPrefix}-admin-web` | `acme-erp-admin-web` | 自研前端仓库与 `package.json` `name` |
| `adminWebVbenRepoName` | 单选 VBen 时收敛为 `${adminWebRepoName}`；双选时 `${artifactPrefix}-admin-web-vben` | `acme-erp-admin-web`（单选）/ `acme-erp-admin-web-vben`（双选） | VBen 生态版仓库与 `package.json` `name` |
| `mpRepoName` | `overrides.mpRepoName \|\| ${artifactPrefix}-mp` | `acme-erp-mp` | 移动端小程序仓库目录与 `package.json` `name` |
| `mpAppTitle` | `overrides.mpAppTitle`；未传且保留 `mall` 时为 `${brandShortName} 商城`，单裁 `mall` 时为 `${brandShortName}` | `Acme ERP 商城` / `Acme ERP` | 小程序/H5 应用显示标题 |
| `mpStoragePrefix` | `${storagePrefix}-mp` | `acme-erp-mp` | 小程序 `src/config/brand.ts` 本地存储前缀 |
| `appRepoName` / `appDartPackage` | `${artifactPrefix}-app` / `${slugSnake}_app` | `acme-erp-app` / `acme_erp_app` | 原生 App 仓库目录与 `pubspec.yaml` Dart 包名 |
| `appDisplayName` | `overrides.appDisplayName`；保留 `mall` 为 `${brandShortName} 商城`，单裁 `mall` 为 `${brandShortName}` | `Acme ERP 商城` / `Acme ERP` | 原生 App 桌面展示名称与双语 `appTitle` |
| `appId` / `appAndroidId` / `appIosBundleId` | `javaPackage` 去 `_` 交集派生（末段非 `app` 且 `< 5` 段追 `.app`）；支持双端独立覆写 | `com.acme.erp.app` | Android `namespace`/`applicationId` 与 iOS 6 处 `PRODUCT_BUNDLE_IDENTIFIER` |
| `appUrlScheme` / `appStoragePrefix` | `projectSlug` 去 `-` / `${slugToSnake(storagePrefix)}_app` | `acmeerp` / `acme_erp_app` | 原生深链 URL Scheme 与本地持久化前缀 |
| `desktopRepoName` / `desktopProductName` | `${artifactPrefix}-desktop` / `${brandShortName} Desktop` | `acme-erp-desktop` / `Acme ERP Desktop` | 桌面端目录/仓库名与 Tauri `productName` / 窗口标题 |
| `desktopIdentifier` / `desktopRustLib` | `javaPackage` 去 `_` 追 `.desktop` / `${slugSnake}_desktop_lib` | `com.acme.erp.desktop` / `acme_erp_desktop_lib` | Tauri `identifier` 与 Rust `lib.name`（crate 名 `${slug}_desktop`） |
| `desktopUrlScheme` / `desktopStoragePrefix` | `${projectSlug}-desktop` / `${storagePrefix}-desktop` | `acme-erp-desktop` / `acme-erp-desktop` | 桌面深链/SSO Scheme 与桌面端持久化前缀（`solid://*` 进程内事件刻意不变） |
| `portalWebRepoName` / `portalSiteTitle` | `${artifactPrefix}-portal-web` / `${brandShortName} 官网` | `acme-erp-portal-web` / `Acme ERP 官网` | 门户端目录/仓库名与静态兜底站点标题 |
| `portalPublicOrigin` / `portalStoragePrefix` | `overrides.portalPublicOrigin \|\| ""` / `${storagePrefix}-portal` | `""`（默认留空）/ `acme-erp-portal` | 可选静态公网基址（`full` 未传留空守住零反射 SEO）与门户存储键前缀（`--solid-portal-*` 刻意不变） |
| `vbenAppDir` / `vbenAppPkgName` | `apps/web-admin` / `@${projectSlug}/web-admin` | `apps/web-admin` / `@acme-erp/web-admin` | VBen 内部唯一应用目录与包名（同步改 `pnpm-lock.yaml`） |
| `vbenNamespace` | `both` 时 `${storagePrefix}-vben`；单选时 `${storagePrefix}` | `acme-erp` / `acme-erp-vben` | VBen `VITE_APP_NAMESPACE` 与存储键前缀 |
| `moduleNames` | `${artifactPrefix}-{common,system-api,security,system,auth,bootstrap,core-tests,cloud,cloud-gateway,cloud-auth,cloud-system}` | `acme-erp-*` | 全量后端 Maven 子模块（`core-tests` 仅纯 Cloud 裁剪启用） |
| `classPrefix` | `projectSlug` 按 `-` 转 `PascalCase` | `AcmeErp` | 替换业务类前缀 `Solid*`（如 `AcmeErpApplication`） |
| `configPrefix` | `projectSlug` 按 `-` 转 `.` 小写 | `acme.erp` | 替换 `@ConfigurationProperties(prefix = "ateng.solid.*")` |
| `envPrefix` | `projectSlug` 按 `-` 转 `_` 全大写 | `ACME_ERP` | 替换全部 `SOLID_*` 环境变量前缀 |
| `redisKeyPrefix` | `${slugSnake}:` | `acme_erp:` | 替换 `ateng.boot.redis.key-prefix` 默认 `solid:` |
| `dbName` | `slugSnake`（`projectSlug` `-` 转 `_`） | `acme_erp` | MySQL 库名与测试 H2 库名 `${dbName}_test` |
| `storagePrefix` | `projectSlug` | `acme-erp` | 替换前端 `localStorage` / `sessionStorage` 键前缀 `solid-` |
| `hikariPoolName` | `${artifactPrefix}-hikari` | `acme-erp-hikari` | 替换 `spring.datasource.hikari.pool-name` |
| `gitOrg` | 从 `gitBaseUrl` 末段提取（未传置空） | `acme-org` | 用于 `.cliff.toml`、`CODEOWNERS`、Issue/PR 模板与 `workspace.sh` |
| `testSecretPrefix` | `${artifactPrefix}-test` | `acme-erp-test` | 替换 `application-test.yml` 固定测试桩密钥前缀 |
| `primaryColor` | 合法 6 位 Hex `#RRGGBB`（默认保留 `#1d4ed8`） | `#0f766e` | 注入 `tokens.css` 与自动生成 `favicon.svg` |

**校验防呆**：
- `javaPackage` 每一段必须匹配 `^[a-z][a-z0-9_]*$` 且不得命中 Java 关键字（`class`、`public`、`static`、`default` 等）；
- `javaPackage` 不得等于或位于 `io.github.atengk.boot` / `io.github.atengk.cloud` 命名空间下；
- `initPassword` 若显式传入，必须满足项目口令复杂度基线（8~20 位，至少包含大小写字母、数字、特殊字符中的 3 类）；未传入时取中性占位 `ChangeMe@2026`（同样满足复杂度，保证测试与引导创建通过）。

---

## 3. Track 1：实例品牌单一真源重构规格

Track 1 先于脱壳引擎对现行仓库做架构收口，使“改一处配置即可全端换标”成为框架内生能力。

### 3.1 前端单一品牌真源（`ateng-solid-admin-web`）

1. **新建集中配置文件 `src/config/brand.ts`**：
   ```ts
   export type BrandMarkMode = 'default' | 'monogram' | 'custom';

   export interface BrandConfig {
     shortName: string;
     appTitle: string;
     metaDescription: string;
     slogan: string;
     subSlogan: string;
     footerBrandText: string;
     version: string;
     markMode: BrandMarkMode;
     customLogoUrl?: string;
     showLoginWatermark: boolean;
     storagePrefix: string;
   }
   ```
   - `brandStorageKey(suffix)` 辅助函数统一派生全部浏览器持久化键，彻底消除各模块硬编码 `solid-*`：
     - `${storagePrefix}-theme-mode`（替换 [app.ts](../../ateng-solid-admin-web/src/stores/app.ts) 中 `'solid-theme-mode'` 与 [index.html](../../ateng-solid-admin-web/index.html) 防闪烁脚本）
     - `${storagePrefix}-sidebar-collapsed`（替换 `'solid-sidebar-collapsed'`）
     - `${storagePrefix}-show-tabs`（替换 `'solid-show-tabs'`）
     - `${storagePrefix}-tenant-enabled`（替换 [auth.ts](../../ateng-solid-admin-web/src/stores/auth.ts) 中 `'solid-tenant-enabled'`）
     - `${storagePrefix}-sidebar-collapsed-groups`（替换 [AdminSidebar.vue](../../ateng-solid-admin-web/src/layouts/AdminSidebar.vue) 中 `'solid-sidebar-collapsed-groups'`）
     - `${storagePrefix}-pwd-reminder-dismissed:`（替换 [auth.ts](../../ateng-solid-admin-web/src/stores/auth.ts) 中 `'solid-pwd-reminder-dismissed:'`）
     - `${storagePrefix}-tenant-id`（替换 [http.ts](../../ateng-solid-admin-web/src/utils/http.ts) 中 `'solid-tenant-id'`）
     - `${storagePrefix}-login-remember`（替换 [useLoginAuth.ts](../../ateng-solid-admin-web/src/views/login/useLoginAuth.ts) 中 `'solid-login-remember'`）
   - 严禁替换 [AdminLayout.vue](../../ateng-solid-admin-web/src/layouts/AdminLayout.vue) 中消费底座 `@atengk/element-plus` 的 `ATENG_PRO_LAYOUT_KEY`。

2. **Vite HTML 构建注入（[vite.config.ts](../../ateng-solid-admin-web/vite.config.ts) + [index.html](../../ateng-solid-admin-web/index.html)）**：
   - 在 `vite.config.ts` 中增加轻量 `transformIndexHtml` 插件，读取品牌配置真源（优先 `VITE_APP_TITLE` 环境变量，回退 `BRAND_CONFIG.appTitle`），在开发与打包阶段将 `<title>`、`<meta name="description">` 及防闪烁内联脚本的 `THEME_MODE_STORAGE_KEY` 动态同步注入 `index.html`，确保零重复维护。

3. **品牌视觉组件与无图降级**：
   - **[BrandLogo.vue](../../ateng-solid-admin-web/src/components/BrandLogo.vue)**：默认 `wordmark` 读取 `BRAND_CONFIG.shortName`；支持三种渲染态：`default`（现行三阶精密基座 SVG）、`monogram`（自动取 `shortName` 首字母渲染几何圆角徽标）、`custom`（渲染 `BRAND_CONFIG.customLogoUrl` 指定图片/SVG，内置 `alt` 与尺寸对齐）。
   - **[LoginBrandPanel.vue](../../ateng-solid-admin-web/src/views/login/components/LoginBrandPanel.vue)**：标语与副标语读取 `BRAND_CONFIG.slogan` 与 `BRAND_CONFIG.subSlogan`；当 `BRAND_CONFIG.showLoginWatermark` 为 `false` 时隐藏原厂“三阶精密基座”大图线稿水印，保留建筑制图细网格背景。
   - **[AdminSidebar.vue](../../ateng-solid-admin-web/src/layouts/AdminSidebar.vue)** 与 **[views/login/index.vue](../../ateng-solid-admin-web/src/views/login/index.vue)**：页脚品牌文案、默认应用标题回退与版本号全部改由 `BRAND_CONFIG` 供给。
   - **[public/favicon.svg](../../ateng-solid-admin-web/public/favicon.svg)**：当用户未传 `--favicon` 时，引擎按目标主色与 `brandShortName` 首字母（大写英文字母或单汉字居中 SVG）重绘生成纯净 `favicon.svg` 覆盖原厂三阶图形。
   - **[tokens.css](../../ateng-solid-admin-web/src/styles/tokens.css)**：保持 `--solid-*` 变量名不动，在文件顶部划分明确的“品牌主色配置区块”；传入 `--primaryColor` 时同步更新 Light 主色（及对应 Hover/Soft/Border/`--el-color-primary-light-*` 派生色阶）与 Dark 适配主色，确保对比度与视觉一致。

### 3.2 前端存量单测去硬编码同步清单

| 测试文件 | 当前硬编码内容 | Track 1 改造要求 |
| :--- | :--- | :--- |
| [AdminLayout.spec.ts](../../ateng-solid-admin-web/tests/components/AdminLayout.spec.ts) | 硬编码断言 `'ateng-solid'` | 改用 `BRAND_CONFIG.shortName` |
| [LoginView.spec.ts](../../ateng-solid-admin-web/tests/components/LoginView.spec.ts) | 硬编码断言 `'ateng-solid'` 与 `'solid-tenant-enabled'` | 改用 `BRAND_CONFIG.shortName` 与导出存储键常量 |
| [ShellControls.spec.ts](../../ateng-solid-admin-web/tests/components/ShellControls.spec.ts) | 硬编码断言默认 `BrandLogo` 文案 `'ateng-solid'` | 改用 `BRAND_CONFIG.shortName` |
| [auth.spec.ts](../../ateng-solid-admin-web/tests/stores/auth.spec.ts) | 硬编码 `'solid-sidebar-collapsed'`、`'solid-theme-mode'`、`'solid-show-tabs'`、`'solid-tenant-enabled'` | 改用 `app.ts` / `auth.ts` 导出的存储键常量 |

### 3.3 后端种子与测试去硬编码（`ateng-solid-server`）

1. **Flyway 种子脚本（[mysql/V1.0.1__system_init_seed.sql](../../ateng-solid-server/ateng-solid-system/src/main/resources/db/migration/system/mysql/V1.0.1__system_init_seed.sql) / [postgresql/V1.0.1__system_init_seed.sql](../../ateng-solid-server/ateng-solid-system/src/main/resources/db/migration/system/postgresql/V1.0.1__system_init_seed.sql)）**：
   - 将 `sys_config`（`id = 20001`，`sys.user.initPassword`）的默认值由原厂 `'Ateng@2026'` 在脱壳时替换为用户指定的 `initPassword`（未指定时自动替换为中性占位 `'ChangeMe@2026'`），并在执行摘要中输出安全警告提醒上线前修改；
   - 默认租户名称 `'平台默认租户'`、顶级部门名称 `'平台总部'` 与超管账号 `superadmin` 支持经配置覆写（不传则保持原中性中文）。
2. **后端集成测试与 ArchUnit 解耦**：
   - [ConfigurationBaselineIntegrationTest.java](../../ateng-solid-server/ateng-solid-bootstrap/src/test/java/io/github/atengk/solid/ConfigurationBaselineIntegrationTest.java)、[FlywaySchemaAndSeedIntegrationTest.java](../../ateng-solid-server/ateng-solid-bootstrap/src/test/java/io/github/atengk/solid/FlywaySchemaAndSeedIntegrationTest.java) 以及 `ContactFieldEncryptPersistenceTest`、`SecurityHardeningMockMvcTest`、`SuperAdminBootstrapperIntegrationTest` 等文件中硬编码的 `Ateng@2026`、`Ateng@Test2026`、`ateng-solid-test-*` 均随脱壳引擎同步替换（测试占位口令改为中性可派生桩如 `${classPrefix}@Test2026` 或统一常量），确保脱壳后 `mvn clean test` 零失败。
   - [ArchitectureGuardTest.java](../../ateng-solid-server/ateng-solid-bootstrap/src/test/java/io/github/atengk/solid/ArchitectureGuardTest.java) 中的包扫描路径（`io.github.atengk.solid..`）与 Bootstrap 模块路径判断（`/ateng-solid-bootstrap/`）在 `full` 模式下同步改写为目标包名与 `/${artifactPrefix}-bootstrap/`。

### 3.4 小程序单一品牌真源（`ateng-solid-mp`）

1. **品牌单源配置（`src/config/brand.ts`）**：收口 `shortName`、`appTitle`、`primary` / `primaryHover` / `primarySoft`、`storagePrefix`、`markMode: 'default' | 'monogram' | 'custom'`、`customLogoUrl` 与 `resolveBrandMonogram(shortName)`（取首字符，英文字母转大写，空值兜底 `'A'`）；
2. **无图视觉降级（`src/components/SolidBrandMark.vue`）**：默认消费 `BRAND_CONFIG`，按 `markMode` 分支渲染三阶精密基座（`default`）、主色圆角首字母几何徽标（`monogram`）或自定义图片（`custom`）；分散在业务页中的 7 处品牌主色硬编码已收口至 `var(--solid-mp-primary)` 或 `BRAND_CONFIG.primary`；
3. **动态单测与单测职责拆分**：`__tests__/brand.spec.ts` 基于 `BRAND_CONFIG` 动态断言色阶、`WOT_THEME_VARS` 与 `brandStorageKey`，原混合单测拆分为行业中立 `tabbar.spec.ts`（单裁商城后保留）与商城专属 `cart.spec.ts`（随商城裁剪移除）。

### 3.5 原生 App 单一品牌真源（`ateng-solid-app`）

1. **品牌单源配置（`lib/core/config/brand_config.dart`）**：集中收口 `shortName`、`appTitle`、`storagePrefix`、`urlScheme`、`defaultPackageName`、`markMode: BrandMarkMode.{defaultMark,monogram,custom}`、`customLogoAsset`、`primaryColorLight` / `primaryColorDark` 与工信部双备案槽位（`legalEntityName`、`supportEmail`、`icpRecordNo`、`appFilingNo` 保持安全占位）；
2. **主题动态派生与单源 Logo 槽位**：`SolidTheme` 动态派生 `primaryHover` / `primarySoft`，`app.dart` 直接消费 `BrandConfig.current.appTitle`；传 `--logo` 拷贝至 `assets/brand/logo.<ext>` 并切 `custom`，未传切 `monogram`（零图片缩放与生成器依赖）；
3. **动态化单测与裁剪脚本**：`scripts/check-mall-prune.sh` 动态解析 `pubspec.yaml` 包名；全部离线单测消除原厂品牌/包名/Scheme 硬编码假阳性断言。

### 3.6 桌面端单一品牌真源（`ateng-solid-desktop`）

1. **品牌单源配置（`src/config/brand.ts`）**：集中收口 `shortName`、`productName`、`identifier`、`urlScheme`、`storagePrefix`、`markMode: 'default' | 'monogram' | 'custom'`、`customLogoUrl` 与 `primaryColor`，供窗口标题、登录/切换工作区区、托盘与持久化命名空间消费；
2. **无图降级与主色令牌**：传 `--logo` 拷贝至 `public/brand-logo.<ext>` 并切 `custom`（提示按需运行 `pnpm tauri icon` 生成多分辨率原生图标），未传自动降级为首字母几何徽标（`monogram`）；`src/styles/tokens.css` 保持 `--solid-desktop-*` CSS 变量名不变，同步更新主色色阶；
3. **裁剪自检与单测去硬编码**：`scripts/check-ext-prune.mjs` 动态感知脱壳后的产品/包名与围栏定义；Rust 端保持 16 个 `solid://*` 进程内事件常量稳定，仅按标识派生改写 crate/lib、应用 ID 与外链 Scheme。

---

## 4. Track 2：全栈脱壳引擎、适配器与精确替换/保护矩阵

### 4.1 引擎目录结构与单向同步分发

定制引擎唯一真源维护于根仓 `scripts/customize/`，按端插件化扩展：

```text
scripts/
├── workspace.sh                       # customize / sync-tools / check-tools（含六子仓同步）
├── customize.sh                       # 根仓 Bash 薄壳入口（Node 版本检测 + 容器兜底）
└── customize/
    ├── index.mjs                      # CLI 解析、形态/扩展裁剪校验、7 上下文探测（含 single-desktop）与主调度
    ├── schema.mjs                     # Manifest Schema（v1.0 ~ v1.5 兼容）与 --init-config 样例
    ├── derive.mjs                     # 全栈标识（含 Cloud/Security/VBen/MP/App/Desktop 标识）确定性派生
    ├── extensions-manifest.mjs        # 22 项官方扩展（含 7 项桌面扩展资产）+ 4 项 SHARED_FOUNDATION_ASSETS
    ├── guards.mjs                     # 预排除待裁扩展/共享资产的底座快照 & MP/APP/DESKTOP_ANCHORS 残留守卫
    ├── fs-ops.mjs                     # 原子文件读写、包迁移、基础镜像/VBen/MP/App/Desktop 哨兵保护
    ├── adapters/
    │   ├── root.mjs                   # 根仓裁剪、Polyrepo/Monorepo 拓扑收敛、compose/e2e 清理
    │   ├── server.mjs                 # 后端（含 security/cloud/deploy）脱壳及 monolith/cloud 裁剪
    │   ├── admin-web.mjs              # 自研前端 + deploy 脱壳
    │   ├── admin-web-vben.mjs         # VBen 前端 + apps/web-admin + lockfile + deploy 脱壳
    │   ├── mp.mjs                     # 小程序与 H5 脱壳、单裁 mall、无图徽标与 --mp-appid 零凭据落盘
    │   ├── app.mjs                    # 原生 App 脱壳、单裁 mall、pubspec.lock 清理、Android/iOS/BrandConfig
    │   └── desktop.mjs                # 桌面工作台脱壳、7 项扩展 5 围栏裁剪、双锁文件清理与 Rust/Tauri 改写
    ├── templates/
    │   ├── downstream-docs.mjs        # 形态感知的下游 AI 治理文档（含 MP/App/Desktop）与 Monorepo 聚合 CI 模板
    │   └── runtime-and-deploy.mjs     # 根仓专属：按形态瘦身的运行时脚本（含 mp/app/desktop 目标）与根 compose 模板
    └── tests/                         # 7 份 node --test 离线单测（含 REAL-EXT-1 ~ 50 真实工作区拷贝回归）
        ├── schema.test.mjs
        ├── derive.test.mjs
        ├── protection-and-yaml.test.mjs
        ├── guards.test.mjs
        ├── e2e-dryrun.test.mjs
        ├── pruning-and-vben.test.mjs
        └── extensions-pruning.test.mjs
```

**单向分发机制**：`scripts/workspace.sh sync-tools` 将单仓可独立运行的 `scripts/customize/` 精简包与 `scripts/customize.sh` 同步至全部 **6 个业务子仓**（`server`、`admin-web`、`admin-web-vben`、`mp`、`app`、`desktop`），仅包含通用内核与自身端适配器；`templates/runtime-and-deploy.mjs` 仅供根仓按需动态导入。`ateng-solid-mp`、`ateng-solid-app` 与 `ateng-solid-desktop` 均已在静态扫描与 CI 中排除 `scripts/customize/**`。

### 4.2 精确改造与形态裁剪矩阵

| 作用域 | 改造目标 | `brand` 模式 | `full` 模式 |
| :--- | :--- | :---: | :---: |
| **Root** | `scripts/solid.sh` 重命名与按保留形态瘦身（`monolith`/`cloud`/`admin-web`/`vben`/`keepE2e`） | 发生裁剪时按保留形态瘦身 | 全量改名并按保留形态瘦身 |
| **Root** | `scripts/workspace.sh`、`REPOS` 数组、`.gitignore`、`.github/workflows/ci.yml`（移除未选端及未保留 `e2e` Job） | 仅清理被删子仓与地址 | 全量更新并裁剪（Monorepo 精简为单仓初始化） |
| **Root** | `deploy/compose/` 与 `e2e/` | 按保留形态裁剪根 `deploy/compose/` | 双保留时裁剪 `deploy/compose/`，单端时整目录移除；`e2e/` 默认删除（支持 `--keep-e2e`） |
| **Root** | `.agents/skills/solid-admin-ux`、`README.md` 与原厂过程文档 | 裁掉自研版时删 `solid-admin-ux` | 裁掉自研版时删 `solid-admin-ux`；清理原厂过程文档并刷新 AI 文档 |
| **Server** | `common` / `system-api` / `security` / `system` / `auth` / `bootstrap` / `cloud` 目录与 `pom.xml`、`AutoConfiguration.imports` | 按 `serverMode` 执行裁剪；改 `<description>` 与 `coreTests` | 全量重命名目录、`groupId`、`artifactId`、Java 包、16 类 `Solid*` 前缀与 `ateng.solid` YAML 块 |
| **Server · `monolith`** | 删 `ateng-solid-cloud/`、`scripts/cloud.sh`、`deploy/nacos/`、`compose.cloud.yaml`、根 `pom.xml` `ateng-cloud-bom` | 同左 | 同左 + 裁剪 `Dockerfile` 与 `release.yml`（1 枚 JAR / 1 枚镜像） |
| **Server · `cloud`** | 删 `scripts/server.sh`、`compose.yaml`、`bootstrap/src/main` 与 `repackage`（保留 `build-info`）；将 `bootstrap` 移入 `src/test` 并重命名为 `<coreTests>` | 同左 | 同左 + `Dockerfile` 默认入口改 gateway、`release.yml` 收口为 3 枚 JAR / 3 枚镜像 |
| **Admin Web** | 自研版 `package.json`、`brand.ts`、`favicon.svg`、`tokens.css`、`deploy/` 与单仓 AI 文档 | 全量换标与主色 | 全量脱壳并重写 `storagePrefix`、`deploy/` 业务镜像与坐标 |
| **Admin Web VBen** | VBen 版 `.env*`、`preferences.ts`、透明自适应 `favicon.svg`/`logo.svg`、`apps/web-solid` ➔ `apps/web-admin`、`pnpm-lock.yaml` importer、`deploy/`、AI 文档 | 仅换标题、品牌名、主色、Logo 与测试断言 | 全量脱壳（含 `@<slug>/web-admin`、`vbenNamespace`、存储键、仓储收敛规则） |
| **MP（`ateng-solid-mp`）** | `src/config/brand.ts`、`SolidBrandMark.vue`、`main.scss`、`.env.{example,development,production}`、Favicon、`LICENSE`/`NOTICE` 保护与 `EXT:MALL` 裁剪 | 仅换品牌/标题/主色与可选 `mpAppId`（仅写 `.env.local`） | 全量脱壳 + 未选 `mall` 时剥离 **7 处段级围栏**、3 个目录、7 个文件（含 4 份商城单测）与 3 份自动生成缓存（`src/pages.json`/`src/manifest.json`/`src/types/uni-pages.d.ts`）+ 下游 AI 文档切换 |
| **App（`ateng-solid-app`）** | `pubspec.yaml`、5 处 l10n、Dart 导入、Android `build.gradle.kts`/`MainActivity.kt` 迁包/`AndroidManifest.xml`、iOS `project.pbxproj`（6 处）/`Info.plist`/`Runner.entitlements`、`BrandConfig`、`LICENSE` 与本地忽略保护 | 仅换品牌/标题/主色与单源 Logo 模式（保留 `pubspec.lock`、包名与 Scheme） | 全量脱壳 + 删除过期 `pubspec.lock` + 未选 `mall` 时剥离 **4 处 Dart + 1 处 YAML 围栏**、删除 `lib/features/mall`/`test/features/mall`/`test/live/live_mall_smoke_test.dart` + 切换下游 AI 文档 |
| **Desktop（`ateng-solid-desktop`）** | `package.json`、`src/config/brand.ts`、`index.html`、`tokens.css`、`src-tauri/{Cargo.toml,tauri.conf.json,capabilities/*,src/{main,lib}.rs}`、`scripts/check-ext-prune.mjs`、`LICENSE` 与本地忽略保护 | 仅换品牌/产品名/主色/可选公钥与单源 Logo 模式（保留双锁文件、crate/lib 与 Scheme） | 全量脱壳 + 删除过期 `Cargo.lock`（仅 npm 依赖变化时删 `pnpm-lock.yaml`）+ 对未选桌面扩展剥离 5 处围栏、删除 `ext-*`/`ext_*.rs`/`capabilities/ext-*.json`、条件移除 `all-extensions-integration.test.tsx` 与独占 npm 依赖 + 切换下游 AI 文档 |
| **声明式扩展与共享资产裁剪** | `extensions-manifest.mjs`（**22 项官方扩展** + **4 项 `SHARED_FOUNDATION_ASSETS`**） | 保留全部源码，仅调优非 `prod` 配置与 `.env.example` 开关（跳过 `skipProdFiles`） | 物理删除未选扩展后端模块/依赖/网关路由/白名单/双端/小程序/App/桌面端资产/`cspell.json` 词条/`e2e.extraPaths`；共享资产仅在 `owners` 全部未选、引用计数归零时才清除 |

### 4.3 强保护白名单与刻意不动边界

以下正则命中内容在任何替换阶段**绝对只读保护**（通过临时令牌隔离或在 AST/精准正则白名单中跳过，且在事后由守卫全量计数比对校验）：
1. **Maven 上游底座保护**：`<groupId>io\.github\.atengk</groupId>\s*<artifactId>ateng-(boot|cloud)-[a-z0-9-]+</artifactId>`、`<ateng-(boot|cloud)\.version>`；
2. **Java 上游包名与注解保护**：`io\.github\.atengk\.(boot|cloud)\b`；
3. **YAML 上游配置前缀保护**：`ateng\.boot\b`、`ateng\.cloud\b`、`ateng:\s*\n\s*(boot|cloud):`；
4. **前端上游依赖与组件保护**：`@atengk/(core|vue|element-plus)`、`vendor-ateng-ui`、`.yalc/@atengk`、`Ateng[A-Z][A-Za-z0-9]*`、`ATENG_PRO_LAYOUT_KEY`、`atengUiScopedHash`；
5. **VBen、小程序、原生 App 与桌面端上游内核生态保护**：VBen 端保护 `@vben/*`、`@vben-core/*`、`packages/`、`internal/`、`scripts/vsh/`、`NOTICE`、`cspell.json`；小程序端通过 `MP_ANCHORS` 保护 `@wot-ui/ui`、`@dcloudio/uni-app` 及 `LICENSE`/`NOTICE`；原生 App 端通过 `APP_ANCHORS`（`sdk: flutter`、`flutter_riverpod`、`go_router`、`dio`）保护核心栈、`LICENSE` 与 `Runner.entitlements` 安全占位；桌面端通过 `DESKTOP_ANCHORS`（`@tauri-apps/api`、`@base-ui/react`、`tauri =`、`tauri-build`）保护核心栈与 `LICENSE`；
6. **容器通用基础运行镜像保护**：`(?:ghcr\.io|registry\.cn-chengdu\.aliyuncs\.com)/atengk/(?:openjdk21-jre|nginx-unprivileged)` 及其后续 Tag，100% 保留以确保下游 `docker build` 开箱成功；
7. **刻意不动边界**：数据库 `sys_*` 表前缀、前端 CSS `--solid-*`/`.solid-*`、小程序 `--solid-mp-*`、桌面端 `--solid-desktop-*` 与 16 个进程内事件 `solid://*`、存量 `@author Ateng`（未传 `--replace-author` 时）及本地未跟踪隐私文件 `application-local.yml`/`application-cloud-local.yml`/`.env.local`/`dart_defines.local.json`/`key.properties`/`local.properties`/`*.iml`/`src-tauri/tauri.local.conf.json`。

> **扩展裁剪快照防误杀**：`guards.mjs` 在执行 `captureFoundationSnapshot` 采集基线前，会先排除待裁剪端、未选扩展专属目录/依赖（含桌面端 `packageDependencies` 与被条件移除的 `all-extensions-integration.test.tsx`），以及 `resolvePrunedSharedAssets` 判定引用计数归零的共享底座资产，确保正常裁剪不误报“底座引用减少”。

### 4.4 Monorepo 合并态收敛规则（`--topology monorepo`）

当目标拓扑为 `monorepo` 时，`adapters/root.mjs` 在两端各自脱壳完成后执行以下收敛动作：
1. 确保子工程目录按 `${artifactPrefix}-server/`、保留的管理端目录、`${mpRepoName}/`、`${appRepoName}/` 与 `${desktopRepoName}/`（如启用）就位；
2. 删除根 [`.gitignore`](../../.gitignore) 中对 `/ateng-solid-server/`、`/ateng-solid-admin-web/`、`/ateng-solid-mp/`、`/ateng-solid-app/`、`/ateng-solid-desktop/` 及规划端目录的忽略规则（保留 `app` 时追加 Flutter/原生忽略，保留 `desktop` 时追加 `src-tauri/target/`、`src-tauri/gen/`、`tauri.local.conf.json` 等忽略）；
3. 删除保留子仓内的 `.git/`、嵌套 `.github/`、重复 `.githooks/`（保留根统一 `.githooks/` 并强化为同时检查前后端规范）与子仓内重复的公共规约副本（保留各端独有规约如 `cloud-readiness.md`、`styling-and-ateng-ui.md`）；
4. 合并更新 `scripts/workspace.sh`：移除 `sync` / `sync-rules` / `check-rules` / `sync-tools` 多仓同步逻辑，仅保留单仓 `init`（配置根 `.githooks` + 工具链巡检）；
5. 重写根 `.github/workflows/ci.yml`：按路径变更过滤分别触发保留端校验（后端 `mvn clean test -B -T 1C -nsu`、PC 管理端四合一门禁、`keepMp=true` 时的小程序五步门禁含 `check:size`、`keepApp=true` 时 `ubuntu-latest` `app-ci` Job，以及 `keepDesktop=true` 时 `desktop_changed` 触发的 `ubuntu-latest` `desktop-ci` 8 步门禁，默认不在 Monorepo 模板中硬塞高成本 `macos-latest`）。

### 4.5 Git 历史处置与自清理机制

- **Git Remote 与历史（默认保守）**：
  - 未传 `--reset-git`（且非 `monorepo`）：若传入 `gitBaseUrl`，将根仓与各子仓的 `origin` 指向新坐标（否则移除指向 `atengk/*` 的 `origin` 并提示重新关联），**绝不销毁原有提交历史**；
  - 传入 `--reset-git` 或选择 `monorepo`：在 `--dry-run` 阶段输出 `DANGEROUS_GIT_RESET` 高危警告；实际执行时重新初始化干净 Git 仓库并生成初始提交骨架（不自动推送，遵循 Git 安全纪律）。
- **一次性工具自清理**：
  - `full` 模式在双红线自检通过后，默认删除根仓与各子仓的 `scripts/customize.sh`、`scripts/customize/` 及 `.agents/skills/project-customize/`（并清理 `workspace.sh` 中对 `customize` / `sync-tools` / `check-tools` 的引用）；传入 `--keep-customizer` 时保留；
  - `brand` 模式默认保留定制器以便后续微调品牌配置。

---

## 5. AI Agent 原生交接与双态治理规格

### 5.1 结构化 JSON 输出契约（`--json`）

无论是 `--dry-run --json` 还是实际执行 `--json`，均向 `stdout` 输出严格合法的单一 JSON 对象（日志写入 `stderr`，绝不污染 JSON 解析）：

```json
{
  "schemaVersion": "1.6",
  "dryRun": true,
  "mode": "full",
  "topology": "polyrepo",
  "stackProfile": {
    "serverMode": "monolith",
    "adminWebVariant": "admin-web",
    "mpVariant": "none",
    "appVariant": "none",
    "desktopVariant": "none",
    "portalWebVariant": "portal",
    "keepE2e": false,
    "extensionsSpec": "portal",
    "selectedExtensions": ["portal"],
    "prunedExtensions": []
  },
  "derivedIdentity": {
    "projectSlug": "acme-erp",
    "javaPackage": "com.acme.erp",
    "classPrefix": "AcmeErp",
    "envPrefix": "ACME_ERP",
    "brandShortName": "Acme ERP",
    "appTitle": "星辰 ERP 管理后台",
    "mpRepoName": "acme-erp-mp",
    "mpAppTitle": "Acme ERP",
    "appRepoName": "acme-erp-app",
    "appDartPackage": "acme_erp_app",
    "appDisplayName": "Acme ERP",
    "appId": "com.acme.erp.app",
    "appAndroidId": "com.acme.erp.app",
    "appIosBundleId": "com.acme.erp.app",
    "appUrlScheme": "acmeerp",
    "desktopRepoName": "acme-erp-desktop",
    "desktopProductName": "Acme ERP Desktop",
    "desktopIdentifier": "com.acme.erp.desktop",
    "desktopRustLib": "acme_erp_desktop_lib",
    "desktopUrlScheme": "acme-erp-desktop",
    "desktopStoragePrefix": "acme-erp-desktop",
    "portalWebRepoName": "acme-erp-portal-web",
    "portalSiteTitle": "Acme ERP 官网",
    "portalPublicOrigin": "",
    "portalStoragePrefix": "acme-erp-portal"
  },
  "plannedOps": {
    "dirRenames": [],
    "fileRenames": [],
    "fileUpdatesCount": 142,
    "fileDeletes": [],
    "gitActions": []
  },
  "warnings": [],
  "guardReport": {
    "prereleaseBlocked": false,
    "foundationIntegrityOk": true,
    "residualHits": []
  },
  "verifyReport": {
    "executed": false,
    "serverPassed": null,
    "adminWebPassed": null,
    "mpPassed": null,
    "appPassed": null,
    "desktopPassed": null,
    "desktopRustPassed": null,
    "portalWebPassed": null
  },
  "nextSteps": []
}
```

### 5.2 一次性引导 Skill 规格（`.agents/skills/project-customize/SKILL.md`）

在工作区根仓 `.agents/skills/project-customize/` 预置专为 AI Agent 设计的一次性向导 Skill（支持中英文自然语言触发，如“把这个脚手架改成我的项目”“白标定制”“换项目名和品牌”）：
1. **第一步（需求采集）**：向用户确认核心参数（`projectSlug`、`serverMode`、`adminWebVariant`、`mpVariant`、`appVariant`、`desktopVariant`（三端均默认推荐 `none`）、`extensions`（默认推荐 `none`，启用 `mp` 或 `app` 且含后端时须包含 `member`，`desktop` 独立于 `member`/`mall`）、`javaPackage`、`brandShortName`、`appTitle`、`topology`）以及改造档位（`full`/`brand`）、是否提供自定义 Logo/主色、小程序 `mpAppTitle`/`mpAppId`（仅写 `.env.local`）、原生 App 三域 ID、桌面四域标识（无 `javaPackage` 必填 `--desktop-id`）与初始密码覆写；
2. **第二步（生成清单与预演）**：将参数写入会话 Scratch 临时目录的 JSON 清单，执行 `--dry-run --json` 预演，向用户展示完整的派生标识对照表、目录变更清单及警告（如有未锁版底座依赖或 `--reset-git` 风险）；
3. **第三步（显式确认门禁）**：获得用户明确批准后再执行正式脱壳（如处在上游 `dev` 联调期且确认测试用途才询问是否允许 `--allow-prerelease`）；
4. **第四步（校验与交接摘要）**：执行双红线自检与 `--verify`（运行后端离线单测 + ArchUnit + 前端四合一 + 小程序五步 + 自适应原生 App 四步 + 双阶段桌面 8 步门禁），确认全绿；
5. **第五步（自动退场）**：`full` 模式下由引擎自动移除该一次性引导 Skill（若用户保留了定制器则不删除），并向用户总结新项目的 AI 治理入口与安全提醒（如修改 `ChangeMe@2026`、刷新桌面原生图标与 Updater 公钥）。

### 5.3 全仓 AI 治理文档“上游维护态 ➔ 下游二开态”逐文件处置表

| 文件路径 | 上游维护态（原样） | 下游二开态（`full` 脱壳后处置） |
| :--- | :--- | :--- |
| [AGENTS.md](../../AGENTS.md)、[ateng-solid-server/AGENTS.md](../../ateng-solid-server/AGENTS.md)、[ateng-solid-admin-web/AGENTS.md](../../ateng-solid-admin-web/AGENTS.md)、[ateng-solid-mp/AGENTS.md](../../ateng-solid-mp/AGENTS.md)、[ateng-solid-app/AGENTS.md](../../ateng-solid-app/AGENTS.md)、[ateng-solid-desktop/AGENTS.md](../../ateng-solid-desktop/AGENTS.md)、[ateng-solid-portal-web/AGENTS.md](../../ateng-solid-portal-web/AGENTS.md) | 强约束底座零补丁、去外部底座建单、`-SNAPSHOT`/`yalc` 门禁 | **重写为二开业务规范**：保留架构红线（5 模块隔离、ArchUnit、构造器注入、雪花 `string`、Tailwind 无 Preflight、前端四合一/小程序五步/原生 App 四步/桌面 8 步/门户四合一门禁、零明文凭据），**彻底摘除**跨仓底座修改与 `-SNAPSHOT`/`yalc` 规则；明确业务扩展走 `biz-*` 模块 / 前端 `src/modules/*` 与 `biz_*` 表；同步写入开发者作者规范 |
| [docs/agents/foundation-first-gate.md](../agents/foundation-first-gate.md) | 底座提 Issue、`dev` 本地 `yalc`/`-SNAPSHOT` 联调 SOP | **在 `full` 模式中摘除/替换为二开扩展指南**（`docs/agents/extension-guide.md` 或重写内容）：指导二开 Agent 优先消费 `ateng-boot` / `@atengk/*` 既有能力，禁止侵入核心表与框架内核 |
| [docs/agents/issue-tracker.md](../agents/issue-tracker.md) | 硬编码 `-R atengk/ateng-solid` 与 `ateng-boot`/`ateng-ui` | **重写工单指南**：若提供 `gitBaseUrl` 则指向用户自有仓库；未提供则改用通用占位符或本地任务管理说明，**100% 清除 `atengk/ateng-solid`** |
| [docs/agents/contracts.md](../agents/contracts.md)、[coding-standards.md](../agents/coding-standards.md)、[documentation-specification.md](../agents/documentation-specification.md)、[domain.md](../agents/domain.md)、[triage-labels.md](../agents/triage-labels.md) | 跨端通信契约与规范（含大量 `ateng-solid` 示例名） | **保留核心工程规则并刷新示例标识**（替换模块名、包名、示例路径与仓库坐标）；`domain.md` 在 Monorepo 下去掉 Polyrepo 多仓同步说明 |
| [cloud-readiness.md](../../ateng-solid-server/docs/agents/cloud-readiness.md)、[styling-and-ateng-ui.md](../../ateng-solid-admin-web/docs/agents/styling-and-ateng-ui.md) | 前后端专属架构/UI 指南 | **保留核心约束并刷新模块名、品牌令牌说明及存储前缀**（保留 `@atengk/*` 上游组件与 `ateng-cloud` 说明） |
| [llms.txt](../../llms.txt)、[CONTEXT-MAP.md](../../CONTEXT-MAP.md)、子仓 `llms.txt`/`CONTEXT-MAP.md`/`CONTEXT.md` | 指向原厂 Specs/PRD/ADR 与原厂模块名 | **刷新导航与术语边界**：移除已清理的原厂阶段性 Specs 死链，更新模块名/包名/坐标，保留并同步核心领域术语 |
| [.agents/skills/solid-admin-ux/SKILL.md](../../.agents/skills/solid-admin-ux/SKILL.md) | 绑定 `ateng-solid` 名字与原厂 `design-system.md` 路径 | **保留高价值 UI 审计 Skill 并适配目标项目**：刷新品牌短名与主色/品牌真源引用（指向 `src/config/brand.ts` 与 `tokens.css`），消除对已清理原厂 PRD 路径的强依赖 |
| 原厂过程文档（`docs/specs/*`、`docs/prototypes/*`、`docs/adr/*`） | 记录首期立项 PRD、交互原型与底座增强状态 | **`full` 模式默认清理**（保留空骨架或可选 `--keep-upstream-docs` 移入 `docs/upstream-reference/` 留档），避免大量历史规划文档干扰二开 AI 检索优先级 |

---

## 6. 安全防呆门禁与双红线自检

### 6.1 前置三道门禁（执行前 Fail-Fast）

1. **Git 工作区洁净检查**：调用 `git status --porcelain` 检查根仓及已检出子仓；若存在未提交改动则中止并列出脏文件列表（传 `--force` 可放行，并在报告中标记 `DIRTY_WORKSPACE_BYPASSED`）。
2. **上游底座未锁版探测（关键防呆）**：
   - 扫描后端 `pom.xml` 中 `<ateng-(boot|cloud)\.version>` 及子模块是否包含 `-SNAPSHOT`；
   - 扫描拟保留前端（含 `admin-web`、`admin-web-vben`、`ateng-solid-mp`、`ateng-solid-desktop` 与 `ateng-solid-portal-web`）`package.json` 是否包含 `file:.yalc/`、`file:../`、`link:` 或 `.tgz`；
   - 扫描拟保留原生 App `pubspec.yaml` 中未注释的 `path: ../` 及桌面端 `src-tauri/Cargo.toml` 中未注释的 `path = "../"` 本地联调依赖；
   - 任一命中时**默认 Fail-Fast 中止**，明确提示当前正处于上游框架联调态，建议切回 `main` 分支或正式发布 Tag 后再脱壳；仅显式传入 `--allow-prerelease` 时放行并写入报告警告。
3. **目标文件冲突与参数合法性检查**：校验 `projectSlug`、`javaPackage`、`primaryColor`、`initPassword`、`mpAppId`（`^wx[0-9a-f]{16}$`）、原生 App 三域 ID/Dart 包名/Scheme、桌面端四域标识/23 项高危 Scheme/公钥拒私钥、门户 3 项覆写与合法 `portalPublicOrigin`、`logoPath`、`faviconPath` 存在性与格式，校验显式 `--mp mp` / `--app app` 与 `member` 强依赖、显式 `--portal-web portal` 与 `portal` 强依赖、六端禁全 `none` 以及重命名目标目录碰撞。

### 6.2 事后双红线自检（改写后自动校验）

1. **上游底座引用完整性断言（Before/After Diff Count）**：改造前后分别统计拟保留端每个上游底座关键词（后端/PC 底座、小程序 `MP_ANCHORS`、原生 App `APP_ANCHORS`、桌面端 `DESKTOP_ANCHORS` 以及门户端 `PORTAL_WEB_ANCHORS = ['react', 'react-dom', 'react-router', '@react-router/node', '@react-router/express', '@base-ui/react']`）出现次数（预先剔除待裁扩展、独占 npm 依赖、围栏块与引用计数归零的共享底座），必须 **100% 相等**；任意减少立即失败回滚或报错。
2. **白名单外残留零漏网扫描**：扫描目标项目除允许保留的声明（`LICENSE` / `NOTICE` 版权声明、存量 `@author Ateng`、可选保留的 `docs/upstream-reference/`、锁文件/本地忽略/生成产物以及刻意保留前缀 `--solid-*`/`.solid-*`/`--solid-mp-*`/`--solid-desktop-*`/`--solid-portal-*`/`.solid-portal-*`/`solid://`/`sys_*`）之外的全部源码、原生工程、配置、脚本、CI 与 AI 文档，不得残存 `ateng-solid`、`ateng-solid-portal-web`、`io.github.atengk.solid`、`Ateng@2026`、`Ateng@Test2026`、`atengk/ateng-solid`、`SOLID_*`、`solid-mp`、`ateng_solid_app`、`solid[-_]app`、`atengsolid`、`ateng_solid_desktop`、`solid_desktop`、`solid-desktop`、`solid[-_]portal` 或未更新的 `SolidApplication` 等标识符；任一命中直接置自检失败并列出精确 `file:line`。

---

## 7. 分阶段实施路线图（M1~M5）与验收测试矩阵

### 7.1 里程碑拆解

| 阶段 | 核心交付范围 | 完成判据 |
| :--- | :--- | :--- |
| **M1（前端品牌单一真源）** | 重构 `ateng-solid-admin-web` 建立 `src/config/brand.ts`、Vite HTML 注入、`BrandLogo` 三态、`LoginBrandPanel` 水印开关、`tokens.css` 主色块及 4 份存量单测去硬编码 | `pnpm typecheck && pnpm lint && pnpm test && pnpm build` 全绿 |
| **M2（后端测试与种子解耦）** | 解耦后端种子口令与测试夹具硬编码，确保 `V1.0.1` 默认值与 `ConfigurationBaseline` / `Flyway` / `ArchitectureGuardTest` 可被脱壳引擎安全重写 | `mvn clean test -B -T 1C -nsu` 全绿 |
| **M3（脱壳引擎与端适配器）** | 实现 `scripts/customize/*`（`schema`、`derive`、`guards`、`fs-ops`、`root`/`server`/`admin-web` 适配器）、Bash 薄壳与 `node --test` 全套单测 | `node --test scripts/customize/tests/*.test.mjs` 全绿 |
| **M4（AI 交接与同步闭环）** | 实现 `.agents/skills/project-customize/`、下游 AI 治理模板（含 `solid-admin-ux` 适配）、`workspace.sh sync-tools/check-tools` 及 [ci.yml](../../.github/workflows/ci.yml) 检查 | `bash scripts/workspace.sh check-rules` 全绿，Skill 与模板完整 |
| **M5（临时沙箱真机端到端验收）** | 在临时隔离沙箱中对工作区副本执行 5 大端到端脱壳场景，并跑通编译、单元测试与负例防呆测试 | 见下表 7.2 全部用例 100% 通过 |

### 7.2 M5 沙箱端到端验收矩阵

| 场景编号 | 组合配置 | 关键验证断言 |
| :---: | :--- | :--- |
| **E2E-1** | `polyrepo` + `full` + `monolith + admin-web` + `--allow-prerelease` | ① 删除 `cloud/`、`nacos/`、`cloud.sh`、`compose.cloud.yaml`、`admin-web-vben/`、`e2e/`；② 双红线自检零告警零残留；③ 后端 `mvn clean test`（6 模块 + ArchUnit）全绿；④ 生成 `<slug>.sh` 通过 `bash -n` |
| **E2E-2** | `polyrepo` + `full` + `cloud + admin-web-vben` + `--allow-prerelease` | ① 删除 `admin-web/`、`solid-admin-ux`、`server.sh`、`compose.yaml`、`e2e/`；② `bootstrap` 瘦身为 `<slug>-core-tests` 且 `mvn clean test`（含 45+ 集成测试、4 套 ArchUnit 与模板契约测试）全绿；③ VBen 目录收敛为 `<slug>-admin-web`、`apps/web-admin` 且 `pnpm-lock.yaml` 对齐、透明 `favicon.svg` 无 `<rect>` |
| **E2E-3** | `monorepo` + `full` + `monolith + admin-web-vben` + 自定义主色 | ① 子目录收敛为 `<slug>-server/` 与 `<slug>-admin-web/`，无嵌套 `.git`/冗余 `docs/agents` 副本；② 根 `ci.yml` 仅含后端与 VBen 路径触发任务 |
| **E2E-4** | `polyrepo` + `brand` + 形态裁剪 | ① 保留 Java 包名与模块前缀不变，删除未选端与多余后端壳；② 品牌短名、标题、主色、种子初始密码与 DB/Redis 名称完成更新；③ 保留定制器可供再次运行 |
| **E2E-5** | `single`（独立检出 `server` 含 `--server-mode` / `admin-web` / `admin-web-vben` 单仓） | ① 仅在单仓内运行 `bash scripts/customize.sh` 即完成该端全量脱壳与壳裁剪；② 单仓各自构建与测试全绿 |
| **E2E-6** | 负例防呆与门禁拦截测试 | ① 脏工作区无 `--force` 拦截；② 含 `-SNAPSHOT` / `file:.yalc` 无 `--allow-prerelease` 拦截（且裁剪掉对应端时不被误拦截）；③ 非法包名、`none + none + none`、显式 `--mp mp` 缺 `member` 拦截；④ `--dry-run --json` 零落盘写入且列出完整拟删目录 |
| **REAL-EXT-37 ~ 40** | `v1.2` / `v1.3` 扩展与 `e2e.extraPaths` 裁剪回归 | 核验 `member`、`mall` 及全量 20 项官方扩展与 4 项 `SHARED_FOUNDATION_ASSETS`（`realtime`、`sms-mail`、`barcode-qrcode`、`document`）单裁/全裁围栏与 `e2e/` 删除清册精确匹配（含 `member` 7 项、`mall` 5 项） |
| **REAL-EXT-41** | `v1.3` 全端含 `mp`、旧 `v1.2` 兼容、`monorepo`、`brand` | 验证全端含 `mp` 脱壳、`v1.2` 旧清单未显式传 `mpVariant` 且排除 `member` 时自动收敛 `'none'` 并输出 `MP_AUTO_PRUNED_WITHOUT_MEMBER`、`monorepo` 聚合 CI 含小程序五步 Job、`brand` 换标与 `--mp-appid` 仅写 `.env.local` |
| **REAL-EXT-42** | `single-mp` 单裁商城真实副本回归 | 对 `ateng-solid-mp` 独立拷贝执行 `single-mp` + `--extensions member`（验证 7 处 `EXT:MALL` 围栏剥除、3 目录/7 文件/3 份自动生成缓存清理、零 `solid-mp` 残留、`NOTICE` 完整及双红线通过，并支持对真实裁剪副本执行 `typecheck` / `test` / `build`） |
| **REAL-EXT-43** | `v1.4` 全端含 `app`、`dry-run`、旧 `v1.3` 兼容、`monorepo`、`brand` | 核验 `--dry-run --json` 精确覆盖全部 `member`/`mall` E2E 删除清册（含新增 4 项原生 App 资产）、全端 `polyrepo` 保留 `app`（Android 迁包、iOS 6 处标识、`BrandConfig`、l10n、`pubspec.lock` 删除）、旧 `v1.3` 清单排除 `member` 自动收敛并产出 `APP_AUTO_PRUNED_WITHOUT_MEMBER`、Monorepo `app-ci` 且零 `macos-latest` 与 `brand` 模式保留原厂标识 |
| **REAL-EXT-44** | `single-app` 双端覆写、`--logo`、单裁 `mall` 与自适应 Flutter 验证 | 验证 `single-app` 含 `--logo` 拷贝与 `BrandMarkMode.custom`、双端独立 ID（Android `_` / iOS `-`）与本地忽略凭据零覆写；验证 `--extensions member` 单裁商城（移除 `tobias`/`share_plus`、4 处 Dart 围栏、过期 `pubspec.lock`、降级 `monogram`）；本机存在 Flutter 且未设 `SOLID_SKIP_FLUTTER_VERIFY=1` 时自动对真实裁剪副本执行 `flutter pub get && flutter analyze --fatal-infos && flutter test --exclude-tags live-backend` |
| **REAL-EXT-45** | 三域 ID 校验、`path: ../` 拦截与拷贝过滤自测 | 拦截 `single-app --extensions none`、缺 `--app-id`、`com.example.*`、统一 ID 含 `-`、Android 含 `-`、iOS 含 `_`、Dart/Kotlin 关键字、`atengsolid` Scheme 与工作区显式 `app` 缺 `member`；验证双端独立覆写放行、`pubspec.yaml` `path: ../` 拦截/放行与 `copyRealWorkspaceWithoutHeavyDirs` 过滤 Flutter/原生缓存和本地忽略/`*.iml` |
| **REAL-EXT-46 ~ 47** | `desktop` × `workspace` 后端/PC 五向交叉裁剪回归 | 核验 `desktop` 与 `workspace` 扩展单独/组合裁剪及全裁时后端 POM/YAML/Java/网关路由、双轨管理端目录、`cspell.json` 词条与 `e2e.extraPaths`（`desktop` 7 项、`workspace` 6 项）零残留且不误伤其余扩展 |
| **REAL-EXT-48** | `v1.5` 全端含 `desktop`、`dry-run`、旧 `v1.4` 收敛、`monorepo`、`brand` | 核验 `--dry-run --json` 精确覆盖全部桌面扩展 `e2e.extraPaths`（含 4 份增量套件）、`polyrepo` 全端保留 `desktop`（四域标识、Rust crate/lib、`tauri.conf.json`、`Cargo.lock` 删除、16 个 `solid://*` 与 `--solid-desktop-*` 保留）、显式 `v1.4` 清单自动收敛并输出 `DESKTOP_PRUNED_FOR_LEGACY_SCHEMA`、`monorepo` 聚合 CI 含 `ubuntu-latest` `desktop-ci` 零 `macos-latest`，以及 `brand` 模式双锁全保留 |
| **REAL-EXT-49** | `single-desktop` 7 项全量/纯内核 0 扩展与自适应 8 步验证 | 验证 `single-desktop` 传 `--logo` 与 `--desktop-updater-pubkey` 保留全部 7 项扩展（保留 `all-extensions-integration.test.tsx` 与 `pnpm-lock.yaml`，清 `Cargo.lock`），以及 `--extensions none` 纯内核裁剪（剥除 5 处围栏、删除 7 项模块/Rust/capabilities/集成测试/独占 npm 依赖及 `pnpm-lock.yaml`）；本机满足环境且未设 `SOLID_SKIP_RUST_VERIFY=1` 时自动对真实裁剪副本执行前端 5 步 + Rust 3 步门禁 |
| **REAL-EXT-50** | 桌面四域负例、23 高危 Scheme、`Cargo.toml` 本地路径与拷贝过滤自测 | 拦截无 `javaPackage` 缺 `--desktop-id`、含 `_`/`com.tauri.*`/`com.example.*`、Rust 关键字、23 项高危 Scheme、Updater 私钥头、`src-tauri/Cargo.toml` `path = "../"` 与六端全 `none`；验证 `copyRealWorkspaceWithoutHeavyDirs` 精准跳过 `src-tauri/gen`（不误跳业务 `src/gen`）、`tauri.local.conf.json` 与 `*.key`/`*.pem`/`*.p12`/`*.pfx` |
| **REAL-EXT-51** | 第 23 项 `portal` 扩展与第 5 项 VBen 共享资产 `vben-markdown-sanitize` 四态交叉回归 | 核验 `portal` 扩展完整声明与真实工作区 `ai` × `portal` 四态交叉裁剪（单裁 `ai` 保留 `markdown-it`/`dompurify`/`dompurify` 词条；单裁 `portal` 保留共享依赖并净除 `@atengk/editor-vue` 与 `EXT:PORTAL_CFG` 围栏；双裁归零净除全部共享依赖、catalog、词条与 7 项门户 E2E 资产） |
| **REAL-EXT-52** | 全工作区 `v1.6` 7 态门户组合矩阵 | 覆盖 `--dry-run --json`、`polyrepo` 全量含门户与 Profile 守卫、`server + portal-web (adminWebVariant=none)` 独留无 Profile Compose 与无守卫 `deploy.sh`、`v1.5` 与无版本 `--extensions none` 双重隐式收敛、`monorepo` `portal-web-ci` 与 `.gitignore`、`brand` 保留与单裁门户重写 Compose，以及 `--keep-e2e` 仅留后端门户扩展精准保留 `ext-portal.spec.ts`、删 `portal-{core,collab}.spec.ts` |
| **REAL-EXT-53** | `single-portal-web` 独立单仓真实副本与四合一实跑 | 验证正交探测为 `single-portal-web`、自定义 Logo/Favicon/标题/公网基址（含未传留空）、分环境 `.env*.local` 只读保护、`pnpm-lock.yaml` 保留、`PORTAL_WEB_ANCHORS` 与零残留双红线；未设 `SOLID_SKIP_PORTAL_VERIFY=1` 时默认对脱壳副本实跑 `pnpm typecheck && pnpm lint && pnpm test && pnpm build` 并检验 `node --check build/server-entry.mjs` |
| **REAL-EXT-54** | `v1.6` 负例校验、门户未锁版阻断、`solid-portal` 残余与拷贝过滤器自测 | 拦截六端全 `none`、既有 6 类单仓误传 `portalWebVariant=portal`、显式保留门户缺 `portal` 扩展、非法 `--portal-origin`、门户 `package.json` `file:.yalc/` 退出码 `3` 与 `--allow-prerelease` 放行；验证 `scanResiduals` 精准拦截独立 `solid-portal`/`ateng-solid-portal-web` 同时放行 `--solid-portal-*`/`.solid-portal-*`，以及拷贝过滤器精准跳过 `.react-router`/`build`/`.env*.local` |
