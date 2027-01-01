import path from 'node:path'
import { execFileAsync, engineError, processAlive, sleep } from './shared-utilities.js'
import { STALE_ENGINE_WAIT_MS } from './engine-constants.js'
import { hostToolEnv } from './host-environment.js'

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

async function terminateEnginePid(pid) {
  if (process.platform === 'win32') {
    const systemRoot = process.env.SystemRoot || process.env.WINDIR || 'C:\\Windows'
    const taskkill = path.join(systemRoot, 'System32', 'taskkill.exe')
    try {
      await execFileAsync(taskkill, ['/PID', String(pid), '/T', '/F'], { timeout: 5000, windowsHide: true, env: hostToolEnv() })
    } catch { }
    return
  }
  try { process.kill(pid, 'SIGTERM') } catch { }
  const deadline = Date.now() + 3000
  while (processAlive(pid) && Date.now() < deadline) await sleep(100)
  if (processAlive(pid)) {
    try { process.kill(pid, 'SIGKILL') } catch { }
  }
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
