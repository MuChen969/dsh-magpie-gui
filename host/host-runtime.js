import { rm } from 'node:fs/promises'
import { createMagpieEngine, invalidateDuplicateCache } from './../magpie-engine.js'
import { BUNDLE_PACKAGE, beginPluginInstance, createUninstallWatch, currentPluginGeneration } from './../uninstall-watch.js'
import { DATA_DIR, SETTINGS_FILE } from './host-constants.js'
import { removeDirWithRetry } from './file-system-utilities.js'
import { createAdmit, createDiag, sendJson } from './http-response.js'
import { createSettingsStore } from './settings-store.js'

const CORDIS_ROOT = Symbol.for('cordis.root')

function resolveRoot(ctx) {
  try {
    const root = ctx[CORDIS_ROOT]
    if (root && typeof root.on === 'function' && typeof root.parallel === 'function') return root
  } catch {
  }
  return ctx
}

export function createHostRuntime(ctx) {
  const instanceGeneration = beginPluginInstance()
  const settings = createSettingsStore(SETTINGS_FILE)
  const engine = createMagpieEngine({
    dataDir: DATA_DIR,
    logger: ctx.logger,
    getMirror: () => settings.get().mirror,
  })

  const disposers = []
  const eventHost = resolveRoot(ctx)
  const pluginManager = ctx.pluginManager ?? eventHost.pluginManager
  const admit = createAdmit(() => ctx.webServer?.getOrigin?.())
  const diag = createDiag()

  const rt = {
    ctx,
    engine,
    settings,
    settingsReady: settings.ready,
    eventHost,
    pluginManager,
    disposers,
    admit,
    diag,
    maintenance: false,
    disposed: false,
    cleanupPromise: null,
    operationEpoch: 0,
    autoStartCancelled: false,
    bumpEpoch() {
      rt.operationEpoch++
      return rt.operationEpoch
    },
    epochChanged(epoch) {
      return epoch !== rt.operationEpoch
    },
    registerRoute(route) {
      try {
        disposers.push(ctx.webServer.register(route))
      } catch (error) {
        const message = String(error?.message ?? error)
        if (!message.includes('duplicate')) throw error
        ctx.logger?.warn?.(`[dsh-magpie] route ${route.path} already registered; keeping the existing one (${message})`)
      }
    },
    rejectIfBusy(res) {
      if (!rt.maintenance) return false
      sendJson(res, 503, { ok: false, code: 'maintenance', error: 'maintenance in progress, please retry shortly' })
      return true
    },
    rejectIfReinstalling(res) {
      if (!engine.isInstalling()) return false
      sendJson(res, 503, { ok: false, code: 'reinstalling', error: 'Magpie engine is being reinstalled, please retry shortly' })
      return true
    },
    rejectMethod(res) {
      sendJson(res, 405, { ok: false, error: 'method not allowed' })
      return true
    },
  }

  rt.uninstallWatch = setupUninstallWatch(rt, instanceGeneration)
  return rt
}

async function readBundleState(rt) {
  const { pluginManager } = rt
  if (!pluginManager || typeof pluginManager.listBundles !== 'function') {
    throw new Error('pluginManager.listBundles is unavailable')
  }
  const bundles = await pluginManager.listBundles()
  if (!Array.isArray(bundles)) throw new Error('pluginManager.listBundles() did not return an array')
  const self = bundles.find((b) => b && b.name === BUNDLE_PACKAGE)
  return self ? { installed: Boolean(self.installed), enabled: Boolean(self.enabled) } : { installed: false }
}

async function purgeAll(rt) {
  invalidateDuplicateCache()
  try {
    if (rt.cleanupPromise) await rt.cleanupPromise
    try { await rt.engine.stop() } catch { }
    try { await rt.engine.close() } catch { }
    const lastRmError = await removeDirWithRetry(DATA_DIR)
    if (lastRmError) {
      rt.ctx.logger?.warn?.(`[dsh-magpie] uninstall: data removal incomplete: ${String(lastRmError?.message ?? lastRmError)}`)
      return { ok: false, error: String(lastRmError?.message ?? lastRmError) }
    }
    await rm(SETTINGS_FILE, { force: true }).catch(() => {})
    rt.ctx.logger?.info?.('[dsh-magpie] uninstalled: engine, data and mirror settings removed')
    return { ok: true }
  } catch (error) {
    rt.ctx.logger?.warn?.(`[dsh-magpie] uninstall cleanup failed: ${String(error?.message ?? error)}`)
    return { ok: false, error: String(error?.message ?? error) }
  }
}

function setupUninstallWatch(rt, instanceGeneration) {
  let disposeOperation = null
  const uninstallWatch = createUninstallWatch({
    readBundle: () => readBundleState(rt),
    onPurge: () => purgeAll(rt),
    logger: rt.ctx.logger,
    isStale: () => instanceGeneration !== currentPluginGeneration(),
    onFinished: () => { disposeOperation?.() },
  })
  disposeOperation = rt.eventHost.on('plugin-manager/operation', (op) => uninstallWatch.handle(op))
  return uninstallWatch
}
