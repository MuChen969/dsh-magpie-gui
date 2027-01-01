import { detectExistingMagpieCached, invalidateDuplicateCache, managedBinaryInfo, validateMirror } from './../magpie-engine.js'
import { DATA_DIR } from './host-constants.js'
import { removeDirWithRetry } from './file-system-utilities.js'
import { BodyTooLargeError, readBody, sendJson } from './http-response.js'

export function registerInstallRoutes(rt) {
  const { ctx, engine, settings } = rt

  rt.registerRoute({
    kind: 'exact',
    path: '/api/dsh-magpie/install/status',
    handler: async (req, res) => {
      if (req.method !== 'GET' && req.method !== 'HEAD') return rt.rejectMethod(res)
      if (!rt.admit(req, res)) return
      const s = engine.status()
      const managed = managedBinaryInfo(DATA_DIR)
      const detection = await detectExistingMagpieCached({ dataDir: DATA_DIR })
      sendJson(res, 200, {
        ok: true,
        installed: managed.exists,
        binaryName: managed.name,
        version: s.version,
        engineState: s.state,
        gatewayUrl: s.gatewayUrl,
        available: s.available,
        error: s.error,
        logPath: s.logPath || null,
        install: s.install,
        settings: { mirror: settings.get().mirror },
        detection,
      })
    },
  })

  rt.registerRoute({
    kind: 'exact',
    path: '/api/dsh-magpie/install/config',
    handler: async (req, res) => {
      if (!rt.admit(req, res)) return
      await rt.settingsReady
      if (req.method === 'GET' || req.method === 'HEAD') {
        return sendJson(res, 200, { ok: true, settings: { mirror: settings.get().mirror } })
      }
      if (req.method === 'POST' || req.method === 'PUT') {
        try {
          const body = await readBody(req)
          let next = {}
          if (body.mirror !== undefined) {
            const checked = validateMirror(body.mirror)
            if (!checked.ok) {
              return sendJson(res, 400, { ok: false, code: 'invalidMirror', error: checked.error })
            }
            next = { mirror: checked.value }
          }
          if (rt.disposed) return sendJson(res, 503, { ok: false, code: 'shuttingDown', error: 'plugin is shutting down' })
          const saved = await settings.save(next)
          return sendJson(res, 200, { ok: true, settings: saved })
        } catch (error) {
          const code = error instanceof BodyTooLargeError ? 413 : 500
          return sendJson(res, code, { ok: false, error: String(error?.message ?? error) })
        }
      }
      return rt.rejectMethod(res)
    },
  })

  rt.registerRoute({
    kind: 'exact',
    path: '/api/dsh-magpie/install',
    handler: async (req, res) => {
      if (req.method !== 'POST') return rt.rejectMethod(res)
      if (!rt.admit(req, res)) return
      try {
        await readBody(req)
      } catch (error) {
        const code = error instanceof BodyTooLargeError ? 413 : 500
        return sendJson(res, code, { ok: false, error: String(error?.message ?? error) })
      }
      await rt.settingsReady
      if (rt.disposed) return sendJson(res, 503, { ok: false, code: 'shuttingDown', error: 'plugin is shutting down' })
      if (rt.rejectIfBusy(res)) return
      if (rt.rejectIfReinstalling(res)) return
      const epoch = rt.bumpEpoch()
      void engine.install().then((result) => {
        if (rt.disposed || epoch !== rt.operationEpoch) return
        rt.bumpEpoch()
        ctx.logger?.info?.(`[dsh-magpie] manual install finished: ${result.tag}`)
      }).catch((error) => {
        ctx.logger?.warn?.(`[dsh-magpie] manual install failed: ${String(error?.message ?? error)}`)
      })
      sendJson(res, 202, { ok: true, accepted: true })
    },
  })

  rt.registerRoute({
    kind: 'exact',
    path: '/api/dsh-magpie/uninstall-engine',
    handler: async (req, res) => {
      if (req.method !== 'POST') return rt.rejectMethod(res)
      if (!rt.admit(req, res)) return
      if (rt.rejectIfBusy(res)) return
      rt.maintenance = true
      try {
        rt.bumpEpoch()
        engine.cancelInstall()
        invalidateDuplicateCache()
        await engine.waitForInstallSettled()
        try { await engine.stop() } catch { }
        const lastRmError = await removeDirWithRetry(DATA_DIR)
        if (lastRmError) {
          ctx.logger?.warn?.(`[dsh-magpie] uninstall-engine: data removal incomplete: ${String(lastRmError?.message ?? lastRmError)}`)
          return sendJson(res, 500, {
            ok: false,
            error: `数据目录仍被占用，请稍后重试：${DATA_DIR}`,
          })
        }
        ctx.logger?.info?.('[dsh-magpie] engine uninstalled: binary and data removed (mirror settings kept)')
        return sendJson(res, 200, { ok: true, uninstalled: true })
      } catch (error) {
        ctx.logger?.warn?.(`[dsh-magpie] uninstall-engine failed: ${String(error?.message ?? error)}`)
        return sendJson(res, 500, { ok: false, error: String(error?.message ?? error) })
      } finally {
        rt.maintenance = false
      }
    },
  })
}
