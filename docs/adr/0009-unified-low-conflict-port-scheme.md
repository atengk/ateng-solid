# ADR-0009: 全端统一低冲突三层偏移端口段规范 (`28xxx / 29xxx / 30xxx`)

- **状态**：`Accepted`
- **日期**：`2026-11-29`
- **作者**：`Ateng`
- **关联模块**：`ateng-solid` 全工作区、`ateng-solid-server`（单体 + `ateng-solid-cloud/*`）、`ateng-solid-admin-web`、规划中多端与 `ext-*`/`biz-*`（[`contracts.md`](../agents/contracts.md) · [`ateng-solid-server/docs/adr/0007`](./../../ateng-solid-server/docs/adr/0007-observability-and-actuator-governance.md) · [`ateng-solid-server/docs/adr/0008`](./../../ateng-solid-server/docs/adr/0008-cloud-shells-runtime-and-security-convergence.md)）

---

## 1. 背景与冲突痛点

框架初期（`Spec 1 ~ Spec 5`）各端沿用了技术栈常规默认端口：`admin-web` 使用 `5173`、单体 `bootstrap` 与网关 `cloud-gateway` 使用 `8080`、单体生产管理口 `8081`、微服务管理口 `18080/19100/19200`、`cloud-auth` 使用 `9100`、`cloud-system` 使用 `9200`、Dubbo Triple 使用 `50051`。在本地多项目并行开发及宿主机运维环境下，上述默认端口存在明显高冲突与环境隐患：

1. **高频通用开发与中间件撞口**：`5173`（Vite 默认口）、`8080`（Tomcat / Spring Boot / 各类本地代理）、`8081`（Nexus / 本地监控代理）、`9100`（Prometheus Node Exporter）、`9200`（Elasticsearch）极易与开发者本机其它服务冲突。
2. **操作系统动态端口与 Hyper-V 保留段冲突**：`50051` 同时命中 Linux 默认临时端口范围（`32768–60999`）以及 Windows NAT / Hyper-V 常见动态保留端口段（`49152–65535` 等），在容器或 Windows 宿主机重启后易出现 `Address already in use` / 权限绑定失败。
3. **单体环境变量命名割裂**：微服务三壳均统一使用 `${SOLID_*_PORT:...}` 占位并支持脱壳引擎随前缀重命名，而单体 `bootstrap` 原仅硬编码 `server.port: 8080`、`scripts/server.sh` 读取通用 `SERVER_PORT`，不利于统一收敛与白标脱壳。

---

## 2. 核心决策（三层偏移端口段规范）

### 2.1 全端默认端口全景矩阵（统一收敛于 `10000 ~ 31999` 安全区间）

避开 `0 ~ 10000` 常见系统/中间件高频默认端口，同时避开 `32768 ~ 65535` 常见操作系统临时端口与 Hyper-V 保留端口区间，采用以 **`28xxx` 为起点、千位按端层/平面规则偏移** 的全端统一编码规则：

| 端 / 启动壳 / 扩展槽 | 业务 / 开发口 | `prod` 管理口（`+1000`） | Dubbo Triple RPC（`+2000`） | 环境变量名与默认值 |
| :--- | :---: | :---: | :---: | :--- |
| **`ateng-solid-admin-web`** | **`28000`**（`dev` & `preview`） | - | - | `VITE_PORT=28000`；代理目标 `VITE_PROXY_TARGET=http://127.0.0.1:28100` |
| **`ateng-solid-admin-web-vben`** | **`28001`**（`dev` & `preview`） | - | - | `VITE_PORT=28001`；代理目标 `VITE_PROXY_TARGET=http://127.0.0.1:28100` |
| **`ateng-solid-mp`**（H5 预览 / E2E） | **`28002`**（`dev:h5` & `preview`） | - | - | `VITE_PORT=28002`；代理目标 `/app` ➔ `http://127.0.0.1:28100` |
| **`ateng-solid-desktop`**（Tauri v2 Vite Dev） | **`28003`**（`dev` & `strictPort`） | - | - | `VITE_PORT=28003`；开发期同源 `/admin` 代理 ➔ `http://127.0.0.1:28100`（生产走 Rust 原生 HTTP） |
| **`ateng-solid-portal-web`**（第六阶段规划，React Router v8 SSR） | **`28004`**（`dev` / `start` / 容器映射） | - | - | `PORT` / `VITE_PORT=28004`；内网回源 `API_UPSTREAM=http://127.0.0.1:28100` |
| *未来前端端（预留）* | `28005 ~ 28099` | - | - | `VITE_PORT` / `PORT` |
| **`ateng-solid-bootstrap`**（单体） | **`28100`** | **`29100`** | - | `${SOLID_SERVER_PORT:28100}`（脚本兼容 `SERVER_PORT`）、`${SOLID_MANAGEMENT_PORT:29100}` |
| **`ateng-solid-cloud-gateway`** | **`28100`** | **`29100`** | - | `${SOLID_GATEWAY_PORT:28100}`、`${SOLID_GATEWAY_MANAGEMENT_PORT:29100}` |
| **`ateng-solid-cloud-auth`** | **`28101`** | **`29101`** | *预留 `30101`* | `${SOLID_AUTH_PORT:28101}`、`${SOLID_AUTH_MANAGEMENT_PORT:29101}` |
| **`ateng-solid-cloud-system`** | **`28102`** | **`29102`** | **`30102`** | `${SOLID_SYSTEM_PORT:28102}`、`${SOLID_SYSTEM_MANAGEMENT_PORT:29102}`、`${SOLID_DUBBO_PORT:30102}` |
| *未来扩展域（`ext-*` / `biz-*` 微服务 `i >= 10`）* | `28110 ~ 28199` | `29110 ~ 29199` | `30110 ~ 30199` | `SOLID_<DOMAIN>_{PORT,MANAGEMENT_PORT,DUBBO_PORT}` |

### 2.2 四项强制协同约定

1. **单体与网关继续对称共用 `28100`（管理口对称 `29100`）**：单机二选一启动切换时，[`ateng-solid-admin-web`](../../ateng-solid-admin-web/vite.config.ts) 保持零修改即可无缝接入单体或微服务；若确需单机并行起两套形态，由用户按需通过 `--port` / 环境变量临时覆盖。
2. **`dev` / `preview` 端口一致性与 CORS 参数化**：
   - 前端 `vite.config.ts` 中 `server` 与 `preview` 共享同一端口 `Number(env.VITE_PORT || 28000)` 与 `/admin` 代理目标 `http://127.0.0.1:28100`；
   - 后端单体与网关 `application-dev.yml` 的 `CORS` 白名单参数化为 `http://localhost:${SOLID_DEV_WEB_PORT:28000}` 与 `http://127.0.0.1:${SOLID_DEV_WEB_PORT:28000}`（`prod` 保持 Fail-Closed 不受影响）。
3. **单体端口环境变量收口为 `SOLID_SERVER_PORT`（向下兼容 `SERVER_PORT`）**：`ateng-solid-bootstrap/src/main/resources/application.yml` 收口为 `server.port: ${SOLID_SERVER_PORT:28100}`；`scripts/server.sh` 与 `scripts/solid.sh` 按 `--port > SOLID_SERVER_PORT > SERVER_PORT > 28100` 优先级解析，兼顾新项目前缀统一与存量调用兼容性。
4. **`test` Profile 保持随机隔离**：各后端模块 `application-test.yml` 继续保留 `server.port: 0`、`dubbo.protocol.port: -1`，防止并行/CI 测试抢占固定端口。

---

## 3. 与既有 ADR 的演进与兼容性声明

- **对后端 `ADR-0007`（原 `8080/8081`）与 `ADR-0008`（原 `8080/9100/9200/18080/19100/19200/50051`）的增量替代**：本决策自 `2026-11-29` 起正式将默认端口矩阵演进为上述三层偏移体系，已在后端 `ADR-0007`、`ADR-0008` 与 `ateng-solid-bootstrap/CONTEXT.md` 同步加注演进说明；此前 `Spec 1 ~ Spec 5` 运行机理、双端口物理隔离、安全拦截与双模路由契约 100% 保持不变。
- **`2026-11-29` 双管理端演进注记（[`ADR-0010`](./0010-dual-admin-web-vben-architecture.md)）**：随着 VBen 生态版管理后台 `ateng-solid-admin-web-vben` 规划落地，正式从原 `28001 ~ 28099` 预留号段中划出 **`28001`** 作为其固定默认端口（`dev` & `preview` 一致），剩余未来前端端预留区间调整为 `28002 ~ 28099`。双管理端（`28000` 与 `28001`）通过各自 Vite 同源 `/admin` 代理复用 `28100` 后端入口，支持同机并行联调且无需修改后端 CORS 白名单。
- **`2026-12-24` 小程序端演进注记（[`ADR-0013`](./0013-mobile-mini-program-and-c-end-extension-architecture.md)）**：随着移动端小程序 `ateng-solid-mp` 完成架构定调，正式从前端预留号段中划出 **`28002`** 作为其 H5 开发预览与 `e2e/` 黑盒验收固定端口（Vite `/app` 同源代理指向 `28100`），剩余未来前端端预留区间收口为 `28003 ~ 28099`。
- **`2026-12-26` 原生 App 端演进注记（[`ADR-0014`](./0014-cross-platform-native-app-architecture.md)）**：已落地的跨平台原生 App 仓 `ateng-solid-app`（Flutter Android + iOS 双原生端，不含 Flutter Web）通过原生客户端直连 `28100` 后端入口（Android 模拟器 `10.0.2.2:28100` / 真机 `adb reverse` / iOS 模拟器 `127.0.0.1:28100`），不启动本地 Web Dev Server，**明确不占用 `28003` 端口**。
- **`2026-12-29` 跨平台桌面端演进注记（[`ADR-0015`](./0015-cross-platform-desktop-and-companion-architecture.md)）**：已落地的 Tauri v2 桌面端独立子仓 `ateng-solid-desktop` 开发期强依赖固定本地 Vite `build.devUrl`（设 `strictPort: true`），划拨 **`28003`** 作为其开发端口（开发期经 Vite 同源 `/admin` 代理指向 `28100`，生产走 Rust 原生 HTTP 绕开 WebView CORS）。
- **`2026-12-31` 企业门户端演进注记（[`ADR-0016`](./0016-enterprise-portal-react-ssr-and-cms-architecture.md)）**：第六阶段规划的 React 19 + React Router v8 SSR 企业门户独立子仓 `ateng-solid-portal-web` 按落地顺位紧凑划拨 **`28004`**（本地 `dev`、生产预演 `start` 与容器宿主机映射三态一致，容器内统一监听 `8080`，通过薄 Server 内置 `Scoped Portal Proxy` 与 `API_UPSTREAM` 同源回源 `28100` 保持后端 CORS 零松动），剩余未来前端端预留区间收口为 **`28005 ~ 28099`**（95 端口）。

---

## 4. 备选方案与权衡

| 备选方案 | 放弃原因 |
| :--- | :--- |
| 保留 `5173` 与 `50051`、仅替换 `8080/9100/9200` | 无法解决开发期高发的 Vite 默认端口撞车及 Windows/Linux 动态端口段保留导致的 `50051` 绑定失败 |
| 采用 `18xxx / 28xxx / 38xxx` 等更小基址 | 仍处于较多开发代理习惯占用区间，且不具备统一 `280xx`/`281xx` 前端/后端紧邻排布的紧凑性 |
| 为单体与微服务网关分配不同默认端口（如 `28100` vs `28200`） | 打破 `admin-web` 零修改无缝切换双态的核心契约，每次切后端模式均需改动前端环境变量 |
| 本次同步扩展 `scripts/customize` 自定义 `--base-port` | 会扩大单仓定制引擎契约与测试用例变更面；先固化 `ADR-0009` 位移公式，待确有诉求再增量拓展 |
