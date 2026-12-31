# DSH-MAGPIE-GUI

> 把 Magpie 官方模型管理工作台搬进 DeepSeek Harness —— 在侧边栏直接管理供应商、路由、网关与模型接入。

本插件在 DSH 侧边栏新增 **Magpie GUI** 入口，在主区域以 iframe 嵌入 Magpie 官方 Web GUI。插件本身不实现模型管理界面，仅负责引擎的安装、运行与集成；模型管理完全由 Magpie 官方接入功能提供。

---

## 📦 引擎安装与校验

- 插件激活时**不会自动下载**任何程序，请在侧边栏 **Magpie GUI → 插件设置**（齿轮按钮）中点击「安装引擎」手动触发。
- 从 Magpie 官方 GitHub 读取发布元数据与 `SHA256SUMS`，下载与当前平台匹配的二进制。
- 下载完成后校验 SHA-256，落盘后再次校验；任一环节不匹配即拒绝使用。
- 元数据与校验和始终来自官方 GitHub，镜像设置仅加速二进制下载，无法影响校验结果。
- 引擎自更新后若二进制哈希与本地记录不符，插件会用引擎自报的版本号向官方 GitHub 获取该版本的 `SHA256SUMS` 核对，一致才更新本地记录并继续启动，否则拒绝启动并提示重装。
- 已校验通过的本地副本会被复用；引擎已安装时「安装引擎」按钮禁用，需先卸载才能重装。安装进行中卸载会立即中止下载。

## 🔁 GitHub 镜像

填写镜像地址前缀可加速二进制下载，保存后长期生效，留空则恢复官方 GitHub 地址。镜像只接受 `https://` 公网域名前缀（不能含账号密码，不能带查询串或片段，不能是 IP 字面量）；非法输入会被拒绝并提示原因，原配置保持不变。出于安全，镜像主机的解析结果若为回环、私网、链路本地、组播、保留或云元数据地址、或解析失败，都会被拒绝；连接固定到通过校验的地址，下载重定向也只允许跳转到 GitHub 自有域名。引擎二进制下载上限 300 MB（边下边写盘并计算哈希），代理返回的 HTML 上限 8 MB；其余脚本、样式、接口与流式响应不设总量上限。

## ⚡ 运行方式

- 引擎运行在 DSH 管理的私有目录 `~/.dsh/Magpie-Engine`，不与本机其它 Magpie 安装冲突。网关端口优先复用上次的值并记录在 `engine-address.json`；只有端口被占用时才重新选择。启动前会按可执行文件路径清理同一数据目录遗留的旧引擎进程；启动引擎前获取 `engine.lock` 独占锁，阻止第二个 DSH 进程在同一数据目录启动重复引擎，DSH 异常退出遗留的锁会在下次启动时自动接管。安装与卸载引擎接口不获取该锁；重置接口在停止引擎、删除数据后才重新启动引擎并获取启动锁，删除阶段不持锁。同一 DSH 进程内的安装、卸载与重置由插件自身的维护标志串行化。
- 引擎已安装时随 DSH 自动启动；未安装时跳过启动，不自动下载。重启 DSH 时若上一个宿主仍占用引擎锁或残留引擎尚未退出，会自动退避重试（最多 8 次，退避间隔合计约 25 秒）；二进制校验失败等确定性错误不重试。自动启停记录写入 `~/.dsh/Magpie-Engine/host-diag.log`。
- DSH 退出时，Cordis 清理会停止引擎；进程 `exit` 事件还会同步终止仍归本宿主所有的引擎并释放锁（Windows 终止整个进程树，macOS/Linux 仅终止引擎主进程），作为优雅清理超时（DSH 为 5 秒）或被强制退出时的兜底。被操作系统强杀或崩溃时无法运行同步清理，遗留进程会在下次启动时由上面的启动清理接管。
- 侧边栏状态点随引擎状态更新：引擎未就绪时每 1.5 秒刷新，就绪后每 15 秒刷新；安装中每 1.2 秒、状态获取失败每 3 秒、未安装每 5 秒刷新。窗口重新可见/获得焦点时立即刷新。手动启停或打开工作台期间的临时状态最多保留 15 秒，操作结束或失败后立即刷新真实状态。引擎启动期间服务端状态为 `starting`（自动启动重试的退避间隙短暂显示为 `stopped`），就绪后为 `ready`（绿色）。
- 嵌入式引擎以官方 `magpie web` 模式运行。打开数据目录、日志、自动备份、同步、资源库等文件夹时，若官方接口返回“in the browser magpie can't open folders: it is …”，插件代理会提取官方已校验的目录路径，在 DSH 宿主上用系统文件管理器打开它，并返回官方成功响应。
- 「数据文件夹 → 移动… → 选择文件夹…」在 Windows 宿主上由插件通过 Windows PowerShell 调用系统 COM `IFileOpenDialog`（`FOS_PICKFOLDERS`），弹出 Windows 现代原生文件夹选择器，并把所选路径注入官方 `POST /api/datafolder/move` 的 `dir` 字段；取消选择时返回当前数据目录视图，让 Magpie 确认框静默关闭而不显示报错。官方 Web 模式只会记录待移动目标（`view.pending`），因此插件在 `datafolder/move` 与 `datafolder/home` 成功返回 pending 后自动重启嵌入式引擎，由 Magpie 完成实际迁移并在原位置留下链接，随后自动刷新内嵌页面。非 Windows 或系统选择器不可用时保持官方网页模式的错误提示与手动输入路径行为。
- 嵌入界面的订阅登录（如 Gemini CLI）通过默认浏览器完成：插件为 iframe 开启弹窗许可（`allow-popups`、`allow-popups-to-escape-sandbox`），并兼容 DSH Desktop 接管 `window.open` 后返回 `null` 的行为，使 Magpie 正常进入等待授权状态；普通浏览器中真实的弹窗拦截提示仍按原生规则保留。
- Agent 配置文件定位在网页模式下被官方直接拒绝（`showing a file is only for the desktop app`），不在此兼容层范围内。
- 可在插件设置页手动启停，或在打开工作台时按需启动；只有引擎真正就绪时才会报告启动成功。
- 工作台外壳使用 DSH 的 slot、主题 token 与语言服务，跟随宿主明暗主题与界面语言切换。

## ⏳ 启动监督与引擎自更新

- 启动分阶段：`verifying`（二进制校验，含自更新宽限）→ `starting`（已 spawn，等待 web/gateway 就绪）→ `updating`（检测到引擎自更新信号）→ `restarting`（引擎自重启，接管新 pid）→ `ready`。状态接口与 `/api/dsh-magpie/install/status` 返回 `phase`、`update`（`state/step/version/done/total/percent/speedBps/etaSec/lastProgressAt/stalledMs/stalled`）、`errorCode`、`logPath`、`retry`。
- 信号来源（只读、防御式解析）：引擎 `GET /api/update`（`state` 的 `downloading`/`ready`，`step`：`download/retry/verify/unpack/signature`，`done/total/speed`）；`<home>/agent-home/AppData/Local/magpie/update/*/*.new`（macOS/Linux 为对应 Caches/Application Support 或 .cache/.local 路径）；`config/magpie/update-fetched.json`、`update-behind.json`；`config/magpie/gateway.json` 与 `last-version`。
- 超时（`engine/boot-policy.js`，可测试覆盖）：`baseIdleTimeoutMs=20s`（无更新信号且无进展）、`updateIdleTimeoutMs=120s`（有更新信号但无进展）、`hardCapMs=15min`（单次尝试硬上限）、`stallWarnMs=15s`（界面停滞警告）、`verifyGraceMs=60s`（哈希宽限）、`stopGraceMs=3s`（优雅停止等待）。`maxAttempts=3` 次 spawn 尝试。
- 只有失败/停滞/关闭时才停止引擎：先优雅请求再强制（Windows `taskkill /T` 然后 `/T /F`；其它 SIGTERM→SIGKILL），杀完确认进程消失。自更新期间不杀。
- 引擎自重启：`owned.exit` 后读 `gateway.json`，若 pid 变化、存活、地址匹配且进程属于同一二进制（`listEmbeddedEnginePids`），接管为当前引擎（`childPid`、`adopted`），继续探测就绪；启动阶段与就绪后都支持。找不到替代进程才报 `ENGINE_EXITED`。
- 错误码：可重试 `LOCK_BUSY`、`STALE_ENGINE`、`BOOT_TIMEOUT`、`UPDATE_STALLED`、`BOOT_HARD_CAP`、`ENGINE_EXITED`、`STOP_FAILED`、`SPAWN_FAILED`；终止 `BINARY_MISSING`、`BINARY_UNVERIFIED`、`ENGINE_CLOSED`。自动启动对可重试码按 1/2/4/8/15/30s 退避（最多 8 次，总 10 分钟），旧消息正则作为兜底。
- 校验宽限：`verifyInstalledBinaryOnce` 在哈希不符时取 `last-version` 与 `gateway.json.version` 中较大的新 tag 去官方 `SHA256SUMS` 核对；没有新 tag 且二进制刚被写入（10 分钟内）则 `pending`，由 `verifyInstalledBinaryWithGrace` 轮询最多 60 秒。官方 sums 不一致或旧二进制才是确定性失败。
- 日志：每次 spawn 的 stdout/stderr 写入 `<dataDir>/logs/engine-<时间>-<pid>.log`，保留最近 8 个、单文件上限 4MB；失败错误附带日志尾部。
- 客户端：`client.panels.js` 的 `EngineProgress` 每秒轮询 `/install/status` 渲染进度卡片；`client.status.js` 增加“引擎自更新中”状态点与 1 秒轮询。

## 🔗 模型由 Magpie 官方接入管理

本插件**不自行同步模型、不写入任何 provider**。模型列表完全由 Magpie 官方的「接入 DeepSeek Harness」功能管理——该功能会写入 `magpie-ai` provider 与默认模型。请在嵌入的官方 Magpie GUI 中使用其官方接入功能配置模型，避免与桌面版 Magpie 的模型设置冲突。

## 🧹 卸载行为

- **卸载引擎**：在插件设置页点击「卸载引擎」并确认，将删除引擎二进制与私有运行数据，但**保留** GitHub 镜像配置，之后可重新安装引擎。
- **卸载插件**：在 DSH 插件面板中移除本插件时，插件通过官方 `plugin-manager/operation` 事件识别真实卸载，随后停止 Magpie 子进程并清理 `~/.dsh/Magpie-Engine` 与 `~/.dsh/dsh-magpie-settings.json`。更新、禁用、HMR 重载与 DSH 关闭不会触发清理。插件被禁用后会在当前 DSH 进程内保留一个休眠的根上下文监听，因此同一会话内「先禁用再移除」同样会完成清理；重新启用会让旧监听失效。休眠监听随 DSH 进程存在：若禁用后重启过 DSH 再移除，不会自动清理，需先重新启用一次再移除，或手动删除残留目录。清理在卸载结算后约 1.5 秒的静默窗口后执行；若 DSH 在此之前退出或清理无法确认（数据目录仍被占用、超时等），插件会保留数据并在日志中说明，残留需手动删除。插件不写入任何 provider，卸载无需还原模型配置。

## 🔐 安全边界与已知限制

内嵌的官方 GUI 是从 GitHub 下载的第三方可执行程序。子进程仅继承平台必需的环境变量，不传递 DSH 的 API 密钥等凭据；但为了让官方「接入 DeepSeek Harness」能定位并写入 DSH 配置，会向子进程传入 `DSH_HOME`（指向本机真实 DSH 配置目录），因此该程序能读写 DSH 的 profile 配置（含模型路由），请知悉这一信任边界。

官方 GUI 页面由 DSH 自身来源提供（挂载在 `/api/dsh-magpie/ui`），iframe 中的第三方页面与 DSH 页面同源，技术上可以读取 DSH 的浏览器存储并调用 DSH 的 HTTP 接口，也能以同源身份调用本插件的状态变更接口。插件的所有 HTTP 接口仅接受回环来源地址与回环 Host；带 `Origin` / `Sec-Fetch-Site` 时必须同源，跨站请求一律拒绝。浏览器跨站请求必带这些头；两者皆无的同机请求（如 DSH 桌面端经 IPC 转发的调用）在回环来源、回环 Host 与 DSH 自身鉴权通过后放行。代理只转发白名单请求头，不会把 DSH 的认证头交给引擎。注入页面的路径重写脚本只是兼容层，不是安全边界，且从不把 GUI 视为可信组件。

SHA-256 校验仅证明程序与官方发布一致，**不证明它没有漏洞或恶意行为**。请像评估任何第三方软件一样评估它；若需要更强隔离，建议停用本插件并单独运行 Magpie。
