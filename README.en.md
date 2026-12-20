<div align="center">

# dsh-magpie-gui

[![GitHub stars](https://img.shields.io/github/stars/MuChen969/dsh-magpie-gui?style=social)](https://github.com/MuChen969/dsh-magpie-gui)
[![version](https://img.shields.io/badge/version-v1.0.0-4d93f8.svg)](https://github.com/MuChen969/dsh-magpie-gui)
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
| **📦 Manual install, on demand** | Nothing is downloaded when the plugin activates. In the plugin detail page, click **Install engine** to fetch the platform binary from official GitHub and verify it against the official `SHA256SUMS` (rejecting on mismatch). Already-verified local copies are reused. |
| **🔁 GitHub mirror acceleration** | Set a mirror URL prefix to speed up binary downloads; it persists after saving. For security, release metadata and checksums always come from official GitHub — a mirror cannot influence verification. |
| **🧩 Isolated built-in instance** | The engine runs in a DSH-managed private directory `~/.dsh/Magpie-Engine` on a random port, never calling or interfering with any external Magpie installation. |
| **⚡ Auto-start with DSH** | When installed, the engine starts automatically on every DSH launch; when absent, startup is skipped (no silent download). Manual start/stop and on-demand start when opening the workbench are also supported. |
| **🔍 Duplicate detection** | Detects only other Magpie plugins inside DSH and warns you, avoiding duplicated resource usage. |
| **🔗 Models managed by the official integration** | The plugin **does not sync models or write any provider**. The model list is fully managed by Magpie's official "Connect to DeepSeek Harness" feature, avoiding conflicts with the desktop Magpie model setup. |
| **🧹 Uninstall follows the official lifecycle** | When you remove the plugin from the DSH panel, it listens for the official uninstall event, then stops the child process and cleans the engine binary, private data and mirror config. Updates, disabling, HMR reloads and DSH shutdown never trigger cleanup. |

The UI follows DSH's official design language: controls are built on host tokens and the sidebar icon is a linear stroke matching native entries; the official engine GUI itself is left untouched. All copy is provided through DSH's Client locale service and follows the host language.

---

## 📦 Installation

Requires a working DeepSeek Harness (DSH).

1. Open **Plugins** in the DSH sidebar and click **Add plugin**.
2. Paste the Git URL: `https://github.com/MuChen969/dsh-magpie-gui.git`
3. Enable **Magpie GUI** (package name `dsh-magpie-gui`) in the plugin list, then restart DSH.
4. Open the **Magpie GUI** detail page and click **Install engine** in the install area.

> The desktop `desktop` profile is managed exclusively by Electron and cannot be installed from the CLI — use the plugin panel.

---

## 🚀 Usage

1. **Install the engine**: click **Install engine** in the detail page to download and verify the official Magpie binary from GitHub (~100 MB); the button is disabled once installed (uninstall first to reinstall).
2. **Configure a mirror** (optional): if the official download is slow, set a mirror prefix under **GitHub mirror** and save. Note: release metadata and `SHA256SUMS` always come from official GitHub, so the official address must be reachable — the mirror only accelerates the binary download.
3. **Start the engine**: click **Start engine** after the download, or open the sidebar **Magpie GUI** to start it on demand.
4. **Configure models**: use the official GUI's "Connect to DeepSeek Harness" feature — the official integration writes the `magpie-ai` provider and sets the default model. The plugin never modifies any model routes.
5. **Uninstall only the engine**: **Uninstall engine** in the detail page removes the binary and private data but **keeps** the GitHub mirror config, so you can reinstall later.
6. **Uninstall the plugin**: remove it from the DSH plugin panel. It cleans `~/.dsh/Magpie-Engine` and `~/.dsh/dsh-magpie-settings.json` automatically, leaving no residue.

---

## 🔐 Security boundary

The embedded official GUI is a **third-party executable downloaded from GitHub**. Here is how the plugin handles it:

- **Double verification**: the binary is checked against the official `SHA256SUMS` both after download and after writing to disk, rejecting on mismatch; metadata and checksums always come from official GitHub, so a mirror cannot influence the result.
- **Minimal environment**: the child process inherits only platform-required environment variables and never receives DSH's API keys or other credentials. To let the official GUI's "Connect to DeepSeek Harness" locate and write DSH config, `DSH_HOME` (the real DSH config directory) is passed in — this means the program can read and write DSH's profile config (including model routes); be aware of this trust boundary.
- **Download allowlist**: mirror hosts are resolved first and rejected if they point to loopback, private, link-local or cloud-metadata addresses; redirects are allowed only to GitHub-owned domains.
- **Interface protection**: all plugin HTTP interfaces accept only loopback Host and same-origin `Sec-Fetch-Site` / `Origin` requests; cross-site requests get 403.

**Known limitation (please read)**: the official GUI is served from DSH's own origin (mounted at `/api/dsh-magpie/ui`), so the third-party page in the iframe is **same-origin** with DSH and can technically read DSH's browser storage and call its HTTP interfaces. This is not an oversight: serving the GUI from a separate loopback origin was attempted for true origin isolation, but produced a blank iframe inside DSH's Electron window (reproducible across restarts), so it had to be reverted. The leftover proxy from that design has been removed, the interfaces keep loopback + same-origin checks, and the GUI is never treated as a trusted component.

Note: SHA-256 verification proves "the program matches the official release", **not** that it has no vulnerabilities or malicious behavior. Evaluate it like any third-party software; if you need stronger isolation, disable this plugin and run Magpie separately.

---

## 🔌 Local interfaces

All interfaces accept only loopback addresses (`127.0.0.1` / `localhost`):

| Interface | Description |
|---|---|
| `GET /api/dsh-magpie/install/status` | Install status, mirror config, duplicate detection |
| `GET` / `POST /api/dsh-magpie/install/config` | Read / save GitHub mirror config |
| `POST /api/dsh-magpie/install` | Trigger manual download (async; poll status for progress) |
| `POST /api/dsh-magpie/uninstall-engine` | Manually uninstall the engine: removes binary and private data, **keeps** mirror config |
| `GET /api/dsh-magpie/status` | Engine status |
| `GET /api/dsh-magpie/gui` | Get the GUI mount URL (`/api/dsh-magpie/ui/`), starting on demand if needed |
| `GET /api/dsh-magpie/ui/*` | Reverse proxy for the official Magpie GUI (pages, scripts, styles and APIs) |
| `POST /api/dsh-magpie/start` / `stop` / `reset` | Start / stop / reset the engine |

---

## ❓ FAQ

| Symptom | Explanation & fix |
|---|---|
| Engine download is slow or fails | Configure a working GitHub mirror prefix; official GitHub must still be reachable (for checksums). |
| The workbench says the engine is not installed | Click **Install engine** in the panel — it opens this plugin's detail page. |
| Files remain after uninstall | Uninstall cleans the engine, data and mirror config; on Windows a brief file lock is retried. If residue remains, delete `~/.dsh/Magpie-Engine` and `~/.dsh/dsh-magpie-settings.json` manually. |
| Another Magpie plugin detected | This plugin uses a fully separate built-in instance (own directory and random port), so there is no conflict; decide for yourself whether you need two instances. |
| No models in the workbench | The plugin does not sync models. Use the official Magpie GUI's "Connect to DeepSeek Harness" feature so the official integration writes the `magpie-ai` provider. |
| Models fail after restarting DSH | Models are managed by Magpie's official integration; check its connection status in the Magpie GUI — the plugin does not modify model routes. |
| UI not updated after code changes | Refresh the DSH interface once (or restart DSH) to load the latest plugin code. |

---

## 📁 Structure

```
dsh-magpie-gui/
├── index.js               # Host: routes, install config, engine lifecycle
├── magpie-engine.js       # Engine: binary download & verification, process management, GUI reverse proxy, duplicate detection
├── client.js              # Client: sidebar entry, iframe panel, plugin-page install/config card
├── cordis.patch.yml       # DSH Loader patch
├── locale/                # Chinese & English display metadata
├── icon.svg               # Plugin icon
├── README.md              # Default docs (Chinese, this file's counterpart)
└── README.en.md           # English docs
```

## License

`MIT` (see [LICENSE](LICENSE) and `package.json`). The official Magpie GUI and binary belong to their respective authors; this plugin only embeds and integrates them.
