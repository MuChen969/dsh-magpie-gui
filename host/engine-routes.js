import { UI_MOUNT } from './../engine/engine-constants.js'
import { engineReadyPayload, sendJson } from './http-response.js'

export function registerEngineRoutes(rt) {
  const { ctx, engine } = rt

  rt.registerRoute({
    kind: 'exact',
    path: '/api/dsh-magpie/status',
    handler: async (req, res) => {
      if (req.method !== 'GET' && req.method !== 'HEAD') return rt.rejectMethod(res)
      if (!rt.admit(req, res)) return
      const s = engine.status()
      sendJson(res, 200, {
        ok: true,
        state: s.state,
        available: s.available,
        version: s.version,
        error: s.error,
        logPath: s.logPath || null,
        gatewayUrl: s.gatewayUrl,
        install: s.install,
      })
    },
  })

  rt.registerRoute({
    kind: 'exact',
    path: '/api/dsh-magpie/gui',
    handler: async (req, res) => {
      if (req.method !== 'GET' && req.method !== 'HEAD') return rt.rejectMethod(res)
      if (!rt.admit(req, res)) return
      if (rt.rejectIfBusy(res)) return
      if (rt.rejectIfReinstalling(res)) return
      if (engine.status().state !== 'ready') {
        try {
          const s = await engine.start()
          if (s.state !== 'ready') return sendJson(res, 503, engineReadyPayload(s))
        } catch (error) {
          return sendJson(res, 503, { ok: false, code: 'startFailed', error: String(error?.message ?? error) })
        }
      }
      sendJson(res, 200, { ok: true, url: `${UI_MOUNT}/` })
    },
  })

  rt.registerRoute({
    kind: 'prefix',
    path: UI_MOUNT,
    handler: async (req, res) => {
      if (!rt.admit(req, res)) return
      if (rt.rejectIfBusy(res)) return
      if (rt.rejectIfReinstalling(res)) return
      const epoch = rt.operationEpoch
      const url = new URL(req.url || '/', 'http://localhost')
      const upstreamPath = url.pathname.slice(UI_MOUNT.length) || '/'
      try {
        const deadline = Date.now() + 30000
        while (engine.status().state !== 'ready') {
          if (rt.epochChanged(epoch)) throw new Error('engine changed during GUI request; retry')
          if (Date.now() > deadline) throw new Error('engine did not become ready in time')
          const s = await engine.start()
          if (s.state === 'ready') break
          await new Promise((resolve) => setTimeout(resolve, 150))
        }
        for (let attempt = 0; attempt < 3; attempt++) {
          try {
            await engine.proxy(req, res, upstreamPath + url.search)
            return
          } catch (error) {
            rt.diag(`proxy attempt ${attempt} failed: ${String(error?.message ?? error)} | method=${req.method} path=${upstreamPath}`)
            if (res.headersSent) throw error
            if (error?.statusCode === 413) {
              sendJson(res, 413, { ok: false, error: String(error?.message ?? error) })
              return
            }
            // A request body is already consumed by the first attempt; replaying it would send an empty body.
            if (req.method !== 'GET' && req.method !== 'HEAD') throw error
            if (attempt === 2) throw error
            if (rt.epochChanged(epoch)) throw new Error('engine changed during GUI request; retry')
            await engine.start()
            await new Promise((resolve) => setTimeout(resolve, 150))
          }
        }
      } catch (error) {
        rt.diag(`ui route failed: ${String(error?.message ?? error)} | method=${req.method} path=${upstreamPath}`)
        if (!res.headersSent) sendJson(res, 503, { ok: false, error: String(error?.message ?? error) })
        else res.end()
      }
    },
  })

  rt.registerRoute({
    kind: 'exact',
    path: '/api/dsh-magpie/start',
    handler: async (req, res) => {
      if (req.method !== 'POST') return rt.rejectMethod(res)
      if (!rt.admit(req, res)) return
      if (rt.rejectIfBusy(res)) return
      try {
        const epoch = rt.operationEpoch
        const s = await engine.start()
        if (rt.epochChanged(epoch)) throw new Error('engine changed during start; retry')
        if (s.state !== 'ready') return sendJson(res, 503, engineReadyPayload(s))
        rt.bumpEpoch()
        sendJson(res, 200, engineReadyPayload(s))
      } catch (error) {
        sendJson(res, 503, { ok: false, code: 'startFailed', error: String(error?.message ?? error) })
      }
    },
  })

  rt.registerRoute({
    kind: 'exact',
    path: '/api/dsh-magpie/stop',
    handler: async (req, res) => {
      if (req.method !== 'POST') return rt.rejectMethod(res)
      if (!rt.admit(req, res)) return
      if (rt.rejectIfBusy(res)) return
      try {
        rt.bumpEpoch()
        rt.autoStartCancelled = true
        const s = await engine.stop()
        sendJson(res, 200, { ok: true, state: s.state })
      } catch (error) {
        sendJson(res, 500, { ok: false, error: String(error?.message ?? error) })
      }
    },
  })

  rt.registerRoute({
    kind: 'exact',
    path: '/api/dsh-magpie/reset',
    handler: async (req, res) => {
      if (req.method !== 'POST') return rt.rejectMethod(res)
      if (!rt.admit(req, res)) return
      if (rt.rejectIfBusy(res)) return
      rt.maintenance = true
      try {
        rt.bumpEpoch()
        engine.cancelInstall()
        await engine.waitForInstallSettled()
        await engine.stop()
        rt.bumpEpoch()
        await engine.resetHome()
        rt.bumpEpoch()
        const s = await engine.start()
        rt.bumpEpoch()
        if (s.state !== 'ready') return sendJson(res, 503, engineReadyPayload(s))
        sendJson(res, 200, engineReadyPayload(s))
      } catch (error) {
        sendJson(res, 500, { ok: false, error: String(error?.message ?? error) })
      } finally {
        rt.maintenance = false
      }
    },
  })
}
