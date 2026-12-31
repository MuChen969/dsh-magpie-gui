import { promises as fsp } from 'node:fs'
import path from 'node:path'
import { ENGINE_LOCK_FILE } from './constants.js'
import { openFolderOnHost, pickFolderOnHost } from './processes.js'
import { resolveBootPolicy } from './boot-policy.js'

export function createEngineState({ dataDir, logger, getMirror, openFolder, pickFolder, bootPolicy } = {}) {
  if (typeof dataDir !== 'string' || !path.isAbsolute(dataDir)) throw new TypeError('dataDir must be absolute')
  const home = path.join(dataDir, 'magpie')
  return {
    dataDir,
    home,
    binDir: path.join(dataDir, 'bin'),
    lockFile: path.join(dataDir, ENGINE_LOCK_FILE),
    logger,
    getMirror,
    bootPolicy: resolveBootPolicy(bootPolicy),
    engineState: 'stopped',
    error: null,
    errorCode: null,
    phase: null,
    update: null,
    logFile: null,
    child: null,
    childPid: null,
    adopted: false,
    supervising: false,
    binary: null,
    webPort: 0,
    gatewayPort: 0,
    webKey: '',
    webBase: '',
    gatewayURL: '',
    starting: null,
    closing: null,
    closed: false,
    installState: { installing: false, progress: null, lastResult: null, error: null },
    installGeneration: 0,
    activeInstall: null,
    activeAbort: null,
    lockToken: '',
    lockRelease: null,
    openHostFolder: typeof openFolder === 'function'
      ? openFolder
      : (folder) => openFolderOnHost(folder, { home: path.join(home, 'agent-home'), logger }),
    pickHostFolder: typeof pickFolder === 'function'
      ? pickFolder
      : () => pickFolderOnHost({ logger }),
    fsp,
  }
}
