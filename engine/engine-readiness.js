import { engineStatus, assertOpen } from './engine-status.js'
import { listEmbeddedEnginePids } from './process-management.js'
import { managedBinaryInfo } from './binary-version-verification.js'
import { readGatewayInfo, sampleUpdateSignals } from './self-update-signals.js'
import { engineError, processAlive, sleep } from './shared-utilities.js'

const BASE_IDLE_TIMEOUT_MS = 20000
const UPDATE_IDLE_TIMEOUT_MS = 120000
const BOOT_HARD_CAP_MS = 15 * 60 * 1000
const SIGNAL_POLL_MS = 1000
const REPLACEMENT_WAIT_MS = 6000

export async function probeEndpoints(s) {
  const cookie = `magpie_web_${s.webPort}=${s.webKey}`
  const res = await fetch(`${s.webBase}/api/settings`, {
    headers: { cookie, accept: 'application/json' },
    redirect: 'error',
    signal: AbortSignal.timeout(1500),
  })
  const body = await res.json()
  if (!res.ok || !body || typeof body !== 'object' || Array.isArray(body)) return false
  const gw = await fetch(`${s.gatewayURL}/v1/models`, {
    headers: { accept: 'application/json' },
    redirect: 'error',
    signal: AbortSignal.timeout(1500),
  })
  if (!gw.ok) return false
  const gwBody = await gw.json()
  return Boolean(gwBody && Array.isArray(gwBody.data))
}

export async function waitForReplacement(s, oldPid, timeoutMs = REPLACEMENT_WAIT_MS) {
  const binary = s.binary || managedBinaryInfo(s.dataDir).file
  const deadline = Date.now() + timeoutMs
  for (;;) {
    const gateway = readGatewayInfo(s.home)
    if (gateway && gateway.pid && gateway.pid !== oldPid && processAlive(gateway.pid)) {
      const addrOk = !s.gatewayPort || !gateway.addr || gateway.addr === `127.0.0.1:${s.gatewayPort}`
      if (addrOk) {
        try {
          const pids = await listEmbeddedEnginePids(binary, s.logger)
          if (Array.isArray(pids) && pids.includes(gateway.pid)) return gateway.pid
        } catch { }
      }
    }
    if (Date.now() >= deadline || s.closed) return null
    await sleep(250)
  }
}

export async function waitForEngineReady(s, owned, spawnState) {
  const cookie = `magpie_web_${s.webPort}=${s.webKey}`
  const startedAt = Date.now()
  let lastProgressAt = startedAt
  let lastSampleAt = 0
  let lastKey = ''
  let updating = false
  let child = owned
  for (;;) {
    assertOpen(s)
    if (spawnState.spawnError) {
      const { spawnError } = spawnState
      return { error: engineError(`failed to launch Magpie binary: ${String(spawnError?.message ?? spawnError)}`) }
    }
    if (child && (child.exitCode !== null || child.signalCode !== null)) {
      const replacement = await waitForReplacement(s, child.pid)
      if (s.closed) return { error: engineError('engine is closed') }
      if (replacement) {
        s.child = null
        s.childPid = replacement
        s.adopted = true
        child = null
        lastProgressAt = Date.now()
        lastSampleAt = 0
        lastKey = ''
        s.logger?.info?.(`[magpie-engine] engine restarted itself during startup into pid ${replacement}; adopting it`)
        continue
      }
      const detail = spawnState.stderrTail.trim()
      return {
        error: engineError(detail
          ? `Magpie engine exited during startup: ${detail}`
          : 'Magpie engine exited during startup (port may be in use)'),
      }
    }
    if (!child && (!s.childPid || !processAlive(s.childPid))) {
      return { error: engineError('Magpie engine exited during startup') }
    }
    try {
      if (await probeEndpoints(s)) {
        if (child && (child.exitCode !== null || child.signalCode !== null)) continue
        if (!child && (!s.childPid || !processAlive(s.childPid))) {
          return { error: engineError('Magpie engine exited during startup') }
        }
        s.engineState = 'ready'
        s.error = null
        s.logger?.info?.('[magpie-engine] official Web UI and gateway ready')
        return { status: engineStatus(s) }
      }
    } catch { }
    const now = Date.now()
    if (now - lastSampleAt >= SIGNAL_POLL_MS) {
      lastSampleAt = now
      const signals = await sampleUpdateSignals(s, cookie, now)
      if (signals.key !== lastKey) {
        lastKey = signals.key
        lastProgressAt = now
      }
      updating = signals.updating
    }
    const idle = now - lastProgressAt
    if (updating) {
      if (idle >= UPDATE_IDLE_TIMEOUT_MS) {
        return { error: engineError(`Magpie engine update stalled: no progress for ${Math.round(idle / 1000)}s`) }
      }
    } else if (idle >= BASE_IDLE_TIMEOUT_MS) {
      return { error: engineError('Magpie engine did not become ready in time') }
    }
    if (now - startedAt >= BOOT_HARD_CAP_MS) {
      return { error: engineError(`Magpie engine did not become ready within ${Math.round(BOOT_HARD_CAP_MS / 60000)} minutes`) }
    }
    await sleep(150)
  }
}

function markEngineExited(s, releaseDataDirLock, message) {
  s.engineState = 'error'
  s.error = message
  s.gatewayURL = ''
  s.webBase = ''
  s.webKey = ''
  s.childPid = null
  s.adopted = false
  void releaseDataDirLock()
}

export async function handleReadyExit(s, oldPid, releaseDataDirLock) {
  const replacement = await waitForReplacement(s, oldPid)
  if (s.engineState !== 'ready' || s.closing || s.closed) return
  if (!replacement) {
    markEngineExited(s, releaseDataDirLock, 'Magpie engine exited')
    return
  }
  s.child = null
  s.childPid = replacement
  s.adopted = true
  s.logger?.info?.(`[magpie-engine] engine restarted itself into pid ${replacement}; adopting it`)
  const deadline = Date.now() + 15000
  while (Date.now() < deadline && !s.closing && !s.closed && processAlive(replacement)) {
    try {
      if (await probeEndpoints(s)) return
    } catch { }
    await sleep(250)
  }
  if (s.engineState === 'ready' && !s.closing && !s.closed) {
    markEngineExited(s, releaseDataDirLock, 'Magpie engine exited after restart')
  }
}
