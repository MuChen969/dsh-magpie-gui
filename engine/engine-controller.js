import { boot, stopChild } from './engine-child-process.js'
import { createInstaller } from './binary-installation.js'
import { createLockManager } from './data-directory-lock.js'
import { createProxy } from './reverse-proxy.js'
import { createEngineState } from './engine-state.js'
import { assertOpen, engineStatus } from './engine-status.js'
import { processAlive } from './shared-utilities.js'

export function createMagpieEngine(options = {}) {
  const s = createEngineState(options)
  const lock = createLockManager(s)
  process.once('exit', lock.onProcessExit)

  const status = () => engineStatus(s)

  async function start() {
    assertOpen(s)
    if (s.installState.installing) throw new Error('[magpie-engine] installation in progress; engine start deferred')
    if (s.closing) {
      try { await s.closing } catch { }
    }
    if (s.engineState === 'ready') return status()
    if (!s.starting) {
      s.starting = (async () => {
        try {
          await lock.acquireDataDirLock()
          try {
            return await boot(s, lock.releaseDataDirLock)
          } catch (error) {
            await lock.releaseDataDirLock()
            throw error
          }
        } finally {
          s.starting = null
        }
      })()
    }
    return s.starting
  }

  async function stop() {
    if (s.closing) return s.closing
    s.closing = (async () => {
      try {
        if (s.starting) {
          try { await s.starting } catch { }
        }
        s.engineState = 'stopped'
        let stopError = null
        try {
          await stopChild(s)
        } catch (error) {
          stopError = error
        }
        s.error = null
        s.gatewayURL = ''
        s.webBase = ''
        s.webKey = ''
        if (stopError) throw stopError
        return status()
      } finally {
        await lock.releaseDataDirLock()
        s.closing = null
      }
    })()
    return s.closing
  }

  async function close() {
    s.closed = true
    installer.cancelInstall()
    await installer.waitForInstallSettled()
    try { await stop() } catch (error) {
      s.logger?.warn?.(`[magpie-engine] stop while closing failed: ${String(error?.message ?? error)}`)
    } finally {
      if (!s.child || s.child.exitCode !== null || s.child.signalCode !== null || !processAlive(s.child.pid)) {
        process.removeListener('exit', lock.onProcessExit)
      }
    }
  }

  async function resetHome() {
    await s.fsp.rm(s.home, { recursive: true, force: true })
  }

  const installer = createInstaller(s, { stop, start })
  const proxy = createProxy(s, {
    restart: async () => {
      try {
        s.logger?.info?.('[magpie-engine] restarting engine to apply the pending data folder move')
        await stop()
        await start()
      } catch (error) {
        s.logger?.warn?.(`[magpie-engine] restart after moving the data folder failed: ${String(error?.message ?? error)}`)
      }
    },
  })

  return {
    start, stop, close, status, proxy,
    install: installer.install,
    isInstalling: () => Boolean(s.installState.installing),
    cancelInstall: installer.cancelInstall,
    waitForInstallSettled: installer.waitForInstallSettled,
    resetHome,
  }
}
