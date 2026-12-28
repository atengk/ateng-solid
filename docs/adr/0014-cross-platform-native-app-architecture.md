# ADR-0014: 跨平台原生 App 架构 (`ateng-solid-app`)、Flutter 双原生选型与最小后端增量决策

- **状态**：`Accepted`（`Spec 12A ~ 12D` 已全部完成工程交付与全仓 1:1 文档收口，`ateng-solid-app` 已独立建仓并纳管五子仓脱壳 `SCHEMA_VERSION = '1.4'` 与 `--suite app` 协议双态验收；真机与双应用商店上架见 [`ateng-solid-app/docs/deployment.md`](../../ateng-solid-app/docs/deployment.md) 人工签收清单；上游底座 `B90~B93` / `C26` 正式发版与 `main` 锁版保持独立交接）
- **日期**：`2026-12-26`（修订：`2026-12-28`）
- **作者**：`Ateng`
- **关联模块**：`ateng-solid` 根工作区、[`ateng-solid-app`](../../ateng-solid-app/README.md)、[`ateng-solid-server`](../../ateng-solid-server/CONTEXT-MAP.md)、[`ateng-solid-admin-web`](../../ateng-solid-admin-web/CONTEXT.md)、[`ateng-solid-admin-web-vben`](../../ateng-solid-admin-web-vben/README.md)、[`ateng-solid-mp`](../../ateng-solid-mp/README.md)、[`e2e`](../../e2e/README.md)（[`第四阶段架构蓝图`](../specs/phase4-app-blueprint.md) · [`Spec 12D`](../specs/phase4-spec12d-e2e-and-customize.md) · [`ADR-0001`](./0001-polyrepo-workspace-and-contract-sync.md) · [`ADR-0002`](./0002-multi-tenant-bigint-and-package-model.md) · [`ADR-0004`](./0004-foundation-driven-framework-coevolution.md) · [`ADR-0005`](./0005-kernel-plus-pluggable-extensions.md) · [`ADR-0008`](./0008-scaffold-customization-and-agent-handoff.md) · [`ADR-0009`](./0009-unified-low-conflict-port-scheme.md) · [`ADR-0010`](./0010-dual-admin-web-vben-architecture.md) · [`ADR-0011`](./0011-workspace-dual-driven-e2e-testing.md) · [`ADR-0012`](./0012-container-delivery-and-dual-registry-release.md) · [`ADR-0013`](./0013-mobile-mini-program-and-c-end-extension-architecture.md)）

---

## 1. 背景与决策驱动

完成第三阶段移动端小程序 [`ateng-solid-mp`](../../ateng-solid-mp/README.md) 与后端双层 C 端扩展（`ext-member` / `ext-mall`）闭环后，`ateng-solid` 启动第四阶段跨平台原生 App **`ateng-solid-app`** 的规划。经三路一手源码与生态调研（[`后端与底座接缝调研`](../specs/_research/phase4-app-backend-and-foundation-seams.md) · [`Flutter 工具链与生态合规调研`](../specs/_research/phase4-app-flutter-stack-and-ecosystem.md) · [`工作区脚本与脱壳 v1.4 调研`](../specs/_research/phase4-app-workspace-and-customize-seams.md)），启动建仓前需锁定七项高反转成本的系统级架构决策：

1. **端定位与人员域隔离**：须明确 `ateng-solid-app` 归属纯 C 端原生消费端而非 B 端内部移动审批壳，继续严守 `sys_user ≠ ext_member_user` 与 `/admin/** (satoken-admin) ≠ /app/** (satoken-app)` 物理隔离红线。
2. **跨平台技术栈与目标平台边界**：须在 Flutter、React Native、uni-app x 与原生双端中选定长期演进路线，同时明确移动双原生端（Android + iOS）与 Desktop / Flutter Web / 鸿蒙的边界，避免与 `ateng-solid-mp`（H5）和远期 `ateng-solid-desktop` 产生职责重叠。
3. **一次性完整闭环 vs 分期半成品风险**：原生 App 上架 Apple App Store 与国内 Android 应用商店面临冷启动隐私门禁、Sign in with Apple 对等要求（Guideline 4.8）、App 内自助注销（Guideline 5.1.1(v)）及商店合规版本更新等刚性要求；必须一次性在第四阶段完整交付开箱可过审骨架，同时将高企业资质负债项永久裁出。
4. **工程复杂度与白标可裁剪冲突**：代码生成工具链（`build_runner` / `freezed` / `riverpod_generator`）与 `.arb` 混放词条会在白标改包名、`EXT:MALL` 物理裁剪与 AI Agent 增量改码中引入生成漂移；且 Dart（`snake_case`）、Android `applicationId`（允 `_` 禁 `-`）与 iOS `PRODUCT_BUNDLE_IDENTIFIER`（允 `-` 禁 `_`）存在三域字符集互斥。
5. **后端最小增量与零补丁底座边界**：现有 40 项 `/app/**` 契约 85% 可直接复用，但存在 `ext_member_client` 写死 `WECHAT_MP`、缺自助注销与三态版本更新、微信 `JSAPI`/`APP` 双 `appId` 共存阻塞、支付宝 `timeExpire` 格式 Bug 及 `ateng-boot-social` 缺原生直传换码与 Apple 吊销等确凿缺口。
6. **端口、容器与跨仓测试分工**：原生 App 运行于原生画布且直连 `28100` 后端，既无本地 Web Dev Server 端口，也不应破坏根仓 `e2e/` 纯 Node 22 + Playwright 轻量化架构或向 `deploy/compose/` 增发容器镜像。

---

## 2. 核心决策（七大架构支柱）

### 2.1 产品定位与一次性完整闭环原则

- **纯 C 端跨平台原生 App**：严守 `sys_user` 与 `ext_member_user` 人员物理隔离及 `satoken-admin` 与 `satoken-app` 会话隔离；独占消费后端 `/app/**` 契约，完整承接「**行业中立 C 端会员骨架 + 可一键物理裁剪的精简精品商城**」双层架构，与 [`ateng-solid-mp`](../../ateng-solid-mp/README.md) 保持双仓分离、零前端源码共享。
- **一次性做完、不留半成品二期**：本阶段一次性交付双运行形态（`独立品牌 App 态` + `平台聚合门店态`，严禁手输 `tenant_code`）、全站 **25 路由页（纯会员 12 页 + `EXT:MALL` 13 页）+ 3 类全局覆层**、4 Tab ⇄ 2 Tab 动态收敛、四态免密登录（短信 + 微信 App + Sign in with Apple + 非生产 Mock）、三通道实物支付（微信 App + 支付宝 App + 非生产 Mock）、5 项双商店刚性合规闭环（`隐私冷启动门禁`、`即时自助注销`、权限前置用途说明、备案与 `PrivacyInfo.xcprivacy`、清缓存 + 客户端 `HEIC` 转 JPEG + iPad 分享锚点），以及深浅色三态、双语 `gen-l10n`、原生扫码 + Deep Link / Universal Link、`三态版本更新引导`与可选本地生物识别应用锁。
- **永久裁出范围**：第三方离线厂商消息推送 SDK（仅留 Deep Link 与极薄 `PushBridge` 空抽象接口）、C 端常驻 WS/SSE 长连接、传统账号密码/运营商一键登录、延迟冷静期注销、违规应用内静默热更新/私自下载 APK、虚拟数字商品与 Apple IAP、Flutter Desktop / 生产 Flutter Web / 鸿蒙及重内容社交业态。

### 2.2 技术栈选型与前后端不对称底座豁免

- **技术栈与平台锁定**：选用 **Flutter（`>=3.47.0`）+ Dart 3（`^3.13.0`）**，产品交付锁定 **Android（`minSdk 24` / `compileSdk = targetSdk = 36` / NDK `28.x` 16KB 页对齐 / AGP 9 Built-in Kotlin + KTS / `arm64-v8a`）+ iOS（`15.0` / SwiftPM 默认 / `UIScene`）** 双原生端一等公民；全部原生插件强制通过 `is:swiftpm-plugin` + `is:built-in-kotlin` 双检。
- **显式豁免 [`ADR-0004`](./0004-foundation-driven-framework-coevolution.md) 前端底座门禁**：参照 [`ADR-0010`](./0010-dual-admin-web-vben-architecture.md) 与 [`ADR-0013`](./0013-mobile-mini-program-and-c-end-extension-architecture.md)，`ateng-solid-app` 运行于 Dart / Flutter 原生渲染栈，不引入 `@atengk/*`，**显式豁免前端 `ateng-ui` 试金石与 `yalc` 门禁**（仍严格遵循跨端契约、编码注释规范与 1:1 文档保真规范）。
- **后端坚守 `ADR-0004` 零补丁红线**：涉及原生 App 的通用服务端协议能力严禁在 `ateng-solid-server` 打补丁，必须先向 `atengk/ateng-boot` 提报纯通用增强并走 `-SNAPSHOT` 协同与 `main` 锁版门禁——锁定仅 **`ateng-boot` 2 项通用增强**（[`B92`](https://github.com/atengk/ateng-boot/issues/1291) `ateng-boot-pay` `UnifiedPayRequest` 透传可选 `appId`；[`B93`](https://github.com/atengk/ateng-boot/issues/1292) `ateng-boot-social` 补齐微信 App `directExchangeUser`、Apple 原生登录/吊销适配器与多 `SocialAppConfigProvider` 链式加载），**`ateng-cloud` 与 `ateng-ui` 均零改造**。

### 2.3 Flutter 零 `build_runner` 工程架构与双层本地化隔离

- **核心工程栈**：`flutter_riverpod ^3.5.0`（纯手写 `Notifier`/`AsyncNotifier`，根 `ProviderScope` 显式关闭默认指数退避 `retry`）+ `go_router ^18.2.1`（静态分支 + 围栏裁剪 + 自定义 4/2 Tab 底栏 + `refreshListenable` 守卫）+ `dio ^5.11.1` + **纯手写 Dart 3 不可变 Model**（**严禁引入 `freezed` / `json_serializable` / `riverpod_generator` / `build_runner`**）+ `flutter_secure_storage ^11.2.0`（带 KeyStore 损坏降级与 iOS 重装清理）+ `shared_preferences ^2.5.6`（`SharedPreferencesAsync`）+ `cached_network_image ^4.1.2`（支持去签名稳定 `cacheKey`）+ Material 3 `ThemeExtension<SolidThemeTokens>`（显式 `.copyWith` 锁死 Light `#1D4ED8` / Dark `#3B82F6` 主色防 HCT 降饱和）+ `flutter_lints ^6.0.0`。
- **四层无环 DAG 与原生门面隔离**：`lib/app/` ➔ `lib/features/{member,mall}/` ➔ `lib/core/`（严禁 `core` 或 `member` 反向引用 `mall`）；全部三方原生插件（`fluwx`、`tobias`、`sign_in_with_apple`、`mobile_scanner`、`image_picker`、`permission_handler`、`package_info_plus`、`url_launcher`、`local_auth`、`share_plus`）严格收口于 `lib/core/platform/` 抽象门面后，经 `PrivacyGate` 同意后延迟初始化，无真实密钥时优雅降级可编译可测。
- **双层本地化隔离**：核心会员骨架采用官方新版非合成包 `gen-l10n`（`lib/l10n/app_{zh,en}.arb`，输出 `lib/l10n/app_localizations*.dart` 入库）；商城专属词条自治于 `lib/features/mall/l10n/mall_l10n.dart`，单裁 `EXT:MALL` 时随目录零残留物理移除。

### 2.4 后端最小增量、多端通道建模与 Cloud 精简三壳归口

- **多端渠道与无冲突请求头**：`ext_member_client.channel_type` 开放 `WECHAT_MP` / `WECHAT_APP` / `APPLE` / `MOBILE_APP` 四类枚举；新增无冲突请求头 **`X-Client-App-Id`** + **`X-Client-Channel`**（避开网关已占用的 `X-App-Id` / `X-App-Key`，100% 向下兼容 `X-Mp-App-Id`）及可选 `X-App-Platform` / `X-App-Version`。
- **微信双 `appId` 支付单商户复用与三项修复**：依托底座 [`B92`](https://github.com/atengk/ateng-boot/issues/1291) 在 `ext-pay` `PayMerchantPublicConfig` 增补可选 `appPayAppId`，同租户同一微信直连商户号 `mchId` 仅录一套密钥证书即可同时承接小程序 `JSAPI` 与原生 App `APP`；同步修复支付宝 `timeExpire` 格式错配、`H5` 场景错映、同渠道跨场景重拉支付漏关旧单，并新增 `PayGatewayService#listAvailableChannels` 供收银台动态渲染。
- **版本发布与即时自助注销轻量归口**：`ext_member_app_version`、`66300 版本发布` 菜单与 `GET /app/auth/app-version/check` 归口 `ext-member` Flyway `V1.0.1`（零新建独立扩展模块）；自助注销通过 `ateng-solid-common` 新增纯 Java SPI **`MemberAccountDeletionGuard`** 实现 `ext-member` 与 `ext-mall` 零编译耦合的在途订单/售后阻断，并在 `ext_member_identity` 追加 `@FieldEncrypt` `revoke_token` 列（仅存 Apple `refresh_token`，严禁存微信 `session_key`）。
- **Cloud 三壳不动与双管理端 1:1 同步**：全部后端增量继续归口 `bootstrap` 与 `ateng-solid-cloud/{gateway,auth,system}` 精简三壳（坚守 `cloud-auth` 零 DB 零密钥跨服红线）；`ateng-solid-admin-web` 与 `ateng-solid-admin-web-vben` 1:1 同步增补终端应用四渠道表单、`66300 版本发布` CRUD 页与微信商户可选 `appPayAppId` 字段。

### 2.5 双速 CI、三层测试分工与端口/容器边界

- **双速 GitHub Actions CI**：`ubuntu-latest`（1× 成本）每次 Push / PR 必跑 `dart format`、`flutter analyze --fatal-infos`、`flutter test --coverage`、`flutter build apk --debug`、`EXT:MALL` 裁剪双态与边界扫描；`macos-latest`（10× 成本）仅在 `main`、发版 Tag `v*`、手动触发或改动 `ios/**`/`pubspec.*` 时按需运行 `flutter build ios --no-codesign --debug`。
- **三层跨仓测试分工**：① `ateng-solid-app/test/` 依托自写极薄 `Dio` `HttpClientAdapter` 离线桩跑全量 Unit/Widget 门禁；② `ateng-solid-app/test/live/` 提供独立 `--tags live-backend` 纯 Dart 真连契约冒烟；③ 根仓 [`e2e/`](../../e2e/README.md) 严守纯 Node 22 + Playwright 引擎（绝不引入 Appium / Emulator），以离线协议替身、双管理端与只读 DB/Redis 探针覆盖 App 后端增量并增补聚合 `--suite app`。真机签名与上架归口人工签收清单。
- **端口与容器边界**：原生 App 直连 `28100` 后端、不启本地 Web Dev Server，**确认不占用 [`ADR-0009`](./0009-unified-low-conflict-port-scheme.md) 预留端口 `28003`**（`28003 ~ 28099` 完整保留给 `portal-web` 等 Web 端）；不向 [`deploy/compose/`](../../deploy/compose/compose.yaml)（[`ADR-0012`](./0012-container-delivery-and-dual-registry-release.md)）增发 App 生产容器镜像。

### 2.6 工作区脚本与脚手架白标脱壳 `SCHEMA_VERSION = '1.4'`

- **多仓运维纳管**：`scripts/workspace.sh` 注册 `ateng-solid-app` 并新增非阻断 `flutter`/`dart` 可选巡检；`scripts/solid.sh` 新增独立轻量非 Web 目标 `app`（仅开放 `check app`、`build app`（默认 `format + analyze + test`，可选 `--apk`）与 `status app`，`start all` / `build all` 继续严守低内存仅拉起 `server + admin-web`）。
- **脱壳引擎 `v1.4`（零依赖 Node 22 ESM）**：对称引入 `appVariant: 'app' | 'none'`、`single-app` 探测、旧清单排除 `member` 自动收敛（`APP_AUTO_PRUNED_WITHOUT_MEMBER`）、`adapters/app.mjs`、`extensions-manifest.mjs` `mall.app` 域裁剪及 `guards.mjs` 5 项 Dart/原生盲区补齐（锁定 `APP_ANCHORS = ['sdk: flutter', 'flutter_riverpod', 'go_router', 'dio']`）；针对 Dart `snake_case` × Android（允 `_` 禁 `-`）× iOS（允 `-` 禁 `_`）三域字符集互斥，确立「纯小写字母数字交集默认派生 + 双端独立可选覆写（`--app-android-id` / `--app-ios-bundle-id`）+ 无 `javaPackage` 必填 `--app-id`」规则；原生图标闪屏走单源素材替换 + 生成器命令指引。

---

## 3. 备选方案与权衡

| 备选方案 | 放弃原因 |
| :--- | :--- |
| **将 `ateng-solid-app` 定位为 B 端企业移动办公壳** | 与既有 `sys_user ≠ ext_member_user` 人员物理隔离冲突，且无法承接第三阶段刚建成的 `/app/**` C 端会员与商城双层体系 |
| **选用 React Native (Expo) / uni-app x / 原生双端** | React Native 引入与现有 Vue/Dart 体系割裂的 React 生态；uni-app x 深度绑定 HBuilderX 且纯 CLI CI 生态偏弱；原生双端（Kotlin + Swift）双份维护成本翻倍 |
| **引入 `flutter_bloc` + `freezed` + `riverpod_generator` (`build_runner`)** | `flutter_bloc 9.1.4` 硬要求 Dart `^3.14.0` 与本机 `3.13.4` 冲突；`build_runner` 生成物在白标改包名、`EXT:MALL` 物理裁剪与 AI Agent 增量迭代中易产生漂移与依赖死锁 |
| **首期预装极光/个推/FCM 离线推送或 C 端常驻 WS** | 国内厂商推送强耦合 5 家企业资质与私信分类流控且 `getuiflut` 阻断 SwiftPM，开源脚手架零资质无法闭环；支付结果短轮询已足够可靠，无需触发 `[B94]` |
| **微信 `JSAPI`/`APP` 双 `appId` 采用双商户记录路由替代 `[B92]`** | 迫使同商户号重复录入同一套私钥与证书，增加轮换失配风险；底座底层 `WechatPayRequest` 已原生支持 `appId` 覆写，仅需极轻透传 |
| **将版本发布拆为独立扩展 `ext-app-release`** | 仅 1 张轻量表与 1 个匿名检查接口，独立拆模块会徒增 Flyway 顺位、Maven 模块、Cloud 路由与脱壳清单维护税 |
| **在根仓 `e2e/` 引入 Appium / 模拟器或占用 `28003` 启 Flutter Web** | 会破坏 `e2e/` 轻量纯 Node+Playwright 架构与 `ateng-solid-mp` H5 清晰边界；三层测试分工与直连 `28100` 更轻量稳定 |

---

## 4. 对上下游与既有 ADR 的影响

- **[`ADR-0004`](./0004-foundation-driven-framework-coevolution.md)**：追加 `2026-12-26` 演进注记，明确 `ateng-solid-app` 豁免前端 `ateng-ui` / `yalc` 门禁，同时后端支付与社交协议继续严守 `ateng-boot` 通用下沉与 `main` 锁版门禁。
- **[`ADR-0008`](./0008-scaffold-customization-and-agent-handoff.md)**：已随 [`Spec 12D`](../specs/phase4-spec12d-e2e-and-customize.md) 工程交付收口落地脱壳 `SCHEMA_VERSION = '1.4'`、`appVariant`、`single-app`、`adapters/app.mjs`、`APP_ANCHORS` 及 `guards.mjs` 5 项 Dart/原生缺口补齐。
- **[`ADR-0011`](./0011-workspace-dual-driven-e2e-testing.md)**：已随 [`Spec 12D`](../specs/phase4-spec12d-e2e-and-customize.md) 工程交付收口落地原生 App 聚合离线社交协议替身、`--suite app` 第 27 档零模拟器/零 H5 双切片及非 `prod` 短重认证窗口验收边界。
- **[`ADR-0009`](./0009-unified-low-conflict-port-scheme.md)**：追加 `2026-12-26` 演进注记，明确原生 `ateng-solid-app` 复用 `28100` 后端入口、不占用 `28003 ~ 28099` Web 预留号段。
- **[`docs/agents/contracts.md`](../agents/contracts.md)**：增补无冲突多端客户端请求头 `X-Client-App-Id` / `X-Client-Channel`（向下兼容 `X-Mp-App-Id`）及可选 `X-App-Platform` / `X-App-Version`，明确 `/app/**` 同步覆盖 `ateng-solid-app` 原生双端。
- **[`CONTEXT-MAP.md`](../../CONTEXT-MAP.md)**：更新 `ateng-solid-app` 规划定位、Flutter 技术栈与前端底座豁免边界。
