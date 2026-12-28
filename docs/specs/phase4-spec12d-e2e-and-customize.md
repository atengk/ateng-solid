# 第四阶段详细实施规格 — Spec 12D：原生 App 工作区纳管、全栈双态 E2E 验收、脚手架脱壳 v1.4 与全仓文档收口

> **文档状态**：`已完成工程交付与全仓 1:1 文档收口`（追踪父单：[`#383`](https://github.com/atengk/ateng-solid/issues/383)，子工单 `T1 ~ T8` / `#384 ~ #391` 全部闭环；真机与双应用商店上架见第 7 章人工签收清单；上游底座 `B90~B93` / `C26` 正式发版与 `main` 锁版保持独立交接）（依据 [`AGENTS.md`](../../AGENTS.md) 重型任务门禁）。
>
> **上游蓝图与决策真源**：[第四阶段架构总蓝图](./phase4-app-blueprint.md) · [`Spec 12A`（后端增量与双管理端同步）](./phase4-spec12a-backend-and-admin-sync.md) · [`Spec 12B`（原生 App 建仓与会员合规骨架）](./phase4-spec12b-app-member-skeleton.md) · [`Spec 12C`（精简商城与原生支付闭环）](./phase4-spec12c-app-mall-and-pay.md) · [`Spec 11D`（小程序 E2E 与脱壳 v1.3 范式）](./phase3-spec11d-e2e-and-customize.md) · [`scaffold-customization-spec.md`（脚手架脱壳规格）](./scaffold-customization-spec.md) · [`ADR-0008`（脚手架脱壳与架构形态裁剪）](../adr/0008-scaffold-customization-and-agent-handoff.md) · [`ADR-0009`（统一低冲突端口规划）](../adr/0009-unified-low-conflict-port-scheme.md) · [`ADR-0011`（根工作区双驱动 E2E 测试）](../adr/0011-workspace-dual-driven-e2e-testing.md) · [`ADR-0014`（跨平台原生 App 架构）](../adr/0014-cross-platform-native-app-architecture.md) · [`e2e/CONTEXT.md`](../../e2e/CONTEXT.md) · [`ateng-solid-app/CONTEXT.md`](../../ateng-solid-app/CONTEXT.md) · [`contracts.md`](../agents/contracts.md) · [`documentation-specification.md`](../agents/documentation-specification.md)

---

## 1. 范围收敛、领域词汇修订、克制 ADR 边界与明确非目标

### 1.1 本期交付范围（Spec 12D）

在 `Spec 12A`（后端四渠道认证、自助注销、三态版本发布、微信单商户双 `appId` 与支付宝/H5 修复及双管理端同步）、`Spec 12B`（`ateng-solid-app` 建仓、工程基线与 12 页纯会员合规骨架）与 `Spec 12C`（`EXT:MALL` 13 页精简精品商城、微信/支付宝原生支付与双态裁剪校验）均已完成工程交付的基础上，本期作为第四阶段收官规格，一次性闭环 **6 大板块**：

1. **Track 1 脱壳前最小源头收口（`ateng-solid-app` 与 `ateng-solid-server`）**：消除分散硬编码的 URL Scheme、兜底包名、`solid_app_auth`、静态主色派生与动态单测假阳性断言，升级 `check-mall-prune.sh` 动态解析 `pubspec.yaml` 包名；在后端测试补齐 `EXT:MEMBER_CFG` 围栏并同步修正 `extensions-manifest.mjs` 中 `member.server` 漏登的 3 条 Spec 12A 匿名路径。
2. **工作区运维与全栈脚本纳管**：在 `scripts/workspace.sh` 启用 `ateng-solid-app` 单仓脱壳工具分发与非阻断 `flutter`/`dart` 工具链巡检；在 `scripts/solid.sh` 新增非 Web 原生静态目标 `app`（`check`/`build [--apk]`/`status` 与中文原生调试指引）及 `--suite app` 双切片编排。
3. **根仓 `e2e/` 原生 App 全栈双态验收与离线社交替身**：新建单一聚合本地回环离线协议替身 `e2e/src/mocks/native-app-social-mock-server.ts`（同时托管微信开放平台与 Sign in with Apple）；新增与 `ateng-solid-mp:28002` 零耦合的双标签套件 `ext-member-app.spec.ts` 与 `ext-mall-app.spec.ts` 以及第 27 档聚合 `--suite app`；补齐 `smoke.spec.ts` / `cloud-parity.spec.ts` 对 Spec 12A 新增接口与 `/ext/member/versions` 页面的 `ext=off` 守卫。
4. **脚手架脱壳引擎升级 `SCHEMA_VERSION = '1.4'` 与 `adapters/app.mjs`**：新增 `appVariant: 'app' | 'none'`、`single-app` 正交探测、旧清单 `1.0 ~ 1.3` 隐式兼容自动收敛、Dart `snake_case` × Android（允 `_` 禁 `-`）× iOS（允 `-` 禁 `_`）三域字符集交集安全派生与双端独立覆写、无 `javaPackage` 必填 `--app-id`、零生成器依赖单源 Logo 槽位、`mall.app` 声明式裁剪与 `pubspec.lock` 清理、`guards.mjs` 5 项 Dart/原生盲区补齐、`fs-ops.mjs#L593` 单仓笔误修复、`templates/` 联动与自适应真实工作区拷贝回归。
5. **全仓 1:1 文档一次性拉平收口**：新建 `ateng-solid-app/docs/deployment.md`，拉齐严重滞后的 `scripts/README.md`（从 `v1.2`/3 仓升至 5 子仓 + 27 档 `--suite` + `v1.4`），并同步更新 `scaffold-customization-spec.md`、`scripts/customize/README.md`、`project-customize` Skill、`e2e/README.md`、`ateng-solid-app/README.md` 与根仓门面/索引/ADR 状态。
6. **真机、双端打包与双应用商店上架人工签收清单**：沉淀非阻塞的人工真机与商店审核签收矩阵，覆盖签名打包、真实微信/支付宝/Apple 凭据及原生体验细节。

### 1.2 领域词汇修订

- [`ateng-solid-app/CONTEXT.md`](../../ateng-solid-app/CONTEXT.md) 既有 18 项规范术语（会员、游客态、启动引导配置、门店上下文、独立品牌 App 态、平台聚合门店态、单活会话切店清态、纯会员壳态 / 商城闭环态、隐私冷启动门禁、即时自助注销、最后可用登录凭证底线、三态版本更新引导、生物识别应用锁、直购结算、购物车结算、结构化详情块、整单售后、动态收银通道）已完整覆盖第四阶段业务概念，**零新增**。
- [`e2e/CONTEXT.md`](../../e2e/CONTEXT.md) 保持纯领域词汇表形态（零框架实现细节），微调 **「全端协同验证 (Cross-Client Collaborative Verification)」** 表述，使其同时涵盖“移动端消费界面或原生消费协议通道”，避免强凑冗余新术语。

### 1.3 克制 ADR 边界

本规格属既有系统级架构决策的自然演进，**不新建 `ADR-0015`**，改为增量修订以下三份既有 ADR：

- [`ADR-0008`](../adr/0008-scaffold-customization-and-agent-handoff.md)：增量登记 `SCHEMA_VERSION = '1.4'`、`appVariant`、`single-app`、`adapters/app.mjs`、Dart/Android/iOS 三域交集派生与双端覆写、无 `javaPackage` 必填 `--app-id`、单源 Logo 槽位与零生成器依赖、`mall.app` 围栏与 `pubspec.lock` 清理、`APP_ANCHORS` 及 `guards.mjs` 5 项缺口补齐。
- [`ADR-0011`](../adr/0011-workspace-dual-driven-e2e-testing.md)：增量登记原生 App 后端增量协议协同验收、单一聚合离线社交协议替身、`--suite app` 零模拟器/零 H5 独立双切片、非 `prod` 短重认证窗口与支付宝 `APP` 零公网 RSA2 本地验签边界。
- [`ADR-0014`](../adr/0014-cross-platform-native-app-architecture.md)：刷新状态至 `ateng-solid-app` 已建仓、`Spec 12A ~ 12C` 已完成交付、`Spec 12D` 详规已定稿就绪，同步更新与 `ADR-0008`/`ADR-0011` 的关联注记。
- [`ADR-0009`](../adr/0009-unified-low-conflict-port-scheme.md) 已于 `2026-12-26` 确认原生 `ateng-solid-app` 直连 `28100` 不占用 `28003 ~ 28099`，无需重复修改。

### 1.4 明确非目标（Out of Scope）

1. **上游底座正式发版与 `main` 分支锁版独立交接**：`ateng-boot`（`B90~B93`）与 `ateng-cloud`（`C26`）的正式发版、锁回正式版本号及合入 `main` 分支保持独立执行，**不混入 `Spec 12D` 关单条件**（本期全部脱壳回归均在 `dev` 分支通过 `--allow-prerelease` 推进）。
2. **严禁直接修改外部底座仓库源码**：不在本期改动 `ateng-boot`、`ateng-cloud`、`ateng-ui` 源码。
3. **保持 `pubspec.yaml` 与脱壳引擎极简零膨胀**：严禁向 `ateng-solid-app/pubspec.yaml` 强行引入 `flutter_launcher_icons` / `flutter_native_splash`，严禁向纯 Node 22 脱壳引擎引入图像缩放第三方 npm 依赖。
4. **坚守轻量黑盒 E2E 与只读观测探针边界**：严禁向根仓 `e2e/` 引入 Appium、Android Emulator 或 macOS iOS Simulator；严禁向数据库探针添加写库方法或开设绕过业务规则的测试后门。
5. **不向容器编排增发原生 App 镜像**：维持 [`ADR-0012`](../adr/0012-container-delivery-and-dual-registry-release.md) 与 [`ADR-0014`](../adr/0014-cross-platform-native-app-architecture.md) 边界，不向 `deploy/compose/` 增发 App 生产 Docker 镜像。
6. **真机签名、上架审核与真实商户扣款不阻塞自动化关单**：真实微信开放平台/微信支付 V3、支付宝实盘、Apple 真实开发者授权及双商店过审验证统一归口第 7 章人工签收清单。

---

## 2. Track 1 脱壳前最小源头收口（`ateng-solid-app` 与 `ateng-solid-server`）

### 2.1 `ateng-solid-app` 5 项最小源头收口（零新增依赖、零运行态行为漂移）

为确保 `adapters/app.mjs` 脱壳换标与单裁 `EXT:MALL` 后 `flutter analyze` 与 `flutter test` 100% 无假阳性失败，前置完成 5 项最小源头收口：

1. **`BrandConfig` 收口 Scheme 与兜底包名**：
   - 在 [`lib/core/config/brand_config.dart`](../../ateng-solid-app/lib/core/config/brand_config.dart) 仅新增 **2 个字段**（维持原厂默认值零行为漂移）：
     - `urlScheme`: `'atengsolid'`
     - `defaultPackageName`: `'io.github.atengk.solid.app'`
   - `ateng-solid-app/lib/core/routing/entry_link_parser.dart`（5 处默认参数）：改为可选 `String? customScheme` 并回落 `BrandConfig.current.urlScheme`。
   - `ateng-solid-app/lib/features/mall/platform/share_facade.dart`（2 处）：改为读取 `BrandConfig.current.urlScheme`。
   - `ateng-solid-app/lib/core/platform/package_info_facade.dart`：`AppPackageInfo.fallback` 的 `appName` 与 `packageName` 分别改读 `BrandConfig.current.appTitle` 与 `BrandConfig.current.defaultPackageName`。
   - `ateng-solid-app/lib/core/platform/wechat_auth_facade.dart`：微信授权 `state` 改为 `BrandConfig.current.storageKey('auth')`（保持原厂 `'solid_app_auth'`，零新增配置字段）。
2. **`SolidTheme` 主色阶动态派生**：
   - 改造 [`lib/core/theme/solid_theme.dart`](../../ateng-solid-app/lib/core/theme/solid_theme.dart)：`SolidTheme.light({brand})` 与 `SolidTheme.dark({brand})` 根据 `brand.primaryColorLight` / `brand.primaryColorDark` 动态计算 `primaryHover` 与 `primarySoft`——主色仍为默认钴蓝（`#1D4ED8` / `#3B82F6`）时保持原厂 `SolidThemeTokens` 精确常量值；换色时浅色采用 `Color.lerp(primary, Colors.black, 0.18)` 与 `Color.lerp(primary, Colors.white, 0.92)`，深色采用 `Color.lerp(primary, Colors.black, 0.14)` 与 `primary.withValues(alpha: 0.14)`。由此 `adapters/app.mjs` 仅改写 `BrandConfig` 两枚主色即可联动全站主题，无需侵入 `solid_theme_tokens.dart`。
3. **应用标题单源化**：
   - `ateng-solid-app/lib/app/app.dart` 的 `onGenerateTitle` 改为直读 `BrandConfig.current.appTitle`（避免与 ARB 静态 `"Ateng Solid"` 割裂；脱壳阶段同步刷新 `lib/l10n/app_{zh,en}.arb` 与 `lib/l10n/app_localizations_{zh,en}.dart` 中的 `appTitle`，杜绝无 Flutter SDK 脱壳时触发残留报警）。
4. **`scripts/check-mall-prune.sh` 动态解析 Dart 包名**：
   - 改造 [`ateng-solid-app/scripts/check-mall-prune.sh`](../../ateng-solid-app/scripts/check-mall-prune.sh) 第 26 行写死的 `package:ateng_solid_app/features/mall/`，改为从目标目录 `pubspec.yaml` 的 `name:` 动态提取当前包名（`pkg_name="$(awk '/^name:[[:space:]]*/ {print $2; exit}' "$target_dir/pubspec.yaml")"`），保证白标改包名后商城零残留检查依然精准有效。
5. **单测动态断言化（消除脱壳假阳性）**：
   - `ateng-solid-app/test/core/brand_and_theme_test.dart`：改基于 `BrandConfig.current` 动态断言 `storagePrefix`、`storageKey`、`primaryColorLight`、`primaryColorDark`、`resolveMonogram()` 以及 `SolidTheme.light()/dark()` 主色；
   - `ateng-solid-app/test/features/mall/{mall_after_sale_test,mall_cashier_pay_and_order_test,mall_cart_address_checkout_test}.dart`：改用 `BrandConfig.current.storageKey('first_launch_completed')` 与 `BrandConfig.current.storageKey('auth_token')` 替代硬编码 `'solid_app_*'`；
   - `ateng-solid-app/test/core/entry_link_parser_and_version_test.dart`、`ateng-solid-app/test/features/member/settings_scanner_about_and_update_test.dart`、`ateng-solid-app/test/integration/spec12b_cross_slice_integration_test.dart`、`ateng-solid-app/test/features/mall/{mall_browse_and_deeplink_test,mall_cross_slice_integration_test,mall_foundation_test}.dart`：统一动态引用 `BrandConfig.current.urlScheme` 替代硬编码 `'atengsolid'`，并将 `test/support/fake_platform_facades.dart` 等测试桩中写死的 `Ateng Solid` / `io.github.atengk.solid.app` / `solid_app` 收口至 `BrandConfig.current`。

### 2.2 `ateng-solid-server` 裁剪漂移修复（零生产业务代码改动）

1. 在 `ateng-solid-server/ateng-solid-cloud/ateng-solid-cloud-system/src/test/java/io/github/atengk/solid/cloud/system/CloudSystemExtAuthSocialAssemblyIntegrationTest.java` 中，为验证 `ext-member` 自动共享装配 `ateng-boot-social` 的测试方法 `shouldEnableSharedSocialDynamicallyWhenOnlyExtMemberEnabled()` 外层包裹 `// === EXT:MEMBER_CFG:START ===` ~ `// === EXT:MEMBER_CFG:END ===` 围栏，避免保留 `auth-social` 单裁 `member` 时运行失败。
2. 在 [`scripts/customize/extensions-manifest.mjs`](../../scripts/customize/extensions-manifest.mjs) 的 `member.server` 中同步补登该 `javaMarkerBlocks` 条目以及 `Spec 12A` 新增的 3 条匿名放行路径（`/app/auth/wx-app/login`、`/app/auth/apple/login`、`/app/auth/app-version/check`，同步写入 `gatewayExcludePaths` 与 `securityExcludePaths`）。

---

## 3. 工作区运维与全栈脚本纳管（`scripts/workspace.sh` & `scripts/solid.sh`）

### 3.1 `scripts/workspace.sh` 补齐项

`REPOS` 已在 `Spec 12B` 注册 `ateng-solid-app`，本期补齐其余两处挂接：

| 位置 | 改动内容 |
| :--- | :--- |
| `get_repo_adapter_file()` | 新增 `ateng-solid-app) printf '%s\n' "scripts/customize/adapters/app.mjs" ;;`，启用 `sync-tools` / `check-tools` 单仓脱壳工具单向分发与防漂移校验 |
| `check_toolchain()` | 当 `ateng-solid-app` 目录存在时追加可选 `flutter` / `dart` 版本检测；**未安装 Flutter SDK 时仅输出 `log_warn` 放行**，绝不阻断纯 Java / Vue 开发机执行 `workspace.sh init` |

### 3.2 `scripts/solid.sh` 非 Web 原生目标 `app` 契约

原生 Flutter App 无本地 HTTP Dev Server 端口与后台守护进程生命周期，严禁塞入 `web_*` 函数族；新增独立轻量 `app_*` 函数族，并与 `scripts/customize/templates/runtime-and-deploy.mjs` `renderWorkspaceRuntimeSh` 按 `id.keepApp` 保持 1:1 对称生成与裁剪：

| 子命令 / 别名 | 行为契约与容错语义 |
| :--- | :--- |
| 目标别名 | `app \| flutter`，目录 `APP_DIR="$ROOT_DIR/ateng-solid-app"` |
| `check app` | 巡检 `pubspec.yaml`、`flutter`/`dart` 版本、`.dart_tool/package_config.json`（是否已 `flutter pub get`）与 `config/dart_defines.local.json`（缺失仅 `WARN` 提示复制模板）；**`check all` 中若 `$APP_DIR` 存在但宿主机缺 Flutter SDK，仅输出 `WARN` 跳过不置失败** |
| `build app [--apk]` | 进入 `$APP_DIR` 依次执行与 [`ateng-solid-app/AGENTS.md`](../../ateng-solid-app/AGENTS.md) 对齐的完整离线门禁：`flutter pub get` ➔ `dart format --output=none --set-exit-if-changed .` ➔ `flutter analyze --fatal-infos` ➔ `flutter test --exclude-tags live-backend` ➔ `bash scripts/check-mall-prune.sh`；显式传 `--apk` 时追加 `flutter build apk --debug`；**`build all` 保持仅构建 `server + $OPT_WEB_VARIANT`** |
| `status app` / `status all` | 展示 `ateng-solid-app` 检出状态、Flutter 工具链就绪摘要与建议调试后端地址（iOS 模拟器 / `adb reverse`：`http://127.0.0.1:28100`；Android 模拟器：`http://10.0.2.2:28100`），不显示虚假端口或 PID |
| `start` / `stop` / `restart` / `logs` / `test app` | 明确拒绝并打印中文原生调试与测试命令引导（`flutter run --dart-define-from-file=config/dart_defines.local.json`、`flutter test --exclude-tags live-backend`、`SOLID_LIVE_API_BASE_URL=http://127.0.0.1:28100 flutter test -P live`）；**`start all` / `stop all` / `restart all` 严守低内存默认约定（仅拉起 `server + admin-web`）** |
| `test all --suite app` | 托管聚合离线社交替身与后端参数切换，全程不启动 `ateng-solid-mp:28002` 与 `wechat-mp-mock-server.ts`（详述见第 4.1 节） |

---

## 4. 根仓 `e2e/` 原生 App 全栈双态验收体系与离线社交协议替身

### 4.1 配置、第 27 档 `--suite app` 编排与进程解耦

1. **运行时配置扩展（`e2e/src/core/config.ts` & `e2e/.env.example`）**：
   - 新增可选 `nativeAppSocialMockUrl`（读取 `E2E_NATIVE_APP_SOCIAL_MOCK_URL`，纳入 `assertSafeTargetUrl` 本地安全护栏，支持外部预设跳过自启）。
2. **编排规划升级（`e2e/src/core/orchestration.ts` & `e2e/tests/unit/orchestration.spec.ts`）**：
   - `TestSuiteTier` 新增第 **27 档 `app`**，聚合双步依次执行 `@app-member`（切片 1，`tenant=true, captcha=false`）➔ `@app-mall`（切片 2，`tenant=true, captcha=false`）；
   - `--suite all` 的 `grepInvert` 追加 `@app-member|@app-mall`，严守纯内核 `ext=off` 基线零干扰。
3. **独立套件文件与双标签解耦**：
   - 新建 `e2e/tests/e2e/ext-member-app.spec.ts`（双标签 `@ext-member @app-member`）与 `e2e/tests/e2e/ext-mall-app.spec.ts`（双标签 `@ext-mall @app-mall`），两者**零调用 `createMpPage`、零依赖 `ateng-solid-mp:28002`**；
   - **`--suite app`** 仅启动后端 + 双轨管理端 + `native-app-social-mock-server.ts`（**不拉起 `ateng-solid-mp:28002` 与 `wechat-mp-mock-server.ts`**）；
   - **`--suite ext-member` / `--suite ext-mall`** 因共享标签自动覆盖小程序 H5 与原生 App 完整用例集合（`ext-member` 切片同时托管 `wechat-mp-mock-server.ts` 与 `native-app-social-mock-server.ts`）。
4. **`scripts/solid.sh test` 参数注入矩阵**（Cloud 态 `SOLID_EXT_MEMBER_*` 同步注入 `cloud-auth` 与 `cloud-system`；非环境变量的 Spring CLI 覆写通过 `--app-args` 透传至单体与 `cloud-system`）：
   - `@app-member` 与 `ext-member` 切片注入：`--ateng.solid.ext.member.wechat-open-base-url=${TEST_NATIVE_APP_SOCIAL_MOCK_URL}`、`--ateng.solid.ext.member.apple.issuer-uri=${TEST_NATIVE_APP_SOCIAL_MOCK_URL}`、`--ateng.solid.ext.member.apple.jwks-uri=${TEST_NATIVE_APP_SOCIAL_MOCK_URL}/auth/keys`、`--ateng.solid.ext.member.apple.token-uri=${TEST_NATIVE_APP_SOCIAL_MOCK_URL}/auth/token`、`--ateng.solid.ext.member.apple.revocation-uri=${TEST_NATIVE_APP_SOCIAL_MOCK_URL}/auth/revoke`、`--ateng.solid.ext.member.apple.allow-insecure-http=true`、`--ateng.solid.ext.member.account-delete-reauth-window=5s`；
   - `@app-mall` 切片复用既有 `ext-mall` 参数矩阵（`ext-member` + `ext-mall` + `ext-pay` + `mock-login` + `mock-pay` + `order-expire-seconds-override=25` + `scheduler.fixed-delay-ms=5000`）。

### 4.2 单一聚合原生 App 离线社交协议替身（`e2e/src/mocks/native-app-social-mock-server.ts`）

保持现有 `e2e/src/mocks/wechat-mp-mock-server.ts` 专注微信小程序不变；新建零第三方依赖、基于纯 Node `node:http` + `node:crypto` 的单进程单端口替身（绑定 `127.0.0.1:0` + `--ready-file` 原子写就绪文件，导出 `startNativeAppSocialMockServer`、`NativeAppSocialMockClient` 与 CLI 入口，并配套离线单测 `e2e/tests/unit/native-app-social-mock-server.spec.ts`）：

| 协议域 / 端点 | 默认响应行为 | 控制面与故障注入模式（`/__mock/mode`） |
| :--- | :--- | :--- |
| `GET /__mock/health` · `POST /__mock/{mode,reset}` · `GET /__mock/requests` | 健康探测、模式切换、请求留痕查询与按用例重置 | 支持断言 `client_secret`、吊销令牌与请求计数 |
| `POST /__mock/apple/sign-id-token` | 使用进程启动时生成的真实 RSA-2048 密钥对动态签发标准 `RS256` JWT `identityToken`（含 `iss`/`aud`/`sub`/`email`/`nonce` SHA-256 hex/`exp`） | 支持指定 `sub`/`aud`/`email`/`rawNonce`/过期时间 |
| `GET /sns/oauth2/access_token` | 微信开放平台 App 授权换码，按 `code` 返回确定性 `access_token`/`openid`/`unionid`（无明文密钥泄漏） | `wx-code-invalid`：返回 `{"errcode":40029,"errmsg":"invalid code"}` |
| `GET /sns/userinfo` | 返回微信开放平台 `openid`/`unionid`/`nickname`/`headimgurl`/`sex` | 关联同一 `unionid` 支撑跨 `WECHAT_MP` / `WECHAT_APP` 归并 |
| `GET /auth/keys` | 返回匹配上述 RSA-2048 公钥的 Apple 标准 JWKS JSON | — |
| `POST /auth/token` | 解析 `x-www-form-urlencoded` 表单（`client_id`/`client_secret`/`code`/`grant_type`），校核 `client_secret` 为合法 `ES256` JWT 头部与签名结构并返回确定性 `refresh_token` 与 `id_token` | `apple-token-sub-mismatch`：返回不一致 `sub` 的 `id_token`；`apple-token-error`：返回 HTTP `400` 错误载荷 |
| `POST /auth/revoke` | 解析表单（`client_id`/`client_secret`/`token`/`token_type_hint=refresh_token`）并留痕吊销明细，返回 HTTP `200` | `apple-revoke-error`：返回 HTTP `500`，验证服务端尽力吊销降级不回滚注销事务 |

### 4.3 `ext=off` 纯内核零回归增量与纯规则扩展

1. 扩展 `e2e/src/core/ext-member-rules.ts`：
   - `EXT_MEMBER_TABLES` 补 `ext_member_app_version`；
   - `EXT_MEMBER_MENU_IDS` 补 `66300 ~ 66304`；
   - `EXT_MEMBER_ADMIN_ROUTES` 补 `/ext/member/versions`；
   - `EXT_MEMBER_CODES` 补 `127024 ~ 127034`；
   - `MemberSmsScene` 补 `'DELETE_ACCOUNT'`。
2. 扩展 `e2e/src/pages/ext-member-actions.ts`（覆盖 `smoke.spec.ts` 与 `cloud-parity.spec.ts`）：
   - `verifyMemberExtOffEndpointsRejected` 补齐 `/app/auth/wx-app/login`、`/app/auth/apple/login`、`/app/auth/app-version/check`、`/app/member/identities`、`/app/member/account/delete` 与 `/admin/ext/member/versions/page`；
   - `verifyMemberExtOffPagesNotFound` 补齐双管理端直访 `/ext/member/versions` 落 `404`。

### 4.4 `@ext-member @app-member` 双态闭环清单（`e2e/tests/e2e/ext-member-app.spec.ts`）

扩展 `ExtMemberApiClient` 支持 `X-Client-App-Id`、`X-Client-Channel`、`X-App-Platform`、`X-App-Version` 及 `Spec 12A` 全部新端点，单用例兼容 `--mode monolith` / `--mode cloud` 与双管理端 Project：

1. **Cloud 零信任与 4 表物理核验**：Cloud 态直击 `cloud-auth`/`cloud-system` 缺 `SA-SAME-TOKEN` 返 `403`；只读 DB 核验 `ext_member_{user,identity,client,app_version}` 4 表与 `ext_member_identity.revoke_token` 列存在。
2. **双轨管理端 `66200` 四渠道终端与 `66300` 版本发布 CRUD**：
   - 通过 UI 新建并核验 `MOBILE_APP`（零密钥独立品牌租户锁）、`WECHAT_APP`（`appSecret` 密文落库不回显）、`APPLE`（动态生成测试 P-256 `secp256r1` PKCS#8 `.p8` 私钥与 `appleTeamId`/`appleKeyId`，验证密文落库与留空编辑不覆盖）；
   - 在 `66300 版本发布` 通过双轨 UI 完成 `ANDROID`/`IOS` 版本新增、编辑、发布与停用，调用 `GET /app/auth/app-version/check` 验证 `UP_TO_DATE`、`OPTIONAL`、`FORCE` 三态与独立品牌租户归属隔离。
3. **`STANDALONE` 独立品牌 App 锁定与 `127008` 拦截**：携 `X-Client-App-Id` + `X-Client-Channel: MOBILE_APP` 请求 `boot-config`，断言返回 `wechatAppEnabled`/`appleLoginEnabled` 且强锁目标租户；篡改不一致 `X-Tenant-Id` 或跨借平台共享凭据断言返回 `127008`。
4. **微信 App 登录、同租户 `union_id` 跨端归并与身份管理底线**：
   - 经 `POST /app/auth/wx-app/login` 穿透离线替身建档，验证同 `union_id` 跨 `WECHAT_MP` 与 `WECHAT_APP` 归并同一 `member_id`（并测 `wx-code-invalid`）；
   - 经 `POST /app/auth/apple/login` 穿透离线替身完成 `RS256` 验签、`nonce` SHA-256 核对与 `authorizationCode` 换 `refresh_token` 密文写入 `revoke_token`（并测 `apple-token-sub-mismatch`）；
   - 调 `GET /app/member/identities`、`POST /app/member/bind-{wx-app,apple}`、`DELETE /app/member/identities/{channelType}` 验证绑定、解绑 Apple 触发 `/auth/revoke` 以及**严禁解绑最后一个可用登录凭证**。
5. **双轨即时自助注销闭环（短信验证码 vs `5s` 重认证窗口 `127027` + Apple 吊销）**：
   - 已绑手机号会员调用 `POST /app/auth/sms/send`（`scene=DELETE_ACCOUNT`，验证未登录 `401` 与传入他人手机号 `127004`），只读 Redis 取码后调 `POST /app/member/account/delete` 完成注销，验证主表匿名化软删（`deleted=id`、`phone=NULL`、`nickname="已注销用户"`）、`ext_member_identity` 物理清空、全端强退 `satoken-app`（原令牌返 `401`）且再次登录视为全新账号；
   - 纯三方未绑手机 Apple 会员（注入 `account-delete-reauth-window=5s`）：账号 A 登录后立即注销成功并核验替身收到 `/auth/revoke`（再切 `apple-revoke-error` 故障模式验证尽力吊销失败不回滚注销事务）；账号 B 登录后真实等待约 `6s` 超窗，尝试注销断言触发 **`127027`**，重新走一次 Apple 登录刷新 `loginAtEpochSec` 后成功注销。

### 4.5 `@ext-mall @app-mall` 双态闭环清单（`e2e/tests/e2e/ext-mall-app.spec.ts`）

零公网、零后端改动，复用双轨管理端 + `/app/mall/**` 原生协议直调 + 只读 DB 探针：

1. **双管理端微信商户 `appPayAppId` 与动态 `availablePayChannels`**：在双轨管理端 `ext-pay` 商户抽屉为测试租户创建/编辑 `WECHAT_PAY` 商户可选 `appPayAppId`（验证更新回显及切非微信渠道自动置空），同时配置默认 `ALIPAY`（Node `crypto.generateKeyPairSync('rsa', { modulusLength: 2048 })` 临时生成 PKCS#8 公私钥，零公网）与默认 `MOCK` 商户；断言 `MallOrderPreviewVO` 与 `MallOrderVO` 动态返回有序 `availablePayChannels`（`[WECHAT_PAY, ALIPAY, MOCK]`）；微信支付 V3 `appPayAppId` 底层请求透传继续由既有后端单测 `PayCoreEngineUnitTest` 守卫。
2. **支付宝 `APP` 支付零公网 RSA2 加签与 `time_expire` 格式修复验证**：下单后调用 `POST /app/mall/orders/{orderNo}/pay`（`channel=ALIPAY, tradeScene=APP`），零公网获取真实 `orderString`，断言含 `sign_type=RSA2`、非空 `sign` 且 `biz_content.time_expire` 严格匹配 `^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$`（非 RFC3339），并使用临时 RSA 公钥验证签名或字段完整性。
3. **同渠道跨 `tradeScene`（`H5 ➔ APP`）先查后关重建**：同一未付单先以 `MOCK + H5` 发起支付获 `payOrderNo1`，再以 `MOCK + APP` 重拉支付获新 `payOrderNo2`（`payOrderNo2 != payOrderNo1`），只读 DB 断言旧支付单已关单，并对 `payOrderNo2` 完成 `MOCK` 回调推进 `PENDING_SHIP`。
4. **`MemberAccountDeletionGuard` 在途订单 / 售后阻断 `127026` 闭环**：持 `PENDING_PAY`、`PENDING_SHIP`、`SHIPPED` 在途订单或 `APPLIED` 在途售后的会员尝试注销，断言拦截返回 **`127026`**；全部完结后再次发起注销立即成功放行。

---

## 5. 脚手架脱壳定制引擎 `SCHEMA_VERSION = '1.4'` 与 `adapters/app.mjs` 规格

### 5.1 Schema `1.4` 契约、三域标识安全派生与硬校验

涉及 [`scripts/customize/schema.mjs`](../../scripts/customize/schema.mjs)、[`scripts/customize/derive.mjs`](../../scripts/customize/derive.mjs) 与 [`scripts/customize/index.mjs`](../../scripts/customize/index.mjs)：

- **版本号与取值**：`SCHEMA_VERSION = '1.4'`，`SUPPORTED_SCHEMA_VERSIONS = ['1.0', '1.1', '1.2', '1.3', '1.4']`，`VALID_APP_VARIANTS = ['app', 'none']`。
- **新增字段与 CLI 参数映射**：

| 字段层级 | 键名 | CLI 参数 | 取值 / 派生规则与硬校验 |
| :--- | :--- | :--- | :--- |
| 顶层 | `appVariant` | `--app` / `--app-variant` | `'app' \| 'none'`；交互向导、`--init-config` 与 `project-customize` Skill 必问且默认推荐 **`'none'`** |
| `overrides` | `appRepoName` | `--app-repo-name` | `full`: `<artifactPrefix>-app`；`brand`: `'ateng-solid-app'`（校验 slug 与保留标识） |
| `overrides` | `appDartPackage` | `--app-dart-package` | `full`: `slugToSnake(projectSlug) + '_app'`（强制 `^[a-z][a-z0-9_]*$` + Dart 保留关键字黑名单）；`brand`: `'ateng_solid_app'` |
| `overrides` | `appDisplayName` | `--app-title` | 未传时保留 `mall` 为 `${brandShortName} 商城`，单裁 `mall` 为 `${brandShortName}` |
| `overrides` | `appId` | `--app-id` | 统一双端包名：2~5 段纯小写字母数字交集（每段 `^[a-z][a-z0-9]*$`，禁 `-`/`_`/Java 与 Kotlin 关键字/`com.example.*`/`io.github.atengk.*`） |
| `overrides` | `appAndroidId` | `--app-android-id` | 可选独立覆写 Android `namespace`/`applicationId`：允许 `_`，**严禁 `-`**，禁关键字与 `com.example.*`/`io.github.atengk.*` |
| `overrides` | `appIosBundleId` | `--app-ios-bundle-id` | 可选独立覆写 iOS `PRODUCT_BUNDLE_IDENTIFIER`：允许 `-`，**严禁 `_`**（防 App Store 拒收），禁 `com.example.*`/`io.github.atengk.*` |
| `overrides` | `appUrlScheme` | `--app-scheme` | `full`: 去连字符紧凑小写字母数字（如 `acme-erp` ➔ `acmeerp`，校验 `^[a-z][a-z0-9]{2,31}$` 且禁含 `atengsolid`）；`brand`: `'atengsolid'` |

- **三域应用 ID 无冲突默认派生与无后端强校**：
  1. `brand` 模式完整保留 `ateng_solid_app`、`io.github.atengk.solid.app`、`solid_app`、`atengsolid` 不变，仅换 `shortName`、`appTitle`、主色与 Logo 模式。
  2. `full` 模式下若未传 `--app-id` 但存在 `javaPackage`，先移除各段中的 `_` 收敛为双端合法字母数字交集；末段非 `app` 且段数 `< 5` 时追加 `.app`（如 `com.acme.erp` ➔ `com.acme.erp.app`，对齐上游 `io.github.atengk.solid.app`）。
  3. `full` 模式保留 `app` 且无 `javaPackage`（`serverMode === 'none'` 或 `single-app`）时，**强校验必填 `--app-id`（或同时显式提供 `--app-android-id` 与 `--app-ios-bundle-id`）**，严禁默放 `com.example.*` 流入应用商店构建。
  4. `appStoragePrefix` 在 `full` 模式派生为 `${slugToSnake(storagePrefix)}_app`（对齐原厂 `solid_app` 下划线风格）。
- **隐式旧清单（`1.0 ~ 1.3`）向后兼容收敛（对称 `mpVariant`）**：
  - 全 `none` 校验扩展为四端（`serverMode`/`adminWebVariant`/`mpVariant`/`appVariant`）不可全为 `'none'`；
  - 显式 `--app app`（或清单显式 `appVariant: 'app'`）且 `serverMode !== 'none'` 时，若 `extensions` 排除 `member`，直接前置报错拦截；
  - 未显式传入 `appVariant` 时：无 `ateng-solid-app/` 目录归 `'none'`；有目录且（`serverMode === 'none'` 或 `extensions` 含 `member`）归 `'app'`；有目录、`serverMode !== 'none'` 且显式排除 `member` 时自动收敛 `'none'`（物理移除 `ateng-solid-app/`）并记录告警 `APP_AUTO_PRUNED_WITHOUT_MEMBER`。
- **`single-app` 单仓正交探测**：
  - 在 `detectWorkspaceContext` 中判定 `pubspec.yaml` 存在且含 `sdk: flutter`（与 `pom.xml`/`package.json` 完全正交，零抢占）；
  - 强校验 `serverMode`/`adminWebVariant`/`mpVariant` 均为 `'none'`、`appVariant === 'app'` 且 `extensions` 含 `member`（允许 `--extensions member` 单裁商城，禁止 `--extensions none`）。

### 5.2 `extensions-manifest.mjs` `mall.app`、`e2e` 与 `member.server` 映射

1. 扩展 `ExtensionSpec` 新增 `app: { moduleDirs, extraPaths, dartMarkerBlocks, yamlMarkerBlocks }`；同步升级 `normalizeExtensionsManifest`、`collectExtensionExclusionPaths`（支持 `'app'` 作用域）与 `pruneFrontendExtensionAssets`（`targetKey = 'app'`，`dartMarkerBlocks` 复用 `stripJsMarkerBlocks` 剥离 `// === EXT:MALL:START/END ===`，`yamlMarkerBlocks` 复用 `stripYamlMarkerBlocks` 剥离 `# === EXT:MALL:START/END ===`）。
2. **`mall.app` 精确清册**（与 [`check-mall-prune.sh`](../../ateng-solid-app/scripts/check-mall-prune.sh) 1:1 锁定）：
   - `moduleDirs`: `['lib/features/mall', 'test/features/mall']`
   - `extraPaths`: `['test/live/live_mall_smoke_test.dart']`
   - `dartMarkerBlocks`（4 文件、8 对围栏，`markerId: 'MALL'`）：`lib/app/mall_wiring.dart`、`lib/app/router/app_routes.dart`、`lib/app/router/app_router.dart`、`lib/features/member/providers/legal_docs_provider.dart`
   - `yamlMarkerBlocks`（1 文件、1 对围栏，`markerId: 'MALL'`）：`pubspec.yaml`（精准移除 `tobias` 与 `share_plus`）
3. **`member` 与 `mall` 跨端增量补齐**：
   - `member.server` 补齐 3 条 Spec 12A 匿名放行路径（`/app/auth/wx-app/login`、`/app/auth/apple/login`、`/app/auth/app-version/check`）与 `CloudSystemExtAuthSocialAssemblyIntegrationTest` `EXT:MEMBER_CFG` Java 围栏；
   - `member.e2e.extraPaths` 追加 `e2e/src/mocks/native-app-social-mock-server.ts`、`e2e/tests/unit/native-app-social-mock-server.spec.ts` 与 `e2e/tests/e2e/ext-member-app.spec.ts`；
   - `mall.e2e.extraPaths` 追加 `e2e/tests/e2e/ext-mall-app.spec.ts`。

### 5.3 `scripts/customize/adapters/app.mjs` 脱壳与单裁商城流程

1. **步骤 0（`full` 扩展裁剪与 `pubspec.lock` 清理）**：未选中 `mall` 时调用 `pruneFrontendExtensionAssets(appDir, prunedSpecs, 'app', ops)`；在 `full` 改 Dart 包名或单裁 `mall` 场景下删除过期 `pubspec.lock`（并在 `nextSteps` 提示执行 `flutter pub get` 重建）。
2. **步骤 1（Dart 包名、全仓导入与本地化标题重写）**：`full` 模式改写 `pubspec.yaml` 的 `name` 与 `description`，批量改写 `lib/**/*.dart` 与 `test/**/*.dart` 中 `package:ateng_solid_app/` ➔ `package:<appDartPackage>/`（零误伤第三方包）；同步改写 `lib/l10n/app_{zh,en}.arb` 与 `lib/l10n/app_localizations_{zh,en}.dart` 中的 `appTitle`。
3. **步骤 2（Android 与 iOS 双原生工程改写）**：
   - **Android**：`android/app/build.gradle.kts` 改写 `namespace` 与 `applicationId` 为 `<appAndroidId>`；`MainActivity.kt` 改写 `package` 并复用 `fs-ops.mjs#moveJavaPackageTree` 物理迁包且清理空父目录；`android/app/src/main/AndroidManifest.xml` 改写 `android:label` 为 `<appDisplayName>` 与 Deep Link `android:scheme` 为 `<appUrlScheme>`。
   - **iOS**：`ios/Runner.xcodeproj/project.pbxproj` 全量替换 6 处 `PRODUCT_BUNDLE_IDENTIFIER`（`Runner` 3 处 ➔ `<appIosBundleId>`、`RunnerTests` 3 处 ➔ `<appIosBundleId>.RunnerTests`）；`ios/Runner/Info.plist` 改写 `CFBundleDisplayName`（`<appDisplayName>`）、`CFBundleName`（`<appDartPackage>`）、`CFBundleURLName`（`<appIosBundleId>`）与 `CFBundleURLSchemes`（`<appUrlScheme>`，均走 `escapeXml`）；`ios/Runner/Runner.entitlements` 保持 `applinks:example.com` 安全占位并在 `nextSteps` 引导实名配置。
4. **步骤 3（`BrandConfig` 单源与单源 Logo 槽位）**：改写 `lib/core/config/brand_config.dart` 的 `shortName`、`appTitle`、`storagePrefix`（`full` 改 `appStoragePrefix`、`brand` 保留）、`primaryColorLight` / `primaryColorDark`（由 `derive.mjs` `palette` 转为 `Color(0xFF<RRGGBB>)`）、`urlScheme`（`full` 改 `appUrlScheme`）、`defaultPackageName`（`full` 改 `appAndroidId`）；传入 `--logo` 时拷贝至 `assets/brand/logo.<ext>` 并设 `BrandMarkMode.custom` 与 `customLogoAsset: 'assets/brand/logo.<ext>'`，未传 `--logo` 时切换为 `BrandMarkMode.monogram` 首字母几何徽标（不引入位图缩放依赖，`nextSteps` 引导下游按需刷新多分辨率原生图标与闪屏）；`legalEntityName`、`supportEmail`、`icpRecordNo`、`appFilingNo` 保持安全占位，严禁写入虚构实名信息。
5. **步骤 4（治理文件、忽略保护与下游 AI 文档）**：完整保护 `LICENSE`（Apache-2.0，不伪造不存在的 `NOTICE`）与全部本地忽略文件（`config/dart_defines.local.json`、`android/key.properties`、`android/local.properties`、`*.iml`）；`full` 模式替换 `.github/`（`ci.yml`、模板、`dependabot.yml`、`CODEOWNERS`）、`.cliff.toml`、`scripts/release.sh`、`SECURITY.md`、`CONTRIBUTING.md` 中的上游坐标，并经 `templates/downstream-docs.mjs` 生成下游二开态 `AGENTS.md`、`README.md`、`CONTEXT.md`、`llms.txt` 与 `docs/agents/{extension-guide,issue-tracker}.md`（支持 `--keep-upstream-docs`）。

### 5.4 `guards.mjs` 5 项缺口补齐、`fs-ops.mjs#L593` 修复、`root.mjs`/模板与 `--verify`

1. **[`guards.mjs`](../../scripts/customize/guards.mjs) 5 项必补缺口**：
   - 新增 `APP_ANCHORS = ['sdk: flutter', 'flutter_riverpod', 'go_router', 'dio']` 并纳入 `captureFoundationSnapshot` / `verifyFoundationIntegrity`；
   - `CODE_AND_BUILD_EXTS` 补齐 `.dart`、`.kts`、`.gradle`；`TEXT_SCAN_EXTS` 补齐 `.dart`、`.kt`、`.kts`、`.gradle`、`.swift`、`.plist`、`.pbxproj`、`.xcconfig`、`.arb`、`.entitlements`、`.xcprivacy`；
   - `stripExtensionAnchors` 补齐 `.dart`（`stripJsMarkerBlocks`）与 `pubspec.yaml`（`stripYamlMarkerBlocks`）预剥离，防止单裁 `mall` 时误报底座引用下降；
   - `ignoreDirs` 补齐 `.dart_tool`、`build`、`coverage`、`.gradle`、`Pods`、`.symlinks`、`ephemeral`、`DerivedData`、`.fvm`；`shouldScanTextFile` 豁免 `pubspec.lock`、`Podfile.lock`、`dart_defines.local.json`、`key.properties`、`local.properties`、`.flutter-plugins-dependencies`、`Generated.xcconfig`、`flutter_export_environment.sh`、`GeneratedPluginRegistrant.*`、`*.iml`；
   - `checkPrereleaseFoundation` 补扫 `appDir/pubspec.yaml` 中的本地 `path: ../` 联调依赖；`scanResiduals` `fullChecks` 补齐 `ateng_solid_app`、`solid[-_]app` 与 `atengsolid`。
2. **[`fs-ops.mjs`](../../scripts/customize/fs-ops.mjs)**：`walkFiles` 默认忽略目录同步补齐 Flutter / 原生构建缓存目录；修正第 593 行 `cleanupCustomizerTools` 单仓分支笔误（`id.mpDir` ➔ `context.mpDir`）并追加 `appFinalDir` 清理分支。
3. **`adapters/root.mjs` 与 `templates/` 联动**：`!id.keepApp` 物理删除 `ateng-solid-app/`；更新 `workspace.sh` `REPOS` 与 `get_repo_adapter_file()`、`.gitignore`、Monorepo 嵌套 `.git`/`.github`/`.githooks`/重复规约清理与目录重命名；`renderWorkspaceRuntimeSh` 按 `id.keepApp` 对称保留或裁净 `app` 目标；`renderMonorepoCiYaml` 在 `keepApp` 时生成 `app_changed` 与 `ubuntu-latest` `app-ci`（`subosito/flutter-action` 执行格式 + 严格分析 + 离线单测 + Debug APK，保留 `mall` 时附跑 `check-mall-prune.sh`，**默认不在 Monorepo 模板中硬塞高成本 `macos-latest` Job**）。
4. **[`index.mjs`](../../scripts/customize/index.mjs) `--verify` 与报告字段**：`report.stackProfile` 新增 `appVariant`、`report.derivedIdentity` 新增 `appRepoName`/`appDartPackage`/`appDisplayName`/`appAndroidId`/`appIosBundleId`/`appUrlScheme`、`report.verifyReport` 新增 `appPassed`；开启 `--verify` 且 `keepApp` 时探测 `flutter` 命令——存在则运行 `flutter pub get && dart format --output=none --set-exit-if-changed . && flutter analyze --fatal-infos && flutter test --exclude-tags live-backend`；缺失时在全栈工作区告警放行（`VERIFY_APP_SKIPPED_NO_FLUTTER`、`appPassed: null`），在 `single-app` 单仓模式下硬失败（`appPassed: false`）。

---

## 6. 测试接缝与全量验收矩阵

全部验证收敛于 **4 条清晰测试接缝**，并正式归口 `Spec 12B` / `Spec 12C` 快速交付期暂缓实跑的 `ateng-solid-app` 全量离线门禁与本地真连冒烟：

| 测试接缝 | 层级与职责 | 核心覆盖范围 | 标准验收命令 |
| :--- | :---: | :--- | :--- |
| **1. 根仓黑盒 E2E + 原生 App 离线社交替身** | 最高层 · 零模拟器 | `native-app-social-mock-server.ts` 单测、编排 27 档单测、`ext=off` 增量守卫（`smoke`/`cloud`）、`@ext-member @app-member` 与 `@ext-mall @app-mall` 单体/Cloud 双态闭环（`--suite app` 零依赖 `28002`） | `pnpm --dir e2e run typecheck && pnpm --dir e2e run test:unit`<br>`bash scripts/solid.sh test all --mode monolith --suite app`<br>`bash scripts/solid.sh test all --mode cloud --suite app`<br>`bash scripts/solid.sh test all --mode monolith --suite smoke`<br>`bash scripts/solid.sh test all --mode cloud --suite cloud` |
| **2. `ateng-solid-app` 离线门禁、双态裁剪与真连冒烟** | 子仓闭环 · 归口 `Spec 12B`/`12C` | 源头收口后的格式、严格分析、全量离线 Unit/Widget 测试、`EXT:MALL` 临时副本剥离验证、可选 Debug APK 及本地 `28100` 真连契约冒烟 | `bash scripts/solid.sh build app`（可选 `--apk`）<br>`SOLID_LIVE_API_BASE_URL=http://127.0.0.1:28100 flutter test -P live`（在 `ateng-solid-app/` 执行） |
| **3. 脚手架脱壳 CLI 黑盒与自适应真实仓拷贝回归** | 最高层 · 零 Flutter 硬依赖 | 先更新 `copyRealWorkspaceWithoutHeavyDirs` 跳过 `.dart_tool`/`build`/`coverage`/`.gradle`/`Pods`/`ephemeral` 与本地忽略文件/`*.iml`；必跑全端含 `app`、`single-app`、`single-app --extensions member` 单裁商城、三域 ID 校验与双端覆写、无 `javaPackage` 拦截 `com.example.*`、旧 `v1.3` 隐式兼容 `APP_AUTO_PRUNED_WITHOUT_MEMBER`、Monorepo `app-ci` 与双红线守卫；本机检测到 `flutter` 且未设 `SOLID_SKIP_FLUTTER_VERIFY=1` 时自动对真实裁剪副本实跑 `flutter analyze --fatal-infos && flutter test --exclude-tags live-backend` | `node --test scripts/customize/tests/*.test.mjs` |
| **4. 工作区语法、规约防漂移与后端围栏单测** | 静态与局部单测 | Shell 语法校验、`check-rules`/`check-tools` 分发防漂移、`CloudSystemExtAuthSocialAssemblyIntegrationTest` 围栏补齐后回归 | `bash -n scripts/workspace.sh scripts/solid.sh ateng-solid-app/scripts/check-mall-prune.sh`<br>`bash scripts/workspace.sh check-rules && bash scripts/workspace.sh check-tools`<br>`mvn test -pl ateng-solid-cloud/ateng-solid-cloud-system -Dtest=CloudSystemExtAuthSocialAssemblyIntegrationTest -B -nsu`（在 `ateng-solid-server/` 执行） |

---

## 7. 真机、双端打包与双应用商店上架人工签收清单（非阻塞人工验收）

自动化离线测试与黑盒协议验收闭环后，依赖真机硬件、正式证书与商业商户资质的项目按以下清单人工签收（不阻塞 `Spec 12D` 工程关单；详细操作手册同步沉淀于即将新建的 `ateng-solid-app/docs/deployment.md`）：

- [ ] **Android Release 签名与国内商店隐私预检**：配置本地忽略的 `android/key.properties`（严禁 `.jks`/`.keystore` 入库），构建 `arm64-v8a` APK / AAB 并校验 16KB 页对齐；核验冷启动未同意协议前零三方 SDK 请求、仅声明 `INTERNET`/`CAMERA`/`USE_BIOMETRIC` 最小 3 权限，并在关于页实填真实运营主体、域名 ICP 与工信部 APP 备案号。
- [ ] **iOS Xcode Archive 与审核合规**：配置正式签名 Team，在 Xcode 将 `Runner.entitlements` 挂接为 `CODE_SIGN_ENTITLEMENTS`，开启 Sign in with Apple Capability 与正式域名 Associated Domains（`applinks:<domain>`），核验 `PrivacyInfo.xcprivacy` 并完成 TestFlight 归档上传。
- [ ] **真实三方登录与支付真机闭环**：在真实微信开放平台商户与应用就绪环境下，真机验证微信 App 登录（确认与同租户微信小程序按 `union_id` 归并同一会员）与微信 App 支付；真机验证支付宝 App 支付回跳与 `6×1.5s` 轮询收敛；真机验证 Sign in with Apple 首次授权（不强锁绑手机）与即时自助注销触发 `auth/revoke`。
- [ ] **原生交互与双端安全细节真机抽检**：验证 Face ID / 指纹应用锁与支付切后台 30s 防误锁、iOS `HEIC` 选图客户端转 JPEG 上传、iPad 系统分享锚点防崩溃、Universal Link / App Links 冷热启唤起、全面屏手势区安全区与深浅色/双语切换。

---

## 8. 全仓 1:1 文档一次性拉平收口清单（归属 `T8`）

在收口阶段一次性拉平全部新建与滞后文档：

- `ateng-solid-app/docs/deployment.md`（新建）：Android/iOS 构建、本地 `dart_defines.local.json`、`key.properties`、`Runner.entitlements` 挂接、备案回填、原生图标/闪屏刷新指引与真机签收说明。
- [`ateng-solid-app/README.md`](../../ateng-solid-app/README.md)：同步 `BrandConfig` 收口、`docs/deployment.md` 入口与最新验证水位。
- [`docs/specs/scaffold-customization-spec.md`](./scaffold-customization-spec.md)：从 `v1.3` 升级至 `v1.4`（补齐 `appVariant`、`single-app`、三域 ID 派生与硬校验、无 `javaPackage` 必填 `--app-id`、单源 Logo 槽位、`mall.app` 围栏与 `pubspec.lock` 清理）。
- [`scripts/customize/README.md`](../../scripts/customize/README.md)：补齐 `v1.4` 能力表、`app` 适配器矩阵、`APP_ANCHORS` 与 `guards.mjs` 守卫说明。
- [`.agents/skills/project-customize/SKILL.md`](../../.agents/skills/project-customize/SKILL.md)：补齐是否保留跨平台原生 App（默认推荐 `none`）、`member` 强依赖提示、三域应用 ID 校验指引与零图标依赖说明。
- [`scripts/README.md`](../../scripts/README.md)：从旧版 `v1.2` / 3 子仓全面拉齐至 5 子仓（含 `mp`/`app`）、27 档 `--suite`、`app` 非 Web 目标与 `SCHEMA_VERSION = '1.4'`。
- [`e2e/README.md`](../../e2e/README.md)：补齐 `native-app-social-mock-server.ts`、第 27 档 `--suite app`、双标签解耦套件与 `ext=off` 增量守卫说明。
- 根仓门面与索引：[`README.md`](../../README.md)、[`CONTEXT-MAP.md`](../../CONTEXT-MAP.md)、[`llms.txt`](../../llms.txt)、[`docs/specs/README.md`](./README.md)、[`docs/specs/phase4-app-blueprint.md`](./phase4-app-blueprint.md) 及 [`ADR-0008`](../adr/0008-scaffold-customization-and-agent-handoff.md) / [`ADR-0011`](../adr/0011-workspace-dual-driven-e2e-testing.md) / [`ADR-0014`](../adr/0014-cross-platform-native-app-architecture.md) 完成状态回写。

---

## 9. 有序实施工单拆解（`T1 ~ T8` · 追踪父单 [`#383`](https://github.com/atengk/ateng-solid/issues/383)）

| 工单 | Issue | 状态 | 归属 | 前置依赖 | 范围与核心交付物 | 完成验收标准 |
| :---: | :---: | :---: | :---: | :---: | :--- | :--- |
| **`T1`** | [`#384`](https://github.com/atengk/ateng-solid/issues/384) | 已完成 | `[app]` | — | **`ateng-solid-app` 脱壳前最小源头收口与单测动态化**：`BrandConfig` 新增 `urlScheme` 与 `defaultPackageName` 并收口 Scheme/包名/`wechat_auth_facade`；`SolidTheme` 动态派生 `primaryHover`/`primarySoft`；`app.dart` 改读 `BrandConfig.current.appTitle`；`check-mall-prune.sh` 动态解析 `pubspec.yaml` 包名；全量消除单测硬编码假阳性 | `bash scripts/solid.sh build app`（或子仓四步离线门禁）全绿，脱壳改品牌无假阳性断言 |
| **`T2`** | [`#385`](https://github.com/atengk/ateng-solid/issues/385) | 已完成 | `[server]` | — | **补齐 Cloud 系统壳共享社交测试 `EXT:MEMBER_CFG` 围栏（零生产代码改动）**：在 `CloudSystemExtAuthSocialAssemblyIntegrationTest` 为 `shouldEnableSharedSocialDynamicallyWhenOnlyExtMemberEnabled()` 包裹 `EXT:MEMBER_CFG` 围栏 | `CloudSystemExtAuthSocialAssemblyIntegrationTest` 通过且支持保留 `auth-social` 单裁 `member` |
| **`T3`** | [`#386`](https://github.com/atengk/ateng-solid/issues/386) | 已完成 | `[fullstack]` | — | **落地原生 App 聚合离线社交替身、第 27 档编排与 `workspace`/`solid` 脚本 `app` 纳管**：新建 `native-app-social-mock-server.ts` 及单测；扩展 `config.ts` / `.env.example` / `orchestration.ts`（第 27 档 `app` + `all` 排除）/ `ext-member-rules.ts` / `ExtMemberApiClient` / `ext-member-actions.ts`；`workspace.sh` 追加可选 `flutter`/`dart` 巡检；`solid.sh` 落地非 Web `app` 目标（`check`/`build [--apk]`/`status` + 中文引导）与 `--suite app` 替身托管编排（不启动 `28002`） | `pnpm --dir e2e run typecheck && pnpm --dir e2e run test:unit`、`bash -n scripts/workspace.sh scripts/solid.sh` 与 `workspace.sh check-tools` 全绿，`check all` 无 Flutter 仅 `WARN` 放行 |
| **`T4`** | [`#387`](https://github.com/atengk/ateng-solid/issues/387) | 已完成 | `[fullstack]` | `#386` | **补齐 `ext=off` 原生 App 新防线与 `@ext-member @app-member` 双态闭环**：更新 `smoke.spec.ts` / `cloud-parity.spec.ts` 补齐新端点与 `/ext/member/versions` `404` 守卫；新建零依赖 `28002` 的 `ext-member-app.spec.ts`（4 表核验、`66200` 四渠道、`66300` 三态版本、`STANDALONE` `127008`、微信 App `union_id` 归并、Apple RS256/解绑底线与双轨注销含 `5s` `127027` + 尽力吊销降级） | `--suite smoke`、`--suite cloud` 与 `@app-member` 单体/Cloud 双态通过且零依赖 `28002` |
| **`T5`** | [`#388`](https://github.com/atengk/ateng-solid/issues/388) | 已完成 | `[fullstack]` | `#387` | **落地 `@ext-mall @app-mall` 原生支付与注销阻断双态闭环及 `--suite app` 总验收**：新建零依赖 `28002` 的 `ext-mall-app.spec.ts`（双管理端微信 `appPayAppId` 与自动置空、`availablePayChannels`、临时 RSA-2048 支付宝 `APP` 离线加签与 `time_expire` 格式修复、`MOCK` `H5 ➔ APP` 先查后关、`127026` 在途订单/售后阻断注销与完结放行） | `solid.sh test all --mode monolith --suite app` 与 `--mode cloud --suite app` 通过 |
| **`T6`** | [`#389`](https://github.com/atengk/ateng-solid/issues/389) | 已完成 | `[fullstack]` | `#384`、`#385`、`#386` | **脚手架脱壳引擎升级 `SCHEMA_VERSION = '1.4'`、落地 `adapters/app.mjs` 与单仓分发**：升级 `schema.mjs`/`derive.mjs`/`index.mjs`、`extensions-manifest.mjs`（`mall.app` + `member.server` 补漏）、新建 `adapters/app.mjs`、补齐 `guards.mjs` 5 项缺口、修正 `fs-ops.mjs#L593`、联动 `root.mjs` 与 `templates/`（含 Monorepo `app-ci`）、`--verify` 自适应并在 `workspace.sh` 挂接 `app.mjs` 执行 `sync-tools` 分发 | `workspace.sh sync-tools && workspace.sh check-tools` 与脱壳基础单元回归全绿 |
| **`T7`** | [`#390`](https://github.com/atengk/ateng-solid/issues/390) | 已完成 | `[fullstack]` | `#388`、`#389` | **补齐原生 App 脱壳 `e2e` 清册与真实工作区拷贝自适应全维度回归**：补齐 `member`/`mall` 原生 App `e2e.extraPaths`、更新 `copyRealWorkspaceWithoutHeavyDirs` 跳过构建缓存与本地忽略文件/`*.iml`，并补充 `REAL-EXT-43+`（全端含 `app`、`single-app`、单裁 `mall`、三域 ID 校验与双端覆写、旧 `v1.3` 隐式兼容、Monorepo `app-ci` 与双红线守卫，有 Flutter 自动实跑裁剪副本分析与单测） | `node --test scripts/customize/tests/*.test.mjs` 与 `workspace.sh check-tools` 全绿 |
| **`T8`** | [`#391`](https://github.com/atengk/ateng-solid/issues/391) | 已完成 | `[fullstack]` | `#390` | **新建 `ateng-solid-app` 部署手册并一次性拉平第四阶段全仓 1:1 文档**：按第 8 章清单新建 `ateng-solid-app/docs/deployment.md` 并同步更新 `scripts/README.md`、`scaffold-customization-spec.md`、`scripts/customize/README.md`、`project-customize/SKILL.md`、`e2e/README.md`、`ateng-solid-app/README.md` 及根仓门面/索引/ADR 状态，明确上游底座锁版独立交接 | `check-rules` / `check-tools` 通过，改动文档零本地路径/盘符/明文凭据/临时回指词 |
