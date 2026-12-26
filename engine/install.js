import { DEFAULT_MIRROR } from './constants.js'
import { ensureOfficialBinary } from './download.js'
import { assertOpen } from './status.js'
import { engineError } from './utils.js'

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
    const useMirror = s.getMirror?.() || DEFAULT_MIRROR
    if (s.installState.installing) throw engineError('installation already in progress')
    const generation = ++s.installGeneration
    const controller = new AbortController()
    s.activeAbort = controller
    const isCurrent = () => generation === s.installGeneration && !s.closed && !controller.signal.aborted
    s.installState = { installing: true, progress: null, lastResult: null, error: null }

    const resumeAfter = s.engineState === 'ready'
    const task = (async () => {
      try {
        if (resumeAfter) {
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
        if (resumeAfter) {
          try { await start() } catch (error) {
            s.logger?.warn?.(`[magpie-engine] restart-after-install failed: ${String(error?.message ?? error)}`)
          }
        }
        return { ok: true, ...result }
      } catch (error) {
        const message = controller.signal.aborted ? 'installation cancelled' : String(error?.message ?? error)
        s.installState = { installing: false, progress: null, lastResult: null, error: message }
        if (resumeAfter && isCurrent()) {
          try { await start() } catch { }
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
