import { invalidateDuplicateCache } from '../magpie-engine.js'
import { runAutomaticStart } from './autostart.js'
import { registerEngineRoutes } from './routes-engine.js'
import { registerInstallRoutes } from './routes-install.js'
import { createHostRuntime } from './runtime.js'

export const inject = ['webServer', 'pluginManager']

export function apply(ctx) {
  const rt = createHostRuntime(ctx)

  registerInstallRoutes(rt)
  registerEngineRoutes(rt)

  void rt.settingsReady.then(() => runAutomaticStart(rt)).catch((error) => {
    if (!rt.disposed) ctx.logger?.warn?.(`[dsh-magpie] settings load failed: ${String(error?.message ?? error)}`)
  })

  async function cleanup() {
    if (rt.disposed) return
    rt.disposed = true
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
  }
  try { ctx.effect(() => cleanup) } catch { }
  return cleanup
}
