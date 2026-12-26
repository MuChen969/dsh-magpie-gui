import { execFile, spawn } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import os from 'node:os'
import path from 'node:path'
import { chooseGatewayPort, reapStaleEngines } from './processes.js'
import { assertOpen, engineStatus } from './status.js'
import { engineError, freePort, processAlive } from './utils.js'
import { verifyInstalledBinary, managedBinaryInfo } from './version.js'

export async function stopChild(s) {
  const target = s.child
  if (!target) return
  const pid = target.pid
  const hasExited = () => target.exitCode !== null || target.signalCode !== null
  if (process.platform === 'win32' && pid) {
    const alreadyGone = hasExited() || !processAlive(pid)
    if (!alreadyGone) {
      try {
        const systemRoot = process.env.SystemRoot || process.env.WINDIR || 'C:\\Windows'
        const taskkill = path.join(systemRoot, 'System32', 'taskkill.exe')
        await new Promise((resolve) => {
          execFile(taskkill, ['/PID', String(pid), '/T', '/F'],
            { timeout: 5000, windowsHide: true }, () => resolve())
        })
      } catch { }
      if (!hasExited() && processAlive(pid)) {
        try { target.kill() } catch { }
      }
    }
    const deadline = Date.now() + 6000
    while (!hasExited() && processAlive(pid) && Date.now() < deadline) {
      await new Promise((r) => setTimeout(r, 150))
    }
    if (!hasExited() && processAlive(pid)) {
      throw engineError(`engine process ${pid} is still running after termination`)
    }
    s.child = null
    return
  }
  try { target.kill() } catch { }
  await new Promise((resolve) => {
    if (hasExited()) { resolve(); return }
    const forceTimer = setTimeout(() => { try { target.kill('SIGKILL') } catch { } }, 5000)
    const giveUpTimer = setTimeout(() => { clearTimeout(forceTimer); resolve() }, 8000)
    target.once('exit', () => { clearTimeout(forceTimer); clearTimeout(giveUpTimer); resolve() })
  })
  if (!hasExited()) {
    throw engineError(`engine process ${pid} is still running after termination`)
  }
  s.child = null
}

export async function boot(s, releaseDataDirLock) {
  assertOpen(s)
  const managed = managedBinaryInfo(s.dataDir)
  if (!managed.exists) {
    throw engineError('Magpie binary is not installed. Use the install button on the plugin page first.')
  }
  const verified = await verifyInstalledBinary(managed.file, s.home, s.logger)
  if (!verified.ok) {
    throw engineError(
      `installed binary failed verification (${verified.reason}). `
      + 'On the plugin page, use "Uninstall engine" first, then "Install engine" again.',
    )
  }
  s.binary = managed.file
  await s.fsp.mkdir(s.home, { recursive: true })

  const PASS_THROUGH = new Set([
    'PATH', 'PATHEXT', 'SystemRoot', 'SystemDrive', 'WINDIR', 'TEMP', 'TMP',
    'COMSPEC', 'NUMBER_OF_PROCESSORS', 'PROCESSOR_ARCHITECTURE', 'OS',
    'LANG', 'LC_ALL', 'LANGUAGE', 'TMPDIR',
  ])
  const env = {}
  for (const key of Object.keys(process.env)) {
    if (PASS_THROUGH.has(key) || PASS_THROUGH.has(key.toUpperCase())) env[key] = process.env[key]
  }
  const agentHome = path.join(s.home, 'agent-home')
  const roaming = path.join(agentHome, 'AppData', 'Roaming')
  const local = path.join(agentHome, 'AppData', 'Local')
  const configDir = path.join(s.home, 'config')
  const cache = path.join(s.home, 'cache')
  const data = path.join(s.home, 'data')
  const stateDir = path.join(s.home, 'state')
  for (const dir of [agentHome, roaming, local, configDir, cache, data, stateDir, path.join(configDir, 'magpie')]) {
    await s.fsp.mkdir(dir, { recursive: true })
  }
  const realDshHome = process.env.DSH_HOME || path.join(os.homedir(), '.dsh')
  Object.assign(env, {
    HOME: agentHome, USERPROFILE: agentHome,
    APPDATA: roaming, LOCALAPPDATA: local,
    XDG_CONFIG_HOME: configDir, XDG_CACHE_HOME: cache,
    XDG_DATA_HOME: data, XDG_STATE_HOME: stateDir,
    MAGPIE_NO_SHORTCUT: '1',
    DSH_HOME: realDshHome,
  })

  await reapStaleEngines(managed.file, s.logger)
  const preferredGatewayPort = await chooseGatewayPort(s.dataDir, s.logger)
  const MAX_BOOT_ATTEMPTS = 3
  let lastError = null
  for (let attempt = 1; attempt <= MAX_BOOT_ATTEMPTS; attempt++) {
    assertOpen(s)
    s.gatewayPort = attempt === 1 ? preferredGatewayPort : await chooseGatewayPort(s.dataDir, s.logger)
    s.webPort = await freePort()
    while (s.webPort === s.gatewayPort) s.webPort = await freePort()
    s.webKey = randomBytes(32).toString('hex')
    s.webBase = `http://127.0.0.1:${s.webPort}`
    s.gatewayURL = `http://127.0.0.1:${s.gatewayPort}`

    const attemptEnv = {
      ...env,
      MAGPIE_ADDR: `127.0.0.1:${s.gatewayPort}`,
      MAGPIE_WEB_KEY: s.webKey,
    }
    s.child = spawn(managed.file, ['web', '--addr', `127.0.0.1:${s.webPort}`, '--no-open'], {
      cwd: s.home, env: attemptEnv, stdio: ['ignore', 'ignore', 'pipe'], shell: false, windowsHide: true,
    })
    const owned = s.child
    let stderrTail = ''
    owned.stderr?.setEncoding?.('utf8')
    owned.stderr?.on?.('data', (chunk) => {
      stderrTail = (stderrTail + String(chunk)).slice(-2048)
    })
    owned.stderr?.on?.('error', () => { })
    let spawnError = null
    owned.once('error', (err) => { spawnError = err })
    owned.once('exit', () => {
      if (s.child === owned && s.engineState === 'ready') {
        s.engineState = 'error'
        s.error = 'Magpie engine exited'
        s.gatewayURL = ''
        s.webBase = ''
        s.webKey = ''
        void releaseDataDirLock()
      }
    })

    const cookie = `magpie_web_${s.webPort}=${s.webKey}`
    const deadline = Date.now() + 20000
    let attemptError = null
    while (Date.now() < deadline) {
      assertOpen(s)
      if (spawnError) {
        attemptError = engineError(`failed to launch Magpie binary: ${String(spawnError?.message ?? spawnError)}`)
        break
      }
      if (owned.exitCode !== null || owned.signalCode !== null) {
        const detail = stderrTail.trim()
        attemptError = engineError(
          detail
            ? `Magpie engine exited during startup: ${detail}`
            : 'Magpie engine exited during startup (port may be in use)',
        )
        break
      }
      try {
        const res = await fetch(`${s.webBase}/api/settings`, {
          headers: { cookie, accept: 'application/json' },
          redirect: 'error',
          signal: AbortSignal.timeout(1500),
        })
        const body = await res.json()
        if (res.ok && body && typeof body === 'object' && !Array.isArray(body)) {
          let gatewayReady = false
          try {
            const gw = await fetch(`${s.gatewayURL}/v1/models`, {
              headers: { accept: 'application/json' },
              redirect: 'error',
              signal: AbortSignal.timeout(1500),
            })
            if (gw.ok) {
              const gwBody = await gw.json()
              gatewayReady = Boolean(gwBody && Array.isArray(gwBody.data))
            }
          } catch { }
          if (gatewayReady) {
            if (owned.exitCode !== null || owned.signalCode !== null) {
              attemptError = engineError('Magpie engine exited during startup')
              break
            }
            s.engineState = 'ready'
            s.error = null
            s.logger?.info?.('[magpie-engine] official Web UI and gateway ready')
            return engineStatus(s)
          }
        }
      } catch { }
      await new Promise((resolve) => setTimeout(resolve, 150))
    }

    lastError = attemptError || engineError('Magpie engine did not become ready in time')
    s.gatewayURL = ''
    s.webBase = ''
    s.webKey = ''
    if (spawnError) throw lastError
    try {
      await stopChild(s)
    } catch (stopError) {
      s.logger?.warn?.(`[magpie-engine] could not stop the failed attempt: ${String(stopError?.message ?? stopError)}`)
    }
  }
  throw lastError
}
