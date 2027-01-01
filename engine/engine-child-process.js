import { execFile, spawn } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import os from 'node:os'
import path from 'node:path'
import { chooseGatewayPort } from './gateway-port-selection.js'
import { reapStaleEngines } from './process-management.js'
import { assertOpen } from './engine-status.js'
import { handleReadyExit, waitForEngineReady } from './engine-readiness.js'
import { openEngineLog } from './engine-log.js'
import { engineError, freePort, processAlive, sleep } from './shared-utilities.js'
import { verifyInstalledBinary, managedBinaryInfo } from './binary-version-verification.js'

export async function stopChild(s) {
  const target = s.child
  const pid = target?.pid ?? s.childPid
  if (!pid) {
    s.child = null
    s.childPid = null
    s.adopted = false
    return
  }
  const isTarget = Boolean(target && target.pid === pid)
  const hasExited = () => isTarget
    ? (target.exitCode !== null || target.signalCode !== null)
    : !processAlive(pid)
  const gone = () => hasExited() || !processAlive(pid)
  const waitGone = async (ms) => {
    const deadline = Date.now() + ms
    while (!gone() && Date.now() < deadline) await sleep(100)
  }
  const signal = (sig) => {
    try {
      if (isTarget) target.kill(sig)
      else process.kill(pid, sig)
    } catch { }
  }
  if (process.platform === 'win32') {
    if (!gone()) {
      try {
        const systemRoot = process.env.SystemRoot || process.env.WINDIR || 'C:\\Windows'
        const taskkill = path.join(systemRoot, 'System32', 'taskkill.exe')
        await new Promise((resolve) => {
          execFile(taskkill, ['/PID', String(pid), '/T', '/F'],
            { timeout: 5000, windowsHide: true }, () => resolve())
        })
      } catch { }
      if (!gone()) signal()
    }
  } else {
    signal('SIGTERM')
    await waitGone(5000)
    if (!gone()) signal('SIGKILL')
  }
  await waitGone(6000)
  if (!gone()) {
    throw engineError(`engine process ${pid} is still running after termination`)
  }
  s.child = null
  s.childPid = null
  s.adopted = false
}

export async function boot(s, releaseDataDirLock) {
  assertOpen(s)
  const managed = managedBinaryInfo(s.dataDir)
  if (!managed.exists) {
    throw engineError('Magpie binary is not installed. Use the install button on the plugin page first.')
  }
  const verified = await verifyInstalledBinary(managed.file, s.home, s.logger, {
    shouldStop: () => Boolean(s.closed || s.closing),
  })
  if (s.closed || s.closing) throw engineError('engine is closed')
  if (!verified.ok) {
    throw engineError(
      `installed binary failed verification (${verified.reason}). `
      + 'Retry the start; if it still fails, use "Uninstall engine" on the plugin page and then "Install engine" again.',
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
    s.childPid = owned.pid || null
    s.adopted = false
    const spawnState = { spawnError: null, stderrTail: '' }
    const log = openEngineLog(s, owned.pid)
    if (log) s.logPath = log.file
    owned.stderr.setEncoding('utf8')
    owned.stderr.on('data', (chunk) => {
      const text = String(chunk)
      spawnState.stderrTail = (spawnState.stderrTail + text).slice(-2048)
      log?.write(text)
    })
    owned.stderr.on('error', () => { })
    owned.once('error', (err) => { spawnState.spawnError = err })
    owned.once('exit', () => {
      log?.close()
      if (s.child !== owned || s.engineState !== 'ready') return
      void handleReadyExit(s, owned.pid, releaseDataDirLock)
    })

    const readiness = await waitForEngineReady(s, owned, spawnState)
    if (readiness.status) return readiness.status
    lastError = readiness.error
    if (lastError && s.logPath) {
      const message = String(lastError.message ?? lastError).replace(/^\[magpie-engine\]\s*/, '')
      lastError = engineError(`${message} (log: ${s.logPath})`)
    }
    s.gatewayURL = ''
    s.webBase = ''
    s.webKey = ''
    if (spawnState.spawnError) throw lastError
    try {
      await stopChild(s)
    } catch (stopError) {
      s.logger?.warn?.(`[magpie-engine] could not stop the failed attempt: ${String(stopError?.message ?? stopError)}`)
    }
  }
  throw lastError
}
