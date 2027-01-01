import { invalidateDuplicateCache } from './../magpie-engine.js'
import { runAutomaticStart } from './automatic-start.js'
import { registerEngineRoutes } from './engine-routes.js'
import { registerInstallRoutes } from './install-routes.js'
import { createHostRuntime } from './host-runtime.js'

export const inject = ['webServer', 'pluginManager']

export function apply(ctx) {
  const rt = createHostRuntime(ctx)

  registerInstallRoutes(rt)
  registerEngineRoutes(rt)

  void rt.settingsReady.then(() => runAutomaticStart(rt))

  function cleanup() {
    if (rt.cleanupPromise) return rt.cleanupPromise
    rt.disposed = true
    rt.cleanupPromise = (async () => {
      rt.diag('plugin cleanup begin')
      for (const disposer of rt.disposers) disposer()
      rt.uninstallWatch.dispose()
      invalidateDuplicateCache()
      await rt.settings.settle()
      try {
        await rt.engine.close()
        rt.diag('plugin cleanup finished')
      } catch (error) {
        rt.diag(`plugin cleanup failed: ${String(error?.message ?? error)}`)
        throw error
      }
    })()
    return rt.cleanupPromise
  }
  return cleanup
}
