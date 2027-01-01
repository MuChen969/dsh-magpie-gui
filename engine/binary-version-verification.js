import { existsSync, readFileSync, statSync } from 'node:fs'
import path from 'node:path'
import { assetName, sha256File } from './shared-utilities.js'
import { parseSha256Sums } from './binary-download.js'
import { lookupOfficialSumsForTag } from './official-release-metadata.js'
import { readBinaryVersion, readBinaryVersionInfo, versionFileFor, writeBinaryVersion } from './binary-version-file.js'
import { readGatewayInfo } from './self-update-signals.js'

export { readBinaryVersion, readBinaryVersionInfo, versionFileFor, writeBinaryVersion }

const RECENT_BINARY_MS = 10 * 60 * 1000
const VERIFY_GRACE_MS = 60000
const VERIFY_POLL_MS = 1500

export function readEngineReportedVersion(home) {
  try {
    const text = readFileSync(path.join(home, 'config', 'magpie', 'last-version'), 'utf8').trim()
    return text || null
  } catch {
    return null
  }
}

export function normalizeVersionTag(value) {
  const text = String(value ?? '').trim().replace(/^v/i, '')
  if (!/^\d+(\.\d+)*([-+][0-9A-Za-z.]+)?$/.test(text)) return null
  return `v${text}`
}

export function compareTags(a, b) {
  const parse = (value) => {
    const text = String(value ?? '').trim().replace(/^v/i, '')
    const [core, pre = ''] = text.split(/[-+]/, 2)
    return { core: core.split('.').map((part) => Number.parseInt(part, 10) || 0), pre }
  }
  const left = parse(a)
  const right = parse(b)
  for (let i = 0; i < Math.max(left.core.length, right.core.length); i++) {
    const diff = (left.core[i] ?? 0) - (right.core[i] ?? 0)
    if (diff !== 0) return diff
  }
  // SemVer: a release is newer than any prerelease of the same core version.
  if (!left.pre && !right.pre) return 0
  if (!left.pre) return 1
  if (!right.pre) return -1
  const lParts = left.pre.split('.')
  const rParts = right.pre.split('.')
  for (let i = 0; i < Math.max(lParts.length, rParts.length); i++) {
    const l = lParts[i] ?? ''
    const r = rParts[i] ?? ''
    if (l === r) continue
    const ln = /^\d+$/.test(l) ? Number(l) : NaN
    const rn = /^\d+$/.test(r) ? Number(r) : NaN
    if (!Number.isNaN(ln) && !Number.isNaN(rn)) return ln - rn
    if (!Number.isNaN(ln)) return -1
    if (!Number.isNaN(rn)) return 1
    return l < r ? -1 : 1
  }
  return 0
}

export async function verifyInstalledBinaryOnce(binary, home, logger, options = {}) {
  const recorded = readBinaryVersionInfo(binary)
  const expected = recorded.sha256
  if (!expected) return { ok: false, reason: 'no recorded SHA-256 sidecar' }
  let actual
  try {
    actual = await sha256File(binary)
  } catch (error) {
    return { ok: false, pending: true, reason: `could not read the installed binary yet: ${String(error?.message ?? error)}` }
  }
  if (actual === expected) return { ok: true }

  const reportedTags = [readEngineReportedVersion(home), readGatewayInfo(home)?.version].map(normalizeVersionTag)
  let candidate = null
  for (const tag of reportedTags) {
    if (!tag || !recorded.tag) continue
    if (compareTags(tag, recorded.tag) > 0 && (!candidate || compareTags(tag, candidate) > 0)) candidate = tag
  }
  if (candidate) {
    const lookup = options.lookupOfficialSumsForTag || lookupOfficialSumsForTag
    try {
      const sums = await lookup(candidate)
      const official = parseSha256Sums(sums, path.basename(binary))
      if (!official) {
        return { ok: false, reason: `engine reports ${candidate} but the official SHA256SUMS has no entry for ${path.basename(binary)}` }
      }
      if (official === actual) {
        await writeBinaryVersion(binary, candidate, actual)
        logger?.info?.(`[magpie-engine] engine self-updated to ${candidate}; verified against official SHA256SUMS`)
        return { ok: true, selfUpdated: true, version: candidate }
      }
      return { ok: false, reason: `SHA-256 mismatch after engine self-update to ${candidate}: got ${actual}, official ${official}` }
    } catch (error) {
      return { ok: false, pending: true, reason: `SHA-256 mismatch; could not verify the reported self-update ${candidate} against official SHA256SUMS yet: ${String(error?.message ?? error)}` }
    }
  }

  let mtimeMs = 0
  try { mtimeMs = statSync(binary).mtimeMs } catch { }
  if (mtimeMs > 0 && Date.now() - mtimeMs < RECENT_BINARY_MS) {
    return { ok: false, pending: true, reason: 'SHA-256 mismatch; the binary was just replaced (engine self-update settling)' }
  }
  return { ok: false, reason: `SHA-256 mismatch: got ${actual}, expected ${expected}` }
}

export async function verifyInstalledBinary(binary, home, logger, options = {}) {
  const graceMs = options.graceMs ?? VERIFY_GRACE_MS
  const pollMs = options.pollMs ?? VERIFY_POLL_MS
  const shouldStop = options.shouldStop || (() => false)
  const startedAt = Date.now()
  for (;;) {
    if (shouldStop()) return { ok: false, stopped: true, reason: 'stopped while verifying the installed binary' }
    const result = await verifyInstalledBinaryOnce(binary, home, logger, options)
    if (result.ok || !result.pending) return result
    const elapsed = Date.now() - startedAt
    if (elapsed >= graceMs) {
      return { ...result, pending: false, timedOut: true, reason: `${result.reason} (still not verified after ${Math.round(elapsed / 1000)}s)` }
    }
    await new Promise((resolve) => setTimeout(resolve, Math.min(pollMs, Math.max(50, graceMs - elapsed))))
  }
}

export function managedBinaryInfo(dataDir) {
  const name = assetName()
  const file = path.join(dataDir, 'bin', name)
  const exists = existsSync(file)
  return { name, file, exists, version: exists ? readBinaryVersion(file) : null }
}
