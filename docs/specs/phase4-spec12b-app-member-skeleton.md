# 第四阶段详细实施规格 — Spec 12B：`ateng-solid-app` 独立建仓、工程基线与纯会员合规骨架

> **文档状态**：`已完成工程交付与文档收口`（追踪规格单：[`atengk/ateng-solid#369`](https://github.com/atengk/ateng-solid/issues/369)，子工单 `#370 ~ #375` 全部闭环并交付至 `atengk/ateng-solid-app` `dev` 分支，正式解锁下游 `Spec 12C` 商城与原生支付闭环；全部离线测试文件已落盘并通过格式、严格静态分析、`EXT:MALL` 裁剪与跨仓规约校验，按快速交付流程全量 `flutter test` 留待按需运行）。
>
> **上游蓝图、ADR 与一手调研真源**：
> - [第四阶段跨平台原生 App 架构总蓝图](./phase4-app-blueprint.md)
> - [第四阶段 · Spec 12A：后端原生 App 最小增量、双端支付修复与双轨管理端同步](./phase4-spec12a-backend-and-admin-sync.md)
> - [第三阶段 · Spec 11C：移动端小程序独立建仓与小程序/H5 闭环](./phase3-spec11c-mp.md)
> - [Precision Slate & Cobalt 设计系统规范](./prd/design-system.md)
> - [`ADR-0014`（跨平台原生 App 架构与 Flutter 双原生选型）](../adr/0014-cross-platform-native-app-architecture.md) · [`ADR-0004`（底座零补丁与前端豁免边界）](../adr/0004-foundation-driven-framework-coevolution.md) · [`ADR-0009`（统一低冲突端口规范）](../adr/0009-unified-low-conflict-port-scheme.md)
> - [跨端通信协议与数据契约规范](../agents/contracts.md) · [编码规范与架构拆解准则](../agents/coding-standards.md) · [文档 1:1 保真与模块规范](../agents/documentation-specification.md) · [Issue 跟踪器与工单协作规范](../agents/issue-tracker.md) · [领域文档维护规范](../agents/domain.md)
> - [Flutter 工具链、插件生态与合规调研](./_research/phase4-app-flutter-stack-and-ecosystem.md) · [工作区脚本、E2E 分工与白标脱壳 `v1.4` 调研](./_research/phase4-app-workspace-and-customize-seams.md)

---

## 1. 问题陈述、范围收敛、领域词汇表与克制 ADR 规划

### 1.1 问题陈述与本期交付范围

随着 [`Spec 12A`](./phase4-spec12a-backend-and-admin-sync.md) 服务端多端认证、第三方身份管理、即时自助注销与三态版本发布契约冻结，原生移动消费端需要建立独立的 Flutter（Android + iOS 双原生一等公民）工程仓，并一次性交付开箱可过审的纯会员合规骨架与稳定的扩展插槽。

本期（`Spec 12B`）交付范围锁定为以下五项：

1. **独立建仓与治理基线**：创建公开 GitHub 仓库 `atengk/ateng-solid-app`（`main` 只读发布 + `dev` 日常开发），完成开源治理文件、`.githooks` 依赖/机密双守卫与双速 GitHub Actions CI（精确锁版 Flutter `3.47.5`）。
2. **根工作区最小前置挂接**：将 `ateng-solid-app` 注册进根仓 [`scripts/workspace.sh`](../../scripts/workspace.sh) 的 `REPOS` 数组（保持 `get_repo_adapter_file()` 留空直至 `Spec 12D`，确保 `sync-rules` / `check-rules` 立即覆盖新仓）；在 [`docs/agents/issue-tracker.md`](../agents/issue-tracker.md) 增补 `[app]` 实现工单归属前缀。
3. **零 `build_runner` 工程基线与双端最小合规原生壳**：落地 Flutter `>=3.47.0` / Dart `^3.13.0`、四层无环 DAG、`Dio` 单飞拦截链、双端自愈安全存储、Cobalt Light/Dark 三态主题、`gen-l10n` 三态双语（`zh`/`en`）以及满足双应用商店隐私检查的 Android / iOS 原生最小权限与 `PrivacyInfo.xcprivacy` 清单。
4. **纯会员合规骨架（12 路由页 + 3 全局覆层）与 18 项契约 1:1 对接**：完整闭环隐私冷启动门禁、四级全局覆层（含 `30 秒` 宽限期与外跳挂起防误锁生物识别锁）、三态商店合规版本更新引导、原生扫一扫与 Deep Link / Universal Link 统一解析、短信/微信 App/Sign in with Apple/服务端受控 Mock 四态登录、第三方身份管理、即时自助注销（含 `127027` 重认证直返闭环）及双备案公示。
5. **零重构 `EXT:MALL` 扩展槽位与确定性离线测试**：本期不建任何“商城敬请期待”假占位页，直接落地 `lib/core/hooks/` 会话与购物车清理钩子、`GoRouter` 静态分支壳及 `// === EXT:MALL:START/END ===` 注入锚点、`SolidBottomNavBar` 4/2 Tab 动态映射引擎；运行态干净收敛为 **2 Tab 纯会员门户**，同时在离线测试层通过注入测试分支完整验真 `4 Tab ⇄ 2 Tab` 动态切换与 `128001` 自动降级，让下游 `Spec 12C` 零重构接入 `lib/features/mall/`。

### 1.2 统一领域词汇表（下游 `ateng-solid-app/CONTEXT.md` 真源）

> 严格保持纯业务词汇表形态（零接口路径、框架名称或实现细节），与 [`ateng-solid-mp/CONTEXT.md`](../../ateng-solid-mp/CONTEXT.md) 保持全局术语一致，并补齐原生 App 合规与体验专属概念。

- **会员（Member）**：面向外部消费端（小程序、H5 与原生 App）的租户内独立消费者档案，与内部管理端操作员账号彻底物理隔离。_避免混用_：用户、客户、后台账号。
- **游客态（Guest Mode）**：尚未建立会员登录态的浏览身份，允许访问公开首页、门店切换、设置、关于、合规文档与扫码入口，触及个人资料、账号安全或注销时引导登录并原路返回。_避免混用_：未认证态、匿名账号。
- **启动引导配置（Boot Config）**：应用进入或切换门店时拉取的公开能力清单，决定当前生效门店、可用登录方式以及是否开启商城功能。_避免混用_：初始化参数、全局字典。
- **门店上下文（Store Context）**：消费端面向最终用户展示的商家或门店归属标识；消费端全程隐藏管理后台式的租户编码文本框。_避免混用_：租户编码输入框、跨租户观察态。
- **独立品牌 App 态（Standalone App Mode）**：归属单一品牌门店的专属原生应用模式，启动即锁定对应门店并隐藏门店切换入口，拒绝跨门店访问。_避免混用_：私有应用、专属通道。
- **平台聚合门店态（Platform-Aggregated Mode）**：平台方统一发布的聚合入口原生应用模式，允许在公开门店清单开放时无感切换不同启用门店，但各门店会员档案与交易记录完全隔离。_避免混用_：全局会员池、共享会员。
- **单活会话切店清态（Single-Active Store Session）**：消费端同一时刻仅维护当前门店的一份登录态；主动切换或扫码进入其他门店时退出并清空上一门店登录态、生物识别应用锁与购物车缓存。_避免混用_：多租户并发令牌槽位、静默跨店续期。
- **纯会员壳态 / 商城闭环态（Member-Only vs Mall Mode）**：同一消费端应用基于引导配置与功能装配状态呈现的两种产品形态；开启且安装商城时展示完整浏览、购物车与交易入口，未开启或未安装时收敛为仅含会员首页与个人中心的纯净门户。_避免混用_：静态菜单权限、空商城报错页。
- **隐私冷启动门禁（Privacy Gate）**：应用首次启动时置于一切业务初始化之前的前置合规门槛；在消费者明确同意用户协议与隐私政策前保持零网络请求与零第三方能力启动，拒绝时停留在受控说明态而非闪退。_避免混用_：启动闪屏广告、首次弹窗提示。
- **即时自助注销（Immediate Self-Service Account Deletion）**：面向已登录会员提供的在线即时销号流程；经二次身份校验与在途交易阻断检查后立即匿名化档案、释放全部外部身份并强制下线全端设备，不设延迟冷静期。_避免混用_：账号停用、退出登录、人工销号工单。
- **最后可用登录凭证底线（Last Login Credential Floor）**：为防止会员自我锁死，账号在任何时刻至少须保留一种正式可用登录方式（已绑手机号或至少一个正式第三方渠道），系统拒绝解绑最后一项凭证。_避免混用_：主绑定账号、默认登录方式。
- **三态版本更新引导（Three-State Version Update Guidance）**：依据当前客户端构建号与服务端已发布版本策略返回的三类引导形态——已是最新无提示、可选升级弱提示、强制升级不可关闭拦截，统一经由系统外链跳转合规商店或官方页面。_避免混用_：静默热更新、应用内覆盖安装。
- **生物识别应用锁（Biometric App Lock）**：由已登录会员自主开启（默认关闭）的本地隐私防护锁；在冷启动或离开前台超过宽限期返回时要求通过面容、指纹或系统锁屏密码解锁，并与当前登录会话绑定。_避免混用_：远程二次认证、账号登录密码。

### 1.3 子仓克制 ADR 规划

仅在新建子仓落盘 **1 篇**子仓级 ADR：`ateng-solid-app/docs/adr/0001-privacy-gate-runtime-and-static-shell-architecture.md`（同时满足“难以逆转、缺上下文令人费解、存在真实权衡”三项准入标准），专门记录根仓 [`ADR-0014`](../adr/0014-cross-platform-native-app-architecture.md) 未下钻的三项仓内运行时架构权衡：

1. **两阶段隐私启动与四级全局覆层优先级栈**：将冷启动拆分为“仅读隐私同意标记的静默态”与“同意后延迟初始化态”，并用严格优先序统一编排隐私门禁、生物识别应用锁、强制版本更新与启动服务兜底，杜绝并发弹窗与合规抢跑；
2. **`GoRouter` 静态分支壳、`EXT:MALL` 物理围栏槽位与跨特征清理钩子**：禁止运行期直接变异 `StatefulShellRoute.branches`，以静态分支 + 围栏注入锚点 + 自定义底栏映射承载 4/2 Tab 动态收敛，通过 `lib/core/hooks/` 实现 `member -> mall` 零反向依赖清态；
3. **`Dio` 单飞错码状态机与双端安全存储自愈**：通过单飞互斥锁收口 `401`/`127002`/`101005` 并发清态防止重复跳转或死循环，并在安全存储封装层同时兜底 Android KeyStore 损坏降级与 iOS 卸载重装残留 Keychain 清理。

### 1.4 明确非目标（Out of Scope）

1. **商城业务切片与真连冒烟归属 `Spec 12C`**：不在本期落地 `lib/features/mall/` 13 个商城路由页、`lib/features/mall/l10n/mall_l10n.dart`、商城独占依赖（`tobias`、`share_plus`）及 `test/live/`（`--tags live-backend` 真连后端 `28100` 冒烟套件）。
2. **脚本编排、根仓 E2E 与脱壳 `v1.4` 归属 `Spec 12D`**：不在本期修改 `scripts/solid.sh`、根仓 `e2e/`（`--suite app`）或升级 `scripts/customize/` 至 `SCHEMA_VERSION = '1.4'` / `adapters/app.mjs`。
3. **永久裁出与平台边界**：不做 Android 网页版 Sign in with Apple 重定向流程；不引入任何第三方离线推送 SDK（仅预留极薄 `PushBridge` 空抽象接口）；不适配 Flutter Web、Desktop 或鸿蒙；不引入易跨 OS 漂移的像素级 Golden 测试门禁；不做传统 C 端账号密码登录、运营商一键登录、延迟冷静期注销或违规自更新下载 APK。
4. **跨仓边界红线**：不修改外部底座仓库（`ateng-boot` / `ateng-cloud` / `ateng-ui`）、不修改后端 `/app/**` 源码、不与 `ateng-solid-mp` 或双管理端抽取任何私有共享前端源码包。

---

## 2. 独立建仓、社区治理、双速 CI 与根工作区最小挂接

### 2.1 三域无冲突默认工程坐标与开源治理基线

| 工程维度 | 锁定取值 / 规范 | 工程约束说明 |
| :--- | :--- | :--- |
| **公开 GitHub 仓库** | `atengk/ateng-solid-app` | `main`（只读发布）+ `dev`（日常开发）双分支；检出至工作区同级 `ateng-solid-app/`（已由根 `.gitignore` 忽略） |
| **Dart Package 名** | `ateng_solid_app` | 严格 `snake_case`，与 `pubspec.yaml` `name:` 及全仓 `package:ateng_solid_app/` 导入一致 |
| **Android `applicationId` / `namespace`** | `io.github.atengk.solid.app` | 纯小写字母点分（零 `-` 零 `_`），同步 `android/app/src/main/kotlin/io/github/atengk/solid/app/MainActivity.kt` 目录与 `package` 声明 |
| **iOS `PRODUCT_BUNDLE_IDENTIFIER`** | `io.github.atengk.solid.app` | 与 Android 共用无分隔符交集 ID（测试目标 `io.github.atengk.solid.app.RunnerTests`），完全兼容 App Store Connect 禁止下划线约束 |
| **自定义 URL Scheme / 存储前缀** | `atengsolid` / `solid_app` | Scheme 用于 Deep Link 与原生回跳；`solid_app` 用于非敏感偏好键命名空间前缀（对齐 `BrandConfig.storagePrefix`） |
| **开源许可与社区文件** | **Apache License 2.0** | `Copyright 2026 Ateng (atengk)`；因从零 `flutter create` 初始化且不拷贝第三方模板源码，无需额外 `NOTICE`；同步 `CODE_OF_CONDUCT.md`、`CONTRIBUTING.md`、`SECURITY.md`、`.cliff.toml`、`scripts/{commit,release}.sh` |
| **AI 与工程文档骨架** | 根目录五件套 + `docs/` | `AGENTS.md`（声明 `ADR-0014` 前端底座豁免、零 `build_runner`、四层无环 DAG、禁写死版本号）、`CONTEXT.md`、`llms.txt`、`README.md`、`docs/agents/`（4 份根仓单向同步 + `issue-tracker.md` + `domain.md` + `triage-labels.md`）、`docs/adr/{README,0001-...}.md`、`docs/specs/README.md` |

### 2.2 `.githooks` 拦截规则与依赖洁净守卫

统一配备 `.githooks/{commit-msg,pre-commit,pre-push}`，确保本地提交、推送与远端 CI 执行对称红线校验（扫描均显式排除 `scripts/customize/**`）：

1. **Conventional Commits 校验（`commit-msg`）**：与工作区兄弟仓保持一致，约束 `<type>(<scope>): <中文描述>`。
2. **全分支禁止依赖与代码生成工具黑名单（`pre-commit` / `pre-push`）**：拦截误引入 `@atengk/`、`build_runner`、`freezed`、`json_serializable`、`riverpod_generator`、`alipay_kit`、`getuiflut`、`http_mock_adapter`、`golden_toolkit` 与 `flutter_image_compress`（未通过 AGP 9 `is:built-in-kotlin` 检测）。
3. **全分支零敏感凭据文件拦截（`pre-commit` / `pre-push`）**：严禁暂存或推送 `config/dart_defines.local.json`、`android/key.properties`、`*.jks`、`*.keystore` 与 `*.p8`。
4. **发布主干本地路径依赖拦截（`pre-push` 针对 `main` / `release/*` / `v*`）**：拦截 `pubspec.yaml` 与 `pubspec.lock` 中残留 `path: ../` 或其他本地相对路径依赖。

### 2.3 双速 GitHub Actions CI（`.github/workflows/ci.yml`）

通过 `subosito/flutter-action@v2` **精确锁定 `flutter-version: '3.47.5'`**（`channel: stable`，与本机实测基线 1:1 对齐，消除 `dart format` 与 `flutter analyze` 跨小版本漂移）：

| CI Job | 运行环境与触发策略 | 关键步骤与门禁断言 |
| :--- | :--- | :--- |
| **`validate-pr-title`** | `ubuntu-latest`（仅 `pull_request`） | 校验 PR 标题符合 Conventional Commits |
| **`detect-changes`** | `ubuntu-latest`（全量） | 识别纯文档改动短路 (`code_changed`) 与 iOS/依赖变更 (`ios_changed`) |
| **`dependency-boundary-guard`** | `ubuntu-latest`（全量） | 执行禁用依赖黑名单、敏感文件零入库与 `main` 分支零 `path: ../` 守卫（排除 `scripts/customize/**`） |
| **`linux-verify`** | `ubuntu-latest`（1× 成本，`code_changed != 'false'` 必跑） | `bash -n` 校验 `scripts/*.sh` 与 `.githooks/*` ➔ `flutter pub get` ➔ `dart format --output=none --set-exit-if-changed .` ➔ `flutter analyze --fatal-infos` ➔ `flutter test --coverage` ➔ `flutter build apk --debug` ➔ 幂等 `EXT:MALL` 裁剪校验脚本（`Spec 12B` 无商城文件时自动校验纯会员态无残留，`Spec 12C` 接入商城后自动激活临时副本双态裁剪回归） |
| **`ios-build-check`** | `macos-latest`（10× 成本保护：仅 `main` / `v*` / `workflow_dispatch` 或 PR 命中 `ios/**`、`pubspec.yaml`、`pubspec.lock`） | `flutter pub get` ➔ `flutter build ios --no-codesign --debug`（守护 SwiftPM、`UIScene`、`Info.plist`、`PrivacyInfo.xcprivacy` 与 `Runner.entitlements` 编译完整性） |
| **`all-checks-passed`** | `ubuntu-latest`（`if: always()`） | 汇总全部上游作业状态，任一失败或取消即阻断合并 |

### 2.4 根工作区最小前置挂接

- **[`scripts/workspace.sh`](../../scripts/workspace.sh)**：在 `REPOS` 数组追加 `"ateng-solid-app|https://github.com/atengk/ateng-solid-app.git"`；`get_repo_adapter_file()` **保持留空至 `Spec 12D`**（确保 `sync-tools`/`check-tools` 安全跳过），使 `sync-rules` / `check-rules` / `status` / `init` / `sync` 立即纳管 `ateng-solid-app` 并分发 4 份公共规约至 `ateng-solid-app/docs/agents/`。
- **[`docs/agents/issue-tracker.md`](../agents/issue-tracker.md)**：在实现工单标题归属前缀列表中增补 `[app]`（代码落地于独立仓库 `ateng-solid-app`）。

---

## 3. Flutter 工程栈、原生最小权限配置、目录树与视觉/双语体系

### 3.1 核心依赖清单与严格版本基线（零 `build_runner`）

`pubspec.yaml` 锁定 `environment.sdk: ^3.13.0` 与 `environment.flutter: ">=3.47.0"`，全部原生插件均已实测通过 `is:swiftpm-plugin` 与 `is:built-in-kotlin` 双检（或为纯 Dart 包）：

| 分层分类 | 包名与约束 | 职责与关键避坑约束 |
| :--- | :--- | :--- |
| **状态管理** | `flutter_riverpod: ^3.5.0` | 纯手写 `Notifier` / `AsyncNotifier`（禁 `riverpod_generator`）；根 `ProviderScope` 显式配置 `retry: (count, err) => null` 关闭 Riverpod 3 默认指数退避重试 |
| **声明式路由** | `go_router: ^18.2.1` | 静态分支 + `EXT:MALL` 注入锚点 + 自定义底栏映射；经 `refreshListenable` 驱动鉴权与引导态重定向，禁重建 `GoRouter`；原生接管 Deep Link |
| **网络与摘要** | `dio: ^5.11.1`、`crypto: ^3.0.8` | `dio` 承载单飞拦截链与自定义 `HttpClientAdapter` 离线测试桩；`crypto` 生成 Sign in with Apple `rawNonce` 与 SHA-256 摘要 |
| **本地存储与缓存** | `flutter_secure_storage: ^11.2.0`、`shared_preferences: ^2.5.6`、`cached_network_image: ^4.1.2`、`flutter_cache_manager: ^3.6.0`、`path_provider: ^2.1.7` | 安全存储独占保存 `satoken-app`（v11 默认 `RSA_OAEP` + `AES_GCM`）；普通偏好统一采用 `SharedPreferencesAsync` 并挂 `BrandConfig.storagePrefix`；`flutter_cache_manager` 与 `path_provider` 支撑设置页精准计算与清理缓存 |
| **双语国际化** | `flutter_localizations`（SDK）、`intl: ^0.20.2` | 启用新版非合成包 `gen-l10n`（`l10n.yaml` **严禁**写 `synthetic-package: true`），源文件 `lib/l10n/app_{zh,en}.arb`，生成物 `lib/l10n/app_localizations*.dart` 入库 |
| **会员原生门面** | `image_picker: ^1.2.4`、`permission_handler: ^13.1.1`、`package_info_plus: ^10.2.2`、`url_launcher: ^6.3.3`、`mobile_scanner: ^7.5.1`、`local_auth: ^3.0.4`、`sign_in_with_apple: ^8.2.0`、`fluwx: ^6.0.7` | 全部严格收口于 `lib/core/platform/` 后；头像选图直接依托 `image_picker` 原生参数（`maxWidth: 1080, maxHeight: 1080, imageQuality: 85`，iOS 自动将 `HEIC` 转为 JPEG、Android 自动缩放压缩）叠加 `<= 2MB` 前置守卫，不引入缺失 AGP 9 标签的 `flutter_image_compress`；`mobile_scanner` Android 端锁定 bundled 模式防无 GMS 机型失败 |
| **开发与静态分析** | `flutter_test`（SDK）、`flutter_lints: ^6.0.0` | `analysis_options.yaml` 叠加 `strict-casts: true`、`strict-inference: true`、`strict-raw-types: true`、`unawaited_futures`、`prefer_const_constructors`、`cancel_subscriptions`，并排除 `scripts/customize/**` |

### 3.2 Android / iOS 原生最小权限与商店合规工程配置

| 平台 | 必须落盘的工程与合规配置项 |
| :--- | :--- |
| **Android** | ① **构建基线**：`minSdk = 24`、`compileSdk = targetSdk = 36`、NDK `28.x`（默认 16KB 内存页对齐）、AGP 9 Built-in Kotlin + KTS；Release 启用 `abiFilters += listOf("arm64-v8a")` 与可选 `android/key.properties` 签名读取（缺文件时仅打印中文提示并回退 debug 签名便于本地验证）。<br>② **入口基类**：`MainActivity.kt` 继承 `FlutterFragmentActivity`（`local_auth` 硬前提）。<br>③ **最小权限声明**：`AndroidManifest.xml` 仅声明 `INTERNET`、`CAMERA`（附 `<uses-feature android:name="android.hardware.camera" android:required="false" />`）与 `USE_BIOMETRIC`；**明确不声明 `READ_MEDIA_IMAGES`、`READ_EXTERNAL_STORAGE`、定位、电话状态或应用列表权限**（Android 13+ 依托 `image_picker` 系统 Photo Picker 零敏感权限选图）。<br>④ **外链 `<queries>`**：声明 `https`、`market` 与 `weixin`。<br>⑤ **调试明文围栏**：仅在 `android/app/src/debug/res/xml/network_security_config.xml` 与 `android/app/src/debug/AndroidManifest.xml` 放行 `10.0.2.2` 与 `127.0.0.1` 明文 HTTP，`main` 清单严禁开启全局 `usesCleartextTraffic`。 |
| **iOS** | ① **构建基线**：`IPHONEOS_DEPLOYMENT_TARGET = 15.0`、默认启用 **SwiftPM** 与 **`UIScene`** 生命周期。<br>② **隐私清单**：内置 `ios/Runner/PrivacyInfo.xcprivacy`，声明 `NSPrivacyTracking = false`，`NSPrivacyAccessedAPITypes` 覆盖 `UserDefaults`（原因码 `CA92.1`）与 `FileTimestamp`（原因码 `C617.1`）。<br>③ **`Info.plist` 声明**：具象业务化中英文权限描述（`NSCameraUsageDescription`、`NSPhotoLibraryUsageDescription`、`NSFaceIDUsageDescription`）、自定义 `atengsolid` URL Scheme、`LSApplicationQueriesSchemes`（`weixin`、`weixinULAPI`、`weixinURLParamsAPI`、`itms-apps`），以及仅本地调试态 `NSAppTransportSecurity -> NSAllowsLocalNetworking = true`（严禁 `NSAllowsArbitraryLoads = true`）。<br>④ **Entitlements 模板**：`ios/Runner/Runner.entitlements` 预配 Sign in with Apple（`com.apple.developer.applesignin`）与 Associated Domains 占位域名（`applinks:example.com`）。<br>⑤ **权限编译宏裁剪**：SwiftPM 侧仅开启 `permission_handler` 的 `PERMISSION_CAMERA=1` 编译宏，关闭全部未用权限宏，规避 App Store 审核因多余权限 API 拒审。 |

### 3.3 四层无环 DAG 目标目录树

依赖方向严格锁死 **`app ➔ features/member ➔ core`**，严禁 `core` 或 `member` 反向引用未来 `features/mall`：

```text
ateng-solid-app/
├── .github/workflows/ci.yml                  # 双速 CI（ubuntu-latest 必跑 + macos-latest 按需）
├── .githooks/                                # commit-msg / pre-commit / pre-push
├── android/                                  # AGP 9 KTS、FlutterFragmentActivity、debug 专属明文围栏
├── ios/                                      # SwiftPM、UIScene、PrivacyInfo.xcprivacy、Runner.entitlements
├── assets/brand/                             # 预留单源品牌素材目录（支持 --logo 替换）
├── config/dart_defines.example.json          # 6 键零密钥模板（真实配置 dart_defines.local.json 忽略）
├── docs/                                     # agents/（根仓单向同步）、adr/{README,0001}.md、specs/
├── scripts/                                  # commit.sh、release.sh、check-mall-prune.sh（幂等裁剪校验）
├── l10n.yaml                                 # 新版非合成包配置（输出 lib/l10n/app_localizations*.dart）
├── analysis_options.yaml                     # 严格 Lint（排除 scripts/customize/**）
├── lib/
│   ├── main.dart                             # ProviderScope(retry: (_, __) => null) 与入口启动
│   ├── l10n/                                 # app_zh.arb、app_en.arb 与生成的 app_localizations*.dart
│   ├── app/
│   │   ├── app.dart                          # MaterialApp.router、三态主题/语言、深链监听与覆层宿主
│   │   ├── router/
│   │   │   ├── app_routes.dart               # 12 条规范路由常量与防嵌套回跳白名单
│   │   │   └── app_router.dart               # 单例 GoRouter + refreshListenable + EXT:MALL 分支注入锚点
│   │   ├── shell/
│   │   │   ├── app_shell.dart                # 共享底栏外壳
│   │   │   └── solid_bottom_nav_bar.dart     # 自定义 4/2 Tab 映射引擎 + 角标钩子消费
│   │   └── overlays/
│   │       ├── global_overlay_host.dart      # 四级严格优先栈编排器
│   │       ├── biometric_lock_overlay.dart   # 生物识别锁遮罩与退出逃生口
│   │       ├── force_update_overlay.dart     # 不可关闭强更弹窗与商店外链
│   │       └── boot_fallback_overlay.dart    # 101005 / 127005 / 127006 / 127008 / 127023 全屏兜底
│   ├── core/
│   │   ├── config/
│   │   │   ├── app_env.dart                  # --dart-define 6 键与调试期回落基址解析
│   │   │   └── brand_config.dart             # 唯一品牌单源、Cobalt 双态色板、双备案槽位
│   │   ├── theme/
│   │   │   ├── solid_theme.dart              # fromSeed + copyWith 锁死 Light/Dark ThemeData
│   │   │   └── solid_theme_tokens.dart       # ThemeExtension<SolidThemeTokens> 语义令牌
│   │   ├── network/
│   │   │   ├── api_result.dart               # Result<T> 解包与 AppApiException
│   │   │   ├── api_client.dart               # Dio 构造、单飞拦截链与媒体 URL 归一
│   │   │   └── app_error_codes.dart          # 跨端统一状态码与业务错码常量
│   │   ├── storage/
│   │   │   ├── secure_token_storage.dart     # flutter_secure_storage 双端自愈封装
│   │   │   └── app_preferences.dart          # SharedPreferencesAsync 带 prefix 偏好封装
│   │   ├── hooks/
│   │   │   └── session_hooks.dart            # 会话/购物车清理与角标解耦注册钩子（无环 DAG）
│   │   ├── platform/
│   │   │   ├── platform_exceptions.dart      # PlatformUnavailableException 结构化异常
│   │   │   ├── wechat_auth_facade.dart       # fluwx 隐私同意后懒注册与授权封装
│   │   │   ├── apple_auth_facade.dart        # sign_in_with_apple + crypto nonce 封装
│   │   │   ├── biometric_facade.dart         # local_auth 设备密码回退封装
│   │   │   ├── media_picker_facade.dart      # image_picker 1080/q85/JPEG + 2MB 守卫
│   │   │   ├── permission_service.dart       # 前置用途浮层 + permission_handler 封装
│   │   │   ├── scanner_facade.dart           # mobile_scanner bundled 权限与扫码控制
│   │   │   ├── url_launcher_facade.dart      # 外链跳转封装
│   │   │   ├── package_info_facade.dart      # 版本号/构建号读取（拼装 X-App-Version）
│   │   │   └── push_bridge.dart              # 零 SDK 极薄推送空抽象接口
│   │   ├── utils/
│   │   │   ├── entry_link_parser.dart        # 三格式统一扫码与深链解析器
│   │   │   ├── money_format.dart             # 纯十进制定点字符串金额工具（预置）
│   │   │   ├── validators.dart               # 手机号/昵称/URL 安全校验
│   │   │   └── cache_service.dart            # 图片缓存与临时目录大小计算/安全清理
│   │   └── widgets/
│   │       ├── solid_brand_mark.dart         # 零依赖 CustomPainter 三阶精密基座（三态）
│   │       ├── solid_network_image.dart      # 去签名查询参数稳定 cacheKey + memCacheWidth
│   │       └── empty_error_state.dart        # 统一空态与重试卡片
│   └── features/
│       └── member/
│           ├── data/
│           │   ├── member_models.dart        # 纯手写 Dart 3 final class 不可变模型
│           │   └── member_api.dart           # 18 项 /app/auth/** 与 /app/member/** 强类型客户端
│           ├── providers/
│           │   ├── privacy_provider.dart     # 隐私冷启动门禁状态
│           │   ├── preferences_provider.dart # 外观三态与语言三态偏好
│           │   ├── tenant_boot_provider.dart # 门店上下文、boot-config 与单活切店清态
│           │   ├── auth_session_provider.dart# satoken-app、登录回跳与 401/127002 单飞清态
│           │   ├── app_version_provider.dart # 三态版本检查、每日弹窗节流与红点态
│           │   ├── app_lock_provider.dart    # 生物识别应用锁、30s 宽限期与外跳挂起计数器
│           │   └── legal_docs_provider.dart  # 基于 BrandConfig 动态插值的三份合规文档模板
│           └── pages/                        # 12 个纯会员合规页面与手机号绑定底部弹窗
└── test/
    ├── support/
    │   ├── stub_http_client_adapter.dart     # 自写约 60 行纯 Dart Dio 离线桩
    │   └── fake_platform_facades.dart        # 平台门面全量手写 Fake
    ├── core/                                 # 拦截链、存储自愈、EntryLinkParser、定点工具、三态主题
    ├── app/                                  # 隐私门禁、四级覆层、应用锁、GoRouter 4/2 Tab 映射
    └── features/member/                      # 18 项模型序列化 + 全部 12 页 Widget 交互断言
```

### 3.4 环境配置、品牌单源、视觉令牌与三态多语言

1. **`config/dart_defines.example.json`（锁定最小 6 键，真实配置落 `.gitignore` 忽略的 `config/dart_defines.local.json`）**：
   - `API_BASE_URL`：后端入口基址；非 Release 留空时自动按平台回落（Android `http://10.0.2.2:28100`、iOS `http://127.0.0.1:28100`），Release 留空时在 `BootFallbackOverlay` 给出明确配置提示；
   - `CLIENT_APP_ID`：独立品牌或平台聚合 `MOBILE_APP` 客户端标识（留空则按聚合/兜底态请求）；
   - `CLIENT_CHANNEL`：默认 `MOBILE_APP`；
   - `WECHAT_APP_ID`：微信开放平台移动应用 AppID（留空则跳过 `fluwx.registerApi` 并优雅降级）；
   - `WECHAT_UNIVERSAL_LINK`：iOS 微信跳转 Universal Link（留空则优雅降级）；
   - `DEEP_LINK_HOST`：App Links / Universal Links 信任 HTTPS 域名白名单（如 `app.example.com`）。
   - 请求头 `X-App-Version` 无需手工配置，自动通过 `package_info_plus` 上报 `<version>+<buildNumber>`（如 `1.0.0+1`）。
2. **`BrandConfig` 单一真源（`lib/core/config/brand_config.dart`）**：
   - 承接 [`ateng-solid-mp/src/config/brand.ts`](../../ateng-solid-mp/src/config/brand.ts) 基因并补齐双商店备案字段：`shortName`（`Ateng Solid`）、`appTitle`（`Ateng Solid`）、`storagePrefix`（`solid_app`）、`markMode`（`default` | `monogram` | `custom`）、`customLogoAsset`、`primaryColorLight`（`Color(0xFF1D4ED8)`）、`primaryColorDark`（`Color(0xFF3B82F6)`）、`legalEntityName`（主体占位符）、`supportEmail`（合规与客服邮箱占位符）、`icpRecordNo`（域名 ICP 备案号）、`appFilingNo`（工信部 APP 备案号）与 `filingQueryUrl`（默认 `https://beian.miit.gov.cn`）。
3. **Cobalt Light / Dark 视觉令牌与零依赖品牌主标**：
   - 以 `ColorScheme.fromSeed` 生成辅色阶后，**显式 `.copyWith` 锁死品牌主色与中性画布色**（避免 Material 3 HCT 映射降低高饱和钴蓝纯度），并沉淀至 `ThemeExtension<SolidThemeTokens>`：
     - **Light**：主色 `#1D4ED8`、主色按压 `#1E40AF`、主色浅底 `#EFF6FF`、画布 `#F6F7F9`、卡片 `#FFFFFF`、价格/危险 `#DC2626`、成功 `#047857`、警示 `#92400E`、主墨 `#0F172A`、次要 `#475569`；
     - **Dark**：主色 `#3B82F6`、画布 `#0B0F17`、卡片 `#111827`、主墨 `#F8FAFC`、次要 `#94A3B8`、危险 `#F87171`、成功 `#10B981`、警示 `#F59E0B`；
   - 全站数字、版本号、倒计时与未来金额强制附加 `FontFeature.tabularFigures()`；
   - 品牌主标 `SolidBrandMark` 直接使用零依赖 Flutter `CustomPainter` 绘制三阶精密基座矢量图形（无需引入 `flutter_svg`），并完整支持 `default` / `monogram` / `custom` 三态无图降级。
4. **三态外观与三态双语偏好**：
   - 外观：`system`（跟随系统）/ `light`（浅色）/ `dark`（深色）；
   - 语言：`system`（跟随系统，非中/英系统语言默认回落 `zh`）/ `zh`（简体中文）/ `en`（English）；
   - `Dio` 同步按当前生效语言注入请求头 `Accept-Language: zh-CN` 或 `en-US`。

---

## 4. 核心运行时架构（隐私启动、覆层、传输层、安全存储与扫码/深链）

### 4.1 两阶段冷启动时序与四级全局覆层优先级栈

```mermaid
flowchart TD
    START["冷启动 main()"] --> READ_PRIV["仅读 SharedPreferencesAsync\nprivacy_consent_accepted"]
    READ_PRIV -->|"false / 未设置"| GATE["第一级：PrivacyGate\n零安全存储 · 零 fluwx · 零联网"]
    GATE -->|"不同意"| REFUSED["零网络零 SDK 受控说明页\n(Android 可温和退出 / iOS 禁 exit(0))\n放行 /legal/:docType 离线查阅"]
    GATE -->|"同意"| INIT["延迟初始化态"]
    READ_PRIV -->|"true"| INIT
    INIT --> SEC["SecureTokenStorage 初始化\n(iOS 重装清残留 / Android 损坏降级)"]
    INIT --> WX["若 WECHAT_APP_ID 非空\n懒初始化 fluwx.registerApi"]
    INIT --> BOOT["请求 GET /app/auth/boot-config\n同步异步请求 app-version/check"]
    BOOT --> STACK{"四级全局覆层严格优先级"}
    STACK -->|"P1"| O1["PrivacyGate"]
    STACK -->|"P2"| O2["BiometricLockOverlay (已登录且已开启)"]
    STACK -->|"P3"| O3["ForceUpdateOverlay (FORCE 不可关闭)"]
    STACK -->|"P4"| O4["BootFallbackOverlay (101005 / 127005-08 / 127023)"]
    STACK -->|"均未命中"| APP["正常渲染主路由 (/home 或深链目标)"]
```

- **版本更新检查容错与频次控制**：`GET /app/auth/app-version/check` 在同意隐私后异步触发；网络超时或异常**绝不阻断**正常进入应用。命中 `OPTIONAL` 时，按 `localDate(yyyy-MM-dd) + latestVersionCode` 写入普通偏好，冷启动每个自然日每个版本至多弱提示 1 次，同时在设置页「检查更新」项常驻红点；命中 `FORCE` 时拉起不可关闭且屏蔽系统返回键的 `ForceUpdateOverlay`。全部更新跳转统一调用 `url_launcher` 打开合规商店或官方页面，严禁应用内私自下载覆盖安装 APK。

### 4.2 生物识别应用锁生命周期、防误锁与逃生机制

1. **会话绑定**：仅已登录会员可在 `/member/security` 开启（开启前必须通过一次当前设备生物识别或锁屏密码核验）；游客态禁止开启；主动登出、自助注销、`401`/`127002` 单飞清态及跨店切店清态时**自动关闭并持久化重置应用锁开关**。
2. **宽限期与外跳挂起**：冷启动（已登录且已开启）立即上锁；切至后台记录离开时间戳，满 **`30 秒` 宽限期**切回前台才触发上锁；在调用微信授权/支付、Sign in with Apple、系统相册/相机或外链商店弹窗期间，平台门面通过 `suspendAutoLock()` / `resumeAutoLock()` 计数挂起后台计时，彻底消除外跳返回时的误锁体验。
3. **设备密码回退与永久逃生口**：调用 `local_auth` 配置 `biometricOnly: false`（允许回退系统 PIN/图案/密码）；锁屏遮罩底部固定提供「退出登录并关闭应用锁」操作，用户确认后直接清理本地会话并重置应用锁返回游客态，杜绝系统层删除生物特征后的死锁风险。

### 4.3 `Dio` 单飞拦截链、错误码状态机与媒体 URL 归一

1. **统一请求头注入**：
   - `satoken-app`：仅当存在有效令牌时注入**裸 Token**（严禁 `Bearer ` 前缀）；
   - `X-Tenant-Id`：取 `tenantBootProvider.effectiveTenantId`（默认 `"0"`）；
   - `X-Client-App-Id`：`CLIENT_APP_ID` 非空时注入；
   - `X-Client-Channel`：当 `CLIENT_APP_ID` 非空时注入（默认 `MOBILE_APP`）；
   - `X-App-Platform`：原生平台大写标识（`ANDROID` / `IOS`）；
   - `X-App-Version`：`package_info_plus` 读取的 `<version>+<buildNumber>`；
   - `X-Trace-Id`：每次请求生成短 UUID 字符串；
   - `Accept-Language`：按生效语言注入 `zh-CN` 或 `en-US`。
2. **统一信封解包与媒体归一**：
   - 仅当 HTTP 状态码 `200` 且响应 JSON `code == 200` 时解包返回 `data`；否则统一抛出含 `code`、`msg`、`traceId`、`httpStatus`、`data` 的 `AppApiException`；
   - 相对媒体路径（如 `/storage/local/download?...`）通过 `resolveMediaUrl` 自动前置拼接去除末尾斜杠的 `API_BASE_URL`；`http://`/`https://` 预签名外链原样透传；
   - `SolidNetworkImage` 对含签名参数的私有图片链接支持显式传入去查询参数的稳定 `cacheKey` 并设定 `memCacheWidth` 防大图 OOM。
3. **单飞错码状态机与业务提示映射**：

| 状态码 / 业务码 | 业务语义 | 客户端统一处置 |
| :---: | :--- | :--- |
| HTTP `401` / `code = 401` | 未登录或令牌失效 | **单飞互斥锁**：清 `SecureTokenStorage`、会话、购物车钩子、重置生物识别锁 ➔ 过滤 `/login`/`/privacy-gate` 后回跳 `/login?redirect=...` |
| `127002` | 会员账号已停用 | 同 `401` 单飞清理与回跳登录页，并提示联系客服处理 |
| `101005` | 门店/租户停用、过期或非法 `X-Tenant-Id` | 单飞清态与重置应用锁 ➔ 拉起 `BootFallbackOverlay`（门店暂不可用，聚合态开放切店入口），**严禁跳登录死循环** |
| `127005` / `127006` / `127008` / `127023` | 终端未登记/停用/串租户/未授 `member` 套餐 | 拉起 `BootFallbackOverlay`（服务暂不可用，展示脱敏提示与重试按钮） |
| `128001` | 当前门店未开通 `mall` 套餐 | 调用购物车清理钩子并自动重拉 `boot-config`，平滑降级回 2 Tab 纯会员态 |
| `127003` / `127024` | 手机号 / 第三方身份已被同店他人绑定 | 内联/Toast 明确提示冲突，绝不自动合并 |
| `127025` / `127034` | 最后可用凭证禁解绑 / 未绑定该渠道 | 拦截提示并自动刷新身份列表状态 |
| `127026` | 存在在途订单或进行中售后阻断注销 | 在注销向导内醒目展示服务端返回的 `msg` 具体阻断原因 |
| `127027` | 纯三方未绑手机注销超 `15m` 近期窗口 | 弹窗引导跳转 `/login?reauth=1&redirect=/member/account-delete`，重登后直返注销向导 |
| `127018` / `127019` / `127032` / `127033` | 短信码无效/频控、Apple/微信 App 登录失败 | 透传服务端脱敏中文/英文提示并保留表单便于重试 |

### 4.4 安全存储双端自愈与原生平台门面优雅降级

- **`SecureTokenStorage`（`flutter_secure_storage ^11.2.0`）**：
  - 仅在用户同意隐私协议后触发初始化与读取；
  - 读写删全链路包裹 `try/catch`：捕获 Android KeyStore 因系统清除锁屏或硬件密钥异常抛出的解密失败时，执行安全清空损坏键并优雅降级为未登录态，绝不触发冷启动崩溃；
  - 结合 `SharedPreferencesAsync` 的 `first_launch_completed` 标记，解决 iOS 卸载重装后 Keychain 残留旧 `satoken-app` 导致的幽灵登录态。
- **`lib/core/platform/` 统一优雅降级契约**：
  - 未配置 `WECHAT_APP_ID` / `WECHAT_UNIVERSAL_LINK`、用户取消授权、无生物识别硬件或未录入指纹/面容时，门面统一抛出结构化 `PlatformUnavailableException(reason)`（携带可映射双语提示的枚举原因码），严禁向页面泄漏裸 `PlatformException` 或触发崩溃；
  - `PushBridge` 仅暴露极薄空抽象接口（无实现依赖），零第三方推送 SDK。

### 4.5 原生扫一扫与 Deep Link / Universal Link 统一解析（`EntryLinkParser`）

原生扫一扫（`mobile_scanner` bundled 模式）与系统 Deep Link / Universal Link 共用纯 Dart `EntryLinkParser`，输出 `EntryTarget(tenantId?, spuId?, categoryId?)`：

1. **三格式统一识别**：
   - **紧凑 `scene` 串**：兼容 `ateng-solid-mp` 协议 `t=<tenantId>&p=<spuId>&c=<categoryId>`（支持一次/二次 URL 解码）；
   - **自定义 Scheme**：`atengsolid://open?t=...&p=...&c=...`，同时支持路径别名 `/store/:t`、`/product/:p`、`/category/:c`；
   - **白名单 HTTPS 链接**：仅当 `uri.host` 精确匹配编译期 `DEEP_LINK_HOST`（大小写不敏感）时解析同构路径与查询参数。
2. **安全防线（防钓鱼与开放重定向）**：扫描到非白名单域名的任意外部 URL 或普通文本时，**严禁自动调用 `url_launcher` 外跳浏览器**；扫码页仅弹出轻量提示“未识别的应用二维码，仅支持门店或商品码”并允许继续扫码。
3. **跨店与纯会员态兜底**：
   - 命中不同 `tenantId`：`STANDALONE` 态拒绝并提示独立品牌门店不可切换；`PLATFORM_AGGREGATED` 态走单活切店（已登录先弹窗确认，确认后注销清态再重拉 `boot-config`）；
   - 命中 `spuId` / `categoryId` 但当前门店 `mallEnabled == false` 或尚未安装商城模块：友好提示“当前门店未开通商城服务”并返回 `/home`（接入 `Spec 12C` 后通过可选导航回调直达商品/分类页）。

---

## 5. 1:1 手写 `/app/**` 强类型契约明细（全量 18 端点）

对照 `ateng-solid-server` 已冻结的 [`MemberAuthController.java`](../../ateng-solid-server/ateng-solid-ext-member-auth/src/main/java/io/github/atengk/solid/ext/member/auth/controller/MemberAuthController.java) 与 [`MemberProfileController.java`](../../ateng-solid-server/ateng-solid-ext-member-storage/src/main/java/io/github/atengk/solid/ext/member/storage/controller/MemberProfileController.java) 源码手写不可变 Dart 3 模型（`final class`、`const` 构造、`fromJson`/`toJson`/`copyWith`）：

- **全局类型铁律**：所有雪花主外键 ID（`memberId`、`tenantId`、`effectiveTenantId`）在模型层强制 `toString()` 落为 `String`；集合响应空值统一兜底 `const []`；金额工具 `MoneyFormat` 预置纯十进制定点字符串格式化（禁止 `double` 精度漂移与科学计数法）。
- **端点边界说明**：后端另外 2 项微信小程序专属端点（`POST /app/auth/wx-mp/login` 与 `POST /app/member/bind-wx-phone`）保持向后兼容，`ateng-solid-app` 原生端不调用；原生端精确对接以下 **18 项**契约：

### 5.1 认证与版本入口（`/app/auth/**`，9 端点）

| 方法与路径 | 鉴权 | 核心请求载荷 / 参数 | 响应 `data` 模型与精确字段 |
| :--- | :---: | :--- | :--- |
| `GET /app/auth/boot-config` | 匿名 | Header 多端头 + `X-Tenant-Id`；Query `appId?` | `MemberBootConfig`: `tenantEnabled`, `effectiveTenantId`, `tenantName`, `clientMode`, `wechatMpEnabled`, `wechatAppEnabled`, `appleLoginEnabled`, `smsLoginEnabled`, `mallEnabled`, `mockLoginEnabled`, `publicTenantListEnabled` |
| `GET /app/auth/tenants` | 匿名 | Query `keyword?` | `List<TenantSummary>`: `{ tenantId, tenantCode, tenantName }` |
| `POST /app/auth/wx-app/login` | 匿名 | Header 多端头 + `X-App-Platform`；Body `{ code, appId?, deviceType? }` | `MemberLoginResult`: `{ tokenName, tokenValue, expireIn, memberId, memberNo, nickname, avatarUrl?, phoneBound, isNewMember }` |
| `POST /app/auth/apple/login` | 匿名 | Header 多端头 + `X-App-Platform`；Body `{ identityToken, authorizationCode?, rawNonce?, nonce?, nickname?, appId?, deviceType? }` | `MemberLoginResult` |
| `POST /app/auth/sms/send` | 匿名* | Body `{ phone?, scene?: 'LOGIN' \| 'BIND_PHONE' \| 'DELETE_ACCOUNT' }`（`DELETE_ACCOUNT` 强制登录态且 `phone` 可留空取本人已绑号） | `MemberSmsSendResult`: `{ cooldownSeconds, expireSeconds }` |
| `POST /app/auth/sms/login` | 匿名 | Header 多端头 + `X-App-Platform`；Body `{ phone, code, deviceType? }` | `MemberLoginResult` |
| `POST /app/auth/mock/login` | 匿名 | Header 多端头 + `X-App-Platform`；Body `{ phone?, nickname?, openId?, appId?, deviceType? }`（全部可选） | `MemberLoginResult` |
| `GET /app/auth/app-version/check` | 匿名 | Header 多端头；Query `platform`（`ANDROID`/`IOS`）、`versionCode`（正整数） | `AppVersionCheckResult`: `{ updateType ('UP_TO_DATE' \| 'OPTIONAL' \| 'FORCE'), latestVersionName?, latestVersionCode?, minSupportedCode?, updateLog?, downloadUrl?, publishTime? }` |
| `POST /app/auth/logout` | 登录 | Header `satoken-app` | `void` |

### 5.2 会员资料、身份管理与即时自助注销（`/app/member/**`，9 端点，强制 `satoken-app`）

| 方法与路径 | 核心请求载荷 / 参数 | 响应 `data` 模型与精确字段 |
| :--- | :--- | :--- |
| `GET /app/member/profile` | 无 | `MemberProfile`: `{ memberId, memberNo, nickname, avatarUrl?, gender?, phoneMasked?, phoneBound, registerChannel, createTime }` |
| `PUT /app/member/profile` | `{ nickname?, gender?, avatarUrl? }` | `MemberProfile` |
| `POST /app/member/avatar` | `multipart/form-data` `file`（客户端压缩转 JPEG `<= 2MB`） | `MemberAvatarUploadResult`: `{ avatarKey, avatarUrl }` |
| `POST /app/member/bind-phone` | `{ phone, code }`（`BIND_PHONE` 场景） | `MemberProfile` |
| `GET /app/member/identities` | 无 | `List<MemberBoundIdentity>`: `{ channelType ('WECHAT_MP' \| 'WECHAT_APP' \| 'APPLE'), boundTime?, lastLoginTime?, unbindable }` |
| `POST /app/member/bind-wx-app` | Header 多端头；Body `{ code, appId? }` | `List<MemberBoundIdentity>` |
| `POST /app/member/bind-apple` | Header 多端头；Body `{ identityToken, authorizationCode?, rawNonce?, nonce?, appId? }` | `List<MemberBoundIdentity>` |
| `DELETE /app/member/identities/{channelType}` | path `channelType`（`WECHAT_MP` / `WECHAT_APP` / `APPLE`） | `List<MemberBoundIdentity>` |
| `POST /app/member/account/delete` | `{ smsCode?, confirmed: true }` | `void` |

---

## 6. 全站 12 路由页与 3 全局覆层交互规格

### 6.1 精确 12 条路由表与 `GoRouter` 守卫契约

`GoRouter` 由单一 Riverpod Provider 持有，并通过 `refreshListenable` 桥接隐私态、登录态与 `boot-config` 变化（**严禁直接 `ref.watch` 重建 `GoRouter` 实例**）：

| 分层 | 路由路径 | 隐私放行 | 登录守卫 | 核心职责与 `EXT:MALL` 锚点 |
| :--- | :--- | :---: | :---: | :--- |
| 根壳外 | `/privacy-gate` | 是 | 否 | 首次冷启动隐私协议弹窗与拒绝受控说明态 |
| 根壳外 | `/legal/:docType` | **是** | 否 | 离线阅读 `terms` / `privacy` / `sdk-list`（拒绝态下仍可完整阅读） |
| 根壳外 | `/login` | 否 | 否 | 支持 `?redirect=<encoded>&reauth=1`；防嵌套过滤 `/login` 与 `/privacy-gate` |
| Shell Tab 0 | `/home` | 否 | 否 | 纯会员门户欢迎卡、品牌主标、门店切换胶囊（仅聚合态）、扫码入口；预埋 `EXT:MALL` 商城首页围栏 |
| Shell Tab 1 | `/mine` | 否 | 否 | 会员信息卡（游客引导登录）、资料/账号安全/设置/扫码/关于入口；预埋 `EXT:MALL` 订单/地址/售后围栏 |
| 顶层二级 | `/stores` | 否 | 否 | 门店搜索选择器（仅 `tenantEnabled && clientMode != 'STANDALONE' && publicTenantListEnabled` 可达） |
| 顶层二级 | `/settings` | 否 | 否 | 外观三态、语言三态、清理缓存、手动检查更新（`OPTIONAL` 红点）、权限用途说明与合规文档入口 |
| 顶层二级 | `/about` | 否 | 否 | `SolidBrandMark`、版本号（`package_info_plus`）、`BrandConfig` 双备案号可点击查询链接 |
| 顶层二级 | `/scanner` | 否 | 否 | `mobile_scanner` bundled 扫码（经 `PermissionService` 前置用途说明弹窗）+ `EntryLinkParser` 统一分流 |
| 顶层二级 | `/member/profile` | 否 | **是** | 头像上传（`image_picker` 原生转 JPEG + `<= 2MB` 校验）、昵称（1~64 字）与性别编辑 |
| 顶层二级 | `/member/security` | 否 | **是** | **底部弹窗内嵌**手机号绑定/换绑（不增设第 13 条路由）、第三方身份查看/绑定/解绑、生物识别应用锁开关、注销入口 |
| 顶层二级 | `/member/account-delete` | 否 | **是** | 双轨即时自助账号注销向导（已绑手机短信码 / 纯三方强确认 + `127027` 复验回返 + `127026` 阻断说明） |

- **静态分支与 4/2 Tab 动态映射**：`StatefulShellRoute.indexedStack` 在 `Spec 12B` 仅声明静态 `/home` 与 `/mine` 分支，并在分支列表与 `SolidBottomNavBar` 内预埋 `// === EXT:MALL:START/END ===` 注入锚点及 `cartBadgeCount` 钩子；当 `Spec 12C` 接入分类/购物车分支后，底栏按 `bootConfig.mallEnabled` 动态渲染 4 项或 2 项并映射至固定分支索引，严禁运行时变异 `branches`。

### 6.2 关键页面与全局覆层交互细则

1. **登录页（`/login`）**：
   - 所有登录方式统一强制前置勾选《用户协议》与《隐私政策》（未勾选时点击登录按钮仅轻提示并高亮勾选区）；
   - **Sign in with Apple**：仅在 **iOS 平台且 `bootConfig.appleLoginEnabled == true`** 时展示官方样式按钮，使用 `crypto` 生成 `rawNonce` 与 SHA-256 摘要，首登透传姓名给后端；
   - **微信 App 登录**：按 `bootConfig.wechatAppEnabled` 控制显示，调用 `WechatAuthFacade`（无密钥时结构化降级提示）；
   - **短信验证码登录**：按 `bootConfig.smsLoginEnabled` 显示，支持 60s 冷却倒计时与页面销毁取消定时器；
   - **非生产模拟登录区**：直接信任服务端 `bootConfig.mockLoginEnabled` 显隐（不额外硬编码 `!kReleaseMode`，便于测试/预发环境 Release 包联调；后端 `prod` Profile 已物理熔断为 `false`）；
   - **近期身份复验横幅**：带 `reauth=1` 进入时顶部展示复验提示，重登成功后直接跳转 `redirect`（如返回 `/member/account-delete`）。
2. **账号与安全（`/member/security`）**：
   - 手机号绑定/换绑采用 **Modal Bottom Sheet**（`BIND_PHONE` 场景发码 + `127003` 撞号内联拒绝提示）；
   - 第三方身份卡片展示 `GET /app/member/identities` 列表（`WECHAT_MP` / `WECHAT_APP` / `APPLE`），对未绑定且当前端可用的微信 App / Apple（仅 iOS）提供绑定入口；解绑按钮严格依据服务端 `unbindable` 控制启用/禁用并给出“至少保留一种可用登录方式”提示；
   - 生物识别应用锁开关仅在设备支持生物识别或锁屏密码时允许开启，变更前须完成一次核验。
3. **即时自助注销向导（`/member/account-delete`）**：
   - 明确列出注销不可逆后果（档案匿名化、释放绑定手机号与第三方身份、全端强退、未来重登视为全新账号）；
   - **已绑手机轨**：调用 `POST /app/auth/sms/send`（`scene = 'DELETE_ACCOUNT'`，`phone` 留空自动取本人已绑号），录入验证码并勾选确认后提交注销；
   - **纯三方未绑手机轨**：勾选确认后直接提交 `{ confirmed: true }`；若命中 `127027 ACCOUNT_DELETE_REAUTH_REQUIRED`，弹窗提供「重新验证身份」按钮直跳 `/login?reauth=1&redirect=/member/account-delete`；
   - 命中 `127026 ACCOUNT_DELETE_BLOCKED` 时保留向导并醒目呈现服务端具体在途订单/售后原因；
   - 注销成功后单飞清空安全存储、会话状态、购物车钩子并**自动关闭应用锁**，保留隐私同意与外观/语言偏好后跳转游客态 `/home`。
4. **设置中心（`/settings`）与合规文档（`/legal/:docType`）**：
   - 「清理缓存」仅清理 `DefaultCacheManager` 磁盘缓存、内存 `imageCache` 与 `path_provider` `getTemporaryDirectory()` 并实时刷新字节展示；**严禁触碰** `satoken-app` 安全存储、隐私同意、当前门店、外观/语言偏好与应用锁状态；
   - 合规文档（《用户协议》《隐私政策》《第三方 SDK 共享清单》）采用内置双语结构化 Dart 模板，动态插值 `BrandConfig` 品牌名、主体名、邮箱与双备案号；`sdk-list` 内对商城独占插件（如 `tobias`、`share_plus`）预埋 `// === EXT:MALL:START/END ===` 围栏，避免单裁商城后残留虚假 SDK 声明。
5. **三类全局覆层（`GlobalOverlayHost`）**：
   - `BiometricLockOverlay`、`ForceUpdateOverlay`、`BootFallbackOverlay`（加 `PrivacyGate` 构成四级优先级栈）统一挂载于 `MaterialApp.router` `builder` 层，确保跨路由切换、深链冷启动与前后台恢复时均保持确定性遮罩层级。

---

## 7. 离线测试决策与验收门禁（100% 确定性零模拟器）

测试严格遵循“仅断言外显可观测行为（路由状态、Widget 渲染与交互、请求头/载荷/错码状态机、持久化状态与平台门面调用契约），严禁耦合私有方法实现细节”原则。`Spec 12B` 全部测试保持 **100% 确定性离线运行（零模拟器、零外网、零代码生成 Mock）**：

1. **轻量离线夹具（`test/support/`）**：
   - `StubHttpClientAdapter`（~60 行纯 Dart 实现 `Dio` `HttpClientAdapter`，淘汰停更的 `http_mock_adapter`）：按 `method + path` 匹配预设 JSON 信封、捕获并断言全部请求头（`satoken-app`、`X-Tenant-Id`、`X-Client-App-Id`、`X-Client-Channel`、`X-App-Platform`、`X-App-Version`、`X-Trace-Id`、`Accept-Language`）及模拟 HTTP/业务错码与网络超时；
   - `fake_platform_facades.dart`：为全部 `lib/core/platform/` 门面提供可控手写 Fake（覆盖取消、无密钥、无生物识别、权限拒绝/永久拒绝等分支）。
2. **核心单元与编排测试覆盖（`ProviderContainer.test`）**：
   - `Dio` 单飞拦截链：验证并发 `401` / `127002` 仅清态与跳登录 1 次、`101005` 仅切兜底视图不循环跳登录、`127005`/`127006`/`127008`/`127023` 启动兜底、`128001` 重拉 `boot-config` 降级与媒体相对路径拼接；
   - `SecureTokenStorage` 自愈：验证 Android 解密异常自动清损坏键降级未登录、iOS 首启标记触发清理残留 Keychain；
   - `EntryLinkParser`：验证紧凑 `scene`（含二次 URL 解码）、`atengsolid://` Scheme、白名单 HTTPS 域名解析、非白名单外链零自动外跳拦截、`STANDALONE` 拒切店与无商城兜底；
   - 18 项契约序列化与工具：验证雪花 ID 强制 `String`、空列表兜底 `[]`、`MoneyFormat` 定点防精度误差、三态主题主色锁死（Light `#1D4ED8` / Dark `#3B82F6`）、三态语言系统回落 `zh`；
   - 生物识别应用锁：验证冷启动上锁、`30 秒` 宽限期边界、外跳挂起计数防误锁、登出/注销/`401`/`101005` 自动关闭与逃生口重置；
   - `app_version_provider`：验证 `UP_TO_DATE` / `OPTIONAL` 每日同版节流与红点 / `FORCE` 与网络异常零阻断。
3. **Widget 与路由交互测试覆盖（`ProviderScope(overrides: ...)`）**：
   - `PrivacyGate`：未同意零网络/零安全存储/零 `fluwx` 注册、拒绝态不闪退且可离线打开 `/legal/:docType`、Android/iOS 退出按钮差异；
   - 四级全局覆层优先级：验证并发命中时的严格覆盖顺序；
   - `GoRouter` 与 `SolidBottomNavBar`：通过测试注入商城分支完整验真 `4 Tab ⇄ 2 Tab` 动态切换、静态分支无运行时变异及 `128001` 降级；
   - 全部 12 页关键交互：登录页协议强勾、iOS/Android Apple 按钮显隐、Mock 仅由 `bootConfig.mockLoginEnabled` 控制、`reauth=1` 复验直返、`/member/security` 底部弹窗绑手机与 `127003`/`127024`/`127025` 提示、`/member/account-delete` 双轨注销与 `127026`/`127027` 分支、设置页清缓存不触碰安全存储与偏好、关于页双备案链接与扫码前置用途弹窗。
4. **验证门禁与阶段边界**：
   - `Spec 12B` 本地全量校验门禁（推送 `dev` 前统一执行）：`dart format --output=none --set-exit-if-changed . && flutter analyze --fatal-infos && flutter test`（远端 CI 同步覆盖 `flutter build apk --debug` 与按需 `flutter build ios --no-codesign --debug`）；
   - 真连后端契约冒烟套件（`test/live/`，`--tags live-backend` 直连本地 `127.0.0.1:28100`）按蓝图顺位留待 **`Spec 12C`** 一并落地。

---

## 8. 下游衔接指针

本规格经审定确认后，可按垂直切片拆分为工单（建议覆盖：独立建仓治理与双速 CI、根工作区 `workspace.sh`/`[app]` 挂接、核心网络/存储/主题/双语/平台门面底座、隐私门禁/路由/四级覆层/扫码解析、纯会员 12 页与合规文档模板、离线全量单测与 1:1 文档收口），在 `ateng-solid-app` 独立仓推进实施并通过门禁后，即解锁下游 `Spec 12C`（`EXT:MALL` 13 商城页 + 原生支付闭环 + `test/live/` 真连冒烟）。
