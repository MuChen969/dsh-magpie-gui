<div align="center">

# DSH-MAGPIE-GUI

[![npm version](https://img.shields.io/npm/v/dsh-magpie-gui?logo=npm&label=npm)](https://www.npmjs.com/package/dsh-magpie-gui)
[![npm downloads](https://img.shields.io/npm/dm/dsh-magpie-gui?logo=npm&label=downloads)](https://www.npmjs.com/package/dsh-magpie-gui)
[![GitHub stars](https://img.shields.io/github/stars/MuChen969/dsh-magpie-gui?style=social)](https://github.com/MuChen969/dsh-magpie-gui)
[![DSH Plugin](https://img.shields.io/badge/DSH-Web%20Plugin-2563eb.svg)](https://github.com/MuChen969/dsh-magpie-gui)
[![license](https://img.shields.io/badge/license-MIT-blue.svg)](#许可)

**把 Magpie 官方模型管理工作台搬进 DeepSeek Harness —— 在侧边栏直接管理供应商、路由、网关与模型接入。**
**Embed the official Magpie model workbench in DeepSeek Harness — manage providers, routes, gateways and model integration right from the sidebar.**

🌏 [简体中文](README.md) · [English](README.en.md)

</div>

> ⚠️ 本插件为社区维护的第三方插件，并非 DeepSeek AI 官方产品；内嵌的 Magpie 官方 GUI 及其二进制归其各自作者所有。

---

## ✨ 核心特性

| | |
|---|---|
| **🖥️ 官方工作台，原汁原味** | 侧边栏新增 **Magpie GUI** 入口，主区域以 iframe 承载 Magpie 官方 Web GUI —— 供应商、Agent、路由、网关、用量、脱敏、插件等功能与官方一致。工作台跟随 DSH 的明暗主题与界面语言。 |
| **🔐 浏览器登录兼容** | 在嵌入的 Magpie GUI 中点击 Gemini CLI 等订阅登录时，登录页由默认浏览器打开，界面正常进入等待授权状态；已兼容 DSH Desktop 接管 `window.open` 与 iframe 弹窗沙箱，不再误报「浏览器拦下了登录页面」。普通浏览器中真实的弹窗拦截提示仍会保留。 |
| **📁 Windows 原生文件夹选择** | 在 Magpie 的「同步与备份 → 数据文件夹 → 移动…」中点击「选择文件夹…」，Windows 上会弹出系统现代原生 `IFileOpenDialog` 选择器；选好后插件自动重启引擎完成迁移并刷新界面，Magpie 在原位置留下链接，也支持「移回本机」。非 Windows 或系统选择器不可用时保持官方 Web 模式提示。 |
| **📦 手动安装，按需下载** | 插件激活时**不自动下载**。在侧边栏 **Magpie GUI → 插件设置**（齿轮按钮）中点击「安装引擎」，从官方 GitHub 下载对应平台程序，并用官方 `SHA256SUMS` 双重校验，失败即拒绝使用。已校验的本地副本会复用；引擎自更新后的新二进制同样必须与官方 `SHA256SUMS` 一致才会被接受。 |
| **🔁 GitHub 镜像加速** | 可填写镜像地址前缀加速二进制下载，保存后长期生效；非法地址会被拒绝并提示，不会静默清空。出于安全，发布元数据与校验和始终走官方 GitHub，镜像无法影响校验结果。 |
| **🧩 独立内置实例** | 引擎运行在 DSH 管理的私有目录 `~/.dsh/Magpie-Engine`，优先复用上次的网关端口以保持 DSH 接入配置有效，不调用、不干扰本机外部安装的 Magpie。启动前会清理同一数据目录遗留的旧引擎，并在启动引擎时阻止多个 DSH 进程在同一目录同时运行引擎。 |
| **⚡ 随 DSH 自动启动** | 引擎已安装时，每次 DSH 启动自动拉起；未安装时跳过（不会偷偷下载）。也可手动启停，或打开工作台时按需启动。 |
| **🔍 重复安装检测** | 仅检测 DSH 内的其他 Magpie 插件并给出提示，避免重复占用资源。 |
| **🔗 模型由官方接入管理** | 插件**不自行同步模型、不写入任何 provider**。模型列表完全由 Magpie 官方的「接入 DeepSeek Harness」功能管理，避免与桌面版 Magpie 的模型设置冲突。 |
| **🧹 卸载遵循官方生命周期** | 从 DSH 插件面板卸载时，插件监听官方卸载事件，在真实卸载完成后停止子进程并清理引擎二进制、私有数据与镜像配置；更新、禁用、HMR 重载与 DSH 关闭均不触发清理。插件被禁用后会在当前 DSH 进程内保留一个休眠监听，因此同一会话内「先禁用再移除」同样会完成清理；若禁用后重启过 DSH，需先重新启用一次再移除，或手动删除残留目录。 |

界面沿用 DSH 官方设计语言：控件基于宿主 token，侧边栏图标为线性描边风格；官方引擎 GUI 本身不做任何改动。所有文案通过 DSH 的 Client 语言服务提供，随宿主语言切换。

---

## 📦 安装

适用于 DeepSeek Harness（DSH）`0.4.x`（含 `0.4.0-rc.1` 预发布版；`engines.dsh: ^0.4.0-rc.1`，即 ≥ 0.4.0-rc.1 且 < 0.5.0），Web 版与 Desktop 版均支持。

> 本包是 DSH 插件，通过 DSH 的插件管理安装；不是独立的 Node CLI，无需 `npm install` 到项目或全局。

### DSH Web 版

1. 在浏览器中打开你的 DSH Web 界面，进入 **插件（Plugins）** 页面，点击 **添加插件 / Add plugin**。
2. 在搜索框输入 npm 包名 `dsh-magpie-gui`，点击 **安装 / Install**。
3. 安装完成后启用 **Magpie GUI**（包名 `dsh-magpie-gui`），重启 `dsh web` 进程并刷新页面。
4. 按下方「首次使用：安装引擎」完成引擎安装。

如果 Web 实例由 `dsh web` 命令行启动，也可以在终端使用 `web` profile 安装：

```sh
dsh plugin --profile web add dsh-magpie-gui
```

如需固定版本：

```sh
  dsh plugin --profile web add dsh-magpie-gui@1.0.5
```

更新插件：

```sh
dsh plugin --profile web update dsh-magpie-gui@latest
```

安装、更新或卸载后重启 `dsh web` 并刷新页面。

### DSH Desktop 版

1. 打开 DSH Desktop 的 **设置 → 插件 → 添加插件**（也可从侧边栏 **插件（Plugins） → 添加插件 / Add plugin** 进入）。
2. 在搜索框输入 npm 包名 `dsh-magpie-gui`，点击 **安装 / Install**。
3. 安装完成后启用 **Magpie GUI**（包名 `dsh-magpie-gui`），然后**完全退出并重新打开 DSH Desktop**。
4. 按下方「首次使用：安装引擎」完成引擎安装。

> DSH Desktop 的 `desktop` profile 由 Electron 独占管理，`dsh plugin --profile desktop` 会被 CLI 拒绝；请使用插件面板安装，不要用 npm CLI 直接修改该 profile。

### Git 安装（Web / Desktop 通用）

如果 npm 包暂时不可用，或想跟随仓库主分支：在 **添加插件 / Add plugin** 中输入仓库地址 `https://github.com/MuChen969/dsh-magpie-gui.git`（也可使用 `github:MuChen969/dsh-magpie-gui`）。安装后启用 **Magpie GUI**；Desktop 需完全退出并重新打开，Web 需重启 `dsh web` 并刷新页面。随后按下方「首次使用：安装引擎」操作。

### 首次使用：安装引擎

安装插件与安装引擎是两个独立步骤；仅安装插件不会自动下载引擎。

1. 打开侧边栏 **Magpie GUI**。
2. 点击右上角齿轮进入「插件设置」，在「引擎操作」中点击「安装引擎」。
3. 等待从官方 GitHub 下载并校验完成（约 100 MB）。
4. 安装完成后点击「启动引擎」，或直接打开 Magpie GUI 按需启动；模型请在官方 GUI 中使用「接入 DeepSeek Harness」配置。

### 安装排错

| 现象 | 处理 |
|---|---|
| 插件面板搜索不到 `dsh-magpie-gui` | 直接输入完整包名；或改用精确版本 `dsh-magpie-gui@1.0.5` / Git 地址。 |
| 安装后侧边栏没有 Magpie GUI | 确认插件已启用；Desktop 完全退出并重新打开，Web 重启 `dsh web` 并刷新页面。 |
| 工作台提示引擎未安装 | 打开 **Magpie GUI → 插件设置 → 安装引擎**；插件本身不会自动下载引擎。 |
| 引擎下载很慢或失败 | 在插件设置中配置可用的 GitHub 镜像后重试；官方 GitHub 仍需可达（用于校验和）。 |

---

## 🚀 使用

1. **安装引擎**：在「Magpie GUI → 插件设置」点击「安装引擎」，从 GitHub 下载官方 Magpie 二进制（约 100 MB）并校验；已安装时按钮禁用，需先卸载才能重装。
2. **配置镜像**（可选）：官方二进制下载不畅时，在「GitHub 镜像」填入镜像前缀并保存。仅接受 `https://` 的公网域名前缀（不含账号密码，不能带查询串或片段，不能是 IP 字面量）；输入非法时保存会失败并提示原因。注意：发布元数据与 `SHA256SUMS` 始终从官方 GitHub 获取，官方地址必须可达，镜像只加速二进制下载。
3. **启动引擎**：下载完成后点「启动引擎」，或直接点侧边栏 **Magpie GUI** 按需启动。
4. **配置模型**：在嵌入的官方 GUI 中使用其「接入 DeepSeek Harness」功能——官方会写入 `magpie-ai` provider 并设置默认模型。插件本身不改任何模型路由。
5. **仅卸载引擎**：插件设置页的「卸载引擎」会删除引擎二进制与私有数据，但**保留 GitHub 镜像配置**，之后可重新安装。安装进行中点击卸载会立即中止下载。
6. **卸载插件**：在 DSH 插件面板卸载即可，自动清理 `~/.dsh/Magpie-Engine` 与 `~/.dsh/dsh-magpie-settings.json`，不留残余。清理会在卸载结算后约 1.5 秒的静默窗口后执行；若 DSH 在此之前退出，残留文件需手动删除。若曾禁用插件并重启过 DSH，休眠监听已随进程结束，请先重新启用一次再移除，或手动删除上述路径。
7. **迁移数据目录（可选）**：在 Magpie GUI 的「设置 → 同步与备份 → 数据文件夹」点击「移动…」，再点「选择文件夹…」。Windows 上会弹出系统现代原生文件夹选择器；选择目标文件夹后插件自动重启引擎并刷新界面，Magpie 把配置与缓存移动到所选目录下的 `magpie` 文件夹并在原位置留下链接。之后可用同一处的「移回本机」恢复。

---

## ⏳ 引擎自更新与启动进度

Magpie 引擎在 `magpie web` 启动约 5 秒后会自动检查更新；遇到紧急版本（release notes 带 `**Urgent release:**`）会立即整包下载（约 140 MB），随后自行安装并重启进新版本。这期间网关可能还没就绪，插件不会把“启动慢”误判为失败：

- 启动监督读取引擎自更新信号（`/api/update` 的 `state/step/done/total/speed`、更新目录的 `.new` 下载文件、`update-fetched.json` / `update-behind.json`、`gateway.json` 的 pid/version）。有信号时进入“自更新中”，**只在有实际进展时续期**，不会超时杀进程；无更新信号仍按约 20 秒基准判定。
- 网络卡住时：界面每秒刷新进度卡片（百分比、已下载/总量、速度、预计剩余、当前步骤、最近进展秒数）；15 秒无进展变琥珀色警告，120 秒仍无进展会自动停止并重试，单次启动总上限 15 分钟。
- 自更新把二进制换掉后的几秒里，哈希校验会先进入宽限期等待新版本自报版本，再按官方 `SHA256SUMS` 核对；只有核对通过才改写 sidecar，绝不运行未校验的二进制。
- 引擎自更新重启出的新进程（同端口、同 key、新 pid）会被自动接管，不报错、不误杀。
- 失败时错误带 `errorCode` 与引擎日志路径 `<dataDir>/logs/engine-*.log`（最近 8 个）；自动启动按可重试错误码指数退避（1/2/4/8/15/30 秒，总预算 10 分钟），`BINARY_UNVERIFIED` 等确定性错误不重试。

---

## 🔐 安全边界

内嵌的官方 GUI 是一个**从 GitHub 下载的第三方可执行程序**。本插件对它的处理方式：

- **双重校验**：二进制下载后、落盘后各校验一次官方 `SHA256SUMS`，失败即拒绝；元数据与校验和始终取自官方 GitHub，镜像无法影响结果。引擎自更新后若二进制哈希与本地记录不符，插件会用引擎自报的版本号去官方 GitHub 取该版本的 `SHA256SUMS` 核对，只有一致才更新本地记录并继续启动，否则拒绝启动并提示重装。
- **最小环境变量**：子进程只继承平台必需环境变量，不传递 DSH 的 API 密钥等凭据。为让官方 GUI 的「接入 DeepSeek Harness」能写入配置，会传入 `DSH_HOME`（指向真实 DSH 配置目录）——这意味着该程序能读写 DSH 的 profile 配置（含模型路由），请知悉这一信任边界。
- **下载白名单**：镜像域名先解析，若解析失败或指向回环、私网、链路本地、组播、保留或云元数据地址则拒绝，并把连接固定到通过校验的地址；重定向只允许跳转到 GitHub 自有域名。引擎二进制下载上限 300 MB（边下边写盘并计算哈希），代理返回的 HTML 上限 8 MB；其余脚本、样式、接口与流式响应不设总量上限。
- **接口防护**：所有插件 HTTP 接口仅接受回环来源地址与回环 Host；带 `Origin` / `Sec-Fetch-Site` 时必须同源，跨站请求一律 403。浏览器跨站请求必带这些头；两者皆无的同机请求（如 DSH 桌面端经 IPC 转发的调用）在回环来源、回环 Host 与 DSH 自身鉴权通过后放行。

**已知限制（务必了解）**：官方 GUI 页面由 DSH 自身来源提供（挂载在 `/api/dsh-magpie/ui`），因此 iframe 中的第三方页面与 DSH **同源**，技术上可读取 DSH 浏览器存储并调用其 HTTP 接口，也能以同源身份调用本插件的状态变更接口。这不是疏忽：曾尝试用独立回环来源实现真正的来源隔离，但在 DSH 的 Electron 窗口内会导致 iframe 白屏（多次重启可复现），只能回退。插件已移除该方案的遗留代理，接口层保持回环 + 同源校验，且从不把 GUI 视为可信组件。注入页面的路径重写脚本只是让官方界面正常工作的兼容层，**不是**安全边界，不能约束恶意页面。

需要说明：SHA-256 校验证明「程序与官方发布一致」，**不证明它没有漏洞或恶意行为**。请像评估任何第三方软件一样评估它；若需要更强隔离，建议停用本插件并单独运行 Magpie。

---

## 🔌 本地接口

所有接口仅允许本机回环地址（`127.0.0.1` / `localhost`）访问；在 DSH 默认鉴权（`required`）之外，插件自身还会校验回环来源地址、回环 Host 与同源标记：

| 接口 | 说明 |
|---|---|
| `GET /api/dsh-magpie/install/status` | 安装状态、镜像配置、重复安装检测 |
| `GET` / `POST /api/dsh-magpie/install/config` | 读取 / 保存 GitHub 镜像配置；`POST` 请求体 `{ "mirror": "https://…/" }`，留空恢复官方地址，非法输入返回 400 `invalidMirror` |
| `POST /api/dsh-magpie/install` | 手动触发下载安装（异步，轮询 status 查看进度）；不接受请求体参数，始终使用已保存的镜像配置 |
| `POST /api/dsh-magpie/uninstall-engine` | 手动卸载引擎：删除二进制与私有数据，**保留**镜像配置 |
| `GET /api/dsh-magpie/status` | 引擎状态 |
| `GET /api/dsh-magpie/gui` | 获取 GUI 挂载地址（`/api/dsh-magpie/ui/`），必要时按需启动 |
| `GET /api/dsh-magpie/ui/*` | 官方 Magpie GUI 的反向代理（页面、脚本、样式与接口） |
| `POST /api/dsh-magpie/start` / `stop` / `reset` | 启动 / 停止 / 重置引擎；`start` 与 `reset` 仅在引擎真正就绪时返回 `ok: true`，否则返回 503 `startFailed` |

---

## ❓ 常见问题

| 现象 | 说明与处理 |
|---|---|
| 下载引擎很慢或失败 | 配置可用的 GitHub 镜像前缀再下载；官方 GitHub 仍需可达（用于校验和）。 |
| 工作台提示引擎未安装 | 点击面板中的「安装引擎」，会打开本插件的「插件设置」面板，在那里点击「安装引擎」。 |
| 卸载后仍有文件残留 | 卸载会清理引擎、数据与镜像配置；Windows 上若进程短暂占用目录会重试。若清理未能确认（如数据目录仍被占用、或 DSH 在清理完成前退出），插件会保留数据并在日志中说明，稍等后可再次移除或手动删除 `~/.dsh/Magpie-Engine`、`~/.dsh/dsh-magpie-settings.json`。 |
| 保存镜像后提示无效 | 镜像只接受 `https://` 公网域名前缀；`http://`、IP 字面量、`localhost`、`.local`/`.internal` 等会被拒绝且不会保存，原配置保持不变。 |
| 检测到其他 Magpie 插件 | 本插件使用完全独立的内置实例（独立目录与网关端口），不会冲突；请自行评估是否需要两份实例。 |
| 工作台里没有模型 | 插件不自行同步模型。请在官方 Magpie GUI 中用其「接入 DeepSeek Harness」功能，由官方写入 `magpie-ai` provider。 |
| 重启 DSH 后模型无法调用 | 模型由 Magpie 官方接入管理，请在 Magpie GUI 中检查其接入状态；插件不修改任何模型路由。 |
| 登录时提示「浏览器拦下了登录页面」 | 新版已兼容内嵌界面的浏览器登录：点击「重新打开」或重新发起登录，登录页会由默认浏览器打开；若默认浏览器仍未弹出，可点击「复制链接」到浏览器中打开。 |
| 移动数据目录时无法选择文件夹 | Windows 上点击「选择文件夹…」会弹出系统现代原生文件夹选择器，选择后引擎自动重启并完成迁移；非 Windows 保持官方 Web 模式，按界面提示手动输入路径。 |
| 修改代码后界面未更新 | 按一次 DSH 界面的刷新（或重启 DSH）以加载最新插件代码。 |

---

## 📁 目录结构

```
dsh-magpie-gui/
├── index.js               # Host 入口：导出 inject / apply
├── host/                  # Host 模块：路由、设置、HTTP 守卫、自动启动、卸载清理
├── magpie-engine.js       # 引擎入口：兼容导出
├── engine/                # 引擎模块：镜像校验、下载校验、进程与锁、代理、HTML 重写、原生文件夹选择
├── uninstall-watch.js     # 卸载监听入口：兼容导出
├── uninstall/             # 卸载监听模块：事件状态机与实例代际
├── client/                # Client 端独立目录（package.json exports["./client"] → client/index.js）
│   ├── index.js           # 入口：注册 slot、locale 与外观桥接
│   ├── client.state.js    # 共享状态与翻译函数
│   ├── client.constants.js # UI 原语、常量与错误码映射
│   ├── client.locale.js   # 中英文文案
│   ├── client.icons.js    # 图标组件
│   ├── client.styles.js   # 样式与按钮类名
│   ├── client.api.js      # 后端接口封装
│   ├── client.appearance.js # 主题/语言桥接与面板切换
│   ├── client.status.js   # 引擎状态与侧边栏状态点
│   ├── client.dialog.js   # 卸载确认弹窗
│   ├── client.install-card.js # 插件设置卡片
│   └── client.panels.js   # 工作台与设置面板
├── cordis.patch.yml       # DSH Loader 补丁
├── locale/                # 中英文显示元数据
├── icon.svg               # 插件图标
├── README.md              # 默认说明（中文，本文件）
├── README.en.md           # 英文说明
└── CHANGELOG.md           # 更新记录
```

> `client/client.*.js` 的命名与同目录布局由 DSH Client 分包契约决定：入口 `client/index.js` 通过 `__ModuleLoader__.load({ id: 'dsh-magpie-gui', deps: ['./client.<name>.js'] })` 声明依赖，DSH 从入口所在目录加载这些分包。

## 更新记录

见 [CHANGELOG.md](CHANGELOG.md)。

## 🔗 相关链接

- [npm 包](https://www.npmjs.com/package/dsh-magpie-gui)
- [GitHub 仓库](https://github.com/MuChen969/dsh-magpie-gui)
- [GitHub Releases](https://github.com/MuChen969/dsh-magpie-gui/releases)
- [问题反馈](https://github.com/MuChen969/dsh-magpie-gui/issues)
- [更新记录](CHANGELOG.md)

## 许可

`MIT`（见 [LICENSE](LICENSE) 与 `package.json`）。Magpie 官方图形界面与二进制归其各自作者所有，本插件仅做嵌入与集成。
