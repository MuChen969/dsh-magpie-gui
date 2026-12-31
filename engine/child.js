import { spawn } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { createWriteStream, mkdirSync, readdirSync, statSync, unlinkSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { chooseGatewayPort, reapStaleEngines, terminateEnginePid, listEmbeddedEnginePids } from './processes.js'
import { assertOpen, engineStatus } from './status.js'
import { engineError, freePort, processAlive, sleep } from './utils.js'
import { verifyInstalledBinaryWithGrace, managedBinaryInfo } from './version.js'
import { buildProgress, progressKey, readGatewayInfo, sampleUpdateSignals } from './self-update.js'

function pidAlive(s) {
  const pid = s.childPid || s.child?.pid
  if (!pid) return false
  if (s.child && s.child.pid === pid && s.child.exitCode === null && s.child.signalCode === null) return true
  return processAlive(pid)
}

function adoptEngine(s, pid) {
  s.child = null
  s.childPid = pid
  s.adopted = true
}

// Keep the engine's stdout/stderr on disk so a failed start can be diagnosed
// (the old code kept only the last 2KB in memory and threw it away).
function openEngineLog(s, pid) {
  const dir = path.join(s.dataDir, 'logs')
  mkdirSync(dir, { recursive: true })
  try {
    const files = readdirSync(dir)
      .filter((n) => /^engine-.*\.log$/.test(n))
      .map((n) => { try { return { n, m: statSync(path.join(dir, n)).mtimeMs } } catch { return null } })
      .filter(Boolean)
      .sort((a, b) => b.m - a.m)
    const keep = Math.max(1, s.bootPolicy.logKeepFiles ?? 8)
    for (const f of files.slice(keep - 1)) { try { unlinkSync(path.join(dir, f.n)) } catch { } }
  } catch { }
  const stamp = new Date().toISOString().replace(/[:.]/g, '-')
  const file = path.join(dir, `engine-${stamp}-${pid || 0}.log`)
  let stream = null
  let written = 0
  try { stream = createWriteStream(file, { flags: 'a' }) } catch { }
  stream?.on?.('error', () => { })
  const max = s.bootPolicy.logMaxBytes ?? 4 * 1024 * 1024
  return {
    file,
    write(text) {
      if (!stream || written >= max) return
      written += text.length
      try { stream.write(text) } catch { }
    },
    close() { try { stream?.end() } catch { } },
  }
}

// Stop the engine process tree. With `graceMs > 0` a graceful request goes
// first and only a process still alive after that grace is forced.
export async function stopChild(s, options = {}) {
  const child = s.child
  const pid = (child && Number.isInteger(child.pid)) ? child.pid : s.childPid
  if (!pid) {
    s.child = null
    s.childPid = null
    s.adopted = false
    return
  }
  const graceMs = options.graceMs ?? 0
  const waitMs = options.waitMs ?? 6000
  const stillThere = () => processAlive(pid)
  if (stillThere()) await terminateEnginePid(pid, { graceMs, waitMs })
  if (child && child.pid === pid) {
    // The OS process may be gone while the exit event has not been delivered
    // to the ChildProcess handle yet; give it a moment to settle.
    const deadline = Date.now() + 1500
    while (child.exitCode === null && child.signalCode === null && Date.now() < deadline) {
      await sleep(25)
    }
  }
  if (stillThere()) {
    throw engineError(`engine process ${pid} is still running after termination`, 'STOP_FAILED')
  }
  s.child = null
  s.childPid = null
  s.adopted = false
}

async function probeReadiness(s, cookie, timeoutMs) {
  let webOk = false
  let gatewayOk = false
  try {
    const res = await fetch(`${s.webBase}/api/settings`, {
      headers: { cookie, accept: 'application/json' },
      redirect: 'error',
      signal: AbortSignal.timeout(timeoutMs),
    })
    if (res.ok) {
      const body = await res.json().catch(() => null)
      webOk = Boolean(body && typeof body === 'object' && !Array.isArray(body))
    }
  } catch { }
  if (webOk) {
    try {
      const gw = await fetch(`${s.gatewayURL}/v1/models`, {
        headers: { accept: 'application/json' },
        redirect: 'error',
        signal: AbortSignal.timeout(timeoutMs),
      })
      if (gw.ok) {
        const gwBody = await gw.json().catch(() => null)
        gatewayOk = Boolean(gwBody && Array.isArray(gwBody.data))
      }
    } catch { }
  }
  return { webOk, gatewayOk }
}

// After a self-update the engine restarts itself into the new binary: a new
// pid serves the same web port (same key) and gateway port. `gateway.json`
// names it. Returns the new pid once it is confirmed to be our engine.
async function waitForReplacement(s, oldPid, timeoutMs) {
  const binary = s.binary || managedBinaryInfo(s.dataDir).file
  const listPids = s.bootPolicy.listEnginePids || listEmbeddedEnginePids
  const deadline = Date.now() + timeoutMs
  for (;;) {
    const gw = readGatewayInfo(s.home)
    if (gw && gw.pid && gw.pid !== oldPid && processAlive(gw.pid)) {
      const addrOk = !s.gatewayPort || !gw.addr || gw.addr === `127.0.0.1:${s.gatewayPort}`
      if (addrOk) {
        try {
          const pids = await listPids(binary, s.logger)
          if (Array.isArray(pids) && pids.includes(gw.pid)) return gw.pid
        } catch { }
      }
    }
    if (Date.now() >= deadline || s.closing || s.closed) return null
    await sleep(250)
  }
}

// The engine exited while the plugin considered it ready. It may have
// restarted itself into a new version - adopt that process instead of
// reporting an error; otherwise mark the engine as gone.
async function handleSteadyExit(s, oldPid, releaseDataDirLock) {
  const policy = s.bootPolicy
  const replacement = await waitForReplacement(s, oldPid, policy.replacementWaitMs)
  if (!replacement) {
    if (s.engineState === 'ready' || s.engineState === 'starting') {
      s.engineState = 'error'
      s.error = 'Magpie engine exited'
      s.errorCode = 'ENGINE_EXITED'
      s.phase = 'error'
      s.gatewayURL = ''
      s.webBase = ''
      s.webKey = ''
      s.childPid = null
      void releaseDataDirLock()
    }
    return
  }
  adoptEngine(s, replacement)
  s.phase = 'restarting'
  s.logger?.info?.(`[magpie-engine] engine restarted itself into pid ${replacement}; adopting it`)
  const cookie = `magpie_web_${s.webPort}=${s.webKey}`
  const deadline = Date.now() + 15000
  while (Date.now() < deadline && !s.closing && processAlive(replacement)) {
    const r = await probeReadiness(s, cookie, policy.probeTimeoutMs)
    if (r.webOk && r.gatewayOk) {
      s.phase = 'ready'
      s.error = null
      s.errorCode = null
      return
    }
    await sleep(policy.readyPollMs)
  }
  if (s.engineState === 'ready' && !s.closing) {
    s.engineState = 'error'
    s.error = 'Magpie engine exited after restart'
    s.errorCode = 'ENGINE_EXITED'
    s.phase = 'error'
    s.gatewayURL = ''
    s.webBase = ''
    s.webKey = ''
    s.childPid = null
    void releaseDataDirLock()
  }
}

// One spawn + supervised readiness wait. Resolves with engineStatus() when
// ready; throws an engineError carrying a `code` otherwise.
async function runAttempt(s, managed, env, policy, releaseDataDirLock) {
  assertOpen(s)
  const spawnFile = policy.spawnFile || managed.file
  const spawnArgs = [...(policy.spawnArgsPrefix || []), 'web', '--addr', `127.0.0.1:${s.webPort}`, '--no-open']
  const attemptEnv = {
    ...env,
    ...(policy.extraEnv || {}),
    MAGPIE_ADDR: `127.0.0.1:${s.gatewayPort}`,
    MAGPIE_WEB_KEY: s.webKey,
  }
  let child
  let spawnError = null
  try {
    child = (policy.spawn || spawn)(spawnFile, spawnArgs, {
      cwd: s.home, env: attemptEnv, stdio: ['ignore', 'pipe', 'pipe'], shell: false, windowsHide: true,
    })
  } catch (error) {
    throw engineError(`failed to launch Magpie binary: ${String(error?.message ?? error)}`, 'SPAWN_FAILED')
  }
  const owned = child
  const pid = owned.pid
  s.child = owned
  s.childPid = pid || null
  s.adopted = false
  s.supervising = true
  s.phase = 'starting'
  s.update = null
  s.error = null
  s.errorCode = null

  let log = null
  let tail = ''
  try {
    log = openEngineLog(s, pid)
    s.logFile = log.file
  } catch { }
  const onData = (chunk) => {
    const text = String(chunk)
    tail = (tail + text).slice(-4096)
    try { log?.write(text) } catch { }
  }
  owned.stdout?.setEncoding?.('utf8')
  owned.stderr?.setEncoding?.('utf8')
  owned.stdout?.on?.('data', onData)
  owned.stderr?.on?.('data', onData)
  owned.stdout?.on?.('error', () => { })
  owned.stderr?.on?.('error', () => { })
  owned.once('error', (err) => { spawnError = err })
  owned.once('exit', () => {
    try { log?.close() } catch { }
    // A self-update restart makes the engine exit and relaunch itself under
    // a new pid. While boot() is supervising, its loop handles the exit;
    // afterwards decide here whether to adopt the replacement.
    setTimeout(() => {
      if (s.supervising || s.closing || s.closed) return
      if (s.engineState !== 'ready' && s.engineState !== 'starting') return
      void handleSteadyExit(s, pid, releaseDataDirLock)
    }, 100)
  })

  const cookie = `magpie_web_${s.webPort}=${s.webKey}`
  const startedAt = Date.now()
  let lastProgressAt = startedAt
  let lastSampleAt = 0
  let signals = null
  let lastKey = ''
  let attemptError = null
  try {
    for (;;) {
      if (s.closed) { attemptError = engineError('engine is closed', 'ENGINE_CLOSED'); break }
      if (spawnError) {
        attemptError = engineError(`failed to launch Magpie binary: ${String(spawnError?.message ?? spawnError)}`, 'SPAWN_FAILED')
        break
      }
      if (!pidAlive(s)) {
        const replacement = await waitForReplacement(s, s.childPid || pid, policy.replacementWaitMs)
        if (replacement) {
          adoptEngine(s, replacement)
          s.phase = 'restarting'
          lastProgressAt = Date.now()
          lastSampleAt = 0
          lastKey = ''
          s.logger?.info?.(`[magpie-engine] engine restarted itself during startup into pid ${replacement}; adopting it`)
          continue
        }
        const detail = tail.trim()
        attemptError = engineError(
          detail
            ? `Magpie engine exited during startup: ${detail}`
            : 'Magpie engine exited during startup (port may be in use)',
          'ENGINE_EXITED',
        )
        break
      }
      const ready = await probeReadiness(s, cookie, policy.probeTimeoutMs)
      if (ready.webOk && ready.gatewayOk && pidAlive(s)) {
        s.engineState = 'ready'
        s.error = null
        s.errorCode = null
        s.phase = 'ready'
        s.update = null
        s.logger?.info?.('[magpie-engine] official Web UI and gateway ready')
        return engineStatus(s)
      }
      const now = Date.now()
      if (now - lastSampleAt >= policy.signalPollMs) {
        lastSampleAt = now
        signals = await sampleUpdateSignals({ home: s.home, webBase: s.webBase, cookie, timeoutMs: policy.probeTimeoutMs })
        const progress = buildProgress(signals)
        const key = progressKey(progress, signals)
        if (key !== lastKey) {
          lastKey = key
          lastProgressAt = now
        }
        s.update = { ...progress, lastProgressAt, startedAt, updating: Boolean(signals.updating) }
      }
      const updating = Boolean(signals?.updating)
      const idle = now - lastProgressAt
      if (updating) {
        s.phase = 'updating'
        if (idle >= policy.updateIdleTimeoutMs) {
          attemptError = engineError(`Magpie engine update stalled: no progress for ${Math.round(idle / 1000)}s`, 'UPDATE_STALLED')
          break
        }
      } else {
        s.phase = 'starting'
        if (idle >= policy.baseIdleTimeoutMs) {
          attemptError = engineError('Magpie engine did not become ready in time', 'BOOT_TIMEOUT')
          break
        }
      }
      if (now - startedAt >= policy.hardCapMs) {
        attemptError = engineError(`Magpie engine did not become ready within ${Math.round(policy.hardCapMs / 1000)}s`, 'BOOT_HARD_CAP')
        break
      }
      await sleep(policy.readyPollMs)
    }
  } finally {
    s.supervising = false
  }

  // The attempt failed. Only now is the process tree stopped (graceful first,
  // then forced) - never while an update was still making progress.
  s.gatewayURL = ''
  s.webBase = ''
  s.webKey = ''
  s.update = null
  if (attemptError?.code !== 'SPAWN_FAILED' && attemptError?.code !== 'ENGINE_CLOSED') {
    try {
      await stopChild(s, { graceMs: policy.stopGraceMs })
    } catch (stopError) {
      s.logger?.warn?.(`[magpie-engine] could not stop the failed attempt: ${String(stopError?.message ?? stopError)}`)
    }
  }
  throw attemptError || engineError('Magpie engine did not become ready in time', 'BOOT_TIMEOUT')
}

export async function boot(s, releaseDataDirLock) {
  assertOpen(s)
  const policy = s.bootPolicy
  const managed = managedBinaryInfo(s.dataDir)
  if (!managed.exists) {
    throw engineError('Magpie binary is not installed. Use the install button on the plugin page first.', 'BINARY_MISSING')
  }

  // Verify the binary, tolerating the short window in which a self-update has
  // swapped it but the new version has not reported itself yet. The sidecar
  // is still only rewritten after the official SHA256SUMS matched.
  s.phase = 'verifying'
  s.errorCode = null
  const verified = await verifyInstalledBinaryWithGrace(managed.file, s.home, s.logger, {
    graceMs: policy.verifyGraceMs,
    pollMs: policy.verifyPollMs,
    shouldStop: () => s.closed,
    onPending: (pending) => { s.logger?.info?.(`[magpie-engine] waiting for engine self-update verification: ${pending.reason}`) },
  })
  if (s.closed) throw engineError('engine is closed', 'ENGINE_CLOSED')
  if (!verified.ok) {
    throw engineError(
      `installed binary failed verification (${verified.reason}). `
      + 'Retry the start; if it still fails, use "Uninstall engine" on the plugin page and then "Install engine" again.',
      'BINARY_UNVERIFIED',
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

  await (policy.reapStaleEngines || reapStaleEngines)(managed.file, s.logger)
  const preferredGatewayPort = await chooseGatewayPort(s.dataDir, s.logger)
  let lastError = null
  for (let attempt = 1; attempt <= policy.maxAttempts; attempt++) {
    assertOpen(s)
    s.gatewayPort = attempt === 1 ? preferredGatewayPort : await chooseGatewayPort(s.dataDir, s.logger)
    s.webPort = await freePort()
    while (s.webPort === s.gatewayPort) s.webPort = await freePort()
    s.webKey = randomBytes(32).toString('hex')
    s.webBase = `http://127.0.0.1:${s.webPort}`
    s.gatewayURL = `http://127.0.0.1:${s.gatewayPort}`
    try {
      return await runAttempt(s, managed, env, policy, releaseDataDirLock)
    } catch (error) {
      lastError = error
      if (error?.code === 'SPAWN_FAILED' || error?.code === 'ENGINE_CLOSED') throw error
    }
  }
  throw lastError || engineError('Magpie engine did not become ready in time', 'BOOT_TIMEOUT')
}
