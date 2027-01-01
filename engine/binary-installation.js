import { ensureOfficialBinary } from './binary-download.js'
import { assertOpen } from './engine-status.js'
import { engineError } from './shared-utilities.js'

export function createInstaller(s, { stop, start }) {
  function cancelInstall() {
    s.installGeneration++
    try { s.activeAbort?.abort() } catch { }
  }

  async function waitForInstallSettled() {
    if (s.activeInstall) {
      try { await s.activeInstall } catch { }
    }
  }

  async function install() {
    assertOpen(s)
    const useMirror = s.getMirror?.()
    if (s.installState.installing) throw engineError('installation already in progress')
    const generation = ++s.installGeneration
    const controller = new AbortController()
    s.activeAbort = controller
    const isCurrent = () => generation === s.installGeneration && !s.closed && !controller.signal.aborted
    s.installState = { installing: true, progress: null, lastResult: null, error: null }

    const resumeAfter = s.engineState === 'ready'
    // Persist across cancelled/replaced installs so an interrupted ready engine is restored.
    if (resumeAfter) s.installResumeNeeded = true
    const task = (async () => {
      try {
        if (s.installResumeNeeded) {
          try { await stop() } catch (error) {
            s.logger?.warn?.(`[magpie-engine] stop-before-install failed: ${String(error?.message ?? error)}`)
          }
        }
        if (!isCurrent()) throw engineError('installation superseded')

        const result = await ensureOfficialBinary(s.binDir, useMirror, s.logger, (p) => {
          s.installState.progress = p
        }, isCurrent, controller.signal)
        if (!isCurrent()) throw engineError('installation superseded')

        s.binary = result.binary
        s.installState = { installing: false, progress: null, lastResult: result, error: null }
        if (s.installResumeNeeded && isCurrent()) {
          try { await start() } catch (error) {
            s.logger?.warn?.(`[magpie-engine] restart-after-install failed: ${String(error?.message ?? error)}`)
          }
          s.installResumeNeeded = false
        }
        return { ok: true, ...result }
      } catch (error) {
        const message = controller.signal.aborted ? 'installation cancelled' : String(error?.message ?? error)
        s.installState = { installing: false, progress: null, lastResult: null, error: message }
        if (s.installResumeNeeded && isCurrent()) {
          try { await start() } catch { }
          s.installResumeNeeded = false
        }
        if (controller.signal.aborted) throw engineError('installation cancelled')
        throw error
      }
    })()
    s.activeInstall = task
    try {
      return await task
    } finally {
      if (s.activeInstall === task) s.activeInstall = null
      if (s.activeAbort === controller) s.activeAbort = null
    }
  }

  return { install, cancelInstall, waitForInstallSettled }
}
