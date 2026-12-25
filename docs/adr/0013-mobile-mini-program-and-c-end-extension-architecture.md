# ADR-0013: 移动端小程序架构 (`ateng-solid-mp`)、C 端双层扩展分层与前端底座豁免决策

- **状态**：`Accepted`（架构蓝图 [`phase3-mobile-mini-program-blueprint.md`](../specs/phase3-mobile-mini-program-blueprint.md) 已审定定稿，上游底座 `B90`/`B91`/`C26` 已于 `dev` 闭环刷新 `-SNAPSHOT`；`Spec 11A ~ 11C` 已完成工程交付与文档收口，下游 [`Spec 11D`](../specs/phase3-spec11d-e2e-and-customize.md) 全栈双态 E2E 验收与脚手架 `v1.3` 裁剪收口详规已定稿就绪）
- **日期**：`2026-12-24`
- **作者**：`Ateng`
- **关联模块**：`ateng-solid` 根工作区、`ateng-solid-mp`（规划新建独立子仓）、[`ateng-solid-server`](../../ateng-solid-server/CONTEXT-MAP.md)、[`ateng-solid-admin-web`](../../ateng-solid-admin-web/CONTEXT.md)、[`ateng-solid-admin-web-vben`](../../ateng-solid-admin-web-vben/README.md)、[`e2e`](../../e2e/README.md)（[`ADR-0001`](./0001-polyrepo-workspace-and-contract-sync.md) · [`ADR-0002`](./0002-multi-tenant-bigint-and-package-model.md) · [`ADR-0004`](./0004-foundation-driven-framework-coevolution.md) · [`ADR-0005`](./0005-kernel-plus-pluggable-extensions.md) · [`ADR-0008`](./0008-scaffold-customization-and-agent-handoff.md) · [`ADR-0009`](./0009-unified-low-conflict-port-scheme.md) · [`ADR-0010`](./0010-dual-admin-web-vben-architecture.md) · [`ADR-0011`](./0011-workspace-dual-driven-e2e-testing.md) · [`ADR-0012`](./0012-container-delivery-and-dual-registry-release.md)）

---

## 1. 背景与决策驱动

完成后端同源双装配内核、18 项官方可插拔扩展与双轨管理端闭环后，`ateng-solid` 按既定多端顺位正式筹备首款移动消费端 **`ateng-solid-mp`**（微信小程序为主）。在进入架构蓝图与代码落地前，存在五项牵一发而动全身、后续极难逆转的架构分叉需要先行收口：

1. **端定位与人员域隔离冲突**：早期蓝图同时提及内部移动审批入口与 C 端独立会员域；若小程序面向内部员工复用 `sys_user`，将无法跑通 C 端 `member_user` + `/app/**` + 微信支付闭环，亦与既有“人员域物理隔离”红线冲突。
2. **前后端底座策略不对称**：`ateng-ui` 全部 20 个包均为 PC/DOM 端 Vue 3 组件，无法在微信小程序非 DOM 运行时复用；自建跨平台小程序 UI 底座维护成本极高，而后端微信小程序协议（`jscode2session`、手机号换取、`stable_token` 缓存、小程序码等）属于高复用基础设施能力，需明确前端豁免与后端下沉的清晰边界。
3. **小程序与原生 App 的仓库与框架演进边界**：需规避老版 UniApp App-Plus（计划 2027 年初停维）架构包袱，同时确保本次后端设计能让未来独立的 `ateng-solid-app`（iOS / Android）以近零改造成本复用。
4. **“通用 C 端骨架”与“示范业务”的耦合风险**：空壳演示对开源二开吸引力不足，但重型电商又会拖垮脚手架轻量化定位，且非电商二开用户需要能够一键剔除示范业务而保留纯净 C 端会员基建。
5. **C 端多租户交互与扩展耦合控制**：C 端消费者绝不可能手工输入管理后台式的 `tenant_code`，且首期需避免因改造强绑定 `sys_user` 的扩展（如 `ext-ai`）导致范围失控。

---

## 2. 核心决策（七大架构支柱）

### 2.1 产品定位：C 端通用会员骨架 + 可一键裁剪的精简精品商城示范业务

- **`ateng-solid-mp` 确立为标准 C 端消费端架构**：严格兑现既有人员域物理隔离红线——`sys_user` 永久仅归属内部后台操作员，外部消费者使用独立会员域与独立会话体系（`/app/**`、`loginType = "app"`、请求头 `satoken-app`）。
- **两层分层交付**：
  - **行业中立 C 端底座**：微信/手机号/短信多态认证、无感多租户解析、会员个人资料与独立守卫头像上传、小程序客户端配置动态托管；
  - **热门示范业务（精简版精品商城）**：严控 6~8 张核心表，覆盖首页轮播与推荐位、商品分类、SPU/SKU 规格、购物车、收货地址、订单与售后退款闭环；**明确不做**拼团秒杀、分销裂变、复杂优惠券规则引擎、多仓多级运费模板、积分商城等重营销能力，且支持二开用户在脱壳裁剪时独立移除示范商城、仅保留纯净 C 端会员底座。

### 2.2 前后端底座分层治理：前端豁免 `ateng-ui` 门禁，后端坚守 `ateng-boot` 下沉

- **前端显式豁免 [`ADR-0004`](./0004-foundation-driven-framework-coevolution.md)**：参照 [`ADR-0010`](./0010-dual-admin-web-vben-architecture.md)（VBen 生态版管理端）先例，不为小程序自建 `ateng-ui-mp` 前端底座；显式豁免 `ateng-solid-mp` 的 `ateng-ui` 试金石与 `yalc` 门禁，直接采用成熟开源小程序生态组件与工程基线（仍须严格遵循跨端通信契约、编码注释规范与 1:1 文档保真规范）。
- **后端坚守 `ADR-0004` 零补丁红线**：微信小程序接入所需的通用服务端协议能力不以临时补丁或重型第三方全家桶堆砌在 `ateng-solid-server` 内，而是向 `ateng-boot` 规划新建轻量、纯 Spring 6 `RestClient` 零重依赖的通用模块 **`ateng-boot-wechat-mp`**，首期聚焦 5 项通用协议：① 多租户/多应用动态配置源 SPI（`WechatMpConfigProvider`）；② `stable_token` Redis 集群并发防刷缓存；③ `jscode2session` 换码；④ `getPhoneNumber` 微信手机号换取；⑤ 小程序码生成（`getwxacodeunlimit`），订阅消息按需演进。

### 2.3 前端技术栈与双仓分离边界

- **选型与基线**：`ateng-solid-mp` 采用 **UniApp（Vue 3 + TypeScript Strict + Vite CLI + pnpm）**，基于社区开源工程基线 **`unibest`**（MIT）采取 **Detach 裁剪快照策略**（根 `LICENSE` 采用 Apache License 2.0，同步新增 `NOTICE` 完整保留 `unibest` 与 `Wot UI` 上游 MIT 许可声明与基线坐标），搭配 **`Wot UI v2` (`@wot-ui/ui`)** + **`UnoCSS`** + **`Pinia`**。
- **目标平台严格聚焦「微信小程序（一等公民）+ H5（预览与 E2E 载体）」**：彻底不引入 `APP-PLUS` 原生插件与老版 App 运行时（规避 DCloud 2027 年初停维老版 App 架构的风险）。
- **与 `ateng-solid-app` 保持双仓分离**：延续 [`CONTEXT-MAP.md`](../../CONTEXT-MAP.md) 终端物理隔离与零共享前端源码包纪律；`ateng-solid-app`（iOS / Android）维持独立仓库规划，未来可直接复用同一套后端 `/app/**` 契约与会员/交易体系。

### 2.4 后端同仓双扩展拆分与 Cloud 精简三壳归口

- **仍在 [`ateng-solid-server`](../../ateng-solid-server/CONTEXT-MAP.md) 同仓以双层可插拔扩展落地**（遵循 [`ADR-0005`](./0005-kernel-plus-pluggable-extensions.md) 装配期裁剪 + 运行期 `enabled=false` 默认关闭）：
  - **`ext-member`（行业中立 C 端会员与小程序入口底座）**：预留错误码段 **`127000 ~ 127999`**、确定性种子号段 **`66000 ~ 66999`** 与独立双库 Flyway；承载 `/app/auth/**`、`/app/member/**` 与后台 `/admin/ext/member/**`，并暴露纯 Java `ext-member-api` 契约模块。
  - **`ext-mall`（可独立裁剪精简示范商城）**：预留错误码段 **`128000 ~ 128999`**、确定性种子号段 **`67000 ~ 67999`** 与独立双库 Flyway；承载 `/app/mall/**` 与后台 `/admin/ext/mall/**`（含收货地址表，保持 `ext-member` 行业中立），仅向内依赖 `common`、`system-api` 与 `ext-member-api`。
- **Cloud 微服务形态维持精简三壳**：单体态直挂 `ateng-solid-bootstrap`；Cloud 态继续归口 `ateng-solid-cloud/{gateway,auth,system}`（无库 C 端认证切片挂 `cloud-auth`，持久层与后台运营挂 `cloud-system`，网关新增 `/app/**` 独立路由及 `login-type-mappings.app` 映射），不急于增加第 4 个 JVM 微服务进程；模块严格禁止反向依赖 `system` 实现，为未来 C 端高并发场景零改动抽离 `ateng-solid-cloud-app`（`28103`）预留清晰接缝。
- **双轨管理端同步**：`ext-member` 与 `ext-mall` 的运营管理页面按 `src/modules/ext-{member,mall}/` 同步落地于 `ateng-solid-admin-web` 与 `ateng-solid-admin-web-vben` 双管理端，纳入 `extensions-manifest.mjs` 一键裁剪。

### 2.5 C 端无感多租户、租户内独立会员与跨端身份建模

- **无感多租户解析**：单租户（默认关闭）零感知归属平台默认租户 `"0"`；多租户开启时**严禁向 C 端暴露 `tenant_code` 手动输入框**，通过“租户独立小程序 `AppID` 自动映射”或“平台聚合态二维码场景码 / 门店选择器”无感解析并经 `X-Tenant-Id` 传递。
- **租户内独立会员与四态认证**：
  - `ext_member_user` 携带 `tenant_id BIGINT NOT NULL DEFAULT 0`（对齐 [`ADR-0002`](./0002-multi-tenant-bigint-and-package-model.md)），不同租户下会员档案、状态、订单与地址彻底物理隔离；
  - 游客态允许匿名浏览首页、分类与商品详情，加购/下单/个人中心触发登录并原路回跳；
  - 登录覆盖四类路径：微信小程序 `wx.login`、微信手机号一键登录（`getPhoneNumber`）、手机号短信验证码登录（小程序与 H5 通用），以及非生产态 H5 / E2E 兜底登录（**`prod` 强制物理熔断 Mock**）。
- **面向未来 `ateng-solid-app` 的渠道解耦建模**：
  - 不在 `ext_member_user` 主表写死微信专属字段，拆分渠道无关身份绑定表 **`ext_member_identity`**（唯一约束 `(tenant_id, channel_type, app_id, open_id)` + `union_id`），便于同一租户会员在微信小程序、H5 与未来原生 App 间按手机号或 `union_id` 无缝归并同一 `member_id`；
  - 建立租户级加密客户端配置表 **`ext_member_client`**（托管 `app_id`、渠道类型、双列加密 `app_secret` 与启停状态，严禁跨租户共享私钥），支撑多租户一租户一小程序动态托管与单租户后台可视化配置。

### 2.6 既有扩展弱耦合边界与精简商城核心交易不变量

- **扩展弱耦合与显式裁出范围**：
  - **支付弱耦合**：`ext-mall` 零编译依赖 `ext-pay`，统一消费 `ateng-solid-common` 既有 `PayGatewayService` SPI（微信小程序 `JSAPI`、H5/沙箱/E2E `MOCK`，未来 App `APP`）并监听支付/退款领域事件推进状态机；`ext-pay` 未开启时优雅降级提示不崩溃；
  - **存储解耦**：商品与轮播素材落 `public/{tenantId}/...` 公开前缀，会员头像沿用独立 `2MB` 图片魔数守卫，不强依赖 `ext-file`；
  - **明确不做 C 端 AI 导购客服**：既有 `ext-ai` 的会话、配额与知识库可见性交集强绑定内部员工 `sys_user`，不在小程序及商城范围内改造或接入。
- **精简商城核心交易不变量**：
  - **下单即原子预扣库存**：下单时通过数据库原子条件更新扣减 SKU 库存防超卖，买家取消或支付超时自动关单时原子回补库存；
  - **未支付超时自动关单**：业务不变量锁定下单后默认 `30 分钟`（可配置）未支付自动关单、原子回补库存并联动 `PayGatewayService#closeOrder`；经蓝图专项评估正式定案采用「**DB 定时扫表（`60s`）+ 读写侧实时惰性拦截 + 先查后关支付补单双保险**」，兼顾零延迟拦截体验、无外部队列运维复杂度与内存支付事件补偿；
  - **整单售后粒度**：支持待发货“仅退款”与已发货/已收货“退货退款”申请（后台审核通过后原路退款），明确不做拆单分批发货、多包裹物流与多次部分退叠加运费分摊；
  - **统一金额口径**：全程对齐 `contracts.md` 与 `PayUnifiedOrderCommand`，采用 `BigDecimal`（单位：元，保留 2 位小数，平铺输出禁科学计数法）。

### 2.7 低冲突端口、E2E 闭环与交付裁剪边界

- **端口分配**：依据 [`ADR-0009`](./0009-unified-low-conflict-port-scheme.md)，从 `28002 ~ 28099` 前端预留号段正式分配 **`28002`** 给 `ateng-solid-mp` 的 H5 开发/预览端口（Vite `/app` 代理转发至 `http://127.0.0.1:28100`，单体与 Cloud 网关对称无缝切换），其余未来前端端预留段收口为 `28003 ~ 28099`。
- **全栈 E2E 闭环**：纳入根仓 [`e2e/`](../../e2e/README.md)（[`ADR-0011`](./0011-workspace-dual-driven-e2e-testing.md)），由 Playwright 手机视口驱动 `ateng-solid-mp` H5 产物，打通“管理端上架商品 ➔ 小程序 H5 游客浏览 ➔ 登录加购下单 ➔ `ext-pay` `MOCK` 支付回调 ➔ 管理端发货/退款 ➔ 只读 DB/Redis 核验”，同步验证单体/Cloud 双态与 `ext=off` 纯内核零回归。
- **源码交付与工具纳管**：微信小程序通过微信官方工具链发版，**暂不向 [`deploy/compose/`](../../deploy/compose/compose.yaml)（[`ADR-0012`](./0012-container-delivery-and-dual-registry-release.md)）增发 H5 生产 Docker 镜像**（保留标准 `build:h5` 静态构建供按需挂载 Nginx）；后续建仓时同步纳入 `scripts/workspace.sh` 多仓矩阵与规约同步、`scripts/solid.sh` 可选目标 `mp`（不改变默认启动 `server + admin-web` 的低内存约定）以及 `scripts/customize/` 白标脱壳与 `ext-member` / `ext-mall` 裁剪清单。

---

## 3. 备选方案与权衡

| 备选方案 | 放弃原因 |
| :--- | :--- |
| **将小程序定位为 B 端企业移动工作台（复用 `sys_user`）** | 与既有蓝图 `sys_user` ≠ `member_user` 人员物理隔离及 `/app/**` 契约冲突，且无法端到端验证 C 端会员、微信登录与 `ext-pay` JSAPI 商业闭环 |
| **自建 `ateng-ui-mp` 小程序前端底座** | `ateng-ui` 全为 PC/DOM 组件无法复用；跨端小程序手势、安全区与组件库维护成本极高，复用成熟 `unibest + Wot UI v2` 生态投入产出比显著更优 |
| **后端直接引入 `WxJava` 或上层手写微信补丁** | 违背 `ADR-0004` 零补丁与零重依赖底座演进纪律；下沉轻量纯 `RestClient` 的 `ateng-boot-wechat-mp` 兼具通用性与纯净性 |
| **采用原生微信小程序或 Taro 4** | 原生小程序脱离 Vue 3/Vite 栈且无法编译 H5 支撑浏览器预览与 Playwright E2E；Taro 4 的 Vue 3 小程序组件生态成熟度弱于 UniApp |
| **合并 `ateng-solid-mp` 与 `ateng-solid-app` 为单仓** | 会强引入面临停维风险的老版 `APP-PLUS` 运行时与原生插件条件编译包袱，破坏多仓隔离与未来 `ateng-solid-app` 独立选型自由 |
| **另建独立后端仓库或 Cloud 态立即拆分第 4 壳 `cloud-app`** | 另建仓会割裂现有 18 项扩展与多租户基建；立即拆第 4 壳增加本地与容器进程负担及大量跨服 RPC，先归口三壳、守住模块隔离边界更稳健 |
| **将 `ext-member` 与 `ext-mall` 合并为单扩展或采用全局跨租户会员池** | 合为单扩展使非电商二开难以一键裁剪商城；全局会员池在 SaaS 多租户下会引发租户启停权限与隐私归属冲突 |
| **首期接入 `ext-ai` 做 C 端导购客服或增发 H5 生产 Docker 镜像** | 现有 `ext-ai` 强绑定 `sys_user` 身份与配额体系，强接 C 端成本与风险高；增发 H5 生产容器会为纯管理后台服务器部署增加多余组件 |

---

## 4. 对上下游与既有 ADR 的影响

- **[`ADR-0004`](./0004-foundation-driven-framework-coevolution.md)**：增补演进注记，明确 `ateng-solid-mp` 参照 `ADR-0010` 豁免前端 `ateng-ui` 与 `yalc` 门禁，同时后端微信小程序协议继续严守 `ateng-boot` 通用下沉原则。
- **[`ADR-0009`](./0009-unified-low-conflict-port-scheme.md)**：正式从前端预留号段中划出 **`28002`** 分配给 `ateng-solid-mp`（H5 开发/预览），剩余未来前端端预留段收口为 `28003 ~ 28099`。
- **[`CONTEXT-MAP.md`](../../CONTEXT-MAP.md)**：更新 `ateng-solid-mp` 架构定位、`/app/**` 与 `satoken-app` 终端契约归属及前端底座豁免界限。
- **后续实施门禁**：配套架构总蓝图 [`phase3-mobile-mini-program-blueprint.md`](../specs/phase3-mobile-mini-program-blueprint.md) 已完成审定定稿，上游底座 3 项通用增强（`B90` [`atengk/ateng-boot#1285`](https://github.com/atengk/ateng-boot/issues/1285)、`B91` [`atengk/ateng-boot#1286`](https://github.com/atengk/ateng-boot/issues/1286)、`C26` [`atengk/ateng-cloud#227`](https://github.com/atengk/ateng-cloud/issues/227)）已建单登记至 [`foundation-enhancements-checklist.md`](../specs/foundation-enhancements-checklist.md)；下游按 `Spec 11A`（会员）➔ `Spec 11B`（商城）➔ `Spec 11C`（建仓 `atengk/ateng-solid-mp`）➔ `Spec 11D`（E2E 与脱壳）顺序推进。
