import { createHash, randomBytes } from 'node:crypto'
import { existsSync } from 'node:fs'
import { promises as fsp } from 'node:fs'
import path from 'node:path'
import {
  GITHUB_API_HEADERS, GITHUB_REDIRECT_HOSTS, MAX_DOWNLOAD_BYTES, MAX_DOWNLOAD_REDIRECTS,
  OFFICIAL_RELEASES, OFFICIAL_TIMEOUT_MS, RELEASES_API, RELEASES_TAG_API, SUMS_HEADERS,
} from './constants.js'
import { applyMirror, assertMirrorHostPublic } from './mirror.js'
import { assetName, engineError, httpsGet, pinnedLookup, sha256File } from './utils.js'
import { writeBinaryVersion } from './binary-version.js'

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

export async function downloadToFile(url, dest, mirror, {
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

export async function lookupOfficialSumsForTag(tag, signal) {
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

export async function ensureOfficialBinary(binDir, mirror, logger, onProgress, isCurrent = () => true, signal) {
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
