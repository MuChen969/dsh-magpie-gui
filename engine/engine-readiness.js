import { engineStatus, assertOpen } from './engine-status.js'
import { engineError } from './shared-utilities.js'

async function probeEndpoints(s) {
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

// Polls the official Web UI and gateway until both answer or the startup deadline expires.
export async function waitForEngineReady(s, owned, spawnState) {
  const deadline = Date.now() + 20000
  while (Date.now() < deadline) {
    assertOpen(s)
    if (spawnState.spawnError) {
      const { spawnError } = spawnState
      return { error: engineError(`failed to launch Magpie binary: ${String(spawnError?.message ?? spawnError)}`) }
    }
    if (owned.exitCode !== null || owned.signalCode !== null) {
      const detail = spawnState.stderrTail.trim()
      return {
        error: engineError(detail
          ? `Magpie engine exited during startup: ${detail}`
          : 'Magpie engine exited during startup (port may be in use)'),
      }
    }
    try {
      if (await probeEndpoints(s)) {
        if (owned.exitCode !== null || owned.signalCode !== null) {
          return { error: engineError('Magpie engine exited during startup') }
        }
        s.engineState = 'ready'
        s.error = null
        s.logger?.info?.('[magpie-engine] official Web UI and gateway ready')
        return { status: engineStatus(s) }
      }
    } catch { }
    await new Promise((resolve) => setTimeout(resolve, 150))
  }
  return { error: engineError('Magpie engine did not become ready in time') }
}
