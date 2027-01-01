<div align="center">

# dsh-magpie-gui

[![npm version](https://img.shields.io/npm/v/dsh-magpie-gui?logo=npm&label=npm)](https://www.npmjs.com/package/dsh-magpie-gui)
[![npm downloads](https://img.shields.io/npm/dm/dsh-magpie-gui?logo=npm&label=downloads)](https://www.npmjs.com/package/dsh-magpie-gui)
[![GitHub stars](https://img.shields.io/github/stars/MuChen969/dsh-magpie-gui?style=social)](https://github.com/MuChen969/dsh-magpie-gui)
[![DSH Plugin](https://img.shields.io/badge/DSH-Web%20Plugin-2563eb.svg)](https://github.com/MuChen969/dsh-magpie-gui)
[![license](https://img.shields.io/badge/license-MIT-blue.svg)](#license)

**Embed the official Magpie model workbench in DeepSeek Harness — manage providers, routes, gateways and model integration right from the sidebar.**
**把 Magpie 官方模型管理工作台搬进 DeepSeek Harness —— 在侧边栏直接管理供应商、路由、网关与模型接入。**

🌏 [简体中文](README.md) · [English](README.en.md)

</div>

> ⚠️ This is a community-maintained third-party plugin, not an official DeepSeek AI product. The embedded official Magpie GUI and its binary belong to their respective authors.

---

## ✨ Highlights

| | |
|---|---|
| **🖥️ Official workbench, untouched** | A **Magpie GUI** entry in the sidebar opens the official Magpie Web GUI in an iframe in the main area — providers, Agents, routes, gateways, usage, masking and plugins, all identical to upstream. The shell follows DSH's light/dark theme and interface language. |
| **🔐 Browser sign-in compatibility** | When you start a subscription sign-in such as Gemini CLI in the embedded Magpie GUI, the sign-in page opens in your default browser and the UI enters its normal waiting-for-authorization state. The iframe popup sandbox and DSH Desktop's `window.open` handling are bridged so the misleading "Your browser blocked the sign-in page" notice no longer appears; genuine popup blocking in a normal browser still shows the native notice. |
| **📁 Native Windows folder picker** | In Magpie's **Sync & backup → Data folder → Move…**, clicking **Choose a folder…** opens Windows' modern native `IFileOpenDialog` picker. After you choose a folder, the plugin restarts the engine to apply the move and refreshes the UI; Magpie leaves links at the old location, and **Move back** is supported too. Other platforms, or an unavailable system picker, keep the official Web-mode prompt. |
| **📦 Manual install, on demand** | Nothing is downloaded when the plugin activates. Open DSH's official **Plugins → Magpie GUI → Settings** page and click **Install engine** to fetch the platform binary from official GitHub and verify it against the official `SHA256SUMS` (rejecting on mismatch). Already-verified local copies are reused; a binary replaced by the engine's self-update is accepted only if it matches the official `SHA256SUMS` for the reported version. |
| **🔁 GitHub mirror acceleration** | Set a mirror URL prefix to speed up binary downloads; it persists after saving. Invalid addresses are rejected with a message instead of being silently cleared. For security, release metadata and checksums always come from official GitHub — a mirror cannot influence verification. |
| **🧩 Isolated built-in instance** | The engine runs in a DSH-managed private directory `~/.dsh/Magpie-Engine`. It reuses its previous gateway port when possible so the DSH connection keeps working, never calls or interferes with any external Magpie installation, clears stale engines left by the same data directory before starting, and prevents multiple DSH processes from running engines on that directory at the same time. |
| **⚡ Auto-start with DSH** | When installed, the engine starts automatically on every DSH launch; when absent, startup is skipped (no silent download). Manual start/stop and on-demand start when opening the workbench are also supported. |
| **⏳ Self-update-aware startup and logs** | About 5 seconds after starting, the engine checks for updates; an urgent release is downloaded as a full package and the engine restarts itself. The startup supervisor reads the engine's update signals, so a progressing download/install is never killed by the fixed timeout (120s without progress counts as stalled; one start is capped at 15 minutes); a new engine process from a self-restart is adopted; automatic start retries timeouts and stalls with backoff; after the binary is replaced by a self-update, verification waits up to 60 seconds and still accepts only a binary matching the official `SHA256SUMS`. Engine stderr is written to `~/.dsh/Magpie-Engine/logs/engine-*.log` (last 8 kept), and failures plus status endpoints carry the log path. |
| **🔍 Duplicate detection** | Detects only other Magpie plugins inside DSH and warns you, avoiding duplicated resource usage. |
| **🔗 Models managed by the official integration** | The plugin **does not sync models or write any provider**. The model list is fully managed by Magpie's official "Connect to DeepSeek Harness" feature, avoiding conflicts with the desktop Magpie model setup. |
| **🧹 Uninstall follows the official lifecycle** | When you remove the plugin from the DSH panel, it listens for the official uninstall event, then stops the child process and cleans the engine binary, private data and mirror config. Updates, disabling, HMR reloads and DSH shutdown never trigger cleanup. After a disable the plugin keeps a dormant watcher for the lifetime of the current DSH process, so "disable, then remove" cleans up within the same session; if DSH was restarted after disabling, re-enable the plugin once before removing it, or delete the leftover paths manually. |

The UI follows DSH's official design language: controls are built on host tokens and the sidebar icon is a linear stroke matching native entries; the official engine GUI itself is left untouched. All copy is provided through DSH's Client locale service and follows the host language.

---

## 📦 Installation

Applies to DeepSeek Harness (DSH); both DSH Web and DSH Desktop are supported, and verified live on DSH `0.4.1-alpha.1`. No `engines.dsh` restriction is declared, so any DSH version can attempt to load the plugin (older versions may have partial incompatibility due to host API differences).

> This package is a DSH plugin installed through DSH's plugin manager. It is not a standalone Node CLI and does not need `npm install` in a project or globally.

### DSH Web

1. Open your DSH Web UI in a browser, go to **Plugins**, and click **Add plugin**.
2. Enter the npm package name `dsh-magpie-gui` in the search box and click **Install**.
3. After installation, enable **Magpie GUI** (package name `dsh-magpie-gui`), restart the `dsh web` process, and refresh the page.
4. Continue with **First use: install the engine** below.

If your Web instance is started from the `dsh web` CLI, you can also install from a terminal using the `web` profile:

```sh
dsh plugin --profile web add dsh-magpie-gui
```

To pin the version:

```sh
  dsh plugin --profile web add dsh-magpie-gui@1.0.7
```

To update:

```sh
dsh plugin --profile web update dsh-magpie-gui@latest
```

Restart `dsh web` and refresh the page after installing, updating, or removing the plugin.

### DSH Desktop

1. Open **Settings → Plugins → Add plugin** in DSH Desktop (or **Plugins → Add plugin** in the sidebar).
2. Enter the npm package name `dsh-magpie-gui` in the search box and click **Install**.
3. After installation, enable **Magpie GUI** (package name `dsh-magpie-gui`), then **fully quit and reopen DSH Desktop**.
4. Continue with **First use: install the engine** below.

> The `desktop` profile is managed exclusively by Electron; `dsh plugin --profile desktop` is refused by the CLI. Use the plugin panel instead of modifying that profile with npm CLI.

### Git installation (Web / Desktop)

If the npm package is temporarily unavailable or you want to follow the repository's main branch, enter the repository URL `https://github.com/MuChen969/dsh-magpie-gui.git` (or `github:MuChen969/dsh-magpie-gui`) in **Add plugin**. After installation, enable **Magpie GUI**; fully quit and reopen DSH Desktop, or restart `dsh web` and refresh the page for Web. Then continue with **First use: install the engine**.

### First use: install the engine

Installing the plugin and installing the engine are two separate steps; installing the plugin alone never downloads the engine.

1. Open **Magpie GUI** in the sidebar.
2. Open DSH's official **Plugins → Magpie GUI → Settings** page, then click **Install engine** under engine actions.
3. Wait for the download and verification from official GitHub to finish (~100 MB).
4. After installation, click **Start engine**, or open Magpie GUI to start it on demand; configure models through the official GUI's "Connect to DeepSeek Harness" feature.

### Installation troubleshooting

| Symptom | Fix |
|---|---|
| `dsh-magpie-gui` is not found in the plugin panel | Enter the full package name; or use the exact version `dsh-magpie-gui@1.0.7` / the Git URL. |
| No Magpie GUI entry in the sidebar after installation | Make sure the plugin is enabled; fully quit and reopen DSH Desktop, or restart `dsh web` and refresh the page. |
| The workbench says the engine is not installed | Open official **Plugins → Magpie GUI → Settings → Install engine**; the plugin never downloads the engine automatically. |
| The engine download is slow or fails | Configure a working GitHub mirror on the official plugin settings page and retry; official GitHub must still be reachable (for checksums). |

---

## 🚀 Usage

1. **Install the engine**: open official **Plugins → Magpie GUI → Settings** and click **Install engine** to download and verify the official Magpie binary from GitHub (~100 MB); the button is disabled once installed (uninstall first to reinstall).
2. **Configure a mirror** (optional): if the official download is slow, set a mirror prefix under **GitHub mirror** and save. Only `https://` prefixes on public domain names are accepted (no credentials, no query string or fragment, no IP literals); invalid input fails with a message. Note: release metadata and `SHA256SUMS` always come from official GitHub, so the official address must be reachable — the mirror only accelerates the binary download.
3. **Start the engine**: click **Start engine** after the download, or open the sidebar **Magpie GUI** to start it on demand.
4. **Configure models**: use the official GUI's "Connect to DeepSeek Harness" feature — the official integration writes the `magpie-ai` provider and sets the default model. The plugin never modifies any model routes.
5. **Uninstall only the engine**: **Uninstall engine** on the official plugin settings page removes the binary and private data but **keeps** the GitHub mirror config, so you can reinstall later. Clicking it while an install is running aborts the download immediately.
6. **Uninstall the plugin**: remove it from the DSH plugin panel. It cleans `~/.dsh/Magpie-Engine` and `~/.dsh/dsh-magpie-settings.json` automatically, leaving no residue. Cleanup runs after a quiet window of about 1.5 seconds once the removal settles; if DSH exits before that, delete the leftover files manually. If the plugin was disabled and DSH was restarted in between, the dormant watcher ended with the process: re-enable the plugin once before removing it, or delete those paths manually.
7. **Move the data folder (optional)**: in the Magpie GUI, open **Settings → Sync & backup → Data folder** and click **Move…**, then **Choose a folder…**. On Windows this opens the modern native folder picker; after you choose a folder, the plugin restarts the engine and refreshes the UI. Magpie moves its config and cache into a `magpie` folder inside the chosen directory and leaves links at the old location. Use **Move back** in the same place to restore them later.

---

## 🔐 Security boundary

The embedded official GUI is a **third-party executable downloaded from GitHub**. Here is how the plugin handles it:

- **Streaming verification**: the download is hashed while streamed to disk and compared with the official `SHA256SUMS` before the atomic rename, rejecting on mismatch; metadata and checksums always come from official GitHub, so a mirror cannot influence the result. If the engine has replaced itself and the binary hash no longer matches the local record, the plugin takes the newer version reported by `last-version` / `gateway.json` and fetches that version's official `SHA256SUMS`; if the new version has not reported itself yet, it polls for up to 60 seconds. Only a match re-anchors the record and allows startup — an unverified binary is never run — otherwise startup is refused with a reinstall hint.
- **Minimal environment**: the child process inherits only platform-required environment variables and never receives DSH's API keys or other credentials. To let the official GUI's "Connect to DeepSeek Harness" locate and write DSH config, `DSH_HOME` (the real DSH config directory) is passed in — this means the program can read and write DSH's profile config (including model routes); be aware of this trust boundary.
- **Download allowlist**: mirror hosts are resolved first and rejected if resolution fails or points to loopback, private, link-local, multicast, reserved or cloud-metadata addresses; the connection is pinned to the validated addresses. Redirects are allowed only to GitHub-owned domains. Engine downloads are capped at 300 MB (streamed to disk while hashing), proxied HTML at 8 MB; other scripts, styles, API responses and streams have no total cap.
- **Interface protection**: all plugin HTTP interfaces accept only loopback peer addresses and loopback Host; when `Origin` / `Sec-Fetch-Site` are present they must be same-origin, and cross-site requests get 403. Browsers always send these headers on cross-site requests; same-machine requests carrying neither (such as DSH Desktop calls bridged over IPC) are accepted once the loopback peer, loopback Host and DSH's own authentication pass.

**Known limitation (please read)**: the official GUI is served from DSH's own origin (mounted at `/api/dsh-magpie/ui`), so the third-party page in the iframe is **same-origin** with DSH and can technically read DSH's browser storage and call its HTTP interfaces, including this plugin's state-changing endpoints. This is not an oversight: serving the GUI from a separate loopback origin was attempted for true origin isolation, but produced a blank iframe inside DSH's Electron window (reproducible across restarts), so it had to be reverted. The leftover proxy from that design has been removed, the interfaces keep loopback + same-origin checks, and the GUI is never treated as a trusted component. The path-rewriting script injected into the page is a compatibility shim for the official UI only — it is **not** a security boundary and cannot contain a hostile page.

Note: SHA-256 verification proves "the program matches the official release", **not** that it has no vulnerabilities or malicious behavior. Evaluate it like any third-party software; if you need stronger isolation, disable this plugin and run Magpie separately.

---

## 🔌 Local interfaces

All interfaces accept only loopback addresses (`127.0.0.1` / `localhost`). On top of DSH's default `required` authentication, the plugin itself checks the loopback peer address, loopback Host and same-origin markers:

| Interface | Description |
|---|---|
| `GET /api/dsh-magpie/install/status` | Install status, mirror config, duplicate detection (includes the engine log path `logPath`) |
| `GET` / `POST /api/dsh-magpie/install/config` | Read / save GitHub mirror config; `POST` body `{ "mirror": "https://…/" }`, empty restores the official address, invalid input returns 400 `invalidMirror` |
| `POST /api/dsh-magpie/install` | Trigger manual download (async; poll status for progress); takes no body fields and always uses the saved mirror config |
| `POST /api/dsh-magpie/uninstall-engine` | Manually uninstall the engine: removes binary and private data, **keeps** mirror config |
| `GET /api/dsh-magpie/status` | Engine status (includes the engine log path `logPath`) |
| `GET /api/dsh-magpie/gui` | Get the GUI mount URL (`/api/dsh-magpie/ui/`), starting on demand if needed |
| `GET /api/dsh-magpie/ui/*` | Reverse proxy for the official Magpie GUI (pages, scripts, styles and APIs) |
| `POST /api/dsh-magpie/start` / `stop` / `reset` | Start / stop / reset the engine; `start` and `reset` return `ok: true` only when the engine is actually ready, otherwise 503 `startFailed` |

---

## ❓ FAQ

| Symptom | Explanation & fix |
|---|---|
| Engine download is slow or fails | Configure a working GitHub mirror prefix; official GitHub must still be reachable (for checksums). |
| The workbench says the engine is not installed | Open DSH's official **Plugins → Magpie GUI → Settings** page and click **Install engine**. |
| Engine startup is slow or fails during a self-update | The startup supervisor keeps waiting while a self-update makes progress (120s without progress counts as stalled; one start is capped at 15 minutes). If it still fails, the error and `/api/dsh-magpie/status` carry the log path; inspect `~/.dsh/Magpie-Engine/logs/engine-*.log` (last 8 kept). Automatic start retries timeouts and stalls with backoff, and you can retry manually from the settings page. |
| Files remain after uninstall | Uninstall cleans the engine, data and mirror config; on Windows a brief file lock is retried. When cleanup cannot be confirmed (data directory still locked, or DSH exits before cleanup finishes) the plugin keeps the data and says so in the log; remove again later or delete `~/.dsh/Magpie-Engine` and `~/.dsh/dsh-magpie-settings.json` manually. |
| Saving a mirror reports it is invalid | Mirrors must be `https://` prefixes on public domain names; `http://`, IP literals, `localhost`, `.local`/`.internal` and similar are rejected without saving and the previous setting stays in effect. |
| Another Magpie plugin detected | This plugin uses a fully separate built-in instance (own directory and gateway port), so there is no conflict; decide for yourself whether you need two instances. |
| No models in the workbench | The plugin does not sync models. Use the official Magpie GUI's "Connect to DeepSeek Harness" feature so the official integration writes the `magpie-ai` provider. |
| Models fail after restarting DSH | Models are managed by Magpie's official integration; check its connection status in the Magpie GUI — the plugin does not modify model routes. |
| Sign-in shows "Your browser blocked the sign-in page" | Current versions bridge browser sign-in for the embedded UI: click **Open again** or start sign-in again and the page opens in your default browser. If no browser window appears, use **Copy link** and open it in a browser. |
| No folder picker when moving the data folder | On Windows, **Choose a folder…** opens the modern native folder picker and the engine restarts automatically to complete the move. Other platforms keep the official Web-mode behavior and ask for a typed path. |
| UI not updated after code changes | Refresh the DSH interface once (or restart DSH) to load the latest plugin code. |

---

## 📁 Structure

```
dsh-magpie-gui/
├── index.js               # Host entry: exports inject / apply
├── host/                  # Host modules (formal full-word names): routes, settings store, HTTP response, auto-start, runtime
├── magpie-engine.js       # Engine entry: compatibility exports
├── engine/                # Engine modules (formal full-word names): binary download/verification, mirror & IP validation, process & lock, reverse proxy, HTML rewrite, native folder picker
│   ├── self-update-signals.js # Engine self-update signal sampling (/api/update, *.new, gateway.json)
│   └── engine-log.js        # Engine stderr log persistence and rotation
├── uninstall-watch.js     # Uninstall watcher entry: compatibility exports
├── uninstall/             # Uninstall watcher modules: event state machine & instance generation
├── client/                # Client directory (package.json exports["./client"] → client/index.js)
│   ├── index.js           # Entry: slot registration, locale & appearance bridge
│   ├── client.shared-state.js       # Shared state and translate function
│   ├── client.ui-constants.js       # UI primitives, constants and error code maps
│   ├── client.localization.js       # Chinese / English dictionaries
│   ├── client.icon-components.js    # Icon components
│   ├── client.style-definitions.js  # Styles and button class names
│   ├── client.backend-api.js        # Backend API helpers
│   ├── client.appearance-bridge.js  # Theme / locale bridge
│   ├── client.status-indicator.js   # Engine status and sidebar status dot
│   ├── client.uninstall-dialog.js   # Uninstall confirmation dialog
│   ├── client.settings-controller.js # Settings state and actions
│   ├── client.engine-status-section.js # Engine status display
│   ├── client.mirror-settings-section.js # Mirror settings display
│   ├── client.engine-actions-section.js # Engine actions display
│   ├── client.download-progress.js  # Download progress display
│   ├── client.settings-card.js      # Settings card composition
│   ├── client.bundle-settings-page.js # Official plugins.bundle.config entry
│   └── client.workbench-panels.js   # Workbench panel
├── cordis.patch.yml       # DSH Loader patch
├── docs/DETAIL.md         # Plugin detail guide and security boundaries
├── locale/                # Chinese & English display metadata
├── icon.svg               # Plugin icon
├── README.md              # Default docs (Chinese, this file's counterpart)
├── README.en.md           # English docs
└── CHANGELOG.md           # Release history
```

> All modules use formal full-word kebab-case names. The `client/client.*.js` naming and sibling layout follow the DSH Client chunk contract: the entry `client/index.js` declares dependencies via `__ModuleLoader__.load({ id: 'dsh-magpie-gui', deps: ['./client.<name>.js'] })`, and DSH loads those chunks from the entry's directory.

## Changelog

See [CHANGELOG.md](CHANGELOG.md).

## 🔗 Links

- [npm package](https://www.npmjs.com/package/dsh-magpie-gui)
- [GitHub repository](https://github.com/MuChen969/dsh-magpie-gui)
- [GitHub Releases](https://github.com/MuChen969/dsh-magpie-gui/releases)
- [Issues](https://github.com/MuChen969/dsh-magpie-gui/issues)
- [Changelog](CHANGELOG.md)

## License

`MIT` (see [LICENSE](LICENSE) and `package.json`). The official Magpie GUI and binary belong to their respective authors; this plugin only embeds and integrates them.
