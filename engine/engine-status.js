import { existsSync } from 'node:fs'
import { managedBinaryInfo } from './binary-version-verification.js'
import { readBinaryVersion } from './binary-version-file.js'

export function engineStatus(s) {
  const file = s.binary || managedBinaryInfo(s.dataDir).file
  const visibleState = s.starting && s.engineState !== 'ready' ? 'starting' : s.engineState
  return {
    state: visibleState,
    available: Boolean(file && existsSync(file)),
    version: readBinaryVersion(file),
    gatewayUrl: s.gatewayURL,
    error: s.error,
    logPath: s.logPath || null,
    install: { ...s.installState },
  }
}

export function assertOpen(s) {
  if (s.closed) throw new Error('[magpie-engine] engine is closed')
}
