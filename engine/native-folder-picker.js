import os from 'node:os'
import path from 'node:path'
import { execFileAsync } from './shared-utilities.js'
import { hostToolEnv } from '././host-environment.js'
import { PICK_FOLDER_SCRIPT } from './native-folder-picker-script.js'

// Magpie's web build cannot open a native folder picker (its datafolder/move API asks for a `dir`).
// DSH Desktop runs on the user's machine, so show the real Windows picker here and let the proxy inject the choice.
// Returns the chosen path, '' when the user cancels, or null when no picker is available/failed.
export async function pickFolderOnHost({ logger, start } = {}) {
  if (process.platform !== 'win32') return null
  const systemRoot = process.env.SystemRoot || process.env.WINDIR || 'C:\\Windows'
  const powershell = path.join(systemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')
  const initial = start || process.env.USERPROFILE || os.homedir()
  const env = hostToolEnv({
    MAGPIE_PICK_START: initial || '',
    MAGPIE_PICK_TITLE: '选择 Magpie 数据的新位置',
  })
  try {
    const { stdout } = await execFileAsync(powershell, [
      '-NoProfile', '-STA', '-ExecutionPolicy', 'Bypass', '-Command', PICK_FOLDER_SCRIPT,
    ], { env, timeout: 10 * 60 * 1000, windowsHide: true, maxBuffer: 64 * 1024 })
    const encoded = String(stdout ?? '').trim()
    if (!encoded) return ''
    const chosen = Buffer.from(encoded, 'base64').toString('utf8')
    return chosen || ''
  } catch (error) {
    logger?.warn?.(`[magpie-engine] could not show the host folder picker: ${String(error?.message ?? error)}`)
    return null
  }
}
