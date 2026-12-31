import { existsSync } from 'node:fs'
import { managedBinaryInfo } from './version.js'
import { readBinaryVersion } from './binary-version.js'

export function engineStatus(s) {
  const file = s.binary || managedBinaryInfo(s.dataDir).file
  const visibleState = s.starting && s.engineState !== 'ready' ? 'starting' : s.engineState
  let update = null
  if (s.update) {
    const now = Date.now()
    const lastProgressAt = Number(s.update.lastProgressAt) || now
    const stalledMs = Math.max(0, now - lastProgressAt)
    const warnMs = s.bootPolicy?.stallWarnMs ?? 15000
    update = {
      ...s.update,
      stalledMs,
      stalled: s.phase === 'updating' && stalledMs >= warnMs,
    }
  }
  return {
    state: visibleState,
    phase: s.phase || null,
    update,
    logPath: s.logFile || null,
    errorCode: s.errorCode || null,
    available: Boolean(file && existsSync(file)),
    version: readBinaryVersion(file),
    gatewayUrl: s.gatewayURL,
    error: s.error,
    install: { ...s.installState },
  }
}

export function assertOpen(s) {
  if (s.closed) throw new Error('[magpie-engine] engine is closed')
}
