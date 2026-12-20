
export const BUNDLE_PACKAGE = 'dsh-magpie-gui'

const GENERATION_KEY = Symbol.for('dsh-magpie-gui.instanceGeneration')
const generationState = globalThis[GENERATION_KEY] ?? (globalThis[GENERATION_KEY] = { n: 0 })
export function beginPluginInstance() {
  generationState.n++
  return generationState.n
}
export function currentPluginGeneration() {
  return generationState.n
}

export function createUninstallWatch({
  readBundle,
  onPurge,
  logger,
  quietMs = 1500,
  confirmIntervalMs = 1000,
  disposeGraceMs = 2000,
  dormantPollMs = 30_000,
  maxWaitMs = 90_000,
  now = () => Date.now(),
  schedule = (fn, ms) => setTimeout(fn, ms),
  cancelSchedule = (handle) => clearTimeout(handle),
  isStale = () => false,
  onFinished = () => {},
}) {
  const active = new Set()
  let removalStarted = false
  let pendingRemoval = false
  let disabled = false
  let ctxDisposed = false
  let finished = false
  let timer = null
  let deadline = 0
  let disposeDeadline = 0
  let lastActivity = now()
  let purging = false
  let evaluating = false
  let installDuringPending = false

  function stopTimer() {
    if (timer !== null) {
      cancelSchedule(timer)
      timer = null
    }
  }

  function finish(reason) {
    if (finished) return
    finished = true
    stopTimer()
    logger?.info?.(`[dsh-magpie] uninstall watcher stopped: ${reason}`)
    onFinished()
  }

  function stale() {
    return isStale()
  }

  function arm(delay) {
    if (finished || purging) return
    stopTimer()
    timer = schedule(() => {
      timer = null
      void run()
    }, Math.max(0, delay))
  }

  async function read() {
    try {
      const info = await readBundle()
      if (info === null || info === undefined) return { installed: false }
      return { installed: Boolean(info.installed), enabled: info.enabled }
    } catch (error) {
      logger?.warn?.(`[dsh-magpie] uninstall: could not read bundle state, keeping data: ${String(error?.message ?? error)}`)
      return { installed: true, unknown: true }
    }
  }

  async function run() {
    if (finished || purging || evaluating) return
    if (stale()) { finish('plugin instance was replaced'); return }
    evaluating = true
    try {
      if (pendingRemoval) { await evaluateRemoval(); return }
      if (ctxDisposed) { await evaluateDisposed(); return }
    } finally {
      evaluating = false
    }
  }

  async function evaluateDisposed() {
    if (removalStarted) {
      if (now() >= disposeDeadline) { finish('removal did not settle; keeping data'); return }
      arm(disposeGraceMs)
      return
    }
    const info = await read()
    if (finished || stale()) return
    if (info.installed && info.enabled === false) {
      disabled = true
      logger?.info?.('[dsh-magpie] plugin disabled; keeping uninstall watcher dormant until re-enabled or removed')
      arm(dormantPollMs)
      return
    }
    if (!info.installed) {
      if (now() >= disposeDeadline) { finish('bundle is no longer installed; no removal was confirmed'); return }
      arm(confirmIntervalMs)
      return
    }
    finish('plugin disposed without removal (reload or update)')
  }

  async function evaluateRemoval() {
    if (active.size > 0) {
      if (now() >= deadline) { finish('timed out while other operations were active; keeping data'); return }
      arm(confirmIntervalMs)
      return
    }
    const info = await read()
    if (finished || stale()) return
    if (info.installed) {
      if (installDuringPending) { finish('bundle reinstalled after removal; update completed'); return }
      if (now() >= deadline) { finish('bundle is still installed; keeping data'); return }
      arm(confirmIntervalMs)
      return
    }
    const quietFor = now() - lastActivity
    if (quietFor < quietMs) {
      arm(quietMs - quietFor)
      return
    }
    purging = true
    stopTimer()
    try {
      await onPurge()
    } catch (error) {
      logger?.warn?.(`[dsh-magpie] uninstall cleanup failed: ${String(error?.message ?? error)}`)
    }
    finish('purge completed')
  }

  function handle(op) {
    if (finished || !op || typeof op !== 'object') return
    if (stale()) { finish('plugin instance was replaced'); return }
    const id = typeof op.id === 'string' && op.id ? op.id : null
    const target = typeof op.target === 'string' ? op.target : ''
    if (op.reason === 'bundle' && op.stage === 'enable' && op.phase === 'settled' && target === BUNDLE_PACKAGE) {
      if (op.application !== 'applied') return
      disabled = op.enabled === false
      if (!disabled) pendingRemoval = false
      if (ctxDisposed && !pendingRemoval) {
        if (disabled) arm(dormantPollMs)
        else finish('plugin re-enabled')
      }
      return
    }
    if (op.phase === 'started') {
      if (id) active.add(id)
      lastActivity = now()
      if (op.reason === 'remove' && op.stage === 'remove' && target === BUNDLE_PACKAGE) {
        removalStarted = true
      }
      if (pendingRemoval && op.reason === 'install') {
        installDuringPending = true
        if (target.includes(BUNDLE_PACKAGE)) {
          pendingRemoval = false
          finish('install started after removal; treating as update')
        }
      }
      return
    }
    if (op.phase === 'settled' || op.phase === 'unknown') {
      if (id) active.delete(id)
      lastActivity = now()
    }
    if (op.reason !== 'remove' || op.stage !== 'remove') return
    if (target !== BUNDLE_PACKAGE && !(target === '' && removalStarted)) return
    if (op.phase === 'unknown') {
      removalStarted = false
      if (ctxDisposed && !pendingRemoval) arm(disposeGraceMs)
      return
    }
    if (op.phase !== 'settled') return
    const applied = op.application === 'applied' || op.application === 'restart-required'
    if (!applied) {
      removalStarted = false
      if (ctxDisposed && !pendingRemoval) arm(disposeGraceMs)
      return
    }
    removalStarted = false
    if (pendingRemoval || purging) return
    pendingRemoval = true
    installDuringPending = false
    deadline = now() + maxWaitMs
    lastActivity = now()
    arm(quietMs)
  }

  function dispose() {
    if (ctxDisposed) return
    ctxDisposed = true
    disposeDeadline = now() + maxWaitMs
    if (pendingRemoval) {
      return
    }
    if (removalStarted) return
    arm(disposeGraceMs)
  }

  function isWatching() {
    return !finished
  }

  return { handle, dispose, isWatching }
}
