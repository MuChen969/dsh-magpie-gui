import test from 'node:test'
import assert from 'node:assert/strict'
import { isRetryableStartFailure, retryDelayFor, runAutomaticStart } from '../host/autostart.js'

function fakeRt(startImpl) {
  const diag = []
  return {
    diag,
    rt: {
      ctx: { logger: { info: () => { }, warn: () => { } } },
      engine: { start: startImpl },
      disposed: false,
      autoStartCancelled: false,
      startRetry: null,
      bumpEpoch: () => { },
      diag: (line) => { diag.push(line) },
    },
  }
}

const fail = (code, message) => {
  const e = new Error(`[magpie-engine] ${message}`)
  e.code = code
  throw e
}

test('structured error codes drive the retry decision', () => {
  assert.equal(isRetryableStartFailure({ code: 'BOOT_TIMEOUT' }, ''), true)
  assert.equal(isRetryableStartFailure({ code: 'UPDATE_STALLED' }, ''), true)
  assert.equal(isRetryableStartFailure({ code: 'LOCK_BUSY' }, ''), true)
  assert.equal(isRetryableStartFailure({ code: 'BINARY_UNVERIFIED' }, ''), false)
  assert.equal(isRetryableStartFailure({ code: 'BINARY_MISSING' }, ''), false)
  // legacy fallback when no code is present
  assert.equal(isRetryableStartFailure(null, '[magpie-engine] Magpie engine did not become ready in time'), true)
  assert.equal(isRetryableStartFailure(null, 'installed binary failed verification'), false)
})

test('retry backoff grows exponentially and is capped', () => {
  assert.deepEqual([1, 2, 3, 4, 5, 6, 7, 8].map(retryDelayFor), [1000, 2000, 4000, 8000, 15000, 30000, 30000, 30000])
})

test('a transient BOOT_TIMEOUT is retried with backoff and eventually succeeds', async () => {
  let calls = 0
  const { rt, diag } = fakeRt(async () => {
    calls += 1
    if (calls < 3) fail('BOOT_TIMEOUT', 'Magpie engine did not become ready in time')
    return { state: 'ready', gatewayUrl: 'http://127.0.0.1:59214' }
  })
  await runAutomaticStart(rt, { binaryInstalled: true, delays: [1, 2], maxAttempts: 5, sleep: async () => { } })
  assert.equal(calls, 3)
  assert.equal(rt.startRetry, null)
  assert.ok(diag.some((l) => l.includes('[BOOT_TIMEOUT]')))
  assert.ok(diag.some((l) => l.includes('automatic start succeeded')))
})

test('a terminal verification failure is not retried', async () => {
  let calls = 0
  const { rt, diag } = fakeRt(async () => {
    calls += 1
    fail('BINARY_UNVERIFIED', 'installed binary failed verification (SHA-256 mismatch)')
  })
  await runAutomaticStart(rt, { binaryInstalled: true, delays: [1, 2], maxAttempts: 5, sleep: async () => { } })
  assert.equal(calls, 1)
  assert.equal(rt.startRetry.gaveUp, true)
  assert.equal(rt.startRetry.lastCode, 'BINARY_UNVERIFIED')
  assert.ok(diag.some((l) => l.includes('non-transient')))
})

test('gives up after the configured attempts and records the failure', async () => {
  let calls = 0
  const { rt, diag } = fakeRt(async () => {
    calls += 1
    fail('UPDATE_STALLED', 'Magpie engine update stalled: no progress for 120s')
  })
  await runAutomaticStart(rt, { binaryInstalled: true, delays: [1, 2], maxAttempts: 3, sleep: async () => { } })
  assert.equal(calls, 3)
  assert.equal(rt.startRetry.gaveUp, true)
  assert.ok(diag.some((l) => l.includes('gave up after all attempts')))
})

test('retry info exposes the next retry time while waiting', async () => {
  let calls = 0
  let seenRetry = null
  const { rt } = fakeRt(async () => {
    calls += 1
    if (calls === 1) {
      fail('BOOT_TIMEOUT', 'Magpie engine did not become ready in time')
    }
    seenRetry = rt.startRetry ? { ...rt.startRetry } : null
    return { state: 'ready', gatewayUrl: 'http://127.0.0.1:59214' }
  })
  await runAutomaticStart(rt, { binaryInstalled: true, delays: [5], maxAttempts: 3, sleep: async () => { } })
  assert.ok(seenRetry && seenRetry.nextRetryAt > 0)
  assert.equal(seenRetry.attempt, 1)
  assert.equal(seenRetry.lastCode, 'BOOT_TIMEOUT')
})
