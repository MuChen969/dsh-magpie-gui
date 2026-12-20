import test from 'node:test'
import assert from 'node:assert/strict'
import { createUninstallWatch, beginPluginInstance, currentPluginGeneration, BUNDLE_PACKAGE } from '../uninstall-watch.js'

function makeClock() {
  let time = 0
  let seq = 1
  const tasks = new Map()
  return {
    now: () => time,
    schedule: (fn, ms) => { const id = seq++; tasks.set(id, { at: time + Math.max(0, ms), fn }); return id },
    cancel: (id) => { tasks.delete(id) },
    async advance(ms) {
      const target = time + ms
      for (let guard = 0; guard < 1000; guard++) {
        const next = [...tasks.entries()].filter(([, t]) => t.at <= target).sort((a, b) => a[1].at - b[1].at)[0]
        if (!next) break
        time = next[1].at
        tasks.delete(next[0])
        next[1].fn()
        await flush()
      }
      time = target
      await flush()
    },
    pending: () => tasks.size,
  }
}
const flush = async () => { for (let i = 0; i < 20; i++) await Promise.resolve() }

function setup({ installed = false, enabled = true, readThrows = false, options = {} } = {}) {
  const clock = makeClock()
  const state = { installed, enabled, readThrows, purges: 0, finished: 0 }
  const generation = beginPluginInstance()
  const watch = createUninstallWatch({
    readBundle: async () => {
      if (state.readThrows) throw new Error('manager unavailable')
      return state.installed ? { installed: true, enabled: state.enabled } : { installed: false }
    },
    onPurge: async () => { state.purges++ },
    logger: { info() {}, warn() {} },
    now: clock.now,
    schedule: clock.schedule,
    cancelSchedule: clock.cancel,
    onFinished: () => { state.finished++ },
    isStale: () => generation !== currentPluginGeneration(),
    ...options,
  })
  return { clock, state, watch }
}

const removeStarted = (id = 'r1') => ({ id, reason: 'remove', stage: 'remove', target: BUNDLE_PACKAGE, phase: 'started' })
const removeSettled = (id = 'r1', application = 'applied') => ({ id, reason: 'remove', stage: 'remove', target: BUNDLE_PACKAGE, phase: 'settled', application })
const installStarted = (id = 'i1') => ({ id, reason: 'install', stage: 'install', target: null, phase: 'started' })
const installSettled = (id = 'i1', application = 'applied') => ({ id, reason: 'install', stage: 'enable', target: BUNDLE_PACKAGE, phase: 'settled', application })
const otherInstallStarted = (id = 'o1') => ({ id, reason: 'install', stage: 'install', target: 'some-other-plugin', phase: 'started' })
const otherInstallSettled = (id = 'o1') => ({ id, reason: 'install', stage: 'enable', target: 'some-other-plugin', phase: 'settled', application: 'applied' })
const disableSettled = () => ({ id: 'e1', reason: 'bundle', stage: 'enable', target: BUNDLE_PACKAGE, phase: 'settled', enabled: false, application: 'applied' })

test('real removal purges once after the quiet window', async () => {
  const { clock, state, watch } = setup()
  watch.handle(removeStarted())
  watch.dispose()
  assert.equal(watch.isWatching(), true)
  state.installed = false
  watch.handle(removeSettled())
  await clock.advance(1000)
  assert.equal(state.purges, 0, 'must wait for the quiet window')
  await clock.advance(1000)
  assert.equal(state.purges, 1)
  assert.equal(state.finished, 1)
  assert.equal(watch.isWatching(), false)
  await clock.advance(120_000)
  assert.equal(state.purges, 1, 'no second purge')
})

test('update with a git spec (install target null) never purges and stops once the bundle is back', async () => {
  const { clock, state, watch } = setup({ installed: true })
  watch.handle(removeStarted())
  watch.dispose()
  state.installed = false
  watch.handle(removeSettled())
  watch.handle(installStarted())
  state.installed = true
  await clock.advance(2000)
  assert.equal(state.purges, 0)
  watch.handle(installSettled())
  await clock.advance(3000)
  assert.equal(state.purges, 0)
  assert.equal(watch.isWatching(), false)
})

test('update with a registry spec finishes as soon as the install starts', async () => {
  const { clock, state, watch } = setup({ installed: true })
  watch.handle(removeStarted())
  watch.dispose()
  state.installed = false
  watch.handle(removeSettled())
  watch.handle({ id: 'i2', reason: 'install', stage: 'install', target: 'dsh-magpie-gui@1.0.1', phase: 'started' })
  await clock.advance(3000)
  assert.equal(state.purges, 0)
  assert.equal(watch.isWatching(), false)
})

test('a failed re-enable keeps the watcher dormant so a later removal still purges', async () => {
  const { clock, state, watch } = setup({ installed: true, enabled: false })
  watch.handle(disableSettled())
  watch.dispose()
  await clock.advance(500)
  watch.handle({ id: 'e4', reason: 'bundle', stage: 'enable', target: BUNDLE_PACKAGE, phase: 'settled', enabled: true, application: 'failed' })
  await clock.advance(500)
  assert.equal(watch.isWatching(), true)
  state.installed = false
  watch.handle(removeStarted('r4'))
  watch.handle(removeSettled('r4'))
  await clock.advance(3000)
  assert.equal(state.purges, 1)
})

test('install still in flight at the quiet deadline defers the purge until it settles', async () => {
  const { clock, state, watch } = setup({ installed: true })
  watch.handle(removeStarted())
  watch.handle(removeSettled())
  state.installed = true
  watch.handle(installStarted())
  await clock.advance(5000)
  assert.equal(state.purges, 0)
  watch.handle(installSettled())
  await clock.advance(5000)
  assert.equal(state.purges, 0)
})

test('unrelated plugins installing or enabling do not cancel a real removal', async () => {
  const { clock, state, watch } = setup()
  watch.handle(removeStarted())
  watch.dispose()
  state.installed = false
  watch.handle(removeSettled())
  watch.handle(otherInstallStarted())
  watch.handle(otherInstallSettled())
  await clock.advance(500)
  watch.handle({ id: 'e2', reason: 'bundle', stage: 'enable', target: 'other-plugin', phase: 'settled', enabled: true, application: 'applied' })
  await clock.advance(3000)
  assert.equal(state.purges, 1)
})

test('disable keeps the watcher dormant; removing afterwards still purges', async () => {
  const { clock, state, watch } = setup({ installed: true, enabled: false })
  watch.handle(disableSettled())
  watch.dispose()
  await clock.advance(10_000)
  assert.equal(state.purges, 0)
  assert.equal(watch.isWatching(), true, 'dormant watcher must survive until removal or re-enable')
  state.installed = false
  watch.handle(removeStarted('r2'))
  watch.handle(removeSettled('r2'))
  await clock.advance(3000)
  assert.equal(state.purges, 1)
})

test('re-enabling (fresh plugin instance) makes the old watcher stale', async () => {
  const { clock, state, watch } = setup({ installed: true, enabled: false })
  watch.handle(disableSettled())
  watch.dispose()
  await clock.advance(500)
  beginPluginInstance()
  watch.handle({ id: 'e3', reason: 'bundle', stage: 'enable', target: BUNDLE_PACKAGE, phase: 'settled', enabled: true, application: 'applied' })
  await clock.advance(10_000)
  assert.equal(watch.isWatching(), false)
  assert.equal(state.purges, 0)
})

test('HMR reload without removal releases the watcher and keeps data', async () => {
  const { clock, state, watch } = setup({ installed: true, enabled: true })
  watch.dispose()
  await clock.advance(5000)
  assert.equal(watch.isWatching(), false)
  assert.equal(state.purges, 0)
})

test('failed or unknown removal keeps data and does not hang the watcher', async () => {
  for (const phase of ['unknown', 'settled']) {
    const { clock, state, watch } = setup({ installed: true, enabled: true })
    watch.handle(removeStarted('r9'))
    watch.dispose()
    watch.handle(phase === 'unknown'
      ? { id: 'r9', reason: 'remove', stage: 'remove', target: BUNDLE_PACKAGE, phase: 'unknown' }
      : { id: 'r9', reason: 'remove', stage: 'remove', target: BUNDLE_PACKAGE, phase: 'settled', application: 'failed' })
    await clock.advance(5000)
    assert.equal(state.purges, 0)
    assert.equal(watch.isWatching(), false, `phase=${phase}`)
  }
})

test('bundle still installed at check time keeps data and gives up at the deadline', async () => {
  const { clock, state, watch } = setup({ installed: true, options: { maxWaitMs: 5000, confirmIntervalMs: 1000 } })
  watch.handle(removeStarted())
  watch.handle(removeSettled())
  await clock.advance(2000)
  assert.equal(state.purges, 0)
  assert.equal(watch.isWatching(), true)
  await clock.advance(10_000)
  assert.equal(state.purges, 0)
  assert.equal(watch.isWatching(), false)
})

test('unreadable bundle state is treated as installed (fail safe)', async () => {
  const { clock, state, watch } = setup({ installed: false, readThrows: true, options: { maxWaitMs: 4000, confirmIntervalMs: 1000 } })
  watch.handle(removeStarted())
  watch.handle(removeSettled())
  await clock.advance(10_000)
  assert.equal(state.purges, 0)
})

test('a newer plugin instance prevents an old watcher from purging', async () => {
  const { clock, state, watch } = setup({ installed: false })
  watch.handle(removeStarted())
  watch.handle(removeSettled())
  beginPluginInstance()
  await clock.advance(10_000)
  assert.equal(state.purges, 0)
  assert.equal(watch.isWatching(), false)
})

test('restart-required removals (no HMR) are still honoured', async () => {
  const { clock, state, watch } = setup({ installed: false })
  watch.handle(removeStarted())
  watch.handle(removeSettled('r1', 'restart-required'))
  await clock.advance(3000)
  assert.equal(state.purges, 1)
})
