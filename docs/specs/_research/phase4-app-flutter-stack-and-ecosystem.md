# 第四阶段：移动端原生 App (`ateng-solid-app` · Flutter) 工具链基线、工程栈与生态合规一手调研报告

- **调研基准日**：`2026-12-26`
- **对应议题**：`ateng-solid` #353（`wayfinder:research`）
- **目标子仓定位**：`ateng-solid-app`（Polyrepo 独立子仓，Flutter / Dart 3，面向 Android + iOS 双原生端；定位为**纯 C 端通用会员骨架 + 可一键物理裁剪的精简精品商城**，延续全工作区 `Precision Slate & Cobalt` `#1D4ED8` 视觉基因，独占消费后端 `/app/**` 契约，与 `ateng-solid-mp` 物理零共享前端源码包）。
- **一手证据采集来源**：
  1. 本机实测 CLI 与 Flutter SDK 内部源码（`flutter --version`、`dart --version`、`flutter doctor`、`FlutterExtension.kt`、`gradle_utils.dart`、`features.dart`、iOS/Android 工程模板）；
  2. `pub.dev` 官方包元数据接口（经官方国内镜像 `https://pub.flutter-io.cn/api/packages/<pkg>` 与 `/score` 实测采集，精确至版本号、发布日期、SDK 约束、30 天下载量、`is:swiftpm-plugin` 与 `is:built-in-kotlin` 官方评分标签）；
  3. Flutter 官方文档（`docs.flutter.dev`）、Apple 开发者审核指南与提交规范（`developer.apple.com`）、工信部及国内应用商店合规公告；
  4. 本工作区后端与小程序一手源码真源（`../../../ateng-solid-server/`、`../../../ateng-solid-mp/`、`../prd/design-system.md`、`../../../scripts/customize/extensions-manifest.mjs`）。

---

## 核心调研结论摘要

1. **本机工具链基线与环境缺口明确**：本机已预装 **Flutter `3.47.5`（stable）+ Dart `3.13.4` + JDK `21.0.11 LTS`**（国内镜像 `storage.flutter-io.cn` 已生效），其内置 Android 模板默认锁定 `minSdk = 24`、`compileSdk = targetSdk = 36`、`ndkVersion = 28.2.13676358`（天然满足 Google Play Android 15+ 16KB 内存页对齐要求）、AGP `9.1.0` / Gradle `9.3.1` / Kotlin `2.4.0` / Java `17`；iOS 模板锁定 `IPHONEOS_DEPLOYMENT_TARGET = 15.0` 并默认启用 **Swift Package Manager（SwiftPM）** 与 `UIScene` 生命周期。上游最新稳定版已演进至 **Flutter `3.50.4`（Dart `3.14.x`）**；本机为 Windows 11 宿主且**未安装 Android SDK / Visual Studio，亦无 macOS/Xcode 环境**，离线单测与 GitHub Actions CI 是交付质量门禁的核心支柱。
2. **核心工程栈推荐「零代码生成、原生 Dart 3、兼容双基线」路线**：实测发现 **`flutter_bloc 9.1.4`** 与 **`very_good_analysis 11.1.0`** 已硬性要求 `sdk: ^3.14.0`（本机 Dart `3.13.4` 直接冲突）；而 **`flutter_riverpod 3.5.0`**（手写 `Notifier`/`AsyncNotifier`）、**`go_router 18.2.1`**、**`dio 5.11.1`**、**`flutter_secure_storage 11.2.0`**、**`shared_preferences 2.5.6`**、**`cached_network_image 4.1.2`** 与 **`flutter_lints 6.0.0`** 全部向下兼容 Dart `3.13.4` 且支持 SwiftPM 与 AGP 9 Built-in Kotlin。搭配**纯手写 Dart 3 不可变 Model**（不引入 `freezed` / `json_serializable` / `riverpod_generator` / `build_runner`），可避免 `.g.dart`/`.freezed.dart` 产物在 `EXT:MALL` 物理裁剪、白标脱壳及 AI Agent 增量改码中制造生成滞后与黑盒依赖。
3. **国内主流原生插件已完成 SwiftPM + AGP 9 世代切换，个别旧包已停更淘汰**：实测 `pub.dev` 官方标签显示，**`fluwx 6.0.7`**（微信）、**`tobias 6.0.0`**（支付宝，注意 v6 移除了 `pubspec.yaml` 自动改 Xcode 工程的黑盒脚本）、**`sign_in_with_apple 8.2.0`**、**`mobile_scanner 7.5.1`**、**`image_picker 1.2.4`**、**`permission_handler 13.1.1`**、**`package_info_plus 10.2.2`**、**`url_launcher 6.3.3`**、**`local_auth 3.0.4`**、**`share_plus 13.3.1`** 与 **`jpush_flutter 3.6.4`** 均已通过 **`is:swiftpm-plugin`** 与 **`is:built-in-kotlin`** 双检；相反，**`alipay_kit 6.0.0`** 停更于 `2023-06-04`（pub 评分 `0/0`）应明确淘汰，**`getuiflut 0.2.42`** 仍为 `is:darwin-legacy-native-build`（触发 CocoaPods 回退），且国内 Android 推送高度耦合五家厂商通道资质、私信模板分类与冷启动 Intent 拦截，**不建议塞入开源脚手架首期必选依赖**。
4. **双应用商店合规与后端现有 `/app/**` 契约存在三处硬碰撞，须前置架构设计**：
   - **合规硬红线**：① 首次启动隐私弹窗同意前严禁初始化任何三方 SDK 或采集设备信息（工信部/国内应用市场最高频驳回项）；② iOS 若提供微信等第三方登录，Apple Guideline 4.8 **强制**对等提供 Sign in with Apple；③ Apple Guideline 5.1.1(v) 与工信部均**强制** App 内提供自助账号注销入口（且开启 Apple 登录时注销须调 Apple Token Revoke API）；④ 实物商品销售按 Apple Guideline 3.1.3(e) 必须使用微信/支付宝等外部支付而非 IAP，但虚拟/数字会员权益会触发 30% IAP 红线；⑤ 2026 年 App Store Connect 强制要求 **Xcode 26 + iOS 26 SDK** 构建上传，国内上架强制 **ICP 备案 + 工信部 APP 备案**及显著位置公示备案号。
   - **后端契约实测差距**：`ext-pay` 与 `ext-mall` 已原生支持 `PayTradeScene.APP`（`WECHAT_PAY` / `ALIPAY` / `MOCK`，且 App 支付无需小程序 `openId`），但 `ext-member` 首期仅开放 `WECHAT_MP` / `SMS` / `MOCK` 登录，**尚无 `WECHAT_APP`、`APPLE` 认证端点与自助账号注销端点**，需在下游 Grilling 明确“首期同步补齐后端接缝”或“首期 App 以短信登录先行规避 Guideline 4.8”。
5. **离线测试与 GitHub Actions CI 成本可控**：`http_mock_adapter 0.6.1` 已停更三年（`2023-11-23`），`golden_toolkit` 已在 pub.dev 正式标记 `DISCONTINUED`；推荐采用**自写极薄 `Dio` `HttpClientAdapter` 离线桩 + `flutter test`（Unit + Widget）+ 纯 Dart 后端真连契约测试（直连 `127.0.0.1:28100`）**，并在 GitHub Actions 实行**双速 CI**：`ubuntu-latest`（1× 计费）每次 PR 跑满 `dart format` / `flutter analyze` / `flutter test` / `flutter build apk --debug`；`macos-latest`（10× 计费，约 \$0.062/min）仅在 `main` 合并、发版 Tag、手动触发或改动 `ios/**` / `pubspec.*` 时按需执行 `flutter build ios --no-codesign`。

---

## 一、本机工具链基线与推荐技术栈实证对比矩阵

### 1.1 本机开发环境实测与上游 Flutter 3.x / Dart 3 基线对照

下表汇总 2026-12-26 本机终端实测结果（已脱敏本地路径与用户信息）及上游 Flutter 稳定分支最新基线对比：

| 检查项 | 本机实测基线 | 上游官方最新稳定版（2026-12） | 工程影响与基线建议 |
| :--- | :--- | :--- | :--- |
| **宿主操作系统** | Windows 11 26H2 (`windows_x64`, `locale zh-CN`) | Windows / macOS / Linux | 无法本地运行 Xcode/iOS 模拟器，iOS 编译验证必须依托 GitHub Actions `macos-latest` 或独立 macOS 真机签收 |
| **Flutter SDK** | **`3.47.5`**（`channel stable`, rev `6a19cca564`, `2026-09-17`） | **`3.50.4`**（`channel stable`, 含稳定 FFIgen/JNIgen 与 Wasm 更新） | Flutter 3.44+ 已默认启用 SwiftPM；3.47.5 与 3.50.4 在业务层 API 高度兼容，但部分最新包（如 `flutter_bloc 9.1.4`）已要求 Dart `3.14.0` |
| **Dart SDK** | **`3.13.4 (stable)`**（`2026-09-15`, DevTools `2.60.0`） | **`3.14.x`**（随 Flutter 3.50 捆绑） | 若将 `pubspec.yaml` `environment.sdk` 设为 `^3.13.0`（或 `>=3.13.0 <4.0.0`），可同时兼容本机 `3.47.5` 与上游 `3.50.x` |
| **JDK** | **OpenJDK `21.0.11+10-LTS`**（Temurin） | Android Gradle 构建要求 **Java 17+** | JDK 21 完全满足 Gradle 9.x / AGP 9.x 编译要求，无需额外降级安装 JDK 17 |
| **Android 工具链** | **未安装**（`flutter doctor` 报 `Unable to locate Android SDK`，`adb` 不在 `PATH`） | Android SDK + Platform 36 + NDK `28.2.13676358` | 本机当前无法执行 `flutter build apk` 或连接 Android 模拟器；须依赖 `ubuntu-latest` CI 编译 APK 或在开发机按需补装 Android Command-line Tools |
| **桌面/Web 工具链** | Chrome 可用（Web 预览就绪）；Visual Studio C++ 未安装 | Chrome / VS2022 | 本机仅可用于 `dart test` / `flutter test` / `flutter analyze` 及 Chrome 轻量 UI 布局预览 |
| **国内下载镜像** | 已生效：`https://storage.flutter-io.cn`（与 `pub.flutter-io.cn`） | 官方社区镜像 | 国内开发者与无代理环境下载依赖顺畅；CI（GitHub Runner）继续直连官方源 |

### 1.2 Android / iOS 原生构建基线（一手 SDK 源码核查）

以下数据直接核查自本机 Flutter `3.47.5` SDK 源码（`packages/flutter_tools/gradle/src/main/kotlin/FlutterExtension.kt`、`lib/src/android/gradle_utils.dart`、`lib/src/features.dart`、`templates/app_shared/ios.tmpl/`）并与 Flutter `3.50` 官方发布说明交叉印证：

| 平台与维度 | Flutter `3.47.5` 源码实测默认值 | Flutter `3.50.x` 演进值 | 关键工程约束与避坑提示 |
| :--- | :--- | :--- | :--- |
| **Android `minSdk`** | **`24`**（Android 7.0） | **`24`** | `gradle_utils.dart` 已通过正则硬拦截 `minSdk 16~23`，覆盖国内与海外绝大多数存量机型且完全满足现代 TLS/KeyStore 要求 |
| **Android `compileSdk` / `targetSdk`** | **`36`**（Android 16） | **`36`** | 天然高于国内主流应用商店（API 34/35 阶梯）与 Google Play 目标 API 要求；需做好 Android 13+ 通知/细粒度媒体权限与 Android 15 边到边（Edge-to-Edge）安全区适配 |
| **Android NDK** | **`28.2.13676358`** | `28.x` | **NDK r28+ 默认启用 16KB ELF 内存页对齐**，开箱满足 Google Play 面向 Android 15+ 64 位设备的 16KB 页大小硬性上架门禁 |
| **AGP / Gradle / Kotlin** | AGP **`9.1.0`** / Gradle **`9.3.1`** / KGP **`2.4.0`** / Java **`17`** | AGP `9.3.1` / Gradle `9.5.0` | **AGP 9 重大变化**：内置 Kotlin（Built-in Kotlin）成为默认行为，旧插件若在 `build.gradle` 显式 `apply plugin: 'kotlin-android'` 会触发构建崩溃；**所有引入的 Android 原生插件必须优先核验 `pub.dev` 的 `is:built-in-kotlin` 标签** |
| **iOS 最低部署版本** | **`iOS 15.0`**（`IPHONEOS_DEPLOYMENT_TARGET = 15.0`） | **`iOS 15.0`** | 较旧版教程常见的 iOS 12/13 已大幅上移，支持全现代 Swift 并发、原生隐私清单及 Sign in with Apple |
| **iOS 依赖管理器** | **Swift Package Manager（默认启用）** | **SwiftPM（默认）** | 自 Flutter `3.44` 起 `features.dart` 中 `swiftPackageManager` 在 `stable` 通道 `enabledByDefault: true`，CocoaPods 官方 trunk 进入只读冻结期；仅当某个插件缺失 `Package.swift`（如 `getuiflut`）时才会触发 CocoaPods 混合回退，增加构建风险 |
| **iOS 生命周期与上传门槛** | **`UIScene` 迁移默认启用**（`features.dart`） | Xcode 26 + iOS 26 SDK（2026 App Store Connect 强制） | `fluwx 6.x` 等涉及外链回调的原生插件必须支持 `UISceneDelegate`；2026 年上架 App Store 必须由 Xcode 26+ 与 iOS 26 SDK 编译 |

### 1.3 核心工程技术栈实证对比矩阵

> 下表全部版本号、发布日期、SDK 约束与 30 天下载量均实测采自 `pub.dev` 官方元数据接口（采集日：`2026-12-26`）。

#### A. 状态管理方案对比

| 候选方案 | 最新版本（发布日） | SDK 约束 | pub 评分 / 30日下载 | 优势 | 劣势与本仓适配评估 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **`flutter_riverpod`（手写 `Notifier` / `AsyncNotifier`）** | **`3.5.0`** (`2026-11-06`) | `sdk: ^3.12.0`<br>`flutter: >=3.0.0` | `140/160` / `507 万` (`dash-overflow.net`) | 零 `BuildContext` 耦合、支持细粒度 `select`、原生 `ProviderContainer.test` 与 `overrideWith` 极利离线测试；Riverpod 3 新增 `Ref.mounted` 与暂停监听；**兼容本机 Dart 3.13.4** | Riverpod 3 默认开启异步失败**指数退避自动重试**（`retry`），须在 `ProviderScope(retry: (count, err) => null)` 显式关闭全局盲目重试，避免与 `Dio` 业务错码或鉴权拦截叠加重发 |
| **`flutter_riverpod` + `riverpod_generator`** | `4.0.10` + `build_runner 2.17.2` (`2026-11-06` / `12-16`) | `sdk: ^3.12.0` | `130/160` / `136 万` | 语法略简，支持参数化 `family` 语法糖 | 引入 `build_runner` 代码生成链路与 `.g.dart` 产物；白标改包名/物理裁剪 `EXT:MALL` 或 AI Agent 局部编辑后必须重跑生成，极易出现源码与生成物漂移 |
| **`flutter_bloc`** | `9.1.4` (`2026-12-17`) | **`sdk: ^3.14.0`** | `160/160` / `269 万` (`bloclibrary.dev`, Fav) | 严格 Event→State 单向流、大型传统团队熟悉、文档完善 | **最新版硬要求 Dart `3.14.0`**（本机 Dart `3.13.4` 无法直接解析最新版，须锁旧小版）；常规 C 端表单/分页/切租户清态样板代码量显著高于手写 Riverpod |
| **`provider`** | `6.1.6` (`2026-12-11`) | `>=3.0.0 <4.0.0` | `160/160` / `183 万` (`dash-overflow.net`, Fav) | 极简、`ChangeNotifier` 门槛低 | 强依赖 `BuildContext` 与 Widget 树层级，跨 Provider 组合（如租户切换驱动会话、购物车、缓存联动清态）易退化为 `ProxyProvider` 嵌套地狱，已由同一作者推荐向 Riverpod 演进 |

- **选型建议**：推荐 **`flutter_riverpod ^3.5.0` 纯手写 `Notifier` / `AsyncNotifier`（零 `riverpod_generator`）**。其单文件自包含、静态类型透明、`ProviderContainer.test` 零 Widget 树单测特性，最贴合 `ateng-solid`「AI Agent 友好维护 + `EXT:MALL` 物理围栏裁剪 + 类似 `ateng-solid-mp` `session-hooks` 的切租户联动清态」架构目标。

#### B. 声明式路由与动态 4/2 Tab 架构 (`go_router`)

| 维度 | `go_router 18.2.1` (`2026-12-15`, `flutter.dev`, Fav, `650 万/30d`, `sdk: ^3.12.0`, `flutter: >=3.44.0`) 实证分析 |
| :--- | :--- |
| **动态 4/2 Tab 核查（`StatefulShellRoute` 关键坑点）** | `ateng-solid-app` 需像 `ateng-solid-mp` 一样同时支持「商城开启 4 Tab（首页/分类/购物车/我的）」与「`mallEnabled=false` 或物理裁剪后 2 Tab（首页/我的）」。**实证坑点**：`StatefulShellRoute.indexedStack` 内部在首次构建时缓存 `_branchLocations` 与分支导航器索引，**严禁在运行时直接变异已有 `GoRouter` 的 `branches` 列表**，否则会触发索引越界或分支状态错乱。 |
| **两种稳定落地解法** | 1. **编译/裁剪期物理围栏 + 运行期稳定分支（推荐）**：以 `// === EXT:MALL:START/END ===` 围栏包裹 `category`/`cart` 两个 `StatefulShellBranch`（物理裁剪后仅剩 2 个静态分支）；未裁剪状态下，`StatefulShellBranch` 默认懒加载，可静态预定义 4 分支并固定 `GlobalKey<NavigatorState>`，由自定义底栏组件按 `bootConfig.mallEnabled` 过滤显示 4 项或 2 项并映射到真实分支索引，同时在 `redirect` 中将 `mallEnabled == false` 时对 `/category`、`/cart`、`/mall/**` 的直达访问重定向回 `/home`。<br>2. **运行期动态重构备选**：使用 `GoRouter.routingConfig(routingConfig: ValueNotifier<RoutingConfig>)` 并在更新时**严格复用每个保留分支的同一个 `navigatorKey`**（避免生成新 `GlobalKey` 导致栈清空）。 |
| **`redirect` 登录守卫与防嵌套回跳** | 将 `GoRouter` 通过 Riverpod Provider 构造（注意用 `refreshListenable` 桥接鉴权/引导态变化，**切忌直接 `ref.watch(authProvider)` 导致每次状态刷新重建整个 `GoRouter` 实例**）；未登录访问受保护路径时重定向 `/login?redirect=<encoded>`，与 `ateng-solid-mp` 保持一致的防嵌套回跳白名单校验。 |
| **App Links / Universal Links 深度链接** | Flutter 3.27+ 与 `go_router` 原生接管深度链接，无需额外引入 `app_links` 插件（若引入第三方深度链接插件则必须显式关闭 `flutter_deeplinking_enabled=false` / `FlutterDeepLinkingEnabled=false` 防冲突）。Android 侧须在 `AndroidManifest.xml` 配置 `android:autoVerify="true"` 并在域名托管 `/.well-known/assetlinks.json`；iOS 侧须在 `Runner.entitlements` 声明 `applinks:<domain>` 并托管无后缀 `/.well-known/apple-app-site-association`（AASA），且**该 Universal Link 域名同时也是微信 `fluwx` iOS 跳转与回调的硬前提**。 |

#### C. 网络层、数据模型与代码生成取舍

| 层次 | 方案对比与实测版本 | 针对本仓场景（白标脱壳 + `EXT:MALL` 裁剪 + AI Agent 维护）的深度评估 |
| :--- | :--- | :--- |
| **HTTP 客户端** | **`dio 5.11.1`** (`2026-09-04`, `160/160`, `613 万/30d`, `sdk: >=2.18.0 <4.0.0`) | 事实标准，支持 `QueuedInterceptorsWrapper` / `Interceptor`、`FormData` 分片与进度回调（适配头像 `<= 2MB` 与售后私有凭证 `<= 5MB` 直传）、`CancelToken` 及自定义 `HttpClientAdapter`（支持零依赖离线单测）。需自建极薄拦截链：自动注入 `satoken-app`、`X-Tenant-Id`、App 客户端标识头；统一解包后端 `Result<T>` 信封（`code == 200`）；对 `401` / `101005`（租户停用）执行单飞清态与登出重定向。 |
| **数据模型：手写不可变 Dart 3 Model（推荐）** | **零第三方依赖**（原生 Dart 3 `final class`、`const` 构造、`fromJson`/`toJson`/`copyWith`、`sealed class` 状态联合类型） | **强烈推荐**。结合本仓 `/app/**` 仅约 40 余个强类型契约（见 `../../../ateng-solid-mp/README.md`）：① **零 `build_runner` 耗时与生成冲突**，AI Agent 修改任意字段单步完成并即刻过 `flutter analyze`；② **白标与 `EXT:MALL` 裁剪绝对干净**，物理删除 `lib/features/mall/` 即可无残留编译，不会留下失效 `.g.dart` / `.freezed.dart` 引用；③ **零依赖冲突**，规避 `analyzer` / `source_gen` / `build_runner` 在大版本升级时的经典依赖死锁；④ **定点金额与雪花 ID 安全显式可控**，手写解析可直接将雪花 `id` 强制 `toString()`、金额以定点数/字符串防 `double` 浮点漂移，100% 对齐 `../../agents/contracts.md`。 |
| **数据模型：代码生成路线（备选）** | `freezed 4.0.3` (`2026-10-18`, `sdk: >=3.13.0`) + `json_serializable 6.15.2` (`2026-10-21`) + `build_runner 2.17.2` (`2026-12-16`) | 适合超百个复杂嵌套模型的纯业务项目，自动生成值相等性（`==`/`hashCode`）与深拷贝；但对开源脚手架引入显著构建税、`git diff` 噪声以及 `scripts/customize` 脱壳后的二次构建门槛（注：Dart 官方 Macros 特性早已搁置，目前代码生成仍强依赖 `build_runner`）。 |

#### D. 安全存储与非敏感持久化

| 插件 | 实测版本（发布日） | SwiftPM / AGP 9 实测 | 职责边界与核心坑点 |
| :--- | :--- | :--- | :--- |
| **`flutter_secure_storage`** | **`11.2.0`** (`2026-09-16`, `160/160`, `766 万/30d`, `steenbakker.dev`) | `is:swiftpm-plugin`<br>`is:built-in-kotlin` | **专责存储 `satoken-app` 等高敏会话凭据**。<br>• **v10→v11 重大变更**：彻底移除旧 `RSA_ECB_PKCS1Padding`、`AES_CBC_PKCS7Padding` 及废弃的 `AndroidOptions.encryptedSharedPreferences`（原 Jetpack Security 已弃用），新项目直接采用 v11 默认 `RSA_OAEP` + `AES_GCM` 与自研安全存储，无历史迁移包袱。<br>• **两大实操必防坑**：① Android 用户清除/重置系统锁屏 PIN 或 KeyStore 损坏时会抛出 `BadDecrypt`/`CryptoOperationException`，封装层**必须 `try/catch` 并在解密异常时清空损坏键降级为未登录态**，严禁导致冷启动闪退；② **iOS Keychain 数据在卸载 App 后默认残留**，重装后须结合 `shared_preferences` 首次运行标记自动清理残留旧 `satoken-app` Token，避免跨安装脏会话。 |
| **`shared_preferences`** | **`2.5.6`** (`2026-10-06`, `150/160`, `1090 万/30d`, `flutter.dev`, Fav) | `is:swiftpm-plugin`<br>`is:built-in-kotlin` | **专责非敏感配置**：隐私协议已同意标记、当前租户 ID、主题模式（Light/Dark/System）、语言偏好、首次安装标记。<br>• **API 演进**：新工程优先采用新版 **`SharedPreferencesAsync`** 或 **`SharedPreferencesWithCache`**（Android 底层切换至 Jetpack DataStore，避免旧 `SharedPreferences.getInstance()` 同步缓存一致性与多 Isolate 读写坑），且所有键名统一挂载 `BrandConfig.storagePrefix` 命名空间前缀。 |

#### E. 主题令牌、图片缓存、国际化与静态分析

| 能力领域 | 推荐方案与实测版本 | 落地细节与踩坑警示 |
| :--- | :--- | :--- |
| **主题与视觉令牌** | **Material 3 `ThemeData` + 自定义 `ThemeExtension<SolidThemeTokens>`** | 承接 `../prd/design-system.md` 与 `../../../ateng-solid-mp/src/config/brand.ts` 视觉基因（Light 主色 `#1D4ED8`、画布 `#F6F7F9`、卡片 `#FFFFFF`、价格/危险 `#DC2626`、成功 `#047857`、警示 `#92400E`、主墨 `#0F172A`、次要 `#475569`；Dark 主色 `#3B82F6`、画布 `#0B0F17`、卡片 `#111827`）。**关键坑点**：**切勿裸用 `ColorScheme.fromSeed(seedColor: Color(0xFF1D4ED8))` 直接上屏**——Material 3 HCT 色调映射算法会降低高饱和钴蓝纯度，导致主按钮发灰发暗；正确做法是以 `fromSeed` 生成完整辅助色阶后，**显式 `.copyWith(primary: ..., surface: ..., error: ...)` 锁死品牌主色与中性面色**，并将 `primarySoft`、`price`、`success`、`warning`、`border`、`radius` 与等宽数字样式（`FontFeature.tabularFigures()`）沉淀于 `ThemeExtension<SolidThemeTokens>` 与单源 `BrandConfig`。 |
| **图片加载与磁盘缓存** | **`cached_network_image 4.1.2`** (`2026-12-16`, `150/160`, `438 万/30d`, `baseflow.com`, `sdk: ^3.12.0`, `flutter: >=3.44.0`) | 成熟稳定。**针对本仓业务的关键避坑**：`ext-mall` 售后凭证图片读侧签发的是 **2 小时动态预签名 URL**（含不断变化的签名查询参数），若直接以完整 URL 为缓存键将导致缓存命中率归零与磁盘膨胀；封装通用 `SolidNetworkImage` 时须对含签名参数的私有链接支持显式传入去查询参数的稳定 `cacheKey`，并统一设置 `memCacheWidth` 防止商品详情长图 OOM。 |
| **国际化 (`i18n`)** | **官方 `flutter_localizations` + `gen-l10n` + `intl 0.20.3`** (`2026-06-25`, `sdk: ^3.9.0`) **vs 轻量纯 Dart 词典** | **2025–2026 重大变更**：Flutter 已**彻底移除虚拟合成包 `package:flutter_gen`**，`l10n.yaml` 中严禁再写 `synthetic-package: true`（会直接报错），官方 `flutter gen-l10n` 直接将 `app_localizations.dart` 输出至 `lib/l10n/`。若首期仅中文且追求零生成物，可保留 `flutter_localizations`（保障系统日期/复制粘贴弹窗为中文）配合轻量纯 Dart `AppStrings`；若明确规划双语/多语言脚手架能力，则直接采用新版非合成包 `gen-l10n`（ARB 源文件 + `lib/l10n/` 落盘）。 |
| **静态 Lint 规范** | **`flutter_lints 6.0.0`** (`2025-05-27`, `sdk: ^3.8.0`) | 对比 `very_good_analysis 11.1.0`（硬要求 `sdk: ^3.14.0` 且强迫每条公开成员写英文风格注释、规则过密易制造噪音），推荐以 **`flutter_lints ^6.0.0`** 为基底，在 `analysis_options.yaml` 显式叠加企业级严格项（`strict-casts: true`、`strict-inference: true`、`strict-raw-types: true`、`unawaited_futures`、`prefer_const_constructors`、`cancel_subscriptions`）。 |

---

## 二、国内原生插件成熟度与 Android/iOS 商店合规硬红线清单

### 2.1 国内双端原生插件生态一手实测矩阵

> 全部版本、发布日期、评分、30 天下载量、`is:swiftpm-plugin`（iOS SwiftPM 原生支持）与 `is:built-in-kotlin`（Android AGP 9 内置 Kotlin 兼容）标签均实测来自 `pub.dev` 官方接口（`2026-12-26`）。

| 能力域 | 插件包名 | 最新版本（发布日） | 发布者 / pub评分 / 30日下载 | SwiftPM 实测 | AGP 9 Kotlin 实测 | 成熟度与核心兼容坑点 | 本仓建议定位 |
| :--- | :--- | :--- | :--- | :---: | :---: | :--- | :--- |
| **微信登录 / 支付 / 分享** | **`fluwx`** | **`6.0.7`** (`2026-12-15`) | `openflutter.dev`<br>`145/160` · `2.96 万` | ✅ `swiftpm-plugin` | ✅ `built-in-kotlin` | **活跃维护**。v6 已迁 SwiftPM、`UISceneDelegate` 与 Android KTS。**坑点**：① iOS 强制要求配置真实 HTTPS Universal Link 且须与微信开放平台登记完全一致；② 严禁在隐私协议同意前调用 `registerApi`；③ 需在微信开放平台申请**移动应用（AppID）**而非复用小程序 AppID。 | **可选原生适配器**（受 `EXT:MALL` 或认证配置开关控制，默认提供协议抽象 + 非生产 Mock） |
| **支付宝支付 / 授权** | **`tobias`** | **`6.0.0`** (`2026-11-03`) | `openflutter.dev`<br>`130/160` · `9305` | ✅ `swiftpm-plugin` | ✅ `built-in-kotlin` | **活跃维护**（要求 `sdk: ^3.13.0`, `flutter: >=3.47.0`）。**v6 破坏性变更**：移除 `pod install` 自动改 Xcode 工程及 `pubspec.yaml` `url_scheme`/`no_utdid` 黑盒配置，改为显式在原生 `Info.plist` / `AppDelegate` 手动维护 URL Scheme 回调。 | **推荐支付宝唯一选型**（按 `PayChannelAdapter` 适配器封装并受 `EXT:MALL` 围栏控制） |
| **支付宝支付（备选对比）** | ~~`alipay_kit`~~ | `6.0.0` (`2023-06-04`) | `rxreader.com`<br>**`0/0`** · `724` | ❌ 未适配 | ❌ 未适配 | **事实停更超过 3.5 年**，pub.dev 评分归零、无 SwiftPM 与 AGP 9 适配，社区已碎片化。 | **明确淘汰** |
| **Apple 登录** | **`sign_in_with_apple`** | **`8.2.0`** (`2026-08-27`) | `aboutyou.com` (Fav)<br>`140/160` · `221 万` | ✅ `swiftpm-plugin` | ✅ `built-in-kotlin` | **高度成熟**。v8 移除插件级 KGP 声明并迁 SwiftPM。**坑点**：① Apple **仅在用户首次授权时返回 `email`/`givenName`/`familyName`**，后续登录恒为 `null`，服务端必须首次落盘并始终以稳定的 `sub`（`userIdentifier`）作为唯一身份锚点；② 须配合服务端保留刷新凭据以支持注销时调用 Apple Revoke API。 | **条件必选**（只要 iOS 端开启微信等任意三方登录，则强制对等接入） |
| **原生扫码** | **`mobile_scanner`** | **`7.5.1`** (`2026-12-12`) | `steenbakker.dev`<br>`160/160` · `293 万` | ✅ `swiftpm-plugin` | ✅ `built-in-kotlin` | **高度活跃**。底层采用 Android CameraX + MLKit / iOS Vision + AVFoundation，性能远超已老化归档的 `qr_code_scanner`。**坑点**：Android 默认绑定 MLKit（依赖 GMS 或内嵌模型增加约 3~5MB APK 体积；面向国内无 GMS 机型务必选用 bundled 模式避免首次扫码在线下载模型失败）。 | **按需接入**（扫码切门店/商品直达场景复用 `scene` 协议） |
| **图片选择与拍照** | **`image_picker`** | **`1.2.4`** (`2026-10-06`) | `flutter.dev`<br>`150/160` · `721 万` | ✅ `swiftpm-plugin` | ✅ `built-in-kotlin` | **官方一等公民**。Android 13+ 自动优先调用系统 Photo Picker（**无需申请 `READ_MEDIA_IMAGES` 敏感权限**，大幅降低应用商店过审阻力）；iOS 底层调用 `PHPickerViewController`，须声明 `NSCameraUsageDescription` / `NSPhotoLibraryUsageDescription`。 | **核心必选**（会员头像与售后 6 张凭证图上传） |
| **动态权限治理** | **`permission_handler`** | **`13.1.1`** (`2026-12-07`) | `baseflow.com`<br>`160/160` · `462 万` | ✅ `swiftpm-plugin` | ✅ `built-in-kotlin` | **行业标准**。**坑点**：① iOS 须在 `Podfile` 或 SwiftPM 宏配置中**按需开启对应权限编译宏**（默认全关，防止未用权限触碰 App Store 审核拒审）；② 国内应用商店要求**申请相机/相册/通知权限前先向用户说明用途（用途弹窗）**，拒绝后不可循环弹窗强索权，仅在用户主动重触时引导跳转系统设置页。 | **核心必选**（统一权限引导与用途说明壳） |
| **应用版本与包元信息** | **`package_info_plus`** | **`10.2.2`** (`2026-10-02`) | `fluttercommunity.dev` (Fav)<br>`150/160` · `889 万` | ✅ `swiftpm-plugin` | ✅ `built-in-kotlin` | **官方优选**，零特殊权限，稳定读取 `version` / `buildNumber` / `packageName`，用于“关于我们”展示、请求头版本上报及更新比对。 | **核心必选** |
| **外链跳转与商店更新** | **`url_launcher`** | **`6.3.3`** (`2026-10-03`) | `flutter.dev` (Fav)<br>`150/160` · `1164 万` | ✅ `swiftpm-plugin` | ✅ `built-in-kotlin` | **官方优选**。用于打开工信部备案查询页、跳转应用商店更新（App Store `itms-apps://` / 国内商店 `market://`）、拨打客服电话。**坑点**：Android 11+ 使用 `canLaunchUrl` 须在 `AndroidManifest.xml` `<queries>` 声明目标 Scheme；**切忌绕过国内应用商店私自热更/弹窗强制下载 APK**（小米/华为/OPPO 等商店审核明令禁止违规自更新）。 | **核心必选** |
| **生物识别认证** | **`local_auth`** | **`3.0.4`** (`2026-12-16`) | `flutter.dev`<br>`150/160` · `243 万` | ✅ `swiftpm-plugin` | ✅ `built-in-kotlin` | **官方维护**。**坑点**：Android 要求 `MainActivity` 继承 `FlutterFragmentActivity`（而非默认 `FlutterActivity`）；iOS 须在 `Info.plist` 声明 `NSFaceIDUsageDescription`。 | **按需可选**（纯 C 端通用骨架非刚需，可留扩展位） |
| **系统原生分享** | **`share_plus`** | **`13.3.1`** (`2026-10-02`) | `fluttercommunity.dev` (Fav)<br>`140/160` · `655 万` | ✅ `swiftpm-plugin` | ✅ `built-in-kotlin` | **官方优选**，调用系统分享面板（零第三方 SDK 隐私负担）。**坑点**：iPad 端必须传入 `sharePositionOrigin` 锚点矩形，否则调用即崩溃（App Store 审核常用 iPad 兼容模式复测）。 | **核心必选**（替代重型三方分享 SDK，零隐私债） |
| **消息推送：极光推送** | **`jpush_flutter`** | **`3.6.4`** (`2026-11-19`) | 无认证发布者<br>`120/160` · `1.27 万` | ✅ `swiftpm-plugin` | ✅ `built-in-kotlin` | **国内老牌聚合推送**，已跟进 SwiftPM 与 AGP 9。**核心痛点**：① 免费版通道 QPS 与厂商通道支持受限；② 必须显式在隐私同意后调用合规接口再 `setup`，并排查 Manifest 自动初始化组件；③ 厂商插件版本须与核心 SDK 严丝合缝，否则离线杀进程后收不到厂商 Token。 | **明确裁出首期骨架**（详见“国内 Android 消息推送专项痛点”小节） |
| **消息推送：个推** | **`getuiflut`** | **`0.2.42`** (`2026-11-09`) | `getui.com`<br>`130/160` · `1920` | ⚠️ **`darwin-legacy-native-build`** | ✅ `built-in-kotlin` | **尚未迁移 SwiftPM**，引入会强制将整个 iOS 工程拖回 CocoaPods 混合模式；国内通道稳定性尚可，同样面临厂商分类与隐私延迟初始化改造。 | **不推荐纳入首期骨架** |
| **消息推送：FCM / UniPush** | `firebase_messaging 17.2.0` (`2026-12-14`, Fav) / UniPush | `17.2.0` (`521 万/30d`) | `firebase.google.com` | ✅ `swiftpm-plugin` | ✅ `built-in-kotlin` | **FCM**：海外一等公民，但国内无 GMS 国行 Android 手机完全不可用，无法离线唤醒。<br>**UniPush**：强绑定 DCloud/uniCloud 生态，不适用于纯 Flutter + 自研 Java 后端架构。 | **海外可选 FCM；国内脚手架首期不绑定任何推送 SDK** |

#### 国内 Android 消息推送专项痛点与架构裁决建议

2025–2026 年国内 Android 厂商（华为、小米、OPPO、vivo、荣耀）推送治理已进入强监管周期，带来四项不可忽视的工程与资质成本：
1. **消息分类与“私信模板”强管控**：小米、vivo 等要求严格区分「系统/服务消息」与「运营消息」并完成私信模板审核；vivo 自 2025 年起对非官方商店安装的应用默认关闭运营消息权限，未备案资质直接流控或折叠拦截。
2. **多厂商后台资质与签名强耦合**：五家厂商均需独立企业实名认证、包名绑定、正式签名 SHA-256 指纹与回执回调域名，开源脚手架在无商业主体与正式签名下无法开箱闭环。
3. **杀进程冷启动 Intent 传参丢失**：厂商离线通知由系统托管拉起 `MainActivity`，若原生层未在 `onCreate`/`onNewIntent` 缓存 Intent Extra 待 Flutter 引擎就绪后交付，点击通知将丢失路由参数。
4. **合规雷区与包体积膨胀**：聚合 5~6 家厂商 AAR 显著增大包体并引入 ProGuard/Manifest 合并冲突，且极易因隐私同意前自启被应用市场驳回。

**结论**：`ateng-solid-app` 首期骨架**严禁强绑定 `jpush_flutter` / `getuiflut` / `firebase_messaging`**，仅在客户端预留统一的深度链接路由解析入口（Deep Link Handler）与抽象 `PushBridge` 接口；站内通知消费现有 `/app/**` 轮询/下拉刷新，待商业二开方根据实际发行地区与主体资质按需挂载极光或 FCM。

---

### 2.2 后端现有 `/app/**` 契约对原生 App 的就绪度实测

核查本工作区后端真源（`../../../ateng-solid-server/`）可知，第三阶段为小程序落地的 C 端双层扩展已为 `ateng-solid-app` 铺平了约 80% 的地基，但存在 **3 项与原生 App 合规及业务直接冲突的后端缺口**：

| 契约模块 | 现有后端一手源码事实 | 对 `ateng-solid-app` 的直接影响 |
| :--- | :--- | :--- |
| **支付体系（`ext-pay` + `ext-mall`）** | `PayTradeScene` 已内置 **`APP`**（`PayGatewayServiceImpl.java#L938` 映射 `PayTradeType.APP`）；`MallOrderPayService.java#L264` 仅对 `WECHAT_PAY + JSAPI` 强校验 `openId`，**`WECHAT_PAY + APP` 与 `ALIPAY + APP` 可直接复用 `POST /app/mall/orders/{orderNo}/pay` 下单且无需小程序 `openId`**；非生产环境可直接调用 `POST /app/mall/orders/{orderNo}/mock-pay` 穿透真实 HMAC 回调闭环。 | **高度就绪**。仅需确认 `ext-pay` 返回的 `PayUnifiedOrderResult.clientPayParams` 中 `WECHAT_PAY + APP`（`appid`/`partnerid`/`prepayid`/`package`/`noncestr`/`timestamp`/`sign`）与 `ALIPAY + APP`（`orderString`）字段结构与 `fluwx` / `tobias` 入参 1:1 对齐。 |
| **认证与终端应用（`ext-member`）** | `MemberAuthController` 当前提供 7 端点（`boot-config` / `tenants` / `wx-mp/login` / `sms/send` / `sms/login` / `mock/login` / `logout`）；`ExtMemberIdentity.java#L41` 注释已预留 `WECHAT_MP / WECHAT_APP / APPLE / ALIPAY_MP`，但 `ExtMemberClient` 与 `MemberTenantRouteResolver` 首期仅放行 **`WECHAT_MP`**；`MemberBootConfigDTO` 仅含 `wechatMpEnabled`/`smsLoginEnabled`/`mallEnabled`/`mockLoginEnabled`/`publicTenantListEnabled`；`RemoteMemberAuthServiceImpl` 设备类型常量仅列 `MP-WEIXIN`/`H5`/`MOCK`。 | **存在增量接缝**：① 短信登录 + 非生产 Mock 登录已可直接复用；② 若 App 首期需支持**微信 App 登录**或 **Sign in with Apple**，须在 `ext-member` 增量扩展 `WECHAT_APP` / `APPLE` 客户端渠道与登录端点，并在 `boot-config` 返回能力位与 `ANDROID` / `IOS` 设备标识。 |
| **自助账号注销（`ext-member`）** | `Spec 11A` 第 1.3 节将“C 端自助注销账号”显式列为第三阶段非目标，后端当前**无任何会员自助注销端点**。 | **双商店上架硬阻塞项**：Apple Guideline 5.1.1(v) 与工信部合规均强制要求 App 内可直接发起账号注销；若 `ateng-solid-app` 定位为“可过审原生 App 脚手架”，必须在后端补齐受控注销闭环（含在途订单/售后前置拦截校验、会员匿名化/状态收口、全设备踢下线与 Apple 令牌吊销钩子）。 |

---

### 2.3 Apple App Store 与国内 Android 应用商店/工信部合规硬红线清单

| 合规维度 | 监管 / 商店条款真源 | 强制红线要求 | `ateng-solid-app` 脚手架必建架构防线 |
| :--- | :--- | :--- | :--- |
| **1. 首次启动隐私弹窗与 SDK 延迟初始化** | 工信部 164 号文 / 26 号文、华为/小米/OPPO/vivo/应用宝隐私合规检测 | ① 首次启动须在主界面及业务请求前弹出完整《用户协议》与《隐私政策》摘要及全文链接；② **“同意”与“不同意/仅浏览”按钮须同等显著**，拒绝后不得强制闪退，应提供基本浏览或友好退出引导；③ **用户点击同意前严禁初始化任何三方 SDK、严禁读取设备标识（OAID/Android ID/应用列表）或静默上报**。 | 将应用启动拆分为 **`PrivacyGate`（冷启动无 SDK 态）→ `AppBootstrap`（同意后延迟初始化态）** 两阶段；仅当持久化 `privacyConsentAccepted == true` 时才执行 `fluwx.registerApi`、网络统计或未来推送 SDK 初始化；同步在“关于/设置”内置《第三方 SDK 共享清单》静态页。 |
| **2. 第三方登录与 Sign in with Apple 对等** | Apple App Store Review Guidelines **4.8** | 若 iOS App 集成了任意第三方/社交登录（如微信登录）作为主账号体系入口，**必须对等提供 Sign in with Apple**；若仅提供自有手机号短信登录（或企业内部账号），则不触发 Guideline 4.8。 | 提供清晰的**登录渠道矩阵门控**：在 `boot-config` 控制下，若 iOS 端启用微信登录，UI 层硬约束同步展示官方样式的 Sign in with Apple 按钮；并由后端按 Apple 官方规范在账号注销时调用 REST Revoke API。 |
| **3. App 内自助账号注销** | Apple Guideline **5.1.1(v)**；工信部《进一步提升移动互联网应用服务能力的通知》 | 凡支持 App 内注册/创建账号的应用，必须在设置页清晰提供**在线自助注销入口**；不得仅做“停用/退出”，不得设不合理人工障碍，须在合理期限内完成数据删除或匿名化。 | 在“我的 → 设置 → 账号与安全”内建**自助注销向导页**（二次风险确认 + 校验无未完结订单/在途售后 + 调用后端注销端点 + 立即清空 `flutter_secure_storage` 与本地状态返回游客态）。 |
| **4. 实物商品支付 vs 数字商品 IAP 边界** | Apple Guideline **3.1.1** & **3.1.3(e)** | **实物商品与线下服务**（如本仓 `ext-mall` 配送类商品）**禁止走 Apple IAP**，合法使用微信支付 / 支付宝 / Apple Pay；但若下游二次开发扩展为**虚拟会员 VIP、电子课程、站内积分/代币解锁**等 App 内消费数字内容，则强制走 Apple IAP（30% 抽成）。 | 在 `ateng-solid-app` 文档与 `ext-mall` 示范商品种子中明确约束**仅承载实物履约商品**，收银台不出现任何引导至外部网页购买虚拟会员的文案或按钮，避免触发 3.1.1 拒审。 |
| **5. 隐私清单、权限文案与 iPad 兼容** | Apple `PrivacyInfo.xcprivacy` 规范；Android 权限最小化原则 | ① iOS 工程及所有三方 SDK 须含合法 `PrivacyInfo.xcprivacy`（声明 `NSPrivacyAccessedAPITypes` 如 `UserDefaults` 的 `CA92.1` 原因码）；② 所有 `Info.plist` 权限描述须具象说明业务场景（如“用于上传会员头像与售后凭证图片”），禁止空洞模板句；③ 申请系统权限前须展示业务用途说明浮层（国内 Android 商店硬查）；④ `share_plus` 等浮层兼容 iPad 坐标锚点。 | 建仓即内置合规 `ios/Runner/PrivacyInfo.xcprivacy` 模板与中英文具象 `Info.plist` 权限描述；所有权限申请统一收敛至 `PermissionService` 先弹用途说明再调 `permission_handler`。 |
| **6. 备案公示、目标 API 与架构门槛** | 工信部《开展移动互联网应用程序备案工作的通知》；金标联盟（小米/OPPO/vivo）与华为规范；Google Play / App Store 2026 门槛 | ① 国内上架必须完成**域名 ICP 备案 + 工信部 APP 备案**，且须在“关于我们”显著公示备案号并支持跳转工信部备案查询页；② Android 仅交付 **64 位（`arm64-v8a`）**、满足 API 34/35+（本基线默认 `targetSdk = 36`）及 **16KB 内存页对齐（NDK r28+）**；③ 禁止违规应用内静默热更新/非商店强跳下载 APK；④ 2026 年 App Store 提交强制 **Xcode 26 + iOS 26 SDK**。 | 在 `BrandConfig` 中预留可选 `icpRecordNo` / `icpQueryUrl` 槽位并在“关于我们”页面自动渲染可点击备案号；Android Release 默认开启 `abiFilters` 覆盖 `arm64-v8a` 并严禁引入非官方静默更新插件。 |

---

## 三、离线测试、本地联调与 GitHub Actions CI/CD 可行性方案

### 3.1 无真机 / 无 Android SDK 下的分层离线测试矩阵

针对本机（Windows 11，无 Android SDK、无 macOS/Xcode）与开源贡献者低门槛验证诉求，建立四层渐进式验证体系：

| 验证层级 | 运行环境 | 核心工具与方式 | 覆盖目标与关键实践 |
| :--- | :--- | :--- | :--- |
| **L1 · 纯 Dart 领域与状态单测** | 任意 OS（零模拟器、毫秒级） | `flutter test` + **`ProviderContainer.test`**（Riverpod 3 内置自动释放） | 覆盖 `BrandConfig`、定点金额/倒计时格式化、SKU 规格矩阵状态机、`scene` 短链解析、切门店清态（`Tenant`→`Auth`→`Cart` 联动）、`EXT:MALL` 裁剪开关行为、防跳价/防重下单编排。 |
| **L2 · 传输层与页面 Widget 离线测试** | 任意 OS（Headless Skia/Impeller Test Engine） | `flutter test` + **自写极薄 `Dio` `HttpClientAdapter` 离线桩** | **不引入 `http_mock_adapter`**（实测 `0.6.1` 已停更于 `2023-11-23`）。自写约 60 行纯 Dart `StubHttpClientAdapter implements HttpClientAdapter`（支持按 `method + path` 匹配响应 JSON、校验请求头 `satoken-app`/`X-Tenant-Id`、模拟网络超时与 `401`/`101005`/`128023` 错码），驱动完整 `ProviderScope` + `GoRouter` + 关键页面 `WidgetTester` 交互断言（如隐私弹窗拒绝不闪退、登录守卫回跳、4/2 Tab 切换、商城下单表单校验）。 |
| **L3 · 视觉回归（Golden Test）取舍** | 仅建议锁定单一 Linux 容器或推迟 | `matchesGoldenFile` / **`alchemist 0.15.0`**（注：**`golden_toolkit`** 已在 pub.dev 标记 **`DISCONTINUED`**，严禁选用） | **跨平台字体漂移坑点**：Windows / macOS / Linux 的字体光栅化与抗锯齿引擎存在亚像素级差异，且默认测试环境以 Ahem 占位方块字体替代中文字体；本地 Windows/macOS 生成的 Golden 图在 GitHub Linux Runner 上几乎必然误报失败。**建议首期不引入跨 OS 像素级 Golden 门禁**，优先以 L2 语义 Widget 断言（文案、可见性、主题令牌色值、布局无溢出 `FlutterError.onError`）守卫质量；若后续引入 Golden，须锁定 `alchemist` + 显式加载开源中文字体或统一由 Linux Docker 生成基线并配置 `LocalFileComparator` 容差。 |
| **L4 · 本地真实后端真连契约测试** | 本机 Windows（零模拟器！）直连本地 `127.0.0.1:28100` | 独立 Tag 的纯 Dart 集成测试套件（如 `flutter test --tags live-backend`） | **无真机闭环杀手锏**：直接启动本工作区 `ateng-solid-server` 单体（`127.0.0.1:28100`）或 Cloud 网关（`127.0.0.1:28100`），通过纯 Dart HTTP 测试驱动 `ateng-solid-app` 真实 `ApiClient` 与 Repository，完整跑通 `boot-config` → `mock/login` 签发 `satoken-app` → `member/profile` → `mall/public/*` → 加购 → 预览下单 → `mock-pay` 穿透真实 HMAC 回调 → 确认收货/售后全链路，**无需安装 Android 模拟器即可完成真实端-服协议 1:1 联调验真**！ |

### 3.2 宿主机本地后端联调网络拓扑（`127.0.0.1:28100`）

配合本工作区 `scripts/solid.sh` 默认后端端口（单体与 Cloud 网关统一暴露 `28100`），不同运行载体访问本地后端的地址与安全边界如下：

| 调试运行载体 | 本地后端 `API_BASE_URL` 配置 | 关键网络与安全配置注意点 |
| :--- | :--- | :--- |
| **纯 Dart 契约测试 / Chrome Web 轻量布局预览** | `http://127.0.0.1:28100` | 若使用 `flutter run -d chrome` 做快速 UI 调试，后端须确认 CORS 允许本地调试源，且客户端抽象层须隔离 `dart:io`（避免 Web 编译报错）。 |
| **Android 模拟器（AVD）** | **`http://10.0.2.2:28100`** | Android 9+ 默认禁止明文 HTTP：须在 **`android/app/src/debug/res/xml/network_security_config.xml`** 中**仅对 `debug` 构建变体**放行 `10.0.2.2` 与 `127.0.0.1` 的 `cleartextTrafficPermitted="true"`，**严禁在 `main/AndroidManifest.xml` 全局开启 `usesCleartextTraffic="true"`**（防止生产包安全审计扣分）。 |
| **Android 真机（USB 调试）** | `http://127.0.0.1:28100`（配合 `adb reverse tcp:28100 tcp:28100`） | 优于局域网 IP，无需配置防火墙入站规则，也不受公司 Wi-Fi 终端隔离影响。 |
| **iOS 模拟器（macOS）** | `http://127.0.0.1:28100` | iOS 模拟器直接共享宿主机回环网络；在 `Info.plist` 中仅于调试阶段启用 `NSAppTransportSecurity -> NSAllowsLocalNetworking = true`（严禁生产包启用 `NSAllowsArbitraryLoads = true`）。 |
| **编译期环境注入** | `--dart-define-from-file=env/local.json`（`.gitignore` 忽略，入库仅留 `env/local.example.json`） | 严格遵循本工作区“零明文凭据”硬红线，真实域名、微信 AppID 与 Universal Link 绝不硬编码入库。 |

### 3.3 GitHub Actions CI/CD 双速门禁与成本控制方案

基于 GitHub Hosted Runner 官方计费规则（`ubuntu-latest` 基准 1× 计费；`macos-latest` 标准 3 核 Apple Silicon 约 **\$0.062/min** 且在免费/套餐分钟池内按 **10× 倍数**扣除），设计兼顾质量兜底与成本可控的双速流水线：

```yaml
# 建议双速 CI 拓扑摘要（具体落地时随 ateng-solid-app 独立仓 .github/workflows/ci.yml 落盘）
# Job 1: linux-verify (ubuntu-latest, 每次 push / PR 必跑, 1x 成本)
#   - uses: actions/checkout@v6
#   - uses: subosito/flutter-action@v2  (锁死精确 flutter-version 与 cache: true)
#   - run: flutter pub get
#   - run: dart format --output=none --set-exit-if-changed .
#   - run: flutter analyze --fatal-infos
#   - run: flutter test --coverage
#   - run: flutter build apk --debug    # 验证 Android AGP/Gradle/Kotlin 原生编链零回归
#
# Job 2: ios-build-check (macos-latest, 条件触发, 10x 成本保护)
#   触发条件（满足其一即跑）:
#     1) 推送至 main 分支 或 打发版标签 v*
#     2) 手动 workflow_dispatch
#     3) PR 变更路径命中 ios/**、pubspec.yaml 或 pubspec.lock
#   核心命令:
#     - flutter pub get
#     - flutter build ios --no-codesign --debug   # 验证 SwiftPM / Xcode / iOS 原生插件编译零回归
```

**关键工程增益**：
1. **解决本机无 Android SDK / 无 macOS 的编译盲区**：`ubuntu-latest` 预装 Android SDK 与 Java 环境，每次 PR 的 `flutter build apk --debug` 可稳定守护 Gradle/AGP 9/插件合并冲突；`macos-latest` 按路径/主干策略跑 `flutter build ios --no-codesign` 守护 SwiftPM、Xcode 26 与 `Info.plist`/`PrivacyInfo.xcprivacy` 合法性，同时将 macOS 分钟消耗压缩 **80% 以上**。
2. **双态裁剪自动回归（`EXT:MALL` 门禁）**：在 Linux CI 增设轻量校验步骤（或在根仓脱壳回归中纳入 `adapters/app.mjs`），在临时副本中验证“裁剪 `mall` 扩展后仅留纯会员骨架”同样通过 `flutter analyze` 与 `flutter test`，确保 `EXT:MALL` 围栏 100% 物理可剥离。
3. **无真机阶段的明确边界声明**：GitHub Actions 与本机离线测试可 100% 覆盖静态规范、业务状态机、API 协议编解码、Widget 交互及双端原生编译通过性；涉及**真机生物识别、真实微信/支付宝 App 唤起回调、Sign in with Apple 系统弹框及 App Store / 华为应用市场预检报告**，须延续 `Spec 11D` 经验沉淀《真机与上架人工签收清单》独立交接。

---

## 四、留待下游 Grilling 拍板的关键决策点

以下 8 项决策直接决定 `ateng-solid-app` 蓝图（ADR）范围、后端 `ext-member` 增量投入及脱壳引擎演进边界，建议在下游 Grilling 阶段逐项拍板：

| 序号 | 待拍板决策点 | 核心矛盾与关键约束 | 备选路径对比 | 调研推荐倾向 |
| :---: | :--- | :--- | :--- | :--- |
| **1** | **Flutter / Dart SDK 基线锁止版本** | 本机当前为 `Flutter 3.47.5`（`Dart 3.13.4`），上游已出 `3.50.4`（`Dart 3.14.x`）；本机可正常跑全套 `flutter_riverpod 3.5` / `go_router 18.2` / `tobias 6.0` / `fluwx 6.0.7`。 | • **锁定 `3.47.x`（`sdk: ^3.13.0`）**：本机零升级开箱即用，兼容 `3.47 ~ 3.50`。<br>• **升级锁定 `3.50.x`（`sdk: ^3.14.0`）**：追齐最新稳定版，可解锁 `flutter_bloc 9.1.4` / `very_good_analysis 11.1`，但本机及贡献者须先行 `flutter upgrade`。 | **优先锁定 `Flutter >=3.47.0` / `Dart ^3.13.0`**（CI 锁定精确稳定小版），兼顾本机即刻开工与上游兼容；若团队计划同步升级本机至 `3.50.x` 亦可平滑切换。 |
| **2** | **状态管理与数据模型是否坚持“零 `build_runner`”** | 引入 `freezed` + `riverpod_generator` 可减少少量 `copyWith`/`fromJson` 代码，但会引入生成产物漂移、脱壳裁剪黑盒及 AI 二开多步同步成本。 | • **纯手写 Riverpod 3 + 手写 Dart 3 不可变 Model**（零 `build_runner`）。<br>• **引入 `riverpod_generator` + `freezed` + `json_serializable`**（标准代码生成链）。 | **强推纯手写 Riverpod 3 + 手写 Dart 3 不可变 Model**，延续 `ateng-solid-mp` 40 项纯手写强类型契约的极简透明纪律。 |
| **3** | **首期登录渠道边界与 Apple Guideline 4.8 联动** | 后端 `ext-member` 当前仅支持短信登录、非生产 Mock 登录与微信小程序登录（无 `WECHAT_APP` / `APPLE`）；且 iOS 一旦开启微信登录即触发 Apple Guideline 4.8 强制对等接入 Sign in with Apple。 | • **首期仅做「短信验证码 + 非生产 Mock 登录」**（零后端认证改造，且天然不触发 Guideline 4.8，开箱即可走通双端上架）。<br>• **首期同步扩展后端 `ext-member` 增加 `WECHAT_APP` + `APPLE` 登录**（一步到位覆盖商业 App 三方登录，但同步产生 `ext-member` 后端工单与测试复杂度）。 | **建议首期先以「短信 + Mock」闭环 App 骨架并预留 `SocialAuthAdapter` 抽象接口**；或由 Grilling 拍板是否将 `ext-member` 的 `WECHAT_APP` + `APPLE` 纳入第四阶段同一波 Spec。 |
| **4** | **是否在后端 `ext-member` 同步补齐“C 端自助账号注销”** | Apple Guideline 5.1.1(v) 与工信部合规均**硬性要求** App 内支持自助账号注销，而 `Spec 11A` 将其留作后续能力（当前后端缺失对应端点）。 | • **在第四阶段同步给 `ext-member` 补齐自助注销端点**（在途订单/售后校验 + 会员匿名化 + 全设备强退 + 可选 Apple 吊销钩子）。<br>• **首期暂不改后端，客户端设置页仅留合规占位说明**（无法直接过审，二开上线前仍必须补齐）。 | **强推同步补齐 `ext-member` 自助账号注销端点**（属于最小刚需合规闭环，且对小程序/H5 同样正向增益）。 |
| **5** | **微信/支付宝原生支付 SDK（`fluwx` / `tobias`）首期接入深度** | 后端 `ext-pay`/`ext-mall` 已支持 `PayTradeScene.APP` 与 `mock-pay`，但真实 `fluwx` / `tobias` 强依赖 Universal Link / URL Scheme / 商户 AppID 与真机验签，且 `tobias 6.0` 需手动维护原生配置。 | • **接口驱动双态装配**：内置 `PayChannelAdapter` 抽象、`MOCK` 沙箱闭环及可选开关化的 `fluwx`/`tobias` 真实适配器模板（默认环境变量留占位符，隐私同意后懒初始化）。<br>• **首期仅做 `MOCK` 收银台占位**，不往 `pubspec.yaml` 引入 `fluwx`/`tobias`，降低原生编译复杂度。 | **推荐引入 `PayChannelAdapter` 抽象 + 完整可编译的 `fluwx 6.0.7`/`tobias 6.0.0` 延迟初始化适配器模板（受 `EXT:MALL` 围栏包裹）**，让开发者填齐配置即可真机拉起支付，同时无密钥也能跑通 `MOCK` 闭环。 |
| **6** | **消息推送（极光/个推/FCM）是否裁出首期骨架** | 国内推送强耦合 5 家厂商企业资质、私信模板分类与原生冷启动 Intent，且 `getuiflut` 仍阻断 SwiftPM。 | • **首期完全裁出推送 SDK**，仅沉淀 Deep Link 统一路由落地页与抽象 `PushBridge` 接口。<br>• **首期预装 `jpush_flutter`**（免费额度受限且增加隐私合规自查负担）。 | **强推首期完全裁出第三方推送 SDK**，保持脚手架轻量、纯 SwiftPM 与零第三方隐私债。 |
| **7** | **视觉双态、国际化与 `ADR-0013` 底座豁免边界** | `ateng-solid-mp` 首期采用 Light Only 纯中文；原生 App 用户对系统深色模式（Dark Mode）预期更强，且 `ateng-solid-app` 不消费前端 `@atengk/*` 底座。 | • **主题**：支持 **Light / Dark / System 三态**（承接 `design-system.md` 双态色板）。<br>• **国际化**：启用 `flutter_localizations` + 新版非合成包 `gen-l10n`（默认内置 `zh_CN` + `en` 最小双语示范，或仅 `zh_CN` 词典）。<br>• **脱壳与治理**：新增独立 ADR 显式豁免 `ADR-0004` 前端底座门禁，并在 `scripts/customize` 升级支持 `appVariant` / `single-app` 与 `EXT:MALL` 围栏裁剪。 | **推荐支持 Light/Dark/System 双态** + **原生 `gen-l10n`（非合成包，输出 `lib/l10n/`）** + **独立 ADR 登记并纳管进脱壳 `v1.4`**。 |
| **8** | **首期页面范围与是否纳入原生特色扩展功能** | 需确定 `ateng-solid-app` 是严格对齐 `ateng-solid-mp` 的 19 页能力（纯会员 8 页 + `EXT:MALL` 11 页），还是额外增加原生专属演示页（如扫码切店/商品直达、生物识别快捷解锁、版本检测弹窗）。 | • **精简同构基线**：核心业务页面 1:1 对齐 `ateng-solid-mp`（外加原生必选的「首次启动隐私协议弹窗」「设置与账号注销」「缓存清理/版本信息」），仅纳入高价值低风险原生能力（如 `mobile_scanner` 扫码解析门店/商品码、`share_plus` 系统分享）。<br>• **大而全原生演示**：叠加生物识别、离线本地库缓存、复杂动画与推送中心。 | **推荐“精简同构 + 最小合规闭环 + 轻量扫码/系统分享”**，严控首期范围，确保 100% 与后端 `/app/**` 闭环且易于 `EXT:MALL` 一键裁剪。 |

---

## 参考一手来源索引

- **Flutter 官方发布、原生构建与深度链接文档**：
  - Flutter Release Notes & SwiftPM / Built-in Kotlin 迁移：<https://docs.flutter.dev/release/release-notes> · <https://docs.flutter.dev/packages-and-plugins/swift-package-manager/for-app-developers>
  - Flutter Deep Linking（App Links & Universal Links）：<https://docs.flutter.dev/ui/navigation/deep-linking>
  - Flutter Internationalization（`gen-l10n` 移除合成包）：<https://docs.flutter.dev/ui/accessibility-and-localization/internationalization>
- **pub.dev 官方包真源（版本号与 `/score` 标签实测日：`2026-12-26`）**：
  - 核心工程栈：<https://pub.dev/packages/flutter_riverpod> · <https://pub.dev/packages/flutter_bloc> · <https://pub.dev/packages/provider> · <https://pub.dev/packages/go_router> · <https://pub.dev/packages/dio> · <https://pub.dev/packages/flutter_secure_storage> · <https://pub.dev/packages/shared_preferences> · <https://pub.dev/packages/cached_network_image> · <https://pub.dev/packages/flutter_lints>
  - 原生与国内生态插件：<https://pub.dev/packages/fluwx> · <https://pub.dev/packages/tobias> · <https://pub.dev/packages/alipay_kit> · <https://pub.dev/packages/sign_in_with_apple> · <https://pub.dev/packages/mobile_scanner> · <https://pub.dev/packages/image_picker> · <https://pub.dev/packages/permission_handler> · <https://pub.dev/packages/package_info_plus> · <https://pub.dev/packages/url_launcher> · <https://pub.dev/packages/local_auth> · <https://pub.dev/packages/share_plus> · <https://pub.dev/packages/jpush_flutter> · <https://pub.dev/packages/getuiflut> · <https://pub.dev/packages/firebase_messaging> · <https://pub.dev/packages/alchemist> · <https://pub.dev/packages/golden_toolkit>
- **平台合规与 CI 官方规范**：
  - Apple App Store Review Guidelines（4.8 / 5.1.1(v) / 3.1.1 / Privacy Manifest / Xcode 26 SDK）：<https://developer.apple.com/app-store/review/guidelines/> · <https://developer.apple.com/news/upcoming-requirements/>
  - Android 16KB 内存页对齐官方指南：<https://developer.android.com/guide/practices/page-sizes>
  - GitHub Actions 计费与 Flutter Action：<https://docs.github.com/en/billing/managing-billing-for-products/about-billing-for-github-actions> · <https://github.com/subosito/flutter-action>
- **本工作区内部真源**：
  - [跨端通信协议与数据契约](../../agents/contracts.md) · [Precision Slate & Cobalt 设计系统](../prd/design-system.md) · [Spec 11A 会员底座](../phase3-spec11a-security-seam-and-member.md) · [Spec 11B 精品商城](../phase3-spec11b-mall.md) · [小程序品牌配置](../../../ateng-solid-mp/src/config/brand.ts) · [脚手架扩展清单](../../../scripts/customize/extensions-manifest.mjs)

