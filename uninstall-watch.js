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

const QUIET_MS = 1500
const CONFIRM_INTERVAL_MS = 1000
const DISPOSE_GRACE_MS = 2000
const DORMANT_POLL_MS = 30_000
const MAX_WAIT_MS = 90_000

function isRelevantOperation(op, target) {
  if (op.reason === 'remove' && op.stage === 'remove') return target === BUNDLE_PACKAGE
  if (op.reason === 'install') return target === '' || target.includes(BUNDLE_PACKAGE)
  return false
}

export function createUninstallWatch({ readBundle, onPurge, logger, isStale = () => false, onFinished = () => {} }) {
  const active = new Set()
  let removalStarted = false
  let pendingRemoval = false
  let disabled = false
  let ctxDisposed = false
  let finished = false
  let timer = null
  let deadline = 0
  let disposeDeadline = 0
  let lastActivity = Date.now()
  let purging = false
  let evaluating = false
  let installDuringPending = false

  function stopTimer() {
    if (timer !== null) {
      clearTimeout(timer)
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

  function arm(delay) {
    if (finished || purging) return
    stopTimer()
    timer = setTimeout(() => {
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
    if (isStale()) { finish('plugin instance was replaced'); return }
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
      if (Date.now() >= disposeDeadline) { finish('removal did not settle; keeping data'); return }
      arm(DISPOSE_GRACE_MS)
      return
    }
    const info = await read()
    if (finished || isStale()) return
    if (info.installed && info.enabled === false) {
      logger?.info?.('[dsh-magpie] plugin disabled; keeping uninstall watcher dormant until re-enabled or removed')
      arm(DORMANT_POLL_MS)
      return
    }
    if (!info.installed) {
      if (Date.now() >= disposeDeadline) { finish('bundle is no longer installed; no removal was confirmed'); return }
      arm(CONFIRM_INTERVAL_MS)
      return
    }
    finish('plugin disposed without removal (reload or update)')
  }

  async function evaluateRemoval() {
    if (active.size > 0) {
      if (Date.now() >= deadline) { finish('timed out while a related operation was active; keeping data'); return }
      arm(CONFIRM_INTERVAL_MS)
      return
    }
    const info = await read()
    if (finished || isStale()) return
    if (info.installed) {
      if (installDuringPending) { finish('bundle reinstalled after removal; update completed'); return }
      if (Date.now() >= deadline) { finish('bundle is still installed; keeping data'); return }
      arm(CONFIRM_INTERVAL_MS)
      return
    }
    const quietFor = Date.now() - lastActivity
    if (quietFor < QUIET_MS) {
      arm(QUIET_MS - quietFor)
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
    if (isStale()) { finish('plugin instance was replaced'); return }
    const id = typeof op.id === 'string' && op.id ? op.id : null
    const target = typeof op.target === 'string' ? op.target : ''
    if (op.phase === 'settled' || op.phase === 'unknown') {
      if (id) active.delete(id)
    }
    if (op.reason === 'bundle' && op.stage === 'enable' && target === BUNDLE_PACKAGE) {
      if (op.phase !== 'settled' || op.application !== 'applied') return
      disabled = op.enabled === false
      lastActivity = Date.now()
      if (!disabled) pendingRemoval = false
      if (ctxDisposed && !pendingRemoval) {
        if (disabled) arm(DORMANT_POLL_MS)
        else finish('plugin re-enabled')
      }
      return
    }
    if (op.reason === 'bundle' || op.reason === 'plugin') return
    if (!isRelevantOperation(op, target)) return
    if (op.phase === 'started') {
      if (id) active.add(id)
      lastActivity = Date.now()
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
      lastActivity = Date.now()
    }
    if (op.reason !== 'remove' || op.stage !== 'remove') return
    if (op.phase === 'unknown') {
      removalStarted = false
      if (ctxDisposed && !pendingRemoval) arm(DISPOSE_GRACE_MS)
      return
    }
    if (op.phase !== 'settled') return
    const applied = op.application === 'applied' || op.application === 'restart-required'
    if (!applied) {
      removalStarted = false
      if (ctxDisposed && !pendingRemoval) arm(DISPOSE_GRACE_MS)
      return
    }
    removalStarted = false
    if (pendingRemoval || purging) return
    pendingRemoval = true
    installDuringPending = false
    active.clear()
    deadline = Date.now() + MAX_WAIT_MS
    lastActivity = Date.now()
    arm(QUIET_MS)
  }

  function dispose() {
    if (ctxDisposed) return
    ctxDisposed = true
    disposeDeadline = Date.now() + MAX_WAIT_MS
    if (pendingRemoval) return
    arm(DISPOSE_GRACE_MS)
  }

  return { handle, dispose }
}
