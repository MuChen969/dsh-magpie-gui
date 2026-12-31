# 更新记录

本项目遵循语义化版本；每条记录对应 GitHub Releases 中的同名标签。

## v1.0.6 — 2026-12-31

### 引擎自更新期间的启动监督与实时进度

- **启动不再用固定 20 秒窗口**：`engine/child.js` 的启动监督改为分阶段（`verifying / starting / updating / restarting / ready`），并读取引擎自更新信号：`/api/update` 的 `state/step/done/total/speed`、更新目录的 `.new` 下载文件、`update-fetched.json` / `update-behind.json`，以及 `gateway.json` 的 pid/version。有更新信号时进入 `updating`，**不杀进程、只在实际有进展时续期**；无信号仍按 20 秒基准；更新停滞 120 秒或单次尝试超过 15 分钟才停止。新增 `engine/self-update.js`、`engine/boot-policy.js`。
- **失败路径才停止引擎，且先优雅后强制**（Windows 先 `taskkill /T` 再 `/T /F`，其它平台先 SIGTERM 再 SIGKILL）。引擎自更新重启出的新进程（同端口、同 key、新 pid）会被自动接管（adopt），不再报 `exited during startup`，也不会被启动清理误杀。
- **引擎 stdout/stderr 落盘**到 `<dataDir>/logs/engine-*.log`（轮转保留 8 个、单文件上限 4MB）；错误信息与状态接口附带 `logPath`、`errorCode`、`phase`、`update` 进度。
- **结构化错误码 + 退避重试**：`BOOT_TIMEOUT`、`UPDATE_STALLED`、`BOOT_HARD_CAP`、`ENGINE_EXITED`、`BINARY_UNVERIFIED` 等；`host/autostart.js` 按可重试码指数退避（1/2/4/8/15/30 秒，总预算 10 分钟），`did not become ready in time` 也纳入可重试兜底，不再一次超时就 `non-transient reason; not retrying`。
- **哈希校验竞态**：二进制刚被自更新替换、`last-version` / `gateway.json` 尚未报告新版本时，`verifyInstalledBinaryWithGrace` 进入 60 秒宽限轮询；新版本出现后仍只按官方 `SHA256SUMS` 核对通过才改写 sidecar，绝不运行未校验的二进制；提示文案不再一上来就要求“卸载重装”。
- **客户端实时进度**：工作台在启动/自更新期间显示进度卡片（百分比、已下载/总量、速度、预计剩余、当前步骤、最近进展秒数、停滞警告、重试倒计时）；侧边栏状态点新增“引擎自更新中”。`/api/dsh-magpie/gui` 内层 30 秒 deadline 移除，避免比监督窗口更早判失败。
- **测试**：新增 `test/`（`npm test`，`node:test`，零依赖）：自更新信号解析、校验宽限、自动重试策略，以及用 fake engine 复现的慢下载 / 停滞 / 自重启接管 / 早退集成用例（24 项）。

## v1.0.5 — 2026-12-27

### 适配 DSH 0.4

- `engines.dsh` 由 `^0.3.0-rc.1` 改为 `^0.4.0-rc.1`：插件现在面向最新版 DSH `0.4.0-rc.1`（≥ 0.4.0-rc.1 且 < 0.5.0），不再被版本声明拒绝加载；`0.3.x` 不在支持范围内。
- 对照 0.3→0.4 官方升级指南逐项核对插件用到的宿主与客户端接口：`webServer.register/getOrigin`、`pluginManager.listBundles`、`plugin-manager/operation` 事件、客户端 `ui-sidebar` / `ui-layout` / `ui-plugin-manager` 注入与 `__ModuleLoader__` 分包契约在 `0.4.0-rc.1` 中签名不变，无需代码改动。
- 中英文 README 的兼容范围说明同步更新为 DSH `0.4.x`（含 `0.4.0-rc.1` 预发布版）。

## v1.0.4 — 2026-12-26

### 架构重构：模块化与目录化

- 将原先集中在 `client.js`、`magpie-engine.js`、`index.js`、`uninstall-watch.js` 的代码按职责拆分为 `client/`、`engine/`、`host/`、`uninstall/` 四个目录；根入口保留为薄转发与兼容导出，现有导入路径和对外行为不变。
- `client/` 遵循 DSH Client 分包契约：`package.json` 的 `exports["./client"]` 指向 `client/index.js`，入口通过 `__ModuleLoader__.load` 声明 11 个 `client/client.<name>.js` 分包（api、appearance、constants、dialog、icons、install-card、locale、panels、state、status、styles）；分包文件名与同目录布局由加载器约束。
- `engine/` 拆分出二进制与版本校验、镜像校验、下载、进程与锁、代理、HTML 路径重写与浏览器桥接、引擎状态等模块；`host/` 拆分路由、设置存储、HTTP 守卫、自动启动、运行时与卸载清理；`uninstall/` 拆分卸载监听状态机、实例代际与常量。
- 保持零第三方运行时依赖、无构建步骤：服务端模块使用原生 ESM，客户端分包由 DSH 客户端模块加载器直接加载。
- `package.json` 的 `files` 更新为发布 `client`、`engine`、`host`、`uninstall` 目录，移除已删除的 `client.js` 单文件；`exports["./client"]` 由 `./client.js` 改为 `./client/index.js`。
- 中英文 README 的目录结构说明同步更新，并补充 `client/client.*.js` 分包命名与加载位置的约定说明。

### 嵌入式界面兼容性修复

- 修复嵌入的 Magpie Web UI 在 Gemini CLI 等订阅登录时误报「浏览器拦下了登录页面」：为 iframe 沙箱增加 `allow-popups` 与 `allow-popups-to-escape-sandbox`；浏览器桥接层在 Electron 桌面端兼容 DSH 主进程接管 `window.open` 后返回 `null` 的行为，返回最小窗口桩对象，让 Magpie 正常进入「请在浏览器中完成…登录」等待状态，登录页仍由系统默认浏览器打开；普通浏览器保留原生弹窗拦截判断。
- 修复「数据文件夹 → 移动… → 选择文件夹…」在 Web 模式报 `in the browser magpie can't show a folder picker: type the folder's path`：在 Windows 宿主上通过 PowerShell + C# COM 调用系统 `IFileOpenDialog`（`FOS_PICKFOLDERS`），提供现代原生文件夹选择器；代理对缺少 `dir` 的 `POST /api/datafolder/move` 注入用户所选路径，取消选择时返回当前数据目录视图，使 Magpie 确认框静默关闭而不显示报错。
- 数据目录移动/移回在 Web 模式下只写入 `view.pending` 且不会自行重启：代理在 `datafolder/move` 与 `datafolder/home` 成功返回 pending 后自动重启嵌入式引擎，由 Magpie 完成实际迁移并在旧位置留下链接；浏览器桥接层依据响应头在引擎恢复后刷新内嵌页面。
- 非 Windows 或系统选择器不可用时保持原有上游报错回退，不改变官方引擎的迁移语义与数据格式。

## v1.0.3 — 2026-12-24

### 嵌入式引擎生命周期修复

- 启动嵌入式引擎前，按可执行文件路径识别并清理同一 Magpie 数据目录遗留的旧引擎进程，避免多个引擎同时把各自的网关端口写回 DSH 配置。
- 启动引擎前获取数据目录独占锁，阻止第二个 DSH 进程在同一数据目录启动重复的嵌入式引擎；DSH 崩溃后遗留的旧锁会在下次启动时自动接管。
- 优先复用上次的网关端口并持久化到 `engine-address.json`；端口不可用时才选择新端口，避免每次重启随机换端口。
- 自动启动改为带退避的重试：仅在引擎锁被另一个 DSH 进程占用、残留引擎尚未退出等瞬时原因时重试，二进制校验失败等确定性错误立即停止；启停过程写入 `host-diag.log` 便于排查。
- 宿主进程退出时同步终止仍归自己所有的引擎并释放锁（Windows 终止整个进程树，macOS/Linux 终止引擎主进程）；即使 DSH 的优雅清理超过 5 秒被强制退出，Windows 上也不会留下孤儿引擎，macOS/Linux 的辅助子进程仍可能残留并在下次启动时由启动清理接管。
- 修复侧边栏 Magpie GUI 状态点只在挂载时查询一次、引擎自动启动完成后仍显示灰色的问题；状态点现在会轮询并在窗口重新可见时立即刷新，启动阶段显示“引擎启动中”，就绪后变绿。
- 修复嵌入的 Magpie 以 `magpie web` 浏览器模式运行时，点击打开配置/日志/备份/资源库等文件夹报 `in the browser magpie can't open folders` 的问题：插件代理识别官方错误，在 DSH 宿主上用系统文件管理器打开上游已校验的目录，并返回官方成功响应。系统文件夹选择器与 Agent 配置文件定位仍保持官方网页模式的拒绝行为。
- 同步更新中英文 README 与 `docs/DETAIL.md` 的运行方式和安装冲突说明。

## v1.0.2 — 2026-12-20

文档与包信息更新，代码未变。

### 文档与安装说明

- 重写中英文 README 安装章节：分别说明 DSH Web 与 DSH Desktop 的插件面板安装、Git 安装回退，以及 Web 端的 `dsh plugin --profile web` 命令行安装与更新方式。
- 明确 DSH `0.3.x` 兼容范围、安装插件与安装引擎为两个独立步骤，并补充安装排错。
- 中英文 README 增加 npm 版本/下载徽章、兼容性说明与相关链接。
- 精简 `package.json` 描述，补充 `publishConfig` 与作者主页。

## v1.0.0 — 2026-12-20

首个版本：在 DeepSeek Harness 侧边栏嵌入 Magpie 官方模型管理工作台，支持手动 SHA-256 校验安装、GitHub 镜像加速、独立实例与重复插件检测。同版本后续修复如下：

### 安全与完整性

- 引擎自更新校验改为向官方 GitHub 核对 `SHA256SUMS`，不再信任可写的 `last-version`；校验失败拒绝启动并提示重装。
- 二进制下载改为流式写盘 + 增量 SHA-256 + 300 MB 上限；镜像域名解析失败即拒绝，连接固定到通过校验的地址；重定向仅限 GitHub 自有域名（最多 5 跳），每跳重新校验并固定解析。
- 镜像地址校验拒绝非 `https`、IP 字面量、凭据、查询串/片段与非法域名标签；非法输入返回 400 并保留原配置。
- 代理仅转发白名单请求头，不向引擎透传 DSH 认证头；HTML 代理响应上限 8 MB；CSP 的 `frame-ancestors` 收紧为 `'self'`。
- 本地接口校验回环来源地址、回环 Host 与同源标记，兼容 DSH 桌面端经 IPC 转发的同机请求。
- 引擎取消安装会立即中止元数据、校验和与下载请求，并统一报告 `installation cancelled`。

### 卸载与生命周期

- 重写卸载监听状态机：区分更新、禁用与真实卸载；修复「先禁用再移除」不清理、无关插件操作阻塞清理、并发重装期间误删、取消/失败重装后不清理。
- 插件清理通过 `ctx.effect` 注册，禁用/重载时可靠停止 Magpie 子进程；改进 Windows 与 POSIX 的停止等待逻辑。
- 引擎启动失败时如实返回 `startFailed`，不再误报成功。

### 界面与兼容性

- HTML 路径改写改为逐标签解析，跳过脚本正文与属性值内部，修复 `data-*` 误改、未配对撇号、注释结束符等边界。
- 修复启动失败提示重复前缀；安装进行中允许直接点击「卸载引擎」中止下载；统一引擎状态映射。
- 移除未声明的 Agent 可见性改写、死代码与冗余文案；全部代码注释按维护要求清空。

### 文档

- 中英文 README 与插件详情文档对齐实际行为；新增本更新记录。
