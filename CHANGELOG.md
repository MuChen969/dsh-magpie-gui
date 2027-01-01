# 更新记录

本项目遵循语义化版本；每条记录对应 GitHub Releases 中的同名标签。

## v1.0.7 — 2027-01-01

### 引擎自更新启动监督与日志

- **启动不再按固定 20 秒误杀自更新中的引擎**：启动监督（`engine/engine-readiness.js` + 新增 `engine/self-update-signals.js`）读取引擎 `GET /api/update` 的 `state/step/done/total`、更新目录下 `*.new` 下载产物与 `config/magpie/gateway.json`；检测到更新信号时，只有出现可量化进展（`done`/`step`/`state`、`.new` 大小、pid/version 变化）才续期，120 秒无进展才判 `Magpie engine update stalled`，单次启动硬上限 15 分钟；无更新信号仍保持 20 秒基线。
- **引擎日志落盘**（新增 `engine/engine-log.js`）：每次 spawn 的 stderr 写入 `<dataDir>/logs/engine-<时间>-<pid>.log`，保留最近 8 个；启动失败的错误信息附带 `(log: <路径>)`，`engineStatus` 与 `/api/dsh-magpie/status`、`/api/dsh-magpie/install/status` 新增 `logPath` 字段。
- **自动启动重试覆盖超时**：`TRANSIENT_AUTO_START_FAILURE` 加入 `Magpie engine did not become ready in time`、`Magpie engine update stalled`、`Magpie engine exited during startup`，一次超时不再直接 `non-transient reason; not retrying`，8 次退避重试重新生效。
- **哈希校验宽限**：二进制刚被自更新替换、`last-version` / `gateway.json` 尚未报告新版本时，`verifyInstalledBinary` 进入最多 60 秒的宽限轮询；仍只接受与官方 `SHA256SUMS` 匹配的二进制并仅在匹配时改写 sidecar，未校验的二进制绝不运行；校验失败提示改为“先重试，仍失败再卸载重装”。
- **接管引擎自重启出的新进程**：子进程退出后通过 `gateway.json` 的 pid/addr/version 与进程列表确认新进程并接管（`childPid` / `adopted`），启动阶段与就绪后都支持；`stopChild`、进程退出同步清理均按 `childPid` 跟踪接管后的进程。

### 其他修复

- 全新安装/重装引擎路径修复：`engine/binary-download.js` 补 `SUMS_HEADERS` import，`engine/mirror-validation.js` 本地 import `isPrivateAddress` / `isLoopbackAddress`（此前会分别在下载与镜像 DNS 校验处抛 `ReferenceError`）。
- 反向代理：背压等待同时移除 `drain` / `close` 监听，长连接流式响应不再累积监听器；客户端断开时取消上游 reader；请求体超限返回 413 且不重试；非 GET/HEAD 请求失败不再重试，避免重放空请求体。
- `pinnedLookup` 尊重 `options.family`，混合 IPv4/IPv6 解析不再触发地址族错误。
- 数据目录迁移/移回后改为轮询引擎状态、就绪后再刷新内嵌页面，替代固定 1800ms 刷新。
- `stop()` 在停止阶段即把引擎状态置为 `stopped`，状态接口与代理判断不再在杀进程期间误报 `ready`。

### 文档与信息

- 同步更新中英文 README、`docs/DETAIL.md`、`locale/*.json` 的 `meta.description` 与 `package.json` 描述；修正 v1.0.6 更新记录中的文件名笔误（`client/client.bundle-settings-page.js`）与英文 README 中“落盘后再次校验”的旧表述。

## v1.0.6 — 2027-01-01

### 插件设置迁移至 DSH 官方设置区域

- 将原先自绘的 `magpie-settings` 主面板迁移到 DSH 官方插件详情页的「设置」标签：新增 `client/client.bundle-settings-page.js`，向 `plugins.bundle.config` 槽位注册 `key: 'dsh-magpie-gui'` 的配置视图；引擎状态、GitHub 镜像、安装/启停/卸载引擎与卸载确认全部保留，移除了自定义面板与 `main` 中的 `magpie-settings` 注册。
- 删除 Magpie GUI 工作台顶部的「插件设置」工具栏及其相关代码（齿轮图标、工具栏样式、设置跳转逻辑、引导按钮与文案），设置统一从 DSH 官方「插件 → Magpie GUI → 设置」进入。
- 同步更新中英文 README 与 `docs/DETAIL.md` 中的设置入口说明。

### 模块命名与体积治理

- 全部模块统一改为规范正式的英文全称 kebab-case 命名（例如 `host-environment.js`、`html-path-rewriter.js`、`native-folder-picker.js`、`gateway-port-selection.js`、`client.settings-controller.js`），并同步更新所有导入、兼容导出与文档目录树。
- 继续拆分此前仍偏大的单文件：`engine/` 拆出官方发布元数据、引擎就绪探测、IP 地址校验、宿主文件夹打开与原生选择脚本、网关端口选择、反向代理的文件夹回退与数据目录处理模块；`client/` 将设置卡片拆为控制器、状态展示、镜像设置、引擎操作与下载进度模块。当前全部 62 个 JS 模块均不超过 180 行。

### 版本限制

- 移除 `engines.dsh` 声明，插件不再受 DSH 版本范围限制，任意 DSH 版本均可尝试加载；中英文 README 的兼容范围说明同步更新。

### 适配 DSH 0.4.1

- 对照 DSH `0.4.1-alpha.1` 官方升级指南逐项核对插件使用的接口：`webServer.register/getOrigin`、`pluginManager.listBundles`、`plugin-manager/operation` 事件、Cordis `effect`/`on`、客户端 `slots`/`locale`/`theme` 服务与 `__ModuleLoader__` 分包契约均无破坏性变更；未使用 `fs.writeText/writeBytes`、`ctx.agents`、`agentPresets.recompose` 或二进制 Remote 结果等受影响接口。
- 精简客户端 `inject`，移除未使用的 `layout` 服务依赖；主题与语言读取改用已注入的 `ctx.theme` / `ctx.locale`，降低对旧服务查找方式的耦合。
- 在 DSH `0.4.1-alpha.1` 实机验证：侧边栏 Magpie GUI 入口、内置引擎启动与官方「插件 → Magpie GUI → 设置」页面均正常；中英文 README 标注已验证版本。

### 代码审计与优化

- 按 Karpathy Guidelines 逐模块审计全部 62 个 JS 模块并做外科式修复：修正二进制启动失败诊断丢失（改为共享可变状态对象）、反向代理流转发反压与错误收尾、同源重定向状态码与外部重定向透传、镜像/预发布版本比较、原生文件夹对话框 COM 释放、`fetch(URL)` 重启监听遗漏、安装取消后的引擎恢复竞态，以及卸载监听在重新启用时的事件订阅泄漏与安装目标子串误判。
- 修复自动启动与手动启停的 epoch 竞态、插件清理与卸载清理的并发顺序、设置保存时忽略清理状态、客户端初始状态请求乱序与重复轮询；移除未使用的依赖、死 CSS/常量与多余哈希校验；补齐本地 Tag 的 `info`/`danger` 配色。
- `package.json` 的 `exports` 补齐 `./magpie-engine.js` 与 `./uninstall-watch.js`，与已打包文件及文档中的兼容入口声明一致。

### 插件信息完善

- 更新 `locale/zh.json` 与 `locale/en.json` 的 `meta.description`：补全「插件 → Magpie GUI → 设置」入口、手动安装与官方 `SHA256SUMS` 校验、模型由 Magpie 官方接入管理且不写入 provider 等关键信息。
- 修正 README（中英文）与 `docs/DETAIL.md` 中与 1.0.6 实现不一致的「落盘后再次校验」表述及示例版本号，README 目录树补入 `docs/DETAIL.md`；补充 `package.json` 描述与 `model-management` 关键词。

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
