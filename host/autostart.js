import { managedBinaryInfo } from '../magpie-engine.js'
import {
  AUTO_START_MAX_ATTEMPTS, AUTO_START_RETRY_DELAYS_MS, AUTO_START_MAX_TOTAL_MS,
  DATA_DIR, RETRYABLE_START_ERROR_CODES, TERMINAL_START_ERROR_CODES, TRANSIENT_AUTO_START_FAILURE,
} from './constants.js'

// Retry policy: structured error codes first, the legacy message regex as a
// fallback for errors that carry no code.
export function isRetryableStartFailure(error, failureText = '') {
  const code = error && typeof error === 'object' ? error.code : null
  if (code && RETRYABLE_START_ERROR_CODES.has(code)) return true
  if (code && TERMINAL_START_ERROR_CODES.has(code)) return false
  return TRANSIENT_AUTO_START_FAILURE.test(String(failureText ?? ''))
}

export function retryDelayFor(attempt) {
  const table = AUTO_START_RETRY_DELAYS_MS
  return table[Math.min(Math.max(0, attempt - 1), table.length - 1)] ?? table[table.length - 1]
}

// A restart can overlap with the previous DSH host still shutting down (its
// engine lock/process is briefly alive), or with the engine updating itself.
// Keep retrying with backoff instead of giving up after the first failure.
export async function runAutomaticStart(rt, options = {}) {
  const { ctx, engine } = rt
  const maxAttempts = options.maxAttempts ?? AUTO_START_MAX_ATTEMPTS
  const delays = options.delays ?? AUTO_START_RETRY_DELAYS_MS
  const maxTotalMs = options.maxTotalMs ?? AUTO_START_MAX_TOTAL_MS
  const wait = options.sleep ?? ((ms) => new Promise((resolve) => {
    const timer = setTimeout(resolve, ms)
    timer.unref?.()
  }))
  if (rt.disposed || rt.autoStartCancelled) return
  const installed = options.binaryInstalled ?? managedBinaryInfo(DATA_DIR).exists
  if (!installed) {
    rt.diag('automatic start skipped: engine binary is not installed')
    ctx.logger?.info?.('[dsh-magpie] engine not installed; skipping automatic start')
    return
  }
  const startedAt = Date.now()
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    if (rt.disposed || rt.autoStartCancelled) {
      rt.diag(`automatic start cancelled before attempt ${attempt}`)
      return
    }
    rt.diag(`automatic start attempt ${attempt}/${maxAttempts} begin (host pid ${process.pid})`)
    let failure = null
    let failureError = null
    let code = null
    try {
      const s = await engine.start()
      if (rt.disposed) return
      rt.bumpEpoch()
      if (s.state === 'ready') {
        rt.startRetry = null
        rt.diag(`automatic start succeeded at ${s.gatewayUrl}`)
        ctx.logger?.info?.(`[dsh-magpie] engine started at ${s.gatewayUrl}`)
        return
      }
      failure = `engine state=${s.state}: ${s.error ?? ''}`
      code = s.errorCode || null
      failureError = code ? { code } : null
    } catch (error) {
      failureError = error
      failure = String(error?.message ?? error)
      code = error?.code || null
    }
    if (rt.disposed || rt.autoStartCancelled) {
      rt.diag(`automatic start cancelled after attempt ${attempt}`)
      return
    }
    rt.diag(`automatic start attempt ${attempt} failed${code ? ` [${code}]` : ''}: ${failure}`)
    ctx.logger?.warn?.(`[dsh-magpie] automatic engine start attempt ${attempt} failed: ${failure}`)
    if (!isRetryableStartFailure(failureError, failure)) {
      rt.startRetry = { attempt, lastError: failure, lastCode: code, nextRetryAt: null, gaveUp: true }
      rt.diag('automatic start failed for a non-transient reason; not retrying')
      return
    }
    if (attempt === maxAttempts) break
    const delay = delays[Math.min(attempt - 1, delays.length - 1)] ?? delays[delays.length - 1]
    if (Date.now() - startedAt + delay > maxTotalMs) {
      rt.diag('automatic start retry budget exhausted')
      break
    }
    rt.startRetry = { attempt, lastError: failure, lastCode: code, nextRetryAt: Date.now() + delay, gaveUp: false }
    rt.diag(`automatic start retry ${attempt + 1}/${maxAttempts} in ${delay}ms`)
    await wait(delay)
  }
  rt.startRetry = rt.startRetry ? { ...rt.startRetry, gaveUp: true, nextRetryAt: null } : null
  rt.diag('automatic start gave up after all attempts')
  ctx.logger?.warn?.('[dsh-magpie] automatic engine start gave up after all attempts')
}
