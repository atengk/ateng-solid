# 第五阶段详细实施规格 — Spec 13B：新建双官方扩展 (`ext-desktop`、`ext-workspace`)、Cloud 三壳防线与双轨管理端同步

> **文档状态**：`已完成工程交付与全仓 1:1 文档收口`（追踪规格单：[`atengk/ateng-solid#412`](https://github.com/atengk/ateng-solid/issues/412)，子工单 `#413 ~ #420` 已全部在 `dev` 闭环落地；依据 [`AGENTS.md`](../../AGENTS.md) 重型任务门禁；前置 [`Spec 13A`](./phase5-spec13a-kernel-and-extensions-sync.md) 全部内核多设备接缝、脱敏同事卡契约、全局检索 SPI 与 6 扩展联动均已在 `dev` 闭环落地，上游底座 `B97` / `B98` / `C27` 本地 `-SNAPSHOT` 已验真就绪）。
>
> **上游蓝图、ADR 与领域真源**：
> - [第五阶段跨平台桌面端架构总蓝图](./phase5-desktop-blueprint.md)
> - [`ADR-0015`（跨平台桌面工作台架构、Tauri v2 + React 19 选型与多模块协同决策）](../adr/0015-cross-platform-desktop-and-companion-architecture.md)
> - [`后端 ADR-0030`（`ext-desktop` 签名更新协议、防伪远程擦除与单模块隔离决策）](../../ateng-solid-server/docs/adr/0030-ext-desktop-update-and-remote-wipe-architecture.md)
> - [`后端 ADR-0031`（`ext-workspace` 非套餐门控、单调个人同步游标与非对称冲突仲裁决策）](../../ateng-solid-server/docs/adr/0031-ext-workspace-local-first-sync-and-search-architecture.md)
> - [跨端通信协议与数据契约规范](../agents/contracts.md) · [第五阶段桌面高保真交互原型](../prototypes/phase5-desktop/README.md) · [后端核心与多模块接缝一手源码调研](./_research/phase5-desktop-backend-and-foundation-seams.md)

---

## 1. 问题陈述 (Problem Statement)

在 `Spec 13A` 补齐共享内核多设备安全接缝、脱敏同事卡契约、`SolidGlobalSearchProvider` SPI 及 6 项既有企业扩展增量联动之后，第五阶段官方跨平台桌面工作台（`ateng-solid-desktop`）在正式建仓与全量装配前仍缺少两项桌面原生核心后端业务域及配套双轨管理端治理面：

1. **缺少桌面应用签名热更新清单与企业终端信任/远程擦除闭环（`ext-desktop`）**：
   - Tauri v2 原生自动更新器需要严格兼容 HTTP `204` / 裸 JSON 的多平台签名更新清单，以及面向冷启动与运行期的强制最低版本策略裁决；
   - 企业桌面客户端持有本地离线数据库（`rusqlite`），当终端遗失、管理员吊销信任或员工离职时，不仅需要立刻强退其 Sa-Token 桌面长会话，还必须在令牌已失效（`401`）的匿名状态下经防伪验签可靠下发 `129010` 远程擦除指令并回收审计回执，同时支持同机多账号消歧与离职/停租户后的擦除穿透。
2. **缺少 Local-First 个人效率工作空间双向增量同步、通讯录透出与全局聚合检索聚合入口（`ext-workspace`）**：
   - 桌面端需要针对 Markdown 便签、待办看板与常用文本片段提供离线优先、幂等新建、单调无间隙游标拉取（含删除墓碑）以及非对称冲突仲裁（长文本便签严禁静默覆写、轻量条目时间戳 LWW 且墓碑优先）的统一同步后端；
   - `Spec 13A` 已在 `system-api` 与 4 项扩展落地同事卡与 4 路全局搜索提供者，尚缺面向全员的只读通讯录端点与基于虚拟线程并发、单源超时降级的聚合检索入口（含同事与个人工作空间提供者）；
   - 同时须校准蓝图初稿中 `ext-workspace` 零后台菜单与 `isTenantPackageGated` 的实证冲突，确保非平台业务租户员工可开箱使用。
3. **Cloud 网关三源路由、双轨管理端治理面、ArchUnit 守卫与脱壳清册待同步纳管**：
   - 新增匿名公开前缀 `/public/ext/desktop/**` 与管理前缀 `/admin/ext/{desktop,workspace}/**` 须全量同步至 Cloud 网关三处路由真源、`anonymous-only-paths`、限流、操作日志敏感参数脱敏与 `prod` Fail-Fast 守卫；
   - 自研管理端与 VBen 生态端须 1:1 落地 `ext-desktop` 的「版本发布」与「终端治理」双管理页，并同步登记至根仓声明式裁剪清册防脱壳回归。

---

## 2. 整体方案 (Solution)

坚守 Cloud 精简三壳（`gateway` / `auth` / `system`）、含库扩展单模块直挂 `cloud-system`、零跨扩展编译耦合、双库 Flyway 对称迁移（MySQL 8.x + PostgreSQL）及双轨前端零共享源码红线，一次性交付四个协同工作面：

1. **新建官方扩展 `ateng-solid-ext-desktop`（Flyway `280` · 菜单 `68000~68204` · 错误码 `129001~129013`）**：
   - 单模块双态同源（`bootstrap` + `cloud-system`），`isTenantPackageGated = false`；
   - 双表模型：`ext_desktop_release`（平台无租户表、`TenantIgnoreTableProvider`、按 `(channel, target, arch, version)` 单行一产物、SemVer 2.0 校验、外部 HTTPS 下载地址与 Ed25519 签名、已发布禁删）+ `ext_desktop_device`（`tenant_id BIGINT`、按 `(tenant_id, user_id, device_id)` 唯一隔离、4 态机 `ACTIVE`/`REVOKED`/`WIPE_PENDING`/`WIPED`、首次认证心跳一次性签发 `deviceRecordId` + 32 字节 `deviceSecret` 密文落库）；
   - 双公开更新协议端点（Tauri 原生 `204`/裸 JSON 清单 + `/policy` 三态强制更新策略）+ 认证心跳即时拦截强退（含 `Spec 13A` 末会话护栏）+ 匿名防伪 `wipe-check`/`wipe-ack`（动作前缀 HMAC-SHA256 + `±300s` + 一次性 `nonce` 防重放 + 离职/停租户穿透擦除）+ 员工自助设备清单与遗失自擦 + 管理员恢复信任强制密钥轮换 + `UserDeletedEvent` 离职自动转 `WIPE_PENDING`。
2. **新建官方扩展 `ateng-solid-ext-workspace`（Flyway `290` · 零菜单预留 `69000~69999` · 错误码 `130001~130008`）**：
   - 单模块双态同源（`bootstrap` + `cloud-system`），校准确立 `isTenantPackageGated = false` 与零后台 CRUD 页；全部接口仅 `@SaCheckLogin` 并强锁定 `ownerTenantId` 与本人 `userId`（免疫超管观察态）；
   - 3+1 表模型：3 张继承 `BaseFullEntity` 的个人业务表（`ext_ws_note`、`ext_ws_todo`、`ext_ws_snippet`，均带 `client_uid` 幂等唯一键与 `sync_seq`）+ 第 4 张无软删个人单调游标表 `ext_ws_sync_cursor`；
   - 纯同步协议 `POST /admin/ext/workspace/sync/{pull,push}`：自定义 SQL 显式拉取含墓碑增量变更；条目级部分成功推送，便签严格乐观锁 `baseVersion`（含墓碑冲突）返远端由客户端建冲突副本，待办/片段采用 `clientUpdatedAt` LWW 且墓碑优先；内置单用户活跃条数配额与 `UserDeletedEvent` 物理清理；
   - 透出脱敏同事通讯录 `/admin/ext/workspace/directory/**`；在 `common` `SolidGlobalSearchCategories` 增补 `COLLEAGUE` 常量并在本扩展注册 `COLLEAGUE`（`order = 5`）与 `WORKSPACE`（`order = 50`）提供者，落地 Java 21 虚拟线程 6 源并发聚合检索 `GET /admin/ext/workspace/search`（单源 `1500ms` 硬超时降级）。
3. **Cloud 网关三源防线、操作日志脱敏、`prod` 守卫、ArchUnit 与裁剪清册同步**：
   - 在 `cloud-gateway/application.yml`、`deploy/nacos/ateng-solid-cloud-gateway.yaml`、`deploy/nacos/gateway-routes.json` 与 `deploy/compose/` 同步落地 `EXT:DESKTOP_CFG`（含 `/public/ext/desktop/**` `anonymous-only-paths` + 加解密/验签排除 + IP 限流）与 `EXT:WORKSPACE_CFG`；
   - 三壳 `operate-log.default-exclude-params` 追加 `deviceSecret`、`signature`；`ext-desktop` 新增 `prod` 启动 Fail-Fast 守卫；`ArchitectureGuardTest` 增补规则 41 ~ 43；`ResultCodeSegmentTest` 与根仓 `scripts/customize/extensions-manifest.mjs` 同步纳管 `desktop` 与 `workspace`。
4. **双轨管理端 1:1 治理面交付（仅 `ext-desktop`，`ext-workspace` 零后台页）**：
   - 在 `ateng-solid-admin-web` 与 `ateng-solid-admin-web-vben` 1:1 新增 `ext-desktop` 模块，交付「版本发布」（`platform_only = 1`）与「终端治理」（`platform_only = 0`）两页，双端零共享前端源码。

---

## 3. 用户故事 (User Stories)

### 3.1 平台与租户管理员（双轨管理端治理者）
1. 作为平台默认租户管理员，我希望在「桌面工作台 ➔ 版本发布」页面按通道（`stable` / `beta`）、目标系统（`windows` / `darwin` / `linux`）与架构（`x86_64` / `aarch64`）独立管理单平台产物记录，以便在单一操作系统需要紧急热修或某架构构建暂未就绪时独立控制发布状态。
2. 作为平台默认租户管理员，我希望新建或编辑桌面版本时系统严格校验 SemVer 2.0 格式、最低兼容版本不大于当前版本、Ed25519 签名格式与安全 HTTPS 下载地址（同时兼容企业内网私有下载地址），并阻止删除已发布状态的版本（须先下线），以便杜绝错误元数据推给全员客户端。
3. 作为非平台业务租户管理员，我希望侧边栏与权限树自动受 `platform_only = 1` 隔离而不展示「版本发布」页面，且即使直调版本管理接口也会被后端拦截返回 `129013`，以便严守平台统一发版边界。
4. 作为业务租户或平台管理员，我希望在「桌面工作台 ➔ 终端治理」页面按信任状态、操作系统与账号/设备名/设备指纹筛选查看本租户所有已登记桌面终端，以便掌控员工桌面终端资产与客户端版本分布。
5. 作为租户管理员，我希望在发现异常桌面终端但暂不需销毁数据时执行「仅吊销（`REVOKED`）」，系统立刻强退该终端会话并在该终端再次尝试接入时拦截返回 `129009` 而保留本地库，以便核实无误后可平滑恢复信任。
6. 作为租户管理员，我希望在终端遗失或发生安全事件时通过高危二次确认弹窗执行「吊销并远程擦除（`WIPE_PENDING`）」并填写审计原因，系统立刻强退该终端会话且阻止误擦我当前正在操作的管理设备，以便可靠隔离泄露风险并留痕审计。
7. 作为租户管理员，我希望在终端详情抽屉清晰看到吊销人、原因、擦除发起时间以及客户端销毁本地隔离库后回传的 `wipedAt` 审计回执时间，以便闭环核验企业终端数据已彻底清除。
8. 作为租户管理员，我希望在核实终端安全后对 `REVOKED` 或 `WIPED` 终端执行「恢复信任」，系统将其置回 `ACTIVE` 并清空旧设备密钥强制下次心跳换领全新密钥，以便阻断历史泄露凭据复活。
9. 作为租户管理员，我希望当某员工账号被删除（离职）时，系统自动将其名下所有 `ACTIVE` 与 `REVOKED` 桌面终端切换为 `WIPE_PENDING` 并强退会话，同时自动物理清理其在效率工作空间中的个人便签、待办、文本片段与游标数据，以便自动化守住离职安全边界。

### 3.2 企业内部员工（桌面端消费者）
10. 作为桌面端使用者，我希望 Tauri 原生更新器请求公开更新端点时按 SemVer 2.0 语义比较版本（不会误判 `1.10.0 < 1.2.0`），无更新直接收到轻量 HTTP `204`，有更新直接收到符合 Tauri 规范的裸 JSON 清单与 Ed25519 签名，以便静默安全热更新。
11. 作为桌面端使用者，我希望无论在冷启动登录前（经公开 `/policy` 端点）还是已登录运行期（经认证心跳回包），一旦客户端版本低于平台设定的最低兼容版本，都能收到明确的强制更新策略提示，以便及时升级避免协议不兼容。
12. 作为桌面端使用者，我希望客户端首次通过认证心跳登记终端时自动获取专属的 `deviceRecordId` 与一次性 `deviceSecret` 存入本机 OS Keychain（后续心跳不再重复下发密文或明文），且不会因为共享工位机切换同事账号而串用他人的设备身份与擦除记录。
13. 作为桌面端使用者，我希望客户端在休眠恢复发现令牌已失效（`401`）后，能凭 Keychain 中的防伪凭据经带动作前缀的 HMAC-SHA256 签名调用匿名 `wipe-check` 核验——若确需擦除则收到专属错码 `129010`，本地彻底销毁离线隔离库与 Keychain 凭据后调用 `wipe-ack` 上报回执退回登录页。
14. 作为已离职或所属租户已停用的前员工终端，当该设备再次联网唤醒时，匿名 `wipe-check` 与 `wipe-ack` 仍应凭有效防伪签名穿透下发 `129010` 并接受擦除回执，以便企业离线数据不会因账号停用而永久滞留旧电脑。
15. 作为同时在浏览器与桌面端办公的员工，当我的一台桌面终端被吊销强退而浏览器端仍有活跃会话时，系统应遵循末会话护栏不误杀浏览器活跃的外部 SSO 令牌家族；仅当全部管理端会话清空时才级联触发登出后置钩子。
16. 作为遗失办公电脑的内部员工，我希望在另一台设备的桌面设置页查看本人名下全部历史登记桌面终端（含当前离线设备），并一键对遗失设备发起自助远程擦除（系统同时拦截防止误擦当前正在操作的本机设备），以便第一时间自主止损。
17. 作为普通业务租户的内部员工，我希望只要运维开启了 `ext-workspace` 开关，无需额外配置后台菜单或管理权限即可开箱使用个人效率工作空间、同事通讯录与全局聚合检索，且平台超管在跨租户观察态下也不会将外部租户内容混入其个人桌面工作空间。
18. 作为在离线环境新建便签、待办与文本片段的员工，我希望客户端携带 `clientUid` 在弱网重试推送时由服务端幂等归并而绝不产生重复记录，并返回服务端统一分配的 64 位雪花主键与单调 `syncSeq`。
19. 作为在多台办公电脑之间漫游的员工，我希望通过统一单调无间隙的个人游标 `sync/pull` 分页追平全部便签、待办与片段增量，并可靠收到其他设备的删除墓碑以同步清理本地记录，绝不因时钟偏移漏拉变更。
20. 作为在两台离线电脑同时修改同一篇长 Markdown 便签（或一端删除、另一端继续编辑）的员工，我希望服务端严格校验乐观锁 `baseVersion`，检测到冲突或远端已删墓碑时仅拒绝该条并返回远端最新快照（不回滚同批其他合法条目），以便客户端零丢字自动为我另存「冲突副本」。
21. 作为高频更新待办看板状态与常用文本片段的员工，我希望此类轻量条目按客户端修改时间戳执行 LWW 自动收敛，且一旦被某端删除则墓碑优先于旧设备延迟同步的过期编辑，以便既免于频繁冲突打扰又不会出现已删待办僵尸复活。
22. 作为普通员工，我希望在桌面端按部门子树、姓名、账号或完整手机号/邮箱精确匹配浏览同归属租户在职未删同事卡片，且页面仅返回服务层强制脱敏后的联系方式，以便高效找人协同并严防通讯录隐私泄漏。
23. 作为桌面命令面板（`Spotlight`）使用者，我希望一次输入关键词即可由服务端经虚拟线程限时并发聚合检索同事、通知、审批、文件、文档与个人工作空间共 6 类结果，支持按分类过滤与单类条数夹逼，且单个慢模块触发 `1500ms` 超时降级时仍能毫秒级呈现其余分组并告知降级类别。

### 3.3 安全运维、架构师与前端维护者
24. 作为安全运维人员，我希望匿名 `/public/ext/desktop/**` 端点在 Cloud 网关严格归入 `anonymous-only-paths`、排除加解密与验签、挂载 IP 限流；匿名防伪接口同时校验 `±300s` 时间窗、一次性 `nonce` 防重放与防枚举统一报错 `129012`；三壳操作日志脱敏清单自动剔除 `deviceSecret` 与 `signature`；生产环境启动期自动阻断明文 HTTP 下载开关并强校验加密密钥与 Redis 就绪。
25. 作为架构师与脚手架二开使用者，我希望 `ext-desktop` 与 `ext-workspace` 严格遵守跨扩展零编译耦合、非 Web 核心包零 Servlet、双库 Flyway 对称迁移、错误码段受守卫校验，且已登记至声明式扩展裁剪清册可按需无残留裁剪。
26. 作为前端维护者，我希望自研管理端与 VBen 生态端在 `ext-desktop` 的「版本发布」与「终端治理」两页保持 1:1 契约、权限门控、状态标签与交互体验对称，且两套前端之间零共享源码。

---

## 4. 实施决策 (Implementation Decisions)

### 4.1 共享公共层最小增量（`ateng-solid-common`）
1. 在 `io.github.atengk.solid.common.spi.search.SolidGlobalSearchCategories` 中增补常量 `public static final String COLLEAGUE = "COLLEAGUE";`（仍不实现 `IBaseEnum`，不污染 `/admin/system/enums`），供 `ext-workspace` 注册同事通讯录搜索提供者。
2. 同步刷新 `ateng-solid-common/CONTEXT.md` 的「全局聚合检索口」词条表述；其余内核模块（`auth`、`system-api`、`system`、`security`）零代码改动。

### 4.2 新建扩展 ①：`ateng-solid-ext-desktop`

#### 4.2.1 模块装配、配置属性与配额基线
- **Maven 模块**：`ateng-solid-ext-desktop`（单模块同源装配，挂入 `ateng-solid-bootstrap` 与 `ateng-solid-cloud-system`，仅依赖 `ateng-solid-common`、`ateng-solid-system-api` 与底座组件）。
- **单开关零装配**：`@ConditionalOnProperty(prefix = "ateng.solid.ext.desktop", name = "enabled", havingValue = "true")`（默认 `false`）。
- **扩展描述符**：`extensionId = "desktop"`、`exposeBeforeLogin = false`、`isMonolithOnlyForFrontend = false`、`isTenantPackageGated = false`。
- **Flyway 顺位**：`ExtensionFlywayConventions.DEFAULT_MODULE_ORDER + 180`（即 **`280`**），独立历史表 `flyway_schema_history_ext_desktop`，双库对称路径 `db/migration/ext_desktop/{mysql,postgresql}/V1.0.0__ext_desktop_init.sql`。
- **多租户忽略表**：注册 `TenantIgnoreTableProvider` 仅忽略 `ext_desktop_release`（平台全局无租户表）；`ext_desktop_device` 受行级 `tenant_id BIGINT` 隔离。
- **配置属性（`SolidExtDesktopProperties`，前缀 `ateng.solid.ext.desktop`）**：
  - `boolean enabled = false`
  - `boolean allowHttpDownloadUrl = false`（仅非 `prod` 可按需放开）
  - `Duration proofMaxSkew = Duration.ofSeconds(300)`（防伪签名时间窗）
  - `Duration proofNonceTtl = Duration.ofMinutes(10)`（一次性 `nonce` 防重放 TTL）
  - `int publicRateLimitPerMinute = 120`（应用层辅助限流基线，叠加网关 IP 限流）
- **`prod` 启动 Fail-Fast 守卫（`ExtDesktopProdFailFastGuard`）**：启用且激活 `prod` Profile 时，强校：① `allowHttpDownloadUrl == false`；② 字段加密器（`StrictEncrypt` 密钥）可用；③ `StringRedisTemplate` 可用（保障集群态防重放 `nonce` 共享）。

#### 4.2.2 双库物理表与确定性菜单种子（`V1.0.0__ext_desktop_init.sql`）
1. **`ext_desktop_release`（平台全局版本发布表，继承 `BaseLogicEntity`，无 `tenant_id`）**：
   - 列：`id BIGINT PK`、`channel VARCHAR(16) NOT NULL`（`stable` / `beta`）、`target VARCHAR(16) NOT NULL`（`windows` / `darwin` / `linux`）、`arch VARCHAR(16) NOT NULL`（`x86_64` / `aarch64`）、`version VARCHAR(32) NOT NULL`（SemVer 2.0）、`min_supported_version VARCHAR(32) NULL`、`download_url VARCHAR(1024) NOT NULL`、`signature TEXT NOT NULL`（Tauri Ed25519 minisign Base64，限 `<= 2048` 字符）、`release_notes TEXT NULL`、`status TINYINT/SMALLINT NOT NULL DEFAULT 1`（`0=PUBLISHED` / `1=DRAFT_OR_OFFLINE`）、`publish_time DATETIME/TIMESTAMP NULL`、`remark VARCHAR(255) NULL`、标准审计列与 `deleted BIGINT NOT NULL DEFAULT 0`；
   - 索引：`uk_ext_dt_rel_tuple_deleted (channel, target, arch, version, deleted)`、`idx_ext_dt_rel_lookup (channel, target, arch, status, publish_time)`。
2. **`ext_desktop_device`（租户隔离桌面终端信任台账，无软删审计表，继承 `BaseEntity implements TenantAware<Long>`）**：
   - 列：`id BIGINT PK`（即对客户端颁发的 `deviceRecordId`）、`tenant_id BIGINT NOT NULL DEFAULT 0`、`user_id BIGINT NOT NULL`、`username VARCHAR(64) NOT NULL`（冗余快照便于检索与离职后回显）、`device_id VARCHAR(64) NOT NULL`、`device_name VARCHAR(128) NULL`、`os_type VARCHAR(16) NOT NULL`（`WINDOWS` / `MACOS` / `LINUX`）、`os_version VARCHAR(64) NULL`、`arch VARCHAR(16) NULL`（`x86_64` / `aarch64`）、`app_version VARCHAR(32) NOT NULL`、`channel VARCHAR(16) NOT NULL DEFAULT 'stable'`、`device_secret_enc VARCHAR(512) NULL`（`@FieldEncrypt(failOnDecryptError = true)` + `StrictEncryptTypeHandler`，恢复信任置空待重签）、`trust_status VARCHAR(16) NOT NULL DEFAULT 'ACTIVE'`（`ACTIVE` / `REVOKED` / `WIPE_PENDING` / `WIPED`）、`last_ip VARCHAR(64) NULL`、`last_heartbeat_time DATETIME/TIMESTAMP NOT NULL`、`revoke_reason VARCHAR(255) NULL`、`revoked_by VARCHAR(64) NULL`、`revoked_time DATETIME/TIMESTAMP NULL`、`wipe_requested_by VARCHAR(64) NULL`、`wipe_requested_time DATETIME/TIMESTAMP NULL`、`wiped_at DATETIME/TIMESTAMP NULL`、标准审计列；
   - 索引：`uk_ext_dt_dev_owner_device (tenant_id, user_id, device_id)`、`idx_ext_dt_dev_tenant_status (tenant_id, trust_status, last_heartbeat_time)`、`idx_ext_dt_dev_tenant_user (tenant_id, user_id, trust_status)`。
3. **确定性 `sys_menu` 种子（`68000 ~ 68204`，幂等写入）**：
   - `68000`：`parent_id = 0`、`menu_type = 'M'`、`title = '桌面工作台'`、`name = 'ExtDesktop'`、`path = '/ext/desktop'`、`redirect = '/ext/desktop/devices'`、`icon = 'Monitor'`、`sort = 80`、`platform_only = 0`；
   - `68100`：`parent_id = 68000`、`menu_type = 'C'`、`title = '版本发布'`、`name = 'ExtDesktopReleases'`、`path = '/ext/desktop/releases'`、`component = 'ext/desktop/releases/index'`、`perms = 'ext:desktop:release:list'`、`icon = 'Upload'`、`sort = 1`、`platform_only = 1`；
     - `68101 ~ 68105`（`F`，均 `platform_only = 1`）：`ext:desktop:release:{list,create,update,publish,delete}`；
   - `68200`：`parent_id = 68000`、`menu_type = 'C'`、`title = '终端治理'`、`name = 'ExtDesktopDevices'`、`path = '/ext/desktop/devices'`、`component = 'ext/desktop/devices/index'`、`perms = 'ext:desktop:device:list'`、`icon = 'Laptop'`、`sort = 2`、`platform_only = 0`；
     - `68201 ~ 68204`（`F`，均 `platform_only = 0`）：`ext:desktop:device:{list,revoke,wipe,trust}`。

#### 4.2.3 接口契约与核心业务不变量
1. **公开更新清单与策略端点（`@Anonymous` + `@RateLimiter(LimitType.IP)`，路由前缀 `/public/ext/desktop/updates`）**：
   - `GET /public/ext/desktop/updates/{channel}/{target}/{arch}/{currentVersion}`：
     - 校验 `channel`/`target`/`arch` 白名单与 `currentVersion` SemVer 2.0 格式（非法返回 `400`）；
     - 查询该 `(channel, target, arch)` 全部已发布（`status = 0`）记录并按 SemVer 2.0 语义比较器选出最大版本（严禁按字符串字典序排序防 `1.10.0 < 1.2.0` 缺陷）；
     - 无已发布记录或 `latest <= currentVersion` 返回裸 HTTP **`204 No Content`**；
     - 存在更新版本返回裸 HTTP `200` + Tauri v2 Updater 原始 JSON：`{ "version": "...", "notes": "...", "pub_date": "2026-12-30T12:00:00Z", "url": "...", "signature": "..." }`（直接返回 `ResponseEntity<?>`，不包裹 `Result<T>`）。
   - `GET /public/ext/desktop/updates/{channel}/{target}/{arch}/{currentVersion}/policy`：
     - 返回标准 `Result<DesktopUpdatePolicyVO>`：`{ updateType: "UP_TO_DATE" | "OPTIONAL" | "FORCE", latestVersion, minSupportedVersion, releaseNotes, downloadUrl, publishTime }`；
     - 裁决规则：若最新已发布记录存在非空 `minSupportedVersion` 且 `currentVersion < minSupportedVersion`，判 `FORCE`；否则若 `currentVersion < latestVersion`，判 `OPTIONAL`；否则 `UP_TO_DATE`。
2. **匿名防伪远程擦除端点（`@Anonymous` + `@RateLimiter(LimitType.IP)`，路由前缀 `/public/ext/desktop/devices`）**：
   - `POST /public/ext/desktop/devices/wipe-check` 与 `POST /public/ext/desktop/devices/wipe-ack`：
     - 入参：`{ deviceRecordId: Long/string, deviceId: String, timestamp: Long (epochSeconds), nonce: String (16..64 chars), signature: String (Base64) }`；
     - 在 `TenantContextHolder.runWithoutTenant` 下按主键 `deviceRecordId` 查记录，**刻意不因用户软删或租户停用而拦截**；
     - 校验记录存在、`record.deviceId.equals(req.deviceId)`、`record.deviceSecretEnc` 非空、`|now - timestamp| <= proofMaxSkew`、`nonce` 一次性原子抢占成功，以及使用解码后 `deviceSecret` 对动作前缀原文（`WIPE_CHECK\n{deviceRecordId}\n{deviceId}\n{timestamp}\n{nonce}` 或 `WIPE_ACK\n...`）计算 HMAC-SHA256 并以 `MessageDigest.isEqual` 恒定时间比对；任一环节失败统一抛 **`129012 DESKTOP_DEVICE_PROOF_INVALID`**（防枚举）；
     - `wipe-check`：验签通过后，若状态为 `WIPE_PENDING` 立即抛出 **`129010 DESKTOP_DEVICE_WIPE_REQUIRED`**；其余状态返回 `Result.success(DesktopWipeCheckVO { deviceRecordId, trustStatus, wipeRequired: false, revokeReason })`；
     - `wipe-ack`：验签通过后，若处于 `WIPE_PENDING` 则原子更新为 `WIPED` 并写入 `wiped_at = now`（若已处于 `WIPED` 则幂等返回成功；处于 `ACTIVE`/`REVOKED` 返回 `129008`），返回 `Result.success(DesktopWipeAckVO { deviceRecordId, trustStatus: "WIPED", wipedAt })`。
3. **客户端认证心跳与员工个人设备自服务（`@SaCheckLogin`，强锁 `ownerTenantId` 与本人 `userId`，无视超管观察态）**：
   - `POST /admin/ext/desktop/devices/heartbeat`（不标 `@OperateLog` 防高频心跳撑爆操作日志）：
     - 强制要求请求头 `X-Client-Device == DESKTOP` 且 `X-Device-Id` 符合 `^[a-zA-Z0-9._:-]{8,64}$`（缺失或非法抛 `129007`）；
     - 按 `(ownerTenantId, userId, deviceId)` 查询：
       - 不存在：建档 `ACTIVE`，生成 32 字节 Base64URL `deviceSecret` 密文落库，本次返回 `deviceSecret`（明文一次性）与 `deviceRecordId`；
       - `ACTIVE`：刷新设备元数据、IP 与 `last_heartbeat_time`；若 `device_secret_enc` 为空（管理员刚恢复信任触发轮换），重新生成并本次一次性返回新 `deviceSecret`，否则 `deviceSecret` 返 `null`；
       - `REVOKED`：立即执行 `kickoutDeviceSessionWithLastSessionGuard(ownerTenantId, userId, deviceId)`，抛 **`129009 DESKTOP_DEVICE_REVOKED`**；
       - `WIPE_PENDING`：立即执行强退与末会话护栏，抛 **`129010 DESKTOP_DEVICE_WIPE_REQUIRED`**；
       - `WIPED`：立即执行强退与末会话护栏，抛 **`129011 DESKTOP_DEVICE_ALREADY_WIPED`**；
     - 正常 `ACTIVE` 心跳响应附带该 `(channel, target, arch, appVersion)` 的轻量更新策略摘要（`updateType`、`latestVersion`、`minSupportedVersion`、`forceUpdate`）。
   - `GET /admin/ext/desktop/devices/my`：返回本人归属租户下全部已登记桌面终端列表（按 `last_heartbeat_time DESC` 排序，标注 `currentDevice` 布尔态，严禁返回 `deviceSecretEnc`）。
   - `POST /admin/ext/desktop/devices/my/{id}/wipe`（`@OperateLog(UPDATE)`）：校验目标记录归属 `(ownerTenantId, userId)`；校验目标 `deviceId` 不等于当前请求头 `X-Device-Id`（防自擦当前设备，违者抛 `129008`）；目标已 `WIPED` 抛 `129008`；状态推进为 `WIPE_PENDING`（写入 `wipe_requested_by` / `wipe_requested_time`）并立即强退该终端会话（叠加末会话护栏）。
4. **管理端版本发布治理端点（`/admin/ext/desktop/releases/**`，平台守卫 `ownerTenantId == 0L` 非平台抛 `129013`）**：
   - `GET /page`（`ext:desktop:release:list`）、`GET /{id}`（`ext:desktop:release:list`）、`POST`（`ext:desktop:release:create` + `@OperateLog(INSERT)`）、`PUT /{id}`（`ext:desktop:release:update` + `@OperateLog(UPDATE)`）、`PUT /{id}/status`（`ext:desktop:release:publish` + `@OperateLog(UPDATE)`）、`DELETE /{id}`（`ext:desktop:release:delete` + `@OperateLog(DELETE)`，已发布态抛 `129004`）。
5. **管理端终端治理端点（`/admin/ext/desktop/devices/**`，按当前生效工作租户隔离）**：
   - `GET /page`（`ext:desktop:device:list`）、`GET /{id}`（`ext:desktop:device:list`）；
   - `POST /{id}/revoke`（`ext:desktop:device:revoke` + `@OperateLog(UPDATE)`）：从 `ACTIVE` 转为 `REVOKED`（允许填可选 `reason <= 255`），立即强退该终端会话 + 末会话护栏；
   - `POST /{id}/wipe`（`ext:desktop:device:wipe` + `@OperateLog(UPDATE)`）：从 `ACTIVE` 或 `REVOKED` 转为 `WIPE_PENDING`（填可选 `reason`、记录操作人与时间），立即强退该终端会话 + 末会话护栏（禁止对管理员自身当前请求设备触发，违者抛 `129008`）；
   - `PUT /{id}/trust`（`ext:desktop:device:trust` + `@OperateLog(UPDATE)`）：仅允许从 `REVOKED` 或 `WIPED` 恢复为 `ACTIVE`，**清空 `device_secret_enc`（强制下次心跳轮换密钥）**、清空旧吊销/擦除标记。
6. **离职事件监听（`DesktopDeviceUserDeletedListener`）**：
   - 监听 `UserDeletedEvent`，在独立租户上下文下将该用户在 `(event.tenantId, event.userId)` 下的全部 `ACTIVE` / `REVOKED` 终端批量推进为 `WIPE_PENDING`（`revoke_reason = "账号已删除，自动触发远程擦除"`）并调用 `LoginHelper.kickoutByDeviceIdByLoginType` 强退。

#### 4.2.4 业务错误码明细（`ExtDesktopResultCode`，段 `129000 ~ 129999`）
- `129001 DESKTOP_RELEASE_NOT_FOUND`（404）
- `129002 DESKTOP_RELEASE_INVALID`（400，含非法通道/目标/架构/SemVer/签名/最低版本大于当前版本）
- `129003 DESKTOP_RELEASE_DUPLICATE`（409，同通道平台架构版本已存在）
- `129004 DESKTOP_RELEASE_PUBLISHED_CANNOT_DELETE`（400，已发布版本须先下线）
- `129005 DESKTOP_RELEASE_DOWNLOAD_URL_INSECURE`（400，非安全下载地址协议）
- `129006 DESKTOP_DEVICE_NOT_FOUND`（404）
- `129007 DESKTOP_DEVICE_REQUEST_INVALID`（400，缺少 `X-Client-Device=DESKTOP` / 合规 `X-Device-Id` 或入参非法）
- `129008 DESKTOP_DEVICE_STATE_INVALID`（400，非法状态流转或禁止自擦当前设备）
- `129009 DESKTOP_DEVICE_REVOKED`（403，终端已被吊销禁止接入）
- `129010 DESKTOP_DEVICE_WIPE_REQUIRED`（403，**锁定错码**：终端触发远程擦除，客户端须销毁本地隔离库并回执 `wipe-ack`）
- `129011 DESKTOP_DEVICE_ALREADY_WIPED`（403，终端已擦除，须管理员恢复信任或重新初始化设备标识）
- `129012 DESKTOP_DEVICE_PROOF_INVALID`（401，终端防伪签名无效、过期或重放）
- `129013 DESKTOP_RELEASE_PLATFORM_ONLY`（403，仅平台默认租户管理员可管理版本发布）

---

### 4.3 新建扩展 ②：`ateng-solid-ext-workspace`

#### 4.3.1 模块装配、配置属性与配额基线
- **Maven 模块**：`ateng-solid-ext-workspace`（单模块同源装配，挂入 `ateng-solid-bootstrap` 与 `ateng-solid-cloud-system`，仅依赖 `ateng-solid-common`、`ateng-solid-system-api` 与底座组件）。
- **单开关零装配**：`@ConditionalOnProperty(prefix = "ateng.solid.ext.workspace", name = "enabled", havingValue = "true")`（默认 `false`）。
- **扩展描述符**：`extensionId = "workspace"`、`exposeBeforeLogin = false`、`isMonolithOnlyForFrontend = false`、`isTenantPackageGated = false`（零 `sys_menu` 种子，预留 `69000 ~ 69999` 号段空白，零双轨后台管理页）。
- **Flyway 顺位**：`ExtensionFlywayConventions.DEFAULT_MODULE_ORDER + 190`（即 **`290`**），独立历史表 `flyway_schema_history_ext_workspace`，双库对称路径 `db/migration/ext_workspace/{mysql,postgresql}/V1.0.0__ext_workspace_init.sql`。
- **配置属性（`SolidExtWorkspaceProperties`，前缀 `ateng.solid.ext.workspace`）**：
  - `boolean enabled = false`
  - `int maxNotesPerUser = 500`、`int maxTodosPerUser = 1000`、`int maxSnippetsPerUser = 500`
  - `int maxNoteContentLength = 100_000`、`int maxSnippetContentLength = 20_000`
  - `int maxPushBatchSize = 100`、`int defaultPullLimit = 100`、`int maxPullLimit = 200`
  - `Duration searchProviderTimeout = Duration.ofMillis(1500)`

#### 4.3.2 双库 3+1 物理表模型（`V1.0.0__ext_workspace_init.sql`）
全部 4 张表均携带 `tenant_id BIGINT NOT NULL DEFAULT 0` 并实现 `TenantAware<Long>`，无物理外键：
1. **`ext_ws_note`（Markdown 便签，继承 `BaseFullEntity` 含 `version` 与 `deleted`）**：
   - 列：`id`、`tenant_id`、`owner_user_id BIGINT NOT NULL`、`client_uid VARCHAR(64) NOT NULL`、`title VARCHAR(200) NOT NULL`、`content MEDIUMTEXT(MySQL)/TEXT(PG) NOT NULL`、`pinned TINYINT/SMALLINT NOT NULL DEFAULT 0`、`tags_json VARCHAR(512) NULL`（最多 10 标签、单标签 `<= 32` 字符）、`client_updated_at DATETIME/TIMESTAMP NOT NULL`、`sync_seq BIGINT NOT NULL`、`deleted_at DATETIME/TIMESTAMP NULL`、`version INT NOT NULL DEFAULT 0`、`deleted BIGINT NOT NULL DEFAULT 0`、标准审计列；
   - 索引：`uk_ext_ws_note_owner_uid (tenant_id, owner_user_id, client_uid)`、`idx_ext_ws_note_sync (tenant_id, owner_user_id, sync_seq)`、`idx_ext_ws_note_active (tenant_id, owner_user_id, deleted, pinned, update_time)`。
2. **`ext_ws_todo`（待办看板，继承 `BaseFullEntity`）**：
   - 列：`id`、`tenant_id`、`owner_user_id BIGINT NOT NULL`、`client_uid VARCHAR(64) NOT NULL`、`title VARCHAR(200) NOT NULL`、`description VARCHAR(2000) NULL`、`status VARCHAR(16) NOT NULL DEFAULT 'TODO'`（`TODO` / `DOING` / `DONE`）、`priority VARCHAR(16) NOT NULL DEFAULT 'MEDIUM'`（`LOW` / `MEDIUM` / `HIGH`）、`due_time DATETIME/TIMESTAMP NULL`、`sort_order INT NOT NULL DEFAULT 0`、`completed_time DATETIME/TIMESTAMP NULL`、`client_updated_at DATETIME/TIMESTAMP NOT NULL`、`sync_seq BIGINT NOT NULL`、`deleted_at DATETIME/TIMESTAMP NULL`、`version`、`deleted`、标准审计列；
   - 索引：`uk_ext_ws_todo_owner_uid (tenant_id, owner_user_id, client_uid)`、`idx_ext_ws_todo_sync (tenant_id, owner_user_id, sync_seq)`、`idx_ext_ws_todo_active (tenant_id, owner_user_id, deleted, status, sort_order)`。
3. **`ext_ws_snippet`（常用文本片段，继承 `BaseFullEntity`）**：
   - 列：`id`、`tenant_id`、`owner_user_id BIGINT NOT NULL`、`client_uid VARCHAR(64) NOT NULL`、`title VARCHAR(128) NOT NULL`、`shortcut VARCHAR(64) NULL`、`category VARCHAR(64) NULL`、`content TEXT NOT NULL`、`use_count INT NOT NULL DEFAULT 0`、`client_updated_at DATETIME/TIMESTAMP NOT NULL`、`sync_seq BIGINT NOT NULL`、`deleted_at DATETIME/TIMESTAMP NULL`、`version`、`deleted`、标准审计列；
   - 索引：`uk_ext_ws_snip_owner_uid (tenant_id, owner_user_id, client_uid)`、`idx_ext_ws_snip_sync (tenant_id, owner_user_id, sync_seq)`、`idx_ext_ws_snip_active (tenant_id, owner_user_id, deleted, category, use_count)`。
4. **`ext_ws_sync_cursor`（个人单调同步游标表，无软删物理表，继承 `BaseEntity implements TenantAware<Long>`）**：
   - 列：`id BIGINT PK`、`tenant_id BIGINT NOT NULL DEFAULT 0`、`owner_user_id BIGINT NOT NULL`、`last_seq BIGINT NOT NULL DEFAULT 0`、标准审计列；
   - 索引：`uk_ext_ws_cursor_owner (tenant_id, owner_user_id)`。

#### 4.3.3 Local-First 双向增量同步协议（`/admin/ext/workspace/sync/{pull,push}`）
全部端点仅标注 `@SaCheckLogin`，强锁定 `(ownerTenantId, currentUserId)`，彻底忽略平台超管跨租户观察态：
1. **`POST /admin/ext/workspace/sync/pull`**：
   - 入参：`{ cursor?: Long (默认 0，负值抛 130006), limit?: Integer (默认 100，夹逼上限 200) }`；
   - 通过自定义 Mapper SQL（显式绕过 `@TableLogic` 自动过滤）分别从 3 张业务表按 `tenant_id = #{ownerTenantId} AND owner_user_id = #{userId} AND sync_seq > #{cursor}` 升序读取至多 `limit + 1` 条（含活跃行与墓碑行 `deleted != 0`），按 `sync_seq` 归并截断至 `limit` 条并精确计算 `hasMore` 与 `nextCursor`（当无增量时返回原 `cursor`，有增量时返回本批最后一条的 `sync_seq`；同步附带当前库最新 `latestCursor`）；
   - 出参：`WorkspaceSyncPullVO { nextCursor, latestCursor, hasMore, changes: List<WorkspaceSyncChangeVO> }`，每条包含 `entityType`（`NOTE`/`TODO`/`SNIPPET`）、`id`、`clientUid`、`version`、`syncSeq`、`deleted`（布尔态）、`deletedAt`、`clientUpdatedAt`、`updatedAt` 与对应强类型载荷 `note`/`todo`/`snippet`（墓碑行载荷仅保核心元信息即可）。
2. **`POST /admin/ext/workspace/sync/push`**：
   - 入参：`{ items: List<WorkspaceSyncPushItemRequest> }`（空集返回空结果，超 `maxPushBatchSize = 100` 抛 `130002`）；每项含 `entityType`（`NOTE`/`TODO`/`SNIPPET`）、`action`（`UPSERT`/`DELETE`）、`id`（新建可空）、`clientUid`（必填 `1..64` 安全字符）、`baseVersion`（编辑/删除时由客户端携带）、`clientUpdatedAt`（必填）及对应业务字段；
   - 在单一用户级事务内对 `ext_ws_sync_cursor` 执行行锁（首次不存在则原子插入初始化后加锁，捕获并发唯一键后重查加锁），确保当前用户内所有成功写操作获得严格连续、全局单调递增的 `sync_seq`；
   - **逐条独立仲裁（条目级部分成功，单条冲突不回滚同批其他合法项）**：
     - **新建（按 `(tenantId, ownerUserId, clientUid)` 查找，无记录时）**：校验单用户活跃条数配额（超限单条或整批抛 `130003`——此处统一条目级 `REJECTED_QUOTA` 或直接校验，**明确口径：参数/长度/配额非法校验前置拦截或单条 `REJECTED` 均须明确——单条校验异常记为 `REJECTED` 并附错误码，批量超 `100` 或请求体结构非法直接抛 `130001`/`130002`**）；新建插入后分配下一 `sync_seq`，返回 `APPLIED` + 新分配的 `id`/`version`/`syncSeq`；若同 `clientUid` 已存在且客户端重复提交 `id == null` 的新建请求，对便签按版本对比处理、对已存在未变更请求幂等回传既有记录；
     - **长文本便签（`NOTE`）更新/删除**：必须校验 `baseVersion != null && baseVersion.equals(existing.version)` 且 `existing.deleted == 0`；若版本不匹配或远端已是墓碑（`existing.deleted != 0`），绝不覆写，单条返回 `status = "CONFLICT"` + `serverDeleted` + 最新远端 `serverRecord`，由客户端生成冲突副本；校验通过则更新/逻辑删除（置 `deleted = id`、`deleted_at = now`、`version = version + 1`、`sync_seq = nextSeq`），返回 `APPLIED`；
     - **轻量条目（`TODO`/`SNIPPET`）更新/删除**：
       - **墓碑优先不变量**：若远端记录已为墓碑（`existing.deleted != 0`），收到 `DELETE` 幂等返回 `APPLIED`，收到过期 `UPSERT` 拒绝复活并返回 `status = "STALE_IGNORED"` + `serverDeleted = true` + 远端墓碑快照；
       - 远端活跃且为 `DELETE`：直接执行逻辑删除（置 `deleted = id`、`deleted_at = now`、`sync_seq = nextSeq`），返回 `APPLIED`；
       - 远端活跃且为 `UPSERT`：比较 `item.clientUpdatedAt` 与 `existing.clientUpdatedAt`——若客户端时间戳 `>=` 服务端时间戳则覆写并推进 `version` 与 `sync_seq` 返回 `APPLIED`；若明显陈旧（`<`）则拒绝覆写并返回 `status = "STALE_IGNORED"` + 远端最新快照；
   - 出参：`WorkspaceSyncPushVO { latestCursor, results: List<WorkspaceSyncPushItemResultVO> }`（每项含 `clientUid`、`entityType`、`status: APPLIED | CONFLICT | STALE_IGNORED | REJECTED`、`errorCode`、`errorMessage`、`id`、`version`、`syncSeq`、`serverDeleted`、`serverRecord`）。
3. **离职清理（`WorkspaceUserDeletedListener`）**：
   - 监听 `UserDeletedEvent`，物理删除 `(event.tenantId, event.userId)` 下 `ext_ws_note`、`ext_ws_todo`、`ext_ws_snippet` 与 `ext_ws_sync_cursor` 的全部记录。

#### 4.3.4 脱敏同事通讯录与 6 源并发全局聚合检索
1. **全员只读脱敏同事通讯录（`/admin/ext/workspace/directory/**`，`@SaCheckLogin`，强锁 `ownerTenantId`）**：
   - `GET /admin/ext/workspace/directory/depts`：委托 `RemoteRecipientService#listActiveDeptOptions(ownerTenantId)` 返回部门树轻量选项；
   - `GET /admin/ext/workspace/directory/colleagues/page`：入参 `deptId`、`keyword`、`current`、`size`（上限 `100`），委托 `RemoteRecipientService#pageColleagueDirectory` 返回在职未删脱敏 `ColleagueCardDTO` 分页；
   - `GET /admin/ext/workspace/directory/colleagues/{userId}`：委托 `RemoteRecipientService#getColleagueCard(ownerTenantId, userId)`，为空抛 `130007`。
2. **2 项本模块 `SolidGlobalSearchProvider` 实现**：
   - `WorkspaceColleagueGlobalSearchProvider`：类别 `SolidGlobalSearchCategories.COLLEAGUE`，`order = 5`；委托 `RemoteRecipientService#pageColleagueDirectory(ownerTenantId, keyword, 1, limit)`，输出 `bizUrl = "/ext/workspace/directory?userId=" + card.userId`、副标题 `deptName + 岗位`、徽章 `同事`；
   - `WorkspacePersonalGlobalSearchProvider`：类别 `SolidGlobalSearchCategories.WORKSPACE`，`order = 50`；查询本人归属租户下未删便签（按标题匹配）、未删待办（按标题匹配）、未删文本片段（按标题/快捷触发词匹配），合并按 `updatedAt DESC` 截断至 `query.limit()`，输出对应 `bizUrl`（`/ext/workspace?tab={notes|todos|snippets}&id={id}`）。
3. **多源虚拟线程限时聚合检索入口**：
   - `GET /admin/ext/workspace/search`（`@SaCheckLogin`，强锁 `ownerTenantId`）：
     - 入参：`keyword`（必填，去空白后 `1..100` 字符，空或超长抛 `130008`）、`categories`（可选逗号或数组过滤，如 `COLLEAGUE,WORKFLOW,NOTICE`）、`limit`（可选单类上限，夹逼 `1..10`，默认 `5`）；
     - 执行前在当前请求线程收集不可变快照：`ownerTenantId`、`effectiveTenantId`、`userId`、当前实时权限码集合（通过 `RemotePermissionService` / `LoginHelper` 获权）、归属租户已启用扩展集合；
     - 筛选全部 `isEnabledFor(context) == true` 且命中可选 `categories` 过滤的 `SolidGlobalSearchProvider`（按 `getOrder()` 升序）；
     - 借助 Java 21 虚拟线程并发执行，单源硬超时 **`searchProviderTimeout = 1500ms`**；单个提供者超时或抛异常仅记 `WARN` 日志并将该类别记入 `degradedCategories`，不中断其余提供者；
     - 出参：`WorkspaceGlobalSearchVO { keyword, totalHits, groups: List<WorkspaceSearchGroupVO>, degradedCategories: List<String> }`（每组含 `category`、`order`、`hits: List<SolidGlobalSearchHit>`，默认剔除空组或按序保留非空命中组，无命中时返回空数组 `[]`）。

#### 4.3.5 业务错误码明细（`ExtWorkspaceResultCode`，段 `130000 ~ 130999`）
- `130001 WORKSPACE_SYNC_REQUEST_INVALID`（400）
- `130002 WORKSPACE_SYNC_BATCH_LIMIT_EXCEEDED`（400，单次推送超过 100 条）
- `130003 WORKSPACE_QUOTA_EXCEEDED`（400，单用户便签/待办/片段超过配额上限）
- `130004 WORKSPACE_CONTENT_LIMIT_EXCEEDED`（400，正文、标题或标签长度/数量超限）
- `130005 WORKSPACE_UNSUPPORTED_ENTITY_OR_ACTION`（400，不支持的实体或动作类型）
- `130006 WORKSPACE_SYNC_CURSOR_INVALID`（400，负游标或非法参数）
- `130007 WORKSPACE_COLLEAGUE_NOT_FOUND`（404，同事不存在、已离职或非本租户）
- `130008 WORKSPACE_SEARCH_KEYWORD_INVALID`（400，检索关键词为空或超长）

---

### 4.4 Cloud 三壳网关防线、配置三源同步、ArchUnit 与裁剪清册
1. **三壳配置与操作日志脱敏**：
   - `bootstrap`、`cloud-system`、Nacos `ateng-solid-cloud-system.yaml`、`application-local.example.yml` 与 `application-cloud-local.example.yml` 均在 `# === EXT:DESKTOP_CFG:START/END ===` 与 `# === EXT:WORKSPACE_CFG:START/END ===` 围栏内声明默认关闭开关（`SOLID_EXT_DESKTOP_ENABLED:false`、`SOLID_EXT_WORKSPACE_ENABLED:false`）；
   - `bootstrap`、`cloud-auth`、`cloud-system` 三壳 `operate-log.default-exclude-params` 追加 `deviceSecret`、`signature`（防止防伪密钥或签名误入审计日志）；
   - 根仓 `deploy/compose/{compose.yaml,compose.cloud.yaml,.env.example}` 同步追加 `EXT:DESKTOP_COMPOSE` 与 `EXT:WORKSPACE_COMPOSE` 开关围栏。
2. **Cloud 网关三源路由同步**（`cloud-gateway/application.yml`、`deploy/nacos/ateng-solid-cloud-gateway.yaml`、`deploy/nacos/gateway-routes.json`）：
   - `# === EXT:DESKTOP_CFG:START/END ===`：
     - `solid-ext-desktop-public`：`uri: lb://ateng-solid-cloud-system`、`order: -10`、`Path=/public/ext/desktop/**`、`response-timeout: 15000`、`RequestRateLimiter`（`#{@ipKeyResolver}`，默认 `replenishRate: 30`、`burstCapacity: 60`）；同时将 `/public/ext/desktop/**` 加入 `anonymous-only-paths`、`crypto.exclude-paths`、`sign.exclude-paths`；
     - `solid-ext-desktop`：`uri: lb://ateng-solid-cloud-system`、`order: 0`、`Path=/admin/ext/desktop/**`、`response-timeout: 30000`；
   - `# === EXT:WORKSPACE_CFG:START/END ===`：
     - `solid-ext-workspace`：`uri: lb://ateng-solid-cloud-system`、`order: 0`、`Path=/admin/ext/workspace/**`、`response-timeout: 30000`。
3. **静态守卫与脱壳清册前瞻对齐**：
   - `ArchitectureGuardTest` 新增规则 41 ~ 43：
     - 规则 41：`ext-desktop` 与 `ext-workspace` 跨扩展零耦合且非 Web 核心包严禁依赖 `jakarta.servlet`；
     - 规则 42：所有映射到 `/public/ext/desktop/**` 的控制器方法须显式标注 `@Anonymous`；
     - 规则 43：所有映射到 `/admin/ext/desktop/**` 与 `/admin/ext/workspace/**` 的控制器严禁标注 `@Anonymous`；
   - `ResultCodeSegmentTest` 纳管 `ExtDesktopResultCode`（`129000~129999`）与 `ExtWorkspaceResultCode`（`130000~130999`）；
   - 根仓 `scripts/customize/extensions-manifest.mjs` 登记 `id: 'desktop'` 与 `id: 'workspace'`（完整覆盖后端模块、宿主 POM 围栏、网关路由与白名单、双轨管理端 `ext-desktop` 目录及 Compose 围栏，维持现行 `SCHEMA_VERSION = '1.4'` 与 `extensions-pruning.test.mjs` 全绿；桌面仓 `desktop` 域留待 `Spec 13E` 升级 `1.5` 补齐）。

---

### 4.5 双轨管理端 1:1 治理面（自研端 + VBen 生态端，零共享源码）
仅针对 `ext-desktop` 在 `ateng-solid-admin-web/src/modules/ext-desktop/` 与 `ateng-solid-admin-web-vben/apps/web-solid/src/modules/ext-desktop/` 1:1 落地自注册模块与双视图（`ext-workspace` 零管理端页面）：
1. **「版本发布」页（`ext/desktop/releases/index`，菜单 `68100`，`platform_only = 1`）**：
   - 筛选栏：通道（`stable`/`beta`）、目标平台（`windows`/`darwin`/`linux`）、架构（`x86_64`/`aarch64`）、状态（已发布/草稿下线）、关键词；
   - 列表与操作：版本号（SemVer）、通道徽标、平台与架构标签、最低兼容版本、发布状态与发布时间；支持新增/编辑弹窗（含 SemVer 格式提示、HTTPS 下载地址与 Ed25519 签名多行文本框、更新说明）、发布/下线切换及草稿/下线状态删除（已发布按钮禁用并提示先下线）；权限逐项绑定 `ext:desktop:release:{list,create,update,publish,delete}`。
2. **「终端治理」页（`ext/desktop/devices/index`，菜单 `68200`，`platform_only = 0`）**：
   - 筛选栏：信任状态（`ACTIVE`/`REVOKED`/`WIPE_PENDING`/`WIPED`）、操作系统（`WINDOWS`/`MACOS`/`LINUX`）、关键词（账号/设备名/设备指纹）；
   - 列表与交互：展示员工账号、设备名与 OS/架构、截断可复制的 `deviceId`、客户端版本与通道、最近心跳时间/IP 及 4 态语义徽标；操作列按当前状态与权限动态呈现「详情」「仅吊销」「远程擦除（高危二次确认弹窗，可选填原因）」「恢复信任（提示将强制轮换设备密钥）」；详情抽屉完整呈现审计轨迹（创建/心跳/吊销人及原因/擦除发起人及时间/`wipedAt` 回执时间），权限逐项绑定 `ext:desktop:device:{list,revoke,wipe,trust}`。

---

## 5. 测试决策 (Testing Decisions)

遵循只断言公开接口契约与外显可观测行为（HTTP 状态码、业务错误码、持久态、会话失效态、网关拦截与前端交互渲染）原则，复用于三层高信噪比测试接缝：

1. **接缝一（主接缝）：后端单体全链路 HTTP MockMvc 与双库 Flyway 集成测试（`ateng-solid-bootstrap`）**
   - `ExtDesktopLifecycleAndApiIntegrationTest`：验证单开关零装配、MySQL/PostgreSQL 双库 Flyway `280` 迁移与 `68000~68204` 幂等种子、`isTenantPackageGated = false`、`platform_only` 守卫（非平台租户调版本管理抛 `129013`）、SemVer 2.0 排序与 Tauri 原生 `204`/裸 JSON 清单、`/policy` 三态裁决、`heartbeat` 强校 `DESKTOP` 请求头与首签 `deviceSecret`/`deviceRecordId`、`REVOKED ➔ 129009`、`WIPE_PENDING ➔ 129010` + 精准强退 + 末会话护栏触发 `AuthPostLogoutHook`、HMAC 动作前缀防跨接口重放 + `nonce` 防重放 + 离职/停租户后穿透 `wipe-check`/`wipe-ack`、`trust` 清空旧密钥触发下次心跳重签、员工自助 `/my` 与禁自擦当前设备（`129008`）、`UserDeletedEvent` 自动转 `WIPE_PENDING` 及 `prod` 守卫；
   - `ExtWorkspaceLifecycleAndApiIntegrationTest`：验证单开关零装配、MySQL/PostgreSQL 双库 Flyway `290` 迁移与零 `sys_menu` 种子、`isTenantPackageGated = false` 非平台租户员工可正常访问、强锁定 `ownerTenantId` 免疫超管观察态、`clientUid` 离线新建幂等、`ext_ws_sync_cursor` 单调无间隙游标与墓碑拉取、同批部分成功、长文本便签版本冲突与墓碑冲突返远端快照、待办/片段时间戳 LWW 与墓碑优先不复活、配额超限拦截、`UserDeletedEvent` 物理清理 4 表、脱敏同事通讯录查询、以及 6 源（`COLLEAGUE` + `NOTICE` + `WORKFLOW` + `FILE` + `DOCUMENT` + `WORKSPACE`）虚拟线程并发聚合检索与单源超时降级（`degradedCategories`）。
2. **接缝二：Cloud 网关/系统壳、静态架构守卫与脱壳裁剪回归**
   - 新增 `CloudGatewayExtDesktopContractTest`、`CloudGatewayExtDesktopRouteIntegrationTest`、`CloudGatewayExtWorkspaceContractTest`、`CloudGatewayExtWorkspaceRouteIntegrationTest`、`CloudSystemExtDesktopEnabledIntegrationTest`、`CloudSystemExtWorkspaceEnabledIntegrationTest`；
   - 同步扩充 `GatewayYamlBaselineTest`、`CloudConfigTemplatesContractTest`（覆盖 `deviceSecret`/`signature` 脱敏清单与网关三源对齐）、`ArchitectureGuardTest`（规则 41 ~ 43 + 正负单点样本自检）、`ResultCodeSegmentTest` 与 `scripts/customize/tests/extensions-pruning.test.mjs`（验证 `desktop` 与 `workspace` 裁剪零残留）。
3. **接缝三：双轨管理端视图单测（仅 HTTP 层桩化）**
   - 自研管理端：新增 `extDesktopViews.spec.ts` 覆盖「版本发布」与「终端治理」双页筛选、表单校验、已发布禁删、远程擦除二次确认与恢复信任交互，并更新 `extensionArchitecture.spec.ts`；
   - VBen 生态端：新增 `ext-desktop.spec.ts` 对称覆盖双页契约与交互。

---

## 6. 明确非目标 (Out of Scope)

1. **不在本期创建 `ateng-solid-desktop` 独立仓或编写 Tauri/Rust/React 客户端源码**：归属 `Spec 13C` 与 `Spec 13D`。
2. **不在 `ext-desktop` 内重复建设大文件分片上传或托管安装包存储桶**：安装包继续托管于外部 HTTPS（GitHub Releases / 企业 CDN / `ext-file` 公开链接），`ext-desktop` 仅管理发布元数据与 Ed25519 签名。
3. **不在 `ext-workspace` 中暴露冗余的单条 REST CRUD 端点或管理后台页面**：所有工作空间读写严格收口于 `sync/pull` 与 `sync/push` 双向同步协议。
4. **不在本期修改外部上游底座仓库源码**：`B97`/`B98`/`C27` 已刷新至本地 `-SNAPSHOT` 验真就绪，合入 `main` 前统一锁版。
5. **不在本期落地根仓黑盒 `e2e/` `--suite ext-desktop` / `--suite ext-workspace` 与脱壳 `SCHEMA_VERSION = '1.5'` 升级**：归属 `Spec 13E`（本期仅先行在 `extensions-manifest.mjs` 登记两项新扩展的后端、双轨管理端与 Compose 资产，守住 `v1.4` 零回归）。

---

## 7. 领域词汇表草案与补充说明 (Domain Glossary & Further Notes)

### 7.1 拟随模块落盘的领域词汇表（后续同步沉淀至对应模块 `CONTEXT.md`）

- **归属 `ateng-solid-ext-desktop/CONTEXT.md`**：
  - **桌面版本发布记录 (Desktop Release)**：按 `(channel, target, arch, version)` 唯一标识的平台级桌面安装包元数据与 Ed25519 签名记录，面向 Tauri 原生更新器提供 `204`/裸 JSON 清单。_Avoid_: 移动端构建号版本（`ext_member_app_version`）、租户私有客户端包。
  - **桌面终端信任记录 (Desktop Device Record)**：按 `(tenant_id, user_id, device_id)` 唯一隔离的内部员工桌面设备安全台账，承载 `ACTIVE` / `REVOKED` / `WIPE_PENDING` / `WIPED` 四态生命周期。_Avoid_: 仅按物理硬件 ID 全局共享的设备表、无状态在线会话。
  - **防伪设备凭据 (Device Proof Secret)**：设备首次通过认证心跳建档时由服务端一次性颁发的 32 字节高熵对称密钥及记录主键（`deviceRecordId`），用于在会话失效（`401`）或离职停租户后经带动作前缀的 HMAC-SHA256 完成匿名擦除核验与回执。_Avoid_: 明文复用 `satoken-admin`、无防重放保护的裸 `deviceId` 探测。
  - **离职穿透擦除 (Deactivation-Resilient Wipe)**：即便关联用户已被删除或归属租户已停用，只要防伪设备凭据验签通过，匿名 `wipe-check` 与 `wipe-ack` 仍放行下发 `129010` 指令并记录回执的安全不变量。_Avoid_: 因租户/用户停用而阻断待擦除设备获取擦除指令。
- **归属 `ateng-solid-ext-workspace/CONTEXT.md`**：
  - **客户端幂等键 (Client UID)**：桌面端离线新建便签、待办或文本片段时生成的稳定唯一标识（`client_uid`），与 `(tenant_id, owner_user_id)` 组成唯一约束，保障弱网重试不产生重复记录。_Avoid_: 直接用客户端 UUID 替代 64 位雪花主键。
  - **个人单调同步游标 (Per-User Monotonic Sync Cursor)**：由 `ext_ws_sync_cursor` 在推送事务内按用户行锁递推的无间隙递增序号（`sync_seq`），作为 3 张工作空间业务表共享的统一增量拉取水位线。_Avoid_: 依赖跨节点系统时钟的 `update_time` 游标。
  - **同步墓碑 (Sync Tombstone)**：执行逻辑删除后保留 `sync_seq` 与 `deleted_at` 并由自定义 SQL 绕过 `@TableLogic` 显式下发给其他终端的删除记录，用于确保多设备一致删除且在 LWW 实体中阻断过期编辑复活。_Avoid_: 物理硬删导致其他离线设备永久残留幽灵数据。
  - **长文本冲突副本 (Note Conflict Copy)**：长文本 Markdown 便签在服务端检测到 `baseVersion` 不匹配或远端已删墓碑时拒写并返回远端快照，由客户端自动将本机未提交稿另存的零丢字保护副本。_Avoid_: 对长文本便签执行静默后写覆盖（LWW）。

### 7.2 补充说明
- **已同步落盘的后端 ADR**：[`ADR-0030`](../../ateng-solid-server/docs/adr/0030-ext-desktop-update-and-remote-wipe-architecture.md) 与 [`ADR-0031`](../../ateng-solid-server/docs/adr/0031-ext-workspace-local-first-sync-and-search-architecture.md) 已落盘并更新至 [后端 ADR 索引](../../ateng-solid-server/docs/adr/README.md)。
- **验证门禁纪律**：遵循工作区验证时机规定，日常增量开发仅执行受影响模块的最小验证，统一在推送前执行全量验证门禁。
- **下游拆单衔接**：本规格定稿后可通过 `/to-tickets` 拆分为带阻塞依赖边的垂直切片工单，按「`common` 常量 + `ext-desktop` 核心与双库/单测 ➔ `ext-workspace` 核心、同步/通讯录/聚合检索与双库/单测 ➔ Cloud 三壳网关三源/脱敏/ArchUnit/脱壳清册 ➔ 双轨管理端 `ext-desktop` 双页 1:1 同步」顺位推进实施。
