import { execFile, spawn, spawnSync } from 'node:child_process'
import { createHash, randomBytes } from 'node:crypto'
import { existsSync, readFileSync, createReadStream, readdirSync, rmSync, statSync } from 'node:fs'
import { promises as fsp } from 'node:fs'
import https from 'node:https'
import net from 'node:net'
import path from 'node:path'
import os from 'node:os'
import { promisify } from 'node:util'

const RELEASES_API = 'https://api.github.com/repos/yetone/magpie-releases/releases/latest'
const RELEASES_TAG_API = 'https://api.github.com/repos/yetone/magpie-releases/releases/tags/'
const OFFICIAL_RELEASES = 'https://github.com/yetone/magpie-releases/releases/download/'
const SELF_PACKAGE_NAME = 'dsh-magpie-gui'
const MAX_MIRROR_LENGTH = 2048
const MAX_DOWNLOAD_BYTES = 300 * 1024 * 1024
const MAX_HTML_BYTES = 8 * 1024 * 1024
const MAX_DOWNLOAD_REDIRECTS = 5
const UPSTREAM_HEADERS_TIMEOUT_MS = 30000
const OFFICIAL_TIMEOUT_MS = 20000
const USER_AGENT = 'dsh-magpie'
const GITHUB_API_HEADERS = { accept: 'application/vnd.github+json', 'user-agent': USER_AGENT }
const SUMS_HEADERS = { accept: 'application/octet-stream', 'user-agent': USER_AGENT }
const GITHUB_REDIRECT_HOSTS = new Set([
  'github.com',
  'objects.githubusercontent.com',
  'release-assets.githubusercontent.com',
  'github-releases.githubusercontent.com',
])
export const UI_MOUNT = '/api/dsh-magpie/ui'
const MAX_PROXY_BODY_BYTES = 1024 * 1024

export const DEFAULT_MIRROR = ''

const ENGINE_ADDRESS_FILE = 'engine-address.json'
const ENGINE_LOCK_FILE = 'engine.lock'
const STALE_ENGINE_WAIT_MS = 6000
const execFileAsync = promisify(execFile)

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

function processAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false
  try { process.kill(pid, 0); return true } catch { return false }
}

function readJsonFile(file) {
  try { return JSON.parse(readFileSync(file, 'utf8')) } catch { return null }
}

function readPreferredGatewayPort(dataDir) {
  const saved = Number(readJsonFile(path.join(dataDir, ENGINE_ADDRESS_FILE))?.gatewayPort)
  if (Number.isInteger(saved) && saved > 0 && saved <= 65535) return saved
  const gateway = readJsonFile(path.join(dataDir, 'magpie', 'config', 'magpie', 'gateway.json'))
  const match = /^127\.0\.0\.1:(\d{1,5})$/.exec(String(gateway?.addr ?? ''))
  const port = match ? Number(match[1]) : 0
  return port > 0 && port <= 65535 ? port : 0
}

async function saveGatewayPortState(dataDir, port) {
  await fsp.mkdir(dataDir, { recursive: true })
  const file = path.join(dataDir, ENGINE_ADDRESS_FILE)
  const tmp = `${file}.${process.pid}.tmp`
  await fsp.writeFile(tmp, `${JSON.stringify({ gatewayPort: port, updatedAt: new Date().toISOString() })}\n`, { mode: 0o600 })
  await fsp.rename(tmp, file)
}

async function portIsFree(port) {
  const server = net.createServer()
  try {
    await new Promise((resolve, reject) => {
      server.once('error', reject)
      server.listen({ host: '127.0.0.1', port, exclusive: true }, resolve)
    })
  } catch {
    return false
  }
  await new Promise((resolve) => server.close(resolve))
  return true
}

async function chooseGatewayPort(dataDir, logger) {
  const preferred = readPreferredGatewayPort(dataDir)
  const port = preferred && await portIsFree(preferred) ? preferred : await freePort()
  try {
    await saveGatewayPortState(dataDir, port)
  } catch (error) {
    logger?.warn?.(`[magpie-engine] could not persist gateway port ${port}: ${String(error?.message ?? error)}`)
  }
  return port
}

function hostToolEnv(extra = {}) {
  const env = {}
  for (const key of [
    'SystemRoot', 'WINDIR', 'PATH', 'TEMP', 'TMP', 'COMSPEC', 'USERPROFILE', 'APPDATA', 'LOCALAPPDATA',
    'HOME', 'LANG', 'LC_ALL',
    // Linux desktop session variables needed by xdg-open to reach the file manager.
    'DISPLAY', 'WAYLAND_DISPLAY', 'XAUTHORITY', 'XDG_RUNTIME_DIR', 'DBUS_SESSION_BUS_ADDRESS',
    'XDG_CURRENT_DESKTOP', 'XDG_SESSION_TYPE', 'XDG_DATA_DIRS', 'XDG_CONFIG_DIRS',
  ]) {
    if (process.env[key] !== undefined) env[key] = process.env[key]
  }
  return { ...env, ...extra }
}

async function openFolderOnHost(folder, { home, logger } = {}) {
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
      const timer = setTimeout(() => resolve(true), 1500)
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

const FOLDER_REVEAL_ROUTES = new Map([
  ['/api/datafolder/reveal', { viewPath: '/api/datafolder', wrapView: true }],
  ['/api/autobackup/reveal', { viewPath: '/api/autobackup' }],
  ['/api/davsync/reveal', { viewPath: '/api/davsync' }],
  ['/api/settings/reveal', {}],
  ['/api/settings/log/reveal', {}],
  ['/api/gateway/held/reveal', {}],
  ['/api/library/reveal', {}],
])
const FOLDER_REVEAL_ERROR_PREFIX = "in the browser magpie can't open folders: it is "

function folderRevealRoute(pathname) {
  return FOLDER_REVEAL_ROUTES.get(pathname) || null
}

function folderRevealErrorPath(text) {
  try {
    const message = String(JSON.parse(text)?.error ?? '')
    if (!message.startsWith(FOLDER_REVEAL_ERROR_PREFIX)) return ''
    return message.slice(FOLDER_REVEAL_ERROR_PREFIX.length).trim()
  } catch {
    return ''
  }
}

async function listEmbeddedEnginePids(binary, logger) {
  const pids = new Set()
  if (process.platform === 'win32') {
    const systemRoot = process.env.SystemRoot || process.env.WINDIR || 'C:\\Windows'
    const powershell = path.join(systemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')
    const name = path.basename(binary).replace(/'/g, "''")
    const script = [
      "$ErrorActionPreference='SilentlyContinue'",
      `Get-CimInstance Win32_Process -Filter "Name='${name}'" |`,
      'Where-Object { $_.ExecutablePath -and [string]::Equals($_.ExecutablePath, $env:MAGPIE_ENGINE_BINARY, [System.StringComparison]::OrdinalIgnoreCase) } |',
      'ForEach-Object { [int]$_.ProcessId }',
    ].join('\n')
    try {
      const { stdout } = await execFileAsync(powershell, [
        '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', script,
      ], {
        env: hostToolEnv({ MAGPIE_ENGINE_BINARY: binary }),
        timeout: 15000,
        windowsHide: true,
        maxBuffer: 1024 * 1024,
      })
      for (const token of String(stdout).split(/\s+/)) {
        const pid = Number(token)
        if (Number.isInteger(pid) && pid > 0) pids.add(pid)
      }
    } catch (error) {
      const message = String(error?.message ?? error)
      logger?.warn?.(`[magpie-engine] could not enumerate running engine processes: ${message}`)
      throw engineError(`could not inspect running Magpie engine processes: ${message}`)
    }
  } else {
    try {
      const { stdout } = await execFileAsync('ps', ['-ww', '-ax', '-o', 'pid=', '-o', 'command='], {
        timeout: 15000,
        maxBuffer: 4 * 1024 * 1024,
        env: hostToolEnv(),
      })
      for (const line of String(stdout).split(/\r?\n/)) {
        const match = /^\s*(\d+)\s+(.*)$/.exec(line)
        if (!match) continue
        const command = match[2].trim()
        if (command === binary || command.startsWith(`${binary} `)) pids.add(Number(match[1]))
      }
    } catch (error) {
      const message = String(error?.message ?? error)
      logger?.warn?.(`[magpie-engine] could not enumerate running engine processes: ${message}`)
      throw engineError(`could not inspect running Magpie engine processes: ${message}`)
    }
  }
  pids.delete(process.pid)
  return [...pids].filter(processAlive)
}

async function terminateEnginePid(pid) {
  if (process.platform === 'win32') {
    const systemRoot = process.env.SystemRoot || process.env.WINDIR || 'C:\\Windows'
    const taskkill = path.join(systemRoot, 'System32', 'taskkill.exe')
    try {
      await execFileAsync(taskkill, ['/PID', String(pid), '/T', '/F'], { timeout: 5000, windowsHide: true, env: hostToolEnv() })
    } catch { }
    return
  }
  try { process.kill(pid, 'SIGTERM') } catch { }
  const deadline = Date.now() + 3000
  while (processAlive(pid) && Date.now() < deadline) await sleep(100)
  if (processAlive(pid)) {
    try { process.kill(pid, 'SIGKILL') } catch { }
  }
}

async function reapStaleEngines(binary, logger) {
  const pids = await listEmbeddedEnginePids(binary, logger)
  if (pids.length === 0) return []
  logger?.warn?.(`[magpie-engine] stopping stale embedded engine(s): ${pids.join(', ')}`)
  await Promise.all(pids.map((pid) => terminateEnginePid(pid)))
  const deadline = Date.now() + STALE_ENGINE_WAIT_MS
  while (pids.some((pid) => processAlive(pid)) && Date.now() < deadline) await sleep(150)
  const survivors = pids.filter((pid) => processAlive(pid))
  if (survivors.length > 0) {
    throw engineError(`stale Magpie engine process(es) ${survivors.join(', ')} could not be stopped`)
  }
  return pids
}

export function validateMirror(input) {
  if (input == null) return { ok: true, value: '' }
  if (typeof input !== 'string') return { ok: false, error: 'mirror must be a string' }
  const raw = input.trim()
  if (!raw) return { ok: true, value: '' }
  if (raw.length > MAX_MIRROR_LENGTH) return { ok: false, error: `mirror URL is longer than ${MAX_MIRROR_LENGTH} characters` }
  try {
    let s
    if (/^https?:\/\//i.test(raw)) {
      s = raw
    } else {
      if (/^[a-z][a-z0-9+.-]*:\/\//i.test(raw)) return { ok: false, error: 'mirror must use https://' }
      s = `https://${raw}`
    }
    const u = new URL(s)
    if (u.protocol !== 'https:') return { ok: false, error: 'mirror must use https://' }
    if (u.username || u.password) return { ok: false, error: 'mirror URL must not contain credentials' }
    if (u.search || u.hash) return { ok: false, error: 'mirror URL must not contain a query string or fragment' }
    if (u.hostname.endsWith('.')) return { ok: false, error: 'mirror host must not end with a dot' }
    const host = u.hostname.toLowerCase()
    const isIpv4 = /^\d+(\.\d+){3}$/.test(host)
    const isIpv6 = host.startsWith('[') || host.includes(':')
    if (isIpv4 || isIpv6) return { ok: false, error: 'mirror host must be a public domain name, not an IP address' }
    if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local') || host.endsWith('.internal')) {
      return { ok: false, error: 'mirror host must be a public domain name' }
    }
    const labels = host.split('.')
    if (labels.includes('localhost')) return { ok: false, error: 'mirror host must be a public domain name' }
    for (const label of labels) {
      if (!label || label.length > 63 || label.startsWith('-') || label.endsWith('-') || !/^[a-z0-9-]+$/.test(label)) {
        return { ok: false, error: 'mirror host is not a valid domain name' }
      }
    }
    if (/^\d+$/.test(labels[labels.length - 1] ?? '')) return { ok: false, error: 'mirror host must be a public domain name' }
    if (!host.includes('.')) return { ok: false, error: 'mirror host must be a fully qualified public domain name' }
    const canonical = `${u.protocol}//${u.host}${u.pathname === '/' ? '/' : u.pathname.replace(/\/+$/, '') + '/'}`
    return { ok: true, value: canonical }
  } catch {
    return { ok: false, error: 'mirror is not a valid URL' }
  }
}

export function normalizeMirror(input) {
  const result = validateMirror(input)
  return result.ok ? result.value : ''
}

export async function assertMirrorHostPublic(mirrorUrl) {
  let host
  try {
    host = new URL(mirrorUrl).hostname
  } catch {
    return { ok: false, reason: 'mirror is not a URL' }
  }
  if (!host) return { ok: false, reason: 'mirror URL has no host' }
  let addresses
  try {
    const { lookup } = await import('node:dns/promises')
    addresses = await lookup(host, { all: true })
  } catch (error) {
    return { ok: false, reason: `mirror host ${host} could not be resolved: ${String(error?.message ?? error)}` }
  }
  if (!Array.isArray(addresses) || addresses.length === 0) {
    return { ok: false, reason: `mirror host ${host} resolved to no addresses` }
  }
  for (const entry of addresses) {
    if (isPrivateAddress(entry.address)) {
      return { ok: false, reason: `mirror host ${host} resolves to non-public address ${entry.address}` }
    }
  }
  return { ok: true, addresses: addresses.map((entry) => ({ address: entry.address, family: entry.family })) }
}

function parseIpv4(value) {
  const text = String(value ?? '')
  if (!/^\d{1,3}(\.\d{1,3}){3}$/.test(text)) return null
  const parts = text.split('.').map((part) => Number.parseInt(part, 10))
  if (parts.some((part) => part < 0 || part > 255)) return null
  return parts
}

function parseIpv6(value) {
  let text = String(value ?? '').toLowerCase()
  if (text.startsWith('[') && text.endsWith(']')) text = text.slice(1, -1)
  const zone = text.indexOf('%')
  if (zone >= 0) text = text.slice(0, zone)
  if (!text.includes(':')) return null
  const tail = text.match(/^(.*:)(\d+\.\d+\.\d+\.\d+)$/)
  if (tail) {
    const v4 = parseIpv4(tail[2])
    if (!v4) return null
    text = `${tail[1]}${((v4[0] << 8) | v4[1]).toString(16)}:${((v4[2] << 8) | v4[3]).toString(16)}`
  }
  const halves = text.split('::')
  if (halves.length > 2) return null
  const head = halves[0] ? halves[0].split(':') : []
  const rest = halves.length === 2 && halves[1] ? halves[1].split(':') : []
  const missing = 8 - head.length - rest.length
  if (halves.length === 1 ? missing !== 0 : missing < 1) return null
  const groups = [...head, ...Array(halves.length === 2 ? missing : 0).fill('0'), ...rest]
  const hextets = groups.map((group) => (/^[0-9a-f]{1,4}$/.test(group) ? Number.parseInt(group, 16) : Number.NaN))
  if (hextets.length !== 8 || hextets.some((part) => !Number.isFinite(part))) return null
  return hextets
}

function embeddedIpv4(high, low) {
  return [(high >> 8) & 0xff, high & 0xff, (low >> 8) & 0xff, low & 0xff].join('.')
}

function isIpv4Mapped(h) {
  return h[0] === 0 && h[1] === 0 && h[2] === 0 && h[3] === 0 && h[4] === 0 && h[5] === 0xffff
}

export function isPrivateAddress(address) {
  const value = String(address ?? '').trim()
  if (!value) return true
  if (value.includes(':')) {
    const h = parseIpv6(value)
    if (!h) return true
    const allZero = h.every((part) => part === 0)
    if (allZero) return true
    if (h.slice(0, 7).every((part) => part === 0) && h[7] === 1) return true
    if (h[0] === 0 && h[1] === 0 && h[2] === 0 && h[3] === 0 && h[4] === 0 && (h[5] === 0 || isIpv4Mapped(h))) {
      return isPrivateAddress(embeddedIpv4(h[6], h[7]))
    }
    if (h[0] === 0 && h[1] === 0 && h[2] === 0 && h[3] === 0 && h[4] === 0xffff && h[5] === 0) {
      return isPrivateAddress(embeddedIpv4(h[6], h[7]))
    }
    if (h[0] === 0x64 && h[1] === 0xff9b && h.slice(2, 6).every((part) => part === 0)) {
      return isPrivateAddress(embeddedIpv4(h[6], h[7]))
    }
    if (h[0] === 0x2002) {
      return isPrivateAddress(embeddedIpv4(h[1], h[2]))
    }
    if (h[0] === 0x2001 && h[1] === 0) return true
    if (h[0] === 0x2001 && h[1] === 0x0db8) return true
    if (h[0] === 0x2001 && (h[1] & 0xfff0) === 0x0010) return true
    if (h[0] === 0x2001 && (h[1] & 0xfff0) === 0x0020) return true
    if (h[0] === 0x2001 && h[1] === 0x0002 && h[2] === 0) return true
    if (h[0] === 0x3fff && (h[1] & 0xf000) === 0) return true
    if (h[0] === 0x0100 && h[1] === 0 && h[2] === 0 && h[3] === 0) return true
    if ((h[0] & 0xfe00) === 0xfc00) return true
    if ((h[0] & 0xffc0) === 0xfe80) return true
    if ((h[0] & 0xffc0) === 0xfec0) return true
    if ((h[0] & 0xff00) === 0xff00) return true
    return (h[0] & 0xe000) !== 0x2000
  }
  const parts = parseIpv4(value)
  if (!parts) return true
  const [a, b, c] = parts
  if (a === 0 || a === 127) return true
  if (a === 10) return true
  if (a === 169 && b === 254) return true
  if (a === 172 && b >= 16 && b <= 31) return true
  if (a === 192 && b === 168) return true
  if (a === 100 && b >= 64 && b <= 127) return true
  if (a === 192 && b === 0 && c === 0) return true
  if (a === 192 && b === 0 && c === 2) return true
  if (a === 192 && b === 88 && c === 99) return true
  if (a === 198 && (b === 18 || b === 19)) return true
  if (a === 198 && b === 51 && c === 100) return true
  if (a === 203 && b === 0 && c === 113) return true
  if (a >= 224) return true
  return false
}

export function isLoopbackAddress(address) {
  const value = String(address ?? '').trim().toLowerCase()
  if (!value) return false
  if (!value.includes(':')) {
    const parts = parseIpv4(value)
    return Boolean(parts && parts[0] === 127)
  }
  const h = parseIpv6(value)
  if (!h) return false
  if (h.slice(0, 7).every((part) => part === 0) && h[7] === 1) return true
  if (isIpv4Mapped(h)) {
    return (h[6] >> 8) === 127
  }
  return false
}

function applyMirror(url, mirror) {
  const prefix = normalizeMirror(mirror)
  if (!prefix) return url
  if (url.startsWith('https://github.com/') || url.startsWith('https://api.github.com/')) {
    return prefix + url
  }
  return url
}

function targetKey() {
  const platform = process.platform === 'win32' ? 'windows' : process.platform === 'darwin' ? 'darwin' : 'linux'
  const arch = process.arch === 'arm64' ? 'arm64' : 'amd64'
  return { platform, arch }
}

function assetName() {
  const { platform, arch } = targetKey()
  if (platform === 'darwin') return `magpie-cli-darwin-${arch}`
  return `magpie-${platform}-${arch}${platform === 'windows' ? '.exe' : ''}`
}

function engineError(message) {
  return new Error(`[magpie-engine] ${message}`)
}

export function parseSha256Sums(text, name) {
  const lines = String(text ?? '').split(/\r?\n/)
  for (const raw of lines) {
    const line = raw.trim()
    if (!line) continue
    const match = line.match(/^([0-9a-fA-F]{64})\s+(?:\*\s*)?(.+)$/)
    if (!match) continue
    const [, hash, file] = match
    const parts = file.trim().split(/\s+/)
    const fileName = parts[parts.length - 1]
    if (fileName === name) return hash.toLowerCase()
  }
  return null
}

async function freePort() {
  const server = net.createServer()
  await new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen({ host: '127.0.0.1', port: 0, exclusive: true }, resolve)
  })
  const port = server.address().port
  await new Promise((resolve) => server.close(resolve))
  return port
}

function sha256File(file) {
  return new Promise((resolve, reject) => {
    const hash = createHash('sha256')
    const stream = createReadStream(file)
    stream.on('data', (chunk) => hash.update(chunk))
    stream.on('error', reject)
    stream.on('end', () => resolve(hash.digest('hex')))
  })
}

function pinnedLookup(addresses) {
  return (hostname, options, callback) => {
    if (typeof options === 'function') { callback = options; options = {} }
    if (options && options.all) {
      callback(null, addresses.map((entry) => ({ address: entry.address, family: entry.family })))
    } else {
      callback(null, addresses[0].address, addresses[0].family)
    }
  }
}

function httpsGet(url, { headers = {}, signal, lookup } = {}) {
  return new Promise((resolve, reject) => {
    const req = https.request(url, { method: 'GET', headers, signal, lookup, autoSelectFamily: true }, resolve)
    req.on('error', reject)
    req.end()
  })
}

async function downloadToFile(url, dest, mirror, {
  connectTimeout = 30000, idleTimeout = 60000, maxBytes = MAX_DOWNLOAD_BYTES, signal, onProgress,
} = {}) {
  const target = applyMirror(url, mirror)
  const hostCheck = await assertMirrorHostPublic(target)
  if (!hostCheck.ok) throw engineError(hostCheck.reason)
  const controller = new AbortController()
  const onExternalAbort = () => controller.abort()
  if (signal) {
    if (signal.aborted) controller.abort()
    else signal.addEventListener('abort', onExternalAbort, { once: true })
  }
  let lookup = pinnedLookup(hostCheck.addresses)
  let currentUrl = target
  let idleTimer = null
  let connectTimer = null
  let timedOut = false
  let stalled = false
  let received = 0
  let res = null
  let file = null
  const armIdle = () => {
    if (idleTimer) clearTimeout(idleTimer)
    idleTimer = setTimeout(() => { stalled = true; controller.abort() }, idleTimeout)
  }
  const requestHeaders = SUMS_HEADERS
  try {
    connectTimer = setTimeout(() => { timedOut = true; controller.abort() }, connectTimeout)
    for (let hop = 0; hop <= MAX_DOWNLOAD_REDIRECTS; hop++) {
      res = await httpsGet(currentUrl, { headers: requestHeaders, signal: controller.signal, lookup })
      if (!(res.statusCode >= 300 && res.statusCode < 400)) break
      const location = res.headers.location
      res.resume()
      if (!location) throw engineError(`download redirected without a Location header for ${currentUrl}`)
      if (hop === MAX_DOWNLOAD_REDIRECTS) {
        throw engineError(`download redirected more than ${MAX_DOWNLOAD_REDIRECTS} times: refusing to follow`)
      }
      let next
      try { next = new URL(location, currentUrl) } catch { throw engineError(`download redirect target is not a URL: ${location}`) }
      if (next.protocol !== 'https:') {
        throw engineError(`download redirected to a non-https URL (${next.host}): refusing to follow`)
      }
      if (!GITHUB_REDIRECT_HOSTS.has(next.hostname.toLowerCase())) {
        throw engineError(`download redirected to a non-GitHub host (${next.host}): refusing to follow`)
      }
      const nextCheck = await assertMirrorHostPublic(next.href)
      if (!nextCheck.ok) throw engineError(nextCheck.reason)
      lookup = pinnedLookup(nextCheck.addresses)
      currentUrl = next.href
    }
    if (res.statusCode < 200 || res.statusCode >= 300) {
      res.resume()
      throw engineError(`download failed: HTTP ${res.statusCode} for ${currentUrl}`)
    }
    clearTimeout(connectTimer)
    const total = Number(res.headers['content-length'] || 0)
    if (total > maxBytes) {
      res.destroy()
      throw engineError(`download exceeds the ${maxBytes} byte limit (Content-Length ${total})`)
    }
    file = await fsp.open(dest, 'wx')
    const hash = createHash('sha256')
    armIdle()
    for await (const chunk of res) {
      if (idleTimer) clearTimeout(idleTimer)
      const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)
      received += buf.length
      if (received > maxBytes) {
        res.destroy()
        throw engineError(`download exceeds the ${maxBytes} byte limit after ${received} bytes`)
      }
      hash.update(buf)
      await file.write(buf)
      if (onProgress) onProgress({ received, total })
      armIdle()
    }
    if (idleTimer) clearTimeout(idleTimer)
    await file.close()
    file = null
    return { received, sha256: hash.digest('hex') }
  } catch (error) {
    try { res?.destroy() } catch { }
    if (file) { try { await file.close() } catch { } }
    if (signal?.aborted) throw engineError('installation cancelled')
    if (timedOut) throw engineError(`download connection timed out after ${connectTimeout}ms`)
    if (stalled) throw engineError(`download stalled (no data for ${idleTimeout}ms) after ${received} bytes`)
    throw error
  } finally {
    clearTimeout(connectTimer)
    if (idleTimer) clearTimeout(idleTimer)
    if (signal) signal.removeEventListener('abort', onExternalAbort)
  }
}

function officialSignal(signal) {
  const timeout = AbortSignal.timeout(OFFICIAL_TIMEOUT_MS)
  return signal ? AbortSignal.any([signal, timeout]) : timeout
}

async function fetchOfficialJson(url, signal) {
  const res = await fetch(url, { headers: GITHUB_API_HEADERS, signal: officialSignal(signal) })
  if (!res.ok) throw engineError(`HTTP ${res.status}`)
  return res.json()
}

async function fetchOfficialSums(assetUrl, tag, signal) {
  let apiError = assetUrl ? null : engineError('no SHA256SUMS asset in release')
  if (assetUrl) {
    try {
      const sumsRes = await fetch(assetUrl, { headers: SUMS_HEADERS, signal: officialSignal(signal) })
      if (!sumsRes.ok) throw engineError(`HTTP ${sumsRes.status}`)
      return await sumsRes.text()
    } catch (error) {
      if (signal?.aborted) throw error
      apiError = error
    }
  }
  try {
    const sumsRes = await fetch(`${OFFICIAL_RELEASES}${encodeURIComponent(tag)}/SHA256SUMS`, { signal: officialSignal(signal) })
    if (!sumsRes.ok) throw engineError(`HTTP ${sumsRes.status}`)
    return await sumsRes.text()
  } catch (fallbackError) {
    if (signal?.aborted) throw fallbackError
    throw engineError(`official SHA256SUMS unavailable via API (${String(apiError?.message ?? apiError)}) and github.com (${String(fallbackError?.message ?? fallbackError)})`)
  }
}

async function lookupOfficialSumsForTag(tag, signal) {
  const candidates = [...new Set([tag, tag.replace(/^v/i, '')])]
  let lastError = null
  const attempt = async (fn) => {
    try {
      return { value: await fn() }
    } catch (error) {
      if (signal?.aborted) throw error
      lastError = error
      return null
    }
  }
  for (const candidate of candidates) {
    const releaseResult = await attempt(() => fetchOfficialJson(`${RELEASES_TAG_API}${encodeURIComponent(candidate)}`, signal))
    const release = releaseResult?.value
    const assetUrl = release && release.tag_name === candidate
      ? ((release.assets ?? []).find((item) => item.name === 'SHA256SUMS')?.url ?? null)
      : null
    const sumsResult = await attempt(() => fetchOfficialSums(assetUrl, candidate, signal))
    if (sumsResult) return sumsResult.value
  }
  throw lastError ?? engineError(`official SHA256SUMS for ${tag} unavailable`)
}

function assertCurrent(isCurrent) {
  if (!isCurrent()) throw engineError('installation superseded')
}

async function ensureOfficialBinary(binDir, mirror, logger, onProgress, isCurrent = () => true, signal) {
  const name = assetName()
  const dest = path.join(binDir, name)

  const release = await fetchOfficialJson(RELEASES_API, signal)
  assertCurrent(isCurrent)
  const tag = release.tag_name
  const asset = (release.assets ?? []).find((item) => item.name === name)
  if (!asset) throw engineError(`release ${tag} has no asset ${name}`)

  const sumsAsset = (release.assets ?? []).find((item) => item.name === 'SHA256SUMS')
  const sums = await fetchOfficialSums(sumsAsset?.url, tag, signal)
  assertCurrent(isCurrent)
  const expected = parseSha256Sums(sums, name)
  if (!expected) throw engineError(`no SHA-256 entry for ${name} in official SHA256SUMS`)

  if (existsSync(dest)) {
    try {
      const actual = await sha256File(dest)
      if (actual === expected) {
        await writeBinaryVersion(dest, tag, actual)
        return { binary: dest, tag, sha256: actual, downloaded: false }
      }
    } catch {
    }
  }

  logger?.info?.(`[magpie-engine] downloading official ${name} (${tag})`)
  await fsp.mkdir(binDir, { recursive: true })
  const tmp = path.join(binDir, `.${name}.${randomBytes(12).toString('hex')}.download`)
  try {
    assertCurrent(isCurrent)
    const downloaded = await downloadToFile(asset.browser_download_url, tmp, mirror, { onProgress, signal })
    const actual = downloaded.sha256
    if (actual !== expected) {
      throw engineError(`official SHA-256 mismatch for ${name}: got ${actual}, expected ${expected}`)
    }
    assertCurrent(isCurrent)
    await fsp.rename(tmp, dest)
    const installed = await sha256File(dest)
    if (installed !== expected) {
      throw engineError(`installed binary changed after verification for ${name}: got ${installed}, expected ${expected}`)
    }
    if (process.platform !== 'win32') await fsp.chmod(dest, 0o755)
    await writeBinaryVersion(dest, tag, installed)
    logger?.info?.(`[magpie-engine] official ${name} verified (sha256 ${installed.slice(0, 16)}…)`)
    return { binary: dest, tag, sha256: installed, downloaded: true }
  } catch (error) {
    await fsp.rm(tmp, { force: true }).catch(() => {})
    throw error
  }
}

function versionFileFor(binary) {
  return `${binary}.version.json`
}

async function writeBinaryVersion(binary, tag, sha256) {
  try {
    await fsp.writeFile(versionFileFor(binary), JSON.stringify({ tag, sha256 }), 'utf8')
  } catch {
  }
}

function readBinaryVersionInfo(binary) {
  try {
    const parsed = JSON.parse(readFileSync(versionFileFor(binary), 'utf8'))
    return {
      tag: typeof parsed?.tag === 'string' ? parsed.tag : null,
      sha256: typeof parsed?.sha256 === 'string' ? parsed.sha256 : null,
    }
  } catch {
    return { tag: null, sha256: null }
  }
}

function readBinaryVersion(binary) {
  return readBinaryVersionInfo(binary).tag
}

function readEngineReportedVersion(home) {
  try {
    const text = readFileSync(path.join(home, 'config', 'magpie', 'last-version'), 'utf8').trim()
    return text || null
  } catch {
    return null
  }
}

function normalizeVersionTag(value) {
  const text = String(value ?? '').trim().replace(/^v/i, '')
  if (!/^\d+(\.\d+)*([-+][0-9A-Za-z.]+)?$/.test(text)) return null
  return `v${text}`
}

function compareTags(a, b) {
  const segments = (value) => String(value ?? '').trim().replace(/^v/i, '')
    .split(/[.+-]/)
    .map((part) => {
      const n = Number.parseInt(part, 10)
      return Number.isFinite(n) ? n : 0
    })
  const left = segments(a)
  const right = segments(b)
  for (let i = 0; i < Math.max(left.length, right.length); i++) {
    const l = left[i] ?? 0
    const r = right[i] ?? 0
    if (l !== r) return l - r
  }
  return 0
}

async function verifyInstalledBinary(binary, home, logger) {
  const recorded = readBinaryVersionInfo(binary)
  const expected = recorded.sha256
  if (!expected) return { ok: false, reason: 'no recorded SHA-256 sidecar' }
  let actual
  try {
    actual = await sha256File(binary)
  } catch (error) {
    return { ok: false, reason: String(error?.message ?? error) }
  }
  if (actual === expected) return { ok: true }

  const reported = readEngineReportedVersion(home)
  const reportedTag = normalizeVersionTag(reported)
  if (reportedTag && recorded.tag && compareTags(reportedTag, recorded.tag) > 0) {
    try {
  const sums = await lookupOfficialSumsForTag(reportedTag)
      const official = parseSha256Sums(sums, path.basename(binary))
      if (!official) {
        return { ok: false, reason: `engine reports ${reportedTag} but the official SHA256SUMS has no entry for ${path.basename(binary)}` }
      }
      if (official === actual) {
        await writeBinaryVersion(binary, reportedTag, actual)
        logger?.info?.(`[magpie-engine] engine self-updated to ${reportedTag}; verified against official SHA256SUMS`)
        return { ok: true, selfUpdated: true, version: reportedTag }
      }
      return { ok: false, reason: `SHA-256 mismatch after engine self-update to ${reportedTag}: got ${actual}, official ${official}` }
    } catch (error) {
      return { ok: false, reason: `SHA-256 mismatch and the reported self-update ${reportedTag} could not be verified against official SHA256SUMS: ${String(error?.message ?? error)}` }
    }
  }
  return { ok: false, reason: `SHA-256 mismatch: got ${actual}, expected ${expected}` }
}

export function managedBinaryInfo(dataDir) {
  const name = assetName()
  const file = path.join(dataDir, 'bin', name)
  return { name, file, exists: existsSync(file), version: existsSync(file) ? readBinaryVersion(file) : null }
}

const DUPLICATE_CACHE_TTL_MS = 30_000
const DUPLICATE_CACHE_MAX = 8
const duplicateCache = new Map()
export async function detectExistingMagpieCached(options = {}) {
  const key = `${options.dataDir ?? ''}`
  const hit = duplicateCache.get(key)
  if (hit && Date.now() - hit.at < DUPLICATE_CACHE_TTL_MS) return hit.value
  const value = await detectExistingMagpie(options)
  const now = Date.now()
  for (const [k, entry] of duplicateCache) {
    if (now - entry.at >= DUPLICATE_CACHE_TTL_MS) duplicateCache.delete(k)
  }
  if (duplicateCache.size >= DUPLICATE_CACHE_MAX && !duplicateCache.has(key)) {
    const oldest = duplicateCache.keys().next()
    if (!oldest.done) duplicateCache.delete(oldest.value)
  }
  duplicateCache.set(key, { at: now, value })
  return value
}

export function invalidateDuplicateCache() {
  duplicateCache.clear()
}

export async function detectExistingMagpie({ dataDir } = {}) {
  const found = []
  const notes = []
  const seenLocations = new Set()
  const addFound = (item) => {
    const key = item.path ? path.resolve(item.path).toLowerCase() : `${item.kind}:${item.name}`
    if (seenLocations.has(key)) return
    seenLocations.add(key)
    found.push(item)
  }

  try {
    const dshHome = process.env.DSH_HOME || path.join(os.homedir(), '.dsh')
    const profileDir = process.env.DSH_PROFILE_DIR
    const candidates = []
    if (profileDir) candidates.push(path.join(profileDir, 'node_modules'))
    candidates.push(path.join(dshHome, 'plugins', 'node_modules'))
    for (const nodeModules of candidates) {
      if (!existsSync(nodeModules)) continue
      for (const entry of readdirSync(nodeModules)) {
        if (entry.startsWith('.')) continue
        let names
        if (entry.startsWith('@')) {
          try {
            names = readdirSync(path.join(nodeModules, entry)).map((sub) => `${entry}/${sub}`)
          } catch {
            continue
          }
        } else {
          names = [entry]
        }
        for (const name of names) {
          const lower = name.toLowerCase()
          if (!lower.includes('magpie')) continue
          if (name === SELF_PACKAGE_NAME || lower === SELF_PACKAGE_NAME.toLowerCase()) continue
          const pkgFile = path.join(nodeModules, name, 'package.json')
          let description = ''
          try {
            const pkg = JSON.parse(readFileSync(pkgFile, 'utf8'))
            description = String(pkg.description || '')
          } catch { }
          addFound({
            kind: 'dsh-plugin',
            name,
            detail: description,
            path: path.join(nodeModules, name),
          })
        }
      }
    }
  } catch (error) {
    notes.push(`plugin scan: ${String(error?.message ?? error)}`)
  }

  let managed = null
  if (dataDir) {
    const info = managedBinaryInfo(dataDir)
    managed = { name: info.name, exists: info.exists, path: info.file }
  }

  return { duplicates: found, managed, notes, hasDuplicate: found.length > 0 }
}

const STRIPPED_UPSTREAM_HEADERS = new Set([
  'connection', 'transfer-encoding', 'content-length', 'location', 'set-cookie',
  'content-security-policy', 'x-frame-options',
])

export function proxiedCsp() {
  return `default-src 'self' 'unsafe-inline' data: blob: https: http://127.0.0.1:* http://localhost:* http://[::1]:*; `
    + `object-src 'none'; base-uri 'self'; `
    + `frame-ancestors 'self'; form-action 'self'`
}

const URL_ATTRIBUTES = new Set(['src', 'href', 'action', 'formaction', 'xlink:href', 'poster', 'data'])
const SRCSET_ATTRIBUTES = new Set(['srcset', 'imagesrcset'])
const RAW_TEXT_TAGS = new Set(['script', 'style', 'textarea', 'title'])
const TAG_NAME_RE = /^<\s*([A-Za-z][A-Za-z0-9:-]*)/

function readTagName(tag) {
  const match = TAG_NAME_RE.exec(tag)
  return match ? match[1].toLowerCase() : ''
}

function rewriteRootRelative(value, mount) {
  return value.startsWith('/') && !value.startsWith('//') ? `${mount}${value}` : value
}

function rewriteSrcsetValue(value, mount) {
  return value.split(',').map((candidate) => {
    const match = candidate.match(/^(\s*)(\/(?!\/))(\S*)([\s\S]*)$/)
    return match ? `${match[1]}${mount}${match[2]}${match[3]}${match[4]}` : candidate
  }).join(',')
}

function rewriteStyleUrls(value, mount) {
  return value.replace(/url\(\s*(['"]?)\/(?!\/)([^)'"]*)\1\s*\)/gi, (_, quote, rest) => `url(${quote}${mount}/${rest}${quote})`)
}

function rewriteTagAttributes(tag, mount) {
  const name = readTagName(tag)
  if (!name) return tag
  const openEnd = TAG_NAME_RE.exec(tag)[0].length
  let out = tag.slice(0, openEnd)
  let i = openEnd
  const n = tag.length
  while (i < n) {
    const c = tag[i]
    if (c === '>') { out += tag.slice(i); break }
    if (/\s/.test(c) || c === '/' || c === '=') { out += c; i++; continue }
    let j = i
    while (j < n && !/[\s=/>]/.test(tag[j])) j++
    const lower = tag.slice(i, j).toLowerCase()
    let k = j
    while (k < n && /\s/.test(tag[k])) k++
    if (tag[k] !== '=') { out += tag.slice(i, j); i = j; continue }
    k++
    while (k < n && /\s/.test(tag[k])) k++
    const quote = tag[k] === '"' || tag[k] === "'" ? tag[k] : ''
    const valueStart = quote ? k + 1 : k
    let valueEnd
    let next
    if (quote) {
      const close = tag.indexOf(quote, valueStart)
      valueEnd = close < 0 ? n : close
      next = close < 0 ? n : close + 1
    } else {
      let e = valueStart
      while (e < n && !/[\s>]/.test(tag[e])) e++
      valueEnd = e
      next = e
    }
    const raw = tag.slice(valueStart, valueEnd)
    let rewritten = raw
    if (URL_ATTRIBUTES.has(lower)) rewritten = rewriteRootRelative(raw, mount)
    else if (SRCSET_ATTRIBUTES.has(lower)) rewritten = rewriteSrcsetValue(raw, mount)
    else if (lower === 'style') rewritten = rewriteStyleUrls(raw, mount)
    out += tag.slice(i, valueStart) + rewritten + (quote && valueEnd < n ? quote : '')
    i = next
  }
  return out
}

export function rewriteUpstreamHtmlPaths(html, mount) {
  const source = String(html ?? '')
  const n = source.length
  let out = ''
  let i = 0
  while (i < n) {
    const lt = source.indexOf('<', i)
    if (lt < 0) { out += source.slice(i); break }
    out += source.slice(i, lt)
    if (source.startsWith('<!--', lt)) {
      let stop
      if (source.startsWith('<!-->', lt)) stop = lt + 5
      else if (source.startsWith('<!--->', lt)) stop = lt + 6
      else {
        const normal = source.indexOf('-->', lt + 4)
        const bang = source.indexOf('--!>', lt + 4)
        let end = -1
        if (normal >= 0 && (bang < 0 || normal < bang)) end = normal + 3
        else if (bang >= 0) end = bang + 4
        stop = end < 0 ? n : end
      }
      out += source.slice(lt, stop)
      i = stop
      continue
    }
    if (!/[A-Za-z/!?]/.test(source[lt + 1] ?? '')) { out += '<'; i = lt + 1; continue }
    let j = lt + 1
    let quote = ''
    let prev = ''
    while (j < n) {
      const c = source[j]
      if (quote) { if (c === quote) quote = '' }
      else if ((c === '"' || c === "'") && prev === '=') quote = c
      else if (c === '>') break
      if (!/\s/.test(c)) prev = c
      j++
    }
    if (j >= n) { out += source.slice(lt); break }
    const rawTag = source.slice(lt, j + 1)
    out += rewriteTagAttributes(rawTag, mount)
    i = j + 1
    const tagName = readTagName(rawTag)
    if (RAW_TEXT_TAGS.has(tagName)) {
      const closeRe = new RegExp(`</${tagName}(?=[\\s/>])[^>]*>`, 'i')
      const match = closeRe.exec(source.slice(i))
      const end = match ? i + match.index : n
      const body = source.slice(i, end)
      out += tagName === 'style' ? rewriteStyleUrls(body, mount) : body
      i = end
    }
  }
  return out
}

export function createMagpieEngine({ dataDir, logger, getMirror, openFolder } = {}) {
  if (typeof dataDir !== 'string' || !path.isAbsolute(dataDir)) throw new TypeError('dataDir must be absolute')

  const home = path.join(dataDir, 'magpie')
  const binDir = path.join(dataDir, 'bin')
  let state = 'stopped'
  let error = null
  let child = null
  let binary = null
  let webPort = 0
  let gatewayPort = 0
  let webKey = ''
  let webBase = ''
  let gatewayURL = ''
  let starting = null
  let closing = null
  let closed = false
  let installState = { installing: false, progress: null, lastResult: null, error: null }
  let installGeneration = 0
  let activeInstall = null
  let activeAbort = null
  let lockToken = ''
  let lockRelease = null
  const lockFile = path.join(dataDir, ENGINE_LOCK_FILE)
  const openHostFolder = typeof openFolder === 'function'
    ? openFolder
    : (folder) => openFolderOnHost(folder, { home: path.join(home, 'agent-home'), logger })

  // Last-resort cleanup for a host that is forced to exit before the async
  // Cordis teardown finishes. `exit` is synchronous, so only sync APIs are safe here.
  function terminateOwnedChildSync() {
    if (!child || child.exitCode !== null || child.signalCode !== null) return
    const pid = child.pid
    if (!Number.isInteger(pid) || !processAlive(pid)) return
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
    const token = lockToken
    if (!token) return
    try {
      const owner = JSON.parse(readFileSync(lockFile, 'utf8'))
      if (owner?.token === token) rmSync(lockFile, { force: true })
    } catch { }
  }

  const onProcessExit = () => {
    terminateOwnedChildSync()
    releaseDataDirLockSync()
  }
  process.once('exit', onProcessExit)

  function cancelInstall() {
    installGeneration++
    try { activeAbort?.abort() } catch { }
  }

  async function waitForInstallSettled() {
    if (activeInstall) {
      try { await activeInstall } catch { }
    }
  }

  const status = () => {
    const file = binary || managedBinaryInfo(dataDir).file
    const visibleState = starting && state !== 'ready' ? 'starting' : state
    return {
      state: visibleState,
      available: Boolean(file && existsSync(file)),
      version: readBinaryVersion(file),
      gatewayUrl: gatewayURL,
      error,
      install: { ...installState },
    }
  }

  function assertOpen() {
    if (closed) throw engineError('engine is closed')
  }

  async function readLockOwner() {
    try { return JSON.parse(await fsp.readFile(lockFile, 'utf8')) } catch { return null }
  }

  async function acquireDataDirLock() {
    await fsp.mkdir(dataDir, { recursive: true })
    if (lockRelease) await lockRelease
    const token = randomBytes(12).toString('hex')
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        await fsp.writeFile(
          lockFile,
          `${JSON.stringify({ pid: process.pid, token, at: new Date().toISOString() })}\n`,
          { flag: 'wx', mode: 0o600 },
        )
        lockToken = token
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
          if (current?.token === owner.token) await fsp.rm(lockFile, { force: true })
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
          await fsp.rm(lockFile, { force: true })
          continue
        }
        throw engineError(`another DSH process (pid ${owner.pid}) is already using the embedded Magpie engine`)
      }
    }
    throw engineError('could not acquire the embedded Magpie engine lock')
  }

  async function releaseDataDirLock() {
    if (lockRelease) return lockRelease
    const token = lockToken
    if (!token) return
    lockRelease = (async () => {
      try {
        const owner = await readLockOwner()
        if (owner?.token === token) await fsp.rm(lockFile, { force: true })
      } catch { } finally {
        if (lockToken === token) lockToken = ''
        lockRelease = null
      }
    })()
    return lockRelease
  }

  async function stopChild() {
    const target = child
    if (!target) return
    const pid = target.pid
    const hasExited = () => target.exitCode !== null || target.signalCode !== null
    if (process.platform === 'win32' && pid) {
      const alreadyGone = hasExited() || !processAlive(pid)
      if (!alreadyGone) {
        try {
          const { execFile } = await import('node:child_process')
          const systemRoot = process.env.SystemRoot || process.env.WINDIR || 'C:\\Windows'
          const taskkill = path.join(systemRoot, 'System32', 'taskkill.exe')
          await new Promise((resolve) => {
            execFile(taskkill, ['/PID', String(pid), '/T', '/F'],
              { timeout: 5000, windowsHide: true }, () => resolve())
          })
        } catch { }
        if (!hasExited() && processAlive(pid)) {
          try { target.kill() } catch { }
        }
      }
      const deadline = Date.now() + 6000
      while (!hasExited() && processAlive(pid) && Date.now() < deadline) {
        await new Promise((r) => setTimeout(r, 150))
      }
      if (!hasExited() && processAlive(pid)) {
        throw engineError(`engine process ${pid} is still running after termination`)
      }
      child = null
      return
    }
    try { target.kill() } catch { }
    await new Promise((resolve) => {
      if (hasExited()) { resolve(); return }
      const forceTimer = setTimeout(() => { try { target.kill('SIGKILL') } catch { } }, 5000)
      const giveUpTimer = setTimeout(() => { clearTimeout(forceTimer); resolve() }, 8000)
      target.once('exit', () => { clearTimeout(forceTimer); clearTimeout(giveUpTimer); resolve() })
    })
    if (!hasExited()) {
      throw engineError(`engine process ${pid} is still running after termination`)
    }
    child = null
  }

  async function install() {
    assertOpen()
    const useMirror = getMirror?.() || DEFAULT_MIRROR
    if (installState.installing) throw engineError('installation already in progress')
    const generation = ++installGeneration
    const controller = new AbortController()
    activeAbort = controller
    const isCurrent = () => generation === installGeneration && !closed && !controller.signal.aborted
    installState = { installing: true, progress: null, lastResult: null, error: null }

    const resumeAfter = state === 'ready'
    const task = (async () => {
      try {
        if (resumeAfter) {
          try { await stop() } catch (error) {
            logger?.warn?.(`[magpie-engine] stop-before-install failed: ${String(error?.message ?? error)}`)
          }
        }
        assertCurrent(isCurrent)

        const result = await ensureOfficialBinary(binDir, useMirror, logger, (p) => {
          installState.progress = p
        }, isCurrent, controller.signal)
        assertCurrent(isCurrent)

        binary = result.binary
        installState = { installing: false, progress: null, lastResult: result, error: null }
        if (resumeAfter) {
          try { await start() } catch (error) {
            logger?.warn?.(`[magpie-engine] restart-after-install failed: ${String(error?.message ?? error)}`)
          }
        }
        return { ok: true, ...result }
      } catch (error) {
        const message = controller.signal.aborted ? 'installation cancelled' : String(error?.message ?? error)
        installState = { installing: false, progress: null, lastResult: null, error: message }
        if (resumeAfter && isCurrent()) {
          try { await start() } catch { }
        }
        if (controller.signal.aborted) throw engineError('installation cancelled')
        throw error
      }
    })()
    activeInstall = task
    try {
      return await task
    } finally {
      if (activeInstall === task) activeInstall = null
      if (activeAbort === controller) activeAbort = null
    }
  }

  async function boot() {
    assertOpen()
    const info = managedBinaryInfo(dataDir)
    if (!info.exists) {
      throw engineError('Magpie binary is not installed. Use the install button on the plugin page first.')
    }
    const verified = await verifyInstalledBinary(info.file, home, logger)
    if (!verified.ok) {
      throw engineError(
        `installed binary failed verification (${verified.reason}). `
        + 'On the plugin page, use "Uninstall engine" first, then "Install engine" again.',
      )
    }
    binary = info.file
    await fsp.mkdir(home, { recursive: true })

    const PASS_THROUGH = new Set([
      'PATH', 'PATHEXT', 'SystemRoot', 'SystemDrive', 'WINDIR', 'TEMP', 'TMP',
      'COMSPEC', 'NUMBER_OF_PROCESSORS', 'PROCESSOR_ARCHITECTURE', 'OS',
      'LANG', 'LC_ALL', 'LANGUAGE', 'TMPDIR',
    ])
    const env = {}
    for (const key of Object.keys(process.env)) {
      if (PASS_THROUGH.has(key) || PASS_THROUGH.has(key.toUpperCase())) env[key] = process.env[key]
    }
    const agentHome = path.join(home, 'agent-home')
    const roaming = path.join(agentHome, 'AppData', 'Roaming')
    const local = path.join(agentHome, 'AppData', 'Local')
    const configDir = path.join(home, 'config')
    const cache = path.join(home, 'cache')
    const data = path.join(home, 'data')
    const stateDir = path.join(home, 'state')
    for (const dir of [agentHome, roaming, local, configDir, cache, data, stateDir, path.join(configDir, 'magpie')]) {
      await fsp.mkdir(dir, { recursive: true })
    }
    const realDshHome = process.env.DSH_HOME || path.join(os.homedir(), '.dsh')
    Object.assign(env, {
      HOME: agentHome, USERPROFILE: agentHome,
      APPDATA: roaming, LOCALAPPDATA: local,
      XDG_CONFIG_HOME: configDir, XDG_CACHE_HOME: cache,
      XDG_DATA_HOME: data, XDG_STATE_HOME: stateDir,
      MAGPIE_NO_SHORTCUT: '1',
      DSH_HOME: realDshHome,
    })

    await reapStaleEngines(info.file, logger)
    const preferredGatewayPort = await chooseGatewayPort(dataDir, logger)
    const MAX_BOOT_ATTEMPTS = 3
    let lastError = null
    for (let attempt = 1; attempt <= MAX_BOOT_ATTEMPTS; attempt++) {
      assertOpen()
      gatewayPort = attempt === 1 ? preferredGatewayPort : await chooseGatewayPort(dataDir, logger)
      webPort = await freePort()
      while (webPort === gatewayPort) webPort = await freePort()
      webKey = randomBytes(32).toString('hex')
      webBase = `http://127.0.0.1:${webPort}`
      gatewayURL = `http://127.0.0.1:${gatewayPort}`

      const attemptEnv = {
        ...env,
        MAGPIE_ADDR: `127.0.0.1:${gatewayPort}`,
        MAGPIE_WEB_KEY: webKey,
      }
      child = spawn(binary, ['web', '--addr', `127.0.0.1:${webPort}`, '--no-open'], {
        cwd: home, env: attemptEnv, stdio: ['ignore', 'ignore', 'pipe'], shell: false, windowsHide: true,
      })
      const owned = child
      let stderrTail = ''
      child.stderr?.setEncoding?.('utf8')
      child.stderr?.on?.('data', (chunk) => {
        stderrTail = (stderrTail + String(chunk)).slice(-2048)
      })
      child.stderr?.on?.('error', () => { })
      let spawnError = null
      child.once('error', (err) => { spawnError = err })
      child.once('exit', () => {
        if (child === owned && state === 'ready') {
          state = 'error'
          error = 'Magpie engine exited'
          gatewayURL = ''
          webBase = ''
          webKey = ''
          void releaseDataDirLock()
        }
      })

      const cookie = `magpie_web_${webPort}=${webKey}`
      const deadline = Date.now() + 20000
      let attemptError = null
      while (Date.now() < deadline) {
        assertOpen()
        if (spawnError) {
          attemptError = engineError(`failed to launch Magpie binary: ${String(spawnError?.message ?? spawnError)}`)
          break
        }
        if (owned.exitCode !== null || owned.signalCode !== null) {
          const detail = stderrTail.trim()
          attemptError = engineError(
            detail
              ? `Magpie engine exited during startup: ${detail}`
              : 'Magpie engine exited during startup (port may be in use)',
          )
          break
        }
        try {
          const res = await fetch(`${webBase}/api/settings`, {
            headers: { cookie, accept: 'application/json' },
            redirect: 'error',
            signal: AbortSignal.timeout(1500),
          })
          const body = await res.json()
          if (res.ok && body && typeof body === 'object' && !Array.isArray(body)) {
            let gatewayReady = false
            try {
              const gw = await fetch(`${gatewayURL}/v1/models`, {
                headers: { accept: 'application/json' },
                redirect: 'error',
                signal: AbortSignal.timeout(1500),
              })
              if (gw.ok) {
                const gwBody = await gw.json()
                gatewayReady = Boolean(gwBody && Array.isArray(gwBody.data))
              }
            } catch { }
            if (gatewayReady) {
              if (owned.exitCode !== null || owned.signalCode !== null) {
                attemptError = engineError('Magpie engine exited during startup')
                break
              }
              state = 'ready'
              error = null
              logger?.info?.('[magpie-engine] official Web UI and gateway ready')
              return status()
            }
          }
        } catch { }
        await new Promise((resolve) => setTimeout(resolve, 150))
      }

      lastError = attemptError || engineError('Magpie engine did not become ready in time')
      gatewayURL = ''
      webBase = ''
      webKey = ''
      if (spawnError) throw lastError
      try {
        await stopChild()
      } catch (stopError) {
        logger?.warn?.(`[magpie-engine] could not stop the failed attempt: ${String(stopError?.message ?? stopError)}`)
      }
    }
    throw lastError
  }

  async function start() {
    assertOpen()
    if (installState.installing) throw engineError('installation in progress; engine start deferred')
    if (closing) {
      try { await closing } catch { }
    }
    if (state === 'ready') return status()
    if (!starting) {
      starting = (async () => {
        try {
          await acquireDataDirLock()
          try {
            return await boot()
          } catch (error) {
            await releaseDataDirLock()
            throw error
          }
        } finally {
          starting = null
        }
      })()
    }
    return starting
  }

  function isInstalling() {
    return Boolean(installState.installing)
  }

  async function stop() {
    if (closing) return closing
    closing = (async () => {
      try {
        if (starting) {
          try { await starting } catch { }
        }
        let stopError = null
        try {
          await stopChild()
        } catch (error) {
          stopError = error
        }
        state = 'stopped'
        error = null
        gatewayURL = ''
        webBase = ''
        webKey = ''
        if (stopError) throw stopError
        return status()
      } finally {
        await releaseDataDirLock()
        closing = null
      }
    })()
    return closing
  }

  async function close() {
    closed = true
    cancelInstall()
    await waitForInstallSettled()
    try { await stop() } catch (error) {
      logger?.warn?.(`[magpie-engine] stop while closing failed: ${String(error?.message ?? error)}`)
    } finally {
      if (!child || child.exitCode !== null || child.signalCode !== null || !processAlive(child.pid)) {
        process.removeListener('exit', onProcessExit)
      }
    }
  }

  async function resetHome() {
    await fsp.rm(home, { recursive: true, force: true })
  }

  const FORWARDED_REQUEST_HEADERS = new Set([
    'accept', 'accept-language', 'cache-control', 'content-type', 'if-match',
    'if-modified-since', 'if-none-match', 'last-event-id', 'pragma', 'range',
    'user-agent', 'x-requested-with',
  ])

  async function fetchUpstream(url, init) {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), UPSTREAM_HEADERS_TIMEOUT_MS)
    try {
      return await fetch(url, { ...init, signal: controller.signal })
    } finally {
      clearTimeout(timer)
    }
  }

  async function readLimitedText(response, limit) {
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

  async function proxy(req, res, upstreamPath) {
    if (state !== 'ready') throw engineError('engine is not ready')
    const headers = {}
    for (const [key, value] of Object.entries(req.headers)) {
      const lower = key.toLowerCase()
      if (FORWARDED_REQUEST_HEADERS.has(lower)) headers[lower] = value
    }
    headers.origin = webBase
    headers.referer = `${webBase}/`
    headers.cookie = `magpie_web_${webPort}=${webKey}`
    headers['accept-encoding'] = 'identity'

    let body
    if (!['GET', 'HEAD'].includes(req.method)) {
      const chunks = []
      let size = 0
      for await (const chunk of req) {
        const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)
        size += buf.length
        if (size > MAX_PROXY_BODY_BYTES) {
          throw engineError(`request body too large (limit ${MAX_PROXY_BODY_BYTES} bytes)`)
        }
        chunks.push(buf)
      }
      body = chunks.length > 0 ? Buffer.concat(chunks) : Buffer.alloc(0)
      headers['content-length'] = String(body.length)
    }

    const target = `${webBase}${upstreamPath}`
    const upstream = await fetchUpstream(target, {
      method: req.method, headers, body, redirect: 'manual',
    })

    const location = upstream.headers.get('location')
    if (location) {
      try {
        const u = new URL(location, target)
        if (u.origin === webBase) {
          const p = u.pathname === '/' ? `${UI_MOUNT}/` : UI_MOUNT + u.pathname
          res.writeHead(302, { location: p + u.search + u.hash })
          res.end()
          return
        }
      } catch { }
    }

    const pathname = upstreamPath.split('?')[0]
    const revealRoute = req.method === 'POST' ? folderRevealRoute(pathname) : null
    if (revealRoute && upstream.status >= 400) {
      let text = ''
      try { text = await readLimitedText(upstream, MAX_PROXY_BODY_BYTES) } catch { }
      const folder = folderRevealErrorPath(text)
      if (folder && await openHostFolder(folder)) {
        logger?.info?.(`[magpie-engine] opened folder on host for ${pathname}: ${folder}`)
        const { viewPath, wrapView } = revealRoute
        if (viewPath) {
          try {
            const viewHeaders = { ...headers }
            delete viewHeaders['content-length']
            delete viewHeaders['content-type']
            const viewResponse = await fetchUpstream(`${webBase}${viewPath}`, { method: 'GET', headers: viewHeaders, redirect: 'manual' })
            if (viewResponse.ok) {
              const viewText = await readLimitedText(viewResponse, MAX_PROXY_BODY_BYTES)
              const payload = wrapView
                ? JSON.stringify({ view: JSON.parse(viewText) })
                : viewText
              res.writeHead(200, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' })
              res.end(payload)
              return
            }
          } catch (error) {
            logger?.warn?.(`[magpie-engine] folder was opened, but ${viewPath} could not be read back: ${String(error?.message ?? error)}`)
          }
        }
        res.writeHead(204)
        res.end()
        return
      }
      for (const [key, value] of upstream.headers) {
        if (STRIPPED_UPSTREAM_HEADERS.has(key)) continue
        res.setHeader(key, value)
      }
      res.statusCode = upstream.status
      res.end(text)
      return
    }

    for (const [key, value] of upstream.headers) {
      if (STRIPPED_UPSTREAM_HEADERS.has(key)) continue
      res.setHeader(key, value)
    }

    const contentType = upstream.headers.get('content-type') || ''
    const isHtml = /\btext\/html\b/i.test(contentType) && !['HEAD'].includes(req.method)
    if (isHtml) {
      let html = await readLimitedText(upstream, MAX_HTML_BYTES)
      html = rewriteUpstreamHtmlPaths(html, UI_MOUNT)
      const injection = `<base href="${UI_MOUNT}/"><script>${browserBridge(UI_MOUNT)}</script>`
      html = /<head\b[^>]*>/i.test(html)
        ? html.replace(/<head\b[^>]*>/i, (m) => m + injection)
        : injection + html
      res.setHeader('content-security-policy', proxiedCsp())
      res.statusCode = upstream.status
      res.end(html)
      return
    }

    res.statusCode = upstream.status
    if (upstream.body) {
      const reader = upstream.body.getReader()
      try {
        while (true) {
          const { done, value } = await reader.read()
          if (done) break
          res.write(value)
        }
      } finally { res.end() }
    } else { res.end() }
  }

  return {
    start, stop, close, status, proxy, install, isInstalling,
    cancelInstall, waitForInstallSettled, resetHome,
  }
}


function browserBridge(mount) {
  return `(() => {
const prefix = ${JSON.stringify(mount)};
const APPEARANCE = ${JSON.stringify('dsh-magpie:appearance')};
let latestAppearance = null;
const applyAppearance = data => {
  if (!data || data.channel !== APPEARANCE) return;
  latestAppearance = data;
  if (document.body && (data.theme === 'dark' || data.theme === 'light')) {
    document.body.toggleAttribute('data-ds-dark-theme', data.theme === 'dark');
    document.documentElement.style.colorScheme = data.theme;
  }
  if (typeof data.locale === 'string' && data.locale) {
    document.documentElement.lang = data.locale;
  }
};
try {
window.addEventListener('message', event => {
  if (event.source !== window.parent) return;
  applyAppearance(event.data);
});
window.addEventListener('DOMContentLoaded', () => applyAppearance(latestAppearance));
try { window.parent.postMessage({ channel: APPEARANCE + ':ready' }, '*'); } catch {}
} catch {}

const rewrite = value => {
  if (typeof value !== 'string' && !(value instanceof URL)) return value;
  const text = String(value);
  if (/^(#|data:|blob:|mailto:|javascript:)/i.test(text)) return value;
  let url; try { url = new URL(text, location.href); } catch { return value; }
  if (url.origin !== location.origin) return value;
  if (url.pathname.startsWith(prefix)) return url.pathname + url.search + url.hash;
  if (url.pathname.startsWith('/api/')) return prefix + url.pathname + url.search + url.hash;
  if (url.pathname === '/' || url.pathname === '/index.html') return prefix + '/';
  return value;
};
const origFetch = window.fetch;
window.fetch = function(input, init) {
  try {
    if (typeof input === 'string') input = rewrite(input);
    else if (input instanceof Request) { const u = rewrite(input.url); if (u !== input.url) input = new Request(new URL(u, location.href), input); }
  } catch { }
  return origFetch.call(this, input, init);
};
try { const XO = XMLHttpRequest.prototype.open; XMLHttpRequest.prototype.open = function(m, u, ...r) { return XO.call(this, m, rewrite(u), ...r); }; } catch {}
for (const name of ['EventSource', 'WebSocket']) {
  try {
    const Orig = window[name];
    if (!Orig) continue;
    window[name] = new Proxy(Orig, { construct(Target, args) { args[0] = rewrite(args[0]); return Reflect.construct(Target, args); } });
  } catch {}
}
for (const [T, p] of [[HTMLScriptElement,'src'],[HTMLLinkElement,'href'],[HTMLImageElement,'src'],[HTMLIFrameElement,'src'],[HTMLAnchorElement,'href'],[HTMLFormElement,'action'],[HTMLSourceElement,'src'],[HTMLMediaElement,'src'],[HTMLVideoElement,'poster'],[HTMLObjectElement,'data']]) {
  try { const d = Object.getOwnPropertyDescriptor(T.prototype, p); if (d?.set) Object.defineProperty(T.prototype, p, {...d, set(v) { d.set.call(this, rewrite(v)); }}); } catch {}
}
for (const name of ['pushState', 'replaceState']) {
  try { const orig = history[name]; history[name] = function (s, t, u) { return orig.call(this, s, t, u == null ? u : rewrite(u)); }; } catch {}
}
const openWindow = window.open;
try { window.open = function (u, ...a) { return openWindow.call(this, rewrite(u), ...a); }; } catch {}
const sa = Element.prototype.setAttribute;
Element.prototype.setAttribute = function(n, v) { return sa.call(this, n, /^(src|href|action|poster|data)$/i.test(n) ? rewrite(v) : v); };
try {
  const beacon = navigator.sendBeacon;
  if (beacon) navigator.sendBeacon = function(u, d) { return beacon.call(navigator, rewrite(u), d); };
} catch {}
try {
  const submit = HTMLFormElement.prototype.submit;
  HTMLFormElement.prototype.submit = function() {
    if (!this.getAttribute('action')) this.setAttribute('action', prefix + '/');
    return submit.call(this);
  };
  const requestSubmit = HTMLFormElement.prototype.requestSubmit;
  if (requestSubmit) {
    HTMLFormElement.prototype.requestSubmit = function(...a) {
      if (!this.getAttribute('action')) this.setAttribute('action', prefix + '/');
      return requestSubmit.apply(this, a);
    };
  }
} catch {}
try {
  const click = HTMLAnchorElement.prototype.click;
  HTMLAnchorElement.prototype.click = function() {
    if (this.hasAttribute('href')) this.setAttribute('href', rewrite(this.getAttribute('href')));
    return click.call(this);
  };
} catch {}
})();`
}
