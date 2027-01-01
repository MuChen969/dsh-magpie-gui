import { managedBinaryInfo } from './../magpie-engine.js'
import {
  AUTO_START_MAX_ATTEMPTS, AUTO_START_RETRY_DELAYS_MS,
  DATA_DIR, TRANSIENT_AUTO_START_FAILURE,
} from './host-constants.js'

// A restart can overlap with the previous DSH host still shutting down (its
// engine lock/process is briefly alive). Keep retrying briefly instead of
// giving up after the first failed automatic start.
export async function runAutomaticStart(rt) {
  const { ctx, engine } = rt
  if (rt.disposed || rt.autoStartCancelled) return
  if (!managedBinaryInfo(DATA_DIR).exists) {
    rt.diag('automatic start skipped: engine binary is not installed')
    ctx.logger?.info?.('[dsh-magpie] engine not installed; skipping automatic start')
    return
  }
  for (let attempt = 1; attempt <= AUTO_START_MAX_ATTEMPTS; attempt++) {
    if (rt.disposed || rt.autoStartCancelled) {
      rt.diag(`automatic start cancelled before attempt ${attempt}`)
      return
    }
    rt.diag(`automatic start attempt ${attempt}/${AUTO_START_MAX_ATTEMPTS} begin (host pid ${process.pid})`)
    let failure = null
    try {
      const epoch = rt.operationEpoch
      const s = await engine.start()
      if (rt.disposed || rt.autoStartCancelled || rt.epochChanged(epoch)) return
      rt.bumpEpoch()
      if (s.state === 'ready') {
        rt.diag(`automatic start succeeded at ${s.gatewayUrl}`)
        ctx.logger?.info?.(`[dsh-magpie] engine started at ${s.gatewayUrl}`)
        return
      }
      failure = `engine state=${s.state}: ${s.error ?? ''}`
    } catch (error) {
      failure = String(error?.message ?? error)
    }
    if (rt.disposed || rt.autoStartCancelled) {
      rt.diag(`automatic start cancelled after attempt ${attempt}`)
      return
    }
    rt.diag(`automatic start attempt ${attempt} failed: ${failure}`)
    ctx.logger?.warn?.(`[dsh-magpie] automatic engine start attempt ${attempt} failed: ${failure}`)
    if (!TRANSIENT_AUTO_START_FAILURE.test(failure)) {
      rt.diag('automatic start failed for a non-transient reason; not retrying')
      return
    }
    if (attempt === AUTO_START_MAX_ATTEMPTS) break
    await new Promise((resolve) => {
      const timer = setTimeout(resolve, AUTO_START_RETRY_DELAYS_MS[attempt - 1])
      timer.unref?.()
    })
  }
  rt.diag('automatic start gave up after all attempts')
  ctx.logger?.warn?.('[dsh-magpie] automatic engine start gave up after all attempts')
}
