import { spawn } from 'node:child_process'
import { statSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { FOLDER_REVEAL_ROUTES, FOLDER_REVEAL_ERROR_PREFIX } from './engine-constants.js'
import { hostToolEnv } from './host-environment.js'

export async function openFolderOnHost(folder, { home, logger } = {}) {
  let target = String(folder ?? '').trim()
  if (target.startsWith('~/') || target.startsWith('~\\')) target = path.join(home || os.homedir(), target.slice(2))
  if (!target || !path.isAbsolute(target)) return false
  // Never let an upstream error make the host probe a UNC share (SMB).
  if (process.platform === 'win32' && /^[\\/]{2}/.test(target)) return false
  try {
    if (!statSync(target).isDirectory()) return false
  } catch {
    return false
  }
  const systemRoot = process.env.SystemRoot || process.env.WINDIR || 'C:\\Windows'
  const command = process.platform === 'win32'
    ? path.join(systemRoot, 'explorer.exe')
    : process.platform === 'darwin' ? 'open' : 'xdg-open'
  try {
    const child = spawn(command, [target], { detached: true, stdio: 'ignore', windowsHide: false, env: hostToolEnv() })
    const started = await new Promise((resolve) => {
      const timer = setTimeout(() => resolve(false), 1500)
      child.once('spawn', () => { clearTimeout(timer); resolve(true) })
      child.once('error', (error) => {
        clearTimeout(timer)
        logger?.warn?.(`[magpie-engine] could not open folder ${target}: ${String(error?.message ?? error)}`)
        resolve(false)
      })
    })
    child.unref()
    return started
  } catch (error) {
    logger?.warn?.(`[magpie-engine] could not open folder ${target}: ${String(error?.message ?? error)}`)
    return false
  }
}

export function folderRevealRoute(pathname) {
  return FOLDER_REVEAL_ROUTES.get(pathname) || null
}

export function folderRevealErrorPath(text) {
  try {
    const message = String(JSON.parse(text)?.error ?? '')
    if (!message.startsWith(FOLDER_REVEAL_ERROR_PREFIX)) return ''
    return message.slice(FOLDER_REVEAL_ERROR_PREFIX.length).trim()
  } catch {
    return ''
  }
}
