import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import { createReadStream, readFileSync } from 'node:fs'
import https from 'node:https'
import net from 'node:net'
import { promisify } from 'node:util'

export const execFileAsync = promisify(execFile)

export function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

export function processAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false
  try { process.kill(pid, 0); return true } catch { return false }
}

export function readJsonFile(file) {
  try { return JSON.parse(readFileSync(file, 'utf8')) } catch { return null }
}

export function engineError(message) {
  return new Error(`[magpie-engine] ${message}`)
}

export function targetKey() {
  const platform = process.platform === 'win32' ? 'windows' : process.platform === 'darwin' ? 'darwin' : 'linux'
  const arch = process.arch === 'arm64' ? 'arm64' : 'amd64'
  return { platform, arch }
}

export function assetName() {
  const { platform, arch } = targetKey()
  if (platform === 'darwin') return `magpie-cli-darwin-${arch}`
  return `magpie-${platform}-${arch}${platform === 'windows' ? '.exe' : ''}`
}

async function probePort(port) {
  const server = net.createServer()
  await new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen({ host: '127.0.0.1', port, exclusive: true }, resolve)
  })
  const bound = server.address().port
  await new Promise((resolve) => server.close(resolve))
  return bound
}

export const freePort = () => probePort(0)

export async function portIsFree(port) {
  try {
    await probePort(port)
    return true
  } catch {
    return false
  }
}

export function sha256File(file) {
  return new Promise((resolve, reject) => {
    const hash = createHash('sha256')
    const stream = createReadStream(file)
    stream.on('data', (chunk) => hash.update(chunk))
    stream.on('error', reject)
    stream.on('end', () => resolve(hash.digest('hex')))
  })
}

export function pinnedLookup(addresses) {
  return (hostname, options, callback) => {
    if (typeof options === 'function') { callback = options; options = {} }
    const family = Number(options?.family) || 0
    const matching = family === 4 || family === 6 ? addresses.filter((entry) => entry.family === family) : addresses
    if (matching.length === 0) {
      const error = new Error(`no pinned address for ${hostname} with family ${family}`)
      error.code = 'ENOTFOUND'
      callback(error)
      return
    }
    if (options && options.all) {
      callback(null, matching.map((entry) => ({ address: entry.address, family: entry.family })))
    } else {
      callback(null, matching[0].address, matching[0].family)
    }
  }
}

export function httpsGet(url, { headers = {}, signal, lookup } = {}) {
  return new Promise((resolve, reject) => {
    const req = https.request(url, { method: 'GET', headers, signal, lookup }, resolve)
    req.on('error', reject)
    req.end()
  })
}

export async function readLimitedText(response, limit) {
  if (!response.body) return ''
  const reader = response.body.getReader()
  const chunks = []
  let size = 0
  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      size += value.byteLength
      if (size > limit) {
        try { await reader.cancel() } catch { }
        throw engineError(`upstream response exceeds the ${limit} byte limit`)
      }
      chunks.push(Buffer.from(value))
    }
  } finally {
    try { reader.releaseLock() } catch { }
  }
  return Buffer.concat(chunks).toString('utf8')
}
