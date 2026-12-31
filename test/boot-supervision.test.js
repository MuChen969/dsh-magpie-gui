// Integration tests for the startup supervisor in engine/child.js.
// A fake engine (test/fixtures/fake-engine.mjs, run with node) stands in for
// the real binary and reproduces the self-update situations from the field:
// slow urgent download, stalled download, self-restart into a new pid, early
// exit, and a plain never-ready engine.
import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, readFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createEngineState } from '../engine/state.js'
import { boot, stopChild } from '../engine/child.js'
import { assetName, processAlive } from '../engine/utils.js'
import { readGatewayInfo } from '../engine/self-update.js'

const here = path.dirname(fileURLToPath(import.meta.url))
const fakeEngine = path.join(here, 'fixtures', 'fake-engine.mjs')
const quietLogger = { info: () => { }, warn: () => { }, debug: () => { }, error: () => { } }

function makeSetup(mode, { readyAfterMs = 0, restartAfterMs = 250, overrides = {} } = {}) {
  const dataDir = mkdtempSync(path.join(os.tmpdir(), 'magpie-boot-'))
  const home = path.join(dataDir, 'magpie')
  mkdirSync(path.join(home, 'config', 'magpie'), { recursive: true })
  mkdirSync(path.join(dataDir, 'bin'), { recursive: true })
  const binary = path.join(dataDir, 'bin', assetName())
  writeFileSync(binary, `fake-binary-${process.pid}-${Date.now()}`)
  const sha = createHash('sha256').update(readFileSync(binary)).digest('hex')
  writeFileSync(`${binary}.version.json`, JSON.stringify({ tag: 'v0.1.8080', sha256: sha }))
  const s = createEngineState({
    dataDir,
    logger: quietLogger,
    bootPolicy: {
      spawnFile: process.execPath,
      spawnArgsPrefix: [fakeEngine],
      extraEnv: {
        FAKE_MODE: mode,
        FAKE_VERSION: '0.1.8113',
        FAKE_READY_AFTER_MS: String(readyAfterMs),
        FAKE_RESTART_AFTER_MS: String(restartAfterMs),
      },
      reapStaleEngines: async () => [],
      listEnginePids: async () => {
        const gw = readGatewayInfo(home)
        return gw?.pid ? [gw.pid] : []
      },
      readyPollMs: 40,
      signalPollMs: 80,
      probeTimeoutMs: 400,
      baseIdleTimeoutMs: 600,
      updateIdleTimeoutMs: 5000,
      hardCapMs: 20000,
      maxAttempts: 1,
      verifyGraceMs: 200,
      verifyPollMs: 50,
      stopGraceMs: 100,
      replacementWaitMs: 2000,
      ...overrides,
    },
  })
  async function cleanup() {
    try { await stopChild(s, { graceMs: 50 }) } catch { }
    // a replacement process spawned by the fake engine is not tracked if the
    // test failed early: let it exit on its own, then remove the temp dir.
    await new Promise((r) => setTimeout(r, 150))
    try { rmSync(dataDir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }) } catch { }
  }
  return { s, dataDir, home, cleanup }
}

test('slow urgent self-update: the start is not killed, progress is exposed, engine becomes ready', async () => {
  // readyAfterMs (1600) is far beyond baseIdleTimeoutMs (500): the old fixed
  // 20s-style window would have killed this engine; the update signal keeps
  // it alive and resets the idle timer on real progress.
  const { s, cleanup } = makeSetup('slow-download', {
    readyAfterMs: 1600,
    overrides: { baseIdleTimeoutMs: 500, updateIdleTimeoutMs: 6000 },
  })
  const seen = []
  const timer = setInterval(() => {
    if (s.update) seen.push({ ...s.update, phase: s.phase })
  }, 25)
  try {
    const st = await boot(s, async () => { })
    clearInterval(timer)
    assert.equal(st.state, 'ready')
    assert.equal(st.phase, 'ready')
    assert.ok(processAlive(s.childPid), 'engine process must still be alive (not killed)')
    const phases = seen.map((x) => x.phase)
    assert.ok(phases.includes('updating'), `expected an updating phase, saw ${[...new Set(phases)].join(',')}`)
    const downloading = seen.filter((x) => x.state === 'downloading')
    assert.ok(downloading.length >= 2, 'expected several downloading samples')
    assert.ok(downloading.some((x) => x.done > 0 && x.total === 1000 && typeof x.percent === 'number'))
    assert.ok(downloading.some((x) => x.speedBps > 0 && x.etaSec !== null && x.etaSec >= 0))
    assert.ok(downloading.some((x) => x.version === '0.1.8113' && x.step === 'download'))
  } finally {
    clearInterval(timer)
    await cleanup()
  }
})

test('stalled update: stopped only after the update idle timeout, with UPDATE_STALLED', async () => {
  const { s, cleanup } = makeSetup('stall', {
    overrides: { baseIdleTimeoutMs: 500, updateIdleTimeoutMs: 700 },
  })
  try {
    const started = Date.now()
    await assert.rejects(() => boot(s, async () => { }), (err) => {
      assert.equal(err.code, 'UPDATE_STALLED')
      assert.match(err.message, /update stalled/i)
      return true
    })
    const elapsed = Date.now() - started
    assert.ok(elapsed >= 700, `should have waited the update idle timeout, took ${elapsed}ms`)
    assert.equal(s.childPid, null, 'stalled engine must be stopped')
    assert.equal(s.adopted, false)
  } finally {
    await cleanup()
  }
})

test('no update signal and never ready: BOOT_TIMEOUT after the base idle window', async () => {
  const { s, cleanup } = makeSetup('never', {
    overrides: { baseIdleTimeoutMs: 500, updateIdleTimeoutMs: 5000 },
  })
  try {
    await assert.rejects(() => boot(s, async () => { }), (err) => {
      assert.equal(err.code, 'BOOT_TIMEOUT')
      assert.match(err.message, /did not become ready in time/)
      return true
    })
    assert.equal(s.childPid, null)
  } finally {
    await cleanup()
  }
})

test('engine restarts itself during startup: the replacement pid is adopted and the start succeeds', async () => {
  const { s, home, cleanup } = makeSetup('restart', {
    readyAfterMs: 120,
    restartAfterMs: 250,
    overrides: { baseIdleTimeoutMs: 500, updateIdleTimeoutMs: 5000, replacementWaitMs: 3000 },
  })
  try {
    const st = await boot(s, async () => { })
    assert.equal(st.state, 'ready')
    const gw = readGatewayInfo(home)
    assert.ok(gw && gw.pid, 'gateway.json should name the replacement pid')
    assert.equal(s.childPid, gw.pid, 'plugin should track the replacement pid')
    assert.equal(s.adopted, true)
    assert.ok(processAlive(gw.pid), 'replacement engine should be alive')
  } finally {
    await cleanup()
  }
})

test('engine exits during startup without a replacement: ENGINE_EXITED', async () => {
  const { s, cleanup } = makeSetup('exit', {
    overrides: { baseIdleTimeoutMs: 800, replacementWaitMs: 400 },
  })
  try {
    await assert.rejects(() => boot(s, async () => { }), (err) => {
      assert.equal(err.code, 'ENGINE_EXITED')
      return true
    })
    assert.equal(s.childPid, null)
  } finally {
    await cleanup()
  }
})
