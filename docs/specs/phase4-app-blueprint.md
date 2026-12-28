# 第四阶段：跨平台原生 App (`ateng-solid-app` · Flutter) 架构总蓝图 (Phase 4 Blueprint)

> **阶段定位**：`Blueprint ➔ Spec ➔ Ticket`（依据 [`AGENTS.md`](../../AGENTS.md) 重型任务门禁）。本文档为 `ateng-solid` 第四阶段跨平台原生移动消费端 **`ateng-solid-app`**（Flutter / Dart 3，Android + iOS 双原生端）及配套最小必要后端与底座增量的架构总蓝图唯一真源（当前状态：**已于 `2026-12-26` 审定定稿；上游底座 `B92` `#1291` / `B93` `#1292` 与核心模块增强已于 `2026-12-27` 闭环并无痕刷新本地 `ateng-boot:1.2.3-SNAPSHOT` / `ateng-cloud:1.2.1-SNAPSHOT` 验真就绪，已解锁 `Spec 12A ~ 12D` 实施**）。
>
> **一手调研证据与架构决策真源**：[`ADR-0014`](../adr/0014-cross-platform-native-app-architecture.md) · [`ADR-0004`](../adr/0004-foundation-driven-framework-coevolution.md) · [`ADR-0008`](../adr/0008-scaffold-customization-and-agent-handoff.md) · [`ADR-0009`](../adr/0009-unified-low-conflict-port-scheme.md) · [`ADR-0011`](../adr/0011-workspace-dual-driven-e2e-testing.md) · [`ADR-0012`](../adr/0012-container-delivery-and-dual-registry-release.md) · [`ADR-0013`](../adr/0013-mobile-mini-program-and-c-end-extension-architecture.md) · [`contracts.md`](../agents/contracts.md) · [`foundation-enhancements-checklist.md`](./foundation-enhancements-checklist.md) · [`后端与底座接缝调研`](./_research/phase4-app-backend-and-foundation-seams.md) · [`Flutter 工具链与合规调研`](./_research/phase4-app-flutter-stack-and-ecosystem.md) · [`工作区脚本与脱壳 v1.4 调研`](./_research/phase4-app-workspace-and-customize-seams.md)

---

## 1. 战略定位、原则与显式裁出范围

### 1.1 第四阶段目标全景

在第三阶段落地微信小程序/H5 端（[`ateng-solid-mp`](../../ateng-solid-mp/README.md)）及后端双层 C 端扩展（`ext-member` / `ext-mall`）的基础上，第四阶段以 **Flutter（Dart 3）** 横向构建官方跨平台原生 App 独立子仓 **`ateng-solid-app`**（Android + iOS 双原生端一等公民），并以最小增量补齐后端原生 App 认证、双端支付共存、商店合规与版本发布能力，达成四项核心价值：

1. **补齐完整 C 端全渠道矩阵**：与 `ateng-solid-mp` 共享后端 `/app/**` 体系与会员/商城数据表（同租户微信 App 与微信小程序经 `union_id` 无缝归并同一 `member_id`），同时坚守双仓物理隔离、零共享前端源码包纪律。
2. **开箱即达标的双应用商店过审骨架**：一次性内置 Apple App Store 与国内 Android 应用商店/工信部核心合规防线（`隐私冷启动门禁`、`Sign in with Apple` 对等接入、`即时自助注销` + 在途交易阻断、权限前置用途说明、`PrivacyInfo.xcprivacy` 与工信部备案槽位），消除开源脚手架“能跑但过不了审”的断层。
3. **一次性完整闭环，无半成品二期**：所有确认为原生 App 刚需的核心与特色能力（深浅色三态、双语 `gen-l10n`、扫码 + Deep Link / Universal Link、`三态版本更新引导`、可选本地生物识别应用锁、系统分享与大图画廊）均一次性纳入 `Spec 12A ~ 12D` 交付路线，不拆“留待二期”半成品。
4. **验证脱壳引擎多语言跨原生端能力**：将零依赖白标脱壳引擎升级至 **`SCHEMA_VERSION = '1.4'`**，攻克 Dart `snake_case` × Android `applicationId` × iOS `PRODUCT_BUNDLE_IDENTIFIER` 三域字符集互斥与 `EXT:MALL` 物理裁剪。

### 1.2 六条不可妥协架构红线

1. **人员与会话永久物理隔离**：`sys_user` 永久仅归属内部后台操作员，`ateng-solid-app` 独占消费 `/app/**` + `satoken-app`（`loginType = "app"`），严禁混入 B 端管理或内部员工审批能力。
2. **前后端不对称底座治理（[`ADR-0014`](../adr/0014-cross-platform-native-app-architecture.md)）**：`ateng-solid-app` 显式豁免 [`ADR-0004`](../adr/0004-foundation-driven-framework-coevolution.md) 前端 `ateng-ui` 与 `yalc` 门禁；后端继续 100% 严守零补丁红线，通用支付与社交协议增强必须先下沉至 `ateng-boot`（`B92` / `B93`），`main` 合入与发版前锁回正式版。
3. **无感多租户与双形态一致**：支持 `独立品牌 App 态`（`STANDALONE`，服务端按客户端标识强锁单租户）与 `平台聚合门店态`（`PLATFORM_AGGREGATED`，开放门店选择器并执行单活会话清态）；单租户静默归属 `"0"`，**严禁向 C 端呈现手工输入 `tenant_code` 文本框**。
4. **零 `build_runner` 与最小围栏物理可裁剪**：纯手写现代 Dart 3 不可变 Model 与手写 Riverpod `Notifier`；`lib/features/mall/` 保持单向无环隔离，删除目录并剥离极少 `// === EXT:MALL:START/END ===` 围栏即可零错编译为纯净会员 App。
5. **Cloud 态维持精简三壳与零密钥跨服**：全部后端增量继续归口 `bootstrap` 与 `ateng-solid-cloud/{gateway,auth,system}`；`ext-member-auth` 坚守 `cloud-auth` 零 DB、零 ORM、零明文 `appSecret`/`.p8` 私钥出境红线。
6. **隐私合规前置与零凭据入库**：用户同意隐私协议前严禁初始化任何三方 SDK 或读取设备标识；所有真实 API 基址、微信 AppID、Universal Link、签名 Keystore 与证书均走本地忽略文件（`config/dart_defines.local.json`、`android/key.properties`），入库文件仅留占位模板。

### 1.3 明确永久裁出范围（Out of Scope）

- **端形态与分发**：不做 B 端企业移动办公/内部审批壳；不做 Flutter Desktop 桌面端、生产级 Flutter Web 与鸿蒙（OpenHarmony）适配；不向 [`deploy/compose/`](../../deploy/compose/compose.yaml)（[`ADR-0012`](../adr/0012-container-delivery-and-dual-registry-release.md)）增发 App 生产 Docker 镜像。
- **App 周边与高合规负债项**：永久裁出第三方离线厂商推送 SDK（极光 / 个推 / FCM + 国产 5 大厂商通道；客户端仅留 Deep Link 与极薄 `PushBridge` 空抽象接口）、C 端常驻 WS/SSE 长连接（不触发 `ateng-boot-realtime` 改造，支付结果延续短轮询收口）、传统 C 端账号密码登录/找回、运营商一键本机号登录、7/15 天延迟冷静期注销、违规应用内静默热更新或绕过应用商店私自下载覆盖安装 APK、虚拟数字商品与 Apple IAP。
- **重业态与跨端耦合**：延续 [`ADR-0013`](../adr/0013-mobile-mini-program-and-c-end-extension-architecture.md) 裁出的内容社区动态流、即时通讯 IM、直播/短视频、音视频通话、拼团秒杀、分销裂变、复杂优惠券规则引擎、多仓多级运费模板、积分商城、评价晒图社区与拆单分批发货；严禁与 `ateng-solid-mp` 或双管理端抽取私有共享前端源码包。

---

## 2. 全栈拓扑、领域术语与多端隔离架构

```mermaid
flowchart LR
    subgraph Clients["多端消费与治理层（零共享前端包）"]
        APP["ateng-solid-app (Android / iOS 原生)\nFlutter >=3.47 · Riverpod 3 · GoRouter 18 · Dio 5"]
        MP["ateng-solid-mp (微信小程序 / H5 :28002)"]
        ADMIN["双轨管理端\nadmin-web (:28000) / admin-web-vben (:28001)"]
    end

    subgraph GW["ateng-solid-cloud-gateway (:28100 · 零 DB)"]
        GW_APP["/app/** -> loginType=app\nallow-header-paths=[/app/**]\n透传 X-Client-App-Id / X-Client-Channel"]
        GW_ADMIN["/admin/** -> loginType=admin"]
        GW_PUB["/public/ext/pay/notify/**\nanonymous-only-paths"]
    end

    subgraph AuthShell["bootstrap 单体 / cloud-auth (:28101 · 零 DB 零密钥)"]
        MEM_AUTH["ateng-solid-ext-member-auth\n/app/auth/** (短信/微信App/Apple/Mock/版本检查)"]
    end

    subgraph SysShell["bootstrap 单体 / cloud-system (:28102 · 精简三壳)"]
        MEM_STO["ateng-solid-ext-member-storage\nFlyway 260 (V1.0.1: 4 表) + ateng-boot-social (B93)\n/app/member/** (资料/身份管理/即时注销) + /admin/ext/member/**"]
        MALL["ateng-solid-ext-mall\nFlyway 270 (9 表) + MemberAccountDeletionGuard\n/app/mall/** + /admin/ext/mall/**"]
        PAY["ateng-solid-ext-pay (可选弱耦合)\nPayGatewayService SPI + ateng-boot-pay (B92)\n微信单商户双 appId + 支付宝 APP + MOCK"]
    end

    APP -->|"/app/** (satoken-app, X-Tenant-Id, X-Client-App-Id)"| GW_APP
    MP -->|"/app/** (satoken-app, X-Tenant-Id, X-Mp-App-Id)"| GW_APP
    ADMIN -->|"/admin/** (satoken-admin, X-Tenant-Id)"| GW_ADMIN

    GW_APP --> MEM_AUTH
    GW_APP --> MEM_STO
    GW_APP --> MALL
    GW_ADMIN --> MEM_STO
    GW_ADMIN --> MALL
    GW_ADMIN --> PAY
    GW_PUB --> PAY

    MEM_AUTH -->|"Dubbo: RemoteMemberAuthService (零密钥)"| MEM_STO
    MEM_STO -.->|"SPI: MemberAccountDeletionGuard"| MALL
    MALL -.->|"SPI: PayGatewayService / Pay*Event"| PAY
```

### 2.1 新增核心领域术语

- **独立品牌 App 态（`STANDALONE`）**：多租户开启时，白标原生 App 通过请求头 `X-Client-App-Id` + `X-Client-Channel=MOBILE_APP` 命中非共享客户端配置，由服务端强制锁定单一租户并隐藏门店切换入口，篡改 `X-Tenant-Id` 返回 `127008`。
- **平台聚合门店态（`PLATFORM_AGGREGATED`）**：平台聚合型 App 允许游客浏览并在门店选择器切换可用租户，已登录切店执行单活会话与购物车同步清态。
- **隐私冷启动门禁（`PrivacyGate`）**：App 冷启动拆分“未同意零 SDK 静默态 ➔ 同意后延迟初始化态”两阶段；同意前严禁初始化任何三方 SDK 或读取设备标识，拒绝不闪退而停留在受控说明态。
- **即时自助注销**：符合 Apple Guideline 5.1.1(v) 与工信部合规要求的在线注销闭环——经二次身份校验与在途订单/售后 SPI 阻断检查后，事务内匿名化软删会员主表并物理删除名下全部外部身份、全端强退会话及吊销 Apple 令牌，不设延迟冷静期。
- **三态版本更新引导**：按 `ANDROID`/`IOS` 返回 `UP_TO_DATE`（最新无提示）、`OPTIONAL`（弱提示，冷启动每日至多 1 次 + 设置页手动红点）与 `FORCE`（不可关闭强制弹窗），统一通过系统外链跳转应用商店或合规下载页。

---

## 3. 产品功能全景、路由矩阵与双商店合规清单

### 3.1 认证、归并与支付能力矩阵

| 维度 | 正式锁定能力 | 核心业务不变量 |
| :--- | :--- | :--- |
| **认证方式** | 手机号短信验证码 + 微信 App 开放平台登录 + Sign in with Apple + 非生产 Mock 登录 | ① 首次微信/Apple 登录后**不强制锁死绑手机**（防 Apple 拒审），支持个人中心自愿绑号（撞号按 `127003` 拒合）；<br>② 同租户微信 App 与微信小程序按 `openId ➔ unionId ➔ 新建` 自动归并至同一 `member_id`；<br>③ 「账号与安全」支持查看/绑定/解绑第三方身份，**严禁解绑最后一个可用登录凭证** |
| **支付通道（商城态）** | 微信 App 支付（`WECHAT_PAY + APP`）+ 支付宝 App 支付（`ALIPAY + APP`）+ 非生产 Mock 沙箱收银 | ① 后端动态下发当前租户实际可用渠道列表（`availablePayChannels`），App 收银台动态渲染；<br>② 微信/支付宝 SDK 返回后执行 `6 × 1.5s` 订单详情轮询收口；<br>③ 示范商城严格限定**实物履约商品**（符合 Apple 3.1.3(e)，严禁虚拟商品触发 IAP） |
| **刚性商店合规（5 项）** | 隐私冷启动门禁、即时自助注销、敏感权限前置用途浮层、合规文档+备案公示+`PrivacyInfo.xcprivacy`、本地清缓存+iOS `HEIC` 转 JPEG+iPad 分享锚点 | 全部内置于行业中立会员骨架，单裁 `EXT:MALL` 后依然 100% 完整保留 |
| **原生特色能力** | 深浅色三态（系统/浅色/深色）、双语切换（`zh_CN`/`en`）、原生扫一扫 + Deep Link / Universal Link（复用 `scene` 短码 `t`/`p`/`c`）、三态商店合规版本更新引导、本地生物识别应用锁（Face ID / 指纹，默认关闭可自主开启）、系统原生分享与商品大图双指画廊 | 除系统分享与大图画廊归属 `EXT:MALL` 商城壳外，其余均归属纯会员骨架 |

### 3.2 全站 25 路由页 + 3 全局覆层矩阵

- **底部导航双态收敛**：商城开启态（`mallEnabled = true`）展示 **4 Tab**（`首页` · `分类` · `购物车` · `我的`）；纯会员态（`mallEnabled = false` 或物理裁剪 `EXT:MALL` 后）收敛为 **2 Tab**（`首页` · `我的`，零商城 API 请求）。

| 分层归属 | 数量 | 路由页 / 覆层明细 | `EXT:MALL` 裁剪语义 |
| :--- | :---: | :--- | :--- |
| **纯会员骨架路由页**（`lib/features/member/` + `lib/app/`） | **12 页** | 1. 隐私冷启动门禁（`PrivacyGate`）<br>2. 首页（商城态 / 纯会员降级态复用）<br>3. 我的（个人中心，商城入口局部围栏）<br>4. 登录页（协议勾选 + 短信/微信 App/Apple/非生产 Mock + 防嵌套回跳）<br>5. 门店切换器（仅聚合态开放，已登录切店清态）<br>6. 个人资料与头像编辑（客户端压缩转 JPEG `<= 2MB`）<br>7. 设置中心（外观三态、语言切换、清缓存、检查更新、权限说明）<br>8. 账号与安全（手机号绑定、微信/Apple 身份管理、生物识别应用锁开关）<br>9. 自助账号注销向导（分形态二次认证 + 在途交易阻断提示 + 风险强确认）<br>10. 原生扫一扫（`mobile_scanner` bundled 模式解析 `t`/`p`/`c` 场景码）<br>11. 合规文档阅读器（《用户协议》《隐私政策》《第三方 SDK 共享清单》）<br>12. 关于与备案信息（版本号、`BrandConfig` 域名 ICP / 工信部 APP 备案可点击链接） | **完整保留**（仅首页与我的页剥离局部商城围栏块） |
| **示范精品商城路由页**（`lib/features/mall/`） | **13 页** | 1. 分类（两级联动树） · 2. 购物车 · 3. 商品搜索列表（4 态排序分页） · 4. 商品详情（结构化零 HTML `detailBlocks` + 大图双指画廊 + SKU 矩阵 + iPad 安全系统分享） · 5. 收货地址列表 · 6. 收货地址编辑（三级行政区划选择） · 7. 结算确认（`clientOrderToken` 防重 + `expectedPayAmount` 防跳价） · 8. 倒计时收银台与结果页（微信 App / 支付宝 App / Mock 沙箱 + 短轮询） · 9. 订单列表（5 状态 Tab + 倒计时） · 10. 订单详情 · 11. 售后列表 · 12. 售后申请（最多 6 张 `<= 5MB` JPEG 私有凭证仅传 `evidenceKeys`） · 13. 售后详情（2h 预签名大图预览 + 退货物流回填） | **整体物理删除**（与 `ateng-solid-mp` 13 商城页 1:1 同构） |
| **全局覆层**（`lib/app/`） | **3 类** | 1. 门店/服务不可用全屏兜底态（`101005` / `127005` / `127006` / `127008` / `127023`）<br>2. 生物识别切回前台解锁遮罩（用户开启应用锁后生效）<br>3. 三态版本更新弹窗（`OPTIONAL` 弱提示 / `FORCE` 不可关闭强更弹窗） | **完整保留** |

---

## 4. Flutter 工程架构、核心技术栈与跨端协议适配 (`ateng-solid-app`)

### 4.1 平台基线与零 `build_runner` 核心依赖栈

| 维度 | 锁定基线 / 选型 | 关键工程约束与避坑铁律 |
| :--- | :--- | :--- |
| **SDK 与原生工具链** | `sdk: ^3.13.0`、`flutter: ">=3.47.0"`；Android `minSdk 24` / `compileSdk = targetSdk = 36` / NDK `28.x` / AGP `9.x`（Built-in Kotlin + KTS）/ Release `arm64-v8a`；iOS `15.0` / **SwiftPM** / `UIScene` | 全部原生插件须通过 `pub.dev` `is:swiftpm-plugin` + `is:built-in-kotlin` 双检；严禁引入回退旧 CocoaPods 的插件 |
| **状态管理** | `flutter_riverpod ^3.5.0`（纯手写 `Notifier` / `AsyncNotifier`） | 不引 `riverpod_generator`；根 `ProviderScope` 显式配置 `retry: (count, err) => null` 关闭全局自动重试 |
| **声明式路由** | `go_router ^18.2.1` | 严禁运行时变异 `StatefulShellRoute.branches`；静态分支 + `EXT:MALL` 围栏 + 自定义底栏按 `mallEnabled` 映射 4/2 Tab；用 `refreshListenable` 防重建 `GoRouter`；原生接管 App Links / Universal Links |
| **网络与模型** | `dio ^5.11.1` + **纯手写 Dart 3 不可变 Model**（`final class` / `sealed class`） | **严禁引入 `freezed` / `json_serializable` / `build_runner`**；雪花主外键与 `tenantId` 强制 `String`，金额使用纯十进制定点字符串工具格式化 |
| **本地存储** | `flutter_secure_storage ^11.2.0` + `shared_preferences ^2.5.6`（`SharedPreferencesAsync`） | 高敏凭据（`satoken-app`）独占安全存储，须 `try/catch` 兜底 Android KeyStore 损坏降级并结合首启标记清理 iOS 卸载残留 Keychain；普通偏好统一挂 `BrandConfig.storagePrefix` |
| **视觉与图片** | Material 3 `ThemeData` + `ThemeExtension<SolidThemeTokens>` + `cached_network_image ^4.1.2` | 以 `fromSeed` 生成辅色后显式 `.copyWith` 锁死 Light `#1D4ED8` / Dark `#3B82F6` 主色与中性画布色；2h 私有预签名图支持去查询参数稳定 `cacheKey` 与 `memCacheWidth` 防 OOM |
| **双层本地化与 Lint** | 核心壳新版非合成包 `gen-l10n`（`lib/l10n/app_{zh,en}.arb`，输出 `lib/l10n/app_localizations*.dart`）+ 商城自治 `lib/features/mall/l10n/mall_l10n.dart`；`flutter_lints ^6.0.0` | 严禁写 `synthetic-package: true`；`analysis_options.yaml` 叠加 `strict-casts` / `strict-inference` / `strict-raw-types` / `unawaited_futures` 并排除 `scripts/customize/**` |

### 4.2 四层无环 DAG 目录布局与原生插件隔离门面

```text
ateng-solid-app/
├── .github/workflows/ci.yml              # 双速 CI（ubuntu-latest 全量 + macos-latest 按需）
├── android/                              # AGP 9 KTS、MainActivity 继承 FlutterFragmentActivity、debug 专属明文网络围栏
├── ios/                                  # SwiftPM、UIScene、PrivacyInfo.xcprivacy、URL Scheme 与 Universal Link
├── assets/brand/                         # 品牌源图（支持 --logo 替换与生成器刷新原生图标/闪屏）
├── config/dart_defines.example.json      # 环境占位模板（真实配置 dart_defines.local.json 由 .gitignore 忽略）
├── docs/                                 # deployment.md、agents/（根仓单向同步 4 份规约）、adr/0001
├── scripts/                              # customize.sh + customize/（根仓单向同步单仓脱壳工具）
├── lib/
│   ├── app/                              # app.dart、router/、PrivacyGate、3 全局覆层、4/2 Tab 自定义底栏
│   ├── core/
│   │   ├── config/brand_config.dart      # 唯一品牌单源（Color(0xFF1D4ED8)、三态无图徽标、storagePrefix、ICP 备案）
│   │   ├── theme/                        # Light/Dark ThemeData 与 ThemeExtension<SolidThemeTokens>
│   │   ├── network/                      # Dio 单飞拦截链、Result<T> 解包、媒体 URL 归一
│   │   ├── storage/                      # 安全存储（KeyStore/Keychain 兜底）与普通偏好封装
│   │   ├── hooks/                        # 会话清理注册钩子（解耦 member -> mall 清态）
│   │   ├── platform/                     # 极薄原生插件抽象门面（隐私同意后懒初始化 + 无密钥降级 + PushBridge 空口）
│   │   └── utils/ & widgets/             # 定点金额/倒计时、scene 解码、SolidBrandMark、SolidNetworkImage
│   ├── features/
│   │   ├── member/                       # 【行业中立 12 页】认证/引导/门店/资料/设置/安全注销/扫码/版本检查/合规文档
│   │   └── mall/                         # 【EXT:MALL 整体可物理删除 13 页】含 l10n/mall_l10n.dart 与三级区划
│   └── l10n/                             # 核心壳双语 ARB 与生成输出
└── test/                                 # 离线 Unit/Widget（自写 Dio 桩）+ live/（--tags live-backend 真实联调）
```

- **单向无环依赖 DAG**：`app ➔ features/{member,mall} ➔ core`；允许 `mall` 单向读取 `member` 引导与登录态，**严禁 `core` 或 `member` 反向 `import` `mall`**。
- **原生插件清单（全部封装在 `lib/core/platform/` 后）**：
  - 会员骨架：`image_picker ^1.2.4`（封装压缩与 iOS `HEIC` ➔ JPEG）、`permission_handler ^13.1.1`（前置用途浮层）、`package_info_plus ^10.2.2`、`url_launcher ^6.3.3`、`mobile_scanner ^7.5.1`（Android bundled 模式防无 GMS 机型失败）、`local_auth ^3.0.4`（`FlutterFragmentActivity`）、`sign_in_with_apple ^8.2.0`、`fluwx ^6.0.7`；
  - 商城壳（受 `EXT:MALL` 裁剪管辖）：`tobias ^6.0.0`（原生显式维护 URL Scheme；淘汰 `alipay_kit`）、`share_plus ^13.3.1`（强制透传 iPad `sharePositionOrigin`）；
  - 推送预留：仅留极薄 `PushBridge` 空接口，零推送 SDK 依赖。

### 4.3 `Dio` 跨端协议拦截链与安全不变量

1. **统一请求头**：裸 `satoken-app`（禁 `Bearer ` 前缀）、`X-Tenant-Id`、`X-Client-App-Id`、`X-Client-Channel`、可选 `X-App-Platform`/`X-App-Version`、`X-Trace-Id`。
2. **解包与单飞错码状态机**：仅 HTTP `200` 且 `Result.code == 200` 解包返回 `data`，否则抛含 `code`/`msg`/`traceId` 的 `AppApiException`；相对媒体路径（如 `/storage/local/download?...`）自动拼接 `API_BASE_URL`；`401`/`127002` 单飞清 `flutter_secure_storage` + 会话 + 购物车 ➔ 防嵌套回跳登录页；`101005` 单飞清态 ➔ 全屏门店不可用兜底（禁跳登录死循环）；`127005`/`127006`/`127008`/`127023` ➔ 服务不可用兜底；`128001` ➔ 重拉 `boot-config` 动态降级 2 Tab 纯会员态。
3. **本地调试明文围栏**：仅在 `android/app/src/debug/res/xml/network_security_config.xml` 放行 `10.0.2.2` 与 `127.0.0.1`、iOS 仅调试态启 `NSAllowsLocalNetworking`，严禁 Release 开启全局明文 HTTP。

---

## 5. 后端最小增量架构、上游底座台账与双管理端同步

### 5.1 后端四项精准增量（零破坏既有小程序 40 项契约）

| 归属域 | 精准增量设计（Flyway / 表 / 契约 / 错码） | Cloud 三壳与安全约束 |
| :--- | :--- | :--- |
| **`ext-member` 多端渠道与认证** | ① `ext_member_client.channel_type` 开放 `WECHAT_MP` / `WECHAT_APP` / `APPLE` / `MOBILE_APP` 四渠道（`MOBILE_APP` 零密钥专责独立品牌 App 租户锁与版本归属；`APPLE` 扩宽加密列存 `.p8` 私钥）；<br>② `SolidConstants` 新增无冲突头 `X-Client-App-Id` + `X-Client-Channel`（避开网关 `X-App-Id`/`X-App-Key`，兼容 `X-Mp-App-Id`）及可选 `X-App-Platform` / `X-App-Version`；<br>③ `boot-config` 增补 `wechatAppEnabled`/`appleLoginEnabled`；新增 `POST /app/auth/wx-app/login`、`POST /app/auth/apple/login` 及 C 端身份管理 `GET /app/member/identities`、`POST /app/member/bind-{wx-app,apple}`、`DELETE /app/member/identities/{channelType}`（禁解绑最后登录凭证，错码顺延 `127024+`） | 坚守 `cloud-auth` 零 DB 零密钥，经 `RemoteMemberAuthService` Dubbo 换码；网关本地 YAML 与 Nacos 模板双处将新增匿名端点写入 `exclude-paths` |
| **`ext-member` 即时自助注销（Apple 5.1.1(v)）** | ① `ateng-solid-common` 新增纯 Java SPI **`MemberAccountDeletionGuard`**，由 `ext-mall` 实现阻断未完结订单（`PENDING_PAY`/`PENDING_SHIP`/`SHIPPED`）与进行中售后（`APPLIED`/`APPROVED`/`REFUNDING`），单裁商城自动放行；<br>② `ext_member` Flyway `V1.0.1` 为 `ext_member_identity` 追加 `@FieldEncrypt` `revoke_token`（仅存 Apple `refresh_token`，禁存微信 `session_key`）；<br>③ `MemberSmsScene` 追加 `DELETE_ACCOUNT`，新增 `POST /app/member/account/delete`（已绑手机验短信码；纯三方未绑手机验 `<= 15 分钟` 近期登录态 + 强确认），匿名化软删主表 + **物理删除名下全部身份** + 全端强退 `satoken-app` + 事务后调用 Apple `auth/revoke`（上游瞬时失败记告警不阻塞） | 零编译耦合 `ext-mall`；注销后同手机号/微信/Apple 再次登录视为全新账号 |
| **`ext-member` 三态版本发布（`F6`）** | ① `ext_member` Flyway `V1.0.1` 新增 1 张轻量表 **`ext_member_app_version`**（`tenant_id`、`platform` `ANDROID`/`IOS`、`version_name`、`version_code`、`min_supported_code`、`update_log`、`download_url`、`status`、`publish_time`）；<br>② 复用 `66000 会员中心` 下新增第 3 子菜单 **`66300 版本发布`**（按钮 `66301~66304`、`ext:member:version:*`）；<br>③ 新增匿名接口 **`GET /app/auth/app-version/check`**（聚合 App 归平台租户 `0`，独立品牌 App 归自身租户，返回 `UP_TO_DATE` / `OPTIONAL` / `FORCE`） | 归口 `ext-member` 零新增独立扩展模块，同步纳入网关 `exclude-paths` |
| **`ext-pay` + `ext-mall` 原生 App 支付修复与增强** | ① 依托底座 `B92` 在 `PayMerchantPublicConfig` 增补可选 `appPayAppId`（未配回退主 `appId`），同租户单微信商户号 `mchId` 零密钥冗余同时服务小程序 `JSAPI` 与原生 App `APP`；<br>② 修复 `PayGatewayServiceImpl` 支付宝 `timeExpire` 误传 RFC3339 Bug（支付宝改为 `yyyy-MM-dd HH:mm:ss`）并修正 `H5 -> PayTradeType.H5` 映射；<br>③ 修复 `MallOrderPayService` 同渠道跨 `tradeScene`（`JSAPI ➔ APP`）漏关旧支付单隐患，升级为按 `(channel, tradeScene)` 先查后关；<br>④ `PayGatewayService` 新增 `listAvailableChannels(tenantId)`，`MallOrderPreviewVO` / `MallOrderVO` 透出 `availablePayChannels` | 100% 向下兼容既有小程序 `JSAPI` 与 `MOCK` 沙箱闭环 |

### 5.2 上游底座通用增强台账（仅 `ateng-boot` 2 项已建单，`ateng-cloud`/`ateng-ui` 零改造）

严格遵循 [`ADR-0004`](../adr/0004-foundation-driven-framework-coevolution.md) 与 [`foundation-first-gate.md`](../agents/foundation-first-gate.md)：以下 **2 项** 100% 脱离 `ateng-solid` 专属约定，已于 `atengk/ateng-boot` `dev` 闭环实现并无痕刷新本地 `1.2.3-SNAPSHOT`（同步刷新 `ateng-cloud:1.2.1-SNAPSHOT` 及核心模块加固）且经 `javap` 验真，已登记至 [`foundation-enhancements-checklist.md`](./foundation-enhancements-checklist.md)（合入 `main` 前待发正式版锁版）：

| 编号 | 目标底座与模块 | 类型 | 上游 Issue | 服务场景 | 通用能力与向后兼容设计摘要 |
| :---: | :--- | :---: | :---: | :--- | :--- |
| **`B92`** | `ateng-boot` / `ateng-boot-pay` | 通用增强 | [`#1291`](https://github.com/atengk/ateng-boot/issues/1291) | 同商户微信 `JSAPI` + `APP` 双 `appId` | `UnifiedPayRequest` 新增可选 `appId` 字段并在 `PayTemplate#pay` 微信收单分支透传至既有 `WechatPayRequest.appId`（交由 `WechatPayTemplate#resolveAppId` 生效），留空时 100% 回退默认商户 `appId` |
| **`B93`** | `ateng-boot` / `ateng-boot-social` | 通用增强 | [`#1292`](https://github.com/atengk/ateng-boot/issues/1292) | 微信 App 登录、Sign in with Apple 与多供给器共存 | ① `WechatOpenOAuthProvider` 补齐 `directExchangeUser`（移动 App `code` 跳过 `state`/`redirect_uri` 直换 `openid`/`unionid`/资料）；<br>② 新增通用 `AppleOAuthProvider`（复用纯 JDK 17 `OidcJwsVerifier` + `OidcMetadataManager` 验签原生 `identityToken`、ES256 `.p8` `private_key_jwt` 动态签发 `client_secret`、`authorizationCode` 换 `refresh_token` 与 `revokeToken` 调用 `auth/revoke`）；<br>③ `SocialAppFactory` 升级为 `ObjectProvider<SocialAppConfigProvider>` `orderedStream()` 链式遍历，彻底解决同进程多业务域供给器冲突 |

### 5.3 双轨管理端 1:1 同步增量

`ateng-solid-admin-web` 与 `ateng-solid-admin-web-vben` 同步 1:1 补齐 **3 处治理面**（零新增顶层扩展目录）：
1. **会员中心 → 终端应用配置（`66200`）**：按 `WECHAT_MP` / `WECHAT_APP` / `APPLE` / `MOBILE_APP` 四渠道动态渲染表单与只写掩码抽屉（探活与小程序码按渠道显隐）；
2. **会员中心 → 版本发布（`66300`）**：双轨一致的新增 `ANDROID`/`IOS` 版本管理 CRUD 页面；
3. **支付中心 → 商户配置（`ext-pay`）**：微信商户配置表单增补可选「App 支付附加 `appId`」字段（不新增页面）。

---

## 6. 工程质量门禁、CI/联调闭环、脚本与白标脱壳 `v1.4`

### 6.1 双速 CI 与跨仓三层验证闭环

- **双速 GitHub Actions CI（`ateng-solid-app/.github/workflows/ci.yml`）**：
  - `ubuntu-latest`（1× 成本，每次 Push / PR 必跑）：`dart format --output=none --set-exit-if-changed .` ➔ `flutter analyze --fatal-infos` ➔ `flutter test --coverage` ➔ `flutter build apk --debug` ➔ `EXT:MALL` 裁剪双态验证 + 子仓边界扫描（排除 `scripts/customize/**`）；
  - `macos-latest`（10× 成本，条件触发）：仅在推送 `main`、打发版 Tag `v*`、手动触发或 PR 变更命中 `ios/**`/`pubspec.yaml`/`pubspec.lock` 时执行 `flutter build ios --no-codesign --debug`。
- **跨仓三层验证分工（零重叠、零重型模拟器侵入根仓）**：
  1. **子仓离线单测/Widget 测试（`ateng-solid-app/test/`）**：自写极薄 `Dio` `HttpClientAdapter` 离线桩（淘汰 `http_mock_adapter`），全量覆盖单飞错码、4/2 Tab、隐私门禁、注销向导、三态更新、生物识别应用锁及商城交互（首期不设易跨 OS 漂移的像素级 Golden 门禁）；
  2. **子仓真连契约冒烟（`ateng-solid-app/test/live/`）**：独立 Tag（`flutter test --tags live-backend`），零模拟器直接用真实 `ApiClient` 连接本地 `127.0.0.1:28100` 单体或 Cloud 网关跑通端-服协议闭环；
  3. **根仓黑盒 E2E（`e2e/`）**：严守纯 Node 22 + Playwright + 只读 DB/Redis 探针（绝不引入 Appium/Emulator），增补 `WECHAT_APP`/`APPLE` 本地回环离线协议替身、即时自助注销、版本发布、微信双 `appId` 与支付宝 `APP` 支付用例至 `--suite ext-member` / `--suite ext-mall`，并新增聚合 **`--suite app`**（含单体/Cloud 双态等效与 `ext=off` 纯内核零回归）；
  4. **真机与上架人工签收**：参照 [`Spec 11D`](./phase3-spec11d-e2e-and-customize.md) 第 6 章沉淀《真机与商店上架人工签收清单》与 `docs/deployment.md`（覆盖 Keystore/AAB、Xcode 26 Archive、真实微信/支付宝/Apple 登录支付、生物识别、Universal Link/App Links 及国内商店隐私预检）。

### 6.2 工作区脚本纳管与端口边界

- **`scripts/workspace.sh`**：在 `REPOS` 与 `get_repo_adapter_file()` 注册 `ateng-solid-app`，自动接入多仓同步、四份规约分发与单仓脱壳工具分发；`check_toolchain` 增加可选 `flutter`/`dart` 巡检（未装仅 `WARN`）。
- **`scripts/solid.sh`**：增设独立非 Web 目标 `app`——开放 `check app`（`check all` 无 Flutter SDK 仅 `WARN` 放行）、`build app`（默认 `flutter pub get && dart format --output=none --set-exit-if-changed . && flutter analyze && flutter test`，支持 `--apk` 显式加跑 `flutter build apk --debug`）与 `status app`；对 `start`/`stop`/`restart`/`logs`/`test app` 输出中文原生调试命令引导，绝不伪造后台 PID；`start all`/`build all` 保持仅拉起低内存 `server + admin-web`。
- **`ADR-0009` 端口矩阵**：原生 App 直连 `28100` 后端（Android 模拟器 `10.0.2.2:28100` / 真机 `adb reverse` / iOS 模拟器 `127.0.0.1:28100`），**不占用 `28003`**（`28003 ~ 28099` 完整留予 `portal-web` 等 Web 端）。

### 6.3 脚手架白标脱壳升级 (`SCHEMA_VERSION = '1.3' ➔ '1.4'`)

- **形态与旧清单兼容**：升级 `SCHEMA_VERSION = '1.4'`（兼容 `1.0 ~ 1.3`），对称引入 `appVariant: 'app' | 'none'`、`single-app` 探测（`pubspec.yaml` + `sdk: flutter`，与 `package.json` 零碰撞）与旧清单缺 `member` 自动收敛 `'none'`（告警 `APP_AUTO_PRUNED_WITHOUT_MEMBER`）；同步修正 `scripts/customize/fs-ops.mjs#L593` 单仓清理 `id.mpDir` 笔误。
- **Dart × Android × iOS 三域字符集安全派生**：
  - `appDartPackage`：强制 `snake_case`（默认 `slugToSnake(projectSlug) + '_app'` + Dart 关键字黑名单）；
  - Android `applicationId`/`namespace`（禁 `-`）与 iOS `PRODUCT_BUNDLE_IDENTIFIER`（App Store 禁 `_`）：采用「**纯小写字母数字交集默认派生 + 双端独立可选覆写（`--app-id` / `--app-android-id` / `--app-ios-bundle-id`）**」，分域硬校验；
  - `full` 模式保留 `app` 且无 `javaPackage` 时**强校验必填 `--app-id`（或双端 ID）**，杜绝 `com.example.*` 流入商店构建。
- **`adapters/app.mjs`、`EXT:MALL` 裁剪与 `guards.mjs` 五项补齐**：
  - 精准改写 `pubspec.yaml` + 全仓 `package:ateng_solid_app/` 导入、Android `build.gradle.kts` + `MainActivity.kt` 包名与物理目录迁移（复用 `moveJavaPackageTree`）+ `AndroidManifest.xml`/`strings.xml`、iOS `project.pbxproj` 全量 6+ 处（含 `RunnerTests`）+ `Info.plist`、`brand_config.dart`（Hex ➔ `Color(0xFF<RRGGBB>)`）、Monorepo CI 与下游二开文档；
  - 原生启动图标与闪屏（坚守零 npm 依赖）：替换单源图标 `assets/brand/app_icon.png` 并改写 `flutter_launcher_icons`/`flutter_native_splash` 品牌背景色，`nextSteps` 提示一行生成器刷新命令；
  - `extensions-manifest.mjs` `mall` 项新增 `app` 域：删除 `lib/features/mall`、`test/features/mall`、商城独占依赖（`tobias`/`share_plus`）及极少宿主文件 `// === EXT:MALL:START/END ===` 围栏；
  - `guards.mjs` 补齐 `.dart`/原生文件扩展名、`stripExtensionAnchors` 预剥离 `.dart` 围栏、Flutter/Gradle/Pods/DerivedData 忽略目录、`pubspec.yaml` `path: ../` 拦截及 `solid[-_]app` 残留正则；锁定 **`APP_ANCHORS = ['sdk: flutter', 'flutter_riverpod', 'go_router', 'dio']`**；`--verify` 在全栈缺 Flutter 时告警放行（`VERIFY_APP_SKIPPED_NO_FLUTTER`），在 `single-app` 单仓缺 Flutter 时硬失败。

---

## 7. 下游分阶段实施路线图 (`Spec 12A ~ 12D`)

遵循「**底座先行 ➔ 后端与双管理端增量 ➔ 原生 App 建仓与会员合规骨架 ➔ 精简商城与支付闭环 ➔ 脚本、E2E 与脱壳 `v1.4` 收口**」顺位分四波推进，一次性完整交付：

| 实施阶段 | 下游详规 | 前置准入门禁 | 核心交付物与里程碑验收标准 |
| :---: | :--- | :--- | :--- |
| **前置门禁** | 底座增强 (`B92` / `B93`) | **已完成（本地 `1.2.3-SNAPSHOT` / `1.2.1-SNAPSHOT` 验真就绪）** | 已在 `ateng-boot` `dev` 独立落地 [`#1291`](https://github.com/atengk/ateng-boot/issues/1291)（`233071e6`）与 [`#1292`](https://github.com/atengk/ateng-boot/issues/1292)（`ffb0a854`）及核心模块增强，并无痕刷新本地快照 |
| **Phase 4-A** | **`Spec 12A`**：后端原生 App 最小增量、双端支付修复与双轨管理端同步 | `B92` / `B93` 本地快照就绪 | `common` `MemberAccountDeletionGuard` SPI 与无冲突头常量、`ext-member` Flyway `V1.0.1`（`ext_member_app_version` + `revoke_token` + `66300` 种子）与四渠道/微信 App/Apple/自助注销/三态版本检查、`ext-pay` 与 `ext-mall` 3 项修复与单商户双 `appId`、网关双处同步、`admin-web`/`admin-web-vben` 1:1 同步 3 处治理面，后端全量单测全绿 |
| **Phase 4-B** | **`Spec 12B`**：`ateng-solid-app` 独立建仓、工程基线与纯会员合规骨架（12 页 + 3 覆层） | `Spec 12A` 契约冻结通过离线单测 | 创建 `atengk/ateng-solid-app`（`main`+`dev`、`LICENSE`、子仓治理与双速 CI）；落地 Flutter `>=3.47.0` / 零 `build_runner` 核心栈 / 四层无环 DAG / `Dio` 单飞链 / Cobalt Light+Dark `ThemeExtension` / `gen-l10n` / `lib/core/platform/` 门面；完成纯会员 12 路由页 + 3 全局覆层（含全部 5 项商店合规、扫码/Deep Link、三态版本更新、生物识别应用锁）及离线 Unit/Widget 测试全绿 |
| **Phase 4-C** | **`Spec 12C`**：`ateng-solid-app` 精简精品商城（`EXT:MALL` 13 页）与原生支付闭环 | `Spec 12B` 纯会员骨架通过门禁 | 在 `lib/features/mall/`（含自治 `mall_l10n.dart`）与极少 `EXT:MALL` 围栏内 1:1 落地 13 商城页、微信 App（`fluwx`）+ 支付宝 App（`tobias`）+ Mock 沙箱收银与短轮询、系统分享（iPad 锚点）与大图双指画廊；补齐商城离线 Unit/Widget 测试与 `--tags live-backend` 本地真连 `28100` 契约冒烟 |
| **Phase 4-D** | **`Spec 12D`**：脚本纳管、根仓 `e2e/` App 双态验收、脱壳 `v1.4` 与全仓文档收口 | `Spec 12C` 客户端闭环通过门禁 | `workspace.sh` / `solid.sh` 纳管 `app`；根仓 `e2e/` 落地 `WECHAT_APP`/`APPLE` 离线替身、双态用例与 `--suite app`（含 `ext=off`）；脱壳引擎升级 `SCHEMA_VERSION = '1.4'`（含 `guards.mjs` 5 项补齐、`fs-ops.mjs#L593` 修复与真实仓拷贝回归）；沉淀 `docs/deployment.md`、真机与上架人工签收清单及全仓 1:1 文档索引收口 |

---

## 8. 蓝图审定门禁与下游开工准则

1. **上游底座闭环与本地快照就绪**：`B92`（[`atengk/ateng-boot#1291`](https://github.com/atengk/ateng-boot/issues/1291)）与 `B93`（[`atengk/ateng-boot#1292`](https://github.com/atengk/ateng-boot/issues/1292)）已于 `ateng-boot` `dev` 闭环实现并无痕刷新至本地 `1.2.3-SNAPSHOT`（同步刷新 `ateng-cloud:1.2.1-SNAPSHOT`），已登记至 [`foundation-enhancements-checklist.md`](./foundation-enhancements-checklist.md)。
2. **建仓与分期顺位**：当前前置门禁已全部解除，按 **`Spec 12A`（后端与双管理端）➔ `Spec 12B`（建仓 `atengk/ateng-solid-app` 与会员合规骨架）➔ `Spec 12C`（`EXT:MALL` 商城与支付闭环）➔ `Spec 12D`（脚本、E2E、脱壳 `v1.4` 与文档收口）** 逐期推进，严禁提前空建半成品仓库。
3. **发版锁版门禁不变**：`dev` 分支允许携带 `-SNAPSHOT` 推进特性实现与关单，合入 `main` 与正式发版前必须完成 `ateng-boot`（含 `B90`/`B91`/`B92`/`B93`）与 `ateng-cloud`（含 `C26`）递进正式发布及全仓四项双轴锁版验收。
