import { readFileSync, rmSync } from 'node:fs'
import { randomBytes } from 'node:crypto'
import { engineError, processAlive, sleep } from './utils.js'
import { spawnSync } from 'node:child_process'
import path from 'node:path'
import { hostToolEnv } from './processes.js'

export function createLockManager(s) {
  function terminateOwnedChildSync() {
    const child = s.child
    // The engine may have restarted itself into a new pid (adopted); track
    // both the direct child handle and the adopted pid.
    const pid = (child && Number.isInteger(child.pid) && child.exitCode === null && child.signalCode === null)
      ? child.pid
      : s.childPid
    if (!Number.isInteger(pid) || pid <= 0 || !processAlive(pid)) return
    if (process.platform === 'win32') {
      try {
        const systemRoot = process.env.SystemRoot || process.env.WINDIR || 'C:\\Windows'
        spawnSync(path.join(systemRoot, 'System32', 'taskkill.exe'), ['/PID', String(pid), '/T', '/F'], {
          timeout: 3000, windowsHide: true, stdio: 'ignore', env: hostToolEnv(),
        })
      } catch { }
    } else {
      try { process.kill(pid, 'SIGKILL') } catch { }
    }
  }

  function releaseDataDirLockSync() {
    const token = s.lockToken
    if (!token) return
    try {
      const owner = JSON.parse(readFileSync(s.lockFile, 'utf8'))
      if (owner?.token === token) rmSync(s.lockFile, { force: true })
    } catch { }
  }

  const onProcessExit = () => {
    terminateOwnedChildSync()
    releaseDataDirLockSync()
  }

  async function readLockOwner() {
    try { return JSON.parse(await s.fsp.readFile(s.lockFile, 'utf8')) } catch { return null }
  }

  async function acquireDataDirLock() {
    await s.fsp.mkdir(s.dataDir, { recursive: true })
    if (s.lockRelease) await s.lockRelease
    const token = randomBytes(12).toString('hex')
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        await s.fsp.writeFile(
          s.lockFile,
          `${JSON.stringify({ pid: process.pid, token, at: new Date().toISOString() })}\n`,
          { flag: 'wx', mode: 0o600 },
        )
        s.lockToken = token
        return
      } catch (error) {
        if (error?.code !== 'EEXIST') throw error
        let owner = await readLockOwner()
        if (!owner) {
          await sleep(100)
          owner = await readLockOwner()
        }
        if (owner && Number(owner.pid) === process.pid) {
          await sleep(20)
          const current = await readLockOwner()
          if (current?.token === owner.token) await s.fsp.rm(s.lockFile, { force: true })
          continue
        }
        if (!owner || !processAlive(Number(owner.pid))) {
          // Give a concurrent starter time to finish writing a fresh owner before reclaiming.
          await sleep(40 + Math.floor(Math.random() * 80))
          const current = await readLockOwner()
          if (!owner) {
            if (current) continue
          } else if (!current || current.token !== owner.token || Number(current.pid) !== Number(owner.pid)) {
            continue
          }
          await s.fsp.rm(s.lockFile, { force: true })
          continue
        }
        throw engineError(`another DSH process (pid ${owner.pid}) is already using the embedded Magpie engine`, 'LOCK_BUSY')
      }
    }
    throw engineError('could not acquire the embedded Magpie engine lock', 'LOCK_BUSY')
  }

  async function releaseDataDirLock() {
    if (s.lockRelease) return s.lockRelease
    const token = s.lockToken
    if (!token) return
    s.lockRelease = (async () => {
      try {
        const owner = await readLockOwner()
        if (owner?.token === token) await s.fsp.rm(s.lockFile, { force: true })
      } catch { } finally {
        if (s.lockToken === token) s.lockToken = ''
        s.lockRelease = null
      }
    })()
    return s.lockRelease
  }

  return { acquireDataDirLock, releaseDataDirLock, onProcessExit }
}
