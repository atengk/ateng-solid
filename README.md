# ateng-solid

> **面向对象企业级场景的开源全栈上层应用框架与多端聚合工作区（Polyrepo Workspace）** —— 基于完全独立通用的 [`ateng-boot`](https://github.com/atengk/ateng-boot)、[`ateng-cloud`](https://github.com/atengk/ateng-cloud) 与 [`ateng-ui`](https://github.com/atengk/ateng-ui) 基础设施底座构建，后端同源双装配“单体壳 + 微服务三壳”，前端提供自研极简与 VBen 生态双轨管理后台，原生面向 AI 协同开发与极简容器交付。

[![Workspace CI](https://github.com/atengk/ateng-solid/actions/workflows/ci.yml/badge.svg)](https://github.com/atengk/ateng-solid/actions/workflows/ci.yml)
[![Release](https://img.shields.io/github/v/release/atengk/ateng-solid?style=flat-square&color=blue)](https://github.com/atengk/ateng-solid/releases)
[![Java](https://img.shields.io/badge/JDK-21%20LTS-orange.svg?style=flat-square)](https://www.oracle.com/java/)
[![Spring Boot](https://img.shields.io/badge/Spring%20Boot-3.3-brightgreen.svg?style=flat-square)](https://spring.io/projects/spring-boot)
[![Vue](https://img.shields.io/badge/Vue-3.5+-42b883.svg?style=flat-square)](https://vuejs.org/)
[![TypeScript](https://img.shields.io/badge/TypeScript-Strict-3178c6.svg?style=flat-square)](https://www.typescriptlang.org/)
[![AI-Ready](https://img.shields.io/badge/AI--Ready-llms.txt-00b4d8.svg?style=flat-square)](./llms.txt)
[![License](https://img.shields.io/badge/License-Apache%202.0-blue.svg?style=flat-square)](./LICENSE)

---

## 为什么选择 `ateng-solid`

- **双生生态定位（Zero Workaround）**：既用真实业务场景实战检验并锤炼底层通用底座（遇底座缺口即下沉改造底座，绝不打上层临时补丁；`main` 分支强制锁定底座正式版），又沉淀为可直接面向行业二次开发的纯净企业级脚手架。
- **后端同源双装配（单体 / 微服务长期并存）**：5 个共享业务与安全核心模块同时装配单体宿主 `bootstrap` 与 `ateng-cloud` 微服务三壳（`gateway` / `auth` / `system`，基于 `gateway + nacos + dubbo`），对外暴露完全对称的 `/admin/**` 契约，前端零改造无缝切换。
- **双轨平行管理端（自研极简 / VBen 生态二选一）**：提供基于 `@atengk/*` + TailwindCSS v4（无 Preflight）的自研管理端 `ateng-solid-admin-web`（`28000`），以及基于 Vue Vben Admin v5 + `antdv-next` + VxeTable 的生态版管理端 `ateng-solid-admin-web-vben`（`28001`），两套管理端之间零共享源码包、消费同一份后端契约。
- **企业级安全、多租户与多数据库基线**：支持行级可开关多租户（`tenant_id BIGINT`，默认 `0`/`000000`）与租户套餐裁剪、5 级 `@DataScope` 数据权限、列表出界 `@FieldSensitive` 脱敏与详情内存真明文分离、`@FieldEncrypt` 盲索引加密、Fesod 500 行原子导入与标红批注导出、MySQL 8.4 / PostgreSQL 15+ 双一等公民 Flyway 迁移，以及物理隔离管理端口的可观测防线。
- **开箱白标脱壳与黑盒 E2E 闭环**：内置零依赖脚手架白标定制引擎与 AI 引导 Skill，一键脱壳改包名/品牌/主色/拓扑；根目录内置基于 Playwright + 只读 DB/Redis 探针的独立 [`e2e`](./e2e/README.md) 工程，支持双管理端、单体/Cloud 双态与多租户/验证码开关全矩阵验收。

```mermaid
flowchart TB
    subgraph Clients["多端前端层（零共享前端包）"]
        direction LR
        WEB1["ateng-solid-admin-web (:28000)<br/>Vue 3.5 + ateng-ui + Tailwind v4"]
        WEB2["ateng-solid-admin-web-vben (:28001)<br/>VBen v5 + antdv-next + VxeTable"]
        MP["ateng-solid-mp (:28002)<br/>UniApp Vue 3 + Wot UI v2"]
        APP["ateng-solid-app (Android / iOS 原生)<br/>Flutter + Riverpod + GoRouter + Dio"]
        DESKTOP["ateng-solid-desktop (:28003)<br/>Tauri v2 + React 19 + @base-ui/react"]
        PORTAL["ateng-solid-portal-web (:28004)<br/>React 19 + React Router v8 SSR (/portal/** 纯公开匿名)"]
    end

    subgraph Server["ateng-solid-server（同源双装配 · 对称 /admin/** 契约）"]
        direction LR
        MONO["单体壳：ateng-solid-bootstrap<br/>业务 :28100 · 管理 :29100"]
        CLOUD["Cloud 微服务三壳（gateway + nacos + dubbo）<br/>gateway :28100 -> auth :28101 / system :28102 (Triple :30102)"]
        CORE["5 模块共享核<br/>common · system-api · security · system · auth"]
        MONO --> CORE
        CLOUD --> CORE
    end

    subgraph Foundation["独立通用基础设施底座"]
        direction LR
        BOOT["ateng-boot (Spring Boot 3.3)"]
        BCLOUD["ateng-cloud (Gateway / Nacos / Dubbo)"]
        UI["ateng-ui (@atengk/core, vue, element-plus)"]
    end

    E2E["e2e 黑盒双驱动验收<br/>Playwright + /admin/** + 只读 DB/Redis 探针"]

    WEB1 -->|"/admin/** (satoken-admin + X-Tenant-Id)"| MONO
    WEB1 -->|"/admin/** (satoken-admin + X-Tenant-Id)"| CLOUD
    WEB2 -->|"/admin/** (satoken-admin + X-Tenant-Id)"| MONO
    WEB2 -->|"/admin/** (satoken-admin + X-Tenant-Id)"| CLOUD
    MP -->|"/app/** (satoken-app + X-Tenant-Id)"| MONO
    MP -->|"/app/** (satoken-app + X-Tenant-Id)"| CLOUD
    APP -->|"/app/** (satoken-app + X-Client-App-Id)"| MONO
    APP -->|"/app/** (satoken-app + X-Client-App-Id)"| CLOUD
    DESKTOP -->|"/admin/** (satoken-admin + X-Client-Device=DESKTOP)"| MONO
    DESKTOP -->|"/admin/** (satoken-admin + X-Client-Device=DESKTOP)"| CLOUD
    PORTAL -->|"/portal/** (纯公开匿名 · X-Portal-Host)"| MONO
    PORTAL -->|"/portal/** (纯公开匿名 · X-Portal-Host)"| CLOUD
    CORE --> BOOT
    CLOUD --> BCLOUD
    WEB1 --> UI
    E2E -.->|"全矩阵校验"| Clients
    E2E -.->|"零信任与双态对照"| Server
```

---

## 1. 仓库矩阵与双端选型

本工程采用松耦合的多仓库架构（Polyrepo），各子工程均为完全独立的 Git 仓库，支持**从根工作区联合协同**或**单开任意子仓独立开发与发布**：

### 1.1 工程矩阵

| 子工程目录 | 仓库链接 | 职责描述 | 技术基线 | 状态 |
| :--- | :--- | :--- | :--- | :--- |
| [`ateng-solid-server`](./ateng-solid-server) | [atengk/ateng-solid-server](https://github.com/atengk/ateng-solid-server) | 后端统一核心服务（5 模块共享业务与安全核 + `bootstrap` 单体壳 + `ateng-solid-cloud/{gateway,auth,system}` 微服务三壳 + 23 项官方可插拔扩展，共 42 个源码模块 / 44 个 Maven Reactor 单元；含双端口可观测防线与全量 ArchUnit 守卫） | Java 21 / Spring Boot 3.3 / `ateng-boot` + `ateng-cloud` / Maven（精确版本见 [pom.xml](./ateng-solid-server/pom.xml)） | 正式就绪（单体 + Cloud 双态） |
| [`ateng-solid-admin-web`](./ateng-solid-admin-web) | [atengk/ateng-solid-admin-web](https://github.com/atengk/ateng-solid-admin-web) | 管理后台 Web 前端（自研极简版，默认端口 `28000`） | Node 22+ / pnpm 11+ / Vue 3.5 / Vite / TS Strict / `ateng-ui` + TailwindCSS v4（精确版本见 [package.json](./ateng-solid-admin-web/package.json)） | 正式就绪 |
| [`ateng-solid-admin-web-vben`](./ateng-solid-admin-web-vben) | [atengk/ateng-solid-admin-web-vben](https://github.com/atengk/ateng-solid-admin-web-vben) | 管理后台 Web 前端（VBen 生态版，默认端口 `28001`） | Node 22+ / pnpm 11+ / Vue 3.5 / VBen v5 / `antdv-next` + VxeTable（精确版本见 [package.json](./ateng-solid-admin-web-vben/package.json)） | 正式就绪 |
| [`e2e`](./e2e/README.md) | 根工作区内置 | 全栈双驱动闭环黑盒验收工程（浏览器 + `/admin/**` + 只读 DB/Redis 探针） | Node.js / pnpm / Playwright TS / Vitest（精确版本见 [package.json](./e2e/package.json)） | 正式就绪 |
| [`ateng-solid-mp`](./ateng-solid-mp) | [atengk/ateng-solid-mp](https://github.com/atengk/ateng-solid-mp) | 移动端小程序与 H5 消费端（默认端口 `28002`，独占 `/app/**` + `satoken-app`） | Node 22+ / pnpm 11+ / UniApp Vue 3 / TS Strict / `@wot-ui/ui` v2 + UnoCSS（精确版本见 [package.json](./ateng-solid-mp/package.json)） | 正式就绪（`Spec 11C` / `Spec 11D` 已完成交付收口；微信开发者工具真机验证见人工签收清单） |
| [`ateng-solid-app`](./ateng-solid-app) | [atengk/ateng-solid-app](https://github.com/atengk/ateng-solid-app) | 跨平台原生 App 消费端（Android + iOS 双原生，复用 `/app/**` + `satoken-app` + `X-Client-App-Id`，不占 `28003`） | Flutter / Dart 3 / Riverpod / GoRouter / Dio（精确版本见 [pubspec.yaml](./ateng-solid-app/pubspec.yaml)） | 正式就绪（`Spec 12A ~ 12D` 工程交付收口；真机与双商店上架签收见 [`docs/deployment.md`](./ateng-solid-app/docs/deployment.md)） |
| [`ateng-solid-desktop`](./ateng-solid-desktop) | [atengk/ateng-solid-desktop](https://github.com/atengk/ateng-solid-desktop) | B 端跨平台企业员工桌面效率工作台（默认开发端口 `28003`，URL Scheme `solid-desktop://`，复用 `/admin/**` + `satoken-admin` + `X-Client-Device=DESKTOP`） | Tauri v2 (Rust) / React 19 / `@base-ui/react` / Tailwind v4（精确版本见 [package.json](./ateng-solid-desktop/package.json) 与 [Cargo.toml](./ateng-solid-desktop/src-tauri/Cargo.toml)） | 正式就绪（`Spec 13A ~ 13E` 工程交付与 1:1 文档收口；三平台打包签名与真机签收见 [`docs/deployment.md`](./ateng-solid-desktop/docs/deployment.md)） |
| [`ateng-solid-portal-web`](./ateng-solid-portal-web) | [atengk/ateng-solid-portal-web](https://github.com/atengk/ateng-solid-portal-web) | 对外企业官网与多租户 CMS 内容门户（默认端口 `28004` / 容器 `8080`，纯公开匿名 `/portal/**`，零登录态，配套后端 `ext-portal`） | Node 22+ / pnpm 11+ / React 19 / React Router v8 SSR / Express 5 / `@base-ui/react` / Tailwind v4（精确版本见 [package.json](./ateng-solid-portal-web/package.json)） | 正式就绪（`Spec 14A ~ 14D` 工程交付与 1:1 文档收口；生产双跳反代与公网 SEO 签收见 [`docs/deployment.md`](./ateng-solid-portal-web/docs/deployment.md)） |

### 1.2 双前端与双后端选型速览

| 选型维度 | 选项 A（轻量极简） | 选项 B（分布式 / 生态） | 切换与兼容说明 |
| :--- | :--- | :--- | :--- |
| **后端运行时** | **单体壳 (`ateng-solid-bootstrap`)**：单进程打包部署，`28100` 业务 + `29100` 管理端口 | **微服务三壳 (`ateng-solid-cloud/*`)**：`gateway (28100)` + `auth (28101)` + `system (28102)` + Triple `30102` + `Nacos` | 共享同一套核心源码与库表，前端零改动直连 `28100` 入口即可切换 |
| **管理后台前端** | **[`ateng-solid-admin-web`](./ateng-solid-admin-web/README.md)**（`28000`）：`ateng-ui` + Element Plus + Tailwind v4，结构轻巧、无冗余层、深度配套 `ateng-ui` 底座 | **[`ateng-solid-admin-web-vben`](./ateng-solid-admin-web-vben/README.md)**（`28001`）：`Vue Vben Admin v5` + `antdv-next` + VxeTable，生态组件丰富、契合 VBen 习惯 | 两端对齐同一 `/admin/**` 契约与双向菜单图标，同浏览器并行互不干扰 |

---

## 2. 极速上手 (Quick Start)

### 环境基线

- **容器部署**：Docker Engine 24+ 与 Docker Compose V2；外部准备 MySQL 8.4 LTS / PostgreSQL 15+、Redis 8.x、S3 兼容对象存储（如 MinIO / RustFS / OSS），Cloud 微服务模式额外需要 Nacos 2.x/3.x。
- **源码二次开发**：OpenJDK 21 LTS（启用虚拟线程）+ Apache Maven 3.9+；Node.js v22+ + pnpm 11+（多库方言与配置细节见 [`database-and-flyway-spec.md`](./ateng-solid-server/docs/specs/database-and-flyway-spec.md)）。

### 方式一：Docker Compose 容器快速部署（推荐体验与服务器交付）

根工作区在 [`deploy/compose/`](./deploy/compose/compose.yaml) 提供面向服务器单目录（推荐 `/data/ateng-solid/`）的全栈聚合部署包，遵循单应用交付边界（**不捆绑数据库、Redis、Nacos 或 S3 中间件容器**）：

- [`deploy/compose/compose.yaml`](./deploy/compose/compose.yaml)：默认单体 `server` + 双前端（`admin-web` `28000`、`admin-web-vben` `28001`）+ 按需门户（`portal-web` `28004`，声明 `profiles: ["portal"]`），各前端通过容器内网 `http://server:28100` 反向代理后端，默认拉取阿里云 ACR 成都镜像源（`registry.cn-chengdu.aliyuncs.com/atengk/...`），也可将 `.env` 中 `IMAGE_REGISTRY` 切换为 `ghcr.io`。
- [`deploy/compose/compose.cloud.yaml`](./deploy/compose/compose.cloud.yaml)：Cloud 微服务三壳（`system` -> `auth` -> `gateway`）+ 双前端 + 按需门户（`profiles: ["portal"]`）备用编排（各前端反向代理 `http://gateway:28100`）。
- [`deploy/compose/.env.example`](./deploy/compose/.env.example)：全栈环境变量模板（`DEPLOY_MODE=monolith|cloud`、可选 `COMPOSE_PROFILES=portal` 与 `SOLID_EXT_PORTAL_ENABLED=true`、双跳反代可信代理配置、镜像坐标、JVM 堆限额与中间件连接串）。
- [`deploy/compose/deploy.sh`](./deploy/compose/deploy.sh)：容器全生命周期管理脚本（支持 `start` / `stop` / `restart` / `down` / `update` / `switch` / `status` / `logs` / `pull` / `prune`，跨模式切换自动清理对端占用并自愈残缺容器；感知 `COMPOSE_PROFILES`，未启用 `portal` Profile 时 `update portal-web` 静默跳过退出 `0`）。

```bash
# 1. 服务器首次初始化（以 /data/ateng-solid 为例）
mkdir -p /data/ateng-solid
cp deploy/compose/{compose.yaml,compose.cloud.yaml,.env.example,deploy.sh} /data/ateng-solid/
chmod +x /data/ateng-solid/deploy.sh
cd /data/ateng-solid && cp .env.example .env  # 按实际中间件地址、加密密钥与可选初始化密码修改 .env

# 2. 首次启动 / 查看状态 / 全量更新（按 .env 中 DEPLOY_MODE 自动选择单体或 Cloud 编排）
./deploy.sh start
./deploy.sh status
./deploy.sh update

# 3. 单独热更新指定端（更新单个前端不影响后端；更新 backend 自动适配当前部署模式）
./deploy.sh update backend
./deploy.sh update admin-web
./deploy.sh update admin-web-vben
./deploy.sh update portal-web    # 仅在 .env 启用 COMPOSE_PROFILES=portal 时更新，否则静默跳过退出 0

# 4. 临时或持久化切换部署模式（默认不改 .env；追加 --persist 可持久化写回 DEPLOY_MODE）
./deploy.sh switch cloud
./deploy.sh switch monolith
```

- **首次启动管理员初始化**：若 `.env` 留空 `SOLID_INIT_SUPER_ADMIN_PASSWORD`，服务端首次初始化时自动生成 16 位强随机口令并打印于启动日志（可通过 `./deploy.sh logs server` 查看），默认账号、租户与验证码行为详见下方「[首次登录：默认账号、密码与租户](#首次登录默认账号密码与租户)」。
- **发版自动更新闭环**：四个容器化业务子仓（`server` / `admin-web` / `admin-web-vben` / `portal-web`）的 `.github/workflows/release.yml` 在正式标签发布并确认镜像已同步阿里云 ACR 后，将通过非阻断 `deploy-server` 作业读取仓库 `SSH_HOST`、`SSH_PORT`、`SSH_USER`、`SSH_PRIVATE_KEY`（Secrets）与可选 `DEPLOY_DIR`（Variable，默认 `/data/ateng-solid`），自动远程执行 `${DEPLOY_DIR}/deploy.sh update <backend|admin-web|admin-web-vben|portal-web>`（并向后兼容旧版 `update.sh`）完成单端热更新；其中 `portal-web` 受 `COMPOSE_PROFILES=portal` 守卫保护，未启门户的服务器自动静默跳过。

### 方式二：本地源码初始化与全栈联调（二次开发）

#### 1. 工作区治理脚本（`scripts/workspace.sh`）

全工作区统一维护单一 POSIX Bash 脚本 [`scripts/workspace.sh`](./scripts/workspace.sh)（Windows 下通过 Git Bash 直接执行）：

```bash
# 1. 首次拉取工作区：克隆缺失子仓、激活全部 Hooks、切齐分支、同步契约并检查工具链
bash scripts/workspace.sh sync
bash scripts/workspace.sh init

# 2. 日常状态巡检与公共规约同步
bash scripts/workspace.sh status
bash scripts/workspace.sh sync-rules
bash scripts/workspace.sh check-rules

# 3. 增量拉取与统一切换分支
bash scripts/workspace.sh sync --pull
bash scripts/workspace.sh checkout dev

# 4. 脚手架白标定制与单仓定制工具同步校验
bash scripts/workspace.sh customize --help
bash scripts/workspace.sh sync-tools
bash scripts/workspace.sh check-tools
```

#### 2. 全栈运行时与 E2E 编排脚本（`scripts/solid.sh`）

[`scripts/solid.sh`](./scripts/solid.sh) 统一编排前后端启动、优雅关闭、状态查看、日志追踪、产物构建与双驱动结合测试（`test` 子命令；无子命令时默认输出 `--help` 帮助；支持 `web`/`admin` 别名与 `vben` 别名；支持 `--web <admin-web|vben>` 选择目标前端；检测到 `.yalc/@atengk` 时自动追加 `--force` 启动 Vite；后端支持 **`--mode <monolith|cloud>`** 双模式切换，其中默认 `monolith` 调用 [`ateng-solid-server/scripts/server.sh`](./ateng-solid-server/scripts/server.sh)，`cloud` 模式委派 [`ateng-solid-server/scripts/cloud.sh`](./ateng-solid-server/scripts/cloud.sh) 按 `system ➔ auth ➔ gateway` 顺序编排微服务三壳与 `Nacos`，运行时 PID 与日志归集至 `tmp/run/` 与 `logs/`）：

```bash
# 0. 查看全部支持选项（无参默认行为等同于 --help）
bash scripts/solid.sh

# 1. 前置环境与配置巡检（单体 / 微服务双模式）
bash scripts/solid.sh check
bash scripts/solid.sh --mode cloud check

# 2. 一键后台启动全栈（单体 28100+28000；微服务三壳 28102/28101/28100+28000）或单端启动
bash scripts/solid.sh start
bash scripts/solid.sh --mode cloud start --build
bash scripts/solid.sh start server --build
bash scripts/solid.sh start admin-web --preview
bash scripts/solid.sh start admin-web-vben
bash scripts/solid.sh start mp                  # 可选启动 H5 开发预览（28002），默认 all 仅启动 server + admin-web
bash scripts/solid.sh start desktop             # 可选后台启动桌面端 Vite 预览（28003）；加 --native 前台拉起 Tauri 原生窗口
bash scripts/solid.sh start portal-web          # 可选后台启动企业门户 SSR 服务（28004，支持 --preview 跑构建态，自动做 /healthz 探活）
bash scripts/solid.sh --mode cloud start --web vben

# 3. 四层运行参数透传（脚本选项支持 --opt=val；单端可用 -- 尾随透传，全栈用 --server-args / --web-args；支持 --fg 前台阻塞运行）
bash scripts/solid.sh start server --port=28105 --jvm-opts="-Xms512m -Xmx1g" -- --logging.level.root=DEBUG
bash scripts/solid.sh start admin-web -- --open --mode staging
bash scripts/solid.sh start --server-args "--spring.main.lazy-initialization=true" --web-args "--open"

# 4. 产物构建、全栈状态与实时聚合日志（build 支持 --clean 与 --with-tests；logs 支持 --error 仅看错误日志）
bash scripts/solid.sh build all --with-tests
bash scripts/solid.sh check app                  # 轻量巡检原生 App 工具链与依赖（无 Flutter 时 check all 仅 WARN）
bash scripts/solid.sh build app --apk            # 运行离线门禁 + EXT:MALL 校验 + 可选 Debug APK
bash scripts/solid.sh status app                 # 查看原生 App 工具链与直连基址（无后台 PID）
bash scripts/solid.sh check desktop              # 巡检桌面端 Node/pnpm/Rust/Cargo 与 Windows MSVC 链接器状态
bash scripts/solid.sh build desktop              # 运行桌面端 8 步离线门禁（--frontend-only 仅跑前端 5 步，--bundle 追加原生打包）
bash scripts/solid.sh status desktop             # 查看桌面预览运行态与 Rust/依赖就绪状态
bash scripts/solid.sh check portal-web           # 巡检企业门户 Node/pnpm、依赖与构建产物状态
bash scripts/solid.sh build portal-web --with-tests  # 运行企业门户离线四合一（typecheck + lint + test + build）
bash scripts/solid.sh status portal-web          # 查看企业门户 28004 运行态与 /healthz 状态
bash scripts/solid.sh status
bash scripts/solid.sh logs -f --error
bash scripts/solid.sh logs server -n 200

# 5. 重启与优雅停止（仅清理脚本纳管进程，按需追加 --force 清理外部端口占用）
bash scripts/solid.sh restart server --build
bash scripts/solid.sh stop

# 6. 全栈双驱动结合测试（支持冒烟、认证双态、多租户双态、Cloud 双态等效、移动端/原生 App/桌面端/企业门户协同与 32 档全矩阵回归）
bash scripts/solid.sh test all --smoke
bash scripts/solid.sh test all --mode cloud --suite cloud --captcha false --tenant matrix
bash scripts/solid.sh test all --suite mp
bash scripts/solid.sh test all --mode cloud --suite mp
bash scripts/solid.sh test all --suite app
bash scripts/solid.sh test all --mode cloud --suite app
bash scripts/solid.sh test all --suite desktop
bash scripts/solid.sh test all --mode cloud --suite desktop
bash scripts/solid.sh test all --suite ext-portal
bash scripts/solid.sh test all --suite portal
bash scripts/solid.sh test all --mode cloud --suite portal
bash scripts/solid.sh test all --mode monolith --suite all --captcha matrix --tenant matrix --with-unit
```

> **运行时参数优先级与防呆约定**：
> - **后端应用参数**：环境变量 `SOLID_APP_ARGS` 兜底，CLI `--server-args "..."` 覆盖前者，末尾 `-- <args...>`（仅限 `server` 单端目标）按原样追加在最后；
> - **前端 CLI 参数**：环境变量 `SOLID_WEB_ARGS` 兜底，CLI `--web-args "..."` 覆盖前者，末尾 `-- <args...>`（仅限 `admin-web` 单端目标）按原样追加在最后；
> - **冲突拦截**：端口与 Profile（`--server.port*` / `--spring.profiles.active*` / Vite `--port`）请统一使用脚本参数 `--server-port` / `--web-port` / `--port` / `-p`，透传中出现上述键将被主动拦截以防状态探活失配。

### 首次登录：默认账号、密码与租户

拉起后端（`:28100`）与任一管理端（自研版 `http://localhost:28000` / VBen 生态版 `http://localhost:28001`）后，遵循以下默认初始化规则（后端零硬编码弱口令，空库首次启动由 `SuperAdminBootstrapper` 自动建号）：

| 登录项 | 默认值 / 行为说明 | 配置项 / 环境变量 |
| :--- | :--- | :--- |
| **默认租户** | 租户编码 `000000`（租户 ID `0`，名称 `平台默认租户`）；默认单租户态自动隐藏租户输入框并归属 `0`，开启多租户后登录页默认预填 `000000` | `SOLID_TENANT_ENABLED`（默认 `false`，联动 `ateng.solid.tenant.enabled` 与 `ateng.boot.mybatis-plus.tenant.enabled`） |
| **默认超管账号** | `superadmin`（角色编码 `super_admin`，默认昵称 `超级管理员`，归属根部门 `平台总部`） | `ateng.solid.init.super-admin-username` |
| **超管初始密码** | **零硬编码口令**：留空时首次启动自动生成 **16 位无歧义强随机口令**并在启动日志 `WARN` 框打印一次（容器看 `docker logs ateng-solid-server`，本地看 `logs/server.log`）；亦可在首次建号前显式注入强口令（`8~20` 位无空白，含大小写字母/数字/特殊字符至少 3 类） | `SOLID_INIT_SUPER_ADMIN_PASSWORD` / `ateng.solid.init.super-admin-password` |
| **图形验证码** | 默认开启，登录页自动拉取并展示图形验证码；本地联调或自动化测试可临时关闭 | `SOLID_AUTH_CAPTCHA_ENABLED`（默认 `true`） |
| **新建用户初始密码** | 由内置系统参数 `sys.user.initPassword` 托管，首次登录后可在「基础配置 ➔ 系统参数」查看与修改（受内置保护禁止删除） | `sys_config`（键名 `sys.user.initPassword`） |

> 安全提示：使用自动生成或预设的初始口令首次登录后，工作台顶部会提示尽快前往「个人中心」修改密码；改密成功后系统将强制注销当前及同账号全部活跃会话并要求重新登录。

---

## 3. 脚手架白标定制与 AI Agent 二开交接（`scripts/customize.sh`）

当基于本脚手架启动自有商业项目或内部系统时，可使用统一的白标定制工具（外层 POSIX Bash 薄壳 [`scripts/customize.sh`](./scripts/customize.sh)，内核为零依赖 Node.js 22+ ESM 引擎 [`scripts/customize/`](./scripts/customize/index.mjs)），支持 **AI Agent 引导、JSON 清单、交互问答与命令行直传** 四种方式：

1. **AI Agent 对话直接引导（推荐二开用户）**：
   - 根仓内置一次性引导技能 [`.agents/skills/project-customize/SKILL.md`](./.agents/skills/project-customize/SKILL.md)。直接在支持的 AI 编程助手中描述目标项目（例如：“帮我把这个脚手架白标定制为 acme-erp，包名 com.acme.erp，品牌 Acme ERP，采用 monorepo”），Agent 将自动完成参数采集 ➔ `--dry-run --json` 变更预演 ➔ 用户确认 ➔ 正式改写与验证 ➔ 引导 Skill 自退场，并将全仓 `AGENTS.md`/`docs/agents/*` 自动切换为无上游干扰的**下游二开态**。
2. **命令行与声明式 JSON 清单（支持多端全量 / 轻度换标 / Polyrepo / Monorepo）**：

```bash
# 1. 交互式问答向导（或导出 JSON 清单模板后手工微调）
bash scripts/customize.sh --interactive
bash scripts/customize.sh --init-config customize.json

# 2. 零写入演练（校验参数、预览 15+ 派生标识、目录重命名及风险告警）
bash scripts/customize.sh --config customize.json --dry-run --json

# 3. 全量脱壳（--mode full，默认；支持 polyrepo / monorepo，可附 --verify 自动跑前后端验证）
bash scripts/customize.sh \
  --mode full --topology polyrepo \
  --slug acme-erp --package com.acme.erp \
  --brand "Acme ERP" --title "星辰 ERP 管理后台" \
  --primary-color "#1d4ed8" --git-base-url "https://github.com/acme-org" \
  --verify

# 4. 轻度换标（--mode brand：保留 Java 包名、模块结构与定制脚本，仅换品牌、主色、库名/Redis 前缀与初始口令）
bash scripts/customize.sh \
  --mode brand --slug star-oa \
  --brand "Star OA" --title "星耀协同办公" \
  --primary-color "#7c3aed" --init-password "YourInit@2026"

# 5. 无 Node 22+ 纯后端主机容器零安装兜底
docker run --rm -v "$PWD:/work" -w /work node:22-alpine \
  node scripts/customize/index.mjs --config customize.json --dry-run --json
```

> **白标边界、安全门禁与自清理说明**：
> - **架构形态与声明式扩展裁剪（Schema `1.6`）**：引擎内置 **24 项官方可插拔扩展**（含第 24 项 `ateng-job` 双模式分布式调度中心 `job`）与 **5 项共享底座引用计数**清单（含 VBen `vben-markdown-sanitize`），支持 `--server-mode <monolith|cloud|both|none>`、`--admin-web <admin-web|admin-web-vben|both|none>`、`--mp <mp|none>`、`--app <app|none>`、`--desktop <desktop|none>`、`--portal-web <portal|none>`（六端禁全 `none`）、`--extensions <all|none|csv>` 以及 7 仓单仓分发（含 `single-mp` / `single-app` / `single-desktop` / `single-portal-web`）；根仓 `deploy/compose/` 放宽留存至“后端 + 任意可容器化 Web 端（`admin-web` / `admin-web-vben` / `portal-web`）”，纯后端 + 门户自动去除 `profiles: ["portal"]` 开箱直起；`--mp-appid` 仅写入 `.gitignore` 忽略的 `ateng-solid-mp/.env.local`；原生 App 支持三域 ID 交集派生与双端独立覆写；桌面端支持四域标识覆写；企业门户支持三项覆写（`--portal-repo`/`--portal-title`/`--portal-origin`，未传 `--portal-origin` 默认留空守住零反射 SEO 基线），配套 `adapters/portal-web.mjs` 与 `PORTAL_WEB_ANCHORS`。
> - **底座零改写保护**：引擎对 `ateng-boot`、`ateng-cloud`、`@atengk/*`、`Ateng*` 组件、`ATENG_PRO_LAYOUT_KEY`、`@wot-ui/ui`、`@dcloudio/uni-app`、Flutter 核心栈、Tauri v2 / Base UI 桌面核（`@tauri-apps/api`/`@base-ui/react`/`tauri =`/`tauri-build`）、React Router v8 SSR 门户核（`react`/`react-dom`/`react-router`/`@react-router/{node,express}`/`@base-ui/react`）及 `LICENSE`/`NOTICE` 实施只读哨兵隔离，并默认保留物理表前缀 `sys_*`、CSS 变量 `--solid-*`/`--solid-mp-*`/`--solid-desktop-*`/`--solid-portal-*`/`.solid-*`、桌面进程内事件 `solid://*`、`@author Ateng`（除非传 `--replace-author`）及本机未跟踪的 `application-local.yml`/`.env.local`/`.env.{development,production}.local`/`dart_defines.local.json`/`key.properties`/`local.properties`/`src-tauri/tauri.local.conf.json`。
> - **前置双门禁**：默认拦截未提交脏工作区（传 `--force` 跳过）以及仍含 `-SNAPSHOT`/`file:.yalc`/`pubspec.yaml path: ../`/`Cargo.toml path = "../"` 的未锁版分支（建议基于已锁版 `main` 脱壳，测试阶段可显式传 `--allow-prerelease` 放行；上游三大底座已锁版 `v1.3.0`，第六阶段零底座改造）。
> - **历史重置与工具自清理**：未传 `--reset-git`（且非 `monorepo`）时仅更新/清理上游 `origin`，保留原提交历史；`full` 模式经双红线自检后默认自动清理 `scripts/customize*` 与一次性引导 Skill（传入 `--keep-customizer` 可保留）。详细机制参见 [`docs/specs/scaffold-customization-spec.md`](./docs/specs/scaffold-customization-spec.md) 与 [`scripts/customize/README.md`](./scripts/customize/README.md)。

---

## 4. 架构原则与规范导航

1. **总控与独立自洽并存**：根仓通过极简常驻 [`AGENTS.md`](./AGENTS.md) 与按需同步规约 [`docs/agents/contracts.md`](./docs/agents/contracts.md)、[`docs/agents/foundation-first-gate.md`](./docs/agents/foundation-first-gate.md)、[`docs/agents/coding-standards.md`](./docs/agents/coding-standards.md)、[`docs/agents/documentation-specification.md`](./docs/agents/documentation-specification.md) 统管跨端契约、编码注释与协同纪律；每个子仓均内置独立自洽的 `AGENTS.md` 与同步规约副本。
2. **双态同源并存演进**：后端以 `common` ➔ `system-api` ➔ `security` / `{system, auth}` 共享业务与安全核为根基，同时挂载单体宿主 `bootstrap` 与分布式三壳 `ateng-solid-cloud/{gateway,auth,system}`（严格禁用跨模块 SQL JOIN 与物理外键），前端零修改即兼容双态运行。
3. **行级多租户与套餐边界**：全库业务表 `tenant_id` 统一为 `BIGINT`（平台默认租户 `0`，业务编码 `000000`），配合 `sys_tenant_package` 收敛租户能力边界。
4. **AI 索引、设计规格与架构决策**：
   - AI 全局索引：[`llms.txt`](./llms.txt)
   - 文档 1:1 保真规范：[`docs/agents/documentation-specification.md`](./docs/agents/documentation-specification.md)
   - 全端拓扑地图：[`CONTEXT-MAP.md`](./CONTEXT-MAP.md)
   - 全栈架构蓝图与规格索引：[`docs/specs/README.md`](./docs/specs/README.md) · [`mvp-architecture-and-domain-blueprint.md`](./docs/specs/mvp-architecture-and-domain-blueprint.md)
   - 脚手架白标定制与 AI 交接规格：[`docs/specs/scaffold-customization-spec.md`](./docs/specs/scaffold-customization-spec.md)
   - 底层基础设施增强台账：[`docs/specs/foundation-enhancements-checklist.md`](./docs/specs/foundation-enhancements-checklist.md)
   - 第三阶段全栈收口规格：[`Spec 11D`](./docs/specs/phase3-spec11d-e2e-and-customize.md)（含微信开发者工具真机人工签收清单）
   - 第四阶段全栈收口规格：[`Spec 12D`](./docs/specs/phase4-spec12d-e2e-and-customize.md) · [`ateng-solid-app` 部署与上架签收手册](./ateng-solid-app/docs/deployment.md)
   - 第五阶段全栈收口规格：[`Spec 13E`](./docs/specs/phase5-spec13e-workspace-e2e-and-customize.md) · [`ateng-solid-desktop` 部署与真机签收手册](./ateng-solid-desktop/docs/deployment.md)（上游底座 `B90~B98`/`C26~C27` 正式发版与 `main` 锁版独立交接）
   - 第六阶段全栈收口规格：[`Spec 14D`](./docs/specs/phase6-spec14d-workspace-e2e-and-customize.md) · [`phase6-portal-blueprint.md`](./docs/specs/phase6-portal-blueprint.md) · [第六阶段离线交互原型](./docs/prototypes/phase6-portal/README.md) · [`ateng-solid-portal-web` 生产部署与公网签收手册](./ateng-solid-portal-web/docs/deployment.md)（`Spec 14A ~ 14D` 全量工程交付与 1:1 文档收口，三大底座 `v1.3.0` 零改造）
   - 架构决策记录：[`docs/adr/README.md`](./docs/adr/README.md)（含 [`ADR-0008` 白标定制](./docs/adr/0008-scaffold-customization-and-agent-handoff.md) · [`ADR-0010` 双轨 VBen](./docs/adr/0010-dual-admin-web-vben-architecture.md) · [`ADR-0011` 双驱动 E2E](./docs/adr/0011-workspace-dual-driven-e2e-testing.md) · [`ADR-0012` 容器交付与双仓发版](./docs/adr/0012-container-delivery-and-dual-registry-release.md) · [`ADR-0013` 移动端小程序与 C 端扩展](./docs/adr/0013-mobile-mini-program-and-c-end-extension-architecture.md) · [`ADR-0014` 跨平台原生 App 架构](./docs/adr/0014-cross-platform-native-app-architecture.md) · [`ADR-0015` 跨平台桌面工作台架构](./docs/adr/0015-cross-platform-desktop-and-companion-architecture.md) · [`ADR-0016` 企业官网与内容门户架构](./docs/adr/0016-enterprise-portal-react-ssr-and-cms-architecture.md)）

---

## 5. 参与贡献与开源协议

- 分支模型（`main` 只读稳定发布 + `dev` 日常开发）与提交流程详见 [贡献指南 (`CONTRIBUTING.md`)](./CONTRIBUTING.md)，安全漏洞披露请参考 [安全策略 (`SECURITY.md`)](./SECURITY.md)。
- 本工作区基于 [Apache License 2.0](./LICENSE) 协议开源。
