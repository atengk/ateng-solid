# ADR-0012: 跨三仓极简容器交付与双仓镜像发版规范

- **状态**：`Accepted`（`2027-01-01` 随 [`Spec 14B`](../specs/phase6-spec14b-portal-web-repo-and-ssr-chassis.md)/[`Spec 14D`](../specs/phase6-spec14d-workspace-e2e-and-customize.md) 正式落地第 4 个容器化业务子仓 `ateng-solid-portal-web`；`2027-01-02` 随 `v1.2.0` 全仓统一发版增补 `ateng-solid-mp`（H5）宿主机 Nginx 静态托管 + SSH 原子部署模式、8 仓统一版本协同发版与 CI 发版期注入外部后端基址中立边界）
- **日期**：`2026-12-01`（修订：`2027-01-02`）
- **作者**：`Ateng`
- **关联模块**：[`ateng-solid-server`](../../ateng-solid-server/README.md)、[`ateng-solid-admin-web`](../../ateng-solid-admin-web/README.md)、[`ateng-solid-admin-web-vben`](../../ateng-solid-admin-web-vben/README.md)、[`ateng-solid-portal-web`](../../ateng-solid-portal-web/README.md)、[`ateng-solid-mp`](../../ateng-solid-mp/README.md)、[`ateng-solid-app`](../../ateng-solid-app/README.md)、[`ateng-solid-desktop`](../../ateng-solid-desktop/README.md)（[`ADR-0001`](./0001-polyrepo-workspace-and-contract-sync.md) · [`ADR-0009`](./0009-unified-low-conflict-port-scheme.md) · [`ADR-0010`](./0010-dual-admin-web-vben-architecture.md) · [`ADR-0013`](./0013-mobile-mini-program-and-c-end-extension-architecture.md) · [`ADR-0014`](./0014-cross-platform-native-app-architecture.md) · [`ADR-0015`](./0015-cross-platform-desktop-and-companion-architecture.md) · [`ADR-0016`](./0016-enterprise-portal-react-ssr-and-cms-architecture.md)）

---

## 1. 背景与约束

`ateng-solid` 三大业务子仓（后端双装配服务与双轨管理端）已完成本地脚本启停（`scripts/solid.sh` / `server.sh` / `cloud.sh`），但在跨机器体验与正式发版交付阶段缺少统一、低认知负担的容器构建与编排基线，且既有三个子仓的 `.github/workflows/release.yml` 仅探测根目录 `Dockerfile`（VBen 仓尚未接入容器推送且遗留失效的 `scripts/deploy/Dockerfile`）。结合工作区拓扑，本次收敛需同时满足五项约束：

1. **根目录零部署文件**：`Dockerfile`、Nginx 模板与 Docker Compose 编排文件不得堆放在各仓库根目录。
2. **极简可启动与单应用交付边界**：对齐 `deploy-templates` 设计原则，各子仓编排仅治理应用本身，不捆绑 MySQL、Redis、Nacos 或 S3 等有状态中间件容器；外部依赖统一通过 `.env` 注入。
3. **后端同源四壳统一构建**：`ateng-solid-server` 共存单体 `bootstrap` 与 Cloud 微服务三壳（`gateway` / `auth` / `system`），需避免维护 4 份重复 `Dockerfile`。
4. **容器开箱同源联调**：两套前端默认走同源 `/admin/**` 请求，单应用容器启动后需直接通过环境变量打通向后端的反向代理。
5. **双仓发布与国内拉取兼容**：GitHub Release 推送权威主源 GHCR 后，须支持非阻断同步至阿里云 ACR 个人版，受限其仅支持两级路径（`<registry>/<namespace>/<repo>`）的约束。

---

## 2. 核心决策

### 2.1 标准化目录布局（根目录零部署文件）

三个子仓统一采用与 `deploy-templates` 同构的 `deploy/{docker,compose}/` 布局（仅根目录保留 Docker 上下文必需的 `.dockerignore`）：

```text
<subrepo>/
├── .dockerignore
└── deploy/
    ├── docker/
    │   ├── Dockerfile                 # 极简源码构建
    │   └── default.conf.template      # 仅两前端仓：Nginx 环境变量模板
    └── compose/
        ├── compose.yaml               # Docker Compose V2 标准命名（后端为单体壳）
        ├── compose.cloud.yaml         # 仅后端仓：Cloud 微服务三壳独立编排
        └── .env.example               # 零明文占位模板
```

### 2.2 复用自建基础运行镜像底座

- 后端运行阶段统一基于 `ghcr.io/atengk/openjdk21-jre:21-bookworm`（预置 Temurin 21 JRE、非 root `10001:10001`、`tini`、`curl`、中文区域与图形验证码/Excel 所需中文字体）。
- 前端运行阶段统一基于 `ghcr.io/atengk/nginx-unprivileged:1.30-alpine`（非 root `101:101`、端口 `8080`、时区与非特权目录）。
- 所有 `Dockerfile` 与 `compose*.yaml` 均暴露 `BASE_IMAGE_REGISTRY`、`BASE_JRE_IMAGE` / `BASE_NGINX_IMAGE`、`MAVEN_MIRROR_URL` / `PNPM_REGISTRY` 与 `APP_IMAGE` 覆盖参数，无需改动源文件即可一键切换阿里云 ACR 成都加速镜像源（`registry.cn-chengdu.aliyuncs.com/atengk/...`）。

### 2.3 后端参数化单文件构建与双态 Compose 分离

- **单份参数化 `Dockerfile`**：通过 `MODULE_PATH`（默认 `ateng-solid-bootstrap`）、`APP_PORT`（默认 `28100`）、`MANAGEMENT_PORT`（默认 `29100`）覆盖全部 4 个启动壳，运行阶段固定激活 `SPRING_PROFILES_ACTIVE=prod`（全环境变量 `${SOLID_*}` 驱动），`HEALTHCHECK` 探测本机 `127.0.0.1:${MANAGEMENT_PORT}/actuator/health/readiness`。
- **双编排文件隔离 `28100` 冲突**：依据 [`ADR-0009`](./0009-unified-low-conflict-port-scheme.md)，单体壳与 Cloud 网关默认对称占用 `28100`，故拆分为 `compose.yaml`（默认单体）与 `compose.cloud.yaml`（按 `system -> auth -> gateway` 健康依赖序拉起三壳），无需记忆 `--profile` 参数即可分别独立启停。

### 2.4 前端模板化 Nginx 同源代理

- 两套前端 `deploy/docker/default.conf.template` 利用官方 `nginx` 入口脚本内置 `envsubst` 机制，配合 `NGINX_ENVSUBST_FILTER=^API_UPSTREAM$`，开箱反向代理 `/admin/`（120s 超时匹配批量导入契约）与 `/storage/local/download` 至 `${API_UPSTREAM}`，`client_max_body_size` 设为 `15m`。
- 镜像内 `API_UPSTREAM` 默认设为 IP 字面量 `http://127.0.0.1:28100`（防止无上游 DNS 时 Nginx 启动失败）；`compose.yaml` 中预设 `extra_hosts: ["host.docker.internal:host-gateway"]` 与 `API_UPSTREAM=http://host.docker.internal:28100`，分别映射宿主机端口 `28000` 与 `28001`。

### 2.5 GHCR 主源与阿里云 ACR 个人版非阻断双仓同步

- 三仓 `.github/workflows/release.yml` 统一基于 `deploy/docker/Dockerfile` 构建推送 `linux/amd64,linux/arm64` 双架构清单至权威主源 `ghcr.io/<owner>/<repo>`，显式关闭 `provenance: false` 与 `sbom: false` 以兼容阿里云 ACR 个人版清单校验。
- 为满足阿里云 ACR 个人版两级命名路径要求，后端 `publish-docker` 拆分为 4 个独立两级镜像仓库：`ateng-solid-server`（单体）、`ateng-solid-cloud-gateway`、`ateng-solid-cloud-auth`、`ateng-solid-cloud-system`；双前端分别为 `ateng-solid-admin-web` 与 `ateng-solid-admin-web-vben`。
- 三仓均新增非阻断 `mirror-acr-images` 作业（`continue-on-error: true`），读取仓库 Variables（`ACR_REGISTRY`、`ACR_NAMESPACE`）与 Secrets（`ACR_USERNAME`、`ACR_PASSWORD`），使用经 SHA-256 校验的 `crane v0.22.1` 按不可变 Digest 零重编同步双架构清单；未配置 ACR 凭据或跨区同步异常时自动跳过或降级，绝不阻断 GHCR 主发布与 GitHub Release。

### 2.6 根仓全栈聚合部署包与发版后 SSH 自动更新闭环

- **单目录聚合编排**：在根工作区 [`deploy/compose/`](../../deploy/compose/compose.yaml) 收敛全栈聚合编排（保持根目录零部署文件，遵循单应用交付边界不捆绑中间件）：
  - [`compose.yaml`](../../deploy/compose/compose.yaml)：面向单体 + 双前端（`server` + `admin-web` + `admin-web-vben`），默认拉取阿里云 ACR 成都镜像源，双前端通过容器内网 `http://server:28100` 反向代理后端；为 4G 云主机预设保守 `JAVA_TOOL_OPTIONS`（`-Xms256m -Xmx512m`）、具名日志卷与滚动日志上限。
  - [`compose.cloud.yaml`](../../deploy/compose/compose.cloud.yaml)：提供 Cloud 微服务三壳（`system` -> `auth` -> `gateway`）+ 双前端的备用编排，双前端指向 `http://gateway:28100`，与单体编排按 `DEPLOY_MODE`（`monolith | cloud`）二选一运行。
  - [`deploy.sh`](../../deploy/compose/deploy.sh)：容器全生命周期管理脚本，统一提供 `start` / `stop` / `restart` / `down` / `update` / `switch` / `status` / `logs` / `pull` / `prune` 子命令；更新单个前端容器时使用 `--no-deps` 不影响后端进程，切换或更新后端时自动停止对端残留容器释放 `28100` 端口并自动移除无网卡残缺容器以便干净重建，同时支持不修改 `.env` 的临时 `switch` 验证。
- **发版联动 SSH 自动更新**：在三仓 `.github/workflows/release.yml` 的 `mirror-acr-images` 显式输出 `outputs.synced`，并在其后新增非阻断 `deploy-server` 作业：仅当正式发版（`is_prerelease != 'true'`）且 `mirror-acr-images.outputs.synced == 'true'` 时，读取仓库 Secrets（`SSH_HOST`、`SSH_PORT`、`SSH_USER`、`SSH_PRIVATE_KEY`）与可选 Variable（`DEPLOY_DIR`，默认 `/data/ateng-solid`），通过系统原生 `ssh` 在远端优先执行 `${DEPLOY_DIR}/deploy.sh update <backend|admin-web|admin-web-vben>`（并向后兼容旧版 `${DEPLOY_DIR}/update.sh <target>`）。

### 2.7 第六阶段企业门户端非 root Node 22 SSR 容器、Profile 守卫与双跳代理契约（`2027-01-01` 正式落地 · [`ADR-0016`](./0016-enterprise-portal-react-ssr-and-cms-architecture.md) · [`Spec 14D`](../specs/phase6-spec14d-workspace-e2e-and-customize.md)）

- **单进程非 root Node 22 SSR 形态**：`ateng-solid-portal-web` 需在运行期实时渲染多租户动态 CMS 首屏 HTML，不能复用纯静态 `nginx-unprivileged`，沿用 `deploy/{docker,compose}/` 根目录零部署文件布局与容器内端口 **`8080`**（宿主机映射 `${PORTAL_WEB_PORT:-28004}:8080`）；运行阶段直接参数化官方 **`${BASE_IMAGE_REGISTRY}/library/node:22-alpine`**（Dockerfile 内建非 root `uid 1001`、`pnpm deploy --prod`、`NODE_OPTIONS=--max-old-space-size=256`、`init: true`、Node 原生 `fetch` 探活 `/healthz` 零 `curl`/`wget`，零新增外部基础运行镜像仓维护面）。
- **双仓双架构、根仓 Compose `profiles: ["portal"]` 按需启停与 `deploy.sh` Profile 守卫**：GHCR（`ghcr.io/<owner>/ateng-solid-portal-web`）与阿里云 ACR（`registry.cn-chengdu.aliyuncs.com/<ns>/ateng-solid-portal-web`）100% 沿用 `provenance: false` / `sbom: false` 与 `crane v0.22.1` 同步规范，纳入 4 仓 `.github/workflows/release.yml` 发版后自动更新闭环；根仓 `deploy/compose/{compose.yaml,compose.cloud.yaml}` 中将 `portal-web` 置于 **`profiles: ["portal"]`** 按需启用（对齐 `ADR-0005` `ext-portal.enabled=false` 默认关闭与 4G 云主机预算，通过 `.env` 配置 `SOLID_EXT_PORTAL_ENABLED=true` 与 `COMPOSE_PROFILES=portal` 激活）；[`deploy/compose/deploy.sh`](../../deploy/compose/deploy.sh) 显式解析 `.env` 及环境变量中的 `COMPOSE_PROFILES`，当 `portal` Profile 未激活时，执行 `deploy.sh update portal-web` 静默输出提示并退出 `0`，彻底防止远端发版 SSH 绕过 Profile 误拉起未启用容器。
- **双跳反代真实 IP 配置契约**：`deploy/compose/.env.example` 与 [`ateng-solid-portal-web/docs/deployment.md`](../../ateng-solid-portal-web/docs/deployment.md) 明确外层 HTTPS 反代（Nginx/Caddy）➔ `portal-web`（`PORTAL_TRUST_PROXY` 指向外层反代）➔ 后端双跳链路的真实访客 IP 限流基线（Cloud 网关配置 `SOLID_GATEWAY_TRUSTED_PROXY_COUNT=2`，单体将反代与 Docker 网桥 CIDR 纳入 `SOLID_TRUSTED_PROXIES`），防止匿名留资共享容器 IP 误触限流；同时提供默认留空的受控运行期白名单 `PORTAL_CSP_IMG_ORIGINS`，仅在纯 HTTP 对象存储演示场景下精确追加 `img-src` 来源而不放宽全局 `http:` 基线。

### 2.8 移动端 H5 静态托管闭环、8 仓统一版本协同与开源中立边界（`2027-01-02` 修订）

- **`ateng-solid-mp`（H5）宿主机静态托管与 SSH 原子更新**：恪守 [`ADR-0013`](./0013-mobile-mini-program-and-c-end-extension-architecture.md) 不为 `mp` 新增生产 Docker 镜像的轻量化原则，以零新增容器与零额外常驻内存的方式支持 H5 在云主机部署与自动更新——在根仓聚合交付包增配 [`deploy/compose/deploy-mp-h5.sh`](../../deploy/compose/deploy-mp-h5.sh)（防路径穿越校验 + `releases/<tag>` 隔离解压 + `current` 原子软链切换 + 历史版本滚动清理），由宿主机 Nginx 监听 `28002`（`ADR-0009`）静态托管并同源反代 `/app/` 与 `/storage/local/download` 至后端；`ateng-solid-mp/.github/workflows/release.yml` 正式发版时通过非阻断 `deploy-server` 作业经 SSH 流式推送 `ateng-solid-mp-h5-<tag>.tar.gz` 完成无停机刷新。
- **8 仓统一 SemVer 协同发版顺位**：全工作区 8 个仓库（7 业务子仓 + 根仓）维持统一语义化版本号与分批依赖顺位——先发核心服务与双管理端（`server` ➔ `admin-web` + `admin-web-vben`），待云端数据库迁移与治理面验证就绪后再发外围四端（`portal-web` + `mp` + `app` + `desktop`），最后由根仓 `ateng-solid` 打同版本标签收口（详见 [`scripts/README.md`](../../scripts/README.md) 第 6.2 节 Runbook）。
- **发版期注入外部后端地址，严守开源源码中立**：面向公网或私有云体验环境为 `mp`（微信小程序产物）、`app`（Android/iOS）、`desktop`（Tauri 原生安装包）预置默认后端基址时，一律通过各子仓 GitHub Actions Repository Variables（`MP_API_BASE_URL`、`APP_API_BASE_URL`、`DESKTOP_DEFAULT_API_BASE_URL`、`DESKTOP_DEFAULT_WEB_ADMIN_URL`）或容器部署 `.env`（`API_UPSTREAM`）在构建/运行期注入；严禁将私有服务器 IP 或域名写入受 Git 跟踪的 `.env.development`、`.env.example` 或源码常量，防止污染本地 `scripts/solid.sh`、`e2e/` 离线双驱动测试及下游白标脱壳产物。

---

## 3. 备选方案与权衡

| 备选方案 | 放弃原因 |
| :--- | :--- |
| **将 `Dockerfile` / `compose.yaml` 置于各仓根目录** | 污染工程顶层视图，且与后端既有 `deploy/nacos/` 分层习惯不一致 |
| **为后端 4 个启动壳编写 4 份独立 `Dockerfile`** | 构建逻辑高度一致，重复维护 4 份文件极易产生参数与底座漂移 |
| **在后端拆单仓库 `ateng-solid-server` 并用 Tag 后缀区分四壳** | 同一 `latest` 无法表达不同启动壳，容器编排与 K8s `image:` 引用易混淆；独立两级仓库更清晰且兼容 ACR 个人版 |
| **使用 `Dockerfile.artifact`（依赖外部预编译）作为唯一入口** | 要求用户在本地或流水线先准备完整构建链，无法满足零工具链拉码即编的极简诉求 |
| **在 `compose.yaml` 内捆绑 MySQL / Redis / Nacos 容器** | 违背单应用交付边界，极易与开发者本机既有中间件端口、持久化卷与初始化脚本冲突 |

---

## 4. 后果与影响

- **正面收益**：三仓容器化目录结构、运行时端口约定与双仓发版流完全一致；根仓与各业务仓 `CONTEXT.md` 保持纯业务领域语义不受运维实现细节污染；`ateng-solid-admin-web-vben` 同步清除了 `scripts/deploy`、`scripts/turbo-run`、`commitlint-config`、`.gitconfig`、`.node-version` 及残留死配置。
- **使用前提与约束**：
  - `dev` 联调期若后端 `pom.xml` 仍引用未发布的 `-SNAPSHOT` 底座或自研前端仍引用本地 `.yalc` 包，容器内无法访问宿主机本地 Maven 仓，源码构建仅面向依赖已锁定正式版的分支或正式发版标签；
  - 开启阿里云 ACR 自动同步前，需在目标仓库 GitHub Settings 配置 `ACR_REGISTRY`、`ACR_NAMESPACE`（Variables）与 `ACR_USERNAME`、`ACR_PASSWORD`（Secrets），并在 ACR 控制台提前创建对应公开镜像仓库；
  - 启用发版后服务器自动更新前，需在目标子仓配置 `SSH_HOST`、`SSH_PORT`、`SSH_USER`、`SSH_PRIVATE_KEY`（Secrets）与可选 `DEPLOY_DIR`（Variable，默认 `/data/ateng-solid`），并在服务器对应目录部署 `deploy/compose/*`、完成 `.env` 配置及赋予 `deploy.sh` 可执行权限。
