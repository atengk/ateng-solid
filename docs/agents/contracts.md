# 跨端通信协议与数据契约规范 (contracts.md)

> **唯一真源**：维护于根仓 `ateng-solid/docs/agents/contracts.md`，由 `bash scripts/workspace.sh sync-rules` 单向同步至各子仓 `docs/agents/contracts.md`；禁止在子仓直接修改副本。

---

## 1. 接口对齐与命名公约

- **手写强类型对齐**：后端不强依赖 `ateng-boot-openapi`，前端不使用 OpenAPI 代码生成；前端在 `src/api/*` 中对照后端 Controller / Request / VO 手写强类型接口，字段名、可空性与枚举值 1:1 严格一致。
- **表与索引命名**：全小写蛇形命名——内核域 `sys_*`、扩展域 `ext_*`、二开行业域 `biz_*`；主键统一 `id`；为兼容 H2 全局索引作用域，所有索引强制携带表简名前缀——防软删联合唯一索引 `uk_<表简名>_<业务列>_deleted`、无软删关联表唯一索引 `uk_<表简名>_pair`、普通检索索引 `idx_<表简名>_<列名>`。
- **配置键命名**：后端扩展配置收口于 `ateng.solid.*`（强类型 `@ConfigurationProperties`，禁 `@RefreshScope` 与零散 `@Value`）；前端环境变量统一 `VITE_*`。

---

## 2. 统一响应、错误码与分页契约（对齐 `ateng-boot-core`）

### 2.1 统一响应信封 `Result<T>`
- **结构**：`{ code: number, msg: string, data: T, timestamp: number, success: boolean, traceId?: string }`
- **基础状态码（`CommonResultCode`）**：`200` 成功、`400` 参数/请求非法、`401` 未登录或令牌失效、`403` 无权限、`404` 不存在、`409` 唯一键或乐观锁冲突、`429` 限流、`500` 系统繁忙（严禁透传 SQL 或 Java 堆栈）。
- **前端解包**：`@atengk/core` `http` 默认解包直接返回 `Promise<T>`；遇 `401` 自动清空凭据并触发 `onUnauthorized`；非 `200` 转译为带 `code`、`msg`、`traceId` 的 `BusinessException`。

### 2.2 6 位分段业务错误码（避开底座 `200~503`、`40003`、`50000~62999`、`63001~` `ateng-boot-mfa`、`64001~` `ateng-boot-webhook`、`65001~` `ateng-boot-workflow`、`66001~` `ateng-boot-audit-diff`、`67001~` `ateng-boot-oauth2-server`、`68001~` `ateng-boot-i18n`、`69001~` `ateng-boot-milvus`、`70001~70999` `ateng-boot-wechat-mp`）
- `100000 ~ 100999`：`common`（通用校验、幂等、限流、数据权限、文件处理）
- `101000 ~ 101999`：`auth`（登录认证、验证码、防爆破锁定、会话治理）
- `102000 ~ 102999`：`system`（租户/套餐、用户、角色、菜单、部门、岗位、字典、参数）
- `110000 ~ 199999`：官方可插拔扩展域（每扩展分配 `1000` 连续码段；已分配：`110000 ~ 110999` `ext-file`、`111000 ~ 111999` `ext-notice`、`112000 ~ 112999` `ext-auth-otp`、`113000 ~ 113999` `ext-auth-social`、`114000 ~ 114999` `ext-job-local`、`115000 ~ 115999` `ext-auth-mfa`、`116000 ~ 116999` `ext-open-platform`、`117000 ~ 117999` `ext-screen`、`118000 ~ 118999` `ext-message`、`119000 ~ 119999` `ext-task-center`、`120000 ~ 120999` `ext-workflow`、`121000 ~ 121999` `ext-audit-diff`、`122000 ~ 122999` `ext-sso-server`、`123000 ~ 123999` `ext-ai`、`124000 ~ 124999` `ext-document`、`125000 ~ 125999` `ext-i18n`、`126000 ~ 126999` `ext-pay`、`127000 ~ 127999` `ext-member`、`128000 ~ 128999` `ext-mall`、`129000 ~ 129999` `ext-desktop`、`130000 ~ 130999` `ext-workspace`、`131000 ~ 131999` `ext-portal`、`132000 ~ 132999` `ext-job`（已用 `132001 ~ 132010`），`133000 ~ 199999` 预留）
- `200000+`：行业二开自定义扩展域（`biz-*`）

### 2.3 统一分页 `PageQuery` / `PageResult<T>`
- **入参**：`{ current?: number, size?: number, sorts?: Array<{ property: string, direction: 'ASC' | 'DESC' }> }`
- **出参**：`{ records: T[], total: number, size: number, current: number, pages: number }`
- **空集合铁律**：列表/分页/树/权限集合无匹配时统一返回 `[]`，严禁返回 `null` 或 `undefined`。

---

## 3. 序列化、雪花主键与多租户规范

- **64 位雪花主键**：后端统一 `Long`（`IdType.ASSIGN_ID`），Jackson 序列化为字符串；前端 TS 模型所有主外键 ID（含 `tenantId`）统一声明为 `string`，严禁 `number`。
- **多租户开关与字段**：
  - 由 `ateng.solid.tenant.enabled`（默认 `false`，联动 `ateng.boot.mybatis-plus.tenant.enabled`）控制启停；关闭时固定平台默认租户 `0`（`tenant_code = '000000'`），前端依据登录前置接口返回的 `tenantEnabled` 隐藏登录页租户输入、顶栏切换器与租户/套餐菜单。
  - 全库租户隔离表及 4 张关联表（`sys_user_role`/`sys_user_post`/`sys_role_menu`/`sys_role_dept`）统一 `tenant_id BIGINT NOT NULL DEFAULT 0`；JSON 与 `X-Tenant-Id` 按字符串传递（默认 `"0"`），与 `ateng-boot` `DefaultTenantLineHandler`（`LongValue`）原生契合。
  - **租户软删除不级联子表**：删除租户仅对 `sys_tenant` 主表执行逻辑删除，不在线上请求事务内级联软删子表业务/关联记录或审计表，属既定逻辑隔离归档边界（防长事务锁表与保审计溯源），严禁当作孤儿脏数据缺陷上报。
  - `000000` 固定为平台内置默认租户业务编码（`sys_tenant.tenant_code`）。
- **时间与金额**：时间统一 `yyyy-MM-dd HH:mm:ss` 字符串；金额用后端 `BigDecimal` 平铺输出（禁科学计数法），前端用 `@atengk/core` 精度工具处理。
- **列表脱敏与详情真明文（ADR-0007）**：高频列表与树形响应中的个人联系敏感字段（`UserVO` / `DeptTreeVO` 的 `phone`、`email`）由服务端通过 `@FieldSensitive` 动态出界脱敏，Excel 导出列采用 `@ExcelSensitive`；编辑详情（`GET /{id}`、`PersonalProfileVO`）及前端表单/状态保持内存真明文，持久化加密收敛于 `@FieldEncrypt`。

---

## 4. 路由前缀、请求头与权限模型

### 4.1 多端对称路由
- 管理端独占 `/admin/**`（`loginType = "admin"`，请求头 `satoken-admin`），按服务域对称划分以兼容未来 `ateng-cloud-gateway`：
  - `/admin/auth/**`：认证中心（登录、注销、验证码、个人信息、在线会话；含轻量匿名只读 `GET /admin/auth/login-config` 仅暴露登录前最小能力面 `tenantEnabled`/`captchaEnabled`/`enabledGrantTypes` 及 `exposeBeforeLogin=true` 登录扩展元数据，不暴露后台非登录扩展清单；既有 `GET /admin/auth/captcha` 保持 100% 向后兼容；`GET /admin/auth/info` 即 `AdminProfileVO` 增量返回登录后生效的 `enabledExtensions: string[]` 默认 `[]`，多租户下受归属租户套餐与运行态边界约束）
  - `/admin/system/**`：系统管理（租户、套餐、用户、角色、菜单、部门、岗位、字典、参数、枚举、日志）
  - `/admin/ext/**`：官方可插拔扩展域（按 `/admin/ext/<id>/**` 挂载，如 `/admin/ext/file/**`、`/admin/ext/notice/**`、`/admin/ext/auth-otp/**`、`/admin/ext/auth-social/**`、`/admin/ext/job-local/**`、`/admin/ext/auth-mfa/**`、`/admin/ext/open-platform/**`、`/admin/ext/screen/**`、`/admin/ext/message/**`、`/admin/ext/task-center/**`、`/admin/ext/workflow/**`、`/admin/ext/audit-diff/**`、`/admin/ext/sso-server/**`、`/admin/ext/ai/**`、`/admin/ext/document/**`、`/admin/ext/i18n/**`、`/admin/ext/pay/**`、`/admin/ext/member/**`、`/admin/ext/mall/**`、`/admin/ext/desktop/**`、`/admin/ext/workspace/**`、`/admin/ext/portal/**` 与 `/admin/ext/job/**`（其中 `ext-job` 同源控制台代理 `/admin/ext/job/console/ateng-job/**` 仅 6 项静态入口走网关 `anonymous-only-paths` 且零身份头透传，全部 `/api/v1/**` 控制面与 SSE 日志流严格受 `satoken-admin`、`SA-SAME-TOKEN` 与实时租户套餐守卫），遵循 `ateng.solid.ext.<id>.enabled` 默认 `false` 的双层可选开关）
- 开放、公开与预留端前缀：
  - `/open/**`：对外开放平台 API 入口（由 `ext-open-platform` 承载，网关走 `anonymous-only-paths` 纯匿名清洗并签发 `Same-Token`，由下游按 `X-App-Key` 签名、租户可用性与 `@OpenPlatformScope` 统一验权）；
  - `/public/ext/screen/**`：免登录受控只读大屏投屏公开端点（含 `/public/ext/screen/ws`，网关走 `anonymous-only-paths` 纯匿名清洗并由投屏令牌校验锁定单租户与已发布指标）；
  - `/public/ext/i18n/**`：公开语种与词条包下发端点（由 `ext-i18n` 挂载并标注 `@Anonymous`，网关纳入 `exclude-paths` 并排除加解密/验签，兼顾未登录平台基线与已登录携带 `satoken-admin` 合并租户覆写及 `ETag`/`304` 条件缓存）；
  - `/public/ext/pay/notify/**`：统一商业支付异步通知端点（由 `ext-pay` 挂载并标注 `@Anonymous` 与高熵 24 位 `notifyToken`，网关纳入 `anonymous-only-paths` + 排除加解密/验签 + `ApiKeyResolver` 限流 + 下游 `ateng.boot.web.xss.exclude-urls` 保障原始回调体与签名头字节零篡改）；
  - `/public/ext/desktop/**`（第五阶段规划）：桌面端 Tauri v2 签名更新清单（`200`/`204`）与防伪设备远程擦除核验/回执端点（由 `ext-desktop` 挂载并标注 `@Anonymous`，网关纳入 `anonymous-only-paths` + 排除加解密/验签 + IP 限流）；
  - `/public/ext/file/share/**`（第五阶段规划）：受控文件外链匿名提取端点（由 `ext-file` 挂载并标注 `@Anonymous`，网关纳入 `anonymous-only-paths` + 排除加解密/验签 + IP 限流与提取码防爆破）；
  - `/.well-known/**` 与 `/oauth2/**`：标准 OAuth 2.0 / OIDC 1.0 Core 协议端点（由 `ext-sso-server-auth` 挂载于 `cloud-auth` 承载，网关全部纳入 `anonymous-only-paths` 纯匿名清洗且排除加解密/验签，按客户端策略执行动态 CORS 校验；SPA 授权确认页固定为 `/sso/consent` 避免前端反代冲突）；
  - `/app/**`：C 端消费端独占前缀（服务 `ateng-solid-mp` 小程序/H5 与 `ateng-solid-app` Flutter 双原生 App；`loginType = "app"`、请求头 `satoken-app`、无冲突客户端标识头 `X-Client-App-Id` / `X-Client-Channel` 且向下兼容 `X-Mp-App-Id`，严禁复用网关已占用的 `X-App-Id` / `X-App-Key`；网关与下游分别经路径级 `allow-header-paths` / `allow-anonymous-header-paths` 放行匿名游客无感 `X-Tenant-Id`，登录态强制锁死会员归属租户并由 `TenantAvailabilityInterceptor` 实时守卫 `101005`；包含 `/app/auth/**`、`/app/member/**` 与 `/app/mall/**`）；
  - `/portal/**`（第六阶段规划，服务 `ateng-solid-portal-web`）：**100% 纯公开匿名企业官网与 CMS 线索入口**（由 `ateng-solid-ext-portal` 挂 `cloud-system` 承载，全方法显式 `@Anonymous`；**正式废止早期预留的第三套独立 `satoken-portal` / `loginType = "portal"` 账号体系**）；网关强制纳入 `anonymous-only-paths`（清洗误带 `satoken-admin`/`satoken-app` 并签发 `Same-Token`）、排除加解密/验签并拆分读/写限流路由，**严禁开放匿名 `X-Tenant-Id` 白名单**；服务层完全忽略入站 `TenantContextHolder`，仅对命中 `trusted-proxies` 的来源按 `X-Portal-Host ➔ X-Forwarded-Host ➔ Host` 提取并零反射反查站点域名，每次实时核验纯 L2 `RemoteTenantService.isTenantAvailable` 后方以 `runWithTenant` 执行，停用租户或未知域名硬返 `404` 绝不回落租户 `0`。
- **全端默认端口段速查**（完整规范、增量步长与 `SOLID_SERVER_PORT` 兼容约定见根仓 `docs/adr/0009-unified-low-conflict-port-scheme.md`）：
  - 前端开发/预览 `280xx`：`admin-web` 默认 **`28000`**、`admin-web-vben` 默认 **`28001`**、`ateng-solid-mp` H5 默认 **`28002`**、`ateng-solid-desktop` Vite Dev 默认 **`28003`**、`ateng-solid-portal-web`（第六阶段规划，SSR 开发/预演/容器映射）默认 **`28004`**（`ateng-solid-app` 为纯原生双端直连 `28100` 不占端口，`28005 ~ 28099` 完整预留远期 Web 端）；
  - 后端业务 HTTP `281xx`：`bootstrap` 单体与 `cloud-gateway` 对称共用 **`28100`**、`cloud-auth` **`28101`**、`cloud-system` **`28102`**（`28110+` 预留 `ext-*`/`biz-*`）；
  - 后端 `prod` 管理口 `291xx`（`+1000`）：**`29100`**（单体/网关）、**`29101`**（认证）、**`29102`**（系统）；
  - 后端 Dubbo Triple `301xx`（`+2000`）：`cloud-system` **`30102`**（`dev` CORS 默认放行 `localhost`/`127.0.0.1:${SOLID_DEV_WEB_PORT:28000}`）。
- 路径风格：小写连字符（如 `/tenant-package`）；分页 `GET /page`（复杂筛选可 `POST /page`）；CRUD 为 `GET /{id}`、`POST`、`PUT`、`DELETE /{ids}`；状态/专项动作采用动词子路径（如 `PUT /{id}/status`、`PUT /{id}/reset-password`）。

### 4.2 请求头与超管切租户安全边界
- `satoken-admin`：管理端独立鉴权头。
- `satoken-app`：C 端消费端独立鉴权头（对应 `loginType = "app"`，与 `satoken-admin` 物理隔离；长会话通过原生 `sa-token.dynamic-active-timeout: true` 按 Token 覆盖实现）。
- `X-Client-App-Id` / `X-Client-Channel`（及可选 `X-App-Platform` / `X-App-Version`）：C 端多终端通用客户端标识与渠道请求头（避开网关开放平台已占用的 `X-App-Id` / `X-App-Key`），供 `/app/auth/**` 与 `ext-member` 执行独立品牌 App / 平台聚合门店无感多租户解析及三态版本检查；既有 `X-Mp-App-Id` 保持 100% 向下兼容（自动按 `WECHAT_MP` 解析）。
- `X-Client-Device` / `X-Device-Id`（配合 `X-App-Platform` / `X-App-Version`）：B 端内部员工多设备会话请求头（白名单归一 `WEB` / `DESKTOP`；`X-Device-Id` 为 `<= 64` 字符安全指纹），用于复用 `/admin/**` + `satoken-admin` 时在 Sa-Token 侧隔离桌面独立长会话（默认 `7d / 24h` 可配）并绑定 `ext_desktop_device` 终端台账；严禁复用网关已占用的 `X-App-Id` / `X-App-Key`。
- `X-Portal-Host`（第六阶段规划）：`ateng-solid-portal-web` Node SSR 内网回源 `${API_UPSTREAM}/portal/**` 时传递规范化外网主机名的专用只读协议头（规避 Node `fetch()` 静默覆写 `Host` 头）；后端仅当物理对端 IP 命中 `trusted-proxies` 时采信，非授信来源一律忽略且严禁反射拼入对外 Canonical / Sitemap 链接。
- `X-Ateng-Job-Tenant`：分布式任务调度扩展（`ext-job`）受权控制台同源代理专用独立调度租户头（支持 `"default"`、`"global"` 或雪花租户串），专门与宿主网关强校验数字 `BIGINT` 的 `X-Tenant-Id` 解耦；后端 BFF 剥离入站伪造头及 `?tenantId=` 后按会话与 `ext:job:tenant:admin` 权限核验并改写为上游 `X-Forwarded-Tenant` / `X-Forwarded-Available-Tenants`，普通租户越权切换一律返回 `132006`。
- `X-Tenant-Id`：工作租户头（默认 `"0"`）。管理端普通租户用户登录态下后端强制锁定会话归属租户并忽略伪造头，仅平台租户（`tenant_id = 0`）且具备 `super_admin` 角色允许受控切换视角；C 端 `/app/**` 仅匿名游客允许按路径级白名单传递合法可用 `X-Tenant-Id`，已登录会员强制锁定会话归属租户。
- `X-Trace-Id`：链路追踪标识（与 `Result.traceId` 双向对齐）。

### 4.3 三段式权限码与动态路由菜单
- **权限标识**：统一小写 `<域>:<资源>:<动作>`（如 `system:user:list`/`create`/`update`/`delete`/`export`/`import`），禁同义异名后缀。
- **超管角色**：统一收敛为 `super_admin`（全权限 `*:*:*`）；普通租户管理员使用 `tenant_admin` 等业务编码，严禁以 `"admin"` 作为免检超管绕过权限或租户边界。
- **菜单节点字段**：`id`、`parentId`、`menuType`（`M` 目录 / `C` 菜单 / `F` 按钮）、`title`、`name`、`path`、`component`、`redirect`、`perms`、`icon`、`sort`、`visible`、`status`、`keepAlive`、`isExternal`；按钮权限码以扁平字符串数组独立返回供 `AuthManager` / `v-permission` 消费。
- **扩展确定性种子号段与菜单隔离**：`< 100,000` 保留号段中划定 **`50000 ~ 89999`** 归官方可插拔扩展确定性种子专用（每扩展分配 `1000` 连续 ID，已分配：`51000 ~ 51999` `ext-file`、`52000 ~ 52999` `ext-notice`、`53000 ~ 53999` `ext-job-local`、`54000 ~ 54999` `ext-auth-mfa`、`55000 ~ 55999` `ext-open-platform`、`56000 ~ 56999` `ext-screen`、`57000 ~ 57999` `ext-message`、`58000 ~ 58999` `ext-task-center`、`59000 ~ 59999` `ext-workflow`、`60000 ~ 60999` `ext-audit-diff`、`61000 ~ 61999` `ext-sso-server`、`62000 ~ 62999` `ext-ai`、`63000 ~ 63999` `ext-document`、`64000 ~ 64999` `ext-i18n`、`65000 ~ 65999` `ext-pay`、`66000 ~ 66999` `ext-member`、`67000 ~ 67999` `ext-mall`、`68000 ~ 68999` `ext-desktop`、`69000 ~ 69999` `ext-workspace`（预留零菜单）、`70000 ~ 70999` `ext-portal`、`71000 ~ 71999` `ext-job`（已用 `71000 ~ 71006`，全量 `platform_only = 0` 且独立 Flyway `ext_job` 顺位 `310` 仅写种子零业务表）；注：`ext-auth-otp` 与 `ext-auth-social` 零 `sys_menu` 种子），**`90000 ~ 99999`** 预留给行业二开 `biz-*`。扩展通过各自独立 Flyway（`db/migration/ext_<id>/{vendor}/`）幂等写入 `sys_menu` 等种子（严禁改动内核 `V1.0.1__system_init_seed.sql` 或 `sys_menu` 表结构）；菜单归属采用 `path` 前缀 `/ext/<id>`、`component` 前缀 `ext/<id>/` 与 `perms` 前缀 `ext:<id>:` 三前缀联合判定，前端视图路径统一 **`ext/<id>/<page>/index`**、权限码统一 **`ext:<id>:<action>`**，运行期与管理态三树（菜单管理、套餐、角色授权）一致隐藏停用扩展并递归剪枝无可见子菜单的空 `M` 目录，套餐/角色写操作保存时自动合并保留库中既有且归属停用扩展的绑定 ID（防误删历史授权）。

---

## 5. 枚举字典、文件下载与 Excel 双向协议

- **静态枚举 vs 动态字典**：
  - 不可运营变更的代码枚举实现 `IBaseEnum`；后端关闭底座内置端点（`ateng.boot.web.enum.endpoint-enabled=false`），复用 `EnumDictionaryRegistry` 并在 `ateng-solid-system` 自建 `/admin/system/enums` 暴露受鉴权（`@SaCheckLogin`）的只读选项。
  - 可运营配置的业务字典走 `sys_dict_type` / `sys_dict_data`，前端经 `DictManager` 缓存消费。
- **Blob 双态异常嗅探**：前端 `responseType: 'blob'` 下载或导出遇服务端返回 `Content-Type: application/json` 时，拦截器前置解析为 `BusinessException`，避免落地损坏文件。
- **Excel 流式导入导出（Apache Fesod）**：
  - 导出走 `ateng-boot-excel` 流式输出并支持 `@ExcelSensitive` 脱敏。
  - 导入采用**整批原子校验 + JSON 明细 + 临时批注下载**：存在行级错误则整批不入库，后端经 `ExcelFeedbackUtil` 生成标红批注 `.xlsx` 暂存（短 TTL + 操作人与租户归属校验），返回 `Result<ImportResultVO>`（含 `totalCount`/`successCount`/`failCount`/`errors[]`/`feedbackToken`），前端用 `AtengExcelFeedback` 展示明细并按需拉取批注文件。

---

## 6. 多关系型数据库适配与专属方言登记契约

- **多关系型数据库定位与驱动切换**：内核以 MySQL 8.x 与 PostgreSQL 15+/18 为双一等公民默认内置驱动，架构面向 Oracle、SQL Server、MariaDB、达梦、人大金仓、OpenGauss 等关系型数据库开放扩展；统一经 `${SOLID_DB_URL}`、可选 `${SOLID_DB_DRIVER:}` 与 `ateng.boot.flyway.vendor.*` 切换，禁止硬编码驱动或连接串拆段变量。
- **Flyway 方言独立迁移**：迁移脚本统一置 `db/migration/<domain>/{vendor}/`（单 `locations` 路径，如 `mysql/`、`postgresql/`），各 `{vendor}` 目录独立维护完整自洽的建表、种子与增量脚本且版本号/文件名严格对称，不设伪通用的 `common/` 目录。
- **业务 SQL 务实原则（优先标准，允许方言，写了必记）**：
  - 持久层 0/1 开关列（`TINYINT`/`SMALLINT` 等）在 ORM Entity 统一映射 `Integer`（对外 DTO/VO 保持 `Boolean`）；常规查询优先写标准 ANSI SQL（如 Java 侧拼通配符 + `LIKE #{...} ESCAPE '!'`、下划线列别名、MyBatis-Plus 自动分页）；
  - **不强制所有业务 SQL 100% 通用**：遇性能、JSON、Upsert、复杂聚合等确需特定数据库方言时**允许使用**，但必须同步执行两项登记：① 代码上方标注统一检索注释 `// @db-dialect(<vendor>): <简述>`；② 登记至后端 `docs/specs/database-and-flyway-spec.md` 第 6 节《数据库方言登记清单》，保障未来换库可一键检索改造。
- **跨库运行态边界**：字符串大小写与排序规则遵循目标库原生行为（除 `email` 应用层小写归一与保留角色校验）；非 MySQL 数据库通常不支持 `createDatabaseIfNotExist` 自动建库，部署前需手工建库；审计异常脱敏按目标库补齐驱动包前缀。
