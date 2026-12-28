# 第四阶段详细实施规格 — Spec 12C：`ateng-solid-app` 精简精品商城（`EXT:MALL` 13 页）与原生支付闭环

> **文档状态**：`已完成工程交付与 1:1 文档收口`（追踪规格单：[`atengk/ateng-solid#376`](https://github.com/atengk/ateng-solid/issues/376)，实施工单 `#377 ~ #382` 全部闭环；按 `/implement-fast` 开发策略本阶段未执行全量 `flutter test` 与本地真连冒烟、未监控远端 CI，相关门禁由 CI 或推送前本地执行 `flutter test --exclude-tags live-backend` 与 `flutter test -P live` 验收）。
>
> **上游蓝图、ADR 与一手调研真源**：
> - [第四阶段跨平台原生 App 架构总蓝图](./phase4-app-blueprint.md)
> - [第四阶段 · Spec 12A：后端原生 App 最小增量、双端支付修复与双轨管理端同步](./phase4-spec12a-backend-and-admin-sync.md)
> - [第四阶段 · Spec 12B：`ateng-solid-app` 独立建仓、工程基线与纯会员合规骨架](./phase4-spec12b-app-member-skeleton.md)
> - [第三阶段 · Spec 11B：精简示范精品商城 (`ext-mall`) 与支付弱耦合交易闭环](./phase3-spec11b-mall.md)
> - [第三阶段 · Spec 11C：移动端小程序独立建仓与小程序/H5 闭环](./phase3-spec11c-mp.md)
> - [`ADR-0014`（跨平台原生 App 架构与 Flutter 双原生选型）](../adr/0014-cross-platform-native-app-architecture.md) · [`ateng-solid-app` `ADR-0001`（隐私门禁运行时编排与静态壳扩展槽位）](../../ateng-solid-app/docs/adr/0001-privacy-gate-runtime-and-static-shell-architecture.md)
> - [跨端通信协议与数据契约规范](../agents/contracts.md) · [编码规范与架构拆解准则](../agents/coding-standards.md) · [文档 1:1 保真与模块规范](../agents/documentation-specification.md) · [Issue 跟踪器与工单协作规范](../agents/issue-tracker.md)
> - [Flutter 工具链、插件生态与合规调研](./_research/phase4-app-flutter-stack-and-ecosystem.md) · [`ateng-solid-app` 领域词汇表](../../ateng-solid-app/CONTEXT.md)

追踪规格单 [`atengk/ateng-solid#376`](https://github.com/atengk/ateng-solid/issues/376) 下的全部 6 张子工单（`#377 ~ #382`）已完成工程交付与 1:1 文档收口，并已同步 [`ateng-solid-app/CONTEXT.md`](../../ateng-solid-app/CONTEXT.md) 领域术语；本文档为 `Spec 12C` 完整工程契约与实施真源。

---

## 1. 问题陈述 (Problem Statement)

随着 [`Spec 12B`](./phase4-spec12b-app-member-skeleton.md) 完成跨平台原生 App 独立仓 `ateng-solid-app` 的纯会员合规骨架（12 路由页、3 类全局覆层、18 项 `/app/**` 契约与无假占位 `EXT:MALL` 扩展槽位），以及 [`Spec 12A`](./phase4-spec12a-backend-and-admin-sync.md) 冻结后端微信单商户双 `appId` 共存、支付宝过期时间与 `H5` 场景修复、动态 `availablePayChannels` 探测与跨 `tradeScene` 先查后关能力，原生消费端仍缺少以下闭环：

1. **精简示范商城交易面尚未落地**：消费者无法在原生 App 中浏览两级分类与商品橱窗、维护购物车、管理收货地址、发起购物车结算或直购结算、追踪订单履约与提交整单售后，也无法与微信小程序共享同一套交易与售后数据状态。
2. **原生双渠道实物支付与安全配置尚有缺口**：原生端缺少微信 App 支付（基于 `fluwx`）与支付宝 App 支付（基于 `tobias`）的隐私后注册/回跳适配，iOS 端尚未补齐 `tobias` v6 所需的手动查询白名单与 `UIScene` 回调透传（且须坚守不开启全局 ATS 明文红线），收银台亦需应对 `availablePayChannels` 与 `mockPayEnabled` 双门控差异。
3. **原生体验、外部深链与商店合规细节待补齐**：商品分享缺少带 iPad 锚点矩形的系统原生分享能力，商品与售后 2 小时预签名凭证图缺少全屏双指缩放画廊，外部唤起的 Deep Link / Universal Link 尚未在 `GoRouter` 中统一接管并避让支付回跳，合规文档与 iOS 相册权限描述仍缺支付宝/微信支付与售后凭证用途披露。
4. **真连冒烟隔离与双态物理裁剪校验未闭环**：仓库尚无 `dart_test.yaml` 隔离 `live-backend` 真连测试标签（易阻断无后端 CI），`scripts/check-mall-prune.sh` 也尚未剥离 `pubspec.yaml` 商城独占依赖围栏并在裁剪副本上重跑纯会员单测。

---

## 2. 整体方案 (Solution)

在严守四层无环 DAG（`app -> features/{member,mall} -> core`，`member` 与 `core` 对 `mall` 零反向依赖）、零代码生成（纯手写 Dart 3 不可变模型与 Riverpod `Notifier`）与双层自治双语的前提下，一次性完整交付 `EXT:MALL` 13 页示范商城、原生双渠道支付闭环、原生交互增强与验证/裁剪门禁：

1. **无环 Slot 装配与单点围栏**：在核心钩子层补齐首页橱窗槽、我的页订单/地址槽与商城导航委托（复用既有 `CartLifecycleHooks`），所有商城引用与装配唯一收口在应用壳层的 `// === EXT:MALL:START/END ===` 围栏内，并在 `AppShell` 首次构建前绑定购物车生命周期钩子。
2. **原生双渠道实物支付与双门控收银台**：微信支付复用既有 `Fluwx` 单例与隐私后懒注册态，支付宝支付采用 `tobias` 手动维护双端原生查询白名单与回调转发（严守不开启 `NSAllowsArbitraryLoads = true`），全渠道显式传 `tradeScene = "APP"` 并包裹应用锁 `runSuspended` 防 30s 误锁；收银台严格对齐服务端真实 `PayUnifiedOrderResult` 载荷（微信 `appParamsJson`、支付宝 `orderString`）、双门控 `MOCK` 沙箱确认与 `6 × 1.5s` 订单详情轮询收口。
3. **13 页同构商城与原生特色增强**：完整对齐 28 项 `/app/mall/**` 契约与 `128xxx` 错码交互，交付纯 Dart 静态三级行政区划选择器、6×5MB 零宽泛权限售后选图与 `evidenceKeys` 提交、三处复用全屏双指画廊、带 iPad 锚点矩形的系统原生分享、门店隔离本地最近 10 条搜索历史、共享扫码/外部 Deep Link 统一协调器以及自治于商城目录的双语 `mall_l10n.dart`。
4. **真连隔离与双态物理裁剪守护**：引入 `dart_test.yaml` 将 `live-backend` 标签默认跳过并提供 `presets.live`，CI 与裁剪脚本显式加 `--exclude-tags live-backend`；拆分为会员与幂等商城真连冒烟；升级 `scripts/check-mall-prune.sh` 同步剥离 `pubspec.yaml` 商城依赖围栏与商城真连测试，确保剥离副本通过静态分析与纯会员单测全绿。

> **App 与小程序定位差异说明**：两者仅在可选示范商城 13 页交易闭环上保持 1:1 业务同构（共享 28 项 `/app/mall/**` 接口与 9 张表，同租户微信 `union_id` 归并无缝衔接），原生 App 额外叠加 `Spec 12B` 双商店合规骨架、`Spec 12C` 微信/支付宝双渠道原生支付、系统分享（iPad 锚点 + Universal Link）、全屏双指画廊、门店隔离本地搜索历史与双语深浅色三态体验，同时不搬运小程序专属 `wx-mp/login` 与分包体积守卫。

---

## 3. 用户故事 (User Stories)

### 3.1 游客公开浏览与商城门户

1. 作为处于游客态的消费者，我希望在商城闭环态打开首页时保留顶部品牌徽标、门店名称、扫码与聚合切店按钮，并在主体区域直接看到搜索入口、轮播图、精选分类宫格与双列推荐商品且支持下拉刷新，以便首屏直达商品浏览。
2. 作为处于纯会员壳态（门店未开通商城或已物理裁剪商城模块）的消费者，我希望首页自动回落既有纯会员欢迎卡与快捷合规入口，且合规文档在「我的」页始终常驻可达，以便应用在纯净门户形态下无空白报错。
3. 作为处于游客态的消费者，我希望浏览仅包含启用态节点且两级联动的商品分类树，点击二级分类即可进入对应筛选的商品列表，以便快速定位目标品类。
4. 作为消费者，我希望在商品搜索列表页通过关键词搜索与四态排序（综合/销量/价格升序/价格降序）分页浏览在售商品，并支持下拉刷新与触底加载更多，以便高效挑选商品。
5. 作为消费者，我希望搜索页能按当前门店上下文在本地记录最近 10 条搜索词，支持一键点选复搜与清空历史，以便减少重复输入且切换门店后不串词。
6. 作为消费者，我希望在商品详情页查看主图轮播、价格区间、销量与由纯文字段落和图片引用组成的结构化详情块，而无网页富文本注入风险，以便获得安全流畅的原生浏览体验。
7. 作为消费者，我希望在每次打开规格选择弹层前自动刷新实时价格与库存矩阵，单规格商品自动选中首个可售规格，多规格商品实时置灰不可售组合并将购买数量钳制在 `1 .. min(stock, 99)`，以便下单前看到准确库存与售价。
8. 作为处于游客态的消费者，我希望点击底部「购物车」Tab 时能温和进入购物车引导页并看到“登录后查看购物车”与去登录按钮，而非被强制弹飞离开当前 Tab，以便保持自然的原生导航直觉。

### 3.2 购物车、收货地址与双结算路径

9. 作为已登录会员，我希望将选中规格商品加入购物车，并在超出库存、`1..99` 单品数量范围或 50 种商品种类上限时看到明确提示，以便准确管理购物清单。
10. 作为已登录会员，我希望在购物车中看到有效商品与失效商品分组，支持单选、全选（自动跳过失效项）、加减数量、删除指定商品与一键清理失效项，并让底栏购物车角标实时反映有效数量，以便快速完成勾选结算。
11. 作为已登录会员，我希望购物车始终以服务端为唯一真源，在冷启动引导就绪、登录成功、切入购物车 Tab 与购物车结算成单后自动刷新，并在登出、注销、切换门店或收到 `401` / `101005` / `128001` 时立即清零本地缓存与角标，以便杜绝脏数据残留。
12. 作为已登录会员，我希望在「我的」页资料卡正下方直接看到「我的订单」（含全部订单及待付款/待发货/待收货/售后服务快捷入口）与「收货地址」入口行（游客态同样可见并在点击后经登录守卫原路返回），以便快速触达交易与地址管理。
13. 作为已登录会员，我希望维护最多 20 条收货地址，并在新增/编辑页使用纯本地静态三级行政区划底部联动选择器填写省市区及详细地址、校验手机号格式与设置默认地址，以便顺畅完成履约信息录入。
14. 作为从结算确认页跳转选址的会员，我希望按“显式选中地址 > 默认地址 > 首条地址”自动匹配，选址回传仅单次消费避免脏读，以便在多地址场景下准确下单。
15. 作为已登录会员，我希望能够分别走购物车结算（仅结算已勾选且有效商品，成单后同步清除已结项）与直购结算（跳过购物车直接携带指定规格与数量下单，不影响购物车内原有商品）两条独立路径，以便覆盖不同购买习惯。
16. 作为已登录会员，我希望在结算确认页看到防重提交令牌保护及运费/商品总价/应付金额与动态收银通道提示；若提交时命中价格变动（`128023`），系统弹窗提示后自动刷新令牌并重新拉取预览金额；若命中重复提交（`128024`），弹窗引导跳转订单列表，以便安全防跳价且不重复成单。

### 3.3 动态收银通道与原生双渠道支付

17. 作为已登录会员，我希望在倒计时收银台仅看到服务端根据当前门店启用商户与运行环境动态下发的可用实物商品支付通道（按 `WECHAT_PAY`、`ALIPAY` 顺序展示），以便避免点击未开通通道报错。
18. 作为在非生产环境联调的开发者或测试员，我希望模拟沙箱支付按钮仅在 `mockPayEnabled` 为真且 `availablePayChannels` 含 `MOCK`（或为空）时呈现，确认后先以 `channel = "MOCK"` 与 `tradeScene = "APP"` 创建支付单再调用模拟确认接口穿透真实回调管道，以便消除关闭开关时误触 `128029` 且保持支付台账场景准确。
19. 作为已登录会员，我希望使用微信 App 支付时由客户端显式传递 `tradeScene = "APP"`，正确反序列化服务端返回的 `appParamsJson` 字符串（将秒级 `timestamp` 转为整型）并通过与登录共享的微信实例拉起支付；若主动取消支付（`-2`）则留驻收银台以便重试或切换其他渠道。
20. 作为已登录会员，我希望使用支付宝 App 支付时由客户端显式传递 `tradeScene = "APP"`，将服务端返回的纯字符串 `orderString` 传入支付宝 SDK；取消（`6001`）留页，成功/处理中/结果未知（`9000` / `8000` / `6004`）均以服务端订单状态为准进入轮询，以便消除本地状态伪成功。
21. 作为已登录会员，我希望在微信或支付宝 SDK 返回成功或未知结果后自动执行最多 `6 × 1.5s` 的订单详情轮询，一旦订单离开待付款立即停轮并切换至支付成功结果态；若 6 次后仍待付款，展示确认中提示与手动刷新按钮，以便在异步回调延迟下获得确定性反馈。
22. 作为已登录会员，我希望在同笔未支付订单此前已于微信小程序拉起支付时，回到原生 App 选择相同或不同渠道发起支付也能由服务端先查后关重建 `APP` 支付单而无需感知底层细节，以便跨端无缝完成付款。
23. 作为已登录会员，我希望收银台在支付途中若收到订单超时关闭（`128025`）能立即重拉详情收敛为已关闭视图，在无任何可用支付通道时展示友好降级提示卡与刷新按钮，以便获得清晰兜底。
24. 作为已开启生物识别应用锁的会员，我希望在唤起微信支付、支付宝支付、系统原生分享或相册/相机选图等外跳动作期间自动挂起后台 30 秒计时，返回 App 后不被误触发锁屏遮罩打断付款流程。

### 3.4 订单履约、倒计时与整单售后

25. 作为已登录会员，我希望在订单列表通过 5 个状态 Tab（全部/待付款/待发货/待收货/已完成）分页查阅订单并支持下拉刷新与触底加载，以便按履约阶段管理交易。
26. 作为已登录会员，我希望在收银台、订单列表与订单详情共用等宽数字每秒倒计时组件，并在首次归零时通过单次防抖自动刷新触发服务端惰性关单、离开页面即释放定时器，以便获得准确且无内存泄漏的待付款时效提示。
27. 作为已登录会员，我希望在订单详情查看不可变收货信息与商品快照，支持一键复制物流单号，在待付款时取消订单，在待收货且无进行中售后时确认收货，以便完整闭环订单履约。
28. 作为已登录会员，我希望发起整单售后时由系统按订单主状态自动锁定售后类型（待发货锁定仅退款，已发货或窗口期内已完成锁定退货退款），并提供快捷原因选项与说明输入，以便符合售后业务不变量。
29. 作为已登录会员，我希望在售后申请页上传最多 6 张、单张不超过 `5MB` 的 JPG/JPEG/PNG/WEBP 凭证图片（相册依托系统零宽泛权限选图并自动完成 iOS `HEIC` 转 JPEG，拍照前先展示相机用途说明），提交时仅传送服务端返回的相对对象键 `evidenceKeys`，以便保障隐私与凭证校验合规。
30. 作为已登录会员，我希望在售后列表通过 7 个状态 Tab（全部/待审核/待退货/退款中/已退款/已驳回/已撤销）分页追踪申请，并在售后详情预览 2 小时预签名凭证大图、在退货退款待退货态回填/更新退货物流（附常用快递快捷标签）或按门控撤销申请，以便自助完成售后处理。

### 3.5 原生特色能力、跨端深链、双语与商店合规

31. 作为消费者，我希望在商品详情页唤起系统原生分享面板（在 iPad 兼容模式下正确传递锚点矩形防崩溃），在配置了 `DEEP_LINK_HOST` 时生成受信任 HTTPS 商品链接，未配置时回落 `atengsolid://` 自定义 Scheme 与纯商品信息，以便零三方分享 SDK 隐私债地分享商品。
32. 作为消费者，我希望在商品主图轮播、结构化详情图片块与售后详情 2 小时预签名凭证图片三处点击时均能打开同一纯原生全屏双指缩放画廊，并在加载高清原图的同时复用去查询参数的稳定磁盘缓存键，以便清晰查看图片细节而不反复拉流或内存溢出。
33. 作为通过外部链接或二维码进入 App 的消费者，我希望扫描二维码与外部冷/热启动唤起的 `atengsolid://` 或白名单 HTTPS 链接由同一入口协调器解析：显式避让 `atengsolid://safepay` 等支付回跳免冲突，在隐私冷启动未同意前暂存待消费入口并在引导就绪后重放，聚合态跨店且已登录时先二次确认单活切店清态再跳转目标商品详情或分类列表，未开通商城则友好提示并回首页。
34. 作为消费者，我希望全部 13 个商城页面的中英文文案随应用语言切换实时生效，且全部界面适配浅色、深色与跟随系统三种外观模式，以便获得与纯会员骨架一致的视觉与国际化体验。
35. 作为消费者，我希望在运行期若门店商城套餐被关闭触发 `128001`，应用自动清理购物车缓存与角标、重拉启动引导配置并平滑降级回 2 Tab 纯会员门户而不报错死循环。
36. 作为应用商店审核员与隐私合规检查员，我希望在《第三方 SDK 清单》看到商城启用时如实披露支付宝与微信支付用途（物理裁剪商城后自动剥离），在 iOS 相册权限描述中看到头像与售后凭证用途，且工程保持不开启 `NSAllowsArbitraryLoads = true` 与仅承载实物商品外部支付（无虚拟数字商品内购导流）。

### 3.6 工程裁剪、离线测试与真连验证

37. 作为二次开发工程师，我希望物理删除商城源码/测试目录并剥离 `EXT:MALL` 围栏与 `pubspec.yaml` 商城独占依赖后，纯会员态无需任何手工修复即可通过 `flutter pub get`、零警告静态分析与纯会员离线单测，以便安全交付纯净会员 App。
38. 作为开发者，我希望在无后端的本地环境与 GitHub Actions CI 中直接运行常规测试时自动跳过 `live-backend` 真连测试，而在启动本地 `127.0.0.1:28100` 后端后能一键运行可重复幂等且不污染环境的真连冒烟闭环。

---

## 4. 实施决策 (Implementation Decisions)

### 4.1 严格四层无环 DAG 与 `EXT:MALL` 单点围栏体系

- **依赖方向硬约束**：`app -> features/{member,mall} -> core`；**严禁 `core` 或 `member` 反向引用 `mall`**，允许 `mall` 单向读取 `member` 的启动引导、登录态与 `appLockProvider`。
- **无环扩展槽位（`lib/core/hooks/`）**：
  - 复用既有 `CartLifecycleHooks`（`badgeCount`、`clearLocalCart()`）；
  - 新增极薄的商城 UI 槽位与导航委托抽象（如 `MallUiSlots` / `MallNavigationDelegate`）：提供首页橱窗构建槽（`buildHomeSection`）、我的页订单/地址入口构建槽（`buildMineSection`）、以及商城深链/扫码目标跳转回调（`openProduct(spuId)`、`openCategory(categoryId)`），纯会员态默认返回 `null`/空实现。
- **单点围栏装配（`lib/app/`）**：
  - 所有对 `lib/features/mall/` 的 `import`、Provider 覆写与装配、`GoRouter` 分类/购物车双分支及 11 条顶层商城路由注入、`AppRoutes.requiresAuth` 商城受保护路由判断、以及 `CartLifecycleHooks` 的初始绑定，**全部统一收口在 `lib/app/` 的 `// === EXT:MALL:START/END ===` 围栏内**；
  - `CartLifecycleHooks` 必须在 `AppShell` 首次渲染前完成注册或通过响应式 Provider 暴露，严禁底栏角标粘住初始 `NoopCartLifecycleHooks`。
- **清单与合规围栏**：
  - `pubspec.yaml` 中商城独占依赖 `tobias` 与 `share_plus` 须使用 `# === EXT:MALL:START/END ===` 围栏包裹（均须满足 SwiftPM 与 AGP 9 Built-in Kotlin 双检，版本号以安装时 `pubspec.yaml` 真源为准）；
  - `lib/features/member/providers/legal_docs_provider.dart` 既有双语 `// === EXT:MALL:START/END ===` 围栏内补齐支付宝支付 SDK（`tobias`）及微信支付场景的双语隐私披露。

### 4.2 原生双渠道支付、系统分享与双端合规原生配置

- **微信支付门面（`WechatPayFacade`，归属 `lib/features/mall/`）**：
  - 与现有微信登录门面 `FluwxWechatAuthFacade` **共享同一个 `Fluwx` 实例及隐私同意后的注册态**（在 `WechatAuthFacade` 暴露最小共享支付调用或受控实例访问入口，绝不新建第二份 `Fluwx` 导致重复注册或状态分裂）；
  - 发起支付前校验注册态、微信安装态与参数完整度，调用 `fluwx.pay(which: Payment(...))` 并订阅 `WeChatPaymentResponse`（设超时防挂死、完毕取消订阅），未配置/未安装/取消/异常统一映射为结构化 `PlatformUnavailableException`。
- **支付宝支付门面（`AlipayFacade`，归属 `lib/features/mall/`）**：
  - 基于 `tobias`（v6 系列）封装；因 `tobias` v6 移除旧版自动改 Xcode 工程的黑盒脚本，须在双端原生工程显式手动维护：
    - **iOS `ios/Runner/Info.plist`**：复用已有自定义 Scheme `atengsolid`（不含下划线，便于脱壳引擎单源替换）；`LSApplicationQueriesSchemes` 追加 `alipays`；`NSPhotoLibraryUsageDescription` 补全“或售后凭证图片 / or after-sale evidence photos”；**严守安全红线，绝不开启 `NSAllowsArbitraryLoads = true`**（仅保留 `NSAllowsLocalNetworking = true`）；
    - **iOS `ios/Runner/AppDelegate.swift` 与 `ios/Runner/SceneDelegate.swift`**：显式保障 URL Scheme 与 Universal Link 回调正确转发至 Flutter 插件体系（兼容 `UIScene` 生命周期）；
    - **Android `android/app/src/main/AndroidManifest.xml`**：`<queries>` 追加 `<package android:name="com.eg.android.AlipayGphone" />` 与 `alipays` Scheme `<intent>`；
    - 静态无权限查询白名单不设脆弱的 XML 围栏；物理裁剪商城时仅剥离 `pubspec.yaml` 围栏、Dart 围栏与合规 SDK 披露条款。
- **系统原生分享门面（`ShareFacade`，归属 `lib/features/mall/`）**：
  - 基于 `share_plus` 封装，强制调用方透传由分享按钮 `RenderBox` 计算的非空 `sharePositionOrigin` 矩形（防 iPad 与 App Store 审核 iPad 兼容模式崩溃）；
  - 分享链接生成规则：编译期注入非空 `DEEP_LINK_HOST` 时拼接 `https://<DEEP_LINK_HOST>/product/<spuId>?t=<effectiveTenantId>`；未配置时回落纯商品标题、价格与 `atengsolid://product/<spuId>?t=<effectiveTenantId>`（严禁伪造 `example.com` 假域名）。
- **防误锁挂起铁律**：微信支付、支付宝支付、系统原生分享与售后相册/相机选图等全部外跳动作，统一包裹 `appLockProvider.notifier.runSuspended(...)`，消除离开前台超过 30 秒返场误触生物识别锁。

### 4.3 全量 28 项 `/app/mall/**` 强类型契约与真实支付载荷纠偏

对照 `ateng-solid-server` 已冻结的 5 个商城控制器，在 `lib/features/mall/data/` 手写不可变 Dart 3 模型与 API 客户端（雪花主外键与 `tenantId` 强制 `String`、空集合兜底 `const []`、金额严禁用 `double` 统一走 `MoneyFormat` 定点工具）：

#### A. 公开浏览（`/app/mall/public`，匿名，带可选头 `X-Tenant-Id`）

| 方法与路径 | 请求参数 / DTO | 响应 `data` 模型与核心字段 |
| :--- | :--- | :--- |
| `GET /app/mall/public/home` | Header `X-Tenant-Id?` | `MallPublicHome`: `banners[]`（`id, title, imageUrl, linkType, linkTarget, sort`）、`featuredCategories[]`、`recommendedProducts[]` |
| `GET /app/mall/public/categories/tree` | Header `X-Tenant-Id?` | `List<MallPublicCategory>`: `id, parentId, categoryName, iconUrl, sort, children[]` |
| `GET /app/mall/public/products/page` | Query `current?, size?, keyword?, categoryId?, sort?`（`DEFAULT\|SALES_DESC\|PRICE_ASC\|PRICE_DESC`） | `PageResult<MallPublicProductCard>`: `id, spuCode, spuName, subtitle, categoryId, coverUrl, minPrice, maxPrice, salesCount, isRecommended` |
| `GET /app/mall/public/products/{id}` | Path `id` | `MallPublicProductDetail`: `id, spuCode, spuName, subtitle, categoryId, specMode ('SINGLE'\|'MULTI'), specSchema[] ({ name, values[] }), coverUrl, sliderImages[], detailBlocks[] ({ type: 'TEXT'\|'IMAGE', content, imageKey, imageUrl, caption }), minPrice, maxPrice, totalStock, salesCount, skus[]` |
| `GET /app/mall/public/products/{id}/skus` | Path `id` | `List<MallPublicSku>`: `id, skuCode, specLabel, specValues[] ({ name, value }), price, marketPrice, stock, soldCount, imageUrl, status` |

#### B. 购物车（`/app/mall/cart`，强制 `satoken-app`）

| 方法与路径 | 请求体 DTO | 响应 `data` 模型与核心字段 |
| :--- | :--- | :--- |
| `GET /app/mall/cart` | 无 | `MallCart`: `items[]`（`id, spuId, skuId, spuName, specLabel, imageUrl, price, marketPrice, stock, qty, selected, subtotal, invalid, invalidReason`）、`selectedAmount, selectedQty, totalQty, allSelected` |
| `POST /app/mall/cart/items` | `{ skuId, qty }`（`qty: 1..99`） | `MallCart` |
| `PUT /app/mall/cart/items` | `{ skuId?, qty?, selected? (0\|1), selectAll? }` | `MallCart` |
| `DELETE /app/mall/cart/items` | JSON Body `{ skuIds: string[] }` | `MallCart` |

#### C. 收货地址（`/app/mall/addresses`，强制 `satoken-app`）

| 方法与路径 | 请求体 DTO | 响应 `data` 模型与核心字段 |
| :--- | :--- | :--- |
| `GET /app/mall/addresses` | 无 | `List<MallAddress>`: `id, receiverName, receiverPhone, provinceName, provinceCode, cityName, cityCode, districtName, districtCode, detailAddress, isDefault (0\|1)` |
| `POST /app/mall/addresses` | `{ receiverName, receiverPhone, provinceName, provinceCode?, cityName, cityCode?, districtName, districtCode?, detailAddress, isDefault? }` | `MallAddress` |
| `PUT /app/mall/addresses/{id}` | 同上 | `MallAddress` |
| `PUT /app/mall/addresses/{id}/default` | 无 | `MallAddress` |
| `DELETE /app/mall/addresses/{id}` | 无 | `void` |

#### D. 订单与支付（`/app/mall/orders`，强制 `satoken-app`）

| 方法与路径 | 请求参数 / DTO | 响应 `data` 模型与核心字段 |
| :--- | :--- | :--- |
| `POST /app/mall/orders/preview` | `{ source ('CART'\|'DIRECT_BUY'), skuId?, qty? }` | `MallOrderPreview`: `source, items[], goodsAmount, freightAmount, payAmount, totalQty, payAvailable, mockPayEnabled, availablePayChannels[]` |
| `POST /app/mall/orders` | `{ source, skuId?, qty?, addressId, expectedPayAmount?, clientOrderToken?, buyerRemark? }` | `MallOrder` |
| `GET /app/mall/orders/page` | Query `current?, size?, status?` | `PageResult<MallOrder>` |
| `GET /app/mall/orders/{orderNo}` | Path `orderNo`（兼支付轮询唯一查询端点） | `MallOrder`: `id, orderNo, status, afterSaleStatus, goodsAmount, freightAmount, payAmount, receiverName, receiverPhone, receiverRegion, receiverAddress, buyerRemark, payOrderNo, payChannel, payTime, expireTime, shipCompany, shipNo, shipTime, receiveTime, closeTime, closeReason, createTime, payAvailable, mockPayEnabled, availablePayChannels[], items[], latestAfterSale?` |
| `POST /app/mall/orders/{orderNo}/cancel` | Path `orderNo` | `MallOrder` |
| `POST /app/mall/orders/{orderNo}/confirm-receive` | Path `orderNo` | `MallOrder` |
| `POST /app/mall/orders/{orderNo}/pay` | `{ channel ('WECHAT_PAY'\|'ALIPAY'\|'MOCK'), tradeScene: 'APP', returnUrl? }` | `PayUnifiedOrderResult`（详见下方真实载荷说明） |
| `POST /app/mall/orders/{orderNo}/mock-pay` | 可选 `{ reason? }` | `MallMockPayResult`: `orderNo, payOrderNo, confirmed, orderStatus, payStatus, message` |

#### E. 整单售后与私有凭证（`/app/mall/after-sales`，强制 `satoken-app`）

| 方法与路径 | 请求参数 / DTO | 响应 `data` 模型与核心字段 |
| :--- | :--- | :--- |
| `POST /app/mall/after-sales/evidence/upload` | `multipart/form-data`，字段名 `file` | `MallMediaUpload`: `{ objectKey, url }` |
| `POST /app/mall/after-sales` | `{ orderNo, afterSaleType ('REFUND_ONLY'\|'RETURN_REFUND'), reason, description?, evidenceKeys? (<= 6) }` | `MallAfterSale` |
| `GET /app/mall/after-sales/page` | Query `current?, size?, status?, afterSaleType?` | `PageResult<MallAfterSale>` |
| `GET /app/mall/after-sales/{afterSaleNo}` | Path `afterSaleNo` | `MallAfterSale`: `id, afterSaleNo, orderId, orderNo, afterSaleType, status, refundAmount, reason, description, evidenceKeys[], evidenceUrls[], returnInstructions, returnCompany, returnNo, auditRemark, auditTime, payRefundNo, refundFailReason, refundTime, createTime, updateTime, items[]` |
| `POST /app/mall/after-sales/{afterSaleNo}/return-logistics` | `{ returnCompany, returnNo }` | `MallAfterSale` |
| `POST /app/mall/after-sales/{afterSaleNo}/cancel` | Path `afterSaleNo` | `MallAfterSale` |

#### F. 关键支付载荷纠偏与网络层扩展

- **`PayUnifiedOrderResult` 真实源码形状**：服务端**不存在** `clientPayParams`、`payParams` 或 `orderStr` 字段；真实契约为扁平结构：
  ```text
  PayUnifiedOrderResult {
    available: boolean
    payOrderNo: string
    channel: 'WECHAT_PAY' | 'ALIPAY' | 'MOCK'
    tradeScene: 'NATIVE' | 'JSAPI' | 'H5' | 'APP' | 'PC_PAGE'
    status: 'WAITING' | 'SUCCESS' | 'CLOSED' | 'EXPIRED'
    amount: decimal
    orderString?: string       // 支付宝 App 原样透传 tobias（微信端也会填 prepayId，微信端切勿误用）
    appParamsJson?: string     // 微信 App 为 JSON 字符串，客户端须先 jsonDecode
    expireTime?: string
  }
  ```
- **微信 App `appParamsJson` 精确字段**：反序列化后全小写键为 `appid`、`partnerid`、`prepayid`、`package`（固定 `"Sign=WXPay"`）、`noncestr`、`timestamp`（秒级时间戳**字符串**，接入 `fluwx` `Payment` 前必须 `int.parse` 转为整型）、`sign`。
- **必须显式传 `tradeScene: "APP"`**：缺省时服务端默认 `JSAPI` 并触发 `128028 PAY_OPENID_REQUIRED`。
- **核心网络层增量**：
  - `AppApiException` 追加可选 `Object? data` 字段透传失败信封 `body['data']`；
  - `ApiClient.postMultipart` 按需支持可选 `onSendProgress` 与较长上传超时；
  - `AppErrorCodes` 补齐 `128001 ~ 128034` 商城错误码与常用 `126xxx` 支付错误码常量。

### 4.4 收银台双门控、支付返回码与错码状态机

- **动态收银通道渲染与双门控**：
  - 严格按服务端 `availablePayChannels` 顺序（子集 `['WECHAT_PAY', 'ALIPAY', 'MOCK']`）渲染 `WECHAT_PAY` 与 `ALIPAY`；
  - 因 `availablePayChannels` 不检 `ateng.solid.ext.mall.mock-pay-enabled`，`MOCK` 模拟沙箱按钮仅在 **`order.mockPayEnabled == true && (order.availablePayChannels.contains('MOCK') || order.availablePayChannels.isEmpty)`** 时展示；确认模拟支付时**先调 `POST /app/mall/orders/{orderNo}/pay`（`{ channel: 'MOCK', tradeScene: 'APP' }`）再调 `POST /app/mall/orders/{orderNo}/mock-pay`**，确保后端台账真实落为 `APP` 场景；
  - `status == 'PENDING_PAY' && !payAvailable && !mockPayEnabled` 或无任何可用通道时，展示降级提示卡与「刷新支付状态」按钮。
- **原生 SDK 返回码与 `6 × 1.5s` 轮询状态机**：

| 渠道 | SDK 返回码 / 状态 | 客户端处置 |
| :--- | :--- | :--- |
| 微信 `fluwx` | `errCode == 0` | 进入 `6 × 1.5s` 轮询 `GET /app/mall/orders/{orderNo}` |
| 微信 `fluwx` | `errCode == -2` | 轻提示已取消支付，留驻收银台允许切换渠道 |
| 微信 `fluwx` | 其余错误 / 未安装 / 未配置 | 脱敏提示失败原因，留驻收银台允许切换渠道 |
| 支付宝 `tobias` | `resultStatus ∈ { '9000', '8000', '6004' }` | 统一进入 `6 × 1.5s` 轮询，以服务端订单状态为唯一真源 |
| 支付宝 `tobias` | `resultStatus == '6001'` | 轻提示已取消支付，留驻收银台允许切换渠道 |
| 支付宝 `tobias` | `'6002'` / `'4000'` / 其余错误 | 脱敏提示失败原因，留驻收银台重试 |

- **轮询终止条件**：一旦 `status != 'PENDING_PAY'` 立即停止轮询；命中 `PENDING_SHIP` / `SHIPPED` / `COMPLETED` 判定支付成功并切换成功结果态；6 次后仍为 `PENDING_PAY` 提示“支付结果确认中，请稍后刷新订单”并保留手动刷新按钮。
- **关键错码交互矩阵**：

| 业务错码 | 业务语义 | 客户端交互动作 |
| :---: | :--- | :--- |
| `128001` | 当前门店未开通商城套餐 | 沿用既有全局单飞清购物车钩子并重拉 `boot-config`，平滑降级回 2 Tab 纯会员门户 |
| `128015` | 商品库存不足 | 提示库存不足并触发刷新商品 SKU 或购物车 |
| `128016` / `128020` | 购物车种类上限（50）/ 数量越界（`1..99`） | 内联/轻提示限制说明 |
| `128017` | 购物车无有效可结算商品 | 提示并刷新购物车列表 |
| `128023` | 商品价格已变动（防跳价） | 结算页弹窗提示 → 重新生成 `clientOrderToken` → 重调 `/preview` 刷新金额 |
| `128024` | 订单已提交（防重复下单） | 弹窗提示已提交，引导跳转「我的订单」 |
| `128025` | 订单已超时关闭 | 收银台立即重拉 `GET /orders/{orderNo}` 收敛为「订单已关闭」视图 |
| `128027` / `128029` | 支付服务未启用 / 模拟支付禁用 | 刷新订单状态并切换为降级提示 |
| `128026` / `128031` / `128032` / `128034` | 在途售后互斥 / 重复售后 / 超售后窗口 / 凭证非法 | 透传服务端脱敏提示并保留当前页面供调整 |
| `126001` / `126003` / `126008` / `126010` / `126011` / `126014` | 支付商户未配/停用/已付/状态不允许/锁忙/渠道失败 | 透传提示；`126008`/`126010` 同步触发重拉订单详情刷新最新状态 |

### 4.5 13 页路由表、双态首页/我的页与扫码/外部深链统一协调器

- **首页与「我的」页双态编排**：
  - 商城开启态（`hasMallTabs && mallEnabled == true`）：`HomePage` 保留顶部统一门店栏（品牌徽标 + 门店名 + 扫码 + 聚合切店）并将主体完整切换为 `MallHomeSection`（搜索入口 + 轮播图 + 精选分类宫格 + 双列推荐商品 + 下拉刷新）；`MinePage` 在顶部资料卡正下方、「会员服务」区块之前插入 `MallMineSection`（我的订单快捷卡：全部 + 待付款/待发货/待收货/售后服务 4 入口，以及收货地址入口行，游客态同样可见并在点击后经登录守卫回跳）。
  - 纯会员壳态或裁剪 `EXT:MALL` 后：自动无缝回落既有纯会员首页与我的页（合规文档在「我的」页始终常驻可达）。
- **13 页精确路由与鉴权矩阵**：

| # | 路由路径 | 分层 / 归属 | 鉴权要求 | 关键参数与职责 |
| :-: | :--- | :--- | :---: | :--- |
| 1 | `/category` | Shell Tab 1 | 游客可达 | 两级分类联动树，监听引导与门店变化补拉 |
| 2 | `/cart` | Shell Tab 2 | **游客温和引导** | 游客驻留展示“登录后查看购物车”引导卡不弹飞；已登录展示有效/失效分组与结算 |
| 3 | `/mall/products` | 顶层二级 | 游客可达 | `?keyword=&categoryId=&title=`，4 态排序分页 + 门店隔离本地最近 10 条搜索历史 |
| 4 | `/mall/products/:id` | 顶层二级 | 游客可达 | 轮播图、纯结构化图文块、实时 `/skus` 矩阵弹层、系统分享与大图画廊；加购/直购拦截登录 |
| 5 | `/mall/addresses` | 顶层二级 | 强制登录 | `?select=1&selectedId=`，地址 CRUD（上限 20）与单次消费选址回传 |
| 6 | `/mall/addresses/edit` | 顶层二级 | 强制登录 | `?id=&select=1`，纯本地静态三级行政区划底部联动选择器 |
| 7 | `/mall/checkout` | 顶层二级 | 强制登录 | `?source=CART\|DIRECT_BUY&skuId=&qty=`，`clientOrderToken` 防重与 `expectedPayAmount` 防跳价 |
| 8 | `/mall/cashier/:orderNo` | 顶层二级 | 强制登录 | 动态收银通道、等宽倒计时、`6 × 1.5s` 轮询与成功/已关闭动态结果页 |
| 9 | `/mall/orders` | 顶层二级 | 强制登录 | `?status=`，5 状态 Tab 分页列表（全部/待付款/待发货/待收货/已完成）与倒计时 |
| 10 | `/mall/orders/:orderNo` | 顶层二级 | 强制登录 | 不可变快照、物流单号复制、取消/确认收货/去支付与售后入口 |
| 11 | `/mall/after-sales` | 顶层二级 | 强制登录 | `?status=`，7 状态 Tab 分页售后列表 |
| 12 | `/mall/after-sales/apply` | 顶层二级 | 强制登录 | `?orderNo=`，主态锁定售后类型、快捷原因与 6×5MB 凭证上传（仅传 `evidenceKeys`） |
| 13 | `/mall/after-sales/:afterSaleNo` | 顶层二级 | 强制登录 | 2 小时预签名凭证大图画廊预览、退货物流回填（含常用快递快捷项）与撤销申请 |

- **共享扫码与外部系统 Deep Link / Universal Link 协调器**：
  - 将原 `ScannerPage` 中的跨店切店裁决抽取为共享入口协调器，并接入 `GoRouter` 接管外部冷/热启动的 `atengsolid://` 与白名单 `https://<DEEP_LINK_HOST>/...`；
  - 显式避让 `atengsolid://safepay` 等支付宝/微信支付回跳 URL 免被深链拦截器误拦或报未识别；
  - 隐私冷启动门禁未同意前暂存待消费入口，待同意并完成 `boot-config` 后自动重放；
  - 聚合态跨店且已登录时先弹窗二次确认单活切店清态；独立品牌态拒绝跨店并轻提示；
  - 按最新 `mallEnabled` 跳转 `/mall/products/:spuId` 或 `/mall/products?categoryId=:categoryId`，未开通或未安装商城提示并落回 `/home`。

### 4.6 数据、选图、画廊、双语、同步与领域词汇表

- **纯本地三级行政区划**：1:1 移植 `ateng-solid-mp/src/pages-mall/data/pca-regions.ts`（轻量化 GB/T 2260 6 位编码，覆盖全国 31 省与港澳台代表地市/常用区县及名称反查工具）为 `lib/features/mall/data/pca_regions.dart`，搭配原生风格底部三级联动选择器（零三方插件、删目录即净）。
- **售后 6×5MB 凭证选图**：扩展既有 `ImagePickerFacade` 新增通用单/多选图方法：相册调用 `pickMultiImage(limit: remainingSlots, maxWidth: 1920, maxHeight: 1920, imageQuality: 85, requestFullMetadata: false)`（iOS 自动将 `HEIC` 转为 JPEG、Android 13+ 走系统 Photo Picker 零宽泛权限），拍照前经 `PermissionService` 弹出相机用途说明；客户端强校扩展名（`jpg`/`jpeg`/`png`/`webp`）与 `<= 5MB` 后直传 `/app/mall/after-sales/evidence/upload`，提交申请严格清洗仅传 `MallMediaUpload.objectKey`（严禁传临时预签名 URL）。
- **全屏双指大图画廊**：用纯 Flutter `PageView` + `InteractiveViewer`（零新增三方库）实现通用全屏画廊，三处复用（商品主图轮播、结构化详情 `IMAGE` 块、售后详情 2 小时预签名凭证大图）；扩展 `SolidNetworkImage.memCacheWidth` 为可空/支持高清规格，继续通过 `ApiClient.stableMediaCacheKey` 剥离查询参数保持稳定磁盘缓存键。
- **双层自治本地化**：商城 13 页中英文文案全量自治收口于 `lib/features/mall/l10n/mall_l10n.dart`，跟随应用当前 `Locale` 动态切换；严禁向核心 `lib/l10n/app_{zh,en}.arb` 新增任何商城业务词条（仅复用已预置的 `navCategory` / `navCart`）。
- **购物车同步、搜索历史、SKU 矩阵与倒计时**：
  - 购物车以服务端为唯一真源（不做离线草稿合并），在①引导就绪且已登录且 `mallEnabled == true`、②登录成功、③切入 `/cart` Tab、④`CART` 模式成单后 4 时机刷新并驱动底栏角标；登出/注销/切店/`401`/`101005`/`128001` 经 `clearLocalCart()` 立即清零；
  - 借助既有 `AppPreferences`（挂 `BrandConfig.storagePrefix`）按当前门店 `tenantId` 隔离存储最近 10 条本地搜索词（支持点选与一键清空，零后端依赖）；
  - 商品详情打开规格弹层前必调 `/skus` 刷新实时价库（`SINGLE` 自动选中首个可售 SKU，`MULTI` 实时计算组合可售置灰，数量钳制 `1 .. min(stock, 99)`）；
  - 收银台、订单列表与订单详情共用纯 Dart 倒计时工具（手写正则解析 `yyyy-MM-dd HH:mm:ss` 防 iOS `DateTime` 兼容坑、`FontFeature.tabularFigures()` 等宽数字、`1s` 滴答、归零单次防抖自动刷新订单触发后端惰性关单、销毁释放 `Timer`）。
- **领域词汇表同步与克制 ADR**：已同步更新 [`ateng-solid-app/CONTEXT.md`](../../ateng-solid-app/CONTEXT.md)（扩充 `游客态`，1:1 同步 `直购结算` / `购物车结算` / `结构化详情块` / `整单售后`，新增 `动态收银通道`）；保持克制**不新增 `ADR-0002`**（既有 `ADR-0001` 已覆盖静态分支壳、`EXT:MALL` 围栏与跨特征钩子）。

---

## 5. 测试决策与 CI / 裁剪验证门禁 (Testing Decisions)

严格遵循“仅断言外显可观测行为（路由跳转、Widget 渲染与交互、请求头/载荷/错码状态机、持久化状态与门面调用契约），严禁耦合私有实现细节”原则，复用最高层既有测试接缝：

| 验证层级 | 核心测试接缝 | 覆盖目标与关键断言 | 参照既有先例 |
| :--- | :--- | :--- | :--- |
| **离线 Unit / 状态机** | `StubHttpClientAdapter` + `ProviderContainer.test` | 28 项模型序列化（含 `PayUnifiedOrderResult.appParamsJson` 与 `orderString`、雪花 ID `String`、空集合兜底、定点金额）；`pca_regions` 名称反查；SKU 笛卡尔矩阵与售罄置灰；倒计时正则解析与归零防抖；`evidenceKeys` 清洗；门店隔离搜索历史；购物车 4 时机同步与清零 | `test/core/entry_link_parser_and_version_test.dart`、`test/core/secure_storage_and_network_test.dart` |
| **离线 Widget / 跨切片** | `ProviderScope(overrides: ...)` + 扩展 `FakeImagePickerFacade` + 新增 `WechatPayFacade`/`AlipayFacade`/`ShareFacade` Fake | 首页/我的页商城与纯会员双态切换；`/cart` 游客温和引导；9 条受保护路由未登录回跳；扫码/外部 Deep Link 暂存重放、`atengsolid://safepay` 避让与跨店二次确认；`128023`/`128024`/`128025`/`128001` 交互；双门控 Mock + 微信/支付宝全部返回码与 `6 × 1.5s` 轮询；支付/分享/选图 `runSuspended` 成对性与 iPad `sharePositionOrigin` 非空；售后类型锁定与 6×5MB 守卫；双指画廊高分辨率稳定缓存键；`mall_l10n` 双语与深浅色三态 | `test/app/privacy_and_router_shell_test.dart`、`test/integration/spec12b_cross_slice_integration_test.dart` |
| **本地真连契约冒烟** | `test/live/` + 真实 `ApiClient` 直连 `http://127.0.0.1:28100` | ① `live_member_smoke_test.dart`（纯会员态保留）：`boot-config` → `mock/login` → `profile` → 登出；<br>② `live_mall_smoke_test.dart`（归属商城裁剪范围）：公开首页/分类/商品/SKU → 新增临时地址 → 加购改量 → 直购预览与 `128023` 防跳价 → 正常成单 → `POST /pay(MOCK, APP)` + `POST /mock-pay` 穿透真实 HMAC 回调 → 轮询进入 `PENDING_SHIP` → 申请仅退款售后并撤销 → 删除临时地址（幂等防污染，支持反复重跑） | 调研报告 L4 真连契约测试 |
| **双态物理裁剪校验** | `scripts/check-mall-prune.sh`（CI 必跑） | 商城态运行时拷贝至临时目录 → 删除 `lib/features/mall`、`test/features/mall`、`test/live/live_mall_smoke_test.dart` → 剥离 `.dart` 内 `// === EXT:MALL:START/END ===` 与 `pubspec.yaml` 内 `# === EXT:MALL:START/END ===`（`tobias`/`share_plus`）→ 校验零残留 → 执行 `flutter pub get && flutter analyze --fatal-infos && flutter test --exclude-tags live-backend` | 现有 `scripts/check-mall-prune.sh` |

- **`dart_test.yaml` 标签防误跑机制**：在 `ateng-solid-app` 根目录新增 `dart_test.yaml`，将 `live-backend` 标签设为默认 `skip`（原因提示使用 `flutter test -P live` 或 `--tags live-backend --run-skipped` 运行），并定义 `presets.live`（`include_tags: live-backend`、`run_skipped: true`）；同时将 `.github/workflows/ci.yml` 与 `scripts/check-mall-prune.sh` 常规测试命令显式加上 `--exclude-tags live-backend`。此设计彻底规避顶层 `exclude_tags` 与命令行 `--tags` 取并集导致无法反向运行的坑，确保裸 `flutter test` 与无后端 CI 恒绿。

---

## 6. 明确非目标 (Out of Scope)

1. 不修改 `ateng-solid-server`、`ateng-solid-admin-web`、`ateng-solid-admin-web-vben` 或任何外部底座仓库（`ateng-boot` / `ateng-cloud` / `ateng-ui`）源码。
2. 不落地根仓 `scripts/solid.sh` `app` 目标编排、`e2e/` `--suite app` 黑盒测试套件与白标脱壳引擎 `SCHEMA_VERSION = '1.4'`（统一归属 `Spec 12D`）。
3. 不引入 `build_runner` / `freezed` / `json_serializable` / `riverpod_generator` / `alipay_kit` / `flutter_image_compress` / `http_mock_adapter` / `golden_toolkit` / 第三方离线推送 SDK。
4. 不实现虚拟数字商品与 Apple IAP、C 端常驻 WS/SSE 长连接、部分退款、换货、优惠券规则引擎、多仓多级运费模板、积分商城、评价晒图社区、拼团秒杀或拆单发货。
5. 不在子仓新建 `ADR-0002`。
6. 不在无真机与无正式商户凭据环境下执行签名打包、上架审核或真实微信/支付宝扣款（统一归口 `Spec 12D` 真机与上架人工签收清单）。

---

## 7. 下游衔接指针 (Further Notes)

本规格（[`atengk/ateng-solid#376`](https://github.com/atengk/ateng-solid/issues/376)）经审定后，建议通过 `/to-tickets` 拆解为 **6 张 `[app]` 垂直切片工单**（带原生 `blockedBy` 依赖链）：

1. **无环 DAG 扩展槽与原生/网络底座**：商城 UI 槽位与导航委托、`pubspec.yaml` `tobias`/`share_plus` 围栏、iOS/Android 原生回调与合规查询白名单（禁 `NSAllowsArbitraryLoads`）、`Info.plist` 相册用途更新、`legal_docs_provider.dart` SDK 披露、`AppApiException.data`、`AppErrorCodes`、`ImagePickerFacade` 多图 5MB 与共享 `Fluwx` / 画廊基座；
2. **28 项契约模型、自治双语与纯逻辑引擎**：5 域 API 客户端与不可变模型（对齐 `appParamsJson`/`orderString`）、`mall_l10n.dart`、纯 Dart 三级区划 `pca_regions.dart`、SKU 矩阵、等宽倒计时、购物车与门店隔离搜索历史状态机；
3. **浏览域 4 页与统一深链协调器**：首页橱窗槽、分类树、搜索列表（含 4 态排序与历史）、商品详情（结构化图文块/实时 `/skus`/系统分享/全屏双指画廊）以及扫码与外部 Deep Link / Universal Link 统一协调器（含 `safepay` 避让与隐私暂存重放）；
4. **购物车 Tab 游客引导与地址/结算 4 页**：`/cart` 游客温和引导与有效/失效分组、我的页商城槽、地址列表/编辑（三级区划联动）与结算确认（`clientOrderToken` + `128023`/`128024`）；
5. **动态收银台、订单与整单售后 5 页**：收银台（双门控 Mock 先 `/pay(APP)` 再 `/mock-pay` + 微信/支付宝返码映射 + `6 × 1.5s` 轮询 + `runSuspended` + `128025` 收敛）、订单列表/详情与整单售后列表/申请（6×5MB `evidenceKeys`）/详情（2h 预签名大图画廊 + 退货物流回填 + 撤销）；
6. **测试隔离、真连冒烟、裁剪守卫升级与 1:1 文档收口**：`dart_test.yaml` + CI `--exclude-tags live-backend`、`test/live/` 双文件（会员 + 幂等商城）、`scripts/check-mall-prune.sh` `pubspec.yaml` 围栏剥离与裁剪后单测、全量离线/跨切片回归与 `ateng-solid-app` 文档收口。
