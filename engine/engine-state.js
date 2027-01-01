import { promises as fsp } from 'node:fs'
import path from 'node:path'
import { ENGINE_LOCK_FILE } from './engine-constants.js'
import { openFolderOnHost } from './host-folder-reveal.js'
import { pickFolderOnHost } from './native-folder-picker.js'

export function createEngineState({ dataDir, logger, getMirror, openFolder, pickFolder } = {}) {
  if (typeof dataDir !== 'string' || !path.isAbsolute(dataDir)) throw new TypeError('dataDir must be absolute')
  const home = path.join(dataDir, 'magpie')
  return {
    dataDir,
    home,
    binDir: path.join(dataDir, 'bin'),
    lockFile: path.join(dataDir, ENGINE_LOCK_FILE),
    logger,
    getMirror,
    engineState: 'stopped',
    error: null,
    child: null,
    childPid: null,
    adopted: false,
    logPath: null,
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
    installResumeNeeded: false,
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
