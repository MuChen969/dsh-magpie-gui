import { execFile, spawn } from 'node:child_process'
import { promises as fsp, statSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { execFileAsync, engineError, freePort, portIsFree, processAlive, readJsonFile, sleep } from './utils.js'
import { ENGINE_ADDRESS_FILE, FOLDER_REVEAL_ROUTES, FOLDER_REVEAL_ERROR_PREFIX, STALE_ENGINE_WAIT_MS } from './constants.js'

export function hostToolEnv(extra = {}) {
  const env = {}
  for (const key of [
    'SystemRoot', 'WINDIR', 'PATH', 'TEMP', 'TMP', 'COMSPEC', 'USERPROFILE', 'APPDATA', 'LOCALAPPDATA',
    'HOME', 'LANG', 'LC_ALL',
    // Linux desktop session variables needed by xdg-open to reach the file manager.
    'DISPLAY', 'WAYLAND_DISPLAY', 'XAUTHORITY', 'XDG_RUNTIME_DIR', 'DBUS_SESSION_BUS_ADDRESS',
    'XDG_CURRENT_DESKTOP', 'XDG_SESSION_TYPE', 'XDG_DATA_DIRS', 'XDG_CONFIG_DIRS',
  ]) {
    if (process.env[key] !== undefined) env[key] = process.env[key]
  }
  return { ...env, ...extra }
}

export async function openFolderOnHost(folder, { home, logger } = {}) {
  let target = String(folder ?? '').trim()
  if (target.startsWith('~/') || target.startsWith('~\\')) target = path.join(home || os.homedir(), target.slice(2))
  if (!target || !path.isAbsolute(target)) return false
  // Never let an upstream error make the host probe a UNC share (SMB).
  if (process.platform === 'win32' && /^[\\/]{2}/.test(target)) return false
  try {
    if (!statSync(target).isDirectory()) return false
  } catch {
    return false
  }
  const systemRoot = process.env.SystemRoot || process.env.WINDIR || 'C:\\Windows'
  const command = process.platform === 'win32'
    ? path.join(systemRoot, 'explorer.exe')
    : process.platform === 'darwin' ? 'open' : 'xdg-open'
  try {
    const child = spawn(command, [target], { detached: true, stdio: 'ignore', windowsHide: false, env: hostToolEnv() })
    const started = await new Promise((resolve) => {
      const timer = setTimeout(() => resolve(true), 1500)
      child.once('spawn', () => { clearTimeout(timer); resolve(true) })
      child.once('error', (error) => {
        clearTimeout(timer)
        logger?.warn?.(`[magpie-engine] could not open folder ${target}: ${String(error?.message ?? error)}`)
        resolve(false)
      })
    })
    child.unref()
    return started
  } catch (error) {
    logger?.warn?.(`[magpie-engine] could not open folder ${target}: ${String(error?.message ?? error)}`)
    return false
  }
}

const PICK_FOLDER_CSHARP = `
using System;
using System.Runtime.InteropServices;

public static class MagpieFolderPicker
{
    private const uint FOS_PICKFOLDERS = 0x00000020;
    private const uint FOS_FORCEFILESYSTEM = 0x00000040;
    private const uint FOS_PATHMUSTEXIST = 0x00000800;
    private const uint FOS_NOCHANGEDIR = 0x00000008;
    private const uint SIGDN_FILESYSPATH = 0x80058000;
    private const int ERROR_CANCELLED = unchecked((int)0x800704C7);
    private static readonly Guid IShellItemIid = new Guid("43826D1E-E718-42EE-BC55-A1E261C37BFE");

    [ComImport, Guid("DC1C5A9C-E88A-4dde-A5A1-60F82A20AEF7")]
    private class FileOpenDialogRCW { }

    [ComImport, Guid("43826D1E-E718-42EE-BC55-A1E261C37BFE"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    private interface IShellItem
    {
        void BindToHandler(IntPtr pbc, ref Guid bhid, ref Guid riid, out IntPtr ppv);
        void GetParent(out IShellItem ppsi);
        void GetDisplayName(uint sigdnName, out IntPtr ppszName);
        void GetAttributes(uint sfgaoMask, out uint psfgaoAttribs);
        void Compare(IShellItem psi, uint hint, out int piOrder);
    }

    // IFileOpenDialog inherits IModalWindow and IFileDialog; the vtable order must stay exactly like this.
    [ComImport, Guid("D57C7288-D4AD-4768-BE02-9D969532D960"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    private interface IFileOpenDialog
    {
        [PreserveSig] int Show(IntPtr parent);
        void SetFileTypes(uint cFileTypes, IntPtr rgFilterSpec);
        void SetFileTypeIndex(uint iFileType);
        void GetFileTypeIndex(out uint piFileType);
        void Advise(IntPtr pfde, out uint pdwCookie);
        void Unadvise(uint dwCookie);
        void SetOptions(uint fos);
        void GetOptions(out uint pfos);
        void SetDefaultFolder(IShellItem psi);
        void SetFolder(IShellItem psi);
        void GetFolder(out IShellItem ppsi);
        void GetCurrentSelection(out IShellItem ppsi);
        void SetFileName([MarshalAs(UnmanagedType.LPWStr)] string pszName);
        void GetFileName([MarshalAs(UnmanagedType.LPWStr)] out string pszName);
        void SetTitle([MarshalAs(UnmanagedType.LPWStr)] string pszTitle);
        void SetOkButtonLabel([MarshalAs(UnmanagedType.LPWStr)] string pszText);
        void SetFileNameLabel([MarshalAs(UnmanagedType.LPWStr)] string pszLabel);
        void GetResult(out IShellItem ppsi);
        void AddPlace(IShellItem psi, int fdap);
        void SetDefaultExtension([MarshalAs(UnmanagedType.LPWStr)] string pszDefaultExtension);
        void Close(int hr);
        void SetClientGuid(ref Guid guid);
        void ClearClientData();
        void SetFilter(IntPtr pFilter);
        void GetResults(out IntPtr ppenum);
        void GetSelectedItems(out IntPtr ppsai);
    }

    [DllImport("shell32.dll", CharSet = CharSet.Unicode, PreserveSig = true)]
    private static extern int SHCreateItemFromParsingName(
        [MarshalAs(UnmanagedType.LPWStr)] string pszPath, IntPtr pbc, ref Guid riid,
        [MarshalAs(UnmanagedType.Interface)] out IShellItem ppv);

    public static string Pick(string startPath, string title)
    {
        IFileOpenDialog dialog = (IFileOpenDialog)new FileOpenDialogRCW();
        try
        {
            uint options;
            dialog.GetOptions(out options);
            dialog.SetOptions(options | FOS_PICKFOLDERS | FOS_FORCEFILESYSTEM | FOS_PATHMUSTEXIST | FOS_NOCHANGEDIR);
            if (!string.IsNullOrEmpty(title)) dialog.SetTitle(title);
            if (!string.IsNullOrEmpty(startPath) && System.IO.Directory.Exists(startPath))
            {
                IShellItem folder;
                Guid iid = IShellItemIid;
                if (SHCreateItemFromParsingName(startPath, IntPtr.Zero, ref iid, out folder) == 0 && folder != null)
                {
                    dialog.SetFolder(folder);
                    Marshal.ReleaseComObject(folder);
                }
            }
            int hr = dialog.Show(IntPtr.Zero);
            if (hr == ERROR_CANCELLED) return null;
            if (hr != 0) Marshal.ThrowExceptionForHR(hr);
            IShellItem result;
            dialog.GetResult(out result);
            try
            {
                IntPtr pszPath;
                result.GetDisplayName(SIGDN_FILESYSPATH, out pszPath);
                try { return Marshal.PtrToStringUni(pszPath); }
                finally { if (pszPath != IntPtr.Zero) Marshal.FreeCoTaskMem(pszPath); }
            }
            finally { if (result != null) Marshal.ReleaseComObject(result); }
        }
        finally { Marshal.ReleaseComObject(dialog); }
    }
}
`

const PICK_FOLDER_SCRIPT = [
  "$ErrorActionPreference = 'Stop'",
  `Add-Type -TypeDefinition ([System.Text.Encoding]::UTF8.GetString([System.Convert]::FromBase64String('${Buffer.from(PICK_FOLDER_CSHARP, 'utf8').toString('base64')}')))`,
  '$result = [MagpieFolderPicker]::Pick($env:MAGPIE_PICK_START, $env:MAGPIE_PICK_TITLE)',
  'if ($result) {',
  '  [Console]::Out.Write([System.Convert]::ToBase64String([System.Text.Encoding]::UTF8.GetBytes($result)))',
  '}',
].join('\n')

// Magpie's web build cannot open a native folder picker (its datafolder/move API asks for a `dir`).
// DSH Desktop runs on the user's machine, so show the real Windows picker here and let the proxy inject the choice.
// Returns the chosen path, '' when the user cancels, or null when no picker is available/failed.
export async function pickFolderOnHost({ logger, start } = {}) {
  if (process.platform !== 'win32') return null
  const systemRoot = process.env.SystemRoot || process.env.WINDIR || 'C:\\Windows'
  const powershell = path.join(systemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')
  const initial = start || process.env.USERPROFILE || os.homedir()
  const env = hostToolEnv({
    MAGPIE_PICK_START: initial || '',
    MAGPIE_PICK_TITLE: '选择 Magpie 数据的新位置',
  })
  try {
    const { stdout } = await execFileAsync(powershell, [
      '-NoProfile', '-STA', '-ExecutionPolicy', 'Bypass', '-Command', PICK_FOLDER_SCRIPT,
    ], { env, timeout: 10 * 60 * 1000, windowsHide: true, maxBuffer: 64 * 1024 })
    const encoded = String(stdout ?? '').trim()
    if (!encoded) return ''
    const chosen = Buffer.from(encoded, 'base64').toString('utf8')
    return chosen || ''
  } catch (error) {
    logger?.warn?.(`[magpie-engine] could not show the host folder picker: ${String(error?.message ?? error)}`)
    return null
  }
}

export function folderRevealRoute(pathname) {
  return FOLDER_REVEAL_ROUTES.get(pathname) || null
}

export function folderRevealErrorPath(text) {
  try {
    const message = String(JSON.parse(text)?.error ?? '')
    if (!message.startsWith(FOLDER_REVEAL_ERROR_PREFIX)) return ''
    return message.slice(FOLDER_REVEAL_ERROR_PREFIX.length).trim()
  } catch {
    return ''
  }
}

function readPreferredGatewayPort(dataDir) {
  const saved = Number(readJsonFile(path.join(dataDir, ENGINE_ADDRESS_FILE))?.gatewayPort)
  if (Number.isInteger(saved) && saved > 0 && saved <= 65535) return saved
  const gateway = readJsonFile(path.join(dataDir, 'magpie', 'config', 'magpie', 'gateway.json'))
  const match = /^127\.0\.0\.1:(\d{1,5})$/.exec(String(gateway?.addr ?? ''))
  const port = match ? Number(match[1]) : 0
  return port > 0 && port <= 65535 ? port : 0
}

async function saveGatewayPortState(dataDir, port) {
  await fsp.mkdir(dataDir, { recursive: true })
  const file = path.join(dataDir, ENGINE_ADDRESS_FILE)
  const tmp = `${file}.${process.pid}.tmp`
  await fsp.writeFile(tmp, `${JSON.stringify({ gatewayPort: port, updatedAt: new Date().toISOString() })}\n`, { mode: 0o600 })
  await fsp.rename(tmp, file)
}

export async function chooseGatewayPort(dataDir, logger) {
  const preferred = readPreferredGatewayPort(dataDir)
  const port = preferred && await portIsFree(preferred) ? preferred : await freePort()
  try {
    await saveGatewayPortState(dataDir, port)
  } catch (error) {
    logger?.warn?.(`[magpie-engine] could not persist gateway port ${port}: ${String(error?.message ?? error)}`)
  }
  return port
}

export async function listEmbeddedEnginePids(binary, logger) {
  const pids = new Set()
  if (process.platform === 'win32') {
    const systemRoot = process.env.SystemRoot || process.env.WINDIR || 'C:\\Windows'
    const powershell = path.join(systemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')
    const name = path.basename(binary).replace(/'/g, "''")
    const script = [
      "$ErrorActionPreference='SilentlyContinue'",
      `Get-CimInstance Win32_Process -Filter "Name='${name}'" |`,
      'Where-Object { $_.ExecutablePath -and [string]::Equals($_.ExecutablePath, $env:MAGPIE_ENGINE_BINARY, [System.StringComparison]::OrdinalIgnoreCase) } |',
      'ForEach-Object { [int]$_.ProcessId }',
    ].join('\n')
    try {
      const { stdout } = await execFileAsync(powershell, [
        '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', script,
      ], {
        env: hostToolEnv({ MAGPIE_ENGINE_BINARY: binary }),
        timeout: 15000,
        windowsHide: true,
        maxBuffer: 1024 * 1024,
      })
      for (const token of String(stdout).split(/\s+/)) {
        const pid = Number(token)
        if (Number.isInteger(pid) && pid > 0) pids.add(pid)
      }
    } catch (error) {
      const message = String(error?.message ?? error)
      logger?.warn?.(`[magpie-engine] could not enumerate running engine processes: ${message}`)
      throw engineError(`could not inspect running Magpie engine processes: ${message}`)
    }
  } else {
    try {
      const { stdout } = await execFileAsync('ps', ['-ww', '-ax', '-o', 'pid=', '-o', 'command='], {
        timeout: 15000,
        maxBuffer: 4 * 1024 * 1024,
        env: hostToolEnv(),
      })
      for (const line of String(stdout).split(/\r?\n/)) {
        const match = /^\s*(\d+)\s+(.*)$/.exec(line)
        if (!match) continue
        const command = match[2].trim()
        if (command === binary || command.startsWith(`${binary} `)) pids.add(Number(match[1]))
      }
    } catch (error) {
      const message = String(error?.message ?? error)
      logger?.warn?.(`[magpie-engine] could not enumerate running engine processes: ${message}`)
      throw engineError(`could not inspect running Magpie engine processes: ${message}`)
    }
  }
  pids.delete(process.pid)
  return [...pids].filter(processAlive)
}

// Stop an engine process tree. With `graceMs > 0` a graceful request goes
// first (taskkill without /F on Windows, SIGTERM elsewhere) and only a
// process still alive after that grace is forced. `waitMs` bounds the final
// wait for the process to disappear.
export async function terminateEnginePid(pid, { graceMs = 0, waitMs = 6000 } = {}) {
  if (!Number.isInteger(pid) || pid <= 0) return
  if (process.platform === 'win32') {
    const systemRoot = process.env.SystemRoot || process.env.WINDIR || 'C:\\Windows'
    const taskkill = path.join(systemRoot, 'System32', 'taskkill.exe')
    if (graceMs > 0 && processAlive(pid)) {
      await new Promise((resolve) => {
        execFile(taskkill, ['/PID', String(pid), '/T'], { timeout: 5000, windowsHide: true, env: hostToolEnv() }, () => resolve())
      })
      const deadline = Date.now() + graceMs
      while (processAlive(pid) && Date.now() < deadline) await sleep(150)
    }
    if (processAlive(pid)) {
      await new Promise((resolve) => {
        execFile(taskkill, ['/PID', String(pid), '/T', '/F'], { timeout: 5000, windowsHide: true, env: hostToolEnv() }, () => resolve())
      })
    }
  } else {
    try { process.kill(pid, 'SIGTERM') } catch { }
    if (graceMs > 0) {
      const deadline = Date.now() + graceMs
      while (processAlive(pid) && Date.now() < deadline) await sleep(100)
    }
    if (processAlive(pid)) {
      try { process.kill(pid, 'SIGKILL') } catch { }
    }
  }
  const deadline = Date.now() + waitMs
  while (processAlive(pid) && Date.now() < deadline) await sleep(150)
}

export async function reapStaleEngines(binary, logger) {
  const pids = await listEmbeddedEnginePids(binary, logger)
  if (pids.length === 0) return []
  logger?.warn?.(`[magpie-engine] stopping stale embedded engine(s): ${pids.join(', ')}`)
  await Promise.all(pids.map((pid) => terminateEnginePid(pid)))
  const deadline = Date.now() + STALE_ENGINE_WAIT_MS
  while (pids.some((pid) => processAlive(pid)) && Date.now() < deadline) await sleep(150)
  const survivors = pids.filter((pid) => processAlive(pid))
  if (survivors.length > 0) {
    throw engineError(`stale Magpie engine process(es) ${survivors.join(', ')} could not be stopped`)
  }
  return pids
}
